"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Plan } from "../../../src/studio/plan.ts";
import { Viewport } from "../viewport/viewport.tsx";
import { routePlaybackPose } from "../viewport/viewport-model.ts";
import type { PlaybackPose, ViewportProps } from "../viewport/viewport-model.ts";

type Route = Plan["routes"][number];

export function createPlaybackChannel() {
  let pose: PlaybackPose | null = null;
  const listeners = new Set<() => void>();
  return {
    publish(next: PlaybackPose | null) {
      if (Object.is(next, pose)) return;
      pose = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => pose,
    getServerSnapshot: () => null,
  };
}

export function PlaybackViewport({ channel, route, ...props }: ViewportProps & {
  channel: ReturnType<typeof createPlaybackChannel>;
  route?: Route;
}) {
  const pose = useSyncExternalStore(channel.subscribe, channel.getSnapshot, channel.getServerSnapshot);
  const showParkedDrone = props.displayMode === "playground" && props.appearance !== "studio";
  const parked = useMemo(() => showParkedDrone && route ? routePlaybackPose(route.waypoints, route.metrics.length_m, 0) : null, [route, showParkedDrone]);
  return <Viewport {...props} playback={route ? pose ?? parked : null} />;
}

export function Playback({ route, publish }: { route: Route; publish: (pose: PlaybackPose) => void }) {
  const [percentage, setPercentage] = useState(0);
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
      setPercentage(Math.round(next * 100));
      publish(routePlaybackPose(route.waypoints, route.metrics.length_m, next));
      if (next === 1) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, route, publish]);

  function move(next: number) {
    setPlaying(false);
    progress.current = next;
    setPercentage(Math.round(next * 100));
    publish(routePlaybackPose(route.waypoints, route.metrics.length_m, next));
  }

  function toggle() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (progress.current === 1) move(0);
    setPlaying(true);
  }

  return <div className="playback-controls" role="group" aria-label="Route playback">
    <button type="button" className="playback-toggle" aria-label={playing ? "Pause route" : "Play route"} onClick={toggle}>
      {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      <span>{playing ? "Pause" : "Play"}</span>
    </button>
    <button type="button" aria-label="Restart playback" onClick={() => move(0)}><RotateCcw size={15} aria-hidden="true" /><span>Restart</span></button>
    <input aria-label="Playback position" aria-valuetext={`${percentage}% of route`} type="range" min={0} max={100} value={percentage}
      onChange={(event) => move(Number(event.target.value) / 100)} />
    <output aria-live="off">{percentage}%</output>
    <select aria-label="Playback speed" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
      <option value={2}>2 m/s</option><option value={4}>4 m/s</option><option value={8}>8 m/s</option>
    </select>
  </div>;
}
