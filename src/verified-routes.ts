import type { EffectiveConstraints } from "./contracts.ts";
import type { RouteCandidate } from "./route-candidates.ts";
import { compareRouteDistinctness } from "./route-distinctness.ts";
import { validateRoute } from "./route-validator.ts";
import type { RoutePolicy } from "./route-validator.ts";

export function verifyRoutes(routes: readonly RouteCandidate[], constraints: EffectiveConstraints, policy: RoutePolicy = "distance") {
  const ids = new Set<number>();
  return routes.map((route, index) => {
    const validation = validateRoute(route.waypoints, constraints, policy);
    if (validation.status !== "valid" || ids.has(route.id) ||
      validation.metrics.length_m !== route.metrics.length_m ||
      validation.metrics.min_clearance_m !== route.metrics.min_clearance_m) {
      throw new Error("Route identity, validation or metrics are inconsistent.");
    }
    for (const earlier of routes.slice(0, index)) {
      if (compareRouteDistinctness(earlier.waypoints, route.waypoints).distinct !== true) {
        throw new Error("Selected routes must be pairwise distinct.");
      }
    }
    ids.add(route.id);
    return { route, validation };
  });
}
