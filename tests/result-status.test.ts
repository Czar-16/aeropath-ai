import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { AlternativeRouteGenerator } from "../src/alternative-routes.ts";
import { MAX_GENERATION_ATTEMPTS, sceneSchema } from "../src/contracts.ts";
import type { EffectiveConstraints } from "../src/contracts.ts";
import { checkFeasibility } from "../src/feasibility.ts";
import { RouteCandidatePool } from "../src/route-candidates.ts";
import { decideResultStatus } from "../src/result-status.ts";
import type { UnrecoveredFailure } from "../src/result-status.ts";

const scene: EffectiveConstraints = {
  start: [0, 0, 0], goal: [8, 0, 0],
  bounds: { min: [0, -4, -4], max: [8, 4, 4] },
  max_altitude: 4, max_distance: 20, clearance: 0.5, preference: "shortest",
  obstacles: [{ id: "point", min: [4, -1, 0], max: [4, -1, 0] }],
};
const unknown = { status: "unknown" } as const;

function readCase(id: string) {
  return sceneSchema.parse(JSON.parse(readFileSync(new URL(`../fixtures/scenes/scene_${id}.json`, import.meta.url), "utf8")));
}

describe("terminal result status and pending search", () => {
  test("returns ok and recommends rank 1 from the existing ranking", () => {
    const pool = new RouteCandidatePool(scene);
    pool.consider([scene.start, [4, 4, 0], scene.goal]);
    pool.consider([scene.start, scene.goal]);
    pool.consider([scene.start, [4, 2, 0], scene.goal]);
    const shortest = pool.select("shortest");
    const clearance = pool.select("clearance");
    expect(decideResultStatus({ attempts: 3, selection: shortest, feasibility: unknown })).toEqual({
      status: "ok", routes: shortest.routes, recommendedRouteId: 2,
    });
    expect(decideResultStatus({ attempts: 3, selection: clearance, feasibility: unknown })).toEqual({
      status: "ok", routes: clearance.routes, recommendedRouteId: 1,
    });
  });

  test.each([1, 2])("returns a budget-exhausted partial result with %d valid routes", (count) => {
    const pool = new RouteCandidatePool(scene);
    pool.consider([scene.start, [4, 4, 0], scene.goal]);
    if (count === 2) pool.consider([scene.start, scene.goal]);
    const selection = pool.select();
    expect(decideResultStatus({ attempts: MAX_GENERATION_ATTEMPTS - 1, selection, feasibility: unknown })).toBeNull();
    expect(decideResultStatus({ attempts: MAX_GENERATION_ATTEMPTS, selection, feasibility: unknown })).toMatchObject({
      status: "partial", routes: selection.routes, recommendedRouteId: selection.routes[0].id,
      shortfall: { kind: "budget_exhausted", code: "SEARCH_BUDGET_EXHAUSTED", reason: expect.stringContaining("12 attempts") },
    });
  });

  test("reports an unconfirmed distinctness comparison in a budget-exhausted shortfall", () => {
    const pool = new RouteCandidatePool(scene);
    pool.consider([scene.start, scene.goal]);
    const selection = { ...pool.select(), comparisons: [{ aId: 1, bId: 2,
      distinctness: { status: "sample_limit", distinct: null } as const }] };
    expect(decideResultStatus({ attempts: 12, selection, feasibility: unknown })).toMatchObject({
      status: "partial", shortfall: { kind: "budget_exhausted", reason: expect.stringContaining("could not be fully compared") },
    });
  });

  test("returns infeasible immediately when the geometry proves no route exists", () => {
    const proof = checkFeasibility(readCase("c"));
    expect(decideResultStatus({ attempts: 0, selection: { routes: [] }, feasibility: proof })).toMatchObject({
      status: "infeasible", routes: [], recommendedRouteId: null, proof,
      shortfall: { kind: "proven", code: "WALL_SEPARATES_START_GOAL", reason: expect.stringContaining("x = 3.75 m") },
    });
  });

  test("leaves a failed bounded search pending before 12 attempts", () => {
    const caseA = readCase("a");
    const generator = new AlternativeRouteGenerator(caseA, { maxAttempts: 1, maxExpansionsPerSearch: 0 });
    expect(generator.generateNext()).toMatchObject({
      outcome: "search_unsuccessful", search: { reason: "expansion_limit" },
    });
    const snapshot = generator.snapshot();
    expect(snapshot.shortfall).toBe("attempt_budget_exhausted");
    expect(decideResultStatus({ attempts: snapshot.attempts, selection: snapshot, feasibility: checkFeasibility(caseA) }))
      .toBeNull();
  });

  test("returns not_found only at the full budget when no route or proof exists", () => {
    const input = { selection: { routes: [] }, feasibility: unknown };
    expect(decideResultStatus({ ...input, attempts: 0 })).toBeNull();
    expect(decideResultStatus({ ...input, attempts: 11 })).toBeNull();
    expect(decideResultStatus({ ...input, attempts: 12 })).toMatchObject({
      status: "not_found", routes: [], recommendedRouteId: null,
      shortfall: { kind: "budget_exhausted", code: "SEARCH_BUDGET_EXHAUSTED", reason: expect.stringContaining("0 of the 3") },
    });
  });

  test("returns malformed input as a distinct error", () => {
    expect(sceneSchema.safeParse({ ...scene, id: "invalid", start: [0, 0] }).success).toBe(false);
    const failure: UnrecoveredFailure = { code: "MALFORMED_INPUT", message: "The start coordinate must have three numbers." };
    expect(decideResultStatus({ attempts: 0, failure })).toEqual({
      status: "error", routes: [], recommendedRouteId: null, error: failure,
    });
  });

  test("returns a tool error when the allowed retries ended unsuccessfully", () => {
    const failure: UnrecoveredFailure = { code: "TOOL_FAILURE", message: "The tool still fails after its permitted retries." };
    expect(decideResultStatus({ attempts: 3, failure })).toEqual({
      status: "error", routes: [], recommendedRouteId: null, error: failure,
    });
  });

  test("reports an internal error if a proof conflicts with a validated route", () => {
    const pool = new RouteCandidatePool(scene);
    pool.consider([scene.start, scene.goal]);
    const feasibility = checkFeasibility({ ...scene, max_distance: 4 });
    expect(decideResultStatus({ attempts: 1, selection: pool.select(), feasibility })).toMatchObject({
      status: "error", routes: [], recommendedRouteId: null,
      error: { code: "OTHER", message: expect.stringContaining("conflicts") },
    });
  });

  test.each([-1, 13, 1.5])("rejects the invalid attempt count %f", (attempts) => {
    expect(() => decideResultStatus({ attempts, selection: { routes: [] }, feasibility: unknown })).toThrow(RangeError);
  });
});
