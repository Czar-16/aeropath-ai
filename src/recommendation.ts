import type { EffectiveConstraints } from "./contracts.ts";
import type { ResultStatusDecision } from "./result-status.ts";

export function explainDecision(decision: ResultStatusDecision, constraints: EffectiveConstraints | null, displayByRank = false): string {
  if (decision.status === "error") return decision.error.message;
  if (decision.status === "infeasible" || decision.status === "not_found") return decision.shortfall.reason;
  const route = decision.routes[0];
  const clearance = route.metrics.min_clearance_m === null
    ? "unbounded obstacle clearance"
    : `${route.metrics.min_clearance_m.toFixed(3)} m minimum obstacle clearance`;
  const recommendation = `Route ${displayByRank ? 1 : route.id} ranks first for the ${constraints?.preference ?? "shortest"} preference. It is ${route.metrics.length_m.toFixed(3)} m long with ${clearance}.`;
  if (decision.status !== "partial") return recommendation;
  const alternatives = constraints?.preference === "clearance"
    ? " The alternatives must be distinct from the recommended route." : "";
  return `${recommendation} ${decision.shortfall.reason}${alternatives}`;
}
