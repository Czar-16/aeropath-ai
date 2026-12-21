import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { sceneSchema } from "../src/contracts.ts";
import type { EffectiveConstraints } from "../src/contracts.ts";
import { AlternativeRouteGenerator, MAX_GENERATION_ATTEMPTS } from "../src/alternative-routes.ts";
import type { AlternativeAttempt, AlternativeRouteOptions, AlternativeRouteSnapshot } from "../src/alternative-routes.ts";
import { DEFAULT_SEARCH_PROFILE } from "../src/pathfinder.ts";
import { pointToAabbDistance } from "../src/geometry.ts";
import { ROUTE_TOLERANCE_M, validateRoute } from "../src/route-validator.ts";

function readCase(id: string) {
  const input = readFileSync(new URL(`../fixtures/scenes/scene_${id}.json`, import.meta.url), "utf8");
  return sceneSchema.parse(JSON.parse(input));
}

function runPlan(scene: EffectiveConstraints, options?: AlternativeRouteOptions) {
  const generator = new AlternativeRouteGenerator(scene, options);
  const attempts: AlternativeAttempt[] = [];
  for (let attempt = generator.generateNext(); attempt !== null; attempt = generator.generateNext()) {
    attempts.push(attempt);
  }
  const snapshot = generator.snapshot();
  expect(snapshot.attempts).toBe(attempts.length);
  expect(snapshot.internalSearches).toBe(attempts.filter(({ search }) => search !== null).length);
  expect(snapshot.nodesExpanded).toBe(attempts.reduce((sum, { search }) => sum + (search?.nodesExpanded ?? 0), 0));
  expect(generator.generateNext()).toBeNull();
  return { attempts, snapshot };
}

function expectDistinctTriple(snapshot: AlternativeRouteSnapshot, scene: EffectiveConstraints): void {
  expect(snapshot.routes).toHaveLength(3);
  expect(snapshot.shortfall).toBeNull();
  const selected = new Set(snapshot.routes.map(({ id }) => id));
  const comparisons = snapshot.comparisons.filter(({ aId, bId }) => selected.has(aId) && selected.has(bId));
  expect(comparisons).toHaveLength(3);
  for (const { distinctness } of comparisons) expect(distinctness).toMatchObject({ status: "witness", distinct: true });
  for (const route of snapshot.routes) {
    const validation = validateRoute(route.waypoints, scene);
    expect(validation.status).toBe("valid");
    expect(validation.metrics).toEqual(route.metrics);
  }
}

describe("bounded deterministic alternative generation", () => {
  test.each(["a", "b"])("finds three valid pairwise-distinct routes for Case %s", (id) => {
    const scene = readCase(id);
    const { attempts, snapshot } = runPlan(scene);
    expectDistinctTriple(snapshot, scene);
    expect(snapshot.attempts).toBe(MAX_GENERATION_ATTEMPTS);
    expect(snapshot.candidates.length).toBeGreaterThan(3);
    expect(snapshot.routes.map(({ metrics }) => metrics.length_m)).toEqual(
      snapshot.routes.map(({ metrics }) => metrics.length_m).sort((a, b) => a - b),
    );
    for (const { anchors, candidate, search } of attempts) {
      expect((search?.nodesExpanded ?? 0)).toBeLessThanOrEqual(DEFAULT_SEARCH_PROFILE.maxExpansions);
      if (candidate?.outcome !== "retained") continue;
      expect(candidate.validation.status).toBe("valid");
      let index = -1;
      for (const anchor of anchors) {
        expect(anchor[2]).toBeLessThanOrEqual(scene.max_altitude);
        for (const obstacle of scene.obstacles) {
          expect(pointToAabbDistance(anchor, obstacle)).toBeGreaterThanOrEqual(scene.clearance - ROUTE_TOLERANCE_M);
        }
        index = candidate.candidate.waypoints.findIndex((point, i) =>
          i > index && point.every((coordinate, axis) => coordinate === anchor[axis]),
        );
        expect(index).toBeGreaterThan(-1);
      }
    }
  });

  test("prioritizes the higher-clearance strategy and ranks a valid triple for Case B", () => {
    const scene = { ...readCase("b"), preference: "clearance" as const };
    const { attempts, snapshot } = runPlan(scene);
    expectDistinctTriple(snapshot, scene);
    expect(attempts[1].strategy.kind).toBe("higher_clearance");
    expect(snapshot.routes[0].metrics.min_clearance_m).toBeGreaterThan(scene.clearance);
    expect(snapshot.routes.map(({ metrics }) => metrics.min_clearance_m)).toEqual(
      snapshot.routes.map(({ metrics }) => metrics.min_clearance_m).sort((a, b) => Number(b) - Number(a)),
    );
  });

  test("returns an exhausted attempt budget and concrete unsuccessful search reasons for Case C", () => {
    const { attempts, snapshot } = runPlan(readCase("c"));
    expect(snapshot).toMatchObject({
      routes: [], candidates: [], attempts: 12, attemptsRemaining: 0, shortfall: "attempt_budget_exhausted",
    });
    expect(attempts.some(({ outcome }) => outcome === "no_anchor")).toBe(true);
    expect(attempts).toContainEqual(expect.objectContaining({
      outcome: "search_unsuccessful", search: expect.objectContaining({ reason: "grid_exhausted" }),
    }));
    expect(attempts).toContainEqual(expect.objectContaining({
      outcome: "search_unsuccessful", search: expect.objectContaining({ reason: "expansion_limit" }),
    }));
  });

  test("finds distinct routes for a new scene travelling along negative Y with shifted bounds", () => {
    const scene = sceneSchema.parse({
      id: "unseen",
      start: [-3.14, 2.6, -0.25],
      goal: [-3.71, -11.6, 0.35],
      bounds: { min: [-9.4, -12.8, -3.25], max: [3.2, 4.4, 8.1] },
      max_altitude: 6.35,
      max_distance: 31,
      clearance: 0.63,
      obstacles: [
        { id: "rear-block", min: [-6.2, -6.8, -3.25], max: [-0.4, -3.9, 3.7] },
        { id: "side-block", min: [1.7, -10.6, -3.25], max: [3.2, -7.8, 1.8] },
      ],
    });
    const { attempts, snapshot } = runPlan(scene);
    expectDistinctTriple(snapshot, scene);
    expect(attempts.some(({ anchors }) => anchors.length === 2 && anchors[0][1] > anchors[1][1])).toBe(true);
  });

  test("behaves deterministically across independent runs", () => {
    const scene = readCase("a");
    const options = { maxAttempts: 6 };
    expect(runPlan(scene, options)).toEqual(runPlan(scene, options));
  });

  test("bounds search work per call and stops at the requested attempt count", () => {
    const { attempts, snapshot } = runPlan(readCase("a"), { maxAttempts: 2, maxExpansionsPerSearch: 1 });
    expect(attempts.map(({ attempt }) => attempt)).toEqual([1, 2]);
    expect(attempts.every(({ outcome }) => outcome === "search_unsuccessful")).toBe(true);
    expect(snapshot).toMatchObject({ attempts: 2, internalSearches: 2, nodesExpanded: 2, attemptsRemaining: 0 });
    expect(() => new AlternativeRouteGenerator(readCase("a"), { maxAttempts: 13 })).toThrow(RangeError);
  });

  test("skips exactly repeated searches without dropping near-duplicate candidates", () => {
    const { attempts, snapshot } = runPlan(readCase("a"), { clearanceIncreasesM: [0, 0] });
    expect(attempts.slice(-2).map(({ outcome }) => outcome)).toEqual(["repeated_search", "repeated_search"]);
    expect(snapshot.comparisons.some(({ distinctness }) => distinctness.distinct === false)).toBe(true);
    expect(snapshot.candidates.length).toBeGreaterThan(snapshot.routes.length);
  });

  test("reports remaining work when stopped early and returns a valid partial selection", () => {
    const generator = new AlternativeRouteGenerator(readCase("a"));
    expect(generator.generateNext()?.outcome).toBe("retained");
    expect(generator.snapshot()).toMatchObject({
      routes: [{ id: 1 }], attempts: 1, internalSearches: 1, attemptsRemaining: 11, shortfall: "more_attempts_available",
    });
  });
});
