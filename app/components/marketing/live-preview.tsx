"use client";

import { CircleAlert, CircleCheck, RadioTower, Route } from "lucide-react";
import { useEffect, useState } from "react";
import { presets } from "../../../src/studio/presets";
import type { Plan } from "../../../src/studio/plan";
import { Viewport } from "../viewport/viewport";
import { usePlanner } from "../studio/use-planner";
import styles from "./landing.module.css";

const metric = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function LivePreview() {
  const [presetIndex, setPresetIndex] = useState(1);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const { run, cancel, busy, error } = usePlanner();
  const { scene, description } = presets[presetIndex];

  useEffect(() => {
    let current = true;
    void run(scene, "plan").then((reply) => {
      if (current && reply?.kind === "plan") setPlan(reply.plan);
    });
    return () => {
      current = false;
      cancel();
    };
  }, [cancel, run, scene]);

  const result = plan?.scene.id === scene.id ? plan : null;
  const recommendation = result?.routes.find((route) => route.id === result.recommended);
  const activeRoute = result?.routes.find((route) => route.id === selected) ?? recommendation;

  const StatusIcon = error || (result && !result.routes.length) ? CircleAlert : busy || !result ? Route : CircleCheck;

  return (
    <section className={styles.preview} aria-label="Interactive route preview" data-enter>
      <div className={styles.previewToolbar}>
        <span className={styles.previewLabel}><RadioTower size={16} aria-hidden="true" /> Live Preview</span>
        <label className={styles.previewSelect}>
          <span className="sr-only">Preview scene</span>
          <select value={presetIndex} onChange={(event) => {
            setSelected(null);
            setPresetIndex(Number(event.target.value));
          }}>
            {presets.map(({ name, scene }, i) => <option key={scene.id} value={i}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className={styles.previewStage}>
        <Viewport appearance="studio" scene={scene} routes={result?.routes} selected={activeRoute?.id} recommended={result?.recommended}
          proof={result?.proof} compact presentation previewFlight />
      </div>
      <div className={styles.previewDetails}>
        <div className={styles.previewState} aria-live="polite">
          <StatusIcon aria-hidden="true" size={16} />
          <span>{error || (busy || !result ? "Computing routes…" : !result.routes.length ? result.explanation : `${result.routes.length} validated ${result.routes.length === 1 ? "route" : "routes"}`)}</span>
        </div>
        {activeRoute ? (
          <div className={styles.previewMetrics}>
            <label>
              <span className="sr-only">Preview route</span>
              <select value={activeRoute.id} onChange={(event) => setSelected(Number(event.target.value))}>
                {result?.routes.map((route) => <option key={route.id} value={route.id}>Route {route.rank}</option>)}
              </select>
            </label>
            <span aria-label="Route length">{metric.format(activeRoute.metrics.length_m)}&nbsp;m</span>
            <span aria-label="Minimum clearance">{activeRoute.metrics.min_clearance_m === null ? "Unbounded clearance" : `${metric.format(activeRoute.metrics.min_clearance_m)} m clearance`}</span>
          </div>
        ) : null}
      </div>
      <span className="sr-only">{description}</span>
    </section>
  );
}
