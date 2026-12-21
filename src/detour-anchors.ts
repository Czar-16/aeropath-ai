import type { EffectiveConstraints } from "./contracts.ts";
import { distance3D, interpolatePoint, pointToAabbDistance, segmentToAabbDistance } from "./geometry.ts";
import type { Aabb, Point3 } from "./geometry.ts";
import { DISTINCT_DISTANCE_M } from "./route-distinctness.ts";
import type { RoutePolicy } from "./route-validator.ts";
import { ROUTE_TOLERANCE_M, clearanceAllowed } from "./route-validator.ts";

const AXES = [0, 1, 2] as const;
const MAX_ANCHOR_PROBES = 64;
type Axis = typeof AXES[number];

export interface DetourDirection {
  readonly axis: Axis;
  readonly sign: -1 | 1;
}

interface DetourSection {
  readonly axis: Axis;
  readonly reference: Point3;
  readonly focus: Aabb | null;
}

export function findDetourSection({ start, goal, obstacles }: EffectiveConstraints): DetourSection {
  const axis = AXES.reduce((best, axis) =>
    Math.abs(goal[axis] - start[axis]) > Math.abs(goal[best] - start[best]) ? axis : best,
  );
  const lower = Math.min(start[axis], goal[axis]);
  const upper = Math.max(start[axis], goal[axis]);
  let focus: Aabb | null = null;
  let nearest = Infinity;
  for (const box of obstacles) {
    if (box.max[axis] < lower || box.min[axis] > upper) continue;
    const distance = segmentToAabbDistance(start, goal, box);
    if (distance < nearest) {
      nearest = distance;
      focus = box;
    }
  }

  if (focus === null || lower === upper || !Number.isFinite(upper - lower)) {
    return { axis, reference: interpolatePoint(start, goal, 0.5), focus };
  }
  const min = Math.max(lower, focus.min[axis]);
  const max = Math.min(upper, focus.max[axis]);
  const center = min + (max - min) / 2;
  const fraction = (center - start[axis]) / (goal[axis] - start[axis]);
  return { axis, reference: withCoordinate(interpolatePoint(start, goal, fraction), axis, center), focus };
}

export function detourDirections(progressAxis: Axis): DetourDirection[] {
  return AXES.filter((axis) => axis !== progressAxis).flatMap<DetourDirection>((axis) =>
    axis === 2 ? [{ axis, sign: 1 }, { axis, sign: -1 }] : [{ axis, sign: -1 }, { axis, sign: 1 }],
  );
}

function withCoordinate(point: Point3, axis: Axis, coordinate: number): Point3 {
  const result: [number, number, number] = [...point];
  result[axis] = coordinate;
  return result;
}

function anchorsAllowed(anchors: readonly Point3[], constraints: EffectiveConstraints, clearance: number, policy: RoutePolicy): boolean {
  let previous = constraints.start;
  let distance = 0;
  for (const anchor of anchors) {
    if (anchor[2] > constraints.max_altitude + ROUTE_TOLERANCE_M ||
      !anchor.every((coordinate, axis) =>
        Number.isFinite(coordinate) && coordinate >= constraints.bounds.min[axis] - ROUTE_TOLERANCE_M &&
        coordinate <= constraints.bounds.max[axis] + ROUTE_TOLERANCE_M,
      ) ||
      !constraints.obstacles.every((box) => {
        const gap = pointToAabbDistance(anchor, box);
        return clearanceAllowed(gap, clearance, policy);
      })) return false;
    distance += distance3D(previous, anchor);
    previous = anchor;
  }
  distance += distance3D(previous, constraints.goal);
  return Number.isFinite(distance) && distance <= constraints.max_distance + ROUTE_TOLERANCE_M;
}

/** Find a point in a free corridor of an axis-aligned cross-section. */
export function findDetourAnchors(
  constraints: EffectiveConstraints,
  section: DetourSection,
  direction: DetourDirection,
  wide: boolean,
  clearance: number,
  policy: RoutePolicy = "distance",
): Point3[] | null {
  const { axis, sign } = direction;
  const { reference, focus } = section;
  const upper = axis === 2
    ? Math.min(constraints.bounds.max[axis], constraints.max_altitude)
    : constraints.bounds.max[axis];
  const limit = sign < 0 ? constraints.bounds.min[axis] : upper;
  const origin = reference[axis];
  const coordinates = new Set([limit, origin / 2 + limit / 2, origin + sign * DISTINCT_DISTANCE_M]);

  const probeClearance = policy === "contact-free" ? Math.max(clearance, 2 * ROUTE_TOLERANCE_M) : clearance;
  for (const box of constraints.obstacles) {
    // Project the reference onto the obstacle along this axis. The distance
    // left in the other two axes determines how far its clearance extends
    // along this line, by the Pythagorean theorem.
    const perpendicular = pointToAabbDistance(withCoordinate(reference, axis, box.min[axis]), box);
    if (perpendicular < probeClearance) {
      const radius = probeClearance * Math.sqrt(1 - (perpendicular / probeClearance) ** 2);
      coordinates.add(box.min[axis] - radius);
      coordinates.add(box.max[axis] + radius);
    }
  }

  const offsets = [...coordinates].filter((coordinate) =>
    sign * (coordinate - origin) > ROUTE_TOLERANCE_M && sign * (limit - coordinate) >= 0,
  );
  offsets.sort((a, b) => (wide ? -sign : sign) * (a - b));
  for (const coordinate of offsets.slice(0, MAX_ANCHOR_PROBES)) {
    const anchor = withCoordinate(reference, axis, coordinate);
    if (!anchorsAllowed([anchor], constraints, clearance, policy)) continue;
    if (wide && focus !== null) {
      // Keep the detour on this side across the obstacle, when both ends of
      // the corridor are usable. Order the anchors in the direction of travel.
      const progress = section.axis;
      const start = constraints.start[progress];
      const goal = constraints.goal[progress];
      const lower = Math.max(Math.min(start, goal), focus.min[progress]);
      const upper = Math.min(Math.max(start, goal), focus.max[progress]);
      if (lower < upper) {
        const pair = [lower, upper].map((position) => withCoordinate(anchor, progress, position));
        if (start > goal) pair.reverse();
        if (anchorsAllowed(pair, constraints, clearance, policy)) return pair;
      }
    }
    return [anchor];
  }
  return null;
}
