import { pointToPolylineDistance, polylineLength, samplePolyline } from "./geometry.ts";
import type { Point3 } from "./geometry.ts";

export const DISTINCT_DISTANCE_M = 1.5;
export const DISTINCT_SAMPLE_INTERVAL_M = 0.02;
export const MAX_DISTINCT_SAMPLES_PER_DIRECTION = 100_000;

export type RouteDistinctness = {
  status: "measured";
  distinct: false;
  aToBM: number;
  bToAM: number;
  distanceM: number;
  samplesA: number;
  samplesB: number;
} | {
  status: "witness";
  distinct: true;
  direction: "a_to_b" | "b_to_a";
  distanceM: number;
  samplesA: number;
  samplesB: number;
} | {
  status: "sample_limit" | "unmeasurable";
  distinct: null;
};

interface DirectionScan {
  points: Generator<Point3>;
  target: readonly Point3[];
  direction: "a_to_b" | "b_to_a";
  status: "scanning" | "measured" | "sample_limit" | "unmeasurable";
  samples: number;
  maximum: number;
}

/** Measure sampled points against the other route's entire continuous polyline. */
export function compareRouteDistinctness(a: readonly Point3[], b: readonly Point3[]): RouteDistinctness {
  const lengths = [polylineLength(a), polylineLength(b)];
  if (a.length === 0 || b.length === 0 || lengths.some((length) => !Number.isFinite(length))) {
    return { status: "unmeasurable", distinct: null };
  }
  const scans: [DirectionScan, DirectionScan] = [
    { points: samplePolyline(a, DISTINCT_SAMPLE_INTERVAL_M), target: b, direction: "a_to_b",
      status: "scanning", samples: 0, maximum: 0 },
    { points: samplePolyline(b, DISTINCT_SAMPLE_INTERVAL_M), target: a, direction: "b_to_a",
      status: "scanning", samples: 0, maximum: 0 },
  ];
  const [aToB, bToA] = scans;
  // Interleave the directions so an early witness on either route can finish the comparison.
  while (aToB.status === "scanning" || bToA.status === "scanning") {
    for (const scan of scans) {
      if (scan.status !== "scanning") continue;
      const next = scan.points.next();
      if (next.done) {
        scan.status = "measured";
        continue;
      }
      if (scan.samples >= MAX_DISTINCT_SAMPLES_PER_DIRECTION) {
        scan.status = "sample_limit";
        continue;
      }
      scan.samples++;
      const distance = pointToPolylineDistance(next.value, scan.target);
      if (!Number.isFinite(distance)) {
        scan.status = "unmeasurable";
        continue;
      }
      if (distance >= DISTINCT_DISTANCE_M) {
        return { status: "witness", distinct: true, direction: scan.direction, distanceM: distance,
          samplesA: aToB.samples, samplesB: bToA.samples };
      }
      scan.maximum = Math.max(scan.maximum, distance);
    }
  }
  if (aToB.status !== "measured" || bToA.status !== "measured") {
    const status = aToB.status === "sample_limit" || bToA.status === "sample_limit" ? "sample_limit" : "unmeasurable";
    return { status, distinct: null };
  }
  return {
    status: "measured",
    distinct: false,
    aToBM: aToB.maximum,
    bToAM: bToA.maximum,
    distanceM: Math.max(aToB.maximum, bToA.maximum),
    samplesA: aToB.samples,
    samplesB: bToA.samples,
  };
}
