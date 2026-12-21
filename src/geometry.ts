export type Point3 = readonly [x: number, y: number, z: number];

export interface Aabb {
  //Axis-aligned bounding box, defined by its minimum and maximum corners.
  readonly min: Point3;
  readonly max: Point3;
}

function subtract(a: Point3, b: Point3): Point3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Point3, b: Point3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function distance3D(a: Point3, b: Point3): number {
  return Math.hypot(...subtract(a, b));
}

export function polylineLength(points: readonly Point3[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += distance3D(points[i - 1], points[i]);
  }
  return length;
}

/** A fraction of 0 gives the start, 1 gives the end, and 0.5 gives the midpoint. */
export function interpolatePoint(
  start: Point3,
  end: Point3,
  fraction: number,
): Point3 {
  if (fraction === 0) return start;
  if (fraction === 1) return end;

  return [
    start[0] + fraction * (end[0] - start[0]),
    start[1] + fraction * (end[1] - start[1]),
    start[2] + fraction * (end[2] - start[2]),
  ];
}

export function closestPointOnBox(point: Point3, box: Aabb): Point3 {
  // Clamping each coordinate gives the nearest point anywhere in the closed box.
  return [
    clamp(point[0], box.min[0], box.max[0]),
    clamp(point[1], box.min[1], box.max[1]),
    clamp(point[2], box.min[2], box.max[2]),
  ];
}

export function pointToAabbDistance(point: Point3, box: Aabb): number {
  return distance3D(point, closestPointOnBox(point, box));
}

export function segmentToAabbDistance(
  start: Point3,
  end: Point3,
  box: Aabb,
  witness?: { fraction: number },
): number {
  if (witness) witness.fraction = 0;
  const direction = subtract(end, start);
  let minimum = pointToAabbDistance(start, box);
  if (minimum === 0 || direction.every((component) => component === 0))
    return minimum;

  // The clamping rule can change only when the segment crosses a face plane.
  const breakpoints = new Set([0, 1]);
  for (let axis = 0; axis < 3; axis++) {
    if (direction[axis] === 0) continue;
    for (const face of [box.min[axis], box.max[axis]]) {
      const t = (face - start[axis]) / direction[axis];
      if (t > 0 && t < 1) breakpoints.add(t);
    }
  }

  const cuts = [...breakpoints].sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    const left = cuts[i - 1];
    const right = cuts[i];
    const boundaryDistance = pointToAabbDistance(interpolatePoint(start, end, right), box);
    if (witness && boundaryDistance < minimum) witness.fraction = right;
    minimum = Math.min(minimum, boundaryDistance);
    if (minimum === 0) return 0;

    const midpoint = left + (right - left) / 2;
    if (midpoint === left || midpoint === right) continue;
    const point = interpolatePoint(start, end, midpoint);
    const offset: [number, number, number] = [0, 0, 0];
    const slope: [number, number, number] = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      offset[axis] =
        point[axis] - clamp(point[axis], box.min[axis], box.max[axis]);
      if (offset[axis] !== 0) slope[axis] = direction[axis];
    }

    // At t = midpoint + u, squared distance is |offset + u * slope|².
    // Its derivative vanishes at u = -(offset · slope) / |slope|².
    // Normalize the slope first to avoid squaring very large or small values.
    const speed = Math.hypot(...slope);
    if (speed === 0) {
      const constantDistance = Math.hypot(...offset);
      if (witness && constantDistance < minimum) witness.fraction = midpoint;
      minimum = Math.min(minimum, constantDistance);
    } else {
      const unitSlope: Point3 = [
        slope[0] / speed,
        slope[1] / speed,
        slope[2] / speed,
      ];
      const stationary = midpoint - dot(offset, unitSlope) / speed;
      if (stationary > left && stationary < right) {
        const interiorDistance = pointToAabbDistance(interpolatePoint(start, end, stationary), box);
        if (witness && interiorDistance < minimum) witness.fraction = stationary;
        minimum = Math.min(minimum, interiorDistance);
      }
    }
    if (minimum === 0) return 0;
  }

  return minimum;
}

export function pointToSegmentDistance(
  point: Point3,
  start: Point3,
  end: Point3,
): number {
  const direction = subtract(end, start);
  const length = Math.hypot(...direction);
  if (length === 0) return distance3D(point, start);

  // Project onto the line, then restrict the projected fraction to the segment.
  const unitDirection: Point3 = [
    direction[0] / length,
    direction[1] / length,
    direction[2] / length,
  ];
  const fraction = clamp(
    dot(subtract(point, start), unitDirection) / length,
    0,
    1,
  );
  return distance3D(point, interpolatePoint(start, end, fraction));
}

/** An empty polyline has no nearest point, so its distance is Infinity. */
export function pointToPolylineDistance(
  point: Point3,
  polyline: readonly Point3[],
): number {
  if (polyline.length === 0) return Infinity;
  if (polyline.length === 1) return distance3D(point, polyline[0]);

  let minimum = Infinity;
  for (let i = 1; i < polyline.length; i++) {
    minimum = Math.min(
      minimum,
      pointToSegmentDistance(point, polyline[i - 1], polyline[i]),
    );
  }
  return minimum;
}

/** Yield samples one at a time, with a single sample for a zero-length polyline. */
export function* samplePolyline(
  points: readonly Point3[],
  interval = 0.02,
): Generator<Point3> {
  if (!Number.isFinite(interval) || interval <= 0) {
    throw new RangeError("Sampling interval must be finite and positive.");
  }
  if (points.length === 0) return;

  yield points[0];
  let distanceAtStart = 0;
  let sampleIndex = 1;
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1];
    const end = points[i];
    const segmentLength = distance3D(start, end);
    const distanceAtEnd = distanceAtStart + segmentLength;

    // Keep one global sample index across turns. Each segment excludes its end,
    // so a sample on a join belongs to the next segment and is emitted once.
    while (sampleIndex * interval < distanceAtEnd) {
      const fraction =
        (sampleIndex * interval - distanceAtStart) / segmentLength;
      yield interpolatePoint(start, end, fraction);
      sampleIndex++;
    }
    distanceAtStart = distanceAtEnd;
  }

  if (distanceAtStart > 0) yield points[points.length - 1];
}
