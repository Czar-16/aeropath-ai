import { z } from "zod";
import { coordinateSchema, MAX_GENERATION_ATTEMPTS, preferenceSchema } from "./contracts.ts";
import { MAX_WAYPOINTS } from "./route-validator.ts";

const text = z.string().min(1);
const metrics = z.object({
  id: text,
  rank: z.number().int().min(1).max(3),
  waypoints: z.array(coordinateSchema).min(2).max(MAX_WAYPOINTS),
  length_m: z.number().nonnegative(),
  min_clearance_m: z.number().nonnegative(),
  clearance_unbounded: z.literal(true).optional(),
  validation: z.object({
    status: z.literal("valid"),
    checks: z.object({
      obstacle_clearance: z.literal(true), bounds: z.literal(true),
      altitude: z.literal(true), distance: z.literal(true),
    }),
  }),
});

const envelope = z.object({
  schema_version: z.literal("1.0"),
  scene_id: text,
  request: z.string(),
  explanation: text,
  preference: preferenceSchema.nullable(),
  constraints_applied: z.object({
    start: coordinateSchema, goal: coordinateSchema, max_altitude: z.number(),
    max_distance: z.number().positive(), clearance: z.number().nonnegative(), obstacle_ids: z.array(z.string()),
  }).nullable(),
  attempts: z.number().int().min(0).max(MAX_GENERATION_ATTEMPTS),
  max_attempts: z.literal(MAX_GENERATION_ATTEMPTS),
  routes: z.array(metrics).max(3),
  recommended_route_id: text.nullable(),
});
const budget = z.object({ kind: z.literal("budget_exhausted"), code: z.literal("SEARCH_BUDGET_EXHAUSTED"), reason: z.string().min(10) });
const proof = z.object({
  kind: z.literal("proven"),
  code: z.enum(["START_OR_GOAL_INVALID", "DISTANCE_LIMIT", "WALL_SEPARATES_START_GOAL", "OTHER"]),
  reason: z.string().min(10),
});

export const cliResultSchema = z.discriminatedUnion("status", [
  envelope.extend({ status: z.literal("ok"), routes: z.array(metrics).length(3) }),
  envelope.extend({ status: z.literal("partial"), routes: z.array(metrics).min(1).max(2), shortfall: budget }),
  envelope.extend({ status: z.literal("not_found"), routes: z.tuple([]), shortfall: budget }),
  envelope.extend({ status: z.literal("infeasible"), routes: z.tuple([]), shortfall: proof }),
  envelope.extend({ status: z.literal("error"), routes: z.tuple([]), error: z.object({
    code: z.enum(["MALFORMED_INPUT", "TOOL_FAILURE", "LLM_FAILURE", "OTHER"]), message: text,
  }) }),
]).refine((result) =>
  result.recommended_route_id === (result.routes[0]?.id ?? null) &&
  (result.status === "error" || (result.constraints_applied !== null && result.preference !== null)) &&
  (result.status !== "partial" && result.status !== "not_found" || result.attempts === MAX_GENERATION_ATTEMPTS),
);

export function validateResult(value: unknown): boolean {
  return cliResultSchema.safeParse(value).success;
}
