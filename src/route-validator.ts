import { z } from "zod";
import { coordinateSchema } from "./contracts.ts";
import type { EffectiveConstraints, Obstacle } from "./contracts.ts";
import { polylineLength, segmentToAabbDistance } from "./geometry.ts";
import type { Aabb, Point3 } from "./geometry.ts";

export const ROUTE_TOLERANCE_M = 1e-6;
export type RoutePolicy = "distance" | "contact-free";

export function clearanceAllowed(distance: number, clearance: number, policy: RoutePolicy): boolean {
  return Number.isFinite(distance) && distance >= clearance - ROUTE_TOLERANCE_M &&
    (policy === "distance" || distance > ROUTE_TOLERANCE_M);
}
const MIN_WAYPOINTS = 2;
export const MAX_WAYPOINTS = 30;
const waypointsSchema = z.array(coordinateSchema);

export interface RouteChecks {
  start: boolean;
  goal: boolean;
  bounds: boolean;
  altitude: boolean;
  distance: boolean;
  obstacle_clearance: boolean;
}

export interface RouteMetrics {
  /** Null if the length cannot be represented as a finite number. */
  length_m: number | null;
  /** Null if clearance is unbounded (no obstacles) or cannot be computed finitely. */
  min_clearance_m: number | null;
}

export interface RouteValidationIssue {
  check: keyof RouteChecks | "waypoint_count" | "waypoints";
  message: string;
}

export type RouteValidationResult = {
  status: "invalid_candidate";
  checks: null;
  metrics: null;
  issues: RouteValidationIssue[];
} | {
  status: "valid" | "invalid";
  checks: RouteChecks;
  metrics: RouteMetrics;
  issues: RouteValidationIssue[];
};

type ClearanceLocation = { segment: number; obstacleId: string };
type ClearanceMeasurement =
  | { kind: "unbounded" }
  | ({ kind: "measured"; distance: number } & ClearanceLocation)
  | ({ kind: "unrepresentable" } & ClearanceLocation);

function samePoint(point: Point3, required: Point3): boolean {
  return point.every((coordinate, axis) => coordinate === required[axis]);
}

export function insideBounds(point: Point3, bounds: Aabb): boolean {
  return point.every((coordinate, axis) =>
    coordinate >= bounds.min[axis] - ROUTE_TOLERANCE_M &&
    coordinate <= bounds.max[axis] + ROUTE_TOLERANCE_M,
  );
}

function measureClearance(
  waypoints: readonly Point3[],
  obstacles: readonly Obstacle[],
): ClearanceMeasurement {
  let closest: Extract<ClearanceMeasurement, { kind: "measured" }> | undefined;

  for (let segment = 1; segment < waypoints.length; segment++) {
    for (const obstacle of obstacles) {
      const distance = segmentToAabbDistance(waypoints[segment - 1], waypoints[segment], obstacle);
      if (!Number.isFinite(distance)) {
        return { kind: "unrepresentable", segment, obstacleId: obstacle.id };
      }
      if (closest === undefined || distance < closest.distance) {
        closest = { kind: "measured", distance, segment, obstacleId: obstacle.id };
      }
    }
  }

  return closest ?? { kind: "unbounded" };
}

/** Validate a candidate against constraints already parsed by the input contract. */
export function validateRoute(candidate: unknown, constraints: EffectiveConstraints, policy: RoutePolicy = "distance"): RouteValidationResult {
  if (!Array.isArray(candidate)) {
    return {
      status: "invalid_candidate", checks: null, metrics: null,
      issues: [{ check: "waypoints", message: "A route must be an array of waypoints." }],
    };
  }
  if (candidate.length < MIN_WAYPOINTS || candidate.length > MAX_WAYPOINTS) {
    return {
      status: "invalid_candidate", checks: null, metrics: null,
      issues: [{
        check: "waypoint_count",
        message: `A route must have ${MIN_WAYPOINTS}–${MAX_WAYPOINTS} waypoints; received ${candidate.length}.`,
      }],
    };
  }
  const parsed = waypointsSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      status: "invalid_candidate", checks: null, metrics: null,
      issues: parsed.error.issues.map((issue) => ({
        check: "waypoints",
        message: `Invalid waypoint at index ${String(issue.path[0])}: ${issue.message}`,
      })),
    };
  }
  const waypoints = parsed.data;

  // Each coordinate along a segment is between the endpoint coordinates.
  // A box and an altitude half-space are convex, so checking every waypoint
  // also checks each connecting segment for these two constraints.
  const outsideBounds = waypoints.findIndex((point) => !insideBounds(point, constraints.bounds));
  const aboveAltitude = waypoints.findIndex((point) => point[2] > constraints.max_altitude + ROUTE_TOLERANCE_M);
  const length = polylineLength(waypoints);
  const clearance = measureClearance(waypoints, constraints.obstacles);

  const checks: RouteChecks = {
    start: samePoint(waypoints[0], constraints.start),
    goal: samePoint(waypoints[waypoints.length - 1], constraints.goal),
    bounds: outsideBounds === -1,
    altitude: aboveAltitude === -1,
    distance: Number.isFinite(length) && length <= constraints.max_distance + ROUTE_TOLERANCE_M,
    obstacle_clearance: clearance.kind === "unbounded" ||
      (clearance.kind === "measured" && clearanceAllowed(clearance.distance, constraints.clearance, policy)),
  };

  const issues: RouteValidationIssue[] = [];
  if (!checks.start) issues.push({ check: "start", message: "The first waypoint must exactly equal the start." });
  if (!checks.goal) issues.push({ check: "goal", message: "The last waypoint must exactly equal the goal." });
  if (!checks.bounds) {
    issues.push({ check: "bounds", message: `Waypoint ${outsideBounds + 1} is outside the scene bounds.` });
  }
  if (!checks.altitude) {
    issues.push({
      check: "altitude",
      message: `Waypoint ${aboveAltitude + 1} exceeds the altitude cap of ${constraints.max_altitude} m.`,
    });
  }
  if (!checks.distance) {
    issues.push({
      check: "distance",
      message: Number.isFinite(length)
        ? `Route length ${length} m exceeds the limit of ${constraints.max_distance} m.`
        : "The route length cannot be represented as a finite number.",
    });
  }
  if (clearance.kind === "unrepresentable") {
    issues.push({
      check: "obstacle_clearance",
      message: `Clearance for segment ${clearance.segment} and obstacle "${clearance.obstacleId}" cannot be represented as a finite number.`,
    });
  } else if (clearance.kind === "measured" && !checks.obstacle_clearance) {
    issues.push({
      check: "obstacle_clearance",
      message: `Segment ${clearance.segment} comes within ${clearance.distance} m of obstacle "${clearance.obstacleId}"; required clearance is ${constraints.clearance} m.` +
        (policy === "contact-free" && clearance.distance <= ROUTE_TOLERANCE_M ? " The segment contacts the obstacle." : ""),
    });
  }

  return {
    status: issues.length === 0 ? "valid" : "invalid",
    checks,
    metrics: {
      length_m: Number.isFinite(length) ? length : null,
      min_clearance_m: clearance.kind === "measured" ? clearance.distance : null,
    },
    issues,
  };
}
