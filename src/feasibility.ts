import type { EffectiveConstraints, Obstacle } from "./contracts.ts";
import { distance3D, pointToAabbDistance } from "./geometry.ts";
import type { Aabb, Point3 } from "./geometry.ts";
import type { RoutePolicy } from "./route-validator.ts";
import { ROUTE_TOLERANCE_M } from "./route-validator.ts";

const AXES = [0, 1, 2] as const;
type Axis = typeof AXES[number];
type Endpoint = "start" | "goal";

type EndpointEvidence = {
  endpoint: Endpoint;
  point: Point3;
} & ({
  kind: "endpoint_bounds";
  axis: Axis;
  allowedMinM: number;
  allowedMaxM: number;
} | {
  kind: "endpoint_altitude";
  allowedMaxAltitudeM: number;
} | {
  kind: "endpoint_clearance";
  obstacleId: string;
  distanceM: number;
  requiredDistanceM: number;
});

export type InfeasibilityProof = {
  status: "proven_infeasible";
  reason: string;
} & ({
  code: "START_OR_GOAL_INVALID";
  evidence: EndpointEvidence;
} | {
  code: "DISTANCE_LIMIT";
  evidence: {
    kind: "distance_limit";
    straightLineDistanceM: number;
    allowedMaxDistanceM: number;
  };
} | {
  code: "WALL_SEPARATES_START_GOAL";
  evidence: {
    kind: "separating_wall";
    obstacleId: string;
    axis: Axis;
    planeCoordinateM: number;
    startCoordinateM: number;
    goalCoordinateM: number;
    crossSection: Aabb;
    farthestCorner: Point3;
    maximumDistanceToObstacleM: number;
    requiredDistanceM: number;
  };
} | {
  code: "OTHER";
  evidence: {
    kind: "empty_operating_space";
    allowedMinAltitudeM: number;
    allowedMaxAltitudeM: number;
  };
});

export type FeasibilityResult = InfeasibilityProof | { status: "unknown" };

/** Require separation beyond rounding error in computed geometric distances. */
function definitelyLess(a: number, b: number): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  // Leave a margin for coordinate differences, norms, and the validator's
  // sum of up to 29 segment lengths. Near equality, decline to prove anything.
  const margin = 64 * Math.max(Number.MIN_VALUE, Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)));
  return b - a > margin;
}

function checkEndpoint(
  endpoint: Endpoint,
  constraints: EffectiveConstraints,
  bounds: Aabb,
  allowedMaxAltitudeM: number,
  requiredDistanceM: number,
): InfeasibilityProof | undefined {
  const point = constraints[endpoint];
  const label = endpoint === "start" ? "Start" : "Goal";
  for (const axis of AXES) {
    if (point[axis] < bounds.min[axis] || point[axis] > bounds.max[axis]) {
      return {
        status: "proven_infeasible",
        code: "START_OR_GOAL_INVALID",
        reason: `${label} is outside the permitted bounds on the ${"xyz"[axis]} axis.`,
        evidence: { kind: "endpoint_bounds", endpoint, point, axis, allowedMinM: bounds.min[axis], allowedMaxM: bounds.max[axis] },
      };
    }
  }
  if (point[2] > allowedMaxAltitudeM) {
    return {
      status: "proven_infeasible",
      code: "START_OR_GOAL_INVALID",
      reason: `${label} is above the permitted altitude cap.`,
      evidence: { kind: "endpoint_altitude", endpoint, point, allowedMaxAltitudeM },
    };
  }
  for (const obstacle of constraints.obstacles) {
    const distanceM = pointToAabbDistance(point, obstacle);
    if (definitelyLess(distanceM, requiredDistanceM)) {
      return {
        status: "proven_infeasible",
        code: "START_OR_GOAL_INVALID",
        reason: `${label} is closer to obstacle "${obstacle.id}" than the required clearance allows.`,
        evidence: { kind: "endpoint_clearance", endpoint, point, obstacleId: obstacle.id, distanceM, requiredDistanceM },
      };
    }
  }
}

function checkWall(
  start: Point3,
  goal: Point3,
  obstacle: Obstacle,
  operatingSpace: Aabb,
  requiredDistanceM: number,
): InfeasibilityProof | undefined {
  for (const axis of AXES) {
    const lowerEndpoint = Math.min(start[axis], goal[axis]);
    const upperEndpoint = Math.max(start[axis], goal[axis]);
    const lower = Math.max(lowerEndpoint, obstacle.min[axis]);
    const upper = Math.min(upperEndpoint, obstacle.max[axis]);
    if (lower > upper) continue;

    // Inside the obstacle's range on this axis the axial gap is zero.
    // Any such plane strictly between the endpoints must be crossed.
    const span = upper - lower;
    const plane = Number.isFinite(span) ? lower + span / 2 : lower / 2 + upper / 2;
    if (plane <= lowerEndpoint || plane >= upperEndpoint) continue;
    const min: [number, number, number] = [...operatingSpace.min];
    const max: [number, number, number] = [...operatingSpace.max];
    min[axis] = max[axis] = plane;

    const [u, v] = AXES.filter((coordinate) => coordinate !== axis);
    let farthestCorner: Point3 = min;
    let maximumDistanceToObstacleM = 0;
    // Squared distance to a box is a sum of squared coordinate gaps.
    // Each gap is maximized at an endpoint of its interval, so one of the
    // four corners maximizes the distance over the entire cross-section.
    for (const uCoordinate of [min[u], max[u]]) {
      for (const vCoordinate of [min[v], max[v]]) {
        const corner: [number, number, number] = [...min];
        corner[u] = uCoordinate;
        corner[v] = vCoordinate;
        const distance = pointToAabbDistance(corner, obstacle);
        if (!Number.isFinite(distance)) {
          maximumDistanceToObstacleM = Infinity;
        } else if (distance > maximumDistanceToObstacleM) {
          maximumDistanceToObstacleM = distance;
          farthestCorner = corner;
        }
      }
    }
    if (definitelyLess(maximumDistanceToObstacleM, requiredDistanceM)) {
      return {
        status: "proven_infeasible",
        code: "WALL_SEPARATES_START_GOAL",
        reason: `Obstacle "${obstacle.id}" blocks the entire permitted cross-section at ${"xyz"[axis]} = ${plane} m between start and goal.`,
        evidence: {
          kind: "separating_wall", obstacleId: obstacle.id, axis, planeCoordinateM: plane,
          startCoordinateM: start[axis], goalCoordinateM: goal[axis],
          crossSection: { min, max }, farthestCorner, maximumDistanceToObstacleM, requiredDistanceM,
        },
      };
    }
  }
}

/** Check sufficient conditions for infeasibility using parsed effective constraints. */
export function checkFeasibility(constraints: EffectiveConstraints, policy: RoutePolicy = "distance"): FeasibilityResult {
  const { bounds, start, goal, obstacles } = constraints;
  const min: Point3 = [bounds.min[0] - ROUTE_TOLERANCE_M, bounds.min[1] - ROUTE_TOLERANCE_M, bounds.min[2] - ROUTE_TOLERANCE_M];
  const max: Point3 = [bounds.max[0] + ROUTE_TOLERANCE_M, bounds.max[1] + ROUTE_TOLERANCE_M, bounds.max[2] + ROUTE_TOLERANCE_M];
  const allowedMaxAltitudeM = constraints.max_altitude + ROUTE_TOLERANCE_M;
  const operatingCeiling = Math.min(max[2], allowedMaxAltitudeM);
  if (min[2] > operatingCeiling) {
    return {
      status: "proven_infeasible",
      code: "OTHER",
      reason: "The permitted operating space is empty because the altitude cap is below the scene floor.",
      evidence: { kind: "empty_operating_space", allowedMinAltitudeM: min[2], allowedMaxAltitudeM: operatingCeiling },
    };
  }

  const requiredDistanceM = Math.max(constraints.clearance - ROUTE_TOLERANCE_M,
    policy === "contact-free" ? ROUTE_TOLERANCE_M : -Infinity);
  for (const endpoint of ["start", "goal"] as const) {
    const proof = checkEndpoint(endpoint, constraints, { min, max }, allowedMaxAltitudeM, requiredDistanceM);
    if (proof) return proof;
  }

  const straightLineDistanceM = distance3D(start, goal);
  const allowedMaxDistanceM = constraints.max_distance + ROUTE_TOLERANCE_M;
  // The triangle inequality bounds the length of every polyline from below.
  if (definitelyLess(allowedMaxDistanceM, straightLineDistanceM)) {
    return {
      status: "proven_infeasible",
      code: "DISTANCE_LIMIT",
      reason: "Even the straight-line distance from start to goal exceeds the permitted travel distance.",
      evidence: { kind: "distance_limit", straightLineDistanceM, allowedMaxDistanceM },
    };
  }

  // A positive lower bound allows a strict separating-plane certificate.
  if (requiredDistanceM > 0) {
    const operatingSpace: Aabb = { min, max: [max[0], max[1], operatingCeiling] };
    for (const obstacle of obstacles) {
      const proof = checkWall(start, goal, obstacle, operatingSpace, requiredDistanceM);
      if (proof) return proof;
    }
  }
  return { status: "unknown" };
}
