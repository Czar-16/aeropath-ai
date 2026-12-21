"use client";

import { CircleCheck, CircleX } from "lucide-react";
import { useEffect, useState } from "react";
import type { Point3 } from "../../../src/geometry";
import type { RouteMetrics } from "../../../src/route-validator";
import type { Comparison } from "../../../src/studio/navigation.worker";
import { presets } from "../../../src/studio/presets";
import { usePlanner } from "../studio/use-planner";
import styles from "./landing.module.css";
import { WorldIllustration } from "./world-illustration";
import type { IllustratedPath } from "./world-illustration";

const { scene } = presets[4];
const choices = [
  { key: "shortest", label: "Shortest route", tint: "#3447D4" },
  { key: "clearance", label: "Greatest-clearance route", tint: "#236044" },
  { key: "direct", label: "Invalid direct route", tint: "#9F2C27" },
] as const;
type Choice = (typeof choices)[number]["key"];
type PathCase = { points: readonly Point3[]; metrics: RouteMetrics; valid: boolean };

const decimal = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function metres(value: number | null, empty: string) {
  return value === null ? empty : `${decimal.format(value)} m`;
}

export function LandingComparison({ direct }: { direct: PathCase }) {
  const [selected, setSelected] = useState<Choice>("shortest");
  const [comparison, setComparison] = useState<Comparison>();
  const { run, cancel, error } = usePlanner();

  useEffect(() => {
    let current = true;
    void run(scene, "compare").then((reply) => {
      if (current && reply?.kind === "compare") setComparison(reply.comparison);
    });
    return () => {
      current = false;
      cancel();
    };
  }, [cancel, run]);

  const shortest = comparison?.shortest.routes.find((route) => route.id === comparison.shortest.recommended);
  const clearance = comparison?.clearance.routes.find((route) => route.id === comparison.clearance.recommended);
  const results = {
    shortest: shortest && { points: shortest.waypoints, metrics: shortest.metrics, valid: true },
    clearance: clearance && { points: clearance.waypoints, metrics: clearance.metrics, valid: true },
    direct,
  };
  const paths = choices
    .filter(({ key }) => key !== "direct" || selected === "direct")
    .flatMap(({ key, tint }): IllustratedPath[] => {
      const result = results[key];
      return result ? [{ points: result.points, color: tint, dashed: selected !== key || !result.valid, muted: selected !== key }] : [];
    })
    .sort((a, b) => Number(b.muted) - Number(a.muted));
  const selectedRoute = selected === "shortest" ? shortest : selected === "clearance" ? clearance : undefined;
  const witness = selectedRoute?.closest;
  if (witness) paths.push({ points: [witness.onRoute, witness.onBox], color: "#855b1b", dashed: true, muted: false });
  const shortestGap = shortest?.metrics.min_clearance_m;
  const clearanceGap = clearance?.metrics.min_clearance_m;
  return (
    <div className={styles.comparison}>
      <div className={styles.comparisonArt}>
        <span className={styles.sceneLabel}>Clearance Challenge · X-ray view</span>
        <WorldIllustration scene={scene} variant="comparison" paths={paths} labels />
      </div>
      <div className={styles.comparisonControls}>
        <div role="group" aria-label="Route preference" className={styles.comparisonChoices}>
          {choices.map(({ key, label, tint }) => {
            const result = results[key];
            return (
              <button key={key} type="button" className={styles.comparisonChoice} onClick={() => setSelected(key)}
                aria-pressed={selected === key} data-route={key} style={{ "--route-tone": tint } as React.CSSProperties}>
                <span className={styles.comparisonChoiceTitle}>
                  {key === "direct" ? <CircleX size={19} aria-hidden="true" /> : <CircleCheck size={19} aria-hidden="true" />}
                  {label}
                </span>
                <span className={styles.comparisonChoiceData}>
                  {result ? <><span><strong>{metres(result.metrics.length_m, "Unknown length")}</strong> long</span> <span>{metres(result.metrics.min_clearance_m, "Unbounded")} clearance</span></>
                    : error || comparison ? "No result available" : "Computing…"}
                </span>
              </button>
            );
          })}
        </div>
        <p className={styles.comparisonFinding} aria-live="polite">
          {error || (selected === "direct" && !direct.valid
            ? "The straight line passes through a building. The validator rejects it."
            : shortest && clearance && typeof shortestGap === "number" && typeof clearanceGap === "number"
              ? `The clearance-first route travels ${metres(clearance.metrics.length_m - shortest.metrics.length_m, "")} farther and leaves ${metres(clearanceGap - shortestGap, "")} more room at its tightest point.`
              : "The planner measures the tightest gap along the entire route.")}
        </p>
      </div>
    </div>
  );
}
