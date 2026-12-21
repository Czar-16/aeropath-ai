import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { AgentResult } from "../src/agent.ts";
import { sceneSchema } from "../src/contracts.ts";
import { RouteCandidatePool } from "../src/route-candidates.ts";
import { serializeResult } from "../src/result.ts";
import { validateResult } from "../src/result-schema.ts";

const scene = sceneSchema.parse(JSON.parse(readFileSync(new URL("../fixtures/scenes/scene_a.json", import.meta.url), "utf8")));
const request = "shortest";

function ranked(): AgentResult {
  const pool = new RouteCandidatePool(scene);
  // Deliberately insert in a different order than ranking, with a sub-millimetre waypoint.
  pool.consider([scene.start, [1.75, 0, 6.5000321], [6.25, 0, 6.5000321], scene.goal]);
  pool.consider([scene.start, [1.75, -3.65, 2.5], [6.25, -3.65, 2.5], scene.goal]);
  pool.consider([scene.start, [1.75, 3.4123456, 2.5], [6.25, 3.4123456, 2.5], scene.goal]);
  const { routes } = pool.select();
  return { status: "ok", routes, recommendedRouteId: routes[0].id, effectiveConstraints: scene, attempts: 3,
    explanation: "Offline fixture.", diagnostics: {
      modelTurns: 0, providerRequests: 0, attemptedStrategies: [], generation: [], feasibility: null,
    } };
}
const serialize = (result: AgentResult) => serializeResult({ kind: "navigation", sceneId: scene.id, result }, request);

test("uses full-precision selected order, exact waypoints, actual checks and three-decimal display metrics", () => {
  const internal = ranked();
  const result = serialize(internal);
  expect(validateResult(result)).toBe(true);
  expect(result.routes.map(({ id }) => id)).toEqual(["3", "2", "1"]);
  expect(result.recommended_route_id).toBe("3");
  result.routes.forEach((route, i) => {
    const source = internal.routes[i];
    expect(route).toMatchObject({ rank: i + 1, waypoints: source.waypoints,
      length_m: Number(source.metrics.length_m.toFixed(3)), min_clearance_m: Number(source.metrics.min_clearance_m!.toFixed(3)),
      validation: { status: "valid", checks: { obstacle_clearance: true, bounds: true, altitude: true, distance: true } } });
  });
  expect(result.routes[0].waypoints[1][1]).toBe(3.4123456);
  expect(result.routes[0].min_clearance_m).not.toBe(internal.routes[0].metrics.min_clearance_m);
});

test.each(["invalid", "duplicate geometry", "duplicate ID", "wrong recommendation", "wrong metrics"])(
  "rejects an inconsistent internal selection (%s)", (fault) => {
    const internal = ranked();
    if (internal.status !== "ok") throw new Error("Expected ok");
    const [first, second, third] = internal.routes;
    let result: AgentResult = internal;
    if (fault === "invalid") result = { ...internal, routes: [first, second, { ...third, waypoints: [scene.start, scene.goal] }] };
    if (fault === "duplicate geometry") result = { ...internal, routes: [first, second, { ...second, id: third.id }] };
    if (fault === "duplicate ID") result = { ...internal, routes: [first, second, { ...third, id: second.id }] };
    if (fault === "wrong recommendation") result = { ...internal, recommendedRouteId: third.id };
    if (fault === "wrong metrics") result = { ...internal, routes: [first, second, { ...third, metrics: first.metrics }] };
    expect(() => serialize(result)).toThrow();
  },
);

test("validates the result and rejects violations of status-specific rules", () => {
  const sample = serialize(ranked());
  expect(validateResult(sample)).toBe(true);
  for (const change of [
    { status: "invalid" }, { routes: [] }, { recommended_route_id: 1 }, { constraints_applied: null },
    { status: "partial", routes: sample.routes.slice(1) }, { status: "error", routes: [], recommended_route_id: null },
    { attempts: 13 }, { max_attempts: 11 }, { status: "infeasible", routes: [], recommended_route_id: null,
      shortfall: { kind: "budget_exhausted", code: "OTHER", reason: "No proof was found." } },
  ]) expect(validateResult({ ...sample, ...change })).toBe(false);
});
