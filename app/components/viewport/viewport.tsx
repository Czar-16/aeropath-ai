"use client";

import dynamic from "next/dynamic";
import { Box, Grid2X2, LocateFixed, Maximize, Minimize, Minus, Move, Plus, Scaling, Shapes } from "lucide-react";
import { Component, useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Orthographic } from "./orthographic";
import { coordinateName, projectionAxes, routeStroke, studioPlaygroundColors, viewNames, viewportColors as color } from "./viewport-model";
import type { CameraCommand, DisplayMode, TransformMode, View, ViewportProps } from "./viewport-model";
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
const coordinateFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 2, useGrouping: false });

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
  const { scene, routes = [], recommended, hidden = [], proof, explored, draft, compact, presentation, appearance, view: controlledView,
    onViewChange, selection, onTransformObstacle, displayMode: controlledMode, defaultDisplayMode = "playground",
    onDisplayModeChange, showClearance } = props;
  const root = useRef<HTMLDivElement>(null);
  const [localView, setLocalView] = useState<View>("perspective");
  const [localMode, setLocalMode] = useState<DisplayMode>(defaultDisplayMode);
  const [command, setCommand] = useState(initialCommand);
  const [transform, setTransform] = useState<TransformMode>("translate");
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [projection, setProjection] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const onLost = useCallback(() => setContextLost(true), []);
  const onReady = useCallback(() => setSceneReady(true), []);
  const view = controlledView ?? localView;
  const displayMode = controlledMode ?? localMode;
  const studio = appearance === "studio";
  const studioPlayground = studio && displayMode === "playground";
  const projected = projection || webgl === false || contextLost;
  const changeMode = (mode: DisplayMode) => {
    if (controlledMode === undefined) setLocalMode(mode);
    onDisplayModeChange?.(mode);
  };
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

  const stageProps = { ...props, view, command, transform, displayMode };
  const [x, y] = projectionAxes(view);
  const fallback = <>
    <Orthographic key={`${command.fit}-${view}`} {...stageProps} />
    {projected && <span className={styles.projectionLabel}>{coordinateName(x)}–{coordinateName(y)} projection</span>}
  </>;
  const editing = Boolean(onTransformObstacle && scene.obstacles.some((obstacle) => obstacle.id === selection));
  const endpoints = studioPlayground ? studioPlaygroundColors : color;
  const showFitLabel = studio && !compact;
  return <div ref={root} className={`${styles.root} ${studio && !presentation ? styles.studio : ""} ${compact ? styles.compact : ""} ${presentation ? styles.presentation : ""} ${pinned ? styles.pinned : ""}`}
    role="region" aria-label="Navigation viewport" data-testid="navigation-viewport" data-display-mode={displayMode}>
    <div className={styles.top}>
      {!presentation && <div className={styles.toolGroup} role="group" aria-label="Viewport display mode">
        <button type="button" aria-pressed={displayMode === "playground"} onClick={() => changeMode("playground")}>
          {!studio && <Shapes size={14} aria-hidden="true" />} Playground
        </button>
        <button type="button" title="Show exact collision boundaries" aria-pressed={displayMode === "technical"} onClick={() => changeMode("technical")}>
          {!studio && <Grid2X2 size={14} aria-hidden="true" />} Technical
        </button>
      </div>}
      {!presentation && <div className={`${styles.toolGroup} ${styles.cameraButtons}`} role="group" aria-label="Camera view">
        {(Object.entries(viewNames) as [View, string][]).map(([key, label]) => (
          <button type="button" key={key} disabled={projected && key === "perspective"} aria-pressed={(projected && view === "perspective" ? "top" : view) === key} onClick={() => changeView(key)}>{label}</button>
        ))}
      </div>}
      {!presentation && <select className={styles.cameraSelect} aria-label="Camera view" value={projected && view === "perspective" ? "top" : view}
        onChange={(event) => changeView(event.target.value as View)}>
        {(Object.entries(viewNames) as [View, string][]).map(([key, label]) => (
          <option key={key} value={key} disabled={projected && key === "perspective"}>{label}</option>
        ))}
      </select>}
      <div className={styles.toolGroup} role="group" aria-label="Viewport controls">
        {!presentation && <>
          <button type="button" className={styles.icon} title="Zoom out" aria-label="Zoom out" onClick={() => cameraAction("out")}><Minus size={14} aria-hidden="true" /></button>
          <button type="button" className={styles.icon} title="Zoom in" aria-label="Zoom in" onClick={() => cameraAction("in")}><Plus size={14} aria-hidden="true" /></button>
        </>}
        <button type="button" className={showFitLabel ? undefined : styles.icon} title="Fit scene"
          aria-label={showFitLabel ? undefined : "Fit scene"} onClick={() => cameraAction("fit")}>
          {showFitLabel ? "Recentre" : <LocateFixed size={14} aria-hidden="true" />}
        </button>
        {!presentation && <button type="button" className={styles.toggle} title="Switch projection" aria-label="2D projection" aria-pressed={projected} disabled={webgl === false || contextLost}
          onClick={() => setProjection((previous) => !previous)}>{projected ? "2D" : <Box size={14} aria-hidden="true" />}</button>}
        <button type="button" className={styles.icon} title={expanded || pinned ? "Exit fullscreen" : "Fullscreen"}
          aria-label={expanded || pinned ? "Exit fullscreen" : "Fullscreen"} onClick={() => void toggleFullscreen()}>
          {expanded || pinned ? <Minimize size={14} aria-hidden="true" /> : <Maximize size={14} aria-hidden="true" />}
        </button>
      </div>
      {editing && <div className={`${styles.toolGroup} ${styles.transformGroup}`} role="group" aria-label="Obstacle transform">
        <button type="button" aria-pressed={transform === "translate"} onClick={() => setTransform("translate")}><Move size={14} aria-hidden="true" /> Move</button>
        <button type="button" aria-pressed={transform === "scale"} onClick={() => setTransform("scale")}><Scaling size={14} aria-hidden="true" /> Resize</button>
      </div>}
    </div>
    <div className={styles.stage}>
      {(!sceneReady || projected) && fallback}
      {!projected && webgl && <div className={styles.renderLayer}>
        <CanvasBoundary onError={onLost}><SceneCanvas {...stageProps} onLost={onLost} onReady={onReady} /></CanvasBoundary>
      </div>}
    </div>
    {!presentation && <div className={styles.bottom}>
      <div className={styles.legend} role="group" aria-label="Viewport legend">
        {!compact && (
          <>
            <span><i style={{ background: endpoints.start }} /> Start</span>
            <span><i style={{ background: endpoints.goal }} /> Goal</span>
          </>
        )}
        {shown.map(({ id, rank }) => {
          const stroke = routeStroke(rank, id === recommended, studioPlayground);
          return <span key={id} title={id === recommended ? `Route ${rank}, recommended` : `Route ${rank}`}>
            <i className={styles[stroke.pattern]} style={{ color: stroke.color }} />
            Route {rank}{id === recommended && <b> ✓</b>}
          </span>;
        })}
        {proof && <span><i style={{ background: color.proof }} /> Proof</span>}
        {draft && <span><i style={{ background: color.draft }} /> Draft</span>}
        {explored?.length ? <span><i style={{ background: color.search }} /> Explored</span> : null}
        {showClearance && <span><i style={{ background: color.clearance }} /> Clearance</span>}
      </div>
      {displayMode === "technical" && <div className={styles.exactDetails}>
        <span className={styles.units}>Exact boundaries <b>· m</b></span>
        <span className={styles.units}>Start [{scene.start.map((value) => coordinateFormat.format(value)).join(", ")}]</span>
        <span className={styles.units}>Goal [{scene.goal.map((value) => coordinateFormat.format(value)).join(", ")}]</span>
      </div>}
    </div>}
    <p className={styles.srOnly}>Start at {scene.start.join(", ")} metres. Goal at {scene.goal.join(", ")} metres.
      {shown.length ? ` ${shown.length} visible routes.` : ""} {proof?.reason}</p>
  </div>;
}
