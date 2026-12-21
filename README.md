# AeroPath AI

AeroPath AI plans and validates routes through editable 3D environments. It models a point moving along straight segments in metres, with operating bounds, an altitude ceiling, a travel budget, and clearance from axis-aligned obstacles.

## Development

Use Node.js 24 and npm. Install dependencies with `npm ci`. Run `npm test` and `npm run typecheck`. The offline test suite uses original fixtures and mocked provider calls.

## CLI

Run `npm run cli -- --help` or `python run.py --help`. Pass a scene JSON, a navigation request, and an output path. Add `--session` to preserve effective constraints and `--log` to select a JSONL trace destination. See the original AeroPath regression scenes in `fixtures/scenes`.

Configure an approved provider with `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, and, for OpenAI-compatible providers, `LLM_API_KEY`. Keep credentials in the process environment. Ollama defaults to a local compatible endpoint and needs no key. Provider calls are mocked during development.

The CLI distinguishes a mathematical proof of infeasibility from bounded search that found no route. Results use version 1.0 and sessions version 1. The CLI preserves the literal minimum-clearance rule at zero. The studio uses a contact-free rule.

[Architecture](ARCHITECTURE.md) · [Progress](PROGRESS.md) · [Handoff](HANDOFF.md) · [Skills](SKILLS.md)
