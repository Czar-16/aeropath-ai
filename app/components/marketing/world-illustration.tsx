import type { CSSProperties } from "react";
import type { Aabb, Point3 } from "../../../src/geometry";
import type { StudioScene } from "../../../src/studio/contracts";
import styles from "./world-illustration.module.css";

type Point2 = readonly [number, number];
type Tone = readonly [top: string, front: string, end: string];
type WorldStyle = { field: string; land: Tone; buildings: readonly Tone[] };
export type IllustratedPath = { points: readonly Point3[]; color: string; dashed?: boolean; muted?: boolean };

const sky: Tone = ["#bfcaff", "#7189df", "#4f67bd"];
const mint: Tone = ["#c1edac", "#86c897", "#589779"];
const plum: Tone = ["#ddcafa", "#aa88db", "#8463b2"];
const apricot: Tone = ["#ffc49b", "#f39b78", "#c76753"];
const butter: Tone = ["#ffdf8d", "#eeb567", "#c58a48"];
const rose: Tone = ["#f7b3b4", "#df8a96", "#b6667d"];
const grass: Tone = ["#d5efba", "#98c88e", "#7aac77"];
const sand: Tone = ["#f2e2b4", "#d7bf8e", "#bc9d74"];
const frost: Tone = ["#e2e9ff", "#a9bae2", "#899cc8"];
const worlds: Record<string, WorldStyle> = {
  "open-space": { field: "#e5f4dc", land: grass, buildings: [mint] },
  "central-obstacle": { field: "#e2eaff", land: grass, buildings: [apricot] },
  "narrow-passage": { field: "#eee4fc", land: frost, buildings: [plum, sky] },
  "altitude-challenge": { field: "#fff0d2", land: sand, buildings: [butter] },
  "clearance-challenge": { field: "#dfeefa", land: grass, buildings: [sky, plum] },
  "impossible-crossing": { field: "#ffe5dc", land: sand, buildings: [rose] },
};

const width = 560;
const height = 295;
const project = ([x, y, z]: Point3): Point2 => [x * 0.94 + y * 0.69, x * 0.38 - y * 0.43 - z * 0.85];
const percentage = (value: number) => `${value.toFixed(2)}%`;

function level(box: Aabb, z: number): readonly Point3[] {
  return [[box.min[0], box.min[1], z], [box.max[0], box.min[1], z], [box.max[0], box.max[1], z], [box.min[0], box.max[1], z]];
}

function Face({ points, paint, project, className }: {
  points: readonly Point3[]; paint: string; project: (point: Point3) => Point2; className?: string;
}) {
  return <span className={`${styles.face}${className ? ` ${className}` : ""}`} style={{
    "--face-paint": paint,
    "--face-shape": `polygon(${points.map((point) => {
      const [x, y] = project(point);
      return `${percentage(x / width * 100)} ${percentage(y / height * 100)}`;
    }).join(", ")})`,
  } as CSSProperties} />;
}

function Block({ box, tone, project, windows = false }: {
  box: Aabb; tone: Tone; project: (point: Point3) => Point2; windows?: boolean;
}) {
  const low = level(box, box.min[2]);
  const high = level(box, box.max[2]);
  const wall = [low[0], low[1], high[1], high[0]];
  const depth = box.max[2] - box.min[2];
  const span = box.max[0] - box.min[0];
  const slots = Math.min(5, Math.max(1, Math.floor(span)));
  const rows = Math.min(2, Math.floor(depth));
  return <>
    <Face points={[low[1], low[2], high[2], high[1]]} paint={tone[2]} project={project} />
    <Face points={wall} paint={tone[1]} project={project} />
    <Face points={high} paint={tone[0]} project={project} />
    {windows && span > 1 && depth > 1 ? Array.from({ length: slots * rows }, (_, index) => {
      const windowWidth = span / (slots * 1.9);
      const x = box.min[0] + span * ((index % slots + 0.5) / slots) - windowWidth / 2;
      const z = box.min[2] + depth * (rows === 1 ? .45 : .33 + Math.floor(index / slots) * .28);
      const y = box.min[1];
      return <Face key={index} points={[[x, y, z], [x + windowWidth, y, z], [x + windowWidth, y, z + depth * .12], [x, y, z + depth * .12]]}
        paint="#fff9e3a0" project={project} />;
    }) : null}
  </>;
}

function Line({ start, end, tint, dashed, muted, kind = "route" }: {
  start: Point2; end: Point2; tint: string; dashed?: boolean; muted?: boolean; kind?: "route" | "grid" | "stem";
}) {
  const [x, y] = start;
  const dx = end[0] - x;
  const dy = end[1] - y;
  return <span className={styles.segment} data-kind={kind} data-dashed={dashed || undefined} data-muted={muted || undefined}
    style={{
      "--line-x": percentage(x / width * 100), "--line-y": percentage(y / height * 100),
      "--line-length": percentage(Math.hypot(dx, dy) / width * 100),
      "--line-angle": `${Math.atan2(dy, dx).toFixed(6)}rad`, "--stroke": tint,
    } as CSSProperties} />;
}

export function WorldIllustration({ scene, variant = "diagram", paths, labels, ceiling, explored, className }: {
  scene: StudioScene;
  variant?: "card" | "diagram" | "comparison";
  paths?: readonly IllustratedPath[];
  labels?: boolean;
  ceiling?: boolean;
  explored?: readonly Point3[];
  className?: string;
}) {
  const palette = worlds[scene.id] ?? worlds["central-obstacle"];
  const { bounds, obstacles, start, goal } = scene;
  const ground = bounds.min[2];
  const terrain: Aabb = { min: [bounds.min[0], bounds.min[1], ground - 1.1], max: [bounds.max[0], bounds.max[1], ground] };
  const ceilingCorners = ceiling ? level(bounds, Math.min(scene.max_altitude, bounds.max[2])) : [];
  const artworkPoints = [
    ...level(terrain, ground), ...level(terrain, terrain.min[2]), start, goal,
    ...obstacles.flatMap((obstacle) => level(obstacle, obstacle.max[2])),
    ...ceilingCorners,
    ...(explored ?? []),
    ...(paths?.flatMap(({ points }) => points) ?? []),
  ].map(project);
  const minX = Math.min(...artworkPoints.map(([x]) => x));
  const maxX = Math.max(...artworkPoints.map(([x]) => x));
  const minY = Math.min(...artworkPoints.map(([, y]) => y));
  const maxY = Math.max(...artworkPoints.map(([, y]) => y));
  const scale = Math.min((width - 82) / (maxX - minX || 1), (height - 56) / (maxY - minY || 1));
  const fitted = (point: Point3): Point2 => {
    const [x, y] = project(point);
    return [width / 2 + (x - (minX + maxX) / 2) * scale, height / 2 + (y - (minY + maxY) / 2) * scale];
  };
  const ordered = obstacles.map((box, index) => ({ box, tone: palette.buildings[index % palette.buildings.length] }))
    .sort((a, b) => {
      const distance = ({ box }: typeof a) => box.min[0] + box.max[0] - box.min[1] - box.max[1];
      return distance(a) - distance(b);
    });
  const grid = [1, 2, 3, 4, 5].flatMap((fraction) => {
    const x = bounds.min[0] + (bounds.max[0] - bounds.min[0]) * fraction / 6;
    const y = bounds.min[1] + (bounds.max[1] - bounds.min[1]) * fraction / 6;
    return [
      [[x, bounds.min[1], ground], [x, bounds.max[1], ground]],
      [[bounds.min[0], y, ground], [bounds.max[0], y, ground]],
    ] satisfies [Point3, Point3][];
  });
  const worldStyle = { "--world-background": palette.field } as CSSProperties;

  return <div className={`${styles.world}${className ? ` ${className}` : ""}`} data-variant={variant} style={worldStyle} aria-hidden="true">
    <div className={styles.art}>
      <span className={styles.horizon} />
      <Face points={level(terrain, terrain.min[2]).map(([x, y, z]) => [x + .45, y - .25, z])}
        paint="#263a623b" project={fitted} className={styles.shadow} />
      <Block box={terrain} project={fitted} tone={palette.land} />
      {grid.map(([a, b], index) => <Line key={index} start={fitted(a)} end={fitted(b)} tint="#34475c20" kind="grid" />)}
      {ordered.map(({ box }) => <Face key={box.id} points={level(box, ground).map(([x, y, z]) => [x + .55, y - .35, z])}
        paint="#3754612b" project={fitted} />)}
      <div className={styles.buildings}>
        {ordered.map(({ box, tone }) => <Block key={box.id} box={box} tone={tone} project={fitted} windows />)}
      </div>
      {ceilingCorners.map((point, index) => <Line key={index} start={fitted(point)}
        end={fitted(ceilingCorners[(index + 1) % ceilingCorners.length])} tint="#846029" dashed />)}
      {explored?.map((point, index) => {
        const [x, y] = fitted(point);
        return <span className={styles.sample} key={index} style={{
          "--marker-x": percentage(x / width * 100), "--marker-y": percentage(y / height * 100),
        } as CSSProperties} />;
      })}
      {paths?.flatMap(({ points, color, dashed, muted }, route) => points.slice(1).map((point, segment) =>
        <Line key={`${route}-${segment}`} start={fitted(points[segment])} end={fitted(point)} tint={color} dashed={dashed} muted={muted} />,
      ))}
      {[start, goal].map((endpoint, index) => {
        const [x, y] = fitted(endpoint);
        const tint = index ? "#b7462d" : "#286141";
        return <div key={index}>
          <Line start={fitted([endpoint[0], endpoint[1], ground])} end={[x, y]} tint={tint} kind="stem" />
          <span className={styles.marker} data-destination={index === 1 || undefined}
            style={{ "--marker-x": percentage(x / width * 100), "--marker-y": percentage(y / height * 100) } as CSSProperties}>
            {labels ? <span className={styles.label}>{index ? "Goal" : "Start"}</span> : null}
          </span>
        </div>;
      })}
    </div>
  </div>;
}
