import { z } from "zod";
import type { Aabb } from "./geometry.ts";

export const MAX_GENERATION_ATTEMPTS = 12;

const finiteNumber = z.number().finite();
const idSchema = z.string().min(1);

export const coordinateSchema = z.tuple([finiteNumber, finiteNumber, finiteNumber]).readonly();
export const preferenceSchema = z.enum(["shortest", "clearance"]);

const cornersSchema = z.object({ min: coordinateSchema, max: coordinateSchema });
const cornerOrderError = {
  path: ["max"],
  message: "Each maximum coordinate must be at least its minimum coordinate.",
};

function hasOrderedCorners({ min, max }: Aabb): boolean {
  return min.every((coordinate, axis) => coordinate <= max[axis]);
}

export const boundsSchema = cornersSchema.refine(hasOrderedCorners, cornerOrderError);
export const obstacleSchema = cornersSchema
  .extend({ id: idSchema })
  .refine(hasOrderedCorners, cornerOrderError);

// Scene parsing checks the input format. Endpoints and limits can be
// well-formed even when they leave no room for a valid route.
export const effectiveConstraintsSchema = z.object({
  bounds: boundsSchema,
  start: coordinateSchema,
  goal: coordinateSchema,
  max_altitude: finiteNumber,
  max_distance: finiteNumber.positive(),
  clearance: finiteNumber.nonnegative(),
  obstacles: z.array(obstacleSchema),
  preference: preferenceSchema,
});

export const sceneSchema = effectiveConstraintsSchema.extend({
  id: idSchema,
  preference: preferenceSchema.default("shortest"),
});

export type Coordinate = z.infer<typeof coordinateSchema>;
export type Preference = z.infer<typeof preferenceSchema>;
export type Obstacle = z.infer<typeof obstacleSchema>;
export type EffectiveConstraints = z.infer<typeof effectiveConstraintsSchema>;
export type Scene = z.infer<typeof sceneSchema>;
