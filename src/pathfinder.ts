import type { EffectiveConstraints } from "./contracts.ts";
import { distance3D, segmentToAabbDistance } from "./geometry.ts";
import type { Point3 } from "./geometry.ts";
import { MAX_WAYPOINTS, ROUTE_TOLERANCE_M, clearanceAllowed, validateRoute } from "./route-validator.ts";
import type { RouteMetrics, RoutePolicy, RouteValidationIssue } from "./route-validator.ts";
import { buildSearchGrid } from "./search-grid.ts";
import type { SearchGrid } from "./search-grid.ts";

export interface SearchProfile {
  readonly resolutionM: number;
  readonly maxCoordinatesPerAxis: number;
  readonly maxExpansions: number;
}

export const DEFAULT_SEARCH_PROFILE: SearchProfile = Object.freeze({
  resolutionM: 0.5,
  maxCoordinatesPerAxis: 48,
  maxExpansions: 15_000,
});

export const FINE_SEARCH_PROFILE: SearchProfile = Object.freeze({
  ...DEFAULT_SEARCH_PROFILE,
  resolutionM: 0.25,
});

export interface SearchValidation {
  stage: "direct" | "smoothed" | "raw";
  status: ReturnType<typeof validateRoute>["status"];
  failedChecks: RouteValidationIssue["check"][];
}

export interface RouteSearchOptions {
  readonly policy?: RoutePolicy;
  readonly onExpanded?: (point: Point3, expansion: number) => void;
  readonly onValidation?: (event: SearchValidation) => void;
  readonly profile?: Partial<SearchProfile>;
  /** Optional waypoints that must be visited in order and kept in the route. */
  readonly requiredAnchors?: readonly Point3[];
  /** Request extra clearance for this search, subject to the scene minimum. */
  readonly searchClearanceM?: number;
}

type FailureCode =
  | "required_point_invalid"
  | "distance_budget"
  | "grid_limit"
  | "expansion_limit"
  | "grid_exhausted"
  | "candidate_rejected";

interface SearchDiagnostics {
  readonly profile: SearchProfile;
  readonly searchClearanceM: number;
  readonly nodesExpanded: number;
  readonly gridAxisCounts: SearchGrid["axisCounts"] | null;
}

export type RouteSearchResult = {
  found: true;
  waypoints: Point3[];
  metrics: RouteMetrics;
  diagnostics: SearchDiagnostics & {
    method: "direct" | "astar";
    rawWaypointCount: number;
  };
} | {
  found: false;
  diagnostics: SearchDiagnostics & {
    reason: FailureCode;
    message: string;
    validationIssues?: RouteValidationIssue[];
  };
};

type EdgeCheck = (start: Point3, end: Point3) => boolean;

interface SearchNode {
  id: number;
  point: Point3;
  cost: number;
  heuristic: number;
  estimatedTotal: number;
  parent?: SearchNode;
}

function compareNodes(a: SearchNode, b: SearchNode): number {
  return a.estimatedTotal - b.estimatedTotal || a.heuristic - b.heuristic || a.id - b.id;
}

/** Binary min-heap ordered by estimated total distance, then nearer to the goal. */
class OpenSet {
  private readonly nodes: SearchNode[] = [];

  push(node: SearchNode): void {
    const nodes = this.nodes;
    let index = nodes.length;
    nodes.push(node);
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (compareNodes(nodes[parent], node) <= 0) break;
      nodes[index] = nodes[parent];
      index = parent;
    }
    nodes[index] = node;
  }

  pop(): SearchNode | undefined {
    const nodes = this.nodes;
    const first = nodes[0];
    const last = nodes.pop();
    if (last === undefined || nodes.length === 0) return first;

    let index = 0;
    while (2 * index + 1 < nodes.length) {
      const left = 2 * index + 1;
      const right = left + 1;
      const child = right < nodes.length && compareNodes(nodes[right], nodes[left]) < 0 ? right : left;
      if (compareNodes(last, nodes[child]) <= 0) break;
      nodes[index] = nodes[child];
      index = child;
    }
    nodes[index] = last;
    return first;
  }
}

function requiredPointAllowed(point: Point3, constraints: EffectiveConstraints): boolean {
  return point[2] <= constraints.max_altitude + ROUTE_TOLERANCE_M &&
    point.every((coordinate, axis) => Number.isFinite(coordinate) &&
      coordinate >= constraints.bounds.min[axis] - ROUTE_TOLERANCE_M &&
      coordinate <= constraints.bounds.max[axis] + ROUTE_TOLERANCE_M);
}

function reconstructRoute(node: SearchNode, goal: Point3): Point3[] {
  const waypoints = [goal];
  for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
    waypoints.push(parent.point);
  }
  return waypoints.reverse();
}

type LegResult = {
  waypoints: Point3[];
  cost: number;
  expanded: number;
} | {
  reason: "distance_budget" | "expansion_limit" | "grid_exhausted";
  expanded: number;
};

interface LegBudget {
  travelled: number;
  remainingDistanceLowerBound: number;
  maxDistance: number;
  maxExpansions: number;
}

function searchLeg(
  grid: SearchGrid,
  start: Point3,
  goal: Point3,
  budget: LegBudget,
  edgeAllowed: EdgeCheck,
  onExpanded?: RouteSearchOptions["onExpanded"],
): LegResult {
  const heuristic = distance3D(start, goal);
  const estimatedTotal = budget.travelled + heuristic;
  const canReachWithinBudget = (estimate: number) =>
    Number.isFinite(estimate) && estimate + budget.remainingDistanceLowerBound <= budget.maxDistance;

  if (!canReachWithinBudget(estimatedTotal)) return { reason: "distance_budget", expanded: 0 };
  const startId = grid.idOf(start);
  const goalId = grid.idOf(goal);
  if (startId === goalId) return { waypoints: [start, goal], cost: budget.travelled, expanded: 0 };

  const initial = { id: startId, point: start, cost: budget.travelled, heuristic, estimatedTotal };
  const open = new OpenSet();
  const best = new Map<number, SearchNode>([[startId, initial]]);
  open.push(initial);
  let expanded = 0;

  for (let current = open.pop(); current !== undefined; current = open.pop()) {
    // Pushing an improved entry is cheaper than finding the old entry in the
    // heap. When that old entry comes out, its stored cost is already stale.
    if (best.get(current.id) !== current) continue;
    if (current.id === goalId) {
      return { waypoints: reconstructRoute(current, goal), cost: current.cost, expanded };
    }
    if (expanded >= budget.maxExpansions) return { reason: "expansion_limit", expanded };
    expanded++;
    onExpanded?.(current.point, expanded);

    for (const neighbor of grid.neighbors(current.id)) {
      const cost = current.cost + distance3D(current.point, neighbor.point);
      if (cost >= (best.get(neighbor.id)?.cost ?? Infinity)) continue;
      const heuristic = distance3D(neighbor.point, goal);
      const estimatedTotal = cost + heuristic;
      if (!canReachWithinBudget(estimatedTotal) || !edgeAllowed(current.point, neighbor.point)) continue;

      const next = { ...neighbor, cost, heuristic, estimatedTotal, parent: current };
      best.set(next.id, next);
      open.push(next);
    }
  }

  return { reason: "grid_exhausted", expanded };
}

function appendSimplifiedLeg(
  route: Point3[],
  waypoints: readonly Point3[],
  edgeAllowed: EdgeCheck,
): void {
  let current = 0;
  // Stop checking shortcuts as soon as the assembled candidate is too long
  // in waypoint count. The final validator will report the rejected count.
  while (current < waypoints.length - 1 && route.length <= MAX_WAYPOINTS) {
    let next = waypoints.length - 1;
    // Use the farthest visible waypoint. The original adjacent edge has
    // already been checked, so it is always available as a fallback.
    while (next > current + 1 && !edgeAllowed(waypoints[current], waypoints[next])) next--;
    route.push(waypoints[next]);
    current = next;
  }
}

/** Generate one validated route under a bounded search profile. */
export function generateRoute(
  constraints: EffectiveConstraints,
  options: RouteSearchOptions = {},
): RouteSearchResult {
  const profile = { ...DEFAULT_SEARCH_PROFILE, ...options.profile };
  if (!Number.isFinite(profile.resolutionM) || profile.resolutionM <= 0 ||
    !Number.isSafeInteger(profile.maxCoordinatesPerAxis) || profile.maxCoordinatesPerAxis < 1 ||
    !Number.isSafeInteger(profile.maxExpansions) || profile.maxExpansions < 0) {
    throw new RangeError("Use a finite positive resolution, a positive integer axis limit, and a nonnegative integer expansion limit.");
  }
  const requestedClearance = options.searchClearanceM ?? constraints.clearance;
  if (!Number.isFinite(requestedClearance) || requestedClearance < 0) {
    throw new RangeError("Search clearance must be finite and nonnegative.");
  }
  const searchClearanceM = Math.max(constraints.clearance, requestedClearance);
  const requiredPoints = [constraints.start, ...(options.requiredAnchors ?? []), constraints.goal];
  const edgeAllowed: EdgeCheck = (start, end) => constraints.obstacles.every((box) => {
    const distance = segmentToAabbDistance(start, end, box);
    return clearanceAllowed(distance, searchClearanceM, options.policy ?? "distance");
  });

  let nodesExpanded = 0;
  let gridAxisCounts: SearchDiagnostics["gridAxisCounts"] = null;
  const diagnostics = (): SearchDiagnostics => ({ profile, searchClearanceM, nodesExpanded, gridAxisCounts });
  const failure = (reason: FailureCode, message: string, validationIssues?: RouteValidationIssue[]): RouteSearchResult =>
    ({ found: false, diagnostics: { ...diagnostics(), reason, message, validationIssues } });

  // Convex bounds and altitude constraints only need waypoint checks. The
  // clearance of each segment needs a continuous distance calculation.
  const validate = (stage: SearchValidation["stage"], points: Point3[]) => {
    const result = validateRoute(points, constraints, options.policy);
    options.onValidation?.({ stage, status: result.status, failedChecks: result.issues.map(({ check }) => check) });
    return result;
  };
  const direct = validate("direct", requiredPoints);
  if (direct.status === "invalid_candidate") {
    return failure("candidate_rejected", "The required waypoints failed route validation.", direct.issues);
  }
  if (direct.status === "valid" && (searchClearanceM === constraints.clearance ||
    requiredPoints.slice(1).every((point, i) => edgeAllowed(requiredPoints[i], point)))) {
    return {
      found: true,
      waypoints: requiredPoints,
      metrics: direct.metrics,
      diagnostics: { ...diagnostics(), method: "direct", rawWaypointCount: requiredPoints.length },
    };
  }

  const invalidIndex = requiredPoints.findIndex((point) =>
    !requiredPointAllowed(point, constraints) || !edgeAllowed(point, point),
  );
  if (invalidIndex !== -1) {
    const label = invalidIndex === 0 ? "Start" : invalidIndex === requiredPoints.length - 1
      ? "Goal"
      : `Required anchor ${invalidIndex}`;
    return failure("required_point_invalid", `${label} violates the bounds, altitude cap, or search clearance.`);
  }

  const maxDistance = constraints.max_distance + ROUTE_TOLERANCE_M;
  const remainingDistances = new Array<number>(requiredPoints.length).fill(0);
  for (let i = requiredPoints.length - 2; i >= 0; i--) {
    remainingDistances[i] = distance3D(requiredPoints[i], requiredPoints[i + 1]) + remainingDistances[i + 1];
  }
  if (!Number.isFinite(remainingDistances[0]) || remainingDistances[0] > maxDistance) {
    return failure("distance_budget", "Straight-line distances between required points exceed the distance budget.");
  }

  const grid = buildSearchGrid(constraints, requiredPoints,
    options.policy === "contact-free" ? Math.max(searchClearanceM, 2 * ROUTE_TOLERANCE_M) : searchClearanceM,
    profile.resolutionM, profile.maxCoordinatesPerAxis);
  if (grid === null) return failure("grid_limit", "The grid limits cannot accommodate the required coordinates.");
  gridAxisCounts = grid.axisCounts;

  let travelled = 0;
  const raw = [constraints.start];
  const simplified = [constraints.start];
  for (let i = 1; i < requiredPoints.length; i++) {
    const leg = searchLeg(grid, requiredPoints[i - 1], requiredPoints[i], {
      travelled,
      remainingDistanceLowerBound: remainingDistances[i],
      maxDistance,
      maxExpansions: profile.maxExpansions - nodesExpanded,
    }, edgeAllowed, options.onExpanded && ((point, expansion) => options.onExpanded?.(point, nodesExpanded + expansion)));
    nodesExpanded += leg.expanded;
    if ("reason" in leg) {
      const messages = {
        distance_budget: "The remaining distance budget ruled out this leg.",
        expansion_limit: "The search reached its node expansion limit.",
        grid_exhausted: "The search exhausted the reachable grid nodes within the distance budget.",
      };
      return failure(leg.reason, messages[leg.reason]);
    }
    travelled = leg.cost;
    for (let j = 1; j < leg.waypoints.length; j++) raw.push(leg.waypoints[j]);
    appendSimplifiedLeg(simplified, leg.waypoints, edgeAllowed);
  }

  const diagnosticsForRoute = { ...diagnostics(), method: "astar" as const, rawWaypointCount: raw.length };
  const smoothedResult = validate("smoothed", simplified);
  if (smoothedResult.status === "valid") {
    return { found: true, waypoints: simplified, metrics: smoothedResult.metrics, diagnostics: diagnosticsForRoute };
  }
  const rawResult = validate("raw", raw);
  if (rawResult.status === "valid") {
    return { found: true, waypoints: raw, metrics: rawResult.metrics, diagnostics: diagnosticsForRoute };
  }
  return failure("candidate_rejected", "The route found on the grid failed final validation.", smoothedResult.issues);
}
