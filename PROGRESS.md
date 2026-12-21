# AeroPath AI progress

| Milestone | State |
| --- | --- |
| Audit and isolate | Complete. Read and verified the copied baseline, set up a Git root and GitHub remote, audited skills, and recorded workflow. |
| Rebrand and preserve | Complete. Removed company artifacts from the copy, authored replacement fixtures and CLI schema, and retained 335 passing tests in `b3c7621`. |
| Shared navigation | Complete. The browser worker, presets, contact policy, actual expansion sampling, and result verification landed in `6bdd113`. |
| Studio | Production Chromium verified planning, scene history and storage, preference comparison, 3D and 2D viewport edits, playback, proof display, and the mobile panel flow. |
| AI | Configured-only access, bounded execution, and limited traces are implemented. Service tests use offline models and loopback HTTP. Browser tests cover the disabled endpoint and intercept assisted-mode requests. |
| Portfolio | The landing page, interactive lessons, architecture, favicon, and social image are implemented. Desktop and mobile Studio captures and the wall proof are in the [portfolio](docs/portfolio.md#studio-captures). |

## Release verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed. |
| `npm run lint` | Passed. |
| `npm test` | 347 tests passed across 16 files. |
| `npm run test:integration` | 15 tests passed using test models and loopback provider requests. |
| `npm run build` | Production Webpack build passed. |
| `npm run test:e2e` | 15 Chromium tests passed against the production server. |
| Repository review | Scanned the working tree and reachable Git history for credentials and assignment artifacts. |

See the [handoff](HANDOFF.md) for the release checkpoint.

## Visual redesign milestones

| Milestone | Verification |
| --- | --- |
| Design system | Cream and ink tokens, local Space Grotesk, and the shared navigation and footer are in place. The 347-test unit baseline and isolated milestone typecheck passed. |
| Landing page | The storytelling page, computed comparison, scenario gallery, share graphics, and temporary Studio entry passed isolated type checking, production build, and four browser tests. |
| 3D viewport | Procedural terrain, building geometry, route overlays, and exact Technical mode. Typecheck and scoped lint passed. Playwright verified 3D transforms, synchronized cameras, and editable 2D fallback. |
