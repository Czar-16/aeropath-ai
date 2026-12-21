import type { Metadata } from "next";
import { Studio } from "../components/studio/studio.tsx";
import brand from "../components/marketing/brand.module.css";
import { presets } from "../../src/studio/presets.ts";
import "../components/studio/studio.css";

export const metadata: Metadata = {
  title: "Navigation Studio",
  description: "Edit a 3D environment and compute, rank, and validate routes in metres.",
};

export default async function StudioPage({ searchParams }: { searchParams: Promise<{ scenario?: string | string[] }> }) {
  const { scenario } = await searchParams;
  const demoScene = typeof scenario === "string" ? presets.find(({ scene }) => scene.id === scenario)?.scene : undefined;
  return <div className={`${brand.theme} studio-page`}>
    <Studio key={demoScene?.id ?? "workspace"} demoScene={demoScene} showAi={process.env.VERCEL !== "1"} />
  </div>;
}
