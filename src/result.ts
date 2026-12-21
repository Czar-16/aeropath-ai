import type { AgentResult } from "./agent.ts";
import { MAX_GENERATION_ATTEMPTS } from "./contracts.ts";
import type { EffectiveConstraints } from "./contracts.ts";
import type { UnrecoveredFailure } from "./result-status.ts";
import { compareRouteDistinctness } from "./route-distinctness.ts";
import { validateRoute } from "./route-validator.ts";
import type { NavigationExecution } from "./session.ts";

function envelope(sceneId: string | undefined, request: string, attempts: number, constraints: EffectiveConstraints | null) {
  return {
    schema_version: "1.0", scene_id: sceneId ?? "<unknown>", request,
    preference: constraints?.preference ?? null,
    constraints_applied: constraints && {
      start: constraints.start, goal: constraints.goal, max_altitude: constraints.max_altitude,
      max_distance: constraints.max_distance, clearance: constraints.clearance,
      obstacle_ids: constraints.obstacles.map(({ id }) => id),
    },
    attempts, max_attempts: MAX_GENERATION_ATTEMPTS,
  };
}

export function errorResult(sceneId: string | undefined, request: string, error: UnrecoveredFailure, result?: Pick<AgentResult, "attempts" | "effectiveConstraints">) {
  return {
    ...envelope(sceneId, request, result?.attempts ?? 0, result?.effectiveConstraints ?? null),
    status: "error" as const, routes: [], recommended_route_id: null, error, explanation: error.message,
  };
}

function serializeRoutes(result: AgentResult, constraints: EffectiveConstraints) {
  const ids = new Set<number>();
  return result.routes.map((route, index) => {
    const validation = validateRoute(route.waypoints, constraints);
    if (validation.status !== "valid" || ids.has(route.id) ||
      validation.metrics.length_m !== route.metrics.length_m ||
      validation.metrics.min_clearance_m !== route.metrics.min_clearance_m) {
      throw new Error("Route identity, validation or metrics are inconsistent.");
    }
    for (const earlier of result.routes.slice(0, index)) {
      if (compareRouteDistinctness(earlier.waypoints, route.waypoints).distinct !== true) {
        throw new Error("Selected routes must be pairwise distinct.");
      }
    }
    ids.add(route.id);
    const { bounds, altitude, distance, obstacle_clearance } = validation.checks;
    const clearance = route.metrics.min_clearance_m;
    return {
      id: String(route.id), rank: index + 1, waypoints: route.waypoints,
      length_m: Number(route.metrics.length_m.toFixed(3)),
      min_clearance_m: clearance === null ? 0 : Number(clearance.toFixed(3)),
      ...(clearance === null && { clearance_unbounded: true }),
      validation: { status: validation.status, checks: { obstacle_clearance, bounds, altitude, distance } },
    };
  });
}

export function serializeResult(execution: NavigationExecution, request: string) {
  const { sceneId } = execution;
  if (execution.kind === "file_error") {
    const { code, message } = execution.error;
    const operational = ["SESSION_BUSY", "SESSION_LOCK_FAILED", "SESSION_UNLOCK_FAILED", "SESSION_WRITE_FAILED"].includes(code);
    return errorResult(sceneId, request, { code: operational ? "OTHER" : "MALFORMED_INPUT", message }, execution.result);
  }
  const { result } = execution;
  if (result.status === "error") return errorResult(sceneId, request, result.error, result);
  if (!result.effectiveConstraints || result.recommendedRouteId !== (result.routes[0]?.id ?? null)) {
    throw new Error("Missing effective constraints or inconsistent recommendation.");
  }
  if ("shortfall" in result && result.shortfall.kind === "budget_exhausted" && result.attempts !== MAX_GENERATION_ATTEMPTS) {
    throw new Error("Search budget is still available.");
  }
  const routes = serializeRoutes(result, result.effectiveConstraints);
  const unbounded = routes.some((route) => route.clearance_unbounded);
  return {
    ...envelope(sceneId, request, result.attempts, result.effectiveConstraints),
    status: result.status, routes,
    recommended_route_id: result.recommendedRouteId === null ? null : String(result.recommendedRouteId),
    ...("shortfall" in result && { shortfall: result.shortfall }),
    explanation: result.explanation + (unbounded
      ? " With no obstacles, min_clearance_m uses 0 as a placeholder for unbounded clearance." : ""),
  };
}
