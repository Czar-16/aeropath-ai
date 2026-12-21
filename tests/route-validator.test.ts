import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { sceneSchema } from "../src/contracts.ts";
import type { EffectiveConstraints } from "../src/contracts.ts";
import { pointToAabbDistance } from "../src/geometry.ts";
import type { Point3 } from "../src/geometry.ts";
import { ROUTE_TOLERANCE_M, validateRoute } from "../src/route-validator.ts";

const caseA = sceneSchema.parse(JSON.parse(readFileSync(new URL("../fixtures/scenes/scene_a.json", import.meta.url), "utf8")));
const sample = JSON.parse(readFileSync(
  new URL("../fixtures/geometry/detours.json", import.meta.url), "utf8",
)) as {
  routes: { id: string; waypoints: Point3[]; length_m: number; min_clearance_m: number }[];
  rejected_routes: { id: string; waypoints: Point3[] }[];
};

const openSpace: EffectiveConstraints = {
  bounds: { min: [0, 0, 0], max: [10, 10, 10] },
  start: [0, 0, 0],
  goal: [2, 0, 0],
  max_altitude: 5,
  max_distance: 30,
  clearance: 0.5,
  obstacles: [],
  preference: "shortest",
};
const directRoute = [openSpace.start, openSpace.goal];

describe("route validation for supplied and unseen scenes", () => {
  test.each(sample.routes)("accepts Case A route $id and retains unrounded metrics", (route) => {
    const result = validateRoute(route.waypoints, caseA);
    expect(result.status).toBe("valid");
    expect(result.checks).toEqual({
      start: true, goal: true, bounds: true, altitude: true, distance: true, obstacle_clearance: true,
    });
    expect(result.issues).toEqual([]);
    expect(result.metrics?.length_m?.toFixed(3)).toBe(route.length_m.toFixed(3));
    expect(result.metrics?.length_m).not.toBe(route.length_m);
    expect(result.metrics?.min_clearance_m).toBeCloseTo(route.min_clearance_m, 3);
  });

  test("rejects the supplied direct route even though both endpoints have enough clearance", () => {
    const { waypoints } = sample.rejected_routes[0];
    expect(waypoints.every((point) => pointToAabbDistance(point, caseA.obstacles[0]) >= caseA.clearance)).toBe(true);

    const result = validateRoute(waypoints, caseA);
    expect(result.status).toBe("invalid");
    expect(result.checks?.obstacle_clearance).toBe(false);
    expect(result.metrics).toEqual({ length_m: 14, min_clearance_m: 0 });
    expect(result.issues).toEqual([{
      check: "obstacle_clearance",
      message: expect.stringContaining('Segment 1 comes within 0 m of obstacle "O1"'),
    }]);
  });

  test("validates an unseen scene with shifted bounds, negative altitude and a different obstacle", () => {
    const unseen = sceneSchema.parse({
      id: "shifted",
      bounds: { min: [-20, -8, -6], max: [-10, 0, -2] },
      start: [-19, -6, -4],
      goal: [-11, -6, -4],
      max_altitude: -4,
      max_distance: 8,
      clearance: 0.5,
      obstacles: [{ id: "thin", min: [-16, -5.5, -5], max: [-14, -5.5, -3] }],
    });
    const result = validateRoute([unseen.start, unseen.goal], unseen);
    expect(result.status).toBe("valid");
    expect(result.metrics).toEqual({ length_m: 8, min_clearance_m: 0.5 });
  });
});

describe("candidate shape, endpoints and limits", () => {
  test.each([
    { route: [[ROUTE_TOLERANCE_M / 2, 0, 0], openSpace.goal], failed: "start" },
    { route: [openSpace.start, [2 + ROUTE_TOLERANCE_M / 2, 0, 0]], failed: "goal" },
  ])("requires an exact $failed even within the metric tolerance", ({ route, failed }) => {
    const result = validateRoute(route, openSpace);
    expect(result.status).toBe("invalid");
    expect(result.issues.map((issue) => issue.check)).toEqual([failed]);
  });

  test.each([0, 1, 31])("rejects a candidate with %i waypoints before measuring geometry", (count) => {
    const result = validateRoute(Array.from({ length: count }, () => openSpace.start), openSpace);
    expect(result.status).toBe("invalid_candidate");
    expect(result.issues[0].check).toBe("waypoint_count");
    expect(result.checks).toBeNull();
    expect(result.metrics).toBeNull();
  });

  test("accepts exactly 30 waypoints", () => {
    const route = [...Array.from({ length: 29 }, () => openSpace.start), openSpace.goal];
    expect(validateRoute(route, openSpace).status).toBe("valid");
  });

  test.each([
    { description: "null", candidate: null },
    { description: "an object", candidate: { waypoints: directRoute } },
    { description: "a short tuple", candidate: [[0, 0], openSpace.goal] },
    { description: "NaN", candidate: [[NaN, 0, 0], openSpace.goal] },
    { description: "Infinity", candidate: [openSpace.start, [0, 0, Infinity]] },
  ])("rejects $description as a waypoint input without measuring geometry", ({ candidate }) => {
    const result = validateRoute(candidate, openSpace);
    expect(result.status).toBe("invalid_candidate");
    expect(result.issues[0].check).toBe("waypoints");
    expect(result.metrics).toBeNull();
  });

  test("collects independent waypoint bounds, altitude and length failures", () => {
    const result = validateRoute([openSpace.start, [-1, 0, 6], openSpace.goal], {
      ...openSpace, max_distance: 2,
    });
    expect(result.status).toBe("invalid");
    expect(result.checks).toMatchObject({ bounds: false, altitude: false, distance: false });
    expect(result.issues.map((issue) => issue.check)).toEqual(["bounds", "altitude", "distance"]);
    expect(result.issues[0].message).toContain("Waypoint 2");
  });

  test("accepts waypoints exactly on an inclusive bounds face and altitude cap", () => {
    const result = validateRoute([openSpace.start, [10, 0, 5], openSpace.goal], openSpace);
    expect(result.status).toBe("valid");
    expect(result.checks).toMatchObject({ bounds: true, altitude: true });
  });

  test("keeps well-formed but impossible constraints separate from an invalid candidate", () => {
    const scene = sceneSchema.parse({ ...openSpace, id: "low-cap", max_altitude: -1 });
    const result = validateRoute(directRoute, scene);
    expect(result.status).toBe("invalid");
    expect(result.issues.map((issue) => issue.check)).toEqual(["altitude"]);
  });
});

describe("metric tolerance", () => {
  test.each([
    { offset: ROUTE_TOLERANCE_M, passes: true },
    { offset: ROUTE_TOLERANCE_M * 1.5, passes: false },
  ])("applies the bounds and altitude tolerance at a $offset m excess", ({ offset, passes }) => {
    const result = validateRoute([openSpace.start, [-offset, 10 + offset, 5 + offset], openSpace.goal], {
      ...openSpace, max_distance: 50,
    });
    expect(result.checks).toMatchObject({ bounds: passes, altitude: passes, distance: true });
  });

  test.each([
    { length: 2, passes: true },
    { length: 2 + ROUTE_TOLERANCE_M, passes: true },
    { length: 2 + ROUTE_TOLERANCE_M * 1.5, passes: false },
  ])("applies the distance tolerance to $length m with a 2 m limit", ({ length, passes }) => {
    const goal: Point3 = [length, 0, 0];
    const result = validateRoute([openSpace.start, goal], { ...openSpace, goal, max_distance: 2 });
    expect(result.checks?.distance).toBe(passes);
    expect(result.metrics?.length_m).toBe(length);
  });

  test.each([
    { gap: 0.5, passes: true },
    { gap: 0.5 - ROUTE_TOLERANCE_M, passes: true },
    { gap: 0.5 - ROUTE_TOLERANCE_M * 1.5, passes: false },
    { gap: 0.25, passes: false },
  ])("checks a $gap m actual gap against a 0.5 m requirement", ({ gap, passes }) => {
    const result = validateRoute(directRoute, {
      ...openSpace,
      obstacles: [{ id: "near", min: [0.75, gap, -1], max: [1.25, 1, 1] }],
    });
    expect(result.checks?.obstacle_clearance).toBe(passes);
    expect(result.metrics?.min_clearance_m).toBe(gap);
    expect(result.status).toBe(passes ? "valid" : "invalid");
  });
});

describe("obstacle and degenerate route cases", () => {
  test("uses the closest segment–obstacle pair and identifies it in the reason", () => {
    const route = [openSpace.start, [1, 0, 0], openSpace.goal];
    const result = validateRoute(route, {
      ...openSpace,
      obstacles: [
        { id: "far", min: [0, 1.5, 0], max: [0.5, 2, 1] },
        { id: "near", min: [1.5, 0.2, 0], max: [2, 1, 1] },
      ],
    });
    expect(result.metrics?.min_clearance_m).toBe(0.2);
    expect(result.issues[0].message).toContain('Segment 2 comes within 0.2 m of obstacle "near"');
  });

  test("uses a null internal clearance metric for an empty obstacle list", () => {
    const result = validateRoute(directRoute, openSpace);
    expect(result.status).toBe("valid");
    expect(result.checks?.obstacle_clearance).toBe(true);
    expect(result.metrics).toEqual({ length_m: 2, min_clearance_m: null });
    expect(JSON.parse(JSON.stringify(result.metrics))).toEqual(result.metrics);
  });

  test("a zero clearance requirement permits intersections under the literal distance rule", () => {
    const result = validateRoute([caseA.start, caseA.goal], { ...caseA, clearance: 0 });
    expect(result.status).toBe("valid");
    expect(result.checks?.obstacle_clearance).toBe(true);
    expect(result.metrics?.min_clearance_m).toBe(0);
  });

  test("an intersection fails once the required clearance exceeds the tolerance", () => {
    const route = [caseA.start, caseA.goal];
    expect(validateRoute(route, { ...caseA, clearance: ROUTE_TOLERANCE_M }).status).toBe("valid");
    expect(validateRoute(route, { ...caseA, clearance: ROUTE_TOLERANCE_M * 1.5 }).status).toBe("invalid");
  });

  test("validates a zero-length route at a safe point and rejects the same point with inadequate clearance", () => {
    const position: Point3 = [0, 0, 0];
    const constraints = {
      ...openSpace, goal: position,
      obstacles: [{ id: "point", min: [0, 0, 0.5] as const, max: [0, 0, 0.5] as const }],
    };
    const route = [position, position];
    const result = validateRoute(route, constraints);
    expect(result.status).toBe("valid");
    expect(result.metrics).toEqual({ length_m: 0, min_clearance_m: 0.5 });
    expect(validateRoute(route, { ...constraints, clearance: 0.6 }).checks?.obstacle_clearance).toBe(false);
  });

  test("returns a finite-safe diagnostic when the route length overflows", () => {
    const start: Point3 = [-1e308, 0, 0];
    const goal: Point3 = [1e308, 0, 0];
    const result = validateRoute([start, goal], {
      ...openSpace, start, goal, bounds: { min: start, max: goal }, max_distance: 1e308,
    });
    expect(result.metrics).toEqual({ length_m: null, min_clearance_m: null });
    expect(result.issues).toEqual([{ check: "distance", message: expect.stringContaining("finite number") }]);
  });

  test("returns a finite-safe diagnostic when obstacle clearance overflows", () => {
    const start: Point3 = [-1e308, 0, 0];
    const goal: Point3 = [-1e308, 1, 0];
    const farPoint: Point3 = [1e308, 0, 0];
    const result = validateRoute([start, goal], {
      ...openSpace, start, goal, bounds: { min: start, max: goal },
      obstacles: [{ id: "far", min: farPoint, max: farPoint }],
    });
    expect(result.metrics).toEqual({ length_m: 1, min_clearance_m: null });
    expect(result.issues).toEqual([{ check: "obstacle_clearance", message: expect.stringContaining("finite number") }]);
  });
});
