# AeroPath AI progress

| Milestone | State |
| --- | --- |
| Audit and isolate | Complete. Read and verified the copied baseline, set up a Git root and GitHub remote, audited skills, and recorded workflow. |
| Rebrand and preserve | Complete. Removed company artifacts from the copy, authored replacement fixtures and CLI schema, and retained 335 passing tests in `b3c7621`. |
| Shared navigation | Complete. The browser worker, presets, contact policy, actual expansion sampling, and result verification landed in `6bdd113`. |
| Studio | Production Chromium verified planning, scene history and storage, preference comparison, 3D and 2D viewport edits, playback, proof display, and the mobile panel flow. |
| AI | Configured-only access, bounded execution, and limited traces are implemented. Service tests use offline models and loopback HTTP. Browser tests cover the disabled endpoint and intercept assisted-mode requests. |
| Portfolio | The landing page, interactive lessons, architecture, favicon, and social image are implemented. Desktop and mobile captures of all four pages are in the [portfolio](docs/portfolio.md#page-captures). |

## Release verification

Verified application revision `925712b`.

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed. |
| `npm run lint` | Passed. |
| `npm test` | 350 tests passed across 17 files. |
| `npm run test:integration` | 15 tests passed using test models and loopback provider requests. |
| `npm run build` | Production Webpack build passed. |
| `npm run test:e2e` | 18 Chromium tests passed in a standalone run against the production server. Assisted-mode requests were intercepted. |
| Responsive visual audit | Reviewed Home, Studio, How It Works, and Architecture at 1440, 1024, 768, 390, and 320 px in production Chromium. Rechecked the layouts after fixes. |

The browser checks used Chromium software WebGL and also covered the 2D fallback. The width audit used browser emulation. In a run alongside screenshot capture, the 3D drag test started before the obstacle handle appeared. The full standalone rerun passed. Three.js emitted a `THREE.Clock` deprecation warning during rendering. Live AI providers, public deployment, and other browser engines were outside this verification. See the [handoff](HANDOFF.md) for local review instructions.

## Visual redesign milestones

| Milestone | Verification |
| --- | --- |
| Design system | Cream and ink tokens, local Space Grotesk, and the shared navigation and footer are in place. The 347-test unit baseline and isolated milestone typecheck passed. |
| Landing page | The storytelling page, computed comparison, scenario gallery, share graphics, and temporary Studio entry passed isolated type checking, production build, and four browser tests. |
| 3D viewport | Procedural terrain, building geometry, route overlays, and exact Technical mode. Typecheck and scoped lint passed. Playwright verified 3D transforms, synchronized cameras, and editable 2D fallback. |
| Studio redesign | `1ab65a5` updated the editor, route results, inspector, and responsive panels. Browser checks wait for the visible viewport result status. Selecting clearance or search evidence takes the visitor to the Technical viewport with keyboard focus available. |
| Playback | `b35d2db` isolates live playback updates from the editor and inspector, adds distance-based marker updates and keyboard scrubbing, and includes three playback pose tests. |
| Educational pages | `3114e18` updated the real search, clearance, and proof experiments and added interactive manual, AI, and CLI execution diagrams. Scenario links open temporary demos until the visitor chooses **Keep in my workspace**. |
| Visual audit | `925712b` adjusted the narrow viewport controls, gave comparison paths and charts their own space, and restored focus when opening evidence overlays. The [final captures](docs/portfolio.md#page-captures) show the production UI. |
