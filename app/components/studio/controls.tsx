"use client";

import { useState } from "react";
import { Box, Plus, Trash2 } from "lucide-react";
import type { Point3 } from "../../../src/geometry.ts";
import type { StudioScene } from "../../../src/studio/contracts.ts";
import { MAX_OBSTACLES } from "../../../src/studio/contracts.ts";
import { roundCoordinate } from "../../../src/studio/coordinates.ts";

export function MetricField({ label, value, onChange, min, max }: {
  label: string; value: number; onChange: (value: number) => void; min?: number; max?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className="metric-field">
    <span>{label}</span>
    <input type="number" inputMode="decimal" step="any" min={min} max={max} value={draft ?? value}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft.trim() && Number.isFinite(Number(draft))) onChange(Number(draft));
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }} />
  </label>;
}

export function Coordinates({ label, point, onChange }: {
  label: string; point: Point3; onChange: (point: Point3) => void;
}) {
  return <fieldset className="vector-field">
    <legend>{label}</legend>
    <div className="vector-grid">
      {(["X", "Y", "Z"] as const).map((axis, index) => (
        <div className={`axis axis-${axis.toLowerCase()}`} key={axis}>
          <MetricField label={`${label} ${axis}`} value={point[index]} onChange={(value) => {
            const next: [number, number, number] = [...point];
            next[index] = value;
            onChange(next);
          }} />
          <span aria-hidden="true">{axis}</span>
        </div>
      ))}
    </div>
  </fieldset>;
}

interface Props {
  scene: StudioScene;
  selection: string | null;
  onSelect: (id: string | null) => void;
  edit: (change: (scene: StudioScene) => StudioScene) => boolean;
}

export function SceneControls({ scene, selection, onSelect, edit }: Props) {
  const update = (patch: Partial<StudioScene>) => edit((current) => ({ ...current, ...patch }));
  const box = scene.obstacles.find(({ id }) => id === selection);
  function addObstacle() {
    let index = scene.obstacles.length + 1;
    while (scene.obstacles.some(({ id }) => id === `Box ${index}`)) index++;
    const id = `Box ${index}`;
    const min = scene.bounds.min.map((value, axis) =>
      roundCoordinate(value + (scene.bounds.max[axis] - value) * (axis === 2 ? 0 : 0.65))) as [number, number, number];
    const max = min.map((value, axis) => Math.min(value + 1, scene.bounds.max[axis])) as [number, number, number];
    if (edit((current) => ({ ...current, obstacles: [...current.obstacles, { id, min, max }] }))) onSelect(id);
  }
  function changeBox(patch: { min?: Point3; max?: Point3 }) {
    edit((current) => ({ ...current, obstacles: current.obstacles.map((item) => item.id === selection ? { ...item, ...patch } : item) }));
  }
  return <>
    <section className="panel-section">
      <h3>Endpoints <small>m</small></h3>
      <Coordinates label="Start" point={scene.start} onChange={(start) => update({ start })} />
      <Coordinates label="Goal" point={scene.goal} onChange={(goal) => update({ goal })} />
    </section>
    <details className="panel-section" open>
      <summary>Constraints <small>m</small></summary>
      <div className="scalar-fields">
        <MetricField label="Max altitude" value={scene.max_altitude} onChange={(max_altitude) => update({ max_altitude })} />
        <MetricField label="Travel budget" value={scene.max_distance} min={0} onChange={(max_distance) => update({ max_distance })} />
        <MetricField label="Min clearance" value={scene.clearance} min={0} onChange={(clearance) => update({ clearance })} />
      </div>
      <label className="preference-control">Preference
        <select aria-label="Route preference" value={scene.preference}
          onChange={(event) => update({ preference: event.target.value === "clearance" ? "clearance" : "shortest" })}>
          <option value="shortest">Shortest</option>
          <option value="clearance">Greatest clearance</option>
        </select>
      </label>
    </details>
    <details className="panel-section bounds-panel">
      <summary>Environment bounds <small>m</small></summary>
      <Coordinates label="Bounds min" point={scene.bounds.min} onChange={(min) => update({ bounds: { ...scene.bounds, min } })} />
      <Coordinates label="Bounds max" point={scene.bounds.max} onChange={(max) => update({ bounds: { ...scene.bounds, max } })} />
    </details>
    <section className="panel-section obstacle-panel">
      <h3>Obstacles <small>{scene.obstacles.length}</small></h3>
      <div className="obstacle-list">
        {scene.obstacles.map(({ id }) => <button type="button" key={id} className="obstacle-row" aria-pressed={id === selection}
          onClick={() => onSelect(id === selection ? null : id)}><Box size={14} /> <span>{id}</span></button>)}
      </div>
      {box && <div className="box-editor">
        <Coordinates label={`${box.id} min`} point={box.min} onChange={(min) => changeBox({ min })} />
        <Coordinates label={`${box.id} max`} point={box.max} onChange={(max) => changeBox({ max })} />
        <button type="button" className="remove-button" onClick={() => {
          if (edit((current) => ({ ...current, obstacles: current.obstacles.filter(({ id }) => id !== selection) }))) onSelect(null);
        }}><Trash2 size={13} /> Remove {box.id}</button>
      </div>}
      <button type="button" className="outline-action" onClick={addObstacle} disabled={scene.obstacles.length >= MAX_OBSTACLES}><Plus size={15} /> Add obstacle</button>
    </section>
  </>;
}
