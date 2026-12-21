import { spawnSync } from "node:child_process";
import { copyFile, link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runCli } from "../src/cli.ts";
import { ProviderFailure } from "../src/llm-provider.ts";
import { DEFAULT_SEARCH_PROFILE } from "../src/pathfinder.ts";
import type { generateRoute } from "../src/pathfinder.ts";
import { validateResult } from "../src/result-schema.ts";
import { adaptiveModel, offlineScript, reply } from "./helpers/agent-model.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const request = "  Find three routes\n and recommend the shortest.  ";
const cases = (id: string) => join(root, "fixtures", "scenes", "scene_" + id + ".json");
let dir: string;
let scene: string;
let out: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cli with spaces "));
  scene = join(dir, "input scene.json");
  out = join(dir, "output result.json");
  await copyFile(cases("a"), scene);
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const flags = () => ["--scene", scene, "--request", request, "--out", out];
const invoke = (args = flags(), options: Parameters<typeof runCli>[1] = {}) =>
  runCli(args, { model: adaptiveModel(), stderr: vi.fn(), ...options });
async function result() {
  const value = JSON.parse(await readFile(out, "utf8"));
  expect(validateResult(value)).toBe(true);
  return value;
}
async function trace(path = out + ".jsonl") {
  return (await readFile(path, "utf8")).trimEnd().split("\n").map((line) => JSON.parse(line));
}

test("writes a validated ranked result and an inspectable trace, then restores the session", async () => {
  const session = join(dir, "session file.json");
  const log = join(dir, "trace file.jsonl");
  const args = [...flags(), "--session", session, "--log", log];
  expect(await invoke(args)).toBe(0);
  const value = await result();
  expect(value).toMatchObject({ request, scene_id: "A", status: "ok", attempts: 4, max_attempts: 12,
    recommended_route_id: value.routes[0].id, constraints_applied: { obstacle_ids: ["O1"] } });
  expect(value.routes.map((r: { rank: number }) => r.rank)).toEqual([1, 2, 3]);
  const events = await trace(log);
  for (const type of ["run_initialized", "scene_loading", "scene_loaded", "session_initialized", "provider_configured",
    "tool_call", "tool_execution", "tool_result", "goal_requested", "feasibility", "ranking", "session_saved",
    "result_written", "schema_validation", "run_finished"]) expect(events.map((e) => e.type)).toContain(type);
  expect(events.filter((e) => e.type === "generation_attempt").map((e) => e.details.attempt)).toEqual([1, 2, 3, 4]);
  expect(events.find((e) => e.type === "search_validation").details).toMatchObject({
    stage: "direct", status: "invalid", failedChecks: ["obstacle_clearance"],
  });
  expect(events.filter((e) => e.type === "route_selection").at(-1).details.rankedIds.map(String))
    .toEqual(value.routes.map((r: { id: string }) => r.id));
  expect(events.some((e) => e.details.comparisons?.some((pair: { distinct: boolean }) => !pair.distinct))).toBe(true);
  expect(events.every((e) => Number.isFinite(Date.parse(e.timestamp)) && e.run_id === events[0].run_id)).toBe(true);
  expect(await invoke(args, { model: adaptiveModel({ max_distance: 2 }) })).toBe(0);
  const next = await result();
  expect(next).toMatchObject({ status: "infeasible", attempts: 0, shortfall: { kind: "proven", code: "DISTANCE_LIMIT" } });
  const second = (await trace(log)).filter((e) => e.run_id !== events[0].run_id);
  expect(second.find((e) => e.type === "goal_requested").details.max_distance).toBe(2);
  expect(second.some((e) => e.type === "session_restored")).toBe(true);
  expect(second.some((e) => e.type === "generation_attempt")).toBe(false);
});

test.each([
  ["unknown argument", ["--bogus"]], ["positional argument", ["surprise"]],
  ["missing optional value", ["--session"]], ["missing before option", ["--log", "--bad"]],
  ["duplicate request", ["--request", "something else"]], ["duplicate scene", ["--scene", "/other"]],
  ["mixed help", ["--help"]], ["empty log", ["--log="]],
])("writes structured malformed input for %s", async (_name, suffix) => {
  expect(await invoke([...flags(), ...suffix as string[]])).toBe(0);
  expect(await result()).toMatchObject({ status: "error", error: { code: "MALFORMED_INPUT" },
    constraints_applied: null, request, routes: [], recommended_route_id: null });
});

test.each(["--scene", "--request"])("recovers missing %s when output is available", async (missing) => {
  const args = flags();
  args.splice(args.indexOf(missing), 2);
  expect(await invoke(args)).toBe(0);
  expect(await result()).toMatchObject({ scene_id: missing === "--scene" ? "<unknown>" : "A",
    request: missing === "--request" ? "" : request, status: "error", attempts: 0 });
});

test("requires an unambiguous output destination", async () => {
  for (const args of [[], ["--out"], [...flags(), "--out", join(dir, "other")]]) {
    expect(await invoke(args)).not.toBe(0);
  }
  expect(await readdir(dir)).toEqual(["input scene.json"]);
});

test("preserves an option-like literal request and creates output directories", async () => {
  out = join(dir, "results", "nested.json");
  expect(await invoke(["--out", out, "--scene", cases("c"), "--request=--help"])).toBe(0);
  expect(await result()).toMatchObject({ request: "--help", status: "infeasible", routes: [], recommended_route_id: null,
    shortfall: { kind: "proven", code: "WALL_SEPARATES_START_GOAL" } });
});

test("publishes the Case C wall proof without requesting another provider response", async () => {
  const transport = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ choices: [{ message: reply("set_request_goal", { preference: "shortest" }) }] }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: reply("generate_routes", { strategy: 1 }) }] }))
    .mockImplementation(async () => Response.json({ error: { code: "tool_use_failed", message: "Invalid response" } }, { status: 400 }));
  const session = join(dir, "case-c-session.json");
  vi.stubGlobal("fetch", transport);
  try {
    expect(await invoke(["--scene", cases("c"), "--request", "Find three routes and recommend the shortest.",
      "--out", out, "--session", session], { model: undefined, agentOptions: { wait: async () => {} }, env: {
      LLM_PROVIDER: "openai-compatible", LLM_MODEL: "offline-model", LLM_API_KEY: "offline-token",
      LLM_BASE_URL: "https://provider.invalid/v1",
    } })).toBe(0);
    expect(transport).toHaveBeenCalledTimes(2);
    const saved = await result();
    expect(saved).toMatchObject({ scene_id: "C", status: "infeasible", attempts: 0, routes: [],
      recommended_route_id: null, shortfall: { kind: "proven", code: "WALL_SEPARATES_START_GOAL" } });
    expect(saved.explanation).toBe(saved.shortfall.reason);
    expect(saved.explanation).toContain("blocks the entire permitted cross-section at x = 3.75 m between start and goal");
    expect(JSON.parse(await readFile(session, "utf8"))).toMatchObject({ scene_id: "C", constraints: { preference: "shortest" } });
    const events = await trace();
    expect(events.filter((e) => e.type === "tool_result").map((e) => e.details)).toEqual([
      { tool: "set_request_goal", outcome: "ok", attempts: 0 },
      { tool: "generate_routes", outcome: "ok", attempts: 0 },
    ]);
    expect(events.find((e) => e.type === "schema_validation").details).toMatchObject({ status: "infeasible", valid: true });
  } finally {
    vi.unstubAllGlobals();
  }
});

test.each([["{", "<unknown>"], ['{"id":"recoverable"}', "recoverable"]])("handles malformed scenes", async (raw, id) => {
  await writeFile(scene, raw);
  expect(await invoke()).toBe(0);
  expect(await result()).toMatchObject({ status: "error", scene_id: id, constraints_applied: null,
    preference: null, error: { code: "MALFORMED_INPUT" } });
  expect((await trace()).some((e) => e.type === "tool_call")).toBe(false);
});

test("retains a corrupt session and reports its read failure", async () => {
  const session = join(dir, "session");
  await writeFile(session, "truncated");
  expect(await invoke([...flags(), "--session", session])).toBe(0);
  expect(await result()).toMatchObject({ status: "error", scene_id: "A", attempts: 0, constraints_applied: null,
    error: { code: "MALFORMED_INPUT", message: "The session file contains invalid JSON." } });
  expect(await readFile(session, "utf8")).toBe("truncated");
});

test("reports missing configuration without contacting any provider", async () => {
  expect(await invoke(flags(), { model: undefined, env: {} })).toBe(0);
  expect(await result()).toMatchObject({ status: "error", attempts: 0, error: { code: "LLM_FAILURE" } });
  expect((await trace()).filter((e) => e.type === "provider_configuration_failed")).toHaveLength(1);
});

test("logs configured provider and model with a local mock transport and sanitizes HTTP failures", async () => {
  const privateValue = "private-fixture-token";
  const stderr = vi.fn();
  const transport = vi.fn(async () => Response.json({
    error: { message: privateValue, failed_generation: privateValue },
  }, { status: 401 }));
  vi.stubGlobal("fetch", transport);
  try {
    expect(await invoke(flags(), { model: undefined, stderr, env: {
      LLM_PROVIDER: "openai-compatible", LLM_MODEL: "offline-model", LLM_API_KEY: privateValue,
      LLM_BASE_URL: "https://offline.invalid/v1",
    } })).toBe(0);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await result()).toMatchObject({ status: "error", error: { code: "LLM_FAILURE" } });
    const events = await trace();
    expect(events.find((e) => e.type === "provider_configured").details).toEqual({
      provider: "openai-compatible", model: "offline-model",
    });
    expect(events.find((e) => e.type === "provider_error").details.http_status).toBe(401);
    expect(JSON.stringify([events, stderr.mock.calls, await result()])).not.toContain(privateValue);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("records bounded tool failure and retry counts while omitting thrown text", async () => {
  const marker = "sensitive-test-marker";
  expect(await invoke(flags(), { agentOptions: { search() { throw new Error(marker); } } })).toBe(0);
  expect(await result()).toMatchObject({ status: "error", attempts: 4, max_attempts: 12, error: { code: "TOOL_FAILURE" } });
  const events = await trace();
  expect(events.filter((e) => e.type === "tool_retry")).toHaveLength(3);
  expect(events.filter((e) => e.type === "tool_call" && e.details.tool === "generate_routes")
    .map((e) => e.details.retry ?? 0)).toEqual([0, 1, 2, 3]);
  expect(events.filter((e) => e.type === "generation_attempt")).toHaveLength(4);
  expect(events.filter((e) => e.type === "validation")).toHaveLength(0);
  expect(JSON.stringify(events)).not.toContain(marker);
});

test("does not treat a skipped search as recovery from a failed generator", async () => {
  await writeFile(scene, JSON.stringify({ id: "line", start: [0, 0, 0], goal: [3, 0, 0],
    bounds: { min: [0, 0, 0], max: [4, 0, 0] }, max_altitude: 0, max_distance: 4, clearance: 0, obstacles: [] }));
  const search = vi.fn(() => { throw new Error("Offline generation failure."); });
  expect(await invoke(flags(), { agentOptions: { search } })).toBe(0);
  expect(await result()).toMatchObject({ status: "error", attempts: 4, error: { code: "TOOL_FAILURE" } });
  expect(search).toHaveBeenCalledTimes(1);
  const events = await trace();
  expect(events.filter((event) => event.type === "tool_retry")).toHaveLength(3);
  expect(events.filter((event) => event.type === "generation_result").map((event) => event.details.outcome))
    .toEqual(["no_anchor", "no_anchor", "no_anchor"]);
});

test("ends with a tool error when generation fails on the last attempt", async () => {
  const miss = { found: false as const, diagnostics: {
    profile: DEFAULT_SEARCH_PROFILE, nodesExpanded: 0, gridAxisCounts: null, searchClearanceM: 0.5,
    reason: "expansion_limit" as const, message: "Bounded offline search.",
  } };
  const search = vi.fn<typeof generateRoute>((_scene, options) => {
    if (options?.searchClearanceM === 2) throw new Error("Offline generation failure.");
    return miss;
  });
  expect(await invoke(flags(), { agentOptions: { search } })).toBe(0);
  expect(await result()).toMatchObject({ status: "error", attempts: 12, error: { code: "TOOL_FAILURE" } });
  const events = await trace();
  expect(events.filter((event) => event.type === "tool_retry")).toHaveLength(0);
  expect(events.filter((event) => event.type === "generation_attempt")).toHaveLength(12);
});

test("replans the three navigation requests through the same persistent CLI session", async () => {
  await copyFile(cases("b"), join(dir, "scene_b.json"));
  const session = join(dir, "navigation session.json");
  const log = join(dir, "navigation trace.jsonl");
  const plan = (text: string, model: ReturnType<typeof adaptiveModel>) =>
    invoke(["--scene", scene, "--request", text, "--out", out, "--session", session, "--log", log], { model });

  expect(await plan("Find three routes and recommend the shortest.", adaptiveModel({ preference: "shortest" }))).toBe(0);
  const first = await result();
  expect(first).toMatchObject({ status: "ok", preference: "shortest", constraints_applied: { obstacle_ids: ["O1"], max_altitude: 8 } });

  expect(await plan("Use case B obstacles and limit altitude to 4 m.",
    adaptiveModel({ obstacle_case: "Case B", max_altitude: 4 }))).toBe(0);
  const second = await result();
  expect(second).toMatchObject({ status: "ok", preference: "shortest", constraints_applied: {
    ...first.constraints_applied, obstacle_ids: ["O1", "O2"], max_altitude: 4,
  } });

  const clearance = adaptiveModel({ preference: "clearance" }, (available, current) =>
    available.find(({ strategy }) => current.selected?.length === 0
      ? strategy.kind === "higher_clearance" && strategy.increaseM === 1.5
      : strategy.kind === "near_detour" && strategy.direction.axis === 1)?.id);
  expect(await plan("Now find the route with the greatest clearance among the feasible routes.", clearance)).toBe(0);
  const third = await result();
  expect(third).toMatchObject({ status: "ok", attempts: 3, preference: "clearance", constraints_applied: second.constraints_applied,
    routes: [expect.objectContaining({ min_clearance_m: 2 }), expect.any(Object), expect.any(Object)] });
  expect(third.recommended_route_id).toBe(third.routes[0].id);
  expect((await trace(log)).filter((event) => event.type === "session_restored")).toHaveLength(2);
});

test("omits raw provider metadata, assistant content, requests and unknown tool names", async () => {
  const marker = "private-test-value";
  const first = reply(marker, { failed_generation: marker });
  first.content = marker;
  const model = offlineScript(new ProviderFailure("rate_limit", 0, { detail: marker, httpStatus: 429 }),
    first, reply("set_request_goal"), reply("check_feasibility"));
  expect(await invoke(["--scene", cases("c"), "--request", marker, "--out", out], { model })).toBe(0);
  const events = await trace();
  expect(JSON.stringify(events)).not.toContain(marker);
  expect(events.find((e) => e.type === "model_retry").details).toMatchObject({ retry: 1, issue: "rate_limit" });
  expect(events.find((e) => e.type === "provider_error").details).toMatchObject({ http_status: 429 });
  expect(events.filter((e) => e.type === "tool_execution").some((e) => e.details.tool === "unknown")).toBe(false);
});

test("serializes partial obstacle-free routes with explicit unbounded clearance", async () => {
  await writeFile(scene, JSON.stringify({ id: "line", start: [0, 0, 0], goal: [3, 0, 0],
    bounds: { min: [0, 0, 0], max: [4, 0, 0] }, max_altitude: 0, max_distance: 4, clearance: 2, obstacles: [] }));
  expect(await invoke()).toBe(0);
  expect(await result()).toMatchObject({ status: "partial", attempts: 12, routes: [{ min_clearance_m: 0,
    clearance_unbounded: true }], shortfall: { kind: "budget_exhausted", code: "SEARCH_BUDGET_EXHAUSTED" },
    explanation: expect.stringContaining("unbounded") });
});

test("writes not_found only after exhaustion without proof", async () => {
  expect(await invoke(flags(), { agentOptions: { search: () => ({ found: false, diagnostics: {
    profile: DEFAULT_SEARCH_PROFILE, nodesExpanded: 0, gridAxisCounts: null, searchClearanceM: 0.5,
    reason: "expansion_limit", message: "Bounded offline search.",
  } }) } })).toBe(0);
  expect(await result()).toMatchObject({ status: "not_found", attempts: 12, routes: [], recommended_route_id: null,
    shortfall: { kind: "budget_exhausted", code: "SEARCH_BUDGET_EXHAUSTED" } });
});

test("preserves a failed output destination and records write failure", async () => {
  await mkdir(out);
  expect(await invoke()).not.toBe(0);
  expect(await readdir(out)).toEqual([]);
  expect((await trace()).at(-1).details.status).toBe("write_failed");
  expect((await readdir(dir)).filter((entry) => entry.endsWith(".tmp"))).toEqual([]);
});

test("a logging failure preserves the navigation error and successful result exit code", async () => {
  const stderr = vi.fn();
  const log = join(dir, "log is a directory");
  await mkdir(log);
  await writeFile(scene, "{");
  expect(await invoke([...flags(), "--log", log], { stderr })).toBe(0);
  expect(stderr).toHaveBeenCalledWith("Execution log could not be opened.");
  expect((await result()).error.message).toBe("The scene file contains invalid JSON.");
});

test.each(["scene", "session", "log", "lock", "hard link", "symlink"])("preserves conflicting %s and output", async (kind) => {
  await writeFile(out, "preserve");
  let args = flags();
  if (kind === "scene") args = ["--scene", out, "--request", request, "--out", out];
  if (kind === "session" || kind === "log") args.push("--" + kind, out);
  if (kind === "lock") args = [...flags().slice(0, -1), out + ".lock", "--session", out];
  if (kind === "hard link" || kind === "symlink") {
    const alias = join(dir, "alias");
    if (kind === "hard link") await link(out, alias);
    else await symlink(out, alias);
    args.push("--session", alias);
  }
  expect(await invoke(args)).not.toBe(0);
  expect(await readFile(out, "utf8")).toBe("preserve");
});

test("rejects colliding session/log paths while writing an independent error result", async () => {
  const shared = join(dir, "shared");
  expect(await invoke([...flags(), "--session", shared, "--log", shared])).toBe(0);
  expect((await result()).error.code).toBe("MALFORMED_INPUT");
  expect(await readdir(dir)).not.toContain("shared");
});

test.each(["src/result-schema.ts", "fixtures/geometry/detours.json", "fixtures/scenes/scene_b.json",
  "ARCHITECTURE.md"])("protects %s through a destination alias", async (name) => {
  const alias = join(dir, "alias");
  await symlink(join(root, name), alias);
  expect(await invoke([...flags().slice(0, -1), alias, "--log", join(dir, "safe.log")])).not.toBe(0);
  expect(await invoke([...flags(), "--session", alias])).toBe(0);
  expect((await result()).error.code).toBe("MALFORMED_INPUT");
});

test("Python launcher forwards literal argv, caller-relative paths and process status", async () => {
  const launch = (...args: string[]) => spawnSync("python", [join(root, "run.py"), ...args], {
    cwd: dir, env: { ...process.env, LLM_PROVIDER: "invalid", LLM_API_KEY: "" }, encoding: "utf8",
  });
  expect(launch("--help")).toMatchObject({ status: 0, stdout: expect.stringContaining("--session") });
  expect(launch("--out").status).not.toBe(0);
  const response = launch("--scene", "input scene.json", "--request", request, "--out", "output result.json");
  expect(response).toMatchObject({ status: 0, stderr: "" });
  expect(await result()).toMatchObject({ request, scene_id: "A", status: "error", error: { code: "LLM_FAILURE" } });
});

test("resolves parent traversal through a directory symlink before checking collisions", async () => {
  const parent = join(dir, "physical");
  await mkdir(join(parent, "child"), { recursive: true });
  await symlink(join(parent, "child"), join(dir, "alias"));
  const physicalScene = join(parent, "input scene.json");
  await copyFile(scene, physicalScene);
  const spelling = dir + "/alias/../input scene.json";
  expect(await invoke(["--scene", spelling, "--request", request, "--out", physicalScene])).not.toBe(0);
  expect(await readFile(physicalScene, "utf8")).toBe(await readFile(scene, "utf8"));
});
