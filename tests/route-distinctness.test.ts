import { describe, expect, test } from "vitest";
import type { Point3 } from "../src/geometry.ts";
import { compareRouteDistinctness } from "../src/route-distinctness.ts";

const straight: Point3[] = [[0, 0, 0], [4, 0, 0]];

describe("sampled route distinctness", () => {
  test("identical routes have zero separation and include both endpoints in sampling", () => {
    expect(compareRouteDistinctness(straight, straight)).toMatchObject({
      status: "measured", distinct: false, distanceM: 0, samplesA: 201, samplesB: 201,
    });
  });

  test("inserting extra waypoints on the same geometry does not make a route distinct", () => {
    const subdivided: Point3[] = [[0, 0, 0], [0.03, 0, 0], [1.76, 0, 0], [4, 0, 0]];
    const result = compareRouteDistinctness(straight, subdivided);
    expect(result.distinct).toBe(false);
    if (result.status !== "measured") throw new Error("Expected a measured comparison.");
    expect(result.distanceM).toBeCloseTo(0, 12);
  });

  test("uses both directions even if only one reveals an intermediate excursion", () => {
    const excursion: Point3[] = [[0, 0, 0], [2, 0, 0], [2, 2, 0], [2, 0, 0], [4, 0, 0]];
    const ab = compareRouteDistinctness(straight, excursion);
    const ba = compareRouteDistinctness(excursion, straight);
    expect(ab).toMatchObject({ status: "witness", distinct: true, direction: "b_to_a", distanceM: 1.5, samplesB: 176 });
    expect(ba).toMatchObject({ status: "witness", distinct: true, direction: "a_to_b", distanceM: 1.5, samplesA: 176 });
  });

  test.each([
    [1.49, false],
    [1.4999995, false],
    [1.5 - Number.EPSILON, false],
    [1.5, true],
    [1.5 + Number.EPSILON, true],
    [1.51, true],
  ])("compares a separation of %f m against the exact threshold", (separation, distinct) => {
    const parallel: Point3[] = [[0, separation, 0], [4, separation, 0]];
    expect(compareRouteDistinctness(straight, parallel)).toMatchObject({
      status: distinct ? "witness" : "measured", distinct, distanceM: separation,
      ...(distinct && { samplesA: 1, samplesB: 0 }),
    });
  });

  test("measures the exact threshold at a sample inside the route", () => {
    // The apex is exactly 2.5 m from the start, a multiple of 0.02 m.
    const triangle: Point3[] = [[0, 0, 0], [2, 1.5, 0], [4, 0, 0]];
    expect(compareRouteDistinctness(straight, triangle)).toMatchObject({
      status: "witness", distinct: true, distanceM: 1.5, direction: "b_to_a", samplesB: 126,
    });
  });

  test("finds a separation witness beyond the former 20,000-sample cutoff", () => {
    const long: Point3[] = [[0, 0, 0], [500, 0, 0]];
    const detour: Point3[] = [[0, 0, 0], [450, 0, 0], [450, 3, 0], [480, 3, 0], [500, 0, 0]];
    const result = compareRouteDistinctness(long, detour);
    expect(result.status).toBe("witness");
    if (result.status !== "witness") throw new Error("Expected a separation witness.");
    expect(result.distanceM).toBeGreaterThanOrEqual(1.5);
    expect(Math.max(result.samplesA, result.samplesB)).toBeGreaterThan(20_000);
  });

  test("completes both directions on identical long routes and reports zero separation", () => {
    const long: Point3[] = [[0, 0, 0], [500, 0, 0]];
    const result = compareRouteDistinctness(long, long);
    expect(result).toMatchObject({
      status: "measured", distinct: false, samplesA: 25_001, samplesB: 25_001,
    });
    if (result.status !== "measured") throw new Error("Expected a complete comparison.");
    expect(result.distanceM).toBeCloseTo(0, 9);
  });

  test("reports an unmeasurable or budget-limited comparison as unknown", () => {
    const veryLong: Point3[] = [[0, 0, 0], [2_500, 0, 0]];
    expect(compareRouteDistinctness([], straight)).toEqual({ status: "unmeasurable", distinct: null });
    expect(compareRouteDistinctness(veryLong, veryLong)).toEqual({ status: "sample_limit", distinct: null });
  });
});
