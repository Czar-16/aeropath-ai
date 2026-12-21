"use client";

import { ArrowUpRight, Code2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/studio", label: "Studio" },
  { href: "/how-it-works", label: "How It Works" },
  { href: "/architecture", label: "Architecture" },
];

export function Brand() {
  return (
    <span className="site-brand" translate="no">
      <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
      <span>AeroPath <span className="brand-ai">AI</span></span>
    </span>
  );
}

export function SiteNav() {
  const pathname = usePathname();
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="site-brand-link" href="/" aria-label="AeroPath AI home" aria-current={pathname === "/" ? "page" : undefined}>
          <Brand />
        </Link>
        <nav className="site-nav" aria-label="Primary">
          {links.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
        <a className="site-source" href="https://github.com/Czar-16/aeropath-ai" aria-label="AeroPath AI on GitHub">
          <Code2 size={16} aria-hidden="true" /><span>Source</span><ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
    </header>
  );
}
