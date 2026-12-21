import { useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei/core/OrbitControls.js";
import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import type { ComponentRef } from "react";
import type { StudioScene } from "../../../src/studio/contracts.ts";
import { toView } from "../../../src/studio/coordinates.ts";
import { viewMetrics } from "./viewport-model";
import type { CameraCommand, CameraSync, View } from "./viewport-model";

const cameraDirections: Record<View, [number, number, number]> = {
  perspective: [0.63, 0.63, 1],
  top: [0, 1, 0],
  front: [0, 0, 1],
  side: [1, 0, 0],
};

export function CanvasControls({ bounds, view, command, syncCamera }: { bounds: StudioScene["bounds"]; view: View; command: CameraCommand; syncCamera?: CameraSync }) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const applyingPose = useRef(false);
  const appliedCommand = useRef(-1);
  const source = useId();
  const set = useThree((state) => state.set);
  const get = useThree((state) => state.get);
  const invalidate = useThree((state) => state.invalidate);
  const { width, height } = useThree((state) => state.size);
  const ratio = width / Math.max(1, height);
  const [minX, minY, minZ] = bounds.min;
  const [maxX, maxY, maxZ] = bounds.max;
  const { center, span, size } = useMemo(() => viewMetrics({ min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }),
    [minX, minY, minZ, maxX, maxY, maxZ]);
  const targetPosition = useMemo(() => toView(center), [center]);
  const fit = command.fit;

  useLayoutEffect(() => {
    const target = new Vector3(...targetPosition);
    const direction = new Vector3(...cameraDirections[view]).normalize();
    const verticalFactor = view === "top" ? size[1] : size[2];
    const horizontalFactor = view === "side" ? size[1] : size[0];
    const halfHeight = Math.max(0.55, verticalFactor * 0.64, horizontalFactor * 0.64 / Math.max(0.25, ratio));
    const camera = view === "perspective"
      ? new PerspectiveCamera(39, Math.max(0.25, ratio), 0.005, 25000)
      : new OrthographicCamera(-halfHeight * ratio, halfHeight * ratio, halfHeight, -halfHeight, 0.005, 25000);
    Object.assign(camera, { manual: true });
    camera.up.set(0, view === "top" ? 0 : 1, view === "top" ? -1 : 0);
    const perspectiveDistance = span * Math.max(1.77, 1.45 / Math.max(0.25, ratio));
    camera.position.copy(target).addScaledVector(direction, view === "perspective" ? perspectiveDistance : span * 2.5);
    camera.zoom = 1;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    set({ camera });
    controls.current?.target.copy(target);
    controls.current?.update();
    syncCamera?.publish(source, { view, position: camera.position.toArray(), target: target.toArray(), zoom: camera.zoom });
    invalidate();
  }, [targetPosition, invalidate, ratio, set, size, span, view, fit, source, syncCamera]);

  useLayoutEffect(() => {
    if (appliedCommand.current === command.id) return;
    appliedCommand.current = command.id;
    if (command.kind === "fit") return;
    const camera = get().camera;
    const orbit = controls.current;
    if (!orbit) return;
    const scale = command.kind === "in" ? 1 / 1.28 : 1.28;
    if (camera instanceof OrthographicCamera) {
      camera.zoom = Math.min(32, Math.max(0.2, camera.zoom / scale));
      camera.updateProjectionMatrix();
    } else {
      const offset = camera.position.clone().sub(orbit.target);
      offset.setLength(Math.min(span * 16, Math.max(span * 0.12, offset.length() * scale)));
      camera.position.copy(orbit.target).add(offset);
    }
    orbit.update();
    // OrbitControls does not emit a change event for an external orthographic zoom.
    if (camera instanceof OrthographicCamera) {
      syncCamera?.publish(source, { view, position: camera.position.toArray(), target: orbit.target.toArray(), zoom: camera.zoom });
    }
    invalidate();
  }, [get, command, invalidate, span, source, syncCamera, view]);

  useEffect(() => syncCamera?.subscribe(source, (pose) => {
    const orbit = controls.current;
    if (!orbit || pose.view !== view) return;
    const camera = get().camera;
    applyingPose.current = true;
    camera.position.set(...pose.position);
    camera.zoom = pose.zoom;
    camera.updateProjectionMatrix();
    orbit.target.set(...pose.target);
    orbit.update();
    applyingPose.current = false;
    invalidate();
  }), [get, invalidate, source, syncCamera, view]);

  return <OrbitControls ref={controls} makeDefault target={targetPosition} enableDamping enableRotate={view === "perspective"}
    onChange={syncCamera && (() => {
      const orbit = controls.current;
      if (!orbit || applyingPose.current) return;
      const camera = get().camera;
      syncCamera.publish(source, { view, position: camera.position.toArray(), target: orbit.target.toArray(), zoom: camera.zoom });
    })}
    minDistance={span * 0.12} maxDistance={span * 16} minZoom={0.2} maxZoom={32} />;
}
