import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { sceneSchema } from "../src/contracts.ts";
import type { EffectiveConstraints } from "../src/contracts.ts";
import { pointToAabbDistance, segmentToAabbDistance } from "../src/geometry.ts";
import type { Point3 } from "../src/geometry.ts";
import { DEFAULT_SEARCH_PROFILE, FINE_SEARCH_PROFILE, generateRoute } from "../src/pathfinder.ts";
import type { RouteSearchResult } from "../src/pathfinder.ts";
import { MAX_WAYPOINTS, ROUTE_TOLERANCE_M, validateRoute } from "../src/route-validator.ts";

const detourScene: EffectiveConstraints = {
  bounds: { min: [0, 0, 0], max: [8, 6, 4] },
  start: [1, 3, 1],
  goal: [7, 3, 1],
  max_altitude: 4,
  max_distance: 20,
  clearance: 0.5,
  obstacles: [{ id: "box", min: [3, 2, 0], max: [5, 4, 2] }],
  preference: "shortest",
};

const overpass: EffectiveConstraints = {
  ...detourScene,
  bounds: { min: [0, 3, 0], max: [8, 3, 4] },
  start: [0.63, 3, 0.73],
  goal: [7.37, 3, 0.73],
  max_altitude: 2.37,
  obstacles: [{ id: "overpass", min: [3, 2, 0], max: [5, 4, 1.87] }],
};

function readCase(id: string) {
  return sceneSchema.parse(JSON.parse(readFileSync(new URL(`../fixtures/scenes/scene_${id}.json`, import.meta.url), "utf8")));
}

function expectValidRoute(
  result: RouteSearchResult,
  scene: EffectiveConstraints,
): Extract<RouteSearchResult, { found: true }> {
  expect(result.found, JSON.stringify(result.diagnostics)).toBe(true);
  if (!result.found) throw new Error(result.diagnostics.message);
  expect(result.waypoints[0]).toEqual(scene.start);
  expect(result.waypoints.at(-1)).toEqual(scene.goal);
  expect(result.waypoints.length).toBeGreaterThanOrEqual(2);
  expect(result.waypoints.length).toBeLessThanOrEqual(MAX_WAYPOINTS);
  const validation = validateRoute(result.waypoints, scene);
  expect(validation.status).toBe("valid");
  expect(result.metrics).toEqual(validation.metrics);
  for (let i = 1; i < result.waypoints.length; i++) {
    for (const box of scene.obstacles) {
      expect(segmentToAabbDistance(result.waypoints[i - 1], result.waypoints[i], box))
        .toBeGreaterThanOrEqual(result.diagnostics.searchClearanceM - ROUTE_TOLERANCE_M);
    }
  }
  return result;
}

describe("deterministic route generation", () => {
  test("returns the direct route with no grid allocations or expansions in open space", () => {
    const scene = { ...detourScene, obstacles: [], max_distance: 6 };
    const route = expectValidRoute(generateRoute(scene, { profile: { maxExpansions: 0 } }), scene);
    expect(route.waypoints).toEqual([scene.start, scene.goal]);
    expect(route.metrics).toEqual({ length_m: 6, min_clearance_m: null });
    expect(route.diagnostics).toMatchObject({
      method: "direct", nodesExpanded: 0, gridAxisCounts: null, rawWaypointCount: 2,
    });
  });

  test("accepts a zero-length direct route with two exact endpoints", () => {
    const scene = { ...detourScene, goal: detourScene.start };
    const route = expectValidRoute(generateRoute(scene), scene);
    expect(route.waypoints).toEqual([scene.start, scene.goal]);
    expect(route.metrics.length_m).toBe(0);
  });

  test("routes around a box and removes grid waypoints with safe shortcuts", () => {
    const scene = { ...detourScene, max_altitude: 1 };
    expect(validateRoute([scene.start, scene.goal], scene).status).toBe("invalid");
    const route = expectValidRoute(generateRoute(scene), scene);
    expect(route.diagnostics.method).toBe("astar");
    expect(route.waypoints.length).toBeGreaterThan(2);
    expect(route.waypoints.length).toBeLessThan(route.diagnostics.rawWaypointCount);
    expect(route.waypoints.some((point) => point[1] <= 1.5 || point[1] >= 4.5)).toBe(true);
    expect(route.metrics.length_m).toBeCloseTo(3 + 2 * Math.hypot(1.5, 1.5), 12);
  });

  test("takes the overpass when altitude permits it, including exact contact at the cap", () => {
    const route = expectValidRoute(generateRoute(overpass), overpass);
    expect(Math.max(...route.waypoints.map((point) => point[2]))).toBe(overpass.max_altitude);
    expect(route.metrics.min_clearance_m).toBeCloseTo(overpass.clearance, 12);
  });

  test("uses the same clearance tolerance as the validator at the altitude cap", () => {
    // There is no sideways or downward detour in this scene.
    const within = { ...overpass, max_altitude: overpass.max_altitude - ROUTE_TOLERANCE_M / 2 };
    const outside = { ...overpass, max_altitude: overpass.max_altitude - 2 * ROUTE_TOLERANCE_M };
    const route = expectValidRoute(generateRoute(within), within);
    expect(route.waypoints.every((point) => point[2] <= within.max_altitude)).toBe(true);
    expect(route.metrics.min_clearance_m).toBeLessThan(within.clearance);
    expect(generateRoute(outside)).toMatchObject({
      found: false, diagnostics: { reason: "grid_exhausted" },
    });
  });

  test("obeys the distance tolerance on direct routes", () => {
    const scene = { ...detourScene, obstacles: [], max_distance: 6 - ROUTE_TOLERANCE_M / 2 };
    expectValidRoute(generateRoute(scene), scene);
    expect(generateRoute({ ...scene, max_distance: 6 - 2 * ROUTE_TOLERANCE_M })).toMatchObject({
      found: false, diagnostics: { reason: "distance_budget", nodesExpanded: 0 },
    });
  });

  test("prunes branches when the estimated detour exceeds the distance budget", () => {
    const route = expectValidRoute(generateRoute(detourScene), detourScene);
    const tight = generateRoute({ ...detourScene, max_distance: 6.1 });
    expect(tight).toMatchObject({ found: false, diagnostics: { reason: "grid_exhausted" } });
    expect(tight.diagnostics.nodesExpanded).toBeGreaterThan(0);
    expect(tight.diagnostics.nodesExpanded).toBeLessThan(route.diagnostics.nodesExpanded);
  });

  test("rejects an unsafe diagonal even though both grid vertices are safe", () => {
    const scene: EffectiveConstraints = {
      ...detourScene,
      bounds: { min: [0, 0, 0], max: [1, 1, 0] },
      start: [0, 0, 0],
      goal: [1, 1, 0],
      max_distance: 2 - ROUTE_TOLERANCE_M / 2,
      clearance: 0.1,
      obstacles: [{ id: "diagonal-blocker", min: [0.49, 0.49, 0], max: [0.51, 0.51, 0] }],
    };
    expect(pointToAabbDistance(scene.start, scene.obstacles[0])).toBeGreaterThan(scene.clearance);
    expect(pointToAabbDistance(scene.goal, scene.obstacles[0])).toBeGreaterThan(scene.clearance);
    expect(segmentToAabbDistance(scene.start, scene.goal, scene.obstacles[0])).toBe(0);

    const route = expectValidRoute(generateRoute(scene, { profile: { maxCoordinatesPerAxis: 2 } }), scene);
    expect(route.waypoints).toHaveLength(3);
    expect(route.metrics.length_m).toBe(2);
  });

  test("uses an off-grid face offset to enter a passage exactly twice the clearance", () => {
    const scene: EffectiveConstraints = {
      ...detourScene,
      bounds: { min: [0, 0, 2], max: [8, 6, 2] },
      start: [0.63, 3.61, 2],
      goal: [7.37, 3.61, 2],
      obstacles: [
        { id: "lower", min: [3, 0, 2], max: [5, 1.83, 2] },
        { id: "upper", min: [3, 2.83, 2], max: [5, 6, 2] },
      ],
    };
    const route = expectValidRoute(generateRoute(scene), scene);
    expect(route.waypoints.some((point) => point[1] === 2.33)).toBe(true);
    expect(route.metrics.min_clearance_m).toBeCloseTo(0.5, 12);
  });

  test("preserves off-grid endpoints and respects the axis cap in an unseen scene", () => {
    const scene = sceneSchema.parse({
      ...detourScene, id: "shifted",
      bounds: { min: [-8.7, -5.1, -1.5], max: [6.2, 3.8, 4.25] },
      start: [-6.72, -0.37, 0.23],
      goal: [4.19, 0.86, 0.21],
      max_altitude: 3.12,
      obstacles: [{ id: "crate", min: [-2, -1.5, -1.5], max: [1, 2, 3.4] }],
    });
    const route = expectValidRoute(generateRoute(scene, { profile: { maxCoordinatesPerAxis: 7 } }), scene);
    expect(route.diagnostics.gridAxisCounts).toEqual([7, 7, 7]);
  });

  test("preserves a required endpoint within the validator's boundary tolerance", () => {
    const scene = { ...detourScene, start: [-ROUTE_TOLERANCE_M / 2, 3, 1] as const };
    const route = expectValidRoute(generateRoute(scene), scene);
    expect(route.diagnostics.method).toBe("astar");
  });

  test("chooses the same path, metrics and diagnostics on repeated runs", () => {
    const expected = generateRoute(detourScene);
    expectValidRoute(expected, detourScene);
    for (let i = 0; i < 3; i++) expect(generateRoute(detourScene)).toEqual(expected);
  });

  test("stops at the configured expansion budget", () => {
    expect(generateRoute(detourScene, { profile: { maxExpansions: 1 } })).toMatchObject({
      found: false, diagnostics: { reason: "expansion_limit", nodesExpanded: 1 },
    });
  });

  test("reports when required coordinates cannot fit the grid profile", () => {
    expect(generateRoute(detourScene, { profile: { maxCoordinatesPerAxis: 3 } })).toMatchObject({
      found: false, diagnostics: { reason: "grid_limit", nodesExpanded: 0, gridAxisCounts: null },
    });
  });

  test("reports a required point that exceeds the altitude limit", () => {
    const scene = { ...overpass, goal: [7, 3, 3] as const };
    expect(generateRoute(scene)).toMatchObject({
      found: false, diagnostics: { reason: "required_point_invalid", message: expect.stringContaining("Goal") },
    });
  });

  test("preserves the validator's literal zero-clearance behavior", () => {
    const scene = { ...detourScene, clearance: 0 };
    const route = expectValidRoute(generateRoute(scene), scene);
    expect(route.diagnostics.method).toBe("direct");
    expect(route.metrics.min_clearance_m).toBe(0);
  });
});

describe("configurable search inputs", () => {
  test("keeps required anchors in order when simplifying multiple legs", () => {
    const first: Point3 = [4, 0.72, 1];
    const second: Point3 = [5.8, 0.81, 1];
    const options = { requiredAnchors: [first, second], searchClearanceM: 0.75 };
    const route = expectValidRoute(generateRoute(detourScene, options), detourScene);
    const firstIndex = route.waypoints.indexOf(first);
    expect(firstIndex).toBeGreaterThan(0);
    expect(route.waypoints.indexOf(second)).toBeGreaterThan(firstIndex);
    expect(route.diagnostics.method).toBe("astar");
    expect(route.waypoints.length).toBeLessThan(route.diagnostics.rawWaypointCount);
    const bounded = generateRoute(detourScene, { ...options, profile: { maxExpansions: route.diagnostics.nodesExpanded - 1 } });
    expect(bounded).toMatchObject({ found: false, diagnostics: { reason: "expansion_limit" } });
  });

  test("uses a stricter search threshold even when the direct route passes scene validation", () => {
    const scene = { ...detourScene, start: [1, 1.5, 1] as const, goal: [7, 1.5, 1] as const };
    expect(generateRoute(scene).diagnostics).toMatchObject({ method: "direct" });
    const route = expectValidRoute(generateRoute(scene, { searchClearanceM: 0.75 }), scene);
    expect(route.diagnostics).toMatchObject({ searchClearanceM: 0.75, method: "astar" });
  });

  test("never lowers clearance below the scene requirement", () => {
    const result = generateRoute(detourScene, { searchClearanceM: 0 });
    expect(result).toEqual(generateRoute(detourScene));
  });

  test("reports a validation issue if the required waypoints already exceed the limit", () => {
    const requiredAnchors: Point3[] = Array.from({ length: MAX_WAYPOINTS - 1 }, (_, i) => [1.1 + i * 0.1, 1, 1]);
    expect(generateRoute({ ...detourScene, obstacles: [] }, { requiredAnchors })).toMatchObject({
      found: false,
      diagnostics: {
        reason: "candidate_rejected", nodesExpanded: 0, validationIssues: [{ check: "waypoint_count" }],
      },
    });
  });

  test("rejects invalid numeric profile options", () => {
    expect(() => generateRoute(detourScene, { profile: { resolutionM: 0 } })).toThrow(RangeError);
    expect(() => generateRoute(detourScene, { profile: { maxCoordinatesPerAxis: 1.5 } })).toThrow(RangeError);
    expect(() => generateRoute(detourScene, { profile: { maxExpansions: -1 } })).toThrow(RangeError);
    expect(() => generateRoute(detourScene, { searchClearanceM: NaN })).toThrow(RangeError);
  });
});

describe("supplied cases", () => {
  test.each(["a", "b"])("finds a validated route for Case %s", (id) => {
    const scene = readCase(id);
    const route = expectValidRoute(generateRoute(scene), scene);
    expect(route.diagnostics).toMatchObject({ profile: DEFAULT_SEARCH_PROFILE, method: "astar" });
  });

  test("the finer profile can simplify a grid path that exceeds the waypoint limit", () => {
    const scene = readCase("a");
    const route = expectValidRoute(generateRoute(scene, { profile: FINE_SEARCH_PROFILE }), scene);
    expect(route.diagnostics.profile.resolutionM).toBe(0.25);
    expect(route.diagnostics.rawWaypointCount).toBeGreaterThan(MAX_WAYPOINTS);
  });

  test("Case C exhausts the grid without a claim of geometric infeasibility", () => {
    const result = generateRoute(readCase("c"));
    expect(result).toMatchObject({
      found: false, diagnostics: { reason: "grid_exhausted", message: expect.stringContaining("grid") },
    });
    expect(result.diagnostics.nodesExpanded).toBeGreaterThan(0);
    expect(result.diagnostics.nodesExpanded).toBeLessThan(DEFAULT_SEARCH_PROFILE.maxExpansions);
    expect(result).not.toHaveProperty("waypoints");
  });
});
