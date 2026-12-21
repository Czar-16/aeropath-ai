import type { EffectiveConstraints, Preference } from "./contracts.ts";
import type { Point3 } from "./geometry.ts";
import { compareRouteDistinctness } from "./route-distinctness.ts";
import type { RouteDistinctness } from "./route-distinctness.ts";
import type { RoutePolicy } from "./route-validator.ts";
import { validateRoute } from "./route-validator.ts";
import type { RouteValidationResult } from "./route-validator.ts";

export const MAX_ROUTE_CANDIDATES = 12;
const PRIMARY_TIE_M = 0.001;

export interface RouteCandidate {
  readonly id: number;
  readonly waypoints: readonly Point3[];
  readonly metrics: Readonly<{ length_m: number; min_clearance_m: number | null }>;
}

export interface CandidateComparison {
  readonly aId: number;
  readonly bId: number;
  readonly distinctness: RouteDistinctness;
}

export interface CandidateSelection {
  readonly routes: readonly RouteCandidate[];
  readonly candidates: readonly RouteCandidate[];
  readonly comparisons: readonly CandidateComparison[];
}

export type CandidateDecision = {
  outcome: "retained";
  candidate: RouteCandidate;
  validation: RouteValidationResult;
} | {
  outcome: "invalid" | "pool_full";
  validation: RouteValidationResult;
};

function clearance(candidate: RouteCandidate): number {
  // The validator uses null for the unbounded clearance in an empty scene.
  return candidate.metrics.min_clearance_m ?? Infinity;
}

function compareNumber(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareWaypoints(a: RouteCandidate, b: RouteCandidate): number {
  for (let i = 0; i < a.waypoints.length; i++) {
    for (let axis = 0; axis < 3; axis++) {
      const order = compareNumber(a.waypoints[i][axis], b.waypoints[i][axis]);
      if (order !== 0) return order;
    }
  }
  return 0;
}

function preferredCandidate(candidates: readonly RouteCandidate[], preference: Preference): RouteCandidate {
  // Convert both primary metrics to "smaller is better". Use the best
  // remaining primary value as the reference for the 0.001 m tie window.
  // Pairwise near-equality isn't transitive and can make sort order unstable.
  const primary = (candidate: RouteCandidate) =>
    preference === "shortest" ? candidate.metrics.length_m : -clearance(candidate);
  const bestPrimary = Math.min(...candidates.map(primary));
  return candidates.filter((candidate) => primary(candidate) <= bestPrimary + PRIMARY_TIE_M)
    .sort((a, b) => {
      const secondary = preference === "shortest"
        ? compareNumber(clearance(b), clearance(a))
        : compareNumber(a.metrics.length_m, b.metrics.length_m);
      return secondary || a.waypoints.length - b.waypoints.length || compareWaypoints(a, b) || a.id - b.id;
    })[0];
}

function chooseSet(sets: RouteCandidate[][], preference: Preference): RouteCandidate[] {
  const chosen: RouteCandidate[] = [];
  // Consider only candidates that can still complete a maximum-size set.
  while (sets[0]?.length > 0) {
    const best = preferredCandidate([...new Set(sets.flat())], preference);
    chosen.push(best);
    sets = sets.filter((set) => set.includes(best)).map((set) => set.filter((candidate) => candidate !== best));
  }

  // Rank the chosen members against one another for the recommendation.
  const ranked: RouteCandidate[] = [];
  while (chosen.length > 0) {
    const best = preferredCandidate(chosen, preference);
    ranked.push(best);
    chosen.splice(chosen.indexOf(best), 1);
  }
  return ranked;
}

/** A pool belongs to one request and its effective constraints. */
export class RouteCandidatePool {
  private readonly constraints: EffectiveConstraints;
  private readonly capacity: number;
  private readonly policy: RoutePolicy;
  private readonly candidates: RouteCandidate[] = [];
  private readonly cache = new Map<string, CandidateComparison>();

  constructor(constraints: EffectiveConstraints, capacity = MAX_ROUTE_CANDIDATES, policy: RoutePolicy = "distance") {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_ROUTE_CANDIDATES) {
      throw new RangeError(`Candidate capacity must be between 1 and ${MAX_ROUTE_CANDIDATES}.`);
    }
    this.constraints = structuredClone(constraints);
    this.capacity = capacity;
    this.policy = policy;
  }

  consider(waypoints: readonly Point3[]): CandidateDecision {
    const validation = validateRoute(waypoints, this.constraints, this.policy);
    if (validation.status !== "valid" || validation.metrics.length_m === null) {
      return { outcome: "invalid", validation };
    }
    if (this.candidates.length >= this.capacity) return { outcome: "pool_full", validation };

    // Copy and freeze routes because their geometry is the input to the cache.
    const candidate: RouteCandidate = Object.freeze({
      id: this.candidates.length + 1,
      waypoints: Object.freeze(waypoints.map((point) => Object.freeze([point[0], point[1], point[2]] as const))),
      metrics: Object.freeze({
        length_m: validation.metrics.length_m,
        min_clearance_m: validation.metrics.min_clearance_m,
      }),
    });
    this.candidates.push(candidate);
    return { outcome: "retained", candidate, validation };
  }

  private compare(a: RouteCandidate, b: RouteCandidate): CandidateComparison {
    const key = `${a.id}:${b.id}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const comparison = Object.freeze({
      aId: a.id,
      bId: b.id,
      distinctness: Object.freeze(compareRouteDistinctness(a.waypoints, b.waypoints)),
    });
    this.cache.set(key, comparison);
    return comparison;
  }

  select(preference = this.constraints.preference): CandidateSelection {
    const candidates = [...this.candidates];
    const comparisons: CandidateComparison[] = [];
    const neighbors = candidates.map(() => new Set<number>());
    const pairs: RouteCandidate[][] = [];
    const triples: RouteCandidate[][] = [];

    for (let a = 0; a < candidates.length; a++) {
      for (let b = a + 1; b < candidates.length; b++) {
        const comparison = this.compare(candidates[a], candidates[b]);
        comparisons.push(comparison);
        if (comparison.distinctness.distinct === true) {
          neighbors[a].add(b);
          pairs.push([candidates[a], candidates[b]]);
        }
      }
    }
    for (let a = 0; a < candidates.length; a++) {
      for (const b of neighbors[a]) {
        for (const c of neighbors[b]) {
          if (neighbors[a].has(c)) triples.push([candidates[a], candidates[b], candidates[c]]);
        }
      }
    }
    const singletons = candidates.map((route) => [route]);
    let largestSets = triples.length > 0 ? triples : pairs.length > 0 ? pairs : singletons;
    if (preference === "clearance" && this.constraints.obstacles.length > 0 && candidates.length > 0) {
      const best = preferredCandidate(candidates, preference);
      const setsWithBest = largestSets.filter((set) => set.includes(best));
      if (setsWithBest.length > 0) largestSets = setsWithBest;
    }
    return { routes: chooseSet(largestSets, preference), candidates, comparisons };
  }
}
