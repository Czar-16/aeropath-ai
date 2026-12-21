import { ArrowRight, Box, ScanLine } from "lucide-react";
import Link from "next/link";
import { LivePreview } from "./components/marketing/live-preview";
import { SiteFooter } from "./components/marketing/site-footer";
import styles from "./components/marketing/marketing.module.css";

export default function Home() {
  return (
    <>
      <main className="public-main" id="main-content" tabIndex={-1}>
        <section className={styles.hero}>
          <div className={`public-wrap ${styles.heroInner}`}>
            <div className={styles.heroCopy} data-enter>
              <span className="technical-label"><ScanLine size={16} aria-hidden="true" /> 3D Navigation Studio</span>
              <h1>Find a way<br />{" "}through<span>.</span></h1>
              <p>Plan routes through editable 3D spaces. Compare distance and clearance, then inspect the search and check every segment.</p>
              <div className={styles.actions}>
                <Link className="public-button public-button-primary" href="/studio">Open Studio <ArrowRight size={17} aria-hidden="true" /></Link>
                <Link className="public-button" href="/how-it-works">How It Works</Link>
              </div>
            </div>
            <LivePreview />
          </div>
        </section>
        <section className={`public-wrap ${styles.walkthrough}`} aria-labelledby="workflow-title">
          <div className={styles.walkthroughLead}>
            <span className="technical-label"><Box size={16} aria-hidden="true" /> Route Planning</span>
            <h2 id="workflow-title">From a scene to a verified route.</h2>
            <p className="technical-description">Manual mode runs the planner in your browser. Change a constraint, try a different preference, and see how each decision affects the route.</p>
          </div>
          <ol className={styles.workflowList}>
            <li><h3>Set the operating space</h3><p>Place the endpoints and obstacles. Set the altitude ceiling, travel budget, and minimum clearance.</p></li>
            <li><h3>Compare feasible paths</h3><p>Rank distinct candidates by distance or by the smallest gap anywhere along a route.</p></li>
            <li><h3>Inspect the evidence</h3><p>See which nodes A* explored, where a route comes nearest to an obstacle, or why a crossing is impossible.</p></li>
          </ol>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
