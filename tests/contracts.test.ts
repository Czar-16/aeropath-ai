import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { effectiveConstraintsSchema, sceneSchema } from "../src/contracts.ts";

const caseA: unknown = JSON.parse(readFileSync(new URL("../fixtures/scenes/scene_a.json", import.meta.url), "utf8"));
const scene = sceneSchema.parse(caseA);

describe("scene and effective constraint contracts", () => {
  test.each(["a", "b", "c"])("parses the supplied Case %s scene", (id) => {
    const input: unknown = JSON.parse(readFileSync(new URL(`../fixtures/scenes/scene_${id}.json`, import.meta.url), "utf8"));
    expect(sceneSchema.parse(input)).toEqual(input);
  });

  test("defaults the scene preference to shortest and requires a resolved preference in effective constraints", () => {
    const { preference, id, ...fields } = scene;
    expect(sceneSchema.parse({ id, ...fields }).preference).toBe("shortest");
    expect(effectiveConstraintsSchema.safeParse(fields).success).toBe(false);
    expect(effectiveConstraintsSchema.parse({ ...fields, preference })).toEqual({ ...fields, preference });
    expect(sceneSchema.parse({ ...scene, preference: "clearance" }).preference).toBe("clearance");
  });

  test.each([
    "id", "bounds", "start", "goal", "max_altitude", "max_distance", "clearance", "obstacles",
  ])("rejects a scene without %s", (requiredField) => {
    const fields = Object.entries(scene).filter(([key]) => key !== requiredField);
    expect(sceneSchema.safeParse(Object.fromEntries(fields)).success).toBe(false);
  });

  test.each([
    { id: "" },
    { start: [1, 2] },
    { start: [1, 2, 3, 4] },
    { start: ["1", 2, 3] },
    { start: [NaN, 2, 3] },
    { goal: [1, Infinity, 3] },
    { bounds: { min: [0, 0, 0], max: [0, -1, 0] } },
    { bounds: { min: [-Infinity, 0, 0], max: [10, 10, 10] } },
    { max_altitude: -Infinity },
    { max_distance: Infinity },
    { max_distance: 0 },
    { max_distance: -1 },
    { clearance: -0.1 },
    { clearance: NaN },
    { obstacles: null },
    { obstacles: [{ min: [1, 2, 3], max: [1, 2, 3] }] },
    { obstacles: [{ id: "reversed", min: [1, 2, 3], max: [0, 4, 5] }] },
    { obstacles: [{ id: "non-finite", min: [1, 2, 3], max: [1, 2, Infinity] }] },
    { preference: "fastest" },
    { preference: null },
  ])("rejects a malformed field in %j", (patch) => {
    expect(sceneSchema.safeParse({ ...scene, ...patch }).success).toBe(false);
  });

  test("accepts a syntactically valid scene with impossible geometric constraints", () => {
    expect(sceneSchema.safeParse({
      ...scene,
      start: [-1, 5, 2],
      goal: [5, 5, 2],
      max_altitude: -10,
      max_distance: 0.01,
    }).success).toBe(true);
  });

  test("accepts degenerate bounds, outlying degenerate obstacles and zero clearance", () => {
    const input = {
      ...scene,
      bounds: { min: [0, 0, 0], max: [0, 10, 10] },
      obstacles: [{ id: "point", min: [20, 0, 0], max: [20, 0, 0] }],
      clearance: 0,
    };
    expect(sceneSchema.parse(input)).toEqual(input);
  });
});
