import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { SiteNav } from "./components/marketing/site-nav";

const description = "Plan routes through editable 3D spaces. Compare distance and clearance, inspect actual A* search, and check every segment.";
export const metadata: Metadata = {
  title: { default: "AeroPath AI — 3D Navigation Studio", template: "%s · AeroPath AI" },
  description,
  applicationName: "AeroPath AI",
  metadataBase: new URL(process.env.AEROPATH_SITE_URL ?? "http://localhost:3000"),
  openGraph: { title: "AeroPath AI — 3D Navigation Studio", description, type: "website" },
  twitter: { card: "summary_large_image", title: "AeroPath AI — 3D Navigation Studio", description },
  other: { "page-type": "software", "site-kind": "software" },
};

export const viewport: Viewport = { themeColor: "#090c12", colorScheme: "dark" };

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
