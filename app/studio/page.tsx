import type { Metadata } from "next";
import { Studio } from "../components/studio/studio.tsx";
import "../components/studio/studio.css";

export const metadata: Metadata = {
  title: "Navigation Studio",
  description: "Edit a 3D environment and compute, rank, and validate routes in metres.",
};

export default function StudioPage() {
  return <Studio />;
}
