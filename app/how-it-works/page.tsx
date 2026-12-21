import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { EducationPage } from "../components/marketing/education-page";
import { NavigationLab } from "../components/marketing/navigation-lab";
import { WorldIllustration } from "../components/marketing/world-illustration";
import type { IllustratedPath } from "../components/marketing/world-illustration";
import { planScene } from "../../src/studio/plan";
import { presets } from "../../src/studio/presets";
import styles from "../components/marketing/navigation-lab.module.css";

export const metadata: Metadata = {
  title: "How It Works",
  description: "Try real navigation examples and learn how A*, continuous clearance, and geometric infeasibility proofs work.",
};

const heroScene = presets[1].scene;
const heroPlan = planScene(heroScene);
const heroRoute = heroPlan.routes.find(({ id }) => id === heroPlan.recommended);
const heroPaths: IllustratedPath[] = [{ points: [heroScene.start, heroScene.goal], color: "var(--blocked-route)", dashed: true }];
if (heroRoute) heroPaths.push({ points: heroRoute.waypoints, color: "var(--cobalt)" });

const altitudeScene = presets[3].scene;
const altitudePlan = planScene(altitudeScene);
const searched = altitudePlan.searchSamples.find(({ points }) => points.length > 10)?.points ?? [];
const sampled = searched.filter((_, index) => index % Math.max(1, Math.ceil(searched.length / 24)) === 0);
const clearanceScene = presets[2].scene;
const clearancePlan = planScene(clearanceScene);
const clearanceRoute = clearancePlan.routes.find(({ id }) => id === clearancePlan.recommended);
const clearancePaths: IllustratedPath[] = clearanceRoute ? [{ points: clearanceRoute.waypoints, color: "var(--cobalt)" }] : [];
if (clearanceRoute?.closest) {
  const { onRoute, onBox } = clearanceRoute.closest;
  clearancePaths.push({ points: [onRoute, onBox], color: "#8a5b12", dashed: true });
}
const wallScene = presets[5].scene;

const concepts = [
  {
    title: "Search one step at a time",
    description: <>A* scores each reachable grid point with <b>g&nbsp;+&nbsp;h</b>. It adds the distance already travelled to the straight-line distance left and checks whether each connecting segment is allowed.</>,
    scene: altitudeScene,
    explored: sampled,
  },
  {
    title: "Measure the whole segment",
    description: <>An axis-aligned bounding box, or AABB, describes an obstacle by two opposite corners. The smallest gap can fall anywhere along a straight leg, so the validator measures the entire leg against each box.</>,
    scene: clearanceScene,
    paths: clearancePaths,
  },
  {
    title: "Prove when space runs out",
    description: <>Any route crossing a solid wall must pass through a blocked slice of the scene. This gives the planner a geometric proof. Running out of search attempts gives a budget result with different evidence.</>,
    scene: wallScene,
    paths: [{ points: [wallScene.start, wallScene.goal], color: "var(--blocked-route)", dashed: true }],
  },
] as const;

export default function HowItWorks() {
  return (
    <EducationPage
      title={<>How a route <span>finds its way.</span></>}
      description="Run three experiments on the Studio’s planner. Follow the search, measure the tightest gap, and see what happens when every crossing is blocked."
      art={
        <figure className={styles.heroFigure}>
          <WorldIllustration scene={heroScene} paths={heroPaths} labels />
          <figcaption className={styles.heroLegend}>
            {heroRoute && <span>Validated route</span>}
            <span className={styles.blockedPath}>Blocked shortcut</span>
          </figcaption>
        </figure>
      }
    >
      <NavigationLab />
      <section className={styles.principles} aria-labelledby="route-principles">
        <h2 className={styles.sectionHeading} id="route-principles">What the planner checks</h2>
        <div className={styles.conceptGrid}>
          {concepts.map(({ title, description, ...diagram }) => (
            <article key={title} className={styles.concept}>
              <WorldIllustration className={styles.conceptArt} variant="card" {...diagram} />
              <div className={styles.conceptContent}><h3>{title}</h3><p>{description}</p></div>
            </article>
          ))}
        </div>
        <div className={styles.finalActions}>
          <Link className="public-button public-button-primary" href="/studio" prefetch={false}>Launch Studio <ArrowRight size={17} aria-hidden="true" /></Link>
          <Link className="public-button" href="/#route-comparison">Compare Routes</Link>
        </div>
      </section>
    </EducationPage>
  );
}
