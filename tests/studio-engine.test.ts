import { describe, expect, test } from "vitest";
import { checkFeasibility } from "../src/feasibility.ts";
import { distance3D } from "../src/geometry.ts";
import { generateRoute } from "../src/pathfinder.ts";
import { validateRoute } from "../src/route-validator.ts";
import { parseSceneJson, sceneFile, studioSceneSchema, WEB_POLICY } from "../src/studio/contracts.ts";
import { fromView, toView } from "../src/studio/coordinates.ts";
import { planScene } from "../src/studio/plan.ts";
import { defaultScene, presets } from "../src/studio/presets.ts";
import { createWorkspace } from "../src/studio/workspace.ts";
import { inspectRoute } from "../src/studio/route-detail.ts";

describe("AeroPath browser planner", () => {
  test.each(presets)("uses the deterministic engine for $name", ({ scene }) => {
    const first = planScene(studioSceneSchema.parse(scene));
    const second = planScene(scene);
    expect(first.routes).toEqual(second.routes);
    if (scene.id === "impossible-crossing") {
      expect(first).toMatchObject({ status: "infeasible", attempts: 0, proof: { code: "WALL_SEPARATES_START_GOAL" } });
    } else {
      expect(first.attempts).toBe(12);
      expect(first.routes.length).toBeGreaterThan(0);
      expect(first.routes.every(({ waypoints }) => validateRoute(waypoints, scene, WEB_POLICY).status === "valid")).toBe(true);
    }
  });

  test("publishes a first AI analysis of the unedited scene without creating an undo step", () => {
    const store = createWorkspace();
    const plan = planScene(defaultScene);
    const revision = store.getState().revision;
    expect(store.getState().acceptAi(revision, plan)).toBe(true);
    expect(store.getState().plan).toBe(plan);
    expect(store.getState().past).toHaveLength(0);
    expect(store.getState().revision).toBe(revision);
  });

  test("keeps search exhaustion separate from a proof", () => {
    const scene = { ...presets[2].scene, clearance: 0.8 };
    expect(planScene(scene)).toMatchObject({ status: "not_found", attempts: 12, proof: null });
  });

  test("captures real expansions and the continuous clearance witness", () => {
    const run = planScene(defaultScene);
    expect(run.expanded).toBeGreaterThan(0);
    expect(run.searchSamples[0].points[0]).toEqual(defaultScene.start);
    for (const route of run.routes) {
      expect(route.closest).not.toBeNull();
      const { onRoute, onBox, distance } = route.closest!;
      expect(distance3D(onRoute, onBox)).toBeCloseTo(distance);
      expect(distance).toBeCloseTo(route.metrics.min_clearance_m!);
    }
  });

  test("rejects contact in the studio even with zero clearance", () => {
    const scene = { ...defaultScene, clearance: 0 };
    const direct = [scene.start, scene.goal];
    expect(validateRoute(direct, scene).status).toBe("valid");
    expect(inspectRoute(direct, scene)).toMatchObject({ validation: { status: "invalid" }, invalidSegments: [0] });
    const result = generateRoute(scene, { policy: WEB_POLICY });
    expect(result.found).toBe(true);
    if (result.found) expect(validateRoute(result.waypoints, scene, WEB_POLICY).status).toBe("valid");
    expect(checkFeasibility({ ...scene, start: [2, 0, 0] }, WEB_POLICY)).toMatchObject({ code: "START_OR_GOAL_INVALID" });
  });

  test("round-trips a scene and waypoints and rejects invalid fields", () => {
    const file = sceneFile(defaultScene, [[2, 3, 4]]);
    expect(parseSceneJson(JSON.stringify(file))).toEqual(file);
    expect(() => parseSceneJson(JSON.stringify({ ...file, version: 2 }))).toThrow(/version/);
    expect(() => parseSceneJson(JSON.stringify({ ...defaultScene, max_distance: 0 }))).toThrow(/max_distance/);
  });

  test("preserves the right-handed altitude mapping", () => {
    expect(toView([-3, -9, 4])).toEqual([-3, 4, 9]);
    expect(fromView(toView([-3, -9, 4]))).toEqual([-3, -9, 4]);
    expect(fromView(toView([0, 0, 0]))).toEqual([0, 0, 0]);
  });
});
