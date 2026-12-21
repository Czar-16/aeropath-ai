import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Brand } from "./site-nav";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="public-wrap footer-inner">
        <Link className="site-brand-link" href="/" aria-label="AeroPath AI home"><Brand /></Link>
        <a href="https://anoopbuilds.in">Built by Anoop Jha <ArrowUpRight size={14} aria-hidden="true" /></a>
      </div>
    </footer>
  );
}
