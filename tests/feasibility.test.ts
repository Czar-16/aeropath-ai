import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { sceneSchema } from "../src/contracts.ts";
import type { EffectiveConstraints, Obstacle } from "../src/contracts.ts";
import { checkFeasibility } from "../src/feasibility.ts";
import type { Point3 } from "../src/geometry.ts";
import { ROUTE_TOLERANCE_M, validateRoute } from "../src/route-validator.ts";

const tolerance = ROUTE_TOLERANCE_M;
const scene: EffectiveConstraints = {
  start: [1, 5, 5],
  goal: [9, 5, 5],
  bounds: { min: [0, 0, 0], max: [10, 10, 10] },
  max_altitude: 10,
  max_distance: 50,
  clearance: 0.5,
  obstacles: [],
  preference: "shortest",
};

function wall(minY = -1, minZ = -1): Obstacle {
  return { id: "barrier", min: [4, minY, minZ], max: [6, 11, 11] };
}

function readCase(id: string) {
  const input = readFileSync(new URL(`../fixtures/scenes/scene_${id}.json`, import.meta.url), "utf8");
  return sceneSchema.parse(JSON.parse(input));
}

describe("endpoint, operating space, and distance proofs", () => {
  test.each(["start", "goal"] as const)("proves that %s is outside the tolerant bounds", (endpoint) => {
    const accepted: EffectiveConstraints = { ...scene, [endpoint]: [-tolerance, 5, 5] as const };
    expect(validateRoute([accepted.start, accepted.goal], accepted).status).toBe("valid");
    expect(checkFeasibility(accepted)).toEqual({ status: "unknown" });

    const outside: EffectiveConstraints = { ...scene, [endpoint]: [-2 * tolerance, 5, 5] as const };
    expect(checkFeasibility(outside)).toMatchObject({
      status: "proven_infeasible", code: "START_OR_GOAL_INVALID",
      evidence: { kind: "endpoint_bounds", endpoint, axis: 0, allowedMinM: -tolerance },
    });
  });

  test.each(["start", "goal"] as const)("proves that %s exceeds the tolerant altitude cap", (endpoint) => {
    const accepted: EffectiveConstraints = { ...scene, max_altitude: 5 - tolerance };
    expect(checkFeasibility(accepted)).toEqual({ status: "unknown" });
    expect(validateRoute([accepted.start, accepted.goal], accepted).status).toBe("valid");

    const outside = { ...accepted, [endpoint]: [scene[endpoint][0], 5, 5 + tolerance] as const };
    expect(checkFeasibility(outside)).toMatchObject({
      status: "proven_infeasible", code: "START_OR_GOAL_INVALID",
      evidence: { kind: "endpoint_altitude", endpoint, allowedMaxAltitudeM: 5 },
    });
  });

  test.each(["start", "goal"] as const)("tests exact clearance and tolerated contact for %s", (endpoint) => {
    const obstacle: Obstacle = { id: "side", min: [-1, 4, 4], max: [0, 6, 6] };
    for (const x of [scene.clearance, scene.clearance - tolerance]) {
      const accepted: EffectiveConstraints = { ...scene, obstacles: [obstacle], [endpoint]: [x, 5, 5] as const };
      expect(checkFeasibility(accepted)).toEqual({ status: "unknown" });
      expect(validateRoute([accepted.start, accepted.goal], accepted).status).toBe("valid");
    }
    const rejected: EffectiveConstraints = {
      ...scene, obstacles: [obstacle], [endpoint]: [scene.clearance - 2 * tolerance, 5, 5] as const,
    };
    expect(checkFeasibility(rejected)).toMatchObject({
      status: "proven_infeasible", code: "START_OR_GOAL_INVALID",
      evidence: {
        kind: "endpoint_clearance", endpoint, obstacleId: "side",
        distanceM: scene.clearance - 2 * tolerance, requiredDistanceM: scene.clearance - tolerance,
      },
    });
  });

  test("proves the operating space is empty after both bound and altitude tolerances", () => {
    expect(checkFeasibility({ ...scene, max_altitude: -3 * tolerance })).toMatchObject({
      status: "proven_infeasible", code: "OTHER",
      evidence: {
        kind: "empty_operating_space", allowedMinAltitudeM: -tolerance,
        allowedMaxAltitudeM: expect.closeTo(-2 * tolerance, 17),
      },
    });
  });

  test("allows a single plane when the tolerated floor and ceiling touch", () => {
    const flat: EffectiveConstraints = {
      ...scene, max_altitude: -2 * tolerance, start: [1, 5, -tolerance], goal: [9, 5, -tolerance],
    };
    expect(checkFeasibility(flat)).toEqual({ status: "unknown" });
    expect(validateRoute([flat.start, flat.goal], flat).status).toBe("valid");
  });

  test("uses the Euclidean lower bound and accepts the exact tolerated distance budget", () => {
    const diagonal: EffectiveConstraints = {
      ...scene, start: [1, 1, 1], goal: [4, 5, 1], max_distance: 5 - tolerance,
    };
    expect(checkFeasibility(diagonal)).toEqual({ status: "unknown" });
    expect(validateRoute([diagonal.start, diagonal.goal], diagonal).status).toBe("valid");

    const tooShort = { ...diagonal, max_distance: 5 - 2 * tolerance };
    expect(checkFeasibility(tooShort)).toMatchObject({
      status: "proven_infeasible", code: "DISTANCE_LIMIT",
      evidence: { kind: "distance_limit", straightLineDistanceM: 5, allowedMaxDistanceM: 5 - tolerance },
    });
  });
});

describe("separating cross-section proofs", () => {
  test("proves Case C using wall evidence, before any route search", () => {
    const proof = checkFeasibility(readCase("c"));
    expect(proof).toMatchObject({
      status: "proven_infeasible", code: "WALL_SEPARATES_START_GOAL",
      evidence: {
        kind: "separating_wall", obstacleId: "wall", axis: 0, planeCoordinateM: 3.75,
        startCoordinateM: -3, goalCoordinateM: 11, requiredDistanceM: 0.5 - tolerance,
        crossSection: { min: [3.75, -7 - tolerance, -1 - tolerance], max: [3.75, 9 + tolerance, 8 + tolerance] },
      },
    });
    if (proof.status !== "proven_infeasible" || proof.code !== "WALL_SEPARATES_START_GOAL") {
      throw new Error("Expected a wall proof.");
    }
    expect(proof.evidence.maximumDistanceToObstacleM).toBeCloseTo(Math.SQRT2 * tolerance, 14);
  });

  test.each(["a", "b"])("leaves Case %s unproven", (id) => {
    expect(checkFeasibility(readCase(id))).toEqual({ status: "unknown" });
  });

  test.each([0, 1, 2] as const)("finds a separating wall on axis %d in shifted bounds", (axis) => {
    const planes = [-7, 37, -3] as const;
    const min: [number, number, number] = [-13, 30, -9];
    const max: [number, number, number] = [-1, 44, 4];
    // A box with zero thickness on the separating axis can still block it.
    min[axis] = max[axis] = planes[axis];
    const shifted: EffectiveConstraints = {
      ...scene,
      bounds: { min: [-12, 31, -8], max: [-2, 43, 3] },
      start: [-4, 41, 0], goal: [-10, 33, -6], max_altitude: 1,
      obstacles: [{ id: "shifted", min, max }],
    };
    expect(checkFeasibility(shifted)).toMatchObject({
      status: "proven_infeasible", code: "WALL_SEPARATES_START_GOAL",
      evidence: { axis, planeCoordinateM: planes[axis], maximumDistanceToObstacleM: 0 },
    });
  });

  test("uses the effective altitude to decide whether the drone can pass over a wall", () => {
    const passable: EffectiveConstraints = {
      ...scene, start: [1, 5, 1], goal: [9, 5, 1], max_altitude: 7,
      obstacles: [{ id: "low", min: [4, -1, -1], max: [6, 11, 5] }],
    };
    expect(checkFeasibility(passable)).toEqual({ status: "unknown" });
    expect(validateRoute([passable.start, [1, 5, 6], [9, 5, 6], passable.goal], passable).status).toBe("valid");
    expect(checkFeasibility({ ...passable, max_altitude: 4.9 })).toMatchObject({
      status: "proven_infeasible", code: "WALL_SEPARATES_START_GOAL",
    });
  });

  test("allows the exact clearance gap and the tolerance band", () => {
    const exactContact = { ...scene, obstacles: [wall(scene.clearance)] };
    expect(validateRoute([scene.start, [1, 0, 5], [9, 0, 5], scene.goal], exactContact)).toMatchObject({
      status: "valid", metrics: { min_clearance_m: scene.clearance },
    });
    const route: Point3[] = [scene.start, [1, -tolerance, 5], [9, -tolerance, 5], scene.goal];
    for (const gap of [scene.clearance, scene.clearance - tolerance, scene.clearance - 1.5 * tolerance]) {
      const passable = { ...scene, obstacles: [wall(gap)] };
      expect(checkFeasibility(passable)).toEqual({ status: "unknown" });
      expect(validateRoute(route, passable).status).toBe("valid");
    }
    const atTolerance = { ...scene, obstacles: [wall(scene.clearance - 2 * tolerance)] };
    expect(checkFeasibility(atTolerance)).toEqual({ status: "unknown" });
    const blocked = { ...scene, obstacles: [wall(scene.clearance - 2.5 * tolerance)] };
    expect(checkFeasibility(blocked)).toMatchObject({ status: "proven_infeasible", code: "WALL_SEPARATES_START_GOAL" });
  });

  test("keeps a corner gap using Euclidean clearance even if each axial gap is below clearance", () => {
    const passable = { ...scene, obstacles: [wall(0.4, 0.4)] };
    expect(checkFeasibility(passable)).toEqual({ status: "unknown" });
    expect(validateRoute([passable.start, [1, 0, 0], [9, 0, 0], passable.goal], passable).status).toBe("valid");
    expect(checkFeasibility({ ...scene, obstacles: [wall(0.3, 0.3)] })).toMatchObject({
      status: "proven_infeasible", code: "WALL_SEPARATES_START_GOAL",
    });
  });

  test.each([0, tolerance])("honors zero effective clearance for obstacle intersection (%f m requested)", (clearance) => {
    const allowed: EffectiveConstraints = { ...scene, start: [5, 5, 5], clearance, obstacles: [wall()] };
    expect(checkFeasibility(allowed)).toEqual({ status: "unknown" });
    expect(validateRoute([allowed.start, allowed.goal], allowed).status).toBe("valid");
  });

  test("requires the separating plane to be between the endpoints", () => {
    const sameSide: EffectiveConstraints = { ...scene, goal: [3, 5, 5], obstacles: [wall()] };
    expect(checkFeasibility(sameSide)).toEqual({ status: "unknown" });
    expect(validateRoute([sameSide.start, sameSide.goal], sameSide).status).toBe("valid");
  });
});
