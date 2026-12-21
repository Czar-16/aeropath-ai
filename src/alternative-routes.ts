import { MAX_GENERATION_ATTEMPTS } from "./contracts.ts";
import type { EffectiveConstraints } from "./contracts.ts";
import { detourDirections, findDetourAnchors, findDetourSection } from "./detour-anchors.ts";
import type { DetourDirection } from "./detour-anchors.ts";
import { pointToAabbDistance } from "./geometry.ts";
import type { Point3 } from "./geometry.ts";
import { DEFAULT_SEARCH_PROFILE, FINE_SEARCH_PROFILE, generateRoute } from "./pathfinder.ts";
import type { RouteSearchResult } from "./pathfinder.ts";
import type { RoutePolicy } from "./route-validator.ts";
import { RouteCandidatePool } from "./route-candidates.ts";
import type { CandidateDecision, CandidateSelection } from "./route-candidates.ts";

export { MAX_GENERATION_ATTEMPTS } from "./contracts.ts";

export type AlternativeStrategy = {
  readonly kind: "baseline" | "fine_grid";
} | {
  readonly kind: "near_detour" | "wide_detour";
  readonly direction: DetourDirection;
} | {
  readonly kind: "higher_clearance";
  readonly increaseM: number;
};

export interface AlternativeRouteOptions {
  readonly policy?: RoutePolicy;
  readonly maxAttempts?: number;
  readonly maxExpansionsPerSearch?: number;
  readonly clearanceIncreasesM?: readonly [number, number];
  readonly search?: typeof generateRoute;
}

export interface AlternativeAttempt {
  readonly attempt: number;
  readonly strategy: AlternativeStrategy;
  readonly anchors: readonly Point3[];
  readonly search: RouteSearchResult["diagnostics"] | null;
  readonly candidate: CandidateDecision | null;
  readonly outcome: CandidateDecision["outcome"] | "no_anchor" | "repeated_search" | "search_unsuccessful";
}

export interface AlternativeRouteSnapshot extends CandidateSelection {
  readonly attempts: number;
  readonly internalSearches: number;
  readonly nodesExpanded: number;
  readonly attemptsRemaining: number;
  readonly shortfall: "more_attempts_available" | "attempt_budget_exhausted" | null;
}

function makePlan(
  directions: readonly DetourDirection[],
  constraints: EffectiveConstraints,
  increases: readonly [number, number],
): AlternativeStrategy[] {
  const near = directions.map((direction): AlternativeStrategy => ({ kind: "near_detour", direction }));
  const wide = directions.map((direction): AlternativeStrategy => ({ kind: "wide_detour", direction }));
  const higher = [...increases].sort((a, b) => a - b)
    .map((increaseM): AlternativeStrategy => ({ kind: "higher_clearance", increaseM }));
  const baseline: AlternativeStrategy = { kind: "baseline" };
  const fine: AlternativeStrategy = { kind: "fine_grid" };

  // Try both lateral sides and the upper altitude first when seeking short
  // routes. Clearance requests start with the extra-clearance profiles.
  return constraints.preference === "clearance"
    ? [baseline, higher[1], higher[0], wide[1], wide[0], wide[2], ...near, wide[3], fine]
    : [baseline, near[0], near[1], near[2], wide[1], wide[0], wide[2], near[3], wide[3], fine, ...higher];
}

/** Holds the bounded pool for one request. Each attempt runs at most one A* search. */
export class AlternativeRouteGenerator {
  private readonly constraints: EffectiveConstraints;
  private readonly section: ReturnType<typeof findDetourSection>;
  private readonly plan: readonly AlternativeStrategy[];
  private readonly pool: RouteCandidatePool;
  private readonly policy: RoutePolicy;
  private readonly maxExpansions: number;
  private readonly search: typeof generateRoute;
  private readonly tried = new Set<string>();
  private readonly usedStrategies = new Set<number>();
  private readonly endpointClearance: number;
  private attempts = 0;
  private searches = 0;
  private expansions = 0;

  constructor(constraints: EffectiveConstraints, options: AlternativeRouteOptions = {}) {
    const maxAttempts = options.maxAttempts ?? MAX_GENERATION_ATTEMPTS;
    const maxExpansions = options.maxExpansionsPerSearch ?? DEFAULT_SEARCH_PROFILE.maxExpansions;
    const increases = options.clearanceIncreasesM ?? [0.5, 1.5];
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_GENERATION_ATTEMPTS) {
      throw new RangeError(`Generation attempts must be between 1 and ${MAX_GENERATION_ATTEMPTS}.`);
    }
    if (!Number.isInteger(maxExpansions) || maxExpansions < 0 || maxExpansions > DEFAULT_SEARCH_PROFILE.maxExpansions) {
      throw new RangeError(`Expansions per search must be between 0 and ${DEFAULT_SEARCH_PROFILE.maxExpansions}.`);
    }
    if (increases.some((increase) => !Number.isFinite(increase) || increase < 0)) {
      throw new RangeError("Clearance increases must be finite and nonnegative.");
    }

    this.constraints = structuredClone(constraints);
    this.section = findDetourSection(this.constraints);
    this.plan = makePlan(detourDirections(this.section.axis), this.constraints, increases).slice(0, maxAttempts);
    this.policy = options.policy ?? "distance";
    this.pool = new RouteCandidatePool(this.constraints, maxAttempts, this.policy);
    this.maxExpansions = maxExpansions;
    this.search = options.search ?? generateRoute;
    this.endpointClearance = this.constraints.obstacles.reduce((closest, box) => Math.min(
      closest,
      pointToAabbDistance(this.constraints.start, box),
      pointToAabbDistance(this.constraints.goal, box),
    ), Infinity);
  }

  availableStrategies(): { id: number; strategy: AlternativeStrategy }[] {
    return this.plan.flatMap((strategy, index) => this.usedStrategies.has(index + 1)
      ? []
      : [{ id: index + 1, strategy: structuredClone(strategy) }]);
  }

  /** Run one selected attempt, or use plan order when no strategy is specified. */
  generateNext(strategyId?: number): AlternativeAttempt | null {
    const id = strategyId ?? this.availableStrategies()[0]?.id;
    if (id === undefined || this.usedStrategies.has(id)) return null;
    const strategy = this.plan[id - 1];
    if (strategy === undefined) return null;
    this.usedStrategies.add(id);
    const attempt = ++this.attempts;
    const profile = strategy.kind === "fine_grid" ? FINE_SEARCH_PROFILE : DEFAULT_SEARCH_PROFILE;
    const clearance = this.constraints.clearance;
    const searchClearanceM = strategy.kind === "higher_clearance" && this.constraints.obstacles.length > 0
      ? Math.max(clearance, Math.min(this.endpointClearance, clearance + strategy.increaseM, Number.MAX_VALUE))
      : clearance;
    let anchors: readonly Point3[] = [];
    if (strategy.kind === "near_detour" || strategy.kind === "wide_detour") {
      const detour = findDetourAnchors(this.constraints, this.section, strategy.direction,
        strategy.kind === "wide_detour", searchClearanceM, this.policy);
      if (detour === null) {
        return { attempt, strategy: structuredClone(strategy), anchors, search: null, candidate: null, outcome: "no_anchor" };
      }
      anchors = detour;
    }

    const details = { attempt, strategy: structuredClone(strategy), anchors };
    const key = JSON.stringify([profile.resolutionM, searchClearanceM, anchors]);
    if (this.tried.has(key)) return { ...details, search: null, candidate: null, outcome: "repeated_search" };
    this.tried.add(key);

    const result = this.search(this.constraints, {
      profile: { ...profile, maxExpansions: this.maxExpansions },
      requiredAnchors: anchors,
      searchClearanceM, policy: this.policy,
    });
    this.searches++;
    this.expansions += result.diagnostics.nodesExpanded;
    if (!result.found) {
      return { ...details, search: result.diagnostics, candidate: null, outcome: "search_unsuccessful" };
    }
    const candidate = this.pool.consider(result.waypoints);
    return { ...details, search: result.diagnostics, candidate, outcome: candidate.outcome };
  }

  snapshot(): AlternativeRouteSnapshot {
    const selection = this.pool.select();
    const attemptsRemaining = this.plan.length - this.attempts;
    return {
      ...selection,
      attempts: this.attempts,
      internalSearches: this.searches,
      nodesExpanded: this.expansions,
      attemptsRemaining,
      shortfall: selection.routes.length === 3 ? null
        : attemptsRemaining > 0 ? "more_attempts_available" : "attempt_budget_exhausted",
    };
  }
}
