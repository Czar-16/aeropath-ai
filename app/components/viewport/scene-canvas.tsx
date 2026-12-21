"use client";

import { Canvas, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Line } from "@react-three/drei/core/Line.js";
import { TransformControls } from "@react-three/drei/core/TransformControls.js";
import { useEffect, useMemo, useRef } from "react";
import { DoubleSide, Plane, Vector3 } from "three";
import type { Group } from "three";
import type { Aabb, Point3 } from "../../../src/geometry.ts";
import type { Obstacle } from "../../../src/contracts.ts";
import { fromView, roundCoordinate, toView } from "../../../src/studio/coordinates.ts";
import { CanvasControls } from "./canvas-controls";
import { SceneLabel } from "./scene-label";
import type { LabelLayer } from "./scene-label";
import { boxCenter, boxSize, projectionAxes, routeColor, viewMetrics, viewportColors as color } from "./viewport-model";
import type { CanvasSceneProps, TransformMode, View } from "./viewport-model";
import styles from "./viewport.module.css";

const emptyRoutes: NonNullable<CanvasSceneProps["routes"]> = [];
const emptyIds: readonly number[] = [];
const horizontalRotation = [-Math.PI / 2, 0, 0] as const;

function frameSegments({ min, max }: Aabb): [number, number, number][] {
  const points: [number, number, number][] = [];
  for (const axis of [0, 1, 2] as const) {
    const [a, b] = ([0, 1, 2] as const).filter((value) => value !== axis);
    for (const first of [min[a], max[a]]) {
      for (const second of [min[b], max[b]]) {
        const start: [number, number, number] = [...min];
        const end: [number, number, number] = [...min];
        start[a] = end[a] = first;
        start[b] = end[b] = second;
        end[axis] = max[axis];
        points.push(toView(start), toView(end));
      }
    }
  }
  return points;
}

function Frame({ box, tint, opacity = 1, width = 1 }: { box: Aabb; tint: string; opacity?: number; width?: number }) {
  const points = useMemo(() => frameSegments(box), [box]);
  return <Line points={points} segments color={tint} lineWidth={width} transparent opacity={opacity} />;
}

function Floor({ bounds, ceiling, labels }: { bounds: Aabb; ceiling: number; labels: LabelLayer }) {
  const { center, size, span, step } = viewMetrics(bounds);
  const { min, max } = bounds;
  const segments = useMemo(() => {
    const minor: number[] = [];
    const major: number[] = [];
    for (let i = 0; i < 2; i++) {
      for (let index = Math.ceil(min[i] / step); index <= Math.floor(max[i] / step); index++) {
        const point = index * step;
        const line = index % 5 === 0 ? major : minor;
        if (i === 0) line.push(...toView([point, min[1], min[2]]), ...toView([point, max[1], min[2]]));
        else line.push(...toView([min[0], point, min[2]]), ...toView([max[0], point, min[2]]));
      }
    }
    return [new Float32Array(minor), new Float32Array(major)];
  }, [min, max, step]);
  const altitude = Math.min(ceiling, max[2]);
  return <>
    <mesh rotation={horizontalRotation} position={toView([center[0], center[1], min[2] - span * 0.0003])}>
      <planeGeometry args={[size[0], size[1]]} />
      <meshBasicMaterial color="#111b29" transparent opacity={0.52} side={DoubleSide} />
    </mesh>
    {segments.map((positions, index) => (
      <lineSegments key={index}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={index ? color.majorGrid : color.grid} />
      </lineSegments>
    ))}
    <Frame box={bounds} tint={color.boundary} opacity={0.68} />
    {altitude > min[2] && altitude < max[2] && <Frame box={{ min: [min[0], min[1], altitude], max: [max[0], max[1], altitude] }}
      tint="#79a5bf" opacity={0.22} />}
    <Axes bounds={bounds} span={span} labels={labels} />
  </>;
}

function Axes({ bounds, span, labels }: { bounds: Aabb; span: number; labels: LabelLayer }) {
  const [x, y, z] = bounds.min;
  const length = span * 0.15;
  const origin = toView(bounds.min);
  const ends = [[x + length, y, z], [x, y + length, z], [x, y, z + length]] as const;
  const axes = [{ label: "X", tint: "#ff9b87" }, { label: "Y", tint: "#82e5be" }, { label: "Z", tint: "#88beee" }];
  return <group>
    {axes.map(({ label, tint }, index) => (
      <group key={label}>
        <Line points={[origin, toView(ends[index])]} color={tint} lineWidth={1.8} />
        <SceneLabel layer={labels} position={toView(ends[index])} className={styles.axis} text={label} tint={tint} />
      </group>
    ))}
  </group>;
}

type PointerTarget = EventTarget & {
  setPointerCapture: (id: number) => void;
  releasePointerCapture: (id: number) => void;
};

function Endpoint({ endpoint, point, floor, span, view, onMove, labels }: {
  endpoint: "start" | "goal"; point: Point3; floor: number; span: number; view: View; labels: LabelLayer; onMove?: CanvasSceneProps["onMovePoint"];
}) {
  const group = useRef<Group>(null);
  const drag = useRef<{ plane: Plane; delta: Vector3; original: Vector3; id: number } | null>(null);
  const invalidate = useThree((state) => state.invalidate);
  const get = useThree((state) => state.get);
  const enableOrbit = (enabled: boolean) => {
    const controls = get().controls as { enabled?: boolean } | null;
    if (controls && "enabled" in controls) controls.enabled = enabled;
  };
  const source = toView(point);
  const tint = endpoint === "start" ? color.start : color.goal;
  const name = endpoint === "start" ? "Start" : "Goal";
  const radius = span * 0.018;

  const release = (event: ThreeEvent<PointerEvent>, commit: boolean) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId || !group.current) return;
    event.stopPropagation();
    (event.target as PointerTarget).releasePointerCapture(event.pointerId);
    const changed = current.original.distanceToSquared(group.current.position) > 1e-10;
    const moved = fromView(group.current.position.toArray()).map(roundCoordinate) as [number, number, number];
    group.current.position.copy(current.original);
    drag.current = null;
    enableOrbit(true);
    if (commit && changed) onMove?.(endpoint, moved);
    invalidate();
  };

  return <group ref={group} position={source}>
    <mesh
      onPointerDown={onMove && ((event) => {
        if (event.button !== 0 || drag.current || !group.current) return;
        const normal = new Vector3(...(view === "side" ? [1, 0, 0] : view === "front" ? [0, 0, 1] : [0, 1, 0]));
        const original = group.current.position.clone();
        const plane = new Plane().setFromNormalAndCoplanarPoint(normal, original);
        const intersection = event.ray.intersectPlane(plane, new Vector3());
        if (!intersection) return;
        event.stopPropagation();
        (event.target as PointerTarget).setPointerCapture(event.pointerId);
        enableOrbit(false);
        drag.current = { plane, delta: original.clone().sub(intersection), original, id: event.pointerId };
      })}
      onPointerMove={onMove && ((event) => {
        const current = drag.current;
        if (!current || current.id !== event.pointerId || !group.current) return;
        event.stopPropagation();
        const hit = event.ray.intersectPlane(current.plane, new Vector3());
        if (hit) group.current.position.copy(hit.add(current.delta).clampScalar(-1000, 1000));
        invalidate();
      })}
      onPointerUp={onMove && ((event) => release(event, true))}
      onPointerCancel={onMove && ((event) => release(event, false))}
      onLostPointerCapture={onMove && ((event) => {
        if (drag.current?.id !== event.pointerId || !group.current) return;
        group.current.position.copy(drag.current.original);
        drag.current = null;
        enableOrbit(true);
        invalidate();
      })}
    >
      <sphereGeometry args={[radius * 1.82, 16, 12]} />
      <meshBasicMaterial visible={false} />
    </mesh>
    <mesh>
      <sphereGeometry args={[radius, 20, 16]} />
      <meshBasicMaterial color={tint} />
    </mesh>
    <mesh rotation={horizontalRotation} position={[0, floor - point[2], 0]}>
      <ringGeometry args={[radius * 1.32, radius * 1.56, 32]} />
      <meshBasicMaterial color={tint} transparent opacity={0.64} side={DoubleSide} />
    </mesh>
    <Line points={[[0, 0, 0], [0, floor - point[2], 0]]} color={tint} lineWidth={1.1} transparent opacity={0.42} />
    <SceneLabel layer={labels} className={styles.endpoint} text={name} tint={tint} marker={`viewport-${endpoint}-marker`} />
  </group>;
}

function BoxMesh({ obstacle, selected, onSelect }: {
  obstacle: Obstacle; selected: boolean; onSelect?: CanvasSceneProps["onSelectObstacle"];
}) {
  const [x, y, z] = boxSize(obstacle);
  const dimensions = [Math.max(x, 0.001), Math.max(z, 0.001), Math.max(y, 0.001)] as const;
  const local: Aabb = { min: [-x / 2, -y / 2, -z / 2], max: [x / 2, y / 2, z / 2] };
  return <>
    <mesh onClick={onSelect && ((event) => { event.stopPropagation(); onSelect(obstacle.id); })}>
      <boxGeometry args={dimensions} />
      <meshLambertMaterial color={selected ? "#566e85" : "#3a4a61"} transparent opacity={selected ? 0.88 : 0.79} />
    </mesh>
    <Frame box={local} tint={selected ? "#a0c9e8" : "#68819d"} opacity={selected ? 0.95 : 0.68} width={1.1} />
    <mesh rotation={horizontalRotation} position={[0, -z / 2 + 0.001, 0]}>
      <planeGeometry args={[x, y]} />
      <meshBasicMaterial color="#060910" transparent opacity={0.45} side={DoubleSide} />
    </mesh>
  </>;
}

function EditableBox({ obstacle, transform, onSelect, onTransform }: {
  obstacle: Obstacle; transform: TransformMode; onSelect?: CanvasSceneProps["onSelectObstacle"]; onTransform: NonNullable<CanvasSceneProps["onTransformObstacle"]>;
}) {
  const group = useRef<Group>(null);
  const center = toView(boxCenter(obstacle));
  const commit = () => {
    const object = group.current;
    if (!object) return;
    const [wx, wy, wz] = object.scale.toArray();
    const position = fromView(object.position.toArray());
    const size = boxSize(obstacle);
    const scales = [wx, wz, wy];
    const half = size.map((side, index) => Math.abs(side * scales[index] / 2));
    const clamp = (value: number) => roundCoordinate(Math.min(1000, Math.max(-1000, value)));
    const min = position.map((value, index) => clamp(value - half[index])) as [number, number, number];
    const max = position.map((value, index) => clamp(value + half[index])) as [number, number, number];
    object.position.set(...center);
    object.scale.setScalar(1);
    if (min.some((value, axis) => value !== obstacle.min[axis] || max[axis] !== obstacle.max[axis])) onTransform(obstacle.id, min, max);
  };

  return <>
    <group ref={group} position={center}>
      <BoxMesh obstacle={obstacle} onSelect={onSelect} selected />
    </group>
    <TransformControls object={group as React.RefObject<Group>} mode={transform} size={0.78} onMouseUp={commit} />
  </>;
}

function Path({ points, tint, width, opacity = 1, dashed = false, span }: {
  points: readonly Point3[]; tint: string; width: number; opacity?: number; dashed?: boolean; span: number;
}) {
  const mapped = useMemo(() => points.map(toView), [points]);
  if (mapped.length < 2) return null;
  return <Line points={mapped} color={tint} lineWidth={width} transparent opacity={opacity}
    dashed={dashed} dashSize={span * 0.025} gapSize={span * 0.015} depthTest={false} renderOrder={2} />;
}

function Waypoints({ points, tint, radius, opacity = 1 }: { points: readonly Point3[]; tint: string; radius: number; opacity?: number }) {
  return <group>
    {points.map((point, index) => <mesh key={index} position={toView(point)} renderOrder={3}>
      <sphereGeometry args={[radius, 12, 8]} />
      <meshBasicMaterial color={tint} transparent opacity={opacity} depthTest={false} />
    </mesh>)}
  </group>;
}

function SearchPoints({ points, span }: { points: readonly Point3[]; span: number }) {
  const positions = useMemo(() => new Float32Array(points.flatMap(toView)), [points]);
  return <points>
    <bufferGeometry>
      <bufferAttribute attach="attributes-position" args={[positions, 3]} />
    </bufferGeometry>
    <pointsMaterial color={color.search} size={span * 0.009} transparent opacity={0.46} depthWrite={false} />
  </points>;
}

function ProofGeometry({ proof, scene, span }: { proof: NonNullable<CanvasSceneProps["proof"]>; scene: CanvasSceneProps["scene"]; span: number }) {
  const { evidence } = proof;
  if (evidence.kind === "separating_wall") {
    const { crossSection: section } = evidence;
    const [x, y, z] = boxSize(section);
    return <>
      <mesh position={toView(boxCenter(section))}>
        <boxGeometry args={[Math.max(x, span * 0.001), Math.max(z, span * 0.001), Math.max(y, span * 0.001)]} />
        <meshBasicMaterial color={color.proof} transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <Frame box={section} tint={color.proof} opacity={0.88} width={1.55} />
      <Waypoints points={[evidence.farthestCorner]} tint={color.proof} radius={span * 0.016} />
    </>;
  }
  if (evidence.kind === "distance_limit") return <Path points={[scene.start, scene.goal]} tint={color.proof} width={2} dashed span={span} />;
  if (evidence.kind === "empty_operating_space") {
    const ceilings = [evidence.allowedMinAltitudeM, evidence.allowedMaxAltitudeM];
    return <>{ceilings.map((z, index) => <Frame key={index}
      box={{ min: [scene.bounds.min[0], scene.bounds.min[1], z], max: [scene.bounds.max[0], scene.bounds.max[1], z] }}
      tint={color.proof} opacity={0.78} width={1.65} />)}</>;
  }
  return <mesh position={toView(evidence.point)} renderOrder={4}>
    <sphereGeometry args={[span * 0.03, 12, 10]} />
    <meshBasicMaterial color={color.proof} wireframe depthTest={false} />
  </mesh>;
}

function ClearOnContextLoss({ onLost }: { onLost: () => void }) {
  const renderer = useThree((state) => state.gl);
  useEffect(() => {
    const lost = (event: Event) => {
      event.preventDefault();
      onLost();
    };
    renderer.domElement.addEventListener("webglcontextlost", lost);
    return () => renderer.domElement.removeEventListener("webglcontextlost", lost);
  }, [renderer, onLost]);
  return null;
}

export default function SceneCanvas({ onLost, fallback, ...props }: CanvasSceneProps & { onLost: () => void; fallback: React.ReactNode }) {
  const { scene, routes = emptyRoutes, hidden = emptyIds, selected, recommended, proof, explored, draft, playback,
    showClearance, selection, onSelectObstacle, onMovePoint, onTransformObstacle, view, transform, command, syncCamera } = props;
  const { span } = viewMetrics(scene.bounds);
  const labels = useRef<HTMLDivElement>(null);
  const shown = routes.filter(({ id }) => !hidden.includes(id));
  const closest = shown.find(({ id }) => id === (selected ?? recommended))?.closest;
  const [horizontal, vertical] = projectionAxes(view);
  return <>
    <div className={styles.labelLayer} ref={labels} aria-hidden="true" />
    <Canvas
    aria-label={`3D navigation scene. ${view === "perspective" ? "Perspective view" : `${"XYZ"[horizontal]}/${"XYZ"[vertical]} view`}`}
    dpr={[1, 1.7]} gl={{ antialias: true, alpha: true }} frameloop="demand" fallback={fallback}>
    <CanvasControls bounds={scene.bounds} view={view} command={command} syncCamera={syncCamera} />
    <ClearOnContextLoss onLost={onLost} />
    <ambientLight intensity={2.15} />
    <directionalLight position={[-12, 18, 9]} intensity={2.15} />
    <Floor bounds={scene.bounds} ceiling={scene.max_altitude} labels={labels} />
    {scene.obstacles.map((obstacle) => obstacle.id === selection && onTransformObstacle
      ? <EditableBox key={obstacle.id} obstacle={obstacle} transform={transform} onSelect={onSelectObstacle} onTransform={onTransformObstacle} />
      : <group key={obstacle.id} position={toView(boxCenter(obstacle))}>
        <BoxMesh obstacle={obstacle} selected={obstacle.id === selection} onSelect={onSelectObstacle} />
      </group>)}
    {shown.map((route) => {
      const emphasis = route.id === (selected ?? recommended);
      const tint = routeColor(route.rank);
      const opacity = emphasis ? 1 : 0.8;
      return <group key={route.id}>
        <Path points={route.waypoints} tint={tint} width={emphasis ? 3.6 : 2.15} opacity={opacity} dashed={route.id !== recommended} span={span} />
        <Waypoints points={route.waypoints.slice(1, -1)} tint={tint} radius={span * (emphasis ? 0.013 : 0.009)} opacity={opacity} />
      </group>;
    })}
    <Endpoint endpoint="start" point={scene.start} floor={scene.bounds.min[2]} span={span} view={view} onMove={onMovePoint} labels={labels} />
    <Endpoint endpoint="goal" point={scene.goal} floor={scene.bounds.min[2]} span={span} view={view} onMove={onMovePoint} labels={labels} />
    {explored?.length ? <SearchPoints points={explored} span={span} /> : null}
    {showClearance && closest ? <>
      <Path points={[closest.onRoute, closest.onBox]} tint={color.clearance} width={2.5} dashed span={span} />
      <Waypoints points={[closest.onRoute, closest.onBox]} tint={color.clearance} radius={span * 0.012} />
      <SceneLabel layer={labels} position={toView(closest.onBox)} className={styles.clearance} text={`${closest.distance.toFixed(3)} m`} />
    </> : null}
    {draft && <>
      <Path points={draft.points} tint={color.draft} width={1.7} dashed span={span} />
      <Waypoints points={draft.points.slice(1, -1)} tint={color.draft} radius={span * 0.014} />
      {draft.invalidSegments.map((index) => <Path key={index} points={draft.points.slice(index, index + 2)} tint={color.invalid} width={2.5} span={span} />)}
    </>}
    {playback && <>
      <Waypoints points={[playback]} tint="#ffffff" radius={span * 0.023} />
      <mesh position={toView(playback)} rotation={horizontalRotation} renderOrder={4}>
        <ringGeometry args={[span * 0.034, span * 0.042, 32]} />
        <meshBasicMaterial color="#ffffff" side={DoubleSide} depthTest={false} />
      </mesh>
    </>}
    {proof && <ProofGeometry proof={proof} scene={scene} span={span} />}
    </Canvas>
  </>;
}
