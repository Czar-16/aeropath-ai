# AeroPath AI

AeroPath AI is an interactive 3D route-planning studio built around a TypeScript navigation engine. Build a scene, generate up to three distinct waypoint routes, and inspect the geometry behind each result. Manual planning runs in a browser worker and needs no account or API key.

[![Navigation Studio showing three validated routes around the central obstacle](docs/screenshots/studio-desktop.png)](docs/screenshots/studio-desktop.png)

## What it does

- **Edit and replay routes** in a 3D Playground or inspect exact geometry in Technical view. A 2D projection supports editing without WebGL.
- **Compare route trade-offs** using length, continuous obstacle clearance, and distinctness. Inspect sampled A* expansions, closest points, and separating-wall proofs.
- **Use the same engine from the Studio or CLI.** Optional server-side AI interprets scene edits and navigation requests through native tool calls.

The web app uses Next.js, React Three Fiber, Three.js, and Zustand. The shared engine uses TypeScript and Zod. See [Architecture](ARCHITECTURE.md) for the execution paths and validation pipeline.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Next.js. The default is [http://localhost:3000](http://localhost:3000).

| Page | What to try | Screenshots |
| --- | --- | --- |
| [Home](http://localhost:3000/) | Change the scene in the live preview or compare route preferences. | [Desktop](docs/screenshots/home-desktop.png) · [Mobile](docs/screenshots/home-mobile.png) |
| [Interactive Studio](http://localhost:3000/studio) | Edit scenes, play routes, compare rankings, and inspect the planner’s evidence. | [Desktop](docs/screenshots/studio-desktop.png) · [Mobile](docs/screenshots/studio-mobile.png) |
| [How It Works](http://localhost:3000/how-it-works) | Follow A* search samples, measure the tightest clearance, and explore infeasibility proofs. | [Desktop](docs/screenshots/how-it-works-desktop.png) · [Mobile](docs/screenshots/how-it-works-mobile.png) |
| [Architecture](http://localhost:3000/architecture) | Switch among Manual Studio, AI Studio, and CLI to see how each uses the shared TypeScript engine. | [Desktop](docs/screenshots/architecture-desktop.png) · [Mobile](docs/screenshots/architecture-mobile.png) |

### Try a scene

1. Open **Central Obstacle** and generate routes if the preset is newly selected. The run ranks three routes around one box. Select a route, play it, or show its clearance witness to see the closest point on the obstacle.
2. Move an endpoint or select an obstacle to translate or resize it. The scene editor also accepts exact coordinates in metres. Adjust the clearance, travel budget, or altitude cap, then choose **Generate Routes**.
3. Use **Compare preferences** to compare the shortest and greatest-clearance recommendations. In the inspector, open **A* search** to view sampled expansions, **Waypoints** to validate a custom route, or **JSON** to export the run.
4. Switch to **Impossible Crossing** and generate again. A single wall blocks the entire permitted cross-section. The validation inspector shows the separating plane and its evidence, with zero search attempts. [View the proof in the Studio screenshot](docs/screenshots/infeasibility-proof.png).

The studio saves the current scene and waypoint draft in browser storage. **Scenes** holds up to 20 named saves and imports or exports scene JSON. Undo and redo are available while the tab is open. Reloading the studio recomputes the current plan. Choose **Generate Routes** after restoring a named scene.

Use **Playground** for the illustrated 3D scene and **Technical** to inspect exact boundaries and coordinates. The legend identifies each visible route by color and line style. On phones and tablets, use the **Viewport**, **Scene**, **Routes**, and **Inspector** tabs to switch panels.

## Verify

```sh
npm test
npm run test:integration
npm run typecheck
npm run lint
npx playwright install chromium
npm run build
npm run test:e2e
```

The browser suite starts its own production server on loopback port 3093 with AI disabled. It intercepts AI requests for assisted-mode browser tests. The integration suite exercises the native agent and SDK with test models and a loopback HTTP mock. Leave port 3093 free and rebuild after application changes. For interactive production review, run `npm start` from the project root after building.

## Optional AI control

Manual mode is the default. For local AI setup, copy [.env.example](.env.example) to `.env` and configure your provider. Set these variables in the **server environment** for deployment.

| Variable | Purpose |
| --- | --- |
| `AEROPATH_AI_ENABLED` | Set to `1` to enable the web endpoint. |
| `LLM_PROVIDER` | `ollama` or `openai-compatible`. |
| `LLM_MODEL` | Provider model ID. Ollama defaults to `qwen3:8b`. |
| `LLM_BASE_URL` | API base URL. Ollama defaults to the local service on port 11434 under `/v1`. |
| `LLM_API_KEY` | Server-only credential required for OpenAI-compatible providers. |

Select **AI** in the studio to check availability and submit a navigation request. Accepted scene changes can be undone in one step. For a configured host, `AEROPATH_AI_ORIGIN` can specify the request origin. Use `AEROPATH_TRUSTED_IP_HEADER` only with a reverse proxy that overwrites that header. Before building for an approved public host, set `AEROPATH_SITE_URL` to its absolute origin for social image links. Local builds default to `http://localhost:3000`.

## CLI

Run `npm run cli -- --help` or `python3 run.py --help`. The CLI uses the native tool-calling agent with the configured provider. This command uses a local Ollama model.

```sh
LLM_PROVIDER=ollama npm run cli -- \
  --scene fixtures/scenes/scene_b.json \
  --request "Find three routes and recommend the shortest." \
  --out results/routes.json --session results/session.json --log logs/run.jsonl
```

The CLI writes a validated result, an execution trace, and optionally a session with effective constraints. Both interfaces distinguish a geometric proof from a bounded search that could not find a route. The studio rejects obstacle contact even at zero required clearance. The CLI preserves its original zero-clearance behavior.
