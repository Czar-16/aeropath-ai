import { fileURLToPath } from "node:url";
import { build } from "esbuild";

await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
  entryPoints: ["src/studio/ai/worker-entry.ts"],
  outfile: "dist/aeropath-ai-worker.mjs",
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node24",
});
