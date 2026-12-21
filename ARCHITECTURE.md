# AeroPath AI architecture

The geometry engine measures distance continuously along each straight segment. A bounded 3D grid search proposes candidates. Validation, pairwise distinctness, and ranking select up to three routes. Feasibility checks produce evidence for sufficient mathematical proofs, while an exhausted search reports a budget shortfall.

The CLI runs this engine through the native tool-calling agent, writes a validated JSON result and JSONL log, and can restore an atomic file session. The web studio runs manual planning in a browser worker and AI planning in an isolated server worker.

See the [README](README.md) for setup and verification commands.

```mermaid
flowchart LR
  Manual[Manual Studio] --> Browser[Browser worker]
  AI[AI Studio] --> Server[Server-side agent and worker]
  CLI[Command line] --> Tools[Native tool calls]
  Browser --> Engine[Shared TypeScript navigation engine]
  Server --> Engine
  Tools --> Engine
  Engine --> Result[Validated routes or feasibility evidence]
```

## Web engine

A browser worker accepts a versioned scene snapshot. Both preference runs use the existing feasibility check, twelve strategies, validation, pairwise distinctness, and candidate ranking. A returned plan contains verified routes, proof or budget evidence, structured events, and sampled A* expansions. The studio's contact policy uses the same continuous distance measurement as the CLI.

## Runtime boundaries

The App Router serves the landing page, studio, lessons, and architecture. Webpack bundles browser-worker entry points. React and Zustand manage rendering and scene state. Geometry and routing stay in TypeScript engine modules. Manual planning needs no provider or API route. The viewport dynamically loads Three.js, translates coordinates for rendering and edits, and provides a 2D fallback.

The AI endpoint is disabled by default. For enabled hosts, its Node worker uses the shared planner and native tool calling with server environment settings. Per-process request limits, a total deadline, and provider retry limits bound work. Route validation, proof checks, and ranking remain deterministic. Web traces omit provider response bodies, raw prompts, tool arguments, and credentials. The browser applies accepted AI changes only against the revision that originated the request.

The studio persists versioned scenes and custom waypoints locally. Results are computed from the active scene, including when the studio reloads. The CLI persists effective constraints in versioned, atomically written files.

The production build bundles the server worker to `dist/aeropath-ai-worker.mjs`. Run `npm start` from the project root with that bundle, the `.next` build, and production dependencies available. The browser acceptance suite runs against this server on loopback.

## From a scene edit to a route

1. The editor validates a versioned scene, saves a history entry, and advances the workspace revision. A new revision clears obsolete results and cancels active work.
2. A module worker receives a scene snapshot. The feasibility check considers endpoints, altitude, the straight-line lower bound on travel, and separating cross-sections. A sufficient proof returns its geometry before search begins.
3. For other scenes, deterministic strategies propose candidates. The engine measures the minimum distance between each segment and every axis-aligned obstacle box. Route selection checks pairwise distinctness and ranks the accepted pool by the requested preference. A greatest-clearance ranking describes the candidates found within the search budget.
4. The worker returns routes, metrics, validation, search samples, and events. The workspace publishes the reply only for the originating revision. The 3D viewport and the 2D fallback use the same navigation coordinates and route data.

## Where to look

| Responsibility | Entry points |
| --- | --- |
| Geometry, feasibility, and route search | `src/geometry.ts`, `src/feasibility.ts`, `src/pathfinder.ts`, `src/alternative-routes.ts` |
| Validation, distinctness, and ranking | `src/route-validator.ts`, `src/route-distinctness.ts`, `src/route-candidates.ts` |
| Scene documents and browser jobs | `src/studio/contracts.ts`, `src/studio/workspace.ts`, `src/studio/navigation.worker.ts` |
| Studio editing and rendering | `app/components/studio/`, `app/components/viewport/` |
| Optional AI and CLI | `app/api/navigation/ai/route.ts`, `src/studio/ai/`, `src/agent.ts`, `src/cli.ts` |
| Acceptance coverage | `tests/`, `tests/integration/`, `tests/e2e/` |
