import type { ReactNode } from "react";
import { SiteFooter } from "./site-footer";
import styles from "./education.module.css";

export function EducationPage({ title, description, art, children }: {
  title: ReactNode;
  description: ReactNode;
  art: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <main id="main-content" className={`public-main public-wrap ${styles.content}`} tabIndex={-1}>
        <header className={styles.hero}>
          <div>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          <div className={styles.art}>{art}</div>
        </header>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
