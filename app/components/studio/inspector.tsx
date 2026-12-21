"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Download, ListTree, Plus, Trash2 } from "lucide-react";
import type { Point3 } from "../../../src/geometry.ts";
import { interpolatePoint } from "../../../src/geometry.ts";
import { MAX_WAYPOINTS } from "../../../src/route-validator.ts";
import type { SceneFile } from "../../../src/studio/contracts.ts";
import type { Plan, TraceEvent } from "../../../src/studio/plan.ts";
import type { inspectRoute } from "../../../src/studio/route-detail.ts";
import { Coordinates } from "./controls.tsx";
import { metres } from "./results.tsx";

export function downloadJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const tabs = ["Execution", "A* search", "Validation", "JSON", "AI tools", "Waypoints"] as const;

export function Inspector({ plan, selected, document, detail, trace, showAi, draftActive, onShowDraft, onSaveWaypoints, onExplore, exploredAttempt }: {
  plan: Plan | null; selected: number | null; document: SceneFile; detail: ReturnType<typeof inspectRoute> | null;
  trace: readonly TraceEvent[]; showAi: boolean; draftActive: boolean; onShowDraft: (show: boolean) => void;
  onSaveWaypoints: (waypoints: SceneFile["waypoints"]) => void;
  onExplore: (attempt: number | null) => void; exploredAttempt: number | null;
}) {
  const [tab, setTab] = useState<typeof tabs[number]>("Execution");
  const { waypoints, scene } = document;
  const route = plan?.routes.find(({ id }) => id === selected);
  const validation = draftActive ? detail?.validation : route?.validation;
  const events = tab === "AI tools" ? trace : plan?.events ?? [];
  function move(index: number, offset: number) {
    const next = [...waypoints];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onSaveWaypoints(next);
  }
  function add() {
    const midpoint = interpolatePoint(waypoints.at(-1) ?? scene.start, scene.goal, 0.5);
    onSaveWaypoints([...waypoints, midpoint]);
    onShowDraft(true);
  }
  return <section id="studio-inspector" className="inspector" aria-label="Run inspector">
    <header className="inspector-bar">
      <h2 className="inspector-label"><ListTree size={16} aria-hidden="true" /> Inspector</h2>
      <div className="inspector-tabs" role="group" aria-label="Inspector sections">
        {tabs.filter((name) => showAi || name !== "AI tools").map((name) =>
          <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
      </div>
      <span className="inspector-count">{plan ? `${plan.attempts} attempts · ${plan.expanded.toLocaleString()} expanded` : "No run"}</span>
    </header>
    <div className="inspector-content">
      {(tab === "Execution" || tab === "AI tools") && (events.length ? <ol className="trace-list">
        {events.map(({ at, type, detail: fields }, index) => <li key={`${type}-${index}`}>
          <time dateTime={at}>{at.slice(11, 23)}</time><strong>{type.replaceAll("_", " ")}</strong>
          <span>{Object.entries(fields).filter(([, value]) => value !== null && value !== "").map(([key, value]) =>
            `${key.replaceAll("_", " ")}: ${String(value)}`).join(" · ")}</span>
        </li>)}
      </ol> : <p className="empty-inspector">{tab === "AI tools" ? "AI tool calls will appear after an AI request." : "Run the planner to inspect execution events."}</p>)}
      {tab === "A* search" && <div className="search-inspector">
        {plan?.searchSamples.some(({ expanded }) => expanded > 0) ? <>
          <p>Displayed nodes are sampled from actual A* expansions. The expansion count includes every node.</p>
          <button type="button" onClick={() => onExplore(null)} aria-pressed={exploredAttempt === null}>Hide nodes</button>
          {plan.searchSamples.filter(({ expanded }) => expanded > 0).map(({ attempt, expanded, points }) => <button type="button"
            key={attempt} aria-pressed={exploredAttempt === attempt} onClick={() => onExplore(attempt)}>
            Attempt {attempt} · {points.length} of {expanded.toLocaleString()} nodes
          </button>)}
        </> : <p className="empty-inspector">This run has no A* expansions to display.</p>}
      </div>}
      {tab === "Validation" && <div className="validation-inspector">
        {validation && <>
          <h3>{draftActive ? "Custom route" : `Route ${route?.rank}`} · {validation.status.replaceAll("_", " ")}</h3>
          <dl>{Object.entries(validation.checks ?? {}).map(([key, passes]) =>
            <div key={key}><dt>{key.replaceAll("_", " ")}</dt><dd>{passes ? "Pass" : "Fail"}</dd></div>)}</dl>
          {validation.issues.map((issue) => <p key={issue.message}>{issue.message}</p>)}
          {validation.metrics && <p>Length {metres(validation.metrics.length_m)} · Clearance {metres(validation.metrics.min_clearance_m)}</p>}
        </>}
        {plan?.proof && <><h3>{plan.proof.code.replaceAll("_", " ")}</h3><p>{plan.proof.reason}</p><pre>{JSON.stringify(plan.proof.evidence, null, 2)}</pre></>}
        {!validation && !plan?.proof && <p className="empty-inspector">Select a route or validate a custom route.</p>}
      </div>}
      {tab === "JSON" && (plan ? <div className="json-inspector">
        <button type="button" className="outline-action" onClick={() => downloadJson("aeropath-result.json", plan)}><Download size={15} /> Export result JSON</button>
        <pre tabIndex={0} aria-label="Result JSON">{JSON.stringify(plan, null, 2)}</pre>
      </div> : <p className="empty-inspector">Generate routes to inspect result JSON.</p>)}
      {tab === "Waypoints" && <div className="waypoint-inspector">
        <div className="waypoint-actions">
          <button type="button" className="outline-action" disabled={waypoints.length >= MAX_WAYPOINTS - 2} onClick={add}><Plus size={15} /> Add waypoint</button>
          <button type="button" className="outline-action" onClick={() => onShowDraft(!draftActive)}>
            {draftActive ? "Hide custom route" : "Validate custom route"}
          </button>
          {route && <button type="button" className="outline-action" onClick={() => {
            onSaveWaypoints(route.waypoints.slice(1, -1));
            onShowDraft(true);
          }}>Use selected route</button>}
          {draftActive && detail && <span role="status">Custom route {detail.validation.status === "valid" ? "valid" : "invalid"}</span>}
        </div>
        {waypoints.map((point: Point3, index) => <div className="waypoint-row" key={index}>
          <Coordinates label={`Waypoint ${index + 1}`} point={point} onChange={(next) => {
            onSaveWaypoints(waypoints.map((current, i) => index === i ? next : current));
            onShowDraft(true);
          }} />
          <button type="button" aria-label={`Move waypoint ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={14} /></button>
          <button type="button" aria-label={`Move waypoint ${index + 1} down`} disabled={index === waypoints.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} /></button>
          <button type="button" aria-label={`Remove waypoint ${index + 1}`} onClick={() => onSaveWaypoints(waypoints.filter((_, i) => index !== i))}><Trash2 size={14} /></button>
        </div>)}
      </div>}
    </div>
  </section>;
}
