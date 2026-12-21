"use client";

import { ArrowUpRight, Code2, Route } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import landingStyles from "./landing.module.css";

const links = [
  { href: "/studio", label: "Interactive Studio" },
  { href: "/how-it-works", label: "How It Works" },
  { href: "/architecture", label: "Architecture" },
];

export function Brand() {
  return (
    <span className="site-brand" translate="no">
      <span className="brand-mark" aria-hidden="true"><Route size={19} strokeWidth={2.3} /></span>
      <span>AeroPath <span className="brand-ai">AI</span></span>
    </span>
  );
}

export function SiteNav() {
  const pathname = usePathname();
  const isStudio = pathname === "/studio";
  return (
    <header className={`site-header ${landingStyles.header} ${isStudio ? landingStyles.studioHeader : ""}`}>
      <div className="site-header-inner">
        <Link className="site-brand-link" href="/" aria-label="AeroPath AI home" aria-current={pathname === "/" ? "page" : undefined}>
          <Brand />
        </Link>
        <nav className="site-nav" aria-label="Primary">
          {links.map(({ href, label }) => (
            <Link key={href} href={href} prefetch={href === "/studio" ? false : undefined} aria-current={pathname === href ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
        <div className="site-actions">
          <a className="site-source" href="https://github.com/Czar-16/aeropath-ai" aria-label="AeroPath AI on GitHub">
            <Code2 size={17} aria-hidden="true" /><span>GitHub</span>
          </a>
          {!isStudio && (
            <Link className="public-button public-button-primary site-launch" href="/studio" prefetch={false}>
              Launch Studio <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
