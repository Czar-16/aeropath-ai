"use client";

import { ArrowRight, ScanLine } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { presets } from "../../../src/studio/presets";
import type { Plan } from "../../../src/studio/plan";
import { Viewport } from "../viewport/viewport";
import { usePlanner } from "../studio/use-planner";
import styles from "./marketing.module.css";

const lessons = {
  search: {
    label: "A* Search",
    title: "Follow the search",
    description: "A* expands grid points in order of the cost already travelled plus an estimate of what remains. Every connecting segment still has to clear the obstacles.",
  },
  clearance: {
    label: "Clearance",
    title: "Measure the tightest gap",
    description: "Clearance measures the smallest distance from any point on a route to any box. The witness line marks the pair of points that sets that distance.",
  },
  proof: {
    label: "Feasibility",
    title: "Check what geometry rules out",
    description: "A wall can block every point of a plane separating the endpoints. A distance limit can rule out even the straight line. Grid exhaustion means the bounded search ran out of options.",
  },
};
type Lesson = keyof typeof lessons;
const lessonKeys = Object.keys(lessons) as Lesson[];
const decimal = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const count = new Intl.NumberFormat("en");

export function NavigationLab() {
  const [lesson, setLesson] = useState<Lesson>("search");
  const [searchExample, setSearchExample] = useState<"central" | "altitude">("central");
  const [draftClearance, setDraftClearance] = useState(.55);
  const [clearance, setClearance] = useState(.55);
  const [proofExample, setProofExample] = useState<"wall" | "distance" | "budget">("wall");
  const [traceAttempt, setTraceAttempt] = useState<number | null>(null);
  const [output, setOutput] = useState<{ key: string; result: Plan }>();
  const { run, cancel, error, busy } = usePlanner();
  const key = lesson === "search" ? `search:${searchExample}`
    : lesson === "clearance" ? `clearance:${clearance}` : `proof:${proofExample}`;
  const scene = useMemo(() => {
    if (lesson === "search") return presets[searchExample === "central" ? 1 : 3].scene;
    if (lesson === "clearance") return { ...presets[2].scene, clearance };
    if (proofExample === "distance") return { ...presets[0].scene, max_distance: 10 };
    return proofExample === "wall" ? presets[5].scene : { ...presets[2].scene, clearance: .8 };
  }, [lesson, searchExample, clearance, proofExample]);

  useEffect(() => {
    let current = true;
    void run(scene, "plan").then((reply) => {
      if (current && reply?.kind === "plan") setOutput({ key, result: reply.plan });
    });
    return () => {
      current = false;
      cancel();
    };
  }, [cancel, key, run, scene]);

  const plan = output?.key === key ? output.result : null;
  const samples = plan?.searchSamples.filter(({ expanded }) => expanded > 0);
  const sample = samples?.find(({ attempt }) => attempt === traceAttempt) ?? samples?.[0];
  const route = plan?.routes.find(({ id }) => id === plan.recommended);
  const resultText = error || (busy || !plan ? "Running experiment…" : plan.explanation);

  return (
    <section className={styles.terminalSection} aria-label="Interactive navigation experiments">
      <div className={styles.terminalTitle}><ScanLine size={15} aria-hidden="true" /> Planner Experiments</div>
      <div className={styles.labNav} role="group" aria-label="Experiment">
        {lessonKeys.map((key) => <button type="button" key={key} aria-pressed={lesson === key} onClick={() => setLesson(key)}>{lessons[key].label}</button>)}
      </div>
      <div className={styles.labBody}>
        <div className={styles.labVisual}>
          <Viewport scene={scene} routes={plan?.routes} selected={route?.id} recommended={plan?.recommended} explored={lesson === "search" ? sample?.points : undefined} proof={plan?.proof} showClearance={lesson === "clearance"} compact />
        </div>
        <div className={styles.labPanel}>
          <div>
            <h2>{lessons[lesson].title}</h2>
            <p>{lessons[lesson].description}</p>
          </div>
          <div className={styles.labFields}>
            {lesson === "search" ? (
              <>
                <label>
                  Search scene
                  <select name="search-scene" value={searchExample} onChange={(event) => {
                    setTraceAttempt(null);
                    setSearchExample(event.target.value === "altitude" ? "altitude" : "central");
                  }}>
                    <option value="central">Central Obstacle</option>
                    <option value="altitude">Altitude Challenge</option>
                  </select>
                </label>
                {sample ? <label>
                  Search attempt
                  <select name="search-attempt" value={sample.attempt} onChange={(event) => setTraceAttempt(Number(event.target.value))}>
                    {samples?.map(({ attempt, expanded }) => <option key={attempt} value={attempt}>Attempt {attempt} · {count.format(expanded)} expanded</option>)}
                  </select>
                </label> : null}
              </>
            ) : lesson === "clearance" ? (
              <>
                <label>
                  Required clearance · {decimal.format(draftClearance)}&nbsp;m
                  <input name="required-clearance" type="range" min={.2} max={.9} step={.05} value={draftClearance}
                    onChange={(event) => setDraftClearance(Number(event.target.value))} aria-valuetext={`${decimal.format(draftClearance)} metres`} />
                </label>
                <button className="public-button" type="button" disabled={busy || draftClearance === clearance} onClick={() => setClearance(draftClearance)}>Apply Clearance</button>
              </>
            ) : (
              <label>
                Feasibility example
                <select name="feasibility-example" value={proofExample} onChange={(event) => {
                  const value = event.target.value;
                  setProofExample(value === "distance" || value === "budget" ? value : "wall");
                }}>
                  <option value="wall">Separating wall</option>
                  <option value="distance">Distance limit</option>
                  <option value="budget">Bounded search ends</option>
                </select>
              </label>
            )}
          </div>
          <div className={styles.labResults} aria-live="polite">
            {lesson === "search" && sample ? <p><b>{count.format(sample.expanded)}</b> expanded nodes. The viewport plots <b>{count.format(sample.points.length)}</b> sampled points.</p> : null}
            {lesson === "clearance" && route?.closest ? <p><b>{decimal.format(route.closest.distance)}&nbsp;m</b> to {route.closest.obstacle} on segment {route.closest.segment + 1}.</p> : null}
            {lesson === "proof" && plan ? <p><b>{plan.status === "infeasible" ? "Proven infeasible" : plan.status === "not_found" ? "Search budget exhausted" : "Search complete"}</b></p> : null}
            <p>{resultText}</p>
          </div>
          <Link className={styles.labInlineLink} href="/studio">Open Studio <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}
