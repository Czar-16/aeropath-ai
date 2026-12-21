import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  distance3D,
  interpolatePoint,
  pointToAabbDistance,
  pointToPolylineDistance,
  pointToSegmentDistance,
  polylineLength,
  samplePolyline,
  segmentToAabbDistance,
} from "../src/geometry.ts";
import type { Aabb, Point3 } from "../src/geometry.ts";

const unitBox: Aabb = { min: [0, 0, 0], max: [1, 1, 1] };

describe("point and polyline basics", () => {
  test("uses all three coordinate differences and is symmetric", () => {
    const a: Point3 = [-1, 2, 3];
    const b: Point3 = [1, 5, 9];
    expect(distance3D(a, b)).toBe(7);
    expect(distance3D(b, a)).toBe(7);
    expect(distance3D(a, a)).toBe(0);
  });

  test("adds each segment length, including a repeated waypoint", () => {
    expect(polylineLength([[0, 0, 0], [3, 4, 0], [3, 4, 0], [3, 4, 12]])).toBe(17);
    expect(polylineLength([[1, 2, 3]])).toBe(0);
    expect(polylineLength([])).toBe(0);
  });

  test("interpolates all axes and preserves the endpoints", () => {
    const start: Point3 = [2, 4, -2];
    const end: Point3 = [6, 0, 10];
    expect(interpolatePoint(start, end, 0.25)).toEqual([3, 3, 1]);
    expect(interpolatePoint(start, end, 0)).toEqual(start);
    expect(interpolatePoint(start, end, 1)).toEqual(end);
  });
});

describe("pointToAabbDistance", () => {
  test("returns zero inside and on the boundary", () => {
    expect(pointToAabbDistance([0.5, 0.5, 0.5], unitBox)).toBe(0);
    expect(pointToAabbDistance([1, 0.25, 0.5], unitBox)).toBe(0);
    expect(pointToAabbDistance([1, 1, 1], unitBox)).toBe(0);
  });

  test("clamps outside coordinates to the nearest face, edge, or corner", () => {
    expect(pointToAabbDistance([2, 0.5, 0.5], unitBox)).toBe(1);
    expect(pointToAabbDistance([-3, 5, 0.5], unitBox)).toBe(5);
    expect(pointToAabbDistance([-2, 4, 7], unitBox)).toBe(7);
  });
});

describe("segmentToAabbDistance", () => {
  test("detects a crossing with two clear endpoints", () => {
    const start: Point3 = [-2, 0.5, 0.5];
    const end: Point3 = [3, 0.5, 0.5];
    expect(pointToAabbDistance(start, unitBox)).toBe(2);
    expect(pointToAabbDistance(end, unitBox)).toBe(2);
    expect(segmentToAabbDistance(start, end, unitBox)).toBe(0);
    expect(segmentToAabbDistance(end, start, unitBox)).toBe(0);
  });

  test("returns the exact 0.5 m clearance of a segment parallel to a face", () => {
    expect(segmentToAabbDistance([-1, 1.5, 0.5], [2, 1.5, 0.5], unitBox)).toBe(0.5);
  });

  test("computes Euclidean clearance diagonally past edges and corners", () => {
    const edgeClearance = segmentToAabbDistance([-0.4, -0.4, -1], [-0.4, -0.4, 2], unitBox);
    const cornerClearance = segmentToAabbDistance([-0.4, -0.4, -1], [-0.4, -0.4, -0.1], unitBox);
    expect(edgeClearance).toBeCloseTo(Math.sqrt(0.32), 14);
    expect(cornerClearance).toBeCloseTo(Math.sqrt(0.33), 14);
    expect(edgeClearance).toBeGreaterThan(0.5);
    expect(cornerClearance).toBeGreaterThan(0.5);
  });

  test("minimizes inside an interval when the closest point is not its midpoint", () => {
    const start: Point3 = [-2, 0, 0.5];
    const end: Point3 = [0, -1, 0.5];
    // On this segment, the squared distance is 4(1 - t)² + t².
    // The minimum is at t = 4/5, at squared distance 4/5.
    expect(segmentToAabbDistance(start, end, unitBox)).toBeCloseTo(2 / Math.sqrt(5), 14);
    expect(segmentToAabbDistance(end, start, unitBox)).toBeCloseTo(2 / Math.sqrt(5), 14);
  });

  test("also considers segment endpoints and isolated face-plane contacts", () => {
    expect(segmentToAabbDistance([2, 0.5, 0.5], [3, 0.5, 0.5], unitBox)).toBe(1);
    expect(segmentToAabbDistance([-1, 1, 0.5], [1, -1, 0.5], unitBox)).toBe(0);
  });

  test("treats a zero-length segment as a single point", () => {
    expect(segmentToAabbDistance([0.5, 0.5, 0.5], [0.5, 0.5, 0.5], unitBox)).toBe(0);
    expect(segmentToAabbDistance([2, 0.5, 0.5], [2, 0.5, 0.5], unitBox)).toBe(1);
  });

  test("handles boxes that collapse to a rectangle, a line, or a point", () => {
    const rectangle: Aabb = { min: [1, 0, 0], max: [1, 2, 2] };
    const line: Aabb = { min: [1, 1, 0], max: [1, 1, 2] };
    const point: Aabb = { min: [1, 1, 1], max: [1, 1, 1] };
    expect(segmentToAabbDistance([0, 0.5, 0.5], [2, 0.5, 0.5], rectangle)).toBe(0);
    expect(segmentToAabbDistance([0, 0, 0.5], [2, 0, 0.5], line)).toBe(1);
    expect(segmentToAabbDistance([0, 0, 0], [2, 2, 2], point)).toBe(0);
    expect(segmentToAabbDistance([0, 0, 0], [2, 0, 0], point)).toBe(Math.SQRT2);
  });
});

describe("distance to a segment or polyline", () => {
  test("uses the perpendicular projection when it falls within the segment", () => {
    expect(pointToSegmentDistance([2, 3, 4], [0, 0, 0], [4, 0, 0])).toBe(5);
    expect(pointToSegmentDistance([0, 2, 0], [0, 0, 0], [2, 2, 0])).toBeCloseTo(Math.SQRT2, 14);
  });

  test("clamps the projection to the endpoints and handles a zero-length segment", () => {
    expect(pointToSegmentDistance([-2, 0, 0], [0, 0, 0], [4, 0, 0])).toBe(2);
    expect(pointToSegmentDistance([7, 0, 0], [0, 0, 0], [4, 0, 0])).toBe(3);
    expect(pointToSegmentDistance([3, 4, 0], [0, 0, 0], [0, 0, 0])).toBe(5);
  });

  test("finds the closest point on any segment of the polyline", () => {
    const route: Point3[] = [[0, 0, 0], [4, 0, 0], [4, 4, 0]];
    expect(pointToPolylineDistance([3, 2, 0], route)).toBe(1);
    expect(pointToPolylineDistance([4, 2, 0], route)).toBe(0);
    expect(pointToPolylineDistance([1, 2, 3], [[1, 2, 4]])).toBe(1);
    expect(pointToPolylineDistance([1, 2, 3], [])).toBe(Infinity);
  });
});

describe("samplePolyline", () => {
  test("keeps one distance counter across turns and includes a final partial interval", () => {
    const route: Point3[] = [[0, 0, 0], [3, 0, 0], [3, 4, 0]];
    expect([...samplePolyline(route, 2)]).toEqual([
      [0, 0, 0], [2, 0, 0], [3, 1, 0], [3, 3, 0], [3, 4, 0],
    ]);
  });

  test("uses the default 0.02 m interval by default", () => {
    const route: Point3[] = [[0, 0, 0], [0.03, 0, 0], [0.03, 0.025, 0]];
    const samples = [...samplePolyline(route)];
    expect(samples).toHaveLength(4);
    expect(samples[0]).toEqual(route[0]);
    expect(samples[1]).toEqual([0.02, 0, 0]);
    expect(samples[2][0]).toBe(0.03);
    expect(samples[2][1]).toBeCloseTo(0.01, 14);
    expect(samples[2][2]).toBe(0);
    expect(samples[3]).toEqual(route[2]);
  });

  test("includes joins and the final endpoint once when they align with a sample", () => {
    const route: Point3[] = [[0, 0, 0], [2, 0, 0], [2, 0, 0], [2, 2, 0]];
    expect([...samplePolyline(route, 2)]).toEqual([[0, 0, 0], [2, 0, 0], [2, 2, 0]]);
  });

  test("handles short, empty, and zero-length polylines", () => {
    expect([...samplePolyline([[0, 0, 0], [0.01, 0, 0]])]).toEqual([[0, 0, 0], [0.01, 0, 0]]);
    expect([...samplePolyline([])]).toEqual([]);
    expect([...samplePolyline([[1, 2, 3]])]).toEqual([[1, 2, 3]]);
    expect([...samplePolyline([[1, 2, 3], [1, 2, 3]])]).toEqual([[1, 2, 3]]);
  });

  test.each([0, -1, NaN, Infinity])("rejects an invalid interval of %s", (interval) => {
    expect(() => [...samplePolyline([[0, 0, 0]], interval)]).toThrow(RangeError);
  });
});

describe("independently measured detours", () => {
  const scene = JSON.parse(readFileSync(new URL("../fixtures/scenes/scene_a.json", import.meta.url), "utf8")) as {
    obstacles: Aabb[];
  };
  const sample = JSON.parse(
    readFileSync(new URL("../fixtures/geometry/detours.json", import.meta.url), "utf8"),
  ) as {
    routes: { id: string; waypoints: Point3[]; length_m: number; min_clearance_m: number }[];
    rejected_routes: { id: string; waypoints: Point3[] }[];
  };

  // In each route the two outer legs mirror each other. In the XY plane
  // (R1/R2) or XZ plane (R3), each outer leg's closest point to the box is
  // its perpendicular projection from a box corner. The 2D cross product
  // divided by the leg length gives that distance independently.
  test.each([
    { id: "R1", leg: Math.hypot(4.75, 3.35), middle: 4.5, outerClearance: 6.3, minimum: 1.15 },
    { id: "R2", leg: Math.hypot(4.75, 3.65), middle: 4.5, outerClearance: 4.95, minimum: 0.85 },
    { id: "R3", leg: Math.hypot(4.75, 4), middle: 4.5, outerClearance: 8.125, minimum: 1.5 },
  ])("reproduces the length and minimum clearance of $id", (expected) => {
    const route = sample.routes.find(({ id }) => id === expected.id);
    if (!route) throw new Error(`Missing sample route ${expected.id}`);
    const [start, firstTurn, lastTurn, goal] = route.waypoints;
    const [obstacle] = scene.obstacles;
    const firstClearance = segmentToAabbDistance(start, firstTurn, obstacle);
    const middleClearance = segmentToAabbDistance(firstTurn, lastTurn, obstacle);
    const lastClearance = segmentToAabbDistance(lastTurn, goal, obstacle);
    const length = polylineLength(route.waypoints);

    expect(length).toBeCloseTo(2 * expected.leg + expected.middle, 13);
    expect(firstClearance).toBeCloseTo(expected.outerClearance / expected.leg, 13);
    expect(middleClearance).toBeCloseTo(expected.minimum, 13);
    expect(lastClearance).toBeCloseTo(expected.outerClearance / expected.leg, 13);
    expect(Number(length.toFixed(3))).toBe(route.length_m);
    expect(Number(Math.min(firstClearance, middleClearance, lastClearance).toFixed(3)))
      .toBe(route.min_clearance_m);
  });

  test("the rejected direct route has length 14 m and crosses the box", () => {
    const rejected = sample.rejected_routes.find(({ id }) => id === "X1");
    if (!rejected) throw new Error("Missing sample route X1");
    expect(polylineLength(rejected.waypoints)).toBe(14);
    expect(segmentToAabbDistance(rejected.waypoints[0], rejected.waypoints[1], scene.obstacles[0]))
      .toBe(0);
  });
});
