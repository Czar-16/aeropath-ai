import type { Metadata } from "next";
import { ArrowRight, ArrowUpRight, Box, Braces, Check, Cpu, Database, Layers3, ListFilter, Terminal } from "lucide-react";
import Link from "next/link";
import { SiteFooter } from "../components/marketing/site-footer";
import styles from "../components/marketing/marketing.module.css";

export const metadata: Metadata = {
  title: "Architecture",
  description: "See how the browser worker, server-side agent, and CLI share AeroPath AI’s deterministic navigation engine.",
};

export default function Architecture() {
  return (
    <>
      <main id="main-content" className={`public-main public-wrap ${styles.documentPage}`} tabIndex={-1}>
        <header className={styles.documentHead} data-enter>
          <span className="technical-label"><Layers3 size={16} aria-hidden="true" /> System Design</span>
          <h1 className="technical-heading">Architecture</h1>
          <p className="technical-description">One deterministic navigation engine serves the browser studio, the native tool-calling agent, and the CLI. Each interface uses the same route metrics and proof logic.</p>
        </header>
        <section className={styles.terminalSection} aria-labelledby="execution-paths">
          <h2 id="execution-paths" className={styles.terminalTitle}><Braces size={15} aria-hidden="true" /> Execution Paths</h2>
          <div className={styles.archDiagram}>
            <div className={styles.archEntry}>
              <div className={styles.archNode}><Cpu size={18} aria-hidden="true" /><strong>Manual Studio</strong><span>Next.js UI → browser worker</span></div>
              <div className={styles.archNode}><Braces size={18} aria-hidden="true" /><strong>AI Studio</strong><span>Server endpoint → isolated Node agent</span></div>
              <div className={styles.archNode}><Terminal size={18} aria-hidden="true" /><strong>CLI</strong><span>Scene JSON → native tools</span></div>
            </div>
            <div className={styles.archConnector} aria-hidden="true" />
            <section className={styles.archCore} aria-labelledby="engine-title">
              <h2 id="engine-title">Shared TypeScript Engine</h2>
              <div className={styles.archEngine}>
                <div className={styles.archNode}><Box size={18} aria-hidden="true" /><strong>Feasibility</strong><span>Check endpoints, distance, and separating planes before search.</span></div>
                <div className={styles.archNode}><ListFilter size={18} aria-hidden="true" /><strong>Bounded A*</strong><span>Generate candidates across a bounded set of strategies.</span></div>
                <div className={styles.archNode}><Check size={18} aria-hidden="true" /><strong>Validation & Ranking</strong><span>Check continuous segments, route distinctness, and preference.</span></div>
              </div>
            </section>
          </div>
        </section>
        <div className={styles.archNotes}>
          <article><h2>Deterministic output</h2><p>The engine derives metrics from waypoints and the scene. A proof records the geometric evidence. A budget shortfall records an unfinished search or a limited set of distinct routes.</p></article>
          <article><h2>Provider boundary</h2><p>AI mode validates tool input, limits calls and retries, and keeps provider configuration on the server. Manual mode computes routes in a browser worker without credentials.</p></article>
          <article><h2>Scene persistence</h2><p>Studio scenes and waypoint drafts save to browser storage or a portable JSON file. CLI sessions preserve effective constraints in a local file. Both expose structured traces.</p></article>
        </div>
        <div className={styles.archFooter}>
          <Link className="public-button public-button-primary" href="/studio">Open Studio <ArrowRight size={17} aria-hidden="true" /></Link>
          <a className="public-button" href="https://github.com/Czar-16/aeropath-ai/blob/main/ARCHITECTURE.md"><Database size={15} aria-hidden="true" /> Read Repository Docs <ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
