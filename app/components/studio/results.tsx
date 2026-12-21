"use client";

import { Check, CircleAlert, Eye, EyeOff, GitCompareArrows } from "lucide-react";
import type { Plan } from "../../../src/studio/plan.ts";
import type { Comparison } from "../../../src/studio/navigation.worker.ts";
import { routeColor } from "../viewport/viewport-model.ts";

export const statusLabels = {
  ok: "Three routes validated",
  partial: "Partial result",
  infeasible: "Infeasibility proven",
  not_found: "Search budget exhausted",
  error: "Planning error",
};
export function metres(value: number | null | undefined) {
  return value === null ? "Unbounded" : value === undefined ? "Unavailable" : `${value.toFixed(2)} m`;
}

export function Results({ plan, selected, hidden, select, toggle, compare, busy, clearanceShown, onToggleClearance }: {
  plan: Plan | null; selected: number | null; hidden: readonly number[];
  select: (id: number) => void; toggle: (id: number) => void; compare: () => void; busy: boolean;
  clearanceShown: boolean; onToggleClearance: () => void;
}) {
  const route = plan?.routes.find(({ id }) => id === selected);
  return <>
    <div className="panel-heading"><h2>Route rankings</h2><span className="counter">{plan?.routes.length ?? 0}/3</span></div>
    {!plan && <div className="sidebar-empty">Generate routes to view rankings and validation.</div>}
    {plan && <div className={`result-status result-${plan.status}`} role="status">
      {plan.routes.length ? <Check size={14} /> : <CircleAlert size={14} />}
      {statusLabels[plan.status]}
    </div>}
    {plan?.routes.map((item) => <article key={item.id} className="route-card" data-selected={item.id === selected}>
      <div className="route-card-top">
        <button type="button" className="route-select" onClick={() => select(item.id)}
          aria-pressed={item.id === selected} aria-label={`Select route ${item.rank}`}>
          <strong>Route {item.rank}</strong>
          {item.id === plan.recommended && <span title="Recommended" className="recommended-mark"><Check size={13} /></span>}
        </button>
        <button type="button" className="visibility-button" aria-label={`${hidden.includes(item.id) ? "Show" : "Hide"} route ${item.rank}`}
          onClick={() => toggle(item.id)}>{hidden.includes(item.id) ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      </div>
      <dl className="route-measures">
        <div><dt className="sr-only">Length</dt><dd className="route-length">{metres(item.metrics.length_m)}</dd></div>
        <div className="route-support"><dt className="sr-only">Minimum clearance</dt><dd>{metres(item.metrics.min_clearance_m)} clearance</dd></div>
        <div className="route-support"><dt className="sr-only">Waypoints</dt><dd>{item.waypoints.length} points</dd></div>
      </dl>
    </article>)}
    {plan && <section className="panel-section recommendation">
      <h3>{plan.routes.length ? "Recommendation" : "Explanation"}</h3>
      <p>{plan.explanation}</p>
    </section>}
    {route?.validation.checks && <section className="panel-section">
      <h3>Validation</h3>
      <ul className="check-list">{Object.entries(route.validation.checks).map(([key, passes]) =>
        <li key={key} data-valid={passes}>{passes ? <Check size={13} aria-hidden="true" /> : <CircleAlert size={13} aria-hidden="true" />} <span>{key.replaceAll("_", " ")}</span>
          <span>{passes ? "Pass" : "Fail"}</span></li>)}</ul>
      {route.closest && <button className="outline-action" type="button" aria-pressed={clearanceShown}
        onClick={onToggleClearance}>{clearanceShown ? "Hide" : "Show"} clearance witness</button>}
    </section>}
    <div className="results-actions">
      <button type="button" className="outline-action" onClick={compare} disabled={busy}>
        <GitCompareArrows size={15} /> Compare preferences
      </button>
    </div>
  </>;
}

export function MetricChart({ comparison }: { comparison: Comparison }) {
  const plans = [comparison.shortest, comparison.clearance];
  const labels = ["Shortest", "Greatest clearance"];
  const routes = plans.map((plan) => plan.routes[0]);
  const rows = [
    { label: "Route length", values: routes.map((route) => route?.metrics.length_m) },
    { label: "Minimum clearance", values: routes.map((route) => route?.metrics.min_clearance_m) },
  ];
  return <div className="metric-charts">{rows.map(({ label, values }) => {
    const max = Math.max(1, ...values.map((value) => value ?? 0));
    return <section className="metric-chart" key={label}>
      <h3>{label}</h3>
      {values.map((value, index) => <div className="chart-row" key={labels[index]}>
        <span>{labels[index]}</span>
        <span className="chart-track" aria-hidden="true"><i style={{ width: typeof value === "number" ? `${100 * value / max}%` : "0%", background: routeColor(index + 1) }} /></span>
        <strong>{metres(value)}</strong>
      </div>)}
    </section>;
  })}</div>;
}
