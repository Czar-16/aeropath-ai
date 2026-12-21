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
        <a className="footer-credit" href="https://x.com/itsCzar16" aria-label="Built by Czar16 on X">
          <svg width={14} height={14} viewBox="0 0 1200 1227" fill="#000" aria-hidden="true" focusable="false">
            <path d="M714.163 519.284L1160.89 0H1055.03L667.137 450.887L357.328 0H0L468.492 681.821L0 1226.37H105.866L515.491 750.218L842.672 1226.37H1200L714.137 519.284H714.163ZM569.165 687.828L521.697 619.934L144.011 79.6944H306.615L611.412 515.685L658.88 583.579L1055.08 1150.3H892.476L569.165 687.854V687.828Z" />
          </svg>
          <span>Built by Czar16</span>
        </a>
      </div>
    </footer>
  );
}
