import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { NavigationLab } from "../components/marketing/navigation-lab";
import { SiteFooter } from "../components/marketing/site-footer";
import styles from "../components/marketing/marketing.module.css";

export const metadata: Metadata = {
  title: "How It Works",
  description: "Try real navigation examples and learn how A*, continuous clearance, and geometric infeasibility proofs work.",
};

export default function HowItWorks() {
  return (
    <>
      <main id="main-content" className={`public-main public-wrap ${styles.documentPage}`} tabIndex={-1}>
        <header className={styles.documentHead} data-enter>
          <span className="technical-label"><BookOpen size={15} aria-hidden="true" /> Navigation Lab</span>
          <h1 className="technical-heading">How It Works</h1>
          <p className="technical-description">Run three experiments on the same planner used in the studio. See what A* explores, measure room around obstacles, and find out when geometry can rule out every route.</p>
        </header>
        <NavigationLab />
      </main>
      <SiteFooter />
    </>
  );
}
