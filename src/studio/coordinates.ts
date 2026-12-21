import type { Point3 } from "../geometry.ts";

export function toView([x, y, z]: Point3): [number, number, number] {
  return [x, z, y === 0 ? 0 : -y];
}

export function fromView([x, y, z]: Point3): [number, number, number] {
  return [x, z === 0 ? 0 : -z, y];
}

export function roundCoordinate(value: number) {
  return Math.round(value * 1000) / 1000 || 0;
}
