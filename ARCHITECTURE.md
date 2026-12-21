# AeroPath AI architecture

The geometry engine measures distance continuously along each straight segment. A bounded 3D grid search proposes candidates. Validation, pairwise distinctness, and ranking select up to three routes. Feasibility checks produce evidence for sufficient mathematical proofs, while an exhausted search reports a budget shortfall.

The CLI runs this engine through the native tool-calling agent, writes a validated JSON result and JSONL log, and can restore an atomic file session. The web studio will run manual planning in a browser worker and AI planning in an isolated server worker.

See [SKILLS.md](SKILLS.md) for development guidance and [HANDOFF.md](HANDOFF.md) for current state.

## Web engine

A browser worker accepts a versioned scene snapshot. Both preference runs use the existing feasibility check, twelve strategies, validation, pairwise distinctness, and candidate ranking. A returned plan contains verified routes, proof or budget evidence, structured events, and sampled A* expansions. The studio's contact policy uses the same continuous distance measurement as the CLI.

## Runtime boundaries

The App Router serves the landing page, studio, lessons, and architecture. Webpack bundles browser-worker entry points. React and Zustand manage rendering and scene state. Geometry and routing stay in TypeScript engine modules. Manual planning needs no provider or API route. The viewport dynamically loads Three.js, translates coordinates for rendering and edits, and provides a 2D fallback.

The AI endpoint is disabled by default. For enabled hosts, its Node worker uses the shared planner and native tool calling with server environment settings. Per-process request limits, a total deadline, and provider retry limits bound work. Route validation, proof checks, and ranking remain deterministic. Web traces omit provider response bodies, raw prompts, tool arguments, and credentials. The browser applies accepted AI changes only against the revision that originated the request.

The studio persists versioned scenes and custom waypoints locally. It re-runs route calculations after restoring a scene. The CLI persists effective constraints in versioned atomically written files. See [HANDOFF.md](HANDOFF.md) for runtime settings and verification.
