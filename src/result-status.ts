import { MAX_GENERATION_ATTEMPTS } from "./contracts.ts";
import type { FeasibilityResult, InfeasibilityProof } from "./feasibility.ts";
import type { CandidateSelection, RouteCandidate } from "./route-candidates.ts";

export interface UnrecoveredFailure {
  readonly code: "MALFORMED_INPUT" | "TOOL_FAILURE" | "LLM_FAILURE" | "OTHER";
  readonly message: string;
}

export type ResultStatusInput = { readonly attempts: number } & ({
  /** The selected routes are already validated, pairwise distinct and ranked. */
  readonly selection: Pick<CandidateSelection, "routes"> & Partial<Pick<CandidateSelection, "comparisons">>;
  readonly feasibility: FeasibilityResult;
  readonly failure?: never;
} | {
  /** Set when input parsing failed or allowed tool retries have ended. */
  readonly failure: UnrecoveredFailure;
  readonly selection?: never;
  readonly feasibility?: never;
});

type BudgetShortfall = {
  readonly kind: "budget_exhausted";
  readonly code: "SEARCH_BUDGET_EXHAUSTED";
  readonly reason: string;
};

type EmptyResult = {
  readonly routes: readonly [];
  readonly recommendedRouteId: null;
};

type RankedResult = {
  readonly routes: readonly RouteCandidate[];
  readonly recommendedRouteId: number;
};

export type ResultStatusDecision =
  | (RankedResult & { readonly status: "ok" })
  | (RankedResult & { readonly status: "partial"; readonly shortfall: BudgetShortfall })
  | (EmptyResult & {
    readonly status: "infeasible";
    readonly shortfall: {
      readonly kind: "proven";
      readonly code: InfeasibilityProof["code"];
      readonly reason: string;
    };
    readonly proof: InfeasibilityProof;
  })
  | (EmptyResult & { readonly status: "not_found"; readonly shortfall: BudgetShortfall })
  | (EmptyResult & { readonly status: "error"; readonly error: UnrecoveredFailure });

/** Decide a terminal result. Null means the request still has search attempts available. */
export function decideResultStatus(input: ResultStatusInput): ResultStatusDecision | null {
  if (!Number.isInteger(input.attempts) || input.attempts < 0 || input.attempts > MAX_GENERATION_ATTEMPTS) {
    throw new RangeError(`Attempt count must be an integer from 0 to ${MAX_GENERATION_ATTEMPTS}.`);
  }
  if (input.failure) {
    return { status: "error", routes: [], recommendedRouteId: null, error: input.failure };
  }

  const { routes } = input.selection;
  if (routes.length > 3) throw new RangeError("Result status requires a selection of at most three routes.");
  const proof = input.feasibility;
  if (proof.status === "proven_infeasible") {
    if (routes.length !== 0) {
      return {
        status: "error", routes: [], recommendedRouteId: null,
        error: { code: "OTHER", message: "The infeasibility proof conflicts with a validated route." },
      };
    }
    return {
      status: "infeasible", routes: [], recommendedRouteId: null,
      shortfall: { kind: "proven", code: proof.code, reason: proof.reason },
      proof,
    };
  }
  if (routes.length === 3) return { status: "ok", routes, recommendedRouteId: routes[0].id };
  if (input.attempts < MAX_GENERATION_ATTEMPTS) return null;

  const unconfirmed = input.selection.comparisons?.some(({ distinctness }) => distinctness.distinct === null);
  const shortfall: BudgetShortfall = {
    kind: "budget_exhausted",
    code: "SEARCH_BUDGET_EXHAUSTED",
    reason: `After ${MAX_GENERATION_ATTEMPTS} attempts, the search found ${routes.length} of the 3 distinct valid routes requested.` +
      (unconfirmed ? " Some candidate pairs could not be fully compared for distinctness." : ""),
  };
  if (routes.length > 0) return { status: "partial", routes, recommendedRouteId: routes[0].id, shortfall };
  return { status: "not_found", routes: [], recommendedRouteId: null, shortfall };
}
