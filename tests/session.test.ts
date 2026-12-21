import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { effectiveConstraintsSchema, MAX_GENERATION_ATTEMPTS, sceneSchema } from "../src/contracts.ts";
import type { EffectiveConstraints, Obstacle } from "../src/contracts.ts";
import type { ToolCallingModel } from "../src/llm-provider.ts";
import { DEFAULT_SEARCH_PROFILE } from "../src/pathfinder.ts";
import { compareRouteDistinctness } from "../src/route-distinctness.ts";
import { validateRoute } from "../src/route-validator.ts";
import { runNavigationRequest } from "../src/session.ts";
import type { NavigationExecution } from "../src/session.ts";
import { adaptiveModel, offlineScript, reply } from "./helpers/agent-model.ts";

// Inject two filesystem faults that chmod cannot reproduce reliably when tests run as root.
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, lstat: vi.fn(fs.lstat), rename: vi.fn(fs.rename) };
});

let directory: string;
let scenePath: string;
let sessionPath: string;
let original: EffectiveConstraints;
const requestA = "Find three routes and recommend the shortest.";
const requestB = "Use case B obstacles and limit altitude to 4 m.";
const requestClearance = "Now find the route with the greatest clearance among the feasible routes.";

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "navigation-session-"));
  const scenes = join(directory, "scenes");
  await mkdir(scenes);
  scenePath = join(scenes, "base.json");
  sessionPath = join(directory, "state.json");
  await copyFile(new URL("../fixtures/scenes/scene_a.json", import.meta.url), scenePath);
  const scene = sceneSchema.parse(JSON.parse(await readFile(scenePath, "utf8")));
  original = effectiveConstraintsSchema.parse(scene);
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function execute(goal: object = {}, request = requestA) {
  return runNavigationRequest({ scenePath, sessionPath, request }, adaptiveModel(goal));
}

function navigation(outcome: NavigationExecution) {
  if (outcome.kind === "file_error") throw new Error(outcome.error.code);
  return outcome.result;
}

const stored = (constraints: EffectiveConstraints) => ({ version: 1, scene_id: "A", constraints });
const sessionBytes = () => readFile(sessionPath, "utf8");
const unusedModel = () => ({ complete: vi.fn<ToolCallingModel["complete"]>() });

describe("navigation sessions", () => {
  test("starts each no-session invocation from the supplied scene without writing files", async () => {
    const input = { scenePath, request: requestA };
    const before = await readFile(scenePath, "utf8");
    expect(navigation(await runNavigationRequest(input, adaptiveModel({ max_distance: 2 }))).status).toBe("infeasible");
    expect(navigation(await runNavigationRequest(input, adaptiveModel())).effectiveConstraints).toEqual(original);
    expect(await readdir(directory)).toEqual(["scenes"]);
    expect(await readdir(join(directory, "scenes"))).toEqual(["base.json"]);
    expect(await readFile(scenePath, "utf8")).toBe(before);
  });

  test("creates the missing session and replans A → B → B clearance from each persisted snapshot", async () => {
    const sibling = join(directory, "scenes", "scene_b.json");
    await copyFile(new URL("../fixtures/scenes/scene_b.json", import.meta.url), sibling);
    const { obstacles } = sceneSchema.parse(JSON.parse(await readFile(sibling, "utf8")));
    const b = { ...original, max_altitude: 4, obstacles };
    const turns = [
      { request: requestA, update: {}, constraints: original, attempts: 4 },
      { request: requestB, update: { obstacle_case: "case B", max_altitude: 4 }, constraints: b, attempts: 5 },
      { request: requestClearance, update: { preference: "clearance" }, constraints: { ...b, preference: "clearance" as const }, attempts: 4 },
    ];
    for (const { request, update, constraints, attempts } of turns) {
      const run = navigation(await execute(update, request));
      expect(run).toMatchObject({ status: "ok", attempts, recommendedRouteId: run.routes[0].id });
      expect(run.routes).toHaveLength(3);
      expect(run.routes.every(({ waypoints }) => validateRoute(waypoints, constraints).status === "valid")).toBe(true);
      expect(run.diagnostics.attemptedStrategies[0]).toBe(1);
      expect(run.effectiveConstraints).toEqual(constraints);
      expect(JSON.parse(await sessionBytes())).toEqual(stored(constraints));
      if (request === requestB) await rm(sibling); // Next turn needs the complete saved boxes.
      if (request === requestClearance) {
        const profiled = run.diagnostics.generation[1].candidate;
        expect(profiled).toMatchObject({ outcome: "retained", candidate: { metrics: { min_clearance_m: 2 } } });
        if (profiled?.outcome !== "retained") throw new Error("Expected the higher-clearance candidate.");
        const compatible = run.routes.filter(({ waypoints }) =>
          compareRouteDistinctness(waypoints, profiled.candidate.waypoints).distinct === true);
        expect(compatible).toHaveLength(2);
        expect(run.routes[0].metrics.min_clearance_m).toBeCloseTo(3.010986173, 9);
        expect(run.routes[0].metrics.min_clearance_m).toBeGreaterThan(run.routes[2].metrics.min_clearance_m!);
      }
    }
  });

  test("restores saved bounds and endpoints when the supplied file has the same scene ID", async () => {
    const saved: EffectiveConstraints = { ...original, start: [2, 4, 3], goal: [9, 6, 3],
      bounds: { min: [1, 2, 2], max: [10, 9, 9] }, max_distance: 2 };
    await writeFile(sessionPath, JSON.stringify(stored(saved)));
    const run = navigation(await execute());
    expect(run.effectiveConstraints).toEqual(saved);
    expect(run.status).toBe("infeasible");
  });

  test("resolves referenced cases beside the supplied scene and retains explicit limit and obstacle edits", async () => {
    const boxes = [{ id: "custom", min: [3, 4, 0], max: [5, 6, 2] }];
    const sibling = join(directory, "scenes", "scene_hangar.json");
    await writeFile(sibling, JSON.stringify({ ...original, id: "Hangar", max_distance: 90, obstacles: boxes }));
    const updated = navigation(await execute({ obstacle_case: "Hangar", max_distance: 22, clearance: 0.7 }));
    expect(updated.effectiveConstraints).toEqual({ ...original, max_distance: 22, clearance: 0.7, obstacles: boxes });
    const replacement = [{ id: "ceiling", min: [0, 0, 8], max: [2, 2, 9] }];
    const next = navigation(await execute({ obstacles: replacement }));
    expect(next.status).toBe("ok");
    expect(next.effectiveConstraints).toEqual({ ...updated.effectiveConstraints, obstacles: replacement });
    expect(navigation(await execute()).effectiveConstraints).toEqual(next.effectiveConstraints);
  });

  test("appends and restores new boxes while the original obstacle still blocks the direct route", async () => {
    await execute();
    const first: Obstacle = { id: "parking", min: [4, -5, 0], max: [6, -4, 3] };
    const added = navigation(await execute({ add_obstacles: [first] }, "Add the parking obstacle and keep all existing boxes."));
    const effective = { ...original, obstacles: [...original.obstacles, first] };
    expect(added.effectiveConstraints).toEqual(effective);
    const direct = [original.start, original.goal];
    expect(validateRoute(direct, { ...effective, obstacles: effective.obstacles.slice(1) }).status).toBe("valid");
    expect(validateRoute(direct, effective)).toMatchObject({ status: "invalid", checks: { obstacle_clearance: false } });
    expect(added.routes.length).toBeGreaterThan(0);
    expect(added.routes.every(({ waypoints }) => validateRoute(waypoints, effective).status === "valid")).toBe(true);
    expect(JSON.parse(await sessionBytes())).toEqual(stored(effective));

    const more = [
      { id: "ceiling", min: [2, 1, 8], max: [3, 2, 9] },
      { id: "floor", min: [7, 0, 0], max: [8, 1, 1] },
    ] as const;
    const appended = { ...effective, obstacles: [...effective.obstacles, ...more] };
    expect(navigation(await execute({ add_obstacles: more })).effectiveConstraints).toEqual(appended);
    expect(JSON.parse(await sessionBytes())).toEqual(stored(appended));
    expect(navigation(await execute()).effectiveConstraints).toEqual(appended);

    const sibling = join(directory, "scenes", "scene_b.json");
    await copyFile(new URL("../fixtures/scenes/scene_b.json", import.meta.url), sibling);
    const { obstacles } = sceneSchema.parse(JSON.parse(await readFile(sibling, "utf8")));
    expect(navigation(await execute({ obstacle_case: "B", max_altitude: 4 }, requestB)).effectiveConstraints)
      .toEqual({ ...original, max_altitude: 4, obstacles });
  });

  test.each(["duplicate", "invalid box", "conflicting operation"])("leaves session bytes and all constraints unchanged after an additive %s", async (problem) => {
    await execute();
    const before = await sessionBytes();
    const valid = { id: "parking", min: [4, -5, 0], max: [6, -4, 3] };
    const update = problem === "duplicate"
      ? { add_obstacles: [valid, { ...valid, id: original.obstacles[0].id }] }
      : problem === "invalid box"
        ? { add_obstacles: [valid, { id: "invalid", min: [2, 0, 0], max: [1, 1, 1] }] }
        : { add_obstacles: [valid], obstacle_ids: [] };
    const run = navigation(await execute({ ...update, max_altitude: 4 }));
    expect(run).toMatchObject({ status: "error", attempts: 0, error: { code: "TOOL_FAILURE" }, effectiveConstraints: original });
    expect(await sessionBytes()).toBe(before);
  });

  test("saves a proven infeasible goal and recovers when the next request relaxes it", async () => {
    const run = navigation(await execute({ max_distance: 2 }));
    expect(run).toMatchObject({ status: "infeasible", attempts: 0, shortfall: { code: "DISTANCE_LIMIT" } });
    expect(JSON.parse(await sessionBytes())).toEqual(stored({ ...original, max_distance: 2 }));
    expect(navigation(await execute()).status).toBe("infeasible");
    expect(navigation(await execute({ max_distance: 30 })).status).toBe("ok");
  });

  test("persists partial and not_found outcomes and grants the full budget again", async () => {
    const straight = { ...original, bounds: { min: [0, 0, 0], max: [4, 0, 0] }, start: [0, 0, 0], goal: [3, 0, 0],
      max_altitude: 0, clearance: 0, obstacles: [] };
    await writeFile(scenePath, JSON.stringify({ id: "line", ...straight }));
    const partial = navigation(await execute({ max_distance: 9 }));
    expect(partial).toMatchObject({ status: "partial", attempts: MAX_GENERATION_ATTEMPTS });
    expect(JSON.parse(await sessionBytes()).constraints).toEqual({ ...straight, max_distance: 9 });
    const missing = navigation(await runNavigationRequest({ scenePath, sessionPath, request: "Allow 11 m." },
      adaptiveModel({ max_distance: 11 }), { search: () => ({ found: false, diagnostics: {
        reason: "expansion_limit", message: "Offline search fixture.", profile: DEFAULT_SEARCH_PROFILE,
        nodesExpanded: 1, gridAxisCounts: null, searchClearanceM: 0,
      } }) }));
    expect(missing).toMatchObject({ status: "not_found", attempts: MAX_GENERATION_ATTEMPTS });
    expect(JSON.parse(await sessionBytes()).constraints).toEqual({ ...straight, max_distance: 11 });
  });

  test.each([false, true])("an agent error never saves a partially applied goal (existing session %s)", async (exists) => {
    if (exists) await execute({ max_distance: 2 });
    const before = exists ? await sessionBytes() : undefined;
    const model = offlineScript(reply("set_request_goal", { max_distance: 14 }), new Error("offline failure"));
    const run = navigation(await runNavigationRequest({ scenePath, sessionPath, request: "Allow 14 m." }, model));
    expect(run).toMatchObject({ status: "error", effectiveConstraints: { max_distance: 14 }, error: { code: "LLM_FAILURE" } });
    if (exists) expect(await sessionBytes()).toBe(before);
    else await expect(sessionBytes()).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("serializes only the original scene ID and validated effective constraints", async () => {
    const secret = "offline-private-fixture";
    await writeFile(scenePath, JSON.stringify({ ...original, id: "A", LLM_API_KEY: secret }));
    const goal = { ...reply("set_request_goal", { max_distance: 2 }), content: secret, reasoning: secret };
    const model = Object.assign(offlineScript(goal, reply("finish")), { apiKey: secret });
    const run = navigation(await runNavigationRequest({ scenePath, sessionPath, request: secret }, model));
    expect(run.status).toBe("infeasible");
    const bytes = await sessionBytes();
    expect(bytes).not.toContain(secret);
    expect(JSON.parse(bytes)).toEqual(stored({ ...original, max_distance: 2 }));
  });
});

describe("session failures", () => {
  test.each([
    ["invalid JSON", (): string => "{", "INVALID_SESSION_JSON"],
    ["null", (): string => "null", "INVALID_SESSION"],
    ["missing version", () => JSON.stringify({ constraints: original }), "INVALID_SESSION"],
    ["future version", () => JSON.stringify({ version: 2 }), "UNSUPPORTED_SESSION_VERSION"],
    ["invalid constraints", () => JSON.stringify(stored({ ...original, clearance: -1 })), "INVALID_SESSION"],
    ["missing obstacle corners", () => JSON.stringify({ ...stored(original), constraints: { ...original, obstacles: [{ id: "O1" }] } }), "INVALID_SESSION"],
    ["incompatible scene", () => JSON.stringify({ ...stored(original), scene_id: "B" }), "SCENE_MISMATCH"],
  ] as const)("rejects %s before calling the model and preserves the original bytes", async (_label, content, code) => {
    const bytes = content();
    await writeFile(sessionPath, bytes);
    const model = unusedModel();
    const outcome = await runNavigationRequest({ scenePath, sessionPath, request: requestA }, model);
    expect(outcome).toMatchObject({ kind: "file_error", sceneId: "A", error: { code } });
    expect(model.complete).not.toHaveBeenCalled();
    expect(await sessionBytes()).toBe(bytes);
  });

  test("reports missing, malformed and invalid scene inputs even when a valid session exists", async () => {
    await writeFile(sessionPath, JSON.stringify(stored(original)));
    await rm(scenePath);
    expect(await execute()).toMatchObject({ kind: "file_error", error: { code: "SCENE_READ_FAILED", fsCode: "ENOENT" } });
    await writeFile(scenePath, "{");
    expect(await execute()).toMatchObject({ error: { code: "INVALID_SCENE_JSON" } });
    await writeFile(scenePath, "{}");
    expect(await execute()).toMatchObject({ error: { code: "INVALID_SCENE" } });
  });

  test("distinguishes permission failures and non-file session entries from a missing session", async () => {
    vi.mocked(lstat).mockRejectedValueOnce(Object.assign(new Error("denied"), { code: "EACCES" }));
    const model = unusedModel();
    expect(await runNavigationRequest({ scenePath, sessionPath, request: requestA }, model)).toMatchObject({
      kind: "file_error", error: { code: "SESSION_READ_FAILED", fsCode: "EACCES" },
    });
    await mkdir(sessionPath);
    expect(await runNavigationRequest({ scenePath, sessionPath, request: requestA }, model)).toMatchObject({
      kind: "file_error", error: { code: "SESSION_READ_FAILED" },
    });
    expect(model.complete).not.toHaveBeenCalled();
  });

  test("returns the filesystem failure when the session directory does not exist", async () => {
    const model = unusedModel();
    const outcome = await runNavigationRequest({ scenePath, sessionPath: join(directory, "missing", "state.json"), request: requestA }, model);
    expect(outcome).toMatchObject({ kind: "file_error", error: { code: "SESSION_LOCK_FAILED", fsCode: "ENOENT" } });
    expect(model.complete).not.toHaveBeenCalled();
  });

  test("keeps the previous session and removes the same-directory temporary file if rename fails", async () => {
    await execute({ max_distance: 2 });
    const before = await sessionBytes();
    let tempContents: unknown;
    vi.mocked(rename).mockImplementationOnce(async (temp, destination) => {
      expect(destination).toBe(sessionPath);
      expect(dirname(String(temp))).toBe(dirname(sessionPath));
      expect(temp).toEqual(expect.stringMatching(/\.tmp$/));
      tempContents = JSON.parse(await readFile(String(temp), "utf8"));
      throw Object.assign(new Error("failed"), { code: "EPERM" });
    });
    const outcome = await execute({ max_distance: 3 });
    expect(outcome).toMatchObject({ kind: "file_error", error: { code: "SESSION_WRITE_FAILED", fsCode: "EPERM" },
      result: { status: "infeasible", effectiveConstraints: { max_distance: 3 } } });
    expect(tempContents).toEqual(stored({ ...original, max_distance: 3 }));
    expect(await sessionBytes()).toBe(before);
    expect((await readdir(directory)).sort()).toEqual(["scenes", "state.json"]);
  });

  test("a dangling session symlink is a read failure and a valid link updates its target", async () => {
    const target = join(directory, "target.json");
    await symlink(target, sessionPath);
    expect(await execute()).toMatchObject({ error: { code: "SESSION_READ_FAILED", fsCode: "ENOENT" } });
    await writeFile(target, JSON.stringify(stored(original)));
    expect(navigation(await execute({ max_distance: 2 })).status).toBe("infeasible");
    expect((await lstat(sessionPath)).isSymbolicLink()).toBe(true);
    expect(JSON.parse(await readFile(target, "utf8"))).toEqual(stored({ ...original, max_distance: 2 }));
  });

  test("overlapping requests cannot overwrite concurrent edits", async () => {
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const model = adaptiveModel({ max_distance: 2 });
    const first = runNavigationRequest({ scenePath, sessionPath, request: "Allow 2 m." }, {
      async complete(...args) {
        started.resolve();
        await resume.promise;
        return model.complete(...args);
      },
    });
    try {
      await started.promise;
      const other = unusedModel();
      expect(await runNavigationRequest({ scenePath, sessionPath, request: requestA }, other))
        .toMatchObject({ kind: "file_error", error: { code: "SESSION_BUSY" } });
      expect(other.complete).not.toHaveBeenCalled();
    } finally {
      resume.resolve();
      await first;
    }
    expect(navigation(await first).status).toBe("infeasible");
    expect(navigation(await execute({ preference: "clearance" })).effectiveConstraints)
      .toEqual({ ...original, max_distance: 2, preference: "clearance" });
  });
});
