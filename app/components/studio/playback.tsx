"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { distance3D, interpolatePoint } from "../../../src/geometry.ts";
import type { Point3 } from "../../../src/geometry.ts";
import type { Plan } from "../../../src/studio/plan.ts";

export function pointAtProgress(waypoints: readonly Point3[], length: number, fraction: number): Point3 {
  let remaining = length * fraction;
  for (let index = 1; index < waypoints.length; index++) {
    const start = waypoints[index - 1];
    const goal = waypoints[index];
    const distance = distance3D(start, goal);
    if (distance > 0 && remaining <= distance) return interpolatePoint(start, goal, Math.max(remaining, 0) / distance);
    remaining -= distance;
  }
  return waypoints.at(-1)!;
}

export function Playback({ route, publish }: { route: Plan["routes"][number]; publish: (point: Point3 | null) => void }) {
  const [fraction, setFraction] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const progress = useRef(0);
  useEffect(() => {
    if (!playing) return;
    const duration = Math.max(route.metrics.length_m / speed, 0.1) * 1000;
    const initial = progress.current;
    const started = performance.now();
    const tick = (time: number) => {
      const next = Math.min(1, initial + (time - started) / duration);
      progress.current = next;
      setFraction(next);
      publish(pointAtProgress(route.waypoints, route.metrics.length_m, next));
      if (next === 1) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, route, publish]);

  const move = (next: number) => {
    setPlaying(false);
    progress.current = next;
    setFraction(next);
    publish(pointAtProgress(route.waypoints, route.metrics.length_m, next));
  };
  return <div className="playback-controls" aria-label="Route playback">
    <button type="button" aria-label={playing ? "Pause route" : "Play route"} onClick={() => {
      if (playing) setPlaying(false);
      else {
        if (fraction === 1) { progress.current = 0; setFraction(0); }
        setPlaying(true);
      }
    }}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
    <button type="button" aria-label="Restart playback" onClick={() => move(0)}><RotateCcw size={15} /></button>
    <input aria-label="Playback position" type="range" min={0} max={100} value={Math.round(fraction * 100)}
      onChange={(event) => move(Number(event.target.value) / 100)} />
    <select aria-label="Playback speed" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
      <option value={2}>2 m/s</option><option value={4}>4 m/s</option><option value={8}>8 m/s</option>
    </select>
  </div>;
}
