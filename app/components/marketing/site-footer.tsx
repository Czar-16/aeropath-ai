import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Brand } from "./site-nav";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="public-wrap footer-inner">
        <Link className="site-brand-link" href="/" aria-label="AeroPath AI home"><Brand /></Link>
        <nav className="footer-nav" aria-label="Footer">
          <Link href="/how-it-works">How It Works</Link>
          <Link href="/architecture">Architecture</Link>
          <a href="https://github.com/Czar-16/aeropath-ai">GitHub <ArrowUpRight size={14} aria-hidden="true" /></a>
        </nav>
        <a className="footer-credit" href="https://anoopbuilds.in">Built by Anoop Jha <ArrowUpRight size={14} aria-hidden="true" /></a>
      </div>
    </footer>
  );
}
