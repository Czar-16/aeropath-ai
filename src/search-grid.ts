import type { EffectiveConstraints } from "./contracts.ts";
import type { Point3 } from "./geometry.ts";

type GridAxes = [number[], number[], number[]];
const AXES = [0, 1, 2] as const;

// Keep both ends of a sorted list when there is room, and spread the remaining
// choices across it. Axis limits can otherwise concentrate samples at one end.
function evenlySpaced(values: number[], count: number): number[] {
  if (values.length <= count) return values;
  if (count === 1) return [values[Math.floor(values.length / 2)]];
  return Array.from({ length: count }, (_, i) =>
    values[Math.round((i / (count - 1)) * (values.length - 1))],
  );
}

function regularCoordinates(min: number, max: number, step: number, limit: number): number[] {
  if (min >= max) return [];

  const lastIndex = Math.floor((max - min) / step);
  const count = Math.min(lastIndex + 1, limit);
  return Array.from({ length: count }, (_, i) => {
    const fraction = count === 1 ? 0 : i / (count - 1);
    if (!Number.isFinite(lastIndex)) {
      // Interpolate without subtracting bounds when their span overflows.
      return (1 - fraction) * min + fraction * max;
    }
    const index = lastIndex < limit ? i : Math.round(fraction * lastIndex);
    return min + index * step;
  });
}

export function buildSearchGrid(
  constraints: EffectiveConstraints,
  requiredPoints: readonly Point3[],
  clearance: number,
  resolution: number,
  axisLimit: number,
): SearchGrid | null {
  const coordinates: GridAxes = [[], [], []];
  for (const axis of AXES) {
    const min = constraints.bounds.min[axis];
    const max = axis === 2
      ? Math.min(constraints.bounds.max[axis], constraints.max_altitude)
      : constraints.bounds.max[axis];
    const axisValues = new Set(requiredPoints.map((point) => point[axis]));
    // A required point may be just outside the nominal box and still pass the
    // validator's tolerance. Keep that exact coordinate even in that case.
    if (min <= max) {
      axisValues.add(min);
      axisValues.add(max);
    }
    if (axisValues.size > axisLimit) return null;

    const faces = new Set<number>();
    for (const box of constraints.obstacles) {
      for (const face of [box.min[axis] - clearance, box.max[axis] + clearance]) {
        if (face >= min && face <= max && !axisValues.has(face)) faces.add(face);
      }
    }
    for (const face of evenlySpaced([...faces].sort((a, b) => a - b), axisLimit - axisValues.size)) {
      axisValues.add(face);
    }

    const regular = regularCoordinates(min, max, resolution, axisLimit)
      .filter((value) => value >= min && value <= max && !axisValues.has(value));
    for (const value of evenlySpaced([...new Set(regular)], axisLimit - axisValues.size)) {
      axisValues.add(value);
    }
    coordinates[axis] = [...axisValues].sort((a, b) => a - b);
  }
  const [x, y, z] = coordinates;
  if (!Number.isSafeInteger(x.length * y.length * z.length)) return null;
  return new SearchGrid(coordinates);
}

export class SearchGrid {
  readonly axisCounts: readonly [number, number, number];
  private readonly axes: GridAxes;

  constructor(axes: GridAxes) {
    this.axes = axes;
    this.axisCounts = [axes[0].length, axes[1].length, axes[2].length];
  }

  idOf(point: Point3): number {
    return this.id(
      this.axes[0].indexOf(point[0]),
      this.axes[1].indexOf(point[1]),
      this.axes[2].indexOf(point[2]),
    );
  }

  *neighbors(id: number): Generator<{ id: number; point: Point3 }> {
    const [nx, ny, nz] = this.axisCounts;
    // Flattening the three grid indices lets the search key nodes by a number
    // and generate their neighbors without building the full grid in memory.
    const x = id % nx;
    const y = Math.floor(id / nx) % ny;
    const z = Math.floor(id / (nx * ny));
    for (let iz = Math.max(0, z - 1); iz <= Math.min(nz - 1, z + 1); iz++) {
      for (let iy = Math.max(0, y - 1); iy <= Math.min(ny - 1, y + 1); iy++) {
        for (let ix = Math.max(0, x - 1); ix <= Math.min(nx - 1, x + 1); ix++) {
          if (ix === x && iy === y && iz === z) continue;
          yield {
            id: this.id(ix, iy, iz),
            point: [this.axes[0][ix], this.axes[1][iy], this.axes[2][iz]],
          };
        }
      }
    }
  }

  private id(x: number, y: number, z: number): number {
    const [nx, ny] = this.axisCounts;
    return x + nx * (y + ny * z);
  }
}
