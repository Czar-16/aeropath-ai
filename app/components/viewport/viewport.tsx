"use client";

import dynamic from "next/dynamic";
import { Box, LocateFixed, Maximize, Minimize, Minus, Move, Plus, Scaling } from "lucide-react";
import { Component, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Orthographic } from "./orthographic";
import { coordinateName, projectionAxes, routeColor, viewNames, viewportColors as color } from "./viewport-model";
import type { CameraCommand, TransformMode, View, ViewportProps } from "./viewport-model";
import styles from "./viewport.module.css";

const SceneCanvas = dynamic(() => import("./scene-canvas"), { ssr: false });
export { createCameraSync } from "./viewport-model";

let webglSupport: boolean | undefined;
function canUseWebGL() {
  if (webglSupport !== undefined) return webglSupport;
  try {
    const context = document.createElement("canvas").getContext("webgl2");
    webglSupport = Boolean(context);
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}

const initialCommand: CameraCommand = { id: 0, fit: 0, zoom: 1, kind: "fit" };

class CanvasBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Viewport(props: ViewportProps) {
  const { scene, routes = [], recommended, hidden = [], proof, explored, draft, compact, view: controlledView,
    onViewChange, selection, onTransformObstacle } = props;
  const root = useRef<HTMLDivElement>(null);
  const [localView, setLocalView] = useState<View>("perspective");
  const [command, setCommand] = useState(initialCommand);
  const [transform, setTransform] = useState<TransformMode>("translate");
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [projection, setProjection] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const onLost = useCallback(() => setContextLost(true), []);
  const view = controlledView ?? localView;
  const projected = projection || webgl === false || contextLost;
  const changeView = (next: View) => {
    if (controlledView === undefined) setLocalView(next);
    onViewChange?.(next);
    setCommand((previous) => ({ id: previous.id + 1, fit: previous.fit + 1, zoom: 1, kind: "fit" }));
  };
  const cameraAction = (kind: CameraCommand["kind"]) => setCommand((previous) => ({
    id: previous.id + 1,
    fit: previous.fit + Number(kind === "fit"),
    kind,
    zoom: kind === "fit" ? 1 : Math.max(0.2, Math.min(32, previous.zoom * (kind === "in" ? 1.28 : 1 / 1.28))),
  }));
  const shown = routes.filter(({ id }) => !hidden.includes(id));

  useEffect(() => {
    const frame = requestAnimationFrame(() => setWebgl(canUseWebGL()));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const update = () => setExpanded(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  useEffect(() => {
    if (!pinned) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPinned(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [pinned]);

  async function toggleFullscreen() {
    if (pinned) setPinned(false);
    else if (document.fullscreenElement === root.current) await document.exitFullscreen();
    else if (root.current?.requestFullscreen) {
      try { await root.current.requestFullscreen(); }
      catch { setPinned(true); }
    } else setPinned(true);
  }

  const stageProps = { ...props, view, command, transform };
  const [x, y] = projectionAxes(view);
  const fallback = <>
    <Orthographic key={`${command.fit}-${view}`} {...stageProps} />
    <span className={styles.projectionLabel}>{coordinateName(x)}–{coordinateName(y)} projection</span>
  </>;
  const editing = Boolean(onTransformObstacle && scene.obstacles.some((obstacle) => obstacle.id === selection));
  return <div ref={root} className={`${styles.root} ${compact ? styles.compact : ""} ${pinned ? styles.pinned : ""}`}
    role="region" aria-label="Navigation viewport" data-testid="navigation-viewport">
    <div className={styles.stage}>
      {projected || webgl === null ? fallback : <CanvasBoundary onError={onLost}>
        <SceneCanvas {...stageProps} onLost={onLost} />
      </CanvasBoundary>}
    </div>
    <div className={styles.top}>
      <div className={styles.toolGroup} role="group" aria-label="Camera view">
        {(Object.entries(viewNames) as [View, string][]).map(([key, label]) => (
          <button type="button" key={key} disabled={projected && key === "perspective"} aria-pressed={(projected && view === "perspective" ? "top" : view) === key} onClick={() => changeView(key)}>{label}</button>
        ))}
      </div>
      <div className={styles.toolGroup} role="group" aria-label="Viewport controls">
        <button type="button" className={styles.icon} title="Zoom out" aria-label="Zoom out" onClick={() => cameraAction("out")}><Minus size={14} aria-hidden="true" /></button>
        <button type="button" className={styles.icon} title="Zoom in" aria-label="Zoom in" onClick={() => cameraAction("in")}><Plus size={14} aria-hidden="true" /></button>
        <button type="button" className={styles.icon} title="Fit scene" aria-label="Fit scene" onClick={() => cameraAction("fit")}><LocateFixed size={14} aria-hidden="true" /></button>
        <button type="button" className={styles.toggle} title="Switch projection" aria-label="2D projection" aria-pressed={projected} disabled={webgl === false || contextLost}
          onClick={() => setProjection((previous) => !previous)}>{projected ? "2D" : <Box size={14} aria-hidden="true" />}</button>
        <button type="button" className={styles.icon} title={expanded || pinned ? "Exit fullscreen" : "Fullscreen"}
          aria-label={expanded || pinned ? "Exit fullscreen" : "Fullscreen"} onClick={() => void toggleFullscreen()}>
          {expanded || pinned ? <Minimize size={14} aria-hidden="true" /> : <Maximize size={14} aria-hidden="true" />}
        </button>
      </div>
    </div>
    {editing && <div className={styles.edit}>
      <div className={styles.toolGroup} role="group" aria-label="Obstacle transform">
        <button type="button" aria-pressed={transform === "translate"} onClick={() => setTransform("translate")}><Move size={14} aria-hidden="true" /> Move</button>
        <button type="button" aria-pressed={transform === "scale"} onClick={() => setTransform("scale")}><Scaling size={14} aria-hidden="true" /> Resize</button>
      </div>
    </div>}
    <div className={styles.bottom}>
      <div className={styles.legend} role="group" aria-label="Viewport legend">
        {!compact && (
          <>
            <span><i style={{ background: color.start }} /> Start</span>
            <span><i style={{ background: color.goal }} /> Goal</span>
          </>
        )}
        {shown.map(({ id, rank }) => <span key={id} title={id === recommended ? `Route ${rank}, recommended` : `Route ${rank}`}>
          <i className={id === recommended ? styles.solid : styles.dashed} style={{ color: routeColor(rank) }} />
          Route {rank}{id === recommended && <b> ✓</b>}
        </span>)}
        {proof && <span><i style={{ background: color.proof }} /> Proof</span>}
        {draft && <span><i style={{ background: color.draft }} /> Draft</span>}
        {explored?.length ? <span><i style={{ background: color.search }} /> Explored</span> : null}
      </div>
      <span className={styles.units}>{view === "perspective" && !projected ? "X · Y · Z" : `${coordinateName(x)} · ${coordinateName(y)}`} <b>m</b></span>
    </div>
    <p className={styles.srOnly}>Start at {scene.start.join(", ")} metres. Goal at {scene.goal.join(", ")} metres.
      {shown.length ? ` ${shown.length} visible routes.` : ""} {proof?.reason}</p>
  </div>;
}
