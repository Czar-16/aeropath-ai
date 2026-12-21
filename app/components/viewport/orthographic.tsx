"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import type { Aabb, Point3 } from "../../../src/geometry.ts";
import { roundCoordinate } from "../../../src/studio/coordinates.ts";
import { coordinateName, playbackPose, projectionAxes, routeStroke, studioPlaygroundColors as studioColor,
  viewportColors as color, viewMetrics } from "./viewport-model";
import type { CanvasSceneProps, RoutePattern } from "./viewport-model";
import styles from "./viewport.module.css";

type ScreenPoint = [number, number];
type Drag = { pointerId: number; from: ScreenPoint; to: ScreenPoint; target: "start" | "goal" | "pan" | "obstacle"; bounds?: Aabb };
const routeDashes: Record<RoutePattern, number[]> = { solid: [], dashed: [6, 5], dotted: [1, 5] };

function adjusted(value: number) {
  return roundCoordinate(Math.min(1000, Math.max(-1000, value)));
}

export function Orthographic(props: CanvasSceneProps) {
  const { scene, routes = [], selected, recommended, hidden = [], proof, explored, draft, playback, showClearance,
    onSelectObstacle, selection, onMovePoint, onTransformObstacle, view, command, transform, appearance, displayMode, presentation } = props;
  const surface = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [pan, setPan] = useState<ScreenPoint>([0, 0]);
  const { width, height } = dimensions;
  const [x, y] = projectionAxes(view);
  const { center, size, step } = viewMetrics(scene.bounds);
  // The controls carry a cumulative zoom level so opening the fallback also
  // preserves explicit zoom-button changes made in the 3D viewer.
  const scale = Math.min(width / Math.max(size[x] * 1.3, 1), height / Math.max(size[y] * 1.42, 1)) * command.zoom;
  const position = (point: Point3): ScreenPoint => [
    (point[x] - center[x]) * scale + width / 2 + pan[0],
    (center[y] - point[y]) * scale + height / 2 + pan[1],
  ];
  const canvasPoint = (event: PointerEvent<HTMLCanvasElement>): ScreenPoint => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };
  const shown = routes.filter(({ id }) => !hidden.includes(id));
  const closest = shown.find(({ id }) => id === (selected ?? recommended))?.closest;
  const selectedBox = scene.obstacles.find(({ id }) => id === selection);
  const playful = displayMode === "playground";
  const studioPlayground = playful && appearance === "studio";

  function draw() {
    const canvas = surface.current;
    if (!canvas || !width || !height) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const bufferWidth = Math.ceil(width * dpr);
    const bufferHeight = Math.ceil(height * dpr);
    if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
      canvas.width = bufferWidth;
      canvas.height = bufferHeight;
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    const path = (points: readonly ScreenPoint[], tint: string, weight = 1, dash: number[] = []) => {
      if (points.length < 2) return;
      context.strokeStyle = tint;
      context.lineWidth = weight;
      context.lineJoin = "round";
      context.lineCap = "round";
      context.setLineDash(dash);
      context.beginPath();
      points.forEach(([a, b], i) => i ? context.lineTo(a, b) : context.moveTo(a, b));
      context.stroke();
      context.setLineDash([]);
    };
    const dot = ([a, b]: ScreenPoint, tint: string, radius: number) => {
      context.beginPath();
      context.arc(a, b, radius, 0, Math.PI * 2);
      context.fillStyle = tint;
      context.fill();
    };
    const rectangle = (box: Aabb, stroke: string, fill?: string, weight = 1) => {
      const [left, bottom] = position(box.min);
      const [right, top] = position(box.max);
      if (fill) {
        context.fillStyle = fill;
        context.fillRect(left, top, right - left, bottom - top);
      }
      context.strokeStyle = stroke;
      context.lineWidth = weight;
      context.strokeRect(left, top, right - left, bottom - top);
      return { left, bottom, right, top };
    };
    const bounds = studioPlayground
      ? rectangle(scene.bounds, studioColor.ink, studioColor.grass.top, 2)
      : rectangle(scene.bounds, playful ? "#819e73" : color.boundary, playful ? "#cee5b6" : "#dfe8f4");
    if (!studioPlayground) {
      for (let i = Math.ceil(scene.bounds.min[x] / step); i <= Math.floor(scene.bounds.max[x] / step); i++) {
        const coordinate = i * step;
        const pixel = (coordinate - center[x]) * scale + width / 2 + pan[0];
        path([[pixel, bounds.top], [pixel, bounds.bottom]], playful ? "#bbd4a5" : i % 5 === 0 ? color.majorGrid : color.grid);
      }
      for (let i = Math.ceil(scene.bounds.min[y] / step); i <= Math.floor(scene.bounds.max[y] / step); i++) {
        const coordinate = i * step;
        const pixel = (center[y] - coordinate) * scale + height / 2 + pan[1];
        path([[bounds.left, pixel], [bounds.right, pixel]], playful ? "#bbd4a5" : i % 5 === 0 ? color.majorGrid : color.grid);
      }
    }
    if (y === 2 && scene.max_altitude > scene.bounds.min[y] && scene.max_altitude < scene.bounds.max[y]) {
      const altitude = (center[y] - scene.max_altitude) * scale + height / 2 + pan[1];
      path([[bounds.left, altitude], [bounds.right, altitude]], color.draft, 1, [5, 4]);
    }
    for (const obstacle of scene.obstacles) {
      const active = obstacle.id === selection;
      const box = active && drag.current?.target === "obstacle" && drag.current.bounds ? drag.current.bounds : obstacle;
      const rect = studioPlayground
        ? rectangle(box, active ? "#3447D4" : studioColor.ink, y === 2 ? studioColor.obstacle.front : studioColor.obstacle.top, 2)
        : rectangle(box, active ? "#394fb9" : playful ? "#ac7359" : color.boundary,
          active ? "#b0baf0" : playful ? "#efb399" : "#a0afd166");
      if (active && onTransformObstacle && transform === "scale") dot([rect.right, rect.top], color.ranks[0], 4);
    }
    explored?.forEach((point) => dot(position(point), `${color.search}72`, 1.6));
    for (const route of shown) {
      const { color: tint, pattern } = routeStroke(route.rank, route.id === recommended, studioPlayground);
      const emphasis = route.id === (selected ?? recommended);
      const weight = studioPlayground ? (emphasis ? 4 : 2.5) : (emphasis ? 3 : 1.8);
      path(route.waypoints.map(position), tint, weight, routeDashes[pattern]);
      route.waypoints.slice(1, -1).forEach((waypoint) => dot(position(waypoint), tint, 3));
    }
    if (draft) {
      path(draft.points.map(position), color.draft, 1.8, [5, 4]);
      draft.points.slice(1, -1).forEach((point) => dot(position(point), color.draft, 3));
      for (const index of draft.invalidSegments) path(draft.points.slice(index, index + 2).map(position), color.invalid, 2.6);
    }
    if (proof) {
      const evidence = proof.evidence;
      switch (evidence.kind) {
        case "separating_wall":
          rectangle(evidence.crossSection, color.proof, `${color.proof}38`);
          dot(position(evidence.farthestCorner), color.proof, 4);
          break;
        case "distance_limit":
          path([position(scene.start), position(scene.goal)], color.proof, 2, [5, 4]);
          break;
        case "empty_operating_space":
          if (y === 2) {
            for (const altitude of [evidence.allowedMinAltitudeM, evidence.allowedMaxAltitudeM]) {
              const pixel = (center[y] - altitude) * scale + height / 2 + pan[1];
              path([[bounds.left, pixel], [bounds.right, pixel]], color.proof, 1.5, [5, 4]);
            }
          }
          break;
        default: dot(position(evidence.point), color.proof, 9);
      }
    }
    if (showClearance && closest) {
      path([position(closest.onRoute), position(closest.onBox)], color.clearance, 2.25, [4, 3]);
      dot(position(closest.onRoute), color.clearance, 3);
      dot(position(closest.onBox), color.clearance, 3);
    }
    for (const endpoint of ["start", "goal"] as const) {
      const active = drag.current?.target === endpoint;
      const point = position(scene[endpoint]);
      const marker: ScreenPoint = active && drag.current
        ? [point[0] + drag.current.to[0] - drag.current.from[0], point[1] + drag.current.to[1] - drag.current.from[1]] : point;
      if (studioPlayground) {
        dot(marker, studioColor.ink, 7);
        dot(marker, studioColor[endpoint], 5);
        context.fillStyle = studioColor.ink;
        context.font = '800 13px "Bricolage Grotesque", sans-serif';
        context.fillText(endpoint === "start" ? "Start" : "Goal", marker[0] + 10, marker[1] - 8);
      } else {
        dot(marker, color[endpoint], 5.5);
        context.font = "700 10px monospace";
        context.fillText(endpoint.toUpperCase(), marker[0] + 10, marker[1] - 8);
      }
    }
    if (playback) {
      const { point, direction } = playbackPose(playback);
      const marker = position(point);
      const headingLength = Math.hypot(direction[x], direction[y]);
      if (headingLength) path([marker, [marker[0] + direction[x] / headingLength * 10, marker[1] - direction[y] / headingLength * 10]], "#202a3b", 2);
      dot(marker, "#202a3b", 6.5);
      dot(marker, "#fff8db", 2.7);
    }
    if (!presentation) {
      context.font = "600 10px monospace";
      context.fillStyle = "#4f5f78";
      context.fillText(`${coordinateName(x)} (m)`, bounds.right - 30, bounds.bottom + 15);
      context.fillText(`${coordinateName(y)} (m)`, bounds.left, bounds.top - 8);
    }
  }

  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      setDimensions({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(draw);

  return <canvas ref={surface} className={styles.projection} aria-label={`2D navigation projection, ${coordinateName(x)} and ${coordinateName(y)} in metres`}
    onPointerDown={(event) => {
      if (event.button !== 0 || !scale) return;
      const at = canvasPoint(event);
      let target: Drag["target"] = "pan";
      for (const endpoint of ["start", "goal"] as const) {
        const [cx, cy] = position(scene[endpoint]);
        if (onMovePoint && Math.hypot(cx - at[0], cy - at[1]) <= 15) target = endpoint;
      }
      if (target === "pan" && onSelectObstacle) {
        const clicked = [...scene.obstacles].reverse().find((box) => {
          const [a, b] = position(box.min);
          const [c, d] = position(box.max);
          return at[0] >= a - 6 && at[0] <= c + 6 && at[1] >= d - 6 && at[1] <= b + 6;
        });
        if (clicked) {
          onSelectObstacle(clicked.id);
          if (clicked.id === selection && onTransformObstacle && (transform === "translate" || Math.hypot(position(clicked.max)[0] - at[0], position(clicked.max)[1] - at[1]) <= 18)) target = "obstacle";
        }
      }
      drag.current = { pointerId: event.pointerId, from: at, to: at, target };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      current.to = canvasPoint(event);
      const dx = (current.to[0] - current.from[0]) / scale;
      const dy = (current.from[1] - current.to[1]) / scale;
      if (current.target === "obstacle" && selectedBox) {
        const min: [number, number, number] = [...selectedBox.min];
        const max: [number, number, number] = [...selectedBox.max];
        max[x] = adjusted(max[x] + dx);
        max[y] = adjusted(max[y] + dy);
        if (transform === "translate") {
          min[x] = adjusted(min[x] + dx);
          min[y] = adjusted(min[y] + dy);
        }
        max[x] = Math.max(min[x], max[x]);
        max[y] = Math.max(min[y], max[y]);
        current.bounds = { min, max };
      }
      draw();
    }}
    onPointerUp={(event) => {
      const current = drag.current;
      drag.current = null;
      if (!current || current.pointerId !== event.pointerId) return;
      const dx = current.to[0] - current.from[0];
      const dy = current.to[1] - current.from[1];
      if (Math.hypot(dx, dy) < 0.5) { draw(); return; }
      if (current.target === "pan") {
        setPan(([px, py]) => [px + dx, py + dy]);
      } else if (current.target === "obstacle") {
        if (selectedBox && current.bounds) onTransformObstacle?.(selectedBox.id, current.bounds.min, current.bounds.max);
      } else {
        const point: [number, number, number] = [...scene[current.target]];
        point[x] = adjusted(point[x] + dx / scale);
        point[y] = adjusted(point[y] - dy / scale);
        onMovePoint?.(current.target, point);
      }
      draw();
    }}
    onPointerCancel={() => { drag.current = null; draw(); }}
  />;
}
