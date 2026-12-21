# AeroPath AI

AeroPath AI is an interactive 3D route planner for exploring how obstacle clearance, altitude, and travel limits shape a route. Build a scene, find up to three distinct waypoint routes, and inspect the measurements behind each recommendation. Manual planning runs in a browser worker and needs no account or API key.

[![Navigation Studio showing three validated routes around the central obstacle](docs/screenshots/studio-desktop.png)](docs/screenshots/studio-desktop.png)

## What you can explore

- **Design a scene.** Move endpoints, resize obstacles, and set clearance, altitude, and travel limits. Replay verified routes in the 3D Playground or inspect exact geometry in Technical view. A 2D projection supports editing on devices without WebGL.
- **Compare routes.** Rank the same scene for shortest distance or greatest clearance. Inspect sampled A* expansions, the closest points between a route and an obstacle, and the evidence behind an infeasibility result.
- **Save and share a scene.** Keep named scenes in browser storage, import or export scene JSON, and export a run for review. The CLI and optional server-side AI use the same navigation engine.

The Studio uses Next.js, React Three Fiber, Three.js, and Zustand. The TypeScript engine proposes paths with bounded 3D grid search and measures obstacle clearance continuously along each segment. See the [architecture and validation pipeline](ARCHITECTURE.md).

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Next.js. The default is [http://localhost:3000](http://localhost:3000).

| Page | What to try | Portfolio screenshots |
| --- | --- | --- |
| [Home](http://localhost:3000/) | Change the scene in the live preview or compare route preferences. | [Desktop](docs/screenshots/home-desktop.png) · [Mobile](docs/screenshots/home-mobile.png) |
| [Interactive Studio](http://localhost:3000/studio) | Edit scenes, play routes, compare rankings, and inspect the planner’s evidence. | [Desktop](docs/screenshots/studio-desktop.png) · [Mobile](docs/screenshots/studio-mobile.png) |
| [How It Works](http://localhost:3000/how-it-works) | Follow A* search samples, measure the tightest clearance, and explore infeasibility proofs. | [Desktop](docs/screenshots/how-it-works-desktop.png) · [Mobile](docs/screenshots/how-it-works-mobile.png) |
| [Architecture](http://localhost:3000/architecture) | Switch among Manual Studio, AI Studio, and CLI to see how each uses the shared TypeScript engine. | [Desktop](docs/screenshots/architecture-desktop.png) · [Mobile](docs/screenshots/architecture-mobile.png) |

### Try a scene

1. Open **Central Obstacle** in the Studio and choose **Generate Routes**. Select a route, play it back, and display its clearance witness to find its closest point to the obstacle.
2. Change the clearance or move an endpoint, then generate routes again. Use **Compare preferences** to see how the shortest and greatest-clearance recommendations differ. Open **A* search**, **Waypoints**, or **JSON** in the inspector to examine the run.
3. Switch to **Impossible Crossing** and generate again. The validation inspector shows the separating plane that proves the wall blocks every crossing before search begins. [View the infeasibility proof](docs/screenshots/infeasibility-proof.png).

## Optional local AI

Copy [.env.example](.env.example) to `.env`, set `AEROPATH_AI_ENABLED=1`, and run `npm run dev`. The default provider settings connect to Ollama running locally. For an OpenAI-compatible provider, supply its API base URL, a model with native tool calling, and your private API key.

| Variable | Purpose |
| --- | --- |
| `AEROPATH_AI_ENABLED` | Set to `1` to enable AI in the local Studio. |
| `LLM_PROVIDER` | `ollama` or `openai-compatible`. |
| `LLM_MODEL` | Provider model ID. Ollama defaults to `qwen3:8b`. |
| `LLM_BASE_URL` | API base URL. Ollama defaults to the local service on port 11434 under `/v1`. |
| `LLM_API_KEY` | Server-only credential required for OpenAI-compatible providers. |

Select **AI** in the Studio to check availability and submit a navigation request. Undo reverts accepted scene changes in one step. Use `AEROPATH_AI_ORIGIN` to pin the browser request origin when needed. Set `AEROPATH_TRUSTED_IP_HEADER` only with a reverse proxy that overwrites that header.

## Deploy on Vercel

| Setting | Value |
| --- | --- |
| Framework preset | Next.js |
| Root directory | Repository root (`.`) |
| Node.js version | `24.x` |
| Install command | `npm ci --include=dev` |
| Build command | `npm run build` |
| Output directory | Next.js default (leave the override off) |
| Functions | Node.js with Fluid compute, Standard memory (2 GB / 1 vCPU) |

Use the reviewed source revision for deployment. `npm run build` runs the `prebuild` script that bundles the Node AI worker, then runs the Webpack production build for the browser worker and Next.js app. Vercel packages the server worker through Next.js file tracing. [Vercel build settings](https://vercel.com/docs/builds/configure-a-build) · [Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

**Manual launch.** Enable access to System Environment Variables in Vercel. The `VERCEL` flag hides the Studio's AI controls and disables AI requests in Production and Preview. No custom environment variables or AI credentials are required. Leave `AEROPATH_AI_ENABLED` unset or set it to `0`. [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)

Social metadata uses `VERCEL_PROJECT_PRODUCTION_URL`. To choose a specific canonical origin, set `AEROPATH_SITE_URL` to `https://<production-domain>` before building. Local builds default to `http://localhost:3000`.

Manual planning runs in the browser. The AI route on Vercel reports unavailable and declines requests before starting a server worker. The optional local AI endpoint accepts 4 requests per minute per trusted client, with a shared bucket when no trusted IP header is configured. Each process allows 20 requests per minute and 2 concurrent workers. Requests have a 128 KiB body limit and a 30-second deadline. The Vercel route has a 40-second platform cap. [Vercel function limits](https://vercel.com/docs/functions/limitations)

## CLI

Run `npm run cli -- --help` or `python3 run.py --help`. The CLI uses the native tool-calling agent with the configured provider. This command uses a local Ollama model.

```sh
LLM_PROVIDER=ollama npm run cli -- \
  --scene fixtures/scenes/scene_b.json \
  --request "Find three routes and recommend the shortest." \
  --out results/routes.json --session results/session.json --log logs/run.jsonl
```

The CLI writes a validated result, an execution trace, and optionally a session with effective constraints. Both interfaces distinguish a geometric proof from a bounded search that exhausted its budget.

## Verification

```sh
npm test
npm run test:integration
npm run lint
npx playwright install chromium
npm run build
npm run typecheck
npm run test:e2e
```

The browser suite starts the production build on loopback port 3093 with AI disabled and intercepts AI requests in assisted-mode tests. Integration tests use test models and a loopback HTTP mock. Leave port 3093 free and rebuild after changing the application. Use `npm start` to review the production build interactively.

Built by [Czar16 on X](https://x.com/itsCzar16).
