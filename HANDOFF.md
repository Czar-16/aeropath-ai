# AeroPath AI handoff

## Resume point

Use this repository on `main`. Run `git status --short --branch` and `git log -6 --oneline` before continuing. The original assignment repository is a separate checkout.

The repository includes the independent CLI and fixtures, shared navigation engine, browser and server workers, 3D studio, landing page, and interactive lessons. The release acceptance suite is in `tests/e2e/` and runs against the production build. See [verification results](PROGRESS.md#release-verification) and [local commands](README.md#verify).

The visual redesign and release verification are complete on local `main`. Lint, typecheck, the production build, 350 unit tests, 15 mocked AI integration tests, and 18 Chromium Playwright tests passed. The audit covered Home, Studio, How It Works, and Architecture at 1440, 1024, 768, 390, and 320 px. The [portfolio](docs/portfolio.md#page-captures) links the final desktop and mobile PNGs. Public deployment and live provider performance remain unverified.

## Working decisions

- The browser and CLI reuse the existing TypeScript engine. The studio uses contact-free validation even when requested clearance is zero. The CLI retains its literal minimum-distance policy for compatibility.
- Navigation coordinates are right-handed `[x, y, z]` in metres with Z up. The viewport maps them to Three.js `[x, z, -y]`. Keep conversion at the rendering boundary.
- A proof precedes route search. Otherwise manual planning runs at most twelve strategies. Displayed A* nodes are samples of actual expansions. Geometry, distinctness checks, and ranking use the engine's values.
- The scene document is `aeropath.scene` v1. Browser storage holds the current document and named saves. Undo and redo are tab-local. Result exports use `aeropath.result` v1. Scene revisions invalidate obsolete results and pending jobs.
- The AI route starts disabled. Keep browser tests offline using request interception for assisted-mode UI flows. Service integration tests exercise the SDK against a loopback mock. Live model performance requires a separately approved provider.
- Build with the project's Webpack scripts. Production needs the generated Next assets, production dependencies, and `dist/aeropath-ai-worker.mjs` relative to the project root. The AI service has per-process admission limits. See [architecture](ARCHITECTURE.md).
- The installed React, frontend design, and Playwright skills are listed in [SKILLS.md](SKILLS.md). Framework-specific instructions are in [AGENTS.md](AGENTS.md).

## Visual redesign

The light design system uses Space Grotesk for headings, Geist for UI copy, and Geist Mono for measurements. The shared header and footer expose Studio, the educational pages, and the project repository. See [visual redesign milestones](PROGRESS.md#visual-redesign-milestones) for the current verification status.

The landing comparison runs the two preferences through the browser worker and uses contact-free validation for the direct segment. Preset links from Home and How It Works open temporary Studio demos. **Keep in my workspace** makes the demo’s scene and waypoint draft active and retains named saves.

Playground and Technical display modes share the same scene, route coordinates, and Z-up conversion. Technical exposes the exact AABB boundaries and endpoint coordinates. The 2D projection supports the same editing operations when WebGL is unavailable.

For Studio browser captures, wait for **Result ready** inside **Navigation workspace**, then wait for the viewport render and fonts. Route rankings are in a separate panel at tablet and phone widths. The responsive audit used production Chromium with software WebGL and included touch emulation for Studio at 390 and 320 px.
