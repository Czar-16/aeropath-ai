import { readFileSync } from "node:fs";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test, vi } from "vitest";
import { buildAgentTurn, runAgent } from "../src/agent.ts";
import type { AgentEvent, AgentInput } from "../src/agent.ts";
import { applyGoalUpdate, parseToolCall } from "../src/agent-tools.ts";
import type { AlternativeStrategy } from "../src/alternative-routes.ts";
import { effectiveConstraintsSchema, sceneSchema } from "../src/contracts.ts";
import { ProviderFailure } from "../src/llm-provider.ts";
import type { AssistantMessage, ToolCallingModel } from "../src/llm-provider.ts";
import { DEFAULT_SEARCH_PROFILE, generateRoute } from "../src/pathfinder.ts";
import type { RouteSearchResult } from "../src/pathfinder.ts";
import { validateRoute } from "../src/route-validator.ts";
import { adaptiveModel, call, offlineScript, reply, state, stub } from "./helpers/agent-model.ts";
import type { PromptState } from "./helpers/agent-model.ts";

function caseInput(id: string, request = "Find three routes and recommend the shortest.") {
  const scenePath = fileURLToPath(new URL(`../fixtures/scenes/scene_${id}.json`, import.meta.url));
  return { request, scenePath, constraints: sceneSchema.parse(JSON.parse(readFileSync(scenePath, "utf8"))) };
}

const useUpperDetour = (strategy: AlternativeStrategy) =>
  strategy.kind === "near_detour" && strategy.direction.axis === 1 && strategy.direction.sign === 1;

const preferDifferentSides = (available: NonNullable<PromptState["available"]>, current: PromptState) =>
  current.selected?.length === 1 ? available.find(({ strategy }) => useUpperDetour(strategy))?.id
    : current.selected?.length === 2
      ? available.find(({ strategy }) => strategy.kind === "near_detour" && strategy.direction.axis === 2 && strategy.direction.sign === 1)?.id
      : undefined;

describe("offline agent-driven search", () => {
  test("Case A follows previous feedback and chooses three different route strategies", async () => {
    const input = caseInput("a");
    const events: AgentEvent[] = [];
    const outcome = await runAgent(input, adaptiveModel({}, preferDifferentSides), { onEvent: (event) => events.push(event) });
    expect(outcome).toMatchObject({ status: "ok", attempts: 3, diagnostics: { attemptedStrategies: [1, 3, 4] } });
    expect(outcome.routes.every((route) => validateRoute(route.waypoints, input.constraints).status === "valid")).toBe(true);
    expect(outcome.explanation).toContain(outcome.routes[0].metrics.length_m.toFixed(3));
    expect(events.filter(({ type }) => type === "tool_call").map((event) => "tool" in event ? event.tool : null))
      .toEqual(["set_request_goal", "check_feasibility", "generate_routes", "generate_routes", "generate_routes", "finish"]);
  });

  test("Case B applies obstacle and altitude changes while preserving the rest of Case A", async () => {
    const input = caseInput("a", "Use Case B obstacles and limit altitude to 4 m.");
    const original = structuredClone(input.constraints);
    const model = adaptiveModel({ obstacle_case: "Case B", max_altitude: 4 }, (available, current) =>
      available.find(({ strategy }) => current.selected?.length === 1
        ? useUpperDetour(strategy)
        : current.selected?.length === 2 && strategy.kind === "wide_detour" &&
          strategy.direction.axis === 1 && strategy.direction.sign === 1)?.id,
    );
    const outcome = await runAgent(input, model);
    const effective = effectiveConstraintsSchema.parse(original);
    expect(outcome).toMatchObject({ status: "ok", attempts: 3 });
    expect(outcome.effectiveConstraints).toEqual({
      ...effective, max_altitude: 4, obstacles: caseInput("b").constraints.obstacles,
    });
    expect(input.constraints).toEqual(original);
  });

  test("uses a stronger profile and recommends the computed greatest-clearance Case B route", async () => {
    const input = caseInput("b", "Now find the route with the greatest clearance.");
    const model = adaptiveModel({ preference: "clearance" }, (available, current) =>
      current.selected?.length === 0 ? available.find(({ strategy }) =>
        strategy.kind === "higher_clearance" && strategy.increaseM === 1.5)?.id
        : current.selected?.length === 2 ? available.find(({ strategy }) => useUpperDetour(strategy))?.id : undefined,
    );
    const outcome = await runAgent(input, model);
    expect(outcome).toMatchObject({ status: "ok", attempts: 3, effectiveConstraints: { preference: "clearance" } });
    expect(outcome.routes[0].metrics.min_clearance_m).toBe(2);
    expect(outcome.recommendedRouteId).toBe(outcome.routes[0].id);
    expect(outcome.explanation).toContain("2.000 m");
  });

  test.each(["check_feasibility", "generate_routes"])("finalizes a proof from %s before another provider request", async (tool) => {
    const input = caseInput("a", "Limit the route to 2 m and find the shortest route.");
    const proofCall = reply(tool, tool === "generate_routes" ? { strategy: 1 } : {});
    const model = { complete: vi.fn<ToolCallingModel["complete"]>()
      .mockResolvedValueOnce(reply("set_request_goal", { max_distance: 2 }))
      .mockResolvedValueOnce(proofCall)
      .mockRejectedValue(new ProviderFailure("invalid_response")) };
    const search = vi.fn<typeof generateRoute>();
    const events: AgentEvent[] = [];
    const outcome = await runAgent(input, model, { search, wait: async () => {}, onEvent: (event) => events.push(event) });
    const constraints = effectiveConstraintsSchema.parse(input.constraints);
    expect(outcome).toMatchObject({
      status: "infeasible", attempts: 0, routes: [], recommendedRouteId: null,
      effectiveConstraints: { ...constraints, max_distance: 2 },
      shortfall: { kind: "proven", code: "DISTANCE_LIMIT" },
      proof: { evidence: { kind: "distance_limit" } },
      diagnostics: { providerRequests: 2, modelTurns: 2, attemptedStrategies: [] },
    });
    expect(outcome.explanation).toContain("straight-line distance");
    expect(model.complete).toHaveBeenCalledTimes(2);
    expect(search).not.toHaveBeenCalled();
    expect(events.at(-1)).toEqual({ type: "decision", status: "infeasible", attempts: 0, routeCount: 0 });
  });

  test("rejects invalid coordinates from the deterministic search and responds to that feedback", async () => {
    const input = caseInput("a");
    const fabricated: RouteSearchResult = {
      found: true, waypoints: [input.constraints.start, input.constraints.goal],
      metrics: { length_m: 8, min_clearance_m: 0 },
      diagnostics: {
        method: "direct", profile: DEFAULT_SEARCH_PROFILE, gridAxisCounts: null,
        nodesExpanded: 0, rawWaypointCount: 2, searchClearanceM: 0.5,
      },
    };
    const search = vi.fn<typeof generateRoute>().mockReturnValueOnce(fabricated).mockImplementation(generateRoute);
    let rejectionSeen = false;
    const model = adaptiveModel({}, preferDifferentSides, (feedback) => {
      if (feedback?.data?.outcome !== "invalid") return;
      expect(feedback.data.failedChecks).toEqual(["obstacle_clearance"]);
      expect(feedback.data.distinctCount).toBe(0);
      rejectionSeen = true;
    });
    const outcome = await runAgent(input, model, { search });
    expect(rejectionSeen).toBe(true);
    expect(outcome).toMatchObject({ status: "ok", attempts: 4, diagnostics: { attemptedStrategies: [1, 2, 3, 4] } });
    expect(outcome.routes.every((route) => validateRoute(route.waypoints, input.constraints).status === "valid")).toBe(true);
  });

  test("generalizes to an unseen scene with explicit user-supplied obstacle changes", async () => {
    const obstacles = [{ id: "center", min: [-1, 1, 0], max: [1, 4, 3] }] as const;
    const constraints = sceneSchema.parse({
      id: "unseen", start: [-6, 2, 1], goal: [8, 2, 1], bounds: { min: [-7, -5, 0], max: [9, 9, 7] },
      max_altitude: 6, max_distance: 40, clearance: 0.3, obstacles: [],
    });
    const outcome = await runAgent({
      request: "Use the box named center from (-1, 1, 0) to (1, 4, 3).", scenePath: "unseen.json", constraints,
    }, adaptiveModel({ obstacles }, preferDifferentSides));
    expect(outcome).toMatchObject({ status: "ok", effectiveConstraints: { obstacles } });
    expect(outcome.routes.every((route) => validateRoute(route.waypoints, outcome.effectiveConstraints!).status === "valid")).toBe(true);
  });
});

describe("agent protocol and bounded failure handling", () => {
  test("keeps native assistant messages and matches all tool results to their IDs in order", async () => {
    const assistant: AssistantMessage = {
      role: "assistant", content: "Applying the request, then checking it.",
      tool_calls: [call("set_request_goal", {}, "goal1"), call("check_feasibility", {}, "proof2")],
    };
    let turns = 0;
    const model = stub((messages) => {
      if (++turns === 1) return assistant;
      expect(messages[2]).toEqual(assistant);
      expect(messages.slice(3)).toMatchObject([
        { role: "tool", tool_call_id: "goal1" },
        { role: "tool", tool_call_id: "proof2" },
      ]);
      expect(JSON.parse(String(messages[4].content))).toMatchObject({ ok: false, code: "TOOL_UNAVAILABLE" });
      return reply("finish");
    });
    expect(await runAgent(caseInput("c"), model)).toMatchObject({ status: "infeasible", attempts: 0 });
    expect(turns).toBe(2);
  });

  test("handles an unknown tool, malformed arguments, bad ordering and a premature finish", async () => {
    const events: AgentEvent[] = [];
    const input = caseInput("a");
    const model = offlineScript(reply("generate_routes", { strategy: 1 }), reply("hallucinated"),
      reply("set_request_goal", "{bad json"), reply("set_request_goal"), reply("finish"),
      reply("generate_routes", { strategy: 1 }), reply("generate_routes", { strategy: 3 }),
      reply("generate_routes", { strategy: 4 }), reply("finish"));
    expect(await runAgent(input, model, { onEvent: (event) => events.push(event) })).toMatchObject({ status: "ok", attempts: 3 });
    expect(events.filter((event) => event.type === "tool_retry").map((event) => "code" in event ? event.code : null))
      .toEqual(["GOAL_REQUIRED", "UNKNOWN_TOOL", "INVALID_ARGUMENTS", "PREMATURE_FINISH"]);
  });

  test("rejects malformed input without consulting a model", async () => {
    const model = { complete: vi.fn<ToolCallingModel["complete"]>() };
    const bad: AgentInput = { ...caseInput("a"), constraints: { start: [1] } };
    expect(await runAgent(bad, model)).toMatchObject({ status: "error", attempts: 0, error: { code: "MALFORMED_INPUT" } });
    expect(model.complete).not.toHaveBeenCalled();
  });

  test("prevents extra attempts and returns partial at 12", async () => {
    const input: AgentInput = {
      ...caseInput("a"), constraints: {
        start: [0, 0, 0], goal: [3, 0, 0], bounds: { min: [0, 0, 0], max: [4, 0, 0] },
        max_altitude: 0, max_distance: 4, clearance: 0, obstacles: [], preference: "shortest",
      },
    };
    const model = adaptiveModel();
    const calls = vi.fn(model.complete);
    let extraIssued = false;
    const overBudget = stub((messages) => {
      if (state(messages).attemptsRemaining === 0 && !extraIssued) {
        extraIssued = true;
        return reply("generate_routes", { strategy: 1 });
      }
      return calls(messages, [], new AbortController().signal);
    });
    const outcome = await runAgent(input, overBudget);
    expect(extraIssued).toBe(true);
    expect(outcome).toMatchObject({
      status: "partial", attempts: 12, shortfall: { kind: "budget_exhausted" },
      diagnostics: { attemptedStrategies: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    });
    expect(outcome.routes).toHaveLength(1);
  });

  test("returns not_found after 12 unsuccessful attempts without geometric proof", async () => {
    const search = vi.fn<typeof generateRoute>().mockReturnValue({
      found: false, diagnostics: {
        reason: "expansion_limit", message: "Offline bounded search.", profile: DEFAULT_SEARCH_PROFILE,
        nodesExpanded: 1, gridAxisCounts: null, searchClearanceM: 0.5,
      },
    });
    const outcome = await runAgent(caseInput("a"), adaptiveModel(), { search });
    expect(outcome).toMatchObject({
      status: "not_found", attempts: 12, shortfall: { kind: "budget_exhausted" },
      diagnostics: { feasibility: { status: "unknown" } },
    });
    expect(outcome.routes).toEqual([]);
  });

  test("recovers after three provider retries using the requested rate-limit delay", async () => {
    const wait = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);
    const model = offlineScript(new ProviderFailure("rate_limit", 1_500), new ProviderFailure("timeout"),
      new ProviderFailure("server"), reply("set_request_goal"), reply("check_feasibility"));
    expect(await runAgent(caseInput("c"), model, { wait })).toMatchObject({
      status: "infeasible", diagnostics: { modelTurns: 2, providerRequests: 5 },
    });
    expect(wait.mock.calls.flat()).toEqual([1_500, 500, 1_000]);
  });

  test("continues after an inconclusive check and reports provider failure before any proof", async () => {
    const model = { complete: vi.fn<ToolCallingModel["complete"]>()
      .mockResolvedValueOnce(reply("set_request_goal"))
      .mockResolvedValueOnce(reply("check_feasibility"))
      .mockRejectedValue(new ProviderFailure("invalid_response")) };
    const outcome = await runAgent(caseInput("a"), model, { wait: async () => {} });
    expect(outcome).toMatchObject({
      status: "error", attempts: 0, error: { code: "LLM_FAILURE" },
      diagnostics: { feasibility: { status: "unknown" }, modelTurns: 3, providerRequests: 6 },
    });
    expect(model.complete).toHaveBeenCalledTimes(6);
  });

  test("stops after at most four timed-out provider requests", async () => {
    const signals: AbortSignal[] = [];
    const model: ToolCallingModel = {
      complete: async (_messages, _tools, signal) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    };
    expect(await runAgent(caseInput("a"), model, { modelTimeoutMs: 5, wait: async () => {} })).toMatchObject({
      status: "error", error: { code: "LLM_FAILURE" }, diagnostics: { modelTurns: 1, providerRequests: 4 },
    });
    expect(signals).toHaveLength(4);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  test("honors Retry-After without waiting past the configured limit", async () => {
    const wait = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);
    const model = offlineScript(new ProviderFailure("rate_limit", 90_000));
    expect(await runAgent(caseInput("a"), model, { maxRetryWaitMs: 20_000, wait })).toMatchObject({
      status: "error", error: { code: "LLM_FAILURE" }, diagnostics: { providerRequests: 1 },
    });
    expect(wait).not.toHaveBeenCalled();
  });

  test("recovers from a tool exception using another model-selected strategy", async () => {
    const search = vi.fn<typeof generateRoute>().mockImplementationOnce(() => { throw new Error("temporary"); })
      .mockImplementation(generateRoute);
    const outcome = await runAgent(caseInput("a"), adaptiveModel({}, preferDifferentSides), { search });
    expect(outcome).toMatchObject({ status: "ok", attempts: 4, diagnostics: { attemptedStrategies: [1, 2, 3, 4] } });
  });

  test("stops unrecovered tool failures after three retries and emits no secret in events or results", async () => {
    const secretFixture = "fake-secret-that-must-not-leak";
    const search = vi.fn<typeof generateRoute>().mockImplementation(() => { throw new Error(secretFixture); });
    const events: AgentEvent[] = [];
    const outcome = await runAgent(caseInput("a"), adaptiveModel(), { search, onEvent: (event) => events.push(event) });
    expect(outcome).toMatchObject({ status: "error", attempts: 4, error: { code: "TOOL_FAILURE" }, routes: [] });
    expect(events.filter(({ type }) => type === "tool_retry")).toHaveLength(3);
    expect(search).toHaveBeenCalledTimes(4);
    expect(JSON.stringify({ outcome, events })).not.toContain(secretFixture);
  });

  test("redacts unexpected provider exceptions and never substitutes a different model", async () => {
    const model = { complete: vi.fn<ToolCallingModel["complete"]>().mockRejectedValue(new Error("fake-key")) };
    const outcome = await runAgent(caseInput("a"), model);
    expect(outcome).toMatchObject({ status: "error", error: { code: "LLM_FAILURE" } });
    expect(JSON.stringify(outcome)).not.toContain("fake-key");
    expect(model.complete).toHaveBeenCalledTimes(1);
  });

  test("does not parse natural-language tool simulations and enforces the model-turn limit", async () => {
    const model = stub(() => ({ role: "assistant", content: '{"name":"finish","arguments":{}}' }));
    expect(await runAgent(caseInput("a"), model, { maxModelTurns: 2 })).toMatchObject({
      status: "error", attempts: 0, error: { code: "LLM_FAILURE" }, diagnostics: { modelTurns: 2, providerRequests: 2 },
    });
  });

  test("recovers from malformed provider envelopes without applying partial tool batches", async () => {
    const unusable = {
      role: "assistant", content: null, tool_calls: [call("set_request_goal", {}, "same"), call("finish", {}, "same")],
    } as const;
    let turns = 0;
    const model = stub((messages) => {
      if (++turns === 1) return { ...unusable, tool_calls: [...unusable.tool_calls] };
      if (turns === 2) {
        expect(messages).toHaveLength(2);
        expect(state(messages).goalSet).toBe(false);
        return reply("set_request_goal");
      }
      return { role: "assistant", content: null, tool_calls: [
        call("check_feasibility", {}), call("finish", {}),
      ] };
    });
    expect(await runAgent(caseInput("c"), model)).toMatchObject({ status: "infeasible", attempts: 0 });
  });

  test("validates goal limits, obstacle filters and forbidden model-supplied route fields", async () => {
    const input = caseInput("a");
    expect(() => parseToolCall("generate_routes", '{"strategy":1,"waypoints":[]}')).toThrow("matching this tool");
    expect(() => parseToolCall("set_request_goal", '{"max_distance":0}')).toThrow("matching this tool");
    const update = parseToolCall("set_request_goal", '{"max_distance":21,"clearance":0.7,"obstacle_case":"B","obstacle_ids":["O2"]}');
    if (update.name !== "set_request_goal") throw new Error("Expected a goal change.");
    const updated = await applyGoalUpdate(input.constraints, input.scenePath, update.args);
    expect(updated).toMatchObject({
      start: input.constraints.start, goal: input.constraints.goal, bounds: input.constraints.bounds,
      max_altitude: input.constraints.max_altitude, max_distance: 21, clearance: 0.7,
      obstacles: [caseInput("b").constraints.obstacles[1]],
    });
  });

  test.each([
    { id: "", min: [0, 0, 0], max: [1, 1, 1] },
    { id: " spaced ", min: [0, 0, 0], max: [1, 1, 1] },
    { id: "bad\tcontrol", min: [0, 0, 0], max: [1, 1, 1] },
    { id: "x".repeat(101), min: [0, 0, 0], max: [1, 1, 1] },
    { id: "wrong dimension", min: [0, 0], max: [1, 1, 1] },
    { id: "non-numeric", min: [0, "0", 0], max: [1, 1, 1] },
    { id: "unordered", min: [0, 2, 0], max: [1, 1, 1] },
  ])("rejects invalid additive obstacle arguments for $id", (box) => {
    expect(() => parseToolCall("set_request_goal", JSON.stringify({ add_obstacles: [box] })))
      .toThrow("matching this tool");
  });

  test.each([{ obstacles: [] }, { obstacle_case: "B" }, { obstacle_ids: [] }])("rejects an additive request combined with %j", async (conflict) => {
    const input = caseInput("a");
    const box = { id: "parking", min: [4, 0, 0], max: [6, 1, 3] } as const;
    await expect(applyGoalUpdate(input.constraints, input.scenePath, { ...conflict, add_obstacles: [box] }))
      .rejects.toMatchObject({ code: "INVALID_ARGUMENTS" });
  });

  test("supplies current IDs to the goal model and rejects duplicate additions in one call", async () => {
    const input = caseInput("a", "Add the parking box without removing existing obstacles.");
    const box = { id: "parking", min: [4, 0, 0], max: [6, 1, 3] } as const;
    const obstacles = [...input.constraints.obstacles, ...Array.from({ length: 12 }, (_, index) =>
      ({ ...box, id: `box-${index}-` + "x".repeat(85) }))];
    const { messages } = buildAgentTurn(input.request, { ...input.constraints, obstacles });
    expect(state(messages)).toMatchObject({ obstacles: obstacles.map(({ id }) => id) });
    await expect(applyGoalUpdate(input.constraints, input.scenePath, { add_obstacles: [box, box] }))
      .rejects.toMatchObject({ code: "INVALID_ARGUMENTS" });
  });

  test("rejects traversal and symlinks for case files", async () => {
    expect(() => parseToolCall("set_request_goal", '{"obstacle_case":"../case_b"}')).toThrow("matching this tool");
    const directory = await mkdtemp(join(tmpdir(), "navigation-agent-"));
    try {
      const target = join(directory, "other.json");
      await writeFile(target, JSON.stringify(caseInput("b").constraints));
      await symlink(target, join(directory, "scene_b.json"));
      await expect(applyGoalUpdate(caseInput("a").constraints, join(directory, "base.json"), { obstacle_case: "Case B" }))
        .rejects.toMatchObject({ code: "CASE_UNAVAILABLE" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
