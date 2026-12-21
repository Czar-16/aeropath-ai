import { describe, expect, test } from "vitest";
import type { EffectiveConstraints } from "../src/contracts.ts";
import type { Point3 } from "../src/geometry.ts";
import { decideResultStatus } from "../src/result-status.ts";
import { RouteCandidatePool } from "../src/route-candidates.ts";

const scene: EffectiveConstraints = {
  start: [0, 0, 0],
  goal: [8, 0, 0],
  bounds: { min: [0, -4, -4], max: [8, 4, 4] },
  max_altitude: 4,
  max_distance: 12,
  clearance: 0.5,
  obstacles: [],
  preference: "shortest",
};
const direct = [scene.start, scene.goal];
const via = (...waypoints: Point3[]) => [scene.start, ...waypoints, scene.goal];

describe("valid candidate pool and pairwise-distinct selection", () => {
  test("selects a triple even when the shortest route is too close to every member", () => {
    const pool = new RouteCandidatePool(scene);
    pool.consider(direct);
    pool.consider(via([4, 1.35, 0]));
    pool.consider(via([4, -1.35, 0]));
    pool.consider(via([4, 0, 1.35]));

    const selection = pool.select();
    expect(selection.candidates).toHaveLength(4);
    // Greedy selection starting at candidate 1 would find only one route.
    expect(selection.comparisons.filter(({ aId }) => aId === 1).every(({ distinctness }) => !distinctness.distinct)).toBe(true);
    expect(selection.routes.map(({ id }) => id)).toEqual([3, 4, 2]);
    const triplePairs = selection.comparisons.filter(({ aId }) => aId !== 1);
    expect(triplePairs).toHaveLength(3);
    expect(triplePairs.every(({ distinctness }) => distinctness.distinct === true)).toBe(true);
  });

  test.each(["shortest", "clearance"] as const)("selects the audit's distinct trio for %s even when the top singleton is ineligible", (preference) => {
    const start: Point3 = [0, 5, 5];
    const goal: Point3 = [10, 5, 5];
    const lateral = (y: number, z: number): Point3[] => [start, [3, y, z], [7, y, z], goal];
    const winner = [start, goal];
    const alternatives = [lateral(6.35, 5), lateral(4.325, 6.17), lateral(4.325, 3.83)];
    const constraints: EffectiveConstraints = {
      start, goal, bounds: { min: [0, 0, 0], max: [10, 10, 10] },
      max_altitude: 10, max_distance: 25, clearance: 0.2, preference,
      obstacles: [
        { id: "aboveY", min: [4, 6.8, 4.9], max: [6, 6.9, 5.1] },
        { id: "upperZ", min: [4, 3.8, 6.6], max: [6, 4.2, 6.7] },
        { id: "lowerZ", min: [4, 3.8, 3.3], max: [6, 4.2, 3.4] },
      ],
    };
    for (const order of [[winner, ...alternatives], [...alternatives].reverse().concat([winner])]) {
      const pool = new RouteCandidatePool(constraints);
      for (const route of order) expect(pool.consider(route).outcome).toBe("retained");
      const selection = pool.select();
      const directCandidate = selection.candidates.find(({ waypoints }) => waypoints.length === 2)!;
      expect(directCandidate.metrics.min_clearance_m).toBeGreaterThan(1.7);
      expect(selection.comparisons.filter(({ aId, bId }) => aId === directCandidate.id || bId === directCandidate.id)
        .map(({ distinctness }) => distinctness.distinct)).toEqual([false, false, false]);
      expect(selection.routes.map(({ waypoints }) => waypoints)).toEqual([alternatives[0], alternatives[2], alternatives[1]]);
      for (const attempts of [4, 12]) {
        expect(decideResultStatus({ attempts, selection, feasibility: { status: "unknown" } }))
          .toMatchObject({ status: "ok", recommendedRouteId: selection.routes[0].id });
      }
    }
  });

  test("selects all three validated routes from the audit's 500 m fixture", () => {
    const start: Point3 = [0, 10, 10];
    const goal: Point3 = [500, 10, 10];
    const pool = new RouteCandidatePool({ ...scene, start, goal, max_altitude: 20,
      bounds: { min: [0, 0, 0], max: [500, 20, 20] }, max_distance: 600 });
    expect(pool.consider([start, goal]).outcome).toBe("retained");
    for (const y of [2, 18]) {
      expect(pool.consider([start, [200, y, 10], [300, y, 10], goal]).outcome).toBe("retained");
    }
    const selection = pool.select();
    expect(selection.comparisons.map(({ distinctness }) => distinctness.distinct)).toEqual([true, true, true]);
    expect(selection.routes.map(({ id }) => id)).toEqual([1, 2, 3]);
    expect(decideResultStatus({ attempts: 3, selection, feasibility: { status: "unknown" } })?.status).toBe("ok");
  });

  test("reuses pair measurements when more candidates are added or a preference changes", () => {
    const pool = new RouteCandidatePool(scene);
    pool.consider(direct);
    pool.consider(via([4, 1.35, 0]));
    const previouslyMeasured = pool.select().comparisons[0];
    pool.consider(via([4, -1.35, 0]));

    const selection = pool.select("clearance");
    expect(selection.comparisons).toHaveLength(3);
    expect(selection.comparisons[0]).toBe(previouslyMeasured);
    expect(selection.routes.map(({ id }) => id)).toEqual([3, 2]);
  });

  test("rejects an invalid candidate and enforces the pool capacity", () => {
    const pool = new RouteCandidatePool(scene, 1);
    expect(pool.consider(via([4, 4.1, 0]))).toMatchObject({
      outcome: "invalid", validation: { status: "invalid", checks: { bounds: false } },
    });
    expect(pool.consider(direct).outcome).toBe("retained");
    expect(pool.consider(via([4, 2, 0])).outcome).toBe("pool_full");
    expect(pool.select()).toMatchObject({ candidates: [{ id: 1 }], routes: [{ id: 1 }], comparisons: [] });
  });

  test("keeps the validated geometry stable when the caller changes its input", () => {
    const pool = new RouteCandidatePool(scene);
    const anchor: [number, number, number] = [4, 2, 0];
    const route = via(anchor);
    pool.consider(route);
    anchor[1] = 50;
    route.pop();
    expect(pool.select().routes[0].waypoints).toEqual(via([4, 2, 0]));
  });

  test("breaks a shortest-distance tie by the higher clearance", () => {
    const pool = new RouteCandidatePool({
      ...scene, obstacles: [{ id: "point", min: [4, 1, 0], max: [4, 1, 0] }],
    });
    pool.consider(direct);
    pool.consider(via([4, -0.05, 0]));
    pool.consider(via([4, -0.1, 0]));

    expect(pool.select("shortest").routes.map(({ id }) => id)).toEqual([2]);
    expect(pool.select("clearance").routes.map(({ id }) => id)).toEqual([3]);
  });

  test("breaks a clearance tie by the shorter length", () => {
    const pool = new RouteCandidatePool({
      ...scene, obstacles: [{ id: "point", min: [4, 1, 0], max: [4, 1, 0] }],
    });
    pool.consider(via([4, -0.0006, 0]));
    pool.consider(direct);
    expect(pool.select("clearance").routes.map(({ id }) => id)).toEqual([2]);
  });

  test("ranks the same distinct triple by ascending length or descending clearance", () => {
    const pool = new RouteCandidatePool({
      ...scene, obstacles: [{ id: "point", min: [4, -1, 0], max: [4, -1, 0] }],
    });
    pool.consider(via([4, 4, 0]));
    pool.consider(direct);
    pool.consider(via([4, 2, 0]));
    expect(pool.select("shortest").routes.map(({ id }) => id)).toEqual([2, 3, 1]);
    expect(pool.select("clearance").routes.map(({ id }) => id)).toEqual([1, 3, 2]);
  });

  test.each([[0.001, 1], [0.0011, 2]])("compares a clearance difference of %f m at the primary tie boundary", (offset, id) => {
    const pool = new RouteCandidatePool({
      ...scene, obstacles: [{ id: "point", min: [4, -1, 0], max: [4, -1, 0] }],
    });
    pool.consider(direct);
    pool.consider(via([3, offset, 0], [5, offset, 0]));
    expect(pool.select("clearance").routes[0].id).toBe(id);
  });

  test("ranks a chain of overlapping primary ties independently of insertion order", () => {
    const constraints: EffectiveConstraints = {
      ...scene, obstacles: [{ id: "point", min: [4, -1, 0], max: [4, -1, 0] }],
    };
    const middle = via([3, 0.0006, 0], [5, 0.0006, 0]);
    const highestClearance = via([3, 0.0012, 0], [5, 0.0012, 0]);
    for (const insertionOrder of [[direct, middle, highestClearance], [highestClearance, middle, direct]]) {
      const pool = new RouteCandidatePool(constraints);
      for (const route of insertionOrder) pool.consider(route);
      expect(pool.select("clearance").routes[0].waypoints).toEqual(middle);
    }
  });

  test("uses fewer waypoints, then lexicographic waypoint order in a metric tie", () => {
    const pool = new RouteCandidatePool(scene);
    pool.consider(via([2, -0.1, 0], [4, -0.2, 0]));
    pool.consider(via([4, 0.2, 0]));
    pool.consider(via([4, -0.2, 0]));
    expect(pool.select().routes.map(({ id }) => id)).toEqual([3]);
  });
});
