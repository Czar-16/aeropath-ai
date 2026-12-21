import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Vector3 } from "three";
import type { Group } from "three";
import type { Point3 } from "../../../src/geometry.ts";

export type LabelLayer = RefObject<HTMLDivElement | null>;

export function SceneLabel({ layer, position, text, className, tint, marker }: {
  layer: LabelLayer;
  position?: Point3;
  text: string;
  className: string;
  tint?: string;
  marker?: string;
}) {
  const anchor = useRef<Group>(null);
  const element = useRef<HTMLSpanElement | null>(null);
  const scratch = useRef(new Vector3());
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    const parent = layer.current;
    if (!parent) return;
    const node = document.createElement("span");
    const label = document.createElement("span");
    label.className = className;
    label.textContent = text;
    if (tint) label.style.color = tint;
    if (marker) node.dataset.testid = marker;
    node.style.position = "absolute";
    node.style.width = "1px";
    node.style.height = "1px";
    node.appendChild(label);
    parent.appendChild(node);
    element.current = node;
    invalidate();
    return () => {
      element.current = null;
      node.remove();
    };
  }, [className, invalidate, layer, marker, text, tint]);

  useFrame(({ camera, size }) => {
    const node = element.current;
    const group = anchor.current;
    if (!group || !node) return;
    const { x, y, z } = group.getWorldPosition(scratch.current).project(camera);
    const transform = `translate3d(${((x + 1) * size.width / 2).toFixed(2)}px,${((1 - y) * size.height / 2).toFixed(2)}px,0)`;
    if (node.style.transform !== transform) node.style.transform = transform;
    node.hidden = z < -1 || z > 1;
  });

  return <group ref={anchor} position={position} />;
}
