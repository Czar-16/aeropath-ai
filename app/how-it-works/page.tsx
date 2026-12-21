import type { Metadata } from "next";
import { ArrowRight, Compass, X } from "lucide-react";
import Link from "next/link";
import { NavigationLab } from "../components/marketing/navigation-lab";
import { SiteFooter } from "../components/marketing/site-footer";
import styles from "../components/marketing/education.module.css";

export const metadata: Metadata = {
  title: "How It Works",
  description: "Try real navigation examples and learn how A*, continuous clearance, and geometric infeasibility proofs work.",
};

const concepts = [
  {
    art: "search",
    title: "Search one step at a time",
    description: <>A* scores each reachable grid point with <b>g + h</b>. It adds the distance already travelled to the straight-line distance left and checks whether each connecting segment is allowed.</>,
  },
  {
    art: "clearance",
    title: "Measure the whole segment",
    description: <>An axis-aligned bounding box, or AABB, describes an obstacle by two opposite corners. The smallest gap can fall anywhere along a straight leg, so the validator measures the entire leg against each box.</>,
  },
  {
    art: "proof",
    title: "Prove when space runs out",
    description: <>Any route crossing a solid wall must pass through a blocked slice of the scene. This gives the planner a geometric proof. Running out of search attempts gives a budget result with different evidence.</>,
  },
] as const;

export default function HowItWorks() {
  return (
    <>
      <main id="main-content" className={`public-main public-wrap ${styles.documentPage}`} tabIndex={-1}>
        <header className={styles.hero}>
          <div>
            <div className={styles.eyebrow}><Compass size={16} aria-hidden="true" /> How It Works</div>
            <h1>How a route <span>finds its way.</span></h1>
            <p>Run three experiments on the Studio’s planner. Follow the search, measure the tightest gap, and see what happens when every crossing is blocked.</p>
          </div>
          <div className={styles.heroDiagram} aria-hidden="true">
            <span className={styles.diagramLabel}>Start</span>
            <div className={styles.diagramLinework}><div /><div /><div /><b /><b /></div>
            <span className={styles.diagramLabel}>Goal</span>
          </div>
        </header>
        <NavigationLab />
        <section className={styles.sectionGap} aria-labelledby="route-principles">
          <h2 className={styles.sectionHeading} id="route-principles">What the planner checks</h2>
          <div className={styles.conceptGrid}>
            {concepts.map(({ art, title, description }) => (
              <article key={art} className={styles.concept}>
                <div className={styles.conceptArt} data-art={art} aria-hidden="true">
                  <span className={styles.artBlock} />
                  <span className={styles.artPath} />
                  {art === "clearance" && <span className={styles.artWitness} />}
                  {art === "proof" && <X size={18} className={styles.artStop} />}
                </div>
                <div className={styles.conceptContent}><h3>{title}</h3><p>{description}</p></div>
              </article>
            ))}
          </div>
          <div className={styles.finalActions}>
            <Link className="public-button public-button-primary" href="/studio">Launch Studio <ArrowRight size={17} aria-hidden="true" /></Link>
            <Link className="public-button" href="/#route-comparison">Compare Routes</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
