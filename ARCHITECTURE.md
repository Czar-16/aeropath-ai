# AeroPath AI architecture

The geometry engine measures distance continuously along each straight segment. A bounded 3D grid search proposes candidates. Validation, pairwise distinctness, and ranking select up to three routes. Feasibility checks produce evidence for sufficient mathematical proofs, while an exhausted search reports a budget shortfall.

The CLI runs this engine through the native tool-calling agent, writes a validated JSON result and JSONL log, and can restore an atomic file session. The web studio will run manual planning in a browser worker and AI planning in an isolated server worker.

See [SKILLS.md](SKILLS.md) for development guidance and [HANDOFF.md](HANDOFF.md) for current state.

## Web engine

A browser worker accepts a versioned scene snapshot. Both preference runs use the existing feasibility check, twelve strategies, validation, pairwise distinctness, and candidate ranking. A returned plan contains verified routes, proof or budget evidence, structured events, and sampled A* expansions. The studio's contact policy uses the same continuous distance measurement as the CLI.
