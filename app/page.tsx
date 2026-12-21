import { ArrowRight, ArrowUpRight, Braces, CircleCheck, Cpu, MessageSquareText, Route, ScanLine, Workflow } from "lucide-react";
import Link from "next/link";
import { planScene } from "../src/studio/plan";
import { presets } from "../src/studio/presets";
import { inspectRoute } from "../src/studio/route-detail";
import { LandingComparison } from "./components/marketing/landing-comparison";
import { LivePreview } from "./components/marketing/live-preview";
import { SiteFooter } from "./components/marketing/site-footer";
import { WorldIllustration } from "./components/marketing/world-illustration";
import styles from "./components/marketing/landing.module.css";

const teachingScene = presets[1].scene;
const teachingPlan = planScene(teachingScene);
const sample = teachingPlan.searchSamples.find(({ points }) => points.length > 10)?.points ?? [];
const explored = sample.filter((_, index) => index % Math.max(1, Math.ceil(sample.length / 30)) === 0);
const teachingRoute = teachingPlan.routes.find((route) => route.id === teachingPlan.recommended);
const teachingPaths = teachingRoute ? [
  { points: teachingRoute.waypoints, color: "#3447D4" },
  ...(teachingRoute.closest ? [{ points: [teachingRoute.closest.onRoute, teachingRoute.closest.onBox], color: "#8a5b12", dashed: true }] : []),
] : [];
const openScene = presets[0].scene;
const openRoute = planScene(openScene).routes[0];
const steps = [
  { title: "Build your world", copy: "Place obstacles, move the start marker, and choose a destination." },
  { title: "Set the rules", copy: "Choose how high, how far, and how close to obstacles your route can go.", ceiling: true },
  { title: "Find a route", copy: "A* searches for promising paths through the space you’ve defined.", explored },
  { title: "Validate and explore", copy: "Check every segment, compare the candidates, and see why a route passes or fails.", paths: teachingPaths },
];
const flow = [
  { title: "Natural-language request", Icon: MessageSquareText },
  { title: "AI agent", Icon: Cpu },
  { title: "Structured tool calls", Icon: Braces },
  { title: "Deterministic engine", Icon: Workflow },
  { title: "Validated routes", Icon: CircleCheck },
];

const engineering = [
  { title: "A* graph search", copy: "Explore promising waypoints first, using distance travelled and an estimate of what remains." },
  { title: "Computational geometry", copy: "Model obstacle volumes as axis-aligned bounding boxes so their faces and edges can be measured precisely." },
  { title: "Continuous segment validation", copy: "Find the closest point to an obstacle anywhere along each segment, including between waypoints." },
  { title: "Route distinctness", copy: "Compare the paths geometrically to decide whether they offer meaningfully different alternatives." },
  { title: "Constraint satisfaction", copy: "Check altitude, distance, working bounds, endpoints, and obstacle clearance before recommending a route." },
  { title: "Native LLM tool calling", copy: "Interpret a request as structured commands for the same navigation engine used in manual mode." },
  { title: "Web Workers", copy: "Run the manual planner off the main browser thread so the workspace stays responsive." },
  { title: "Mathematical infeasibility proofs", copy: "Show when a wall or a distance limit rules out every path, even before a search begins." },
];

const directScene = presets[4].scene;
const directPoints = [directScene.start, directScene.goal];
const { validation: directValidation } = inspectRoute(directPoints, directScene);
const direct = {
  points: directPoints,
  metrics: directValidation.metrics ?? { length_m: null, min_clearance_m: null },
  valid: directValidation.status === "valid",
};

export default function Home() {
  return (
    <div className={styles.landing}>
      <main className="public-main" id="main-content" tabIndex={-1}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={`public-wrap ${styles.heroInner}`}>
            <div className={styles.heroCopy} data-enter>
              <p className={styles.eyebrow}><Route size={16} aria-hidden="true" /> 3D navigation playground</p>
              <h1 id="hero-title">Find your way through any <span>space.</span></h1>
              <p className={styles.heroDescription}>Build a miniature world, then watch A* pathfinding and geometry find and verify routes through it.</p>
              <div className={styles.actions}>
                <Link className="public-button public-button-primary" href="/studio" prefetch={false}>Explore the Studio <ArrowRight size={17} aria-hidden="true" /></Link>
                <Link className="public-button" href="/how-it-works">See How It Works</Link>
              </div>
            </div>
            <LivePreview />
          </div>
        </section>

        <section className={styles.introSection} aria-labelledby="intro-title">
          <div className={`public-wrap ${styles.introInner}`}>
            <div className={styles.introArt}>
              <WorldIllustration scene={presets[2].scene} labels />
            </div>
            <div className={styles.introCopy}>
              <h2 id="intro-title">What is AeroPath AI?</h2>
              <p>Imagine a drone that needs to get from one side of a city to the other. The straight line might hit a building, and there may be several ways around it. AeroPath AI searches for routes, checks that each one fits your rules, and lets you choose what matters more: a shorter trip or more room around obstacles.</p>
              <p className={styles.note}><ScanLine size={19} aria-hidden="true" /> AeroPath is a simulation for teaching and engineering demonstrations. Real-world flight requires certified systems.</p>
            </div>
          </div>
        </section>

        <section className={styles.comparisonSection} id="route-comparison" aria-labelledby="comparison-title">
          <div className="public-wrap">
            <div className={styles.sectionLead}>
              <h2 id="comparison-title">One destination, multiple possibilities.</h2>
              <p>A shortcut may squeeze close to an obstacle. Switch between results below to see the trade-off between distance and the tightest gap.</p>
            </div>
            <LandingComparison direct={direct} />
          </div>
        </section>

        <section className={styles.stepsSection} aria-labelledby="steps-title">
          <div className="public-wrap">
            <div className={styles.sectionLead}>
              <h2 id="steps-title">How it works</h2>
              <Link className={styles.inlineLink} href="/how-it-works">Try the interactive lessons <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <ol className={styles.steps}>
              {steps.map(({ title, copy, ...overlay }, index) => (
                <li key={title}>
                  <WorldIllustration scene={teachingScene} variant="card" className={styles.stepArt} {...overlay} />
                  <div className={styles.stepText}>
                    <div className={styles.stepTitle}><span aria-hidden="true">{index + 1}</span><h3>{title}</h3></div>
                    <p>{copy}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={styles.agentSection} aria-labelledby="agent-title">
          <div className="public-wrap">
            <div className={styles.agentPanel}>
              <div className={styles.agentIntro}>
                <div>
                  <h2 id="agent-title">Meet the AI navigation agent.</h2>
                  <p>When you run AeroPath locally, the optional agent can interpret a request and choose which tools to call. The navigation engine calculates the coordinates and validates the result.</p>
                </div>
                <blockquote className={styles.agentRequest}><MessageSquareText size={24} aria-hidden="true" /> <p>“Find three routes, stay below the altitude limit, and recommend the one with the greatest clearance.”</p></blockquote>
              </div>
              <ol className={styles.agentFlow} aria-label="AI planning flow">
                {flow.map(({ title, Icon }) => <li key={title}><Icon size={21} aria-hidden="true" /><span>{title}</span></li>)}
              </ol>
            </div>
          </div>
        </section>

        <section className={`public-wrap ${styles.scenariosSection}`} aria-labelledby="scenarios-title">
          <div className={styles.sectionLead}>
            <h2 id="scenarios-title">Explore different worlds.</h2>
            <p>Open a ready-made scene in the Studio and change the rules to see what happens.</p>
          </div>
          <div className={styles.scenarios}>
            {presets.map(({ name, description, scene }) => (
              <article key={scene.id} className={styles.scenario}>
                <Link href={`/studio?scenario=${scene.id}`} prefetch={false} aria-label={`Open ${name} in Studio`}>
                  <WorldIllustration scene={scene} variant="card" className={styles.scenarioArt} />
                  <div className={styles.scenarioText}>
                    <div><h3>{name}</h3><p>{description}</p></div>
                    <span className={styles.scenarioArrow} aria-hidden="true"><ArrowUpRight size={19} /></span>
                  </div>
                </Link>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.engineeringSection} aria-labelledby="engineering-title">
          <div className={`public-wrap ${styles.engineeringInner}`}>
            <div className={styles.engineeringLead}>
              <h2 id="engineering-title">Under the hood</h2>
              <p>Each route comes with evidence you can inspect in the Studio, from A* search samples to the exact point where an obstacle comes closest.</p>
              <Link className="public-button" href="/architecture">Explore the Architecture <ArrowRight size={17} aria-hidden="true" /></Link>
            </div>
            <dl className={styles.engineeringTopics}>
              {engineering.map(({ title, copy }) => <div key={title}><dt>{title}</dt><dd>{copy}</dd></div>)}
            </dl>
          </div>
        </section>

        <section className={`public-wrap ${styles.evidenceSection}`} aria-labelledby="evidence-title">
          <div className={styles.sectionLead}><h2 id="evidence-title">Engineering evidence</h2><p>Verified checks and supported capabilities.</p></div>
          <dl className={styles.evidence}>
            <div><dt>Passing unit tests</dt><dd><strong>350</strong><span>Includes 335 inherited engine and CLI tests and 3 new playback checks.</span></dd></div>
            <div><dt>Mocked AI integration tests</dt><dd><strong>15</strong><span>Provider and service checks.</span></dd></div>
            <div><dt>Demonstration worlds</dt><dd><strong>{presets.length}</strong><span>Each opens in the Studio.</span></dd></div>
            <div><dt>Distinct routes</dt><dd><strong>Up to 3</strong><span>Validated by the navigation engine.</span></dd></div>
          </dl>
        </section>

        <section className={`public-wrap ${styles.finalSection}`} aria-labelledby="final-title">
          <div className={styles.finalPanel}>
            <div className={styles.finalCopy}>
              <h2 id="final-title">Ready to find your own path?</h2>
              <p>Move an obstacle. Try a different rule. See where your route goes.</p>
              <Link className="public-button public-button-primary" href="/studio" prefetch={false}>Launch Studio <ArrowRight size={17} aria-hidden="true" /></Link>
            </div>
            <WorldIllustration scene={openScene} paths={openRoute ? [{ points: openRoute.waypoints, color: "#3447D4" }] : undefined} className={styles.finalArt} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
