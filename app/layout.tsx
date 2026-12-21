import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/space-grotesk/wght.css";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { SiteNav } from "./components/marketing/site-nav";

const description = "Explore an interactive 3D navigation playground. Build a world, compare obstacle-aware routes, and see how the planner checks every segment.";
const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const siteUrl = process.env.AEROPATH_SITE_URL?.trim() || (productionHost ? `https://${productionHost}` : "http://localhost:3000");
export const metadata: Metadata = {
  title: { default: "AeroPath AI — 3D Navigation Studio", template: "%s · AeroPath AI" },
  description,
  applicationName: "AeroPath AI",
  metadataBase: new URL(siteUrl),
  openGraph: { title: "AeroPath AI — 3D Navigation Studio", description, type: "website" },
  twitter: { card: "summary_large_image", title: "AeroPath AI — 3D Navigation Studio", description },
  other: { "page-type": "software", "site-kind": "software" },
};

export const viewport: Viewport = { themeColor: "#f8f5eb", colorScheme: "light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-type="software">
      <body>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
