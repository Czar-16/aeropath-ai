import { z } from "zod";
import { coordinateSchema, sceneSchema } from "../contracts.ts";
import { MAX_WAYPOINTS } from "../route-validator.ts";

export const SCENE_BYTE_LIMIT = 128 * 1024;
export const MAX_OBSTACLES = 100;
export const WEB_POLICY = "contact-free";
export const sceneCoordinate = coordinateSchema.refine((point) => point.every((value) => Math.abs(value) <= 1000), "Coordinates must be between −1000 and 1000 m.");
const box = z.strictObject({ min: sceneCoordinate, max: sceneCoordinate }).refine(
  ({ min, max }) => min.every((value, axis) => value <= max[axis]), "Each minimum must be at or below its maximum.",
);
const label = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f]+$/u, "Use a name on one line.");
const obstacle = box.safeExtend({ id: label });

export const studioSceneSchema = sceneSchema.safeExtend({
  id: label,
  start: sceneCoordinate,
  goal: sceneCoordinate,
  bounds: box,
  obstacles: z.array(obstacle).max(MAX_OBSTACLES).refine(
    (obstacles) => new Set(obstacles.map(({ id }) => id)).size === obstacles.length, "Obstacle names must be unique.",
  ),
  max_altitude: z.number().min(-1000).max(1000),
  max_distance: z.number().positive().max(4000),
  clearance: z.number().nonnegative().max(1000),
}).strict();
export type StudioScene = z.infer<typeof studioSceneSchema>;

export const sceneFileSchema = z.strictObject({
  format: z.literal("aeropath.scene"),
  version: z.literal(1),
  scene: studioSceneSchema,
  waypoints: z.array(sceneCoordinate).max(MAX_WAYPOINTS - 2).default([]),
});
export type SceneFile = z.infer<typeof sceneFileSchema>;

export function sceneFile(scene: StudioScene, waypoints: SceneFile["waypoints"] = []): SceneFile {
  return { format: "aeropath.scene", version: 1, scene, waypoints };
}

export function parseSceneJson(raw: string): SceneFile {
  if (new TextEncoder().encode(raw).length > SCENE_BYTE_LIMIT) throw new Error("The scene file is larger than 128 KiB.");
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("The file does not contain valid JSON.");
  }
  if (value && typeof value === "object" && "format" in value) {
    const parsed = sceneFileSchema.safeParse(value);
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    throw new Error(`${issue.path.join(".") || "Scene"}: ${issue.message}`);
  }
  const legacy = studioSceneSchema.safeParse(value);
  if (legacy.success) return sceneFile(legacy.data);
  const issue = legacy.error.issues[0];
  throw new Error(`${issue.path.join(".") || "Scene"}: ${issue.message}`);
}

export const aiRequestSchema = z.strictObject({ scene: studioSceneSchema, prompt: z.string().trim().min(1).max(2000) });
