import type { Metadata } from "next";
import { ArrowRight, ArrowUpRight, Box, Layers3, Monitor, Sparkles, Terminal } from "lucide-react";
import Link from "next/link";
import { ExecutionPaths } from "../components/marketing/execution-paths";
import { SiteFooter } from "../components/marketing/site-footer";
import styles from "../components/marketing/education.module.css";

export const metadata: Metadata = {
  title: "Architecture",
  description: "See how the browser worker, server-side agent, and CLI share AeroPath AI’s deterministic navigation engine.",
};

export default function Architecture() {
  return (
    <>
      <main id="main-content" className={`public-main public-wrap ${styles.documentPage}`} tabIndex={-1}>
        <header className={styles.hero}>
          <div>
            <div className={styles.eyebrow}><Layers3 size={16} aria-hidden="true" /> Architecture</div>
            <h1>One engine. <span>Three ways in.</span></h1>
            <p>The manual Studio, optional AI interface, and command line share the same pathfinding and geometry. Each returns evidence for the routes it ranks or the constraints it cannot satisfy.</p>
          </div>
          <div className={styles.heroDiagram} data-diagram="architecture" aria-hidden="true">
            <div className={styles.diagramSources}>
              <span><Monitor size={15} /> Manual</span>
              <span><Sparkles size={15} /> AI</span>
              <span><Terminal size={15} /> CLI</span>
            </div>
            <div className={styles.diagramConverge} />
            <div className={styles.diagramEngine}><Box size={17} /> Engine</div>
          </div>
        </header>
        <ExecutionPaths />
        <section className={styles.sectionGap} aria-labelledby="system-boundaries">
          <h2 className={styles.sectionHeading} id="system-boundaries">Where the boundaries are</h2>
          <div className={styles.archNotes}>
            <article><h3>Language and geometry</h3><p>Language model responses can vary. Given the same effective scene and search settings, the engine calculates the same path geometry and measurements. Provider configuration stays on the server.</p></article>
            <article><h3>Different paths, measured</h3><p>The engine compares samples from each route against the other continuous polyline. It only keeps alternatives with a separation witness and ranks the accepted set by the chosen preference.</p></article>
            <article><h3>Persistence and traces</h3><p>Studio scenes and waypoint drafts save in the browser or as portable JSON. The inspector exposes search and validation details. The CLI keeps effective constraints in a local session file.</p></article>
          </div>
          <div className={styles.finalActions}>
            <Link className="public-button public-button-primary" href="/studio">Open Studio <ArrowRight size={17} aria-hidden="true" /></Link>
            <a className="public-button" href="https://github.com/Czar-16/aeropath-ai/blob/main/ARCHITECTURE.md">Read Repository Docs <ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
