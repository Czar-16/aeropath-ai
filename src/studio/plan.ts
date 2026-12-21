import { AlternativeRouteGenerator } from "../alternative-routes.ts";
import { checkFeasibility } from "../feasibility.ts";
import type { FeasibilityResult } from "../feasibility.ts";
import type { Point3 } from "../geometry.ts";
import { generateRoute } from "../pathfinder.ts";
import { explainDecision } from "../recommendation.ts";
import { decideResultStatus } from "../result-status.ts";
import type { ResultStatusDecision } from "../result-status.ts";
import { verifyRoutes } from "../verified-routes.ts";
import type { StudioScene } from "./contracts.ts";
import { WEB_POLICY } from "./contracts.ts";
import { inspectRoute } from "./route-detail.ts";

export interface TraceEvent {
  at: string;
  type: string;
  detail: Record<string, number | boolean | string | null>;
}
export interface SearchSample { attempt: number; expanded: number; points: Point3[] }
export function createTrace() {
  const events: TraceEvent[] = [];
  const searchSamples: SearchSample[] = [];
  function record(type: string, detail: TraceEvent["detail"] = {}) {
    if (events.length < 600) events.push({ at: new Date().toISOString(), type, detail });
  }
  function search(attempt: number, scene: StudioScene, options: Parameters<typeof generateRoute>[1]) {
    const points: Point3[] = [];
    const result = generateRoute(scene, {
      ...options,
      onValidation(event) {
        record("search_validation", { attempt, stage: event.stage, status: event.status, checks: event.failedChecks.join(", ") });
        options?.onValidation?.(event);
      },
      onExpanded(point, expansion) {
        if (expansion === 1 || expansion % 16 === 0) points.push(point);
      },
    });
    searchSamples.push({ attempt, expanded: result.diagnostics.nodesExpanded, points });
    return result;
  }
  return { events, searchSamples, search, record };
}
export type Trace = ReturnType<typeof createTrace>;

export function compilePlan(scene: StudioScene, decision: ResultStatusDecision, attempts: number, feasibility: FeasibilityResult, trace: Trace) {
  const routes = verifyRoutes(decision.routes, scene, WEB_POLICY).map(({ route, validation }, index) => {
    const { closest } = inspectRoute(route.waypoints, scene);
    return { ...route, rank: index + 1, validation, closest };
  });
  trace.record("decision", { status: decision.status, attempts, routes: routes.length, recommended: decision.recommendedRouteId });
  return {
    format: "aeropath.result" as const, version: 1 as const, scene, status: decision.status, attempts, routes,
    recommended: decision.recommendedRouteId, explanation: explainDecision(decision, scene, true),
    proof: feasibility.status === "proven_infeasible" ? feasibility : null,
    shortfall: "shortfall" in decision ? decision.shortfall : null,
    searchSamples: trace.searchSamples, events: trace.events,
    expanded: trace.searchSamples.reduce((total, sample) => total + sample.expanded, 0),
  };
}
export type Plan = ReturnType<typeof compilePlan>;

export function planScene(scene: StudioScene): Plan {
  const trace = createTrace();
  trace.record("planning_started", { preference: scene.preference, obstacles: scene.obstacles.length });
  const feasibility = checkFeasibility(scene, WEB_POLICY);
  trace.record("feasibility_checked", { status: feasibility.status, proof: feasibility.status === "proven_infeasible" ? feasibility.code : null });
  if (feasibility.status === "proven_infeasible") {
    return compilePlan(scene, decideResultStatus({ attempts: 0, selection: { routes: [] }, feasibility })!, 0, feasibility, trace);
  }
  let attempt = 0;
  const generator = new AlternativeRouteGenerator(scene, {
    policy: WEB_POLICY,
    search: (constraints, options) => trace.search(attempt, { ...constraints, id: scene.id }, options),
  });
  for (const { id, strategy } of generator.availableStrategies()) {
    attempt++;
    trace.record("attempt_started", { attempt, strategy: strategy.kind, strategyId: id });
    const result = generator.generateNext(id);
    trace.record("attempt_finished", { attempt, outcome: result?.outcome ?? "skipped",
      nodes: result?.search?.nodesExpanded ?? 0,
      reason: result?.search && "reason" in result.search ? result.search.reason : null });
  }
  const selection = generator.snapshot();
  const decision = decideResultStatus({ attempts: selection.attempts, selection, feasibility });
  if (!decision) throw new Error("Route planning did not produce a terminal decision.");
  return compilePlan(scene, decision, selection.attempts, feasibility, trace);
}
