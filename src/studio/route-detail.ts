import type { EffectiveConstraints } from "../contracts.ts";
import { closestPointOnBox, interpolatePoint, segmentToAabbDistance } from "../geometry.ts";
import type { Point3 } from "../geometry.ts";
import { ROUTE_TOLERANCE_M, clearanceAllowed, insideBounds, validateRoute } from "../route-validator.ts";
import { WEB_POLICY } from "./contracts.ts";

export function inspectRoute(points: readonly Point3[], scene: EffectiveConstraints) {
  const validation = validateRoute(points, scene, WEB_POLICY);
  const invalidSegments: number[] = [];
  let closest: { segment: number; obstacle: string; distance: number; onRoute: Point3; onBox: Point3 } | null = null;
  if (validation.status === "invalid_candidate") return { validation, invalidSegments, closest };
  for (let index = 0; index < points.length - 1; index++) {
    const a = points[index];
    const b = points[index + 1];
    let valid = insideBounds(a, scene.bounds) && insideBounds(b, scene.bounds) &&
      Math.max(a[2], b[2]) <= scene.max_altitude + ROUTE_TOLERANCE_M;
    for (const obstacle of scene.obstacles) {
      const witness = { fraction: 0 };
      const distance = segmentToAabbDistance(a, b, obstacle, witness);
      valid = clearanceAllowed(distance, scene.clearance, WEB_POLICY) && valid;
      if (!closest || distance < closest.distance) {
        const onRoute = interpolatePoint(a, b, witness.fraction);
        closest = { segment: index, obstacle: obstacle.id, distance, onRoute, onBox: closestPointOnBox(onRoute, obstacle) };
      }
    }
    if (!valid) invalidSegments.push(index);
  }
  return { validation, invalidSegments, closest };
}
