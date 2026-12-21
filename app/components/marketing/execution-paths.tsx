"use client";

import { useState } from "react";
import { ArrowRight, Box, Monitor, Sparkles, Terminal } from "lucide-react";
import styles from "./execution-paths.module.css";

const paths = {
  manual: {
    label: "Manual Studio",
    Icon: Monitor,
    steps: [
      ["Scene editor", "You set the endpoints, boxes, and limits directly in the browser."],
      ["Browser Web Worker", "The worker receives a scene snapshot and runs the planner outside the UI thread."],
      ["Studio result", "The current scene revision receives verified routes, a proof, or a search result with its evidence."],
    ],
  },
  ai: {
    label: "AI Studio",
    Icon: Sparkles,
    steps: [
      ["Scene and prompt", "The Studio sends your current scene and natural-language request to the server."],
      ["Isolated Node worker", "A configured language model interprets the request and selects native tool calls. The server validates the arguments."],
      ["Verified result", "The shared engine computes and checks coordinates from the effective constraints. The Studio accepts the result against the revision that made the request."],
    ],
  },
  cli: {
    label: "CLI",
    Icon: Terminal,
    steps: [
      ["Local inputs", "The command-line interface reads scene JSON and a navigation request."],
      ["Native tools", "The configured agent calls the same TypeScript search and validation code under the CLI’s clearance policy."],
      ["File outputs", "The CLI writes a validated result and a JSON Lines execution log. A local session file can restore the effective constraints."],
    ],
  },
} as const;

type ExecutionPath = keyof typeof paths;
const pathIds = Object.keys(paths) as ExecutionPath[];

export function ExecutionPaths() {
  const [active, setActive] = useState<ExecutionPath>("manual");
  return (
    <section className={styles.architectureMap} aria-labelledby="execution-paths">
      <header className={styles.mapHeader}>
        <h2 id="execution-paths">Follow an execution path</h2>
        <p>Choose an entry point to trace a route request through the system.</p>
      </header>
      <div className={styles.mapBody}>
        <div className={styles.pathPicker} role="group" aria-label="Execution path">
          {pathIds.map((path) => {
            const { Icon, label } = paths[path];
            return (
              <button type="button" data-mode={path} key={path} aria-pressed={active === path} aria-controls="execution-path-detail"
                onClick={() => setActive(path)}>
                <span className={styles.pathGlyph}><Icon size={17} aria-hidden="true" /></span>
                <span>{label}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <div className={styles.pathDetail} id="execution-path-detail" aria-live="polite">
          <ol className={styles.pathFlow} data-mode={active}>
            {paths[active].steps.map(([title, detail]) => (
              <li key={title}>
                <span className={styles.pathNode} aria-hidden="true" />
                <div><b>{title}</b><p>{detail}</p></div>
              </li>
            ))}
          </ol>
          {active === "ai" && (
            <div className={styles.pathExample}>
              <b>Example native tool call</b>
              <code translate="no">{'set_request_goal({ "preference": "clearance" })'}</code>
            </div>
          )}
        </div>
      </div>
      <section className={styles.core} aria-labelledby="engine-title">
        <h3 className={styles.coreHeading} id="engine-title"><Box size={21} aria-hidden="true" /> Shared TypeScript Engine</h3>
        <ol className={styles.coreSteps}>
          <li><h4>Check feasibility</h4><p>Look for a proof using endpoints, altitude, a distance lower bound, or a blocked cross-section.</p></li>
          <li><h4>Run bounded A*</h4><p>Try route strategies and track actual node expansions as the search explores the grid.</p></li>
          <li><h4>Validate and rank</h4><p>Check continuous clearance, keep distinct paths, and rank them by length or clearance.</p></li>
        </ol>
      </section>
    </section>
  );
}
