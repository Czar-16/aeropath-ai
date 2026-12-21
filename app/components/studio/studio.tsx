"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ChevronDown, Download, FolderOpen, History, Redo2, Route, Undo2, Upload, X } from "lucide-react";
import { useStore } from "zustand";
import { Viewport, createCameraSync } from "../viewport/viewport.tsx";
import type { DisplayMode } from "../viewport/viewport-model.ts";
import { parseSceneJson, sceneFile, SCENE_BYTE_LIMIT } from "../../../src/studio/contracts.ts";
import type { StudioScene } from "../../../src/studio/contracts.ts";
import { createWorkspace, keepDemoWorkspace, persistWorkspace, WORKSPACE_KEY } from "../../../src/studio/workspace.ts";
import { presets } from "../../../src/studio/presets.ts";
import { inspectRoute } from "../../../src/studio/route-detail.ts";
import type { Plan, TraceEvent } from "../../../src/studio/plan.ts";
import { SceneControls } from "./controls.tsx";
import { downloadJson, Inspector } from "./inspector.tsx";
import { createPlaybackChannel, Playback, PlaybackViewport } from "./playback.tsx";
import { MetricChart, Results } from "./results.tsx";
import { usePlanner } from "./use-planner.ts";

const examples = ["Increase clearance to one metre.", "Find three routes and recommend the shortest.", "Explain why this route is impossible."];

type View = "perspective" | "top" | "side" | "front";
type MobilePanel = "viewport" | "scene" | "routes" | "inspector";

export function Studio({ demoScene, showAi }: { demoScene?: StudioScene; showAi: boolean }) {
  const [store] = useState(() => createWorkspace(demoScene));
  const router = useRouter();
  const [keeping, startKeep] = useTransition();
  const temporary = Boolean(demoScene);
  const current = useStore(store, (state) => state.current);
  const saved = useStore(store, (state) => state.saved);
  const revision = useStore(store, (state) => state.revision);
  const canUndo = useStore(store, (state) => state.past.length > 0);
  const canRedo = useStore(store, (state) => state.future.length > 0);
  const plan = useStore(store, (state) => state.plan);
  const comparison = useStore(store, (state) => state.comparison);
  const notice = useStore(store, (state) => state.notice);
  const [mobile, setMobile] = useState<MobilePanel>("viewport");
  const [selection, setSelection] = useState<string | null>(null);
  const [routeSelection, setRouteSelection] = useState<{ plan: Plan; id: number } | null>(null);
  const [visibility, setVisibility] = useState<{ plan: Plan; hidden: number[] } | null>(null);
  const [clearanceShown, setClearanceShown] = useState(false);
  const [draftActive, setDraftActive] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [cameraSync] = useState(createCameraSync);
  const [comparisonView, setComparisonView] = useState<View>("perspective");
  const [displayMode, setDisplayMode] = useState<DisplayMode>("playground");
  const [exploration, setExploration] = useState<{ plan: Plan; attempt: number } | null>(null);
  const [playback] = useState(createPlaybackChannel);
  const [name, setName] = useState("");
  const [savedName, setSavedName] = useState("");
  const [mode, setMode] = useState<"manual" | "ai">("manual");
  const [available, setAvailable] = useState<{ available: boolean; message?: string } | null>(null);
  const [prompt, setPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiEvents, setAiEvents] = useState<TraceEvent[]>([]);
  const checkedAiStatus = useRef(false);
  const aiRequest = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const viewportTab = useRef<HTMLButtonElement>(null);
  const isHydrated = useRef(false);
  const { run, cancel, busy, error } = usePlanner();

  useEffect(() => {
    if (!temporary && !isHydrated.current) {
      isHydrated.current = true;
      try {
        store.getState().hydrate(localStorage.getItem(WORKSPACE_KEY));
      } catch {
        store.getState().notify("Browser storage is unavailable. Export a scene to save it.");
      }
    }
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.revision !== previous.revision) {
        cancel();
        aiRequest.current?.abort();
        playback.publish(null);
      }
      if (!temporary && (state.current !== previous.current || state.saved !== previous.saved)) {
        try {
          localStorage.setItem(WORKSPACE_KEY, persistWorkspace(state.current, state.saved));
        } catch {
          store.getState().notify("Your changes are available in this tab. Browser storage could not save them.");
        }
      }
    });
    const initial = store.getState();
    if (!initial.plan) {
      void run(initial.current.scene).then((reply) => {
        if (reply?.kind === "plan") store.getState().publish(initial.revision, reply.plan);
      });
    }
    return () => {
      unsubscribe();
      aiRequest.current?.abort();
    };
  }, [store, run, cancel, playback, temporary]);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" ||
        (event.target instanceof HTMLElement && (event.target.matches("input, textarea, select") || event.target.isContentEditable))) return;
      event.preventDefault();
      if (event.shiftKey) store.getState().redo();
      else store.getState().undo();
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [store]);

  const scene = current.scene;
  const preset = presets.find(({ scene: item }) => item.id === scene.id);
  const selected = (routeSelection?.plan === plan ? routeSelection?.id : null) ?? plan?.recommended ?? null;
  const hidden = (visibility?.plan === plan ? visibility?.hidden : null) ?? [];
  const viewedRoute = plan?.routes.find(({ id }) => id === selected);
  const exploredAttempt = (exploration?.plan === plan ? exploration?.attempt : null) ?? null;
  const explored = plan?.searchSamples.find(({ attempt }) => attempt === exploredAttempt)?.points;
  const points = useMemo(() => [scene.start, ...current.waypoints, scene.goal], [scene.start, scene.goal, current.waypoints]);
  const draftDetail = useMemo(() => draftActive ? inspectRoute(points, scene) : null, [draftActive, points, scene]);

  function showViewport() {
    viewportTab.current?.focus();
    setMobile("viewport");
  }

  function showTechnicalOverlay() {
    setComparisonOpen(false);
    setDisplayMode("technical");
    showViewport();
  }

  async function generate(kind: "plan" | "compare" = "plan") {
    const state = store.getState();
    playback.publish(null);
    store.getState().notify(null);
    if (kind === "plan") setComparisonOpen(false);
    const reply = await run(state.current.scene, kind);
    if (reply?.kind === "plan") store.getState().publish(state.revision, reply.plan);
    if (reply?.kind === "compare" && state.revision === store.getState().revision) {
      store.getState().publishComparison(state.revision, reply.comparison);
      setComparisonOpen(true);
      showViewport();
    }
  }

  function keepDemo() {
    try {
      const updated = keepDemoWorkspace(store.getState().current, localStorage.getItem(WORKSPACE_KEY));
      localStorage.setItem(WORKSPACE_KEY, updated);
      startKeep(() => router.replace("/studio"));
    } catch {
      store.getState().notify("The demo could not be saved to this browser. You can export the scene JSON from Scenes.");
    }
  }

  function enterAi() {
    setMode("ai");
    setMobile("scene");
    if (checkedAiStatus.current) return;
    checkedAiStatus.current = true;
    fetch("/api/navigation/ai", { cache: "no-store" }).then((response) => response.json()).then(setAvailable).catch(() => {
      setAvailable({ available: false, message: "The AI endpoint is unavailable." });
    });
  }

  async function askAi() {
    if (aiRequest.current || aiBusy || !prompt.trim() || !available?.available) return;
    const state = store.getState();
    const controller = new AbortController();
    aiRequest.current = controller;
    setAiBusy(true);
    setAiError(null);
    setAiEvents([]);
    try {
      const response = await fetch("/api/navigation/ai", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ scene: state.current.scene, prompt }),
      });
      const body = await response.json() as { plan?: Plan; message?: string; events?: TraceEvent[] };
      if (controller.signal.aborted) return;
      if (!response.ok || !body.plan) {
        setAiError(body.message ?? "AI could not complete the request. Manual planning is available.");
        setAiEvents(body.events ?? []);
        return;
      }
      aiRequest.current = null;
      if (store.getState().acceptAi(state.revision, body.plan)) {
        setComparisonOpen(false);
        playback.publish(null);
        setAiEvents(body.plan.events.filter(({ type }) => type.startsWith("ai_") || type.startsWith("tool_") || type.startsWith("provider_") || type.startsWith("model_")));
        setMobile("viewport");
      }
    } catch {
      if (!controller.signal.aborted) setAiError("The AI endpoint could not be reached. Manual planning is available.");
    } finally {
      if (aiRequest.current === controller || aiRequest.current === null) {
        aiRequest.current = null;
        setAiBusy(false);
      }
    }
  }

  const edit = store.getState().edit;
  const activity = aiBusy || busy;
  const generationControls = <div className="generate-area">
    <button className="generate-button" disabled={activity} onClick={() => { void generate(); setMobile("viewport"); }}>
      <Route size={16} /> {busy ? "Computing routes…" : "Generate Routes"}
    </button>
    {busy && <button className="outline-action" onClick={cancel}>Cancel run</button>}
  </div>;
  return <main id="main-content" className="studio-shell" tabIndex={-1}>
    <header className="studio-toolbar">
      <div className="studio-title"><h1>Navigation Studio</h1>{!preset && <p>{scene.id}</p>}</div>
      <label className="preset-picker"><span className="sr-only">Demonstration scene</span>
        <select aria-label="Demonstration scene" value={preset?.scene.id ?? ""} onChange={(event) => {
          const next = presets.find(({ scene: item }) => item.id === event.target.value);
          if (!next) return;
          store.getState().commit(sceneFile(next.scene));
          setSelection(null);
          setComparisonOpen(false);
        }}>
          <option value="" disabled>Custom scene</option>
          {presets.map(({ scene: item, name: title }) => <option value={item.id} key={item.id}>{title}</option>)}
        </select><ChevronDown size={13} />
      </label>
      <div className="workspace-tools">
        <button aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => store.getState().undo()}><Undo2 size={15} aria-hidden="true" /><span>Undo</span></button>
        <button aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => store.getState().redo()}><Redo2 size={15} aria-hidden="true" /><span>Redo</span></button>
        <details className="scene-menu">
          <summary><FolderOpen size={16} /><span>Scenes</span><ChevronDown size={12} /></summary>
          <div className="scene-menu-content">
            {!temporary && <form onSubmit={(event) => {
              event.preventDefault();
              if (store.getState().save(name)) { setSavedName(name.trim()); setName(""); }
            }}>
              <label htmlFor="scene-name">Save current scene</label>
              <div><input id="scene-name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder="Scene name" /><button type="submit">Save</button></div>
            </form>}
            {saved.length > 0 && <div className="saved-scenes">
              <label htmlFor="saved-scenes"><History size={14} /> Saved scenes</label>
              <select id="saved-scenes" value={savedName} onChange={(event) => setSavedName(event.target.value)}>
                <option value="">Select a scene</option>{saved.map((item) => <option key={item.name}>{item.name}</option>)}
              </select>
              <div><button disabled={!savedName} onClick={() => store.getState().restore(savedName)}>Restore scene</button>
                <button disabled={!savedName} onClick={() => { store.getState().forget(savedName); setSavedName(""); }}>Remove saved scene</button></div>
            </div>}
            <button onClick={() => fileInput.current?.click()}><Upload size={14} /> Import scene JSON</button>
            <button onClick={() => downloadJson("aeropath-scene.json", current)}><Download size={14} /> Export scene JSON</button>
            <input ref={fileInput} type="file" aria-label="Import scene file" accept=".json,application/json" hidden onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              try {
                if (file.size > SCENE_BYTE_LIMIT) throw new Error("The scene file is larger than 128 KiB.");
                if (store.getState().commit(parseSceneJson(await file.text()))) {
                  store.getState().notify("Scene imported.");
                  setSelection(null);
                  setComparisonOpen(false);
                }
              } catch (fault) {
                store.getState().notify(fault instanceof Error ? fault.message : "The scene could not be imported.");
              }
            }} />
          </div>
        </details>
      </div>
      {showAi && <div className="mode-switch" role="group" aria-label="Navigation mode">
        <button aria-pressed={mode === "manual"} onClick={() => { aiRequest.current?.abort(); setMode("manual"); }}>Manual</button>
        <span className="ai-mode">
          <button aria-pressed={mode === "ai"} aria-describedby="ai-mode-hint" onClick={enterAi}>AI</button>
          <span className="ai-mode-hint" id="ai-mode-hint" role="tooltip">AI planning for local runs. Requires a configured provider.</span>
        </span>
      </div>}
    </header>
    {temporary && <div className="demo-banner">
      <p><strong>Temporary demo</strong> <span>Keep this scene to make it your active workspace.</span></p>
      <div>
        <Link href="/studio" prefetch={false} className="demo-exit">Back to my workspace</Link>
        <button type="button" className="public-button public-button-primary" onClick={keepDemo} disabled={keeping}>
          {keeping ? "Opening workspace…" : "Keep in my workspace"}
        </button>
      </div>
    </div>}
    <div className="mobile-workspace-tabs" role="group" aria-label="Studio panels">
      {(["viewport", "scene", "routes", "inspector"] as const).map((item) =>
        <button type="button" key={item} ref={item === "viewport" ? viewportTab : undefined}
          aria-controls={`studio-${item}`} aria-pressed={mobile === item} onClick={() => setMobile(item)}>{item}</button>)}
    </div>
    <div className="studio-workspace" data-panel={mobile}>
      <aside id="studio-scene" className="scene-sidebar" aria-label="Scene editor">
        <div className="panel-heading"><h2>Scene editor</h2><span className="counter">XYZ</span></div>
        <div className="scene-sidebar-scroll">
          <SceneControls scene={scene} selection={selection} onSelect={setSelection} edit={edit} />
          {showAi && mode === "ai" && <section className="panel-section ai-panel">
            <h3>Local AI instructions</h3>
            <p role="status">{available?.available ? "Describe a change or ask for a route analysis." : available?.message ?? "Checking provider availability…"}</p>
            <form onSubmit={(event) => { event.preventDefault(); void askAi(); }}>
              <label htmlFor="ai-prompt">Navigation request</label>
              <textarea id="ai-prompt" maxLength={2000} rows={3} value={prompt} onChange={(event) => setPrompt(event.target.value)} />
              <div className="ai-examples">{examples.map((example) => <button type="button" key={example} onClick={() => setPrompt(example)}>{example}</button>)}</div>
              <button type="submit" className="outline-action" disabled={!available?.available || !prompt.trim() || activity}>
                {aiBusy ? "Planning with AI…" : "Run AI planning"}</button>
            </form>
            {aiError && <p role="alert" className="studio-error">{aiError}</p>}
            {aiBusy && <button type="button" className="outline-action" onClick={() => aiRequest.current?.abort()}>Cancel AI request</button>}
          </section>}
        </div>
        {generationControls}
      </aside>
      <section id="studio-viewport" className="studio-viewport" aria-label="Navigation workspace">
        {comparisonOpen && comparison ? <div className="comparison">
          <header><h2>Preference comparison</h2><button type="button" className="icon-button" aria-label="Close comparison" onClick={() => setComparisonOpen(false)}><X size={17} /></button></header>
          <div className="compare-views">
            {([["Shortest", comparison.shortest], ["Greatest clearance", comparison.clearance]] as const).map(([title, item]) =>
              <section key={title} className="compare-side">
                <h3>{title}</h3>
                <Viewport appearance="studio" compact scene={scene} routes={item.routes.slice(0, 1)} recommended={item.recommended}
                  proof={item.proof} syncCamera={cameraSync} view={comparisonView} onViewChange={setComparisonView}
                  displayMode={displayMode} onDisplayModeChange={setDisplayMode} />
                <p>{item.explanation}</p>
              </section>)}
          </div>
          <MetricChart comparison={comparison} />
        </div> : <PlaybackViewport key={scene.id} appearance="studio" scene={scene} routes={plan?.routes} selected={selected} hidden={hidden} proof={plan?.proof}
          recommended={plan?.recommended} explored={explored} showClearance={clearanceShown}
          displayMode={displayMode} onDisplayModeChange={setDisplayMode}
          channel={playback} route={viewedRoute} draft={draftDetail ? { points, invalidSegments: draftDetail.invalidSegments } : undefined}
          selection={selection} onSelectObstacle={setSelection} onMovePoint={(endpoint, point) =>
            edit((currentScene) => ({ ...currentScene, [endpoint]: point }))}
          onTransformObstacle={(id, min, max) =>
            edit((currentScene) => ({ ...currentScene, obstacles: currentScene.obstacles.map((box) => box.id === id ? { ...box, min, max } : box) }))} />}
        <div className="viewport-status">
          <span role="status"><i aria-hidden="true" data-active={activity} /> {activity ? "Planning" : plan ? `Result ready · ${plan.attempts} attempts` : "Ready to plan"}</span>
          <span>{`Rev ${revision + 1} · metres`}</span>
        </div>
        <div className="mobile-generation">{generationControls}</div>
        {viewedRoute && !activity && !comparisonOpen && <Playback key={`${revision}-${viewedRoute.id}`} route={viewedRoute} publish={playback.publish} />}
      </section>
      <aside id="studio-routes" className="route-sidebar" aria-label="Route details">
        <Results plan={plan} selected={selected} hidden={hidden}
          select={(id) => {
            if (plan && id !== selected) {
              setRouteSelection({ plan, id });
              playback.publish(null);
            }
          }}
          toggle={(id) => { if (plan) setVisibility({ plan, hidden: hidden.includes(id) ? hidden.filter((item) => item !== id) : [...hidden, id] }); }}
          compare={() => { void generate("compare"); }} busy={activity}
          clearanceShown={clearanceShown} onToggleClearance={() => {
            setClearanceShown(!clearanceShown);
            if (!clearanceShown) showTechnicalOverlay();
          }} />
      </aside>
      <Inspector plan={plan} selected={selected} document={current} detail={draftDetail} trace={aiEvents} showAi={showAi} draftActive={draftActive}
        onShowDraft={setDraftActive}
        onSaveWaypoints={(waypoints) => store.getState().commit({ ...store.getState().current, waypoints })}
        onExplore={(attempt) => {
          setExploration(attempt !== null && plan ? { plan, attempt } : null);
          if (attempt !== null) showTechnicalOverlay();
        }}
        exploredAttempt={exploredAttempt} />
    </div>
    {(error || notice) && <div className={`studio-toast ${error ? "studio-error" : ""}`} role={error ? "alert" : "status"}>
      <span>{error ?? notice}</span>
      <button aria-label="Dismiss message" onClick={() => { store.getState().notify(null); if (error) cancel(); }}><X size={16} /></button>
    </div>}
  </main>;
}
