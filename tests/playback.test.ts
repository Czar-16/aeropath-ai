import { describe, expect, it } from "vitest";
import { routePlaybackPose } from "../app/components/viewport/viewport-model";
import type { Point3 } from "../src/geometry";

describe("route playback pose", () => {
  const route: Point3[] = [[0, 0, 0], [2, 0, 0], [2, 0, 0], [2, 0, 4]];

  it("moves by travelled distance and faces the next nonzero segment at a waypoint", () => {
    expect(routePlaybackPose(route, 6, 1 / 6)).toEqual({ point: [1, 0, 0], direction: [1, 0, 0] });
    expect(routePlaybackPose(route, 6, 1 / 3)).toEqual({ point: [2, 0, 0], direction: [0, 0, 1] });
    expect(routePlaybackPose(route, 6, 0.5)).toEqual({ point: [2, 0, 1], direction: [0, 0, 1] });
  });

  it("clamps progress to the endpoints and retains heading at arrival", () => {
    expect(routePlaybackPose(route, 6, -1)).toEqual({ point: [0, 0, 0], direction: [1, 0, 0] });
    expect(routePlaybackPose(route, 6, 2)).toEqual({ point: [2, 0, 4], direction: [0, 0, 1] });
  });

  it("holds a steady pose for a route with zero travel", () => {
    const point: Point3 = [3, 6, 1];
    expect(routePlaybackPose([point, point], 0, 0.5)).toEqual({ point, direction: [1, 0, 0] });
  });
});
