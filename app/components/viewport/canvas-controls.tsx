import { useEffect, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei/core/OrbitControls.js";
import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import type { ComponentRef } from "react";
import type { StudioScene } from "../../../src/studio/contracts.ts";
import { toView } from "../../../src/studio/coordinates.ts";
import { viewMetrics } from "./viewport-model";
import type { CameraCommand, CameraSync, View } from "./viewport-model";

const cameraDirections: Record<View, [number, number, number]> = {
  perspective: [0.67, 0.68, 1],
  top: [0, 1, 0],
  front: [0, 0, 1],
  side: [1, 0, 0],
};
const studioPerspectiveDirection: [number, number, number] = [1.14, 0.50, 1];

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
function watchReducedMotion(callback: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

export function CanvasControls({ bounds, view, command, syncCamera, presentation, playful, studioPlayground }: {
  bounds: StudioScene["bounds"]; view: View; command: CameraCommand; syncCamera?: CameraSync;
  presentation?: boolean; playful: boolean; studioPlayground: boolean;
}) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const applyingPose = useRef(false);
  const appliedCommand = useRef(-1);
  const zoomTarget = useRef<Vector3 | null>(null);
  const source = useId();
  const set = useThree((state) => state.set);
  const get = useThree((state) => state.get);
  const invalidate = useThree((state) => state.invalidate);
  const { width, height } = useThree((state) => state.size);
  const reducedMotion = useSyncExternalStore(watchReducedMotion, () => window.matchMedia(reducedMotionQuery).matches, () => true);
  const ratio = width / Math.max(1, height);
  const [minX, minY, minZ] = bounds.min;
  const [maxX, maxY, maxZ] = bounds.max;
  const { center, span, size } = useMemo(() => viewMetrics({ min: [minX, minY, minZ], max: [maxX, maxY, maxZ] }),
    [minX, minY, minZ, maxX, maxY, maxZ]);
  const studioPerspective = studioPlayground && view === "perspective";
  const targetPosition = useMemo(() => {
    if (view !== "perspective") return toView(center);
    const elevation = studioPerspective ? size[2] * .21 : playful ? Math.min(size[2] * .17, span * .09) : size[2] * .42;
    return toView([center[0], center[1], minZ + elevation]);
  }, [center, minZ, size, view, span, playful, studioPerspective]);
  const fit = command.fit;

  useLayoutEffect(() => {
    zoomTarget.current = null;
    const target = new Vector3(...targetPosition);
    const direction = new Vector3(...(studioPerspective ? studioPerspectiveDirection : cameraDirections[view])).normalize();
    const verticalFactor = view === "top" ? size[1] : size[2];
    const horizontalFactor = view === "side" ? size[1] : size[0];
    const halfHeight = Math.max(0.55, verticalFactor * 0.64, horizontalFactor * 0.64 / Math.max(0.25, ratio));
    const near = span * .008;
    const aspect = Math.max(0.25, ratio);
    const camera = view === "perspective"
      ? new PerspectiveCamera(studioPerspective ? 27 : 39, aspect, near, 25000)
      : new OrthographicCamera(-halfHeight * ratio, halfHeight * ratio, halfHeight, -halfHeight, near, 25000);
    Object.assign(camera, { manual: true });
    camera.up.set(0, view === "top" ? 0 : 1, view === "top" ? -1 : 0);
    const perspectiveDistance = studioPerspective
      ? Math.max(span * 2.04, span * 2.92 / aspect, size[2] * 3.5)
      : span * Math.max(1.83, 1.95 / aspect);
    camera.position.copy(target).addScaledVector(direction, view === "perspective" ? perspectiveDistance : span * 2.5);
    camera.zoom = 1;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    set({ camera });
    controls.current?.target.copy(target);
    controls.current?.update();
    syncCamera?.publish(source, { view, position: camera.position.toArray(), target: target.toArray(), zoom: camera.zoom });
    invalidate();
  }, [targetPosition, invalidate, ratio, set, size, span, view, fit, source, syncCamera, studioPerspective]);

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
      const offset = (zoomTarget.current ?? camera.position).clone().sub(orbit.target);
      offset.setLength(Math.min(span * 16, Math.max(span * 0.12, offset.length() * scale)));
      const target = offset.add(orbit.target);
      if (!syncCamera && !reducedMotion) zoomTarget.current = target;
      else camera.position.copy(target);
    }
    orbit.update();
    // OrbitControls does not emit a change event for an external orthographic zoom.
    if (camera instanceof OrthographicCamera) {
      syncCamera?.publish(source, { view, position: camera.position.toArray(), target: orbit.target.toArray(), zoom: camera.zoom });
    }
    invalidate();
  }, [get, command, invalidate, span, source, syncCamera, view, reducedMotion]);

  useFrame(({ camera }, delta) => {
    const target = zoomTarget.current;
    if (!target) return;
    camera.position.lerp(target, reducedMotion ? 1 : 1 - Math.exp(-17 * delta));
    if (camera.position.distanceToSquared(target) < (span * .001) ** 2) {
      camera.position.copy(target);
      zoomTarget.current = null;
    } else invalidate();
    controls.current?.update();
  });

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

  return <OrbitControls ref={controls} makeDefault target={targetPosition} enableDamping={!reducedMotion} enableRotate={view === "perspective"}
    enableZoom={!presentation} onStart={() => { zoomTarget.current = null; }}
    onChange={syncCamera && (() => {
      const orbit = controls.current;
      if (!orbit || applyingPose.current) return;
      const camera = get().camera;
      syncCamera.publish(source, { view, position: camera.position.toArray(), target: orbit.target.toArray(), zoom: camera.zoom });
    })}
    minDistance={span * 0.12} maxDistance={span * 16} minZoom={0.2} maxZoom={32} />;
}
