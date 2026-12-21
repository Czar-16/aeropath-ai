# AeroPath AI handoff

## Resume here

- Use `~/CODE/aeropath-ai` and confirm `git rev-parse --show-toplevel` returns that path. The original project at `~/CODE/anoopjha-vavetekai-assignment` is out of scope. The portfolio at [anoopbuilds.in](https://anoopbuilds.in/) is a publication target for the user's own later edits.
- Work on `main`. `origin` is `https://github.com/Czar-16/aeropath-ai.git`. The user explicitly authorized pushing the final verified branch to this public repository. Push after acceptance checks and a credential scan. Public application deployment and live or paid provider calls require separate approval.
- The user confirmed full permission to reuse, modify, rebrand, and publish the generic project implementation, CLI, schemas, and tests. They chose to remove company artifacts and use original demos. They also chose contact-free routes in the studio with the existing CLI zero-clearance rule preserved.
- Read [PROGRESS.md](PROGRESS.md), [ARCHITECTURE.md](ARCHITECTURE.md), and [SKILLS.md](SKILLS.md). Run `git status --short` and `git log -5 --oneline`. Latest implementation commit is `9007b88` (studio, viewport, and portfolio pages). Previous milestones are `43c68e7` (AI worker and API), `6bdd113` (shared engine), and `b3c7621` (sanitization). The following documentation commit is the tip of local `main`. See the Git status at the end of this handoff.

## Exact next step

Add `playwright.config.ts` and the first production-path studio test under `tests/e2e/`. Configure the test server to run `npm start -- --port 3093` after `npm run build`, using a fresh browser context with AI disabled and provider credentials absent. Start with `/studio`, wait for the Central Obstacle worker result, confirm three ranked routes and zero AI requests, choose Impossible Crossing, click **Generate Routes**, and assert the wall proof and zero attempts. Then exercise numeric edits, add/move/resize/remove, marker dragging, route visibility, playback, custom validation, shortest vs clearance comparison, scene history and save/restore, import/export, mobile panel switching, and unavailable WebGL. Test logical state changes besides the visuals. If the last test machine has no browser, install the matching browser with the project's local Playwright before running against port 3093.

Next, run both unit suites, lint, type checking, and the production build again. Inspect the preview and studio at desktop and mobile sizes with Microsoft Playwright CLI. Address any CSS overflow, focus, or touch-target issues and capture final screenshots from measured demo results. Finish the README, document the verified counts, scan tracked files and commits for secrets and company artifacts, commit, and push the verified `main`.

## Implementation and decisions

| Area | Current implementation |
| --- | --- |
| CLI and inherited engine | `run.py` and `src/cli.ts` still lead to native tools, continuous geometry, grid/A*, feasibility, alternative strategies, distinctness, ranking, atomic file sessions, verified result JSON, and JSONL. The independently maintained Zod result contract keeps CLI shape. Original replacement regression data is in `fixtures/`. The CLI supports the previous local sibling naming convention as a compatibility fallback. |
| Manual studio | `src/studio/plan.ts` checks proofs first and otherwise evaluates all 12 strategies. It calls the same pathfinder, candidate pool, and serializer checks. `src/studio/navigation.worker.ts` executes manual planning or preference comparison in the browser. `app/components/studio/use-planner.ts` owns cancellation and timeout. Scene revision checks reject stale work. |
| Coordinate and contact policies | Navigation is right-handed `[x,y,z]` in metres with Z up. The viewport maps to Three's `[x,z,-y]` and maps edited transforms back. The studio rejects box contact within the existing `1e-6 m` tolerance, including zero requested clearance. The CLI preserves its distance policy. Proofs are conservative, and bounded search failure is a separate status. |
| Workspace | `src/studio/workspace.ts` owns versioned scene state, history, named saves, and stale-result invalidation. `app/components/studio/` contains controls, results, inspector, playback, and responsive workspace styling. `localStorage` holds scene data and waypoint drafts. Results are recomputed. Scene files use `aeropath.scene` v1, while run exports use `aeropath.result` v1. |
| 3D and analysis | `app/components/viewport/` contains dynamic R3F, Drei camera and transform controls, exact clearance witness visualization, A* sample rendering, proof overlays, and a 2D top projection fallback. Comparisons use a shared camera model. Actual expansion totals are shown separately from the every-16th-node display sample. |
| AI | `app/api/navigation/ai/route.ts` exposes availability and POST planning. `src/studio/ai/` validates requests, limits per-process client/global usage and concurrency, sanitizes traces, and runs the existing agent in a private Node worker. `scripts/build-ai-worker.mjs` bundles the worker before dev/build. Web tool reference resolution uses an allowlisted catalog and avoids reading request-selected paths. The Studio applies a successful AI scene edit as one undoable operation. |
| Pages and identity | App Router routes `/`, `/studio`, `/how-it-works`, and `/architecture`. Original graphite/cyan CAD styling with local Geist and Geist Mono, thin borders, labeled controls, viewport focus, and color supplemented by text. Landing and lesson previews run the real planner. `app/opengraph-image.tsx` is a generated 1200 × 630 preview, `app/icon.tsx` is the favicon, and `docs/portfolio.md` has project descriptions. |
| Development skills | [SKILLS.md](SKILLS.md) covers versions, official sources, restore commands, review criteria, and usage. Taste, Web Design Guidelines, and Playwright CLI were installed before this task. Vercel React guidance was installed under `.agents/skills/` at a pinned revision. Next.js guidance is bundled with the framework. Use maintainers' 3D docs and Awesome Design MD as reference. |

## Commands and verification

```sh
npm ci
npm run dev
npm test
npm run test:integration
npm run typecheck
npm run lint
npm run build
npm start -- --port 3093
npm run test:e2e  # pending Playwright suite
```

- Baseline and sanitization passed all **335 retained tests** and type checking. Current unit suite passes **346 tests across 16 files** with provider credentials removed. It covers six browser presets, contact semantics, proof/search status, geometry witnesses, coordinate conversion, and import validation in addition to the retained tests.
- AI worker and API integration suite contains **15 tests**. It uses an injected model and loopback-only HTTP mocks. A concurrent check exposed a worker-startup race in the 500 ms stall test. The suite passed all 15 tests after raising the test-only timeout to 2.5 s and rerunning. The service deadline remains 30 s. No external provider was contacted.
- Playwright CLI verified real computed routes on the landing page at desktop and mobile widths, 320 px overflow on the learning/architecture pages, learning A* sampling, proof and budget exhaustion, and a credential-free Studio load with three computed routes and no horizontal overflow at 1280 px and 390 px. Interim review screenshots are in `/tmp/aeropath-studio-handoff-desktop.png` and `/tmp/aeropath-studio-handoff-mobile.png` on this machine. The automated production browser suite, all Studio interaction checks, and final portfolio captures remain acceptance work.
- `npm run typecheck` passed. `npm run lint` exited successfully with zero errors and five unused-variable warnings in retained agent and session tests.
- `npm run build` completed successfully, including generation of all four app pages and the AI route. Build warnings remain for a missing production metadata base, which defaults to localhost, and unsupported `z-index` in the social image renderer. Set a server-configured canonical origin when the deployment URL is known and remove the unsupported style.
- Next compiles with Webpack because the frontend uses a statically analyzable browser-worker entry. Run production from the project root with `dist/aeropath-ai-worker.mjs`, the built Next assets, and production dependencies. The generated `next-env.d.ts` stays ignored. The framework-managed `AGENTS.md` points to its version-matched docs.
- For local manual mode, leave `AEROPATH_AI_ENABLED` unset or set it to `0`. For an approved AI host, set it to `1` and configure `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, and server-only `LLM_API_KEY` when required. `AEROPATH_AI_ORIGIN` can set the canonical request origin. `AEROPATH_TRUSTED_IP_HEADER` must be set only to a header overwritten by a trusted reverse proxy. The current limiter supports one Node process. Verify multi-instance behavior before changing topology.

## Open work and known limitations

- Finish studio E2E and accessibility verification, including GPU-unavailable fallback, keyboard dragging alternatives, mobile generation controls, import/export, and comparison camera synchronization. Test slow/aborted AI runs and revision handling through the actual UI.
- The compact desktop and mobile studio layout is implemented. Final viewport proportions, mobile controls, contrast/focus audit, and portfolio screenshots still need review. The Generate Routes button is currently in the Scene panel on mobile. Keep it reachable from the viewport. Share the route palette between the viewport and sidebar so the second and third route colors match. An upstream Three.Clock deprecation warning appeared in development. Investigate if it also appears in production.
- Do not count live AI readiness as verified. The provider was deliberately exercised only through loopback mocks. Review full traces for redaction and verify the shipped AI route returns unavailable by default.
- The GitHub repository has received no push. After testing, use the already authenticated GitHub client for `Czar-16`, check upstream refs, then push without force. Export/capture only assets from original demos.


## Git state at handoff

All source, application assets, and test files are committed locally. This handoff and the corresponding progress, architecture, README, and skill notes are committed separately after the implementation checkpoint. Local dependency, build, browser-interaction, and restored skill directories are ignored and can be recreated. The tracked history passed a preliminary pattern scan for credential tokens and company artifact paths. Repeat a full review before the authorized final push.
