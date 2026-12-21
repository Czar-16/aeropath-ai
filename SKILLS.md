# AeroPath AI development skills

| Guidance | Setup and use |
| --- | --- |
| [Taste Skill](https://www.tasteskill.dev/) | Already installed as `design-taste-frontend` (2.5.1). Use its layout, typography, spacing, and browser review guidance for the original studio and launch pages. Upstream documents `npx skills add Leonxlnx/taste-skill`. |
| [Web Design Guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) | Already installed. Read the [current checklist](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md) before UI reviews. Upstream documents `npx skills add vercel-labs/agent-skills --skill web-design-guidelines`. |
| [React Best Practices](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-best-practices) | Installed at project scope. Apply its dynamic import, rendering, and storage guidance. The pinned package contains Markdown and JSON. No upstream script was executed. Restore with the command below. |
| [Next.js guidance](https://github.com/vercel-labs/next-skills) | Vercel retired the separate best-practices skill. Read the version-matched `node_modules/next/dist/docs/` after `npm ci` for App Router boundaries, request handlers, caching, and deployment. |
| [Microsoft Playwright CLI](https://github.com/microsoft/playwright-cli) | Installed as `playwright-cli` 0.1.25 with its skill. Use it at desktop and mobile sizes on the running app. Use the project’s Playwright dependency for repeatable tests. Microsoft documents `npm install -g @playwright/cli@latest` and a local CLI via `npx playwright cli`. |
| [Three.js](https://threejs.org/docs/), [React Three Fiber](https://r3f.docs.pmnd.rs/advanced/scaling-performance), and [Drei](https://drei.docs.pmnd.rs/gizmos/transform-controls) | Use the maintainers’ documentation for coordinate mapping, transform controls, input, sampling, and rendering. Skip game-focused and unverified skill packages. |
| [Awesome Design MD](https://github.com/VoltAgent/awesome-design-md) | Reference collection, no install. Consult Figma, Linear, and Vercel for panel hierarchy and typography. AeroPath has its own visual system. |
| Image-to-Code | Already installed. Skipped for this project because there is no frontend mockup to reproduce. |

From the project root, restore the pinned React guidance using the installed Codex skill-installer. The project keeps downloaded development skills outside Git. Review the pinned source when restoring or changing the revision.

```sh
python ~/.codex/skills/.system/skill-installer/scripts/install-skill-from-github.py \
  --repo vercel-labs/agent-skills --path skills/react-best-practices \
  --name vercel-react-best-practices --ref 18e8440f8e9eebe072fe1617bf19af957e942a97 \
  --dest .agents/skills --method download
```

Use the existing session's installed Taste, Web Design Guidelines, and Playwright skills. If they are missing, inspect the official sources above before restoring. Project-level installs avoid duplicates across accounts.

## Application so far

- Taste Skill and the design references informed the product-first hero, CAD workspace, dense but readable panels, and local typography.
- Vercel's React guidance informed dynamic loading of the viewport, revision-scoped work, versioned local storage, and narrow state subscriptions. Next.js bundled docs informed route boundaries and the server-only AI adapter.
- The Three.js, R3F, and Drei docs informed Y-up conversion, transform controls, camera synchronization, and the canvas fallback.
- Microsoft Playwright CLI checked desktop and mobile layouts, real demo results, and teaching examples. Use the current Web Design Guidelines again during the pending full Studio accessibility review.
