# AeroPath AI handoff

The working copy is `~/CODE/aeropath-ai`. Its own Git root and `origin` are configured. See [SKILLS.md](SKILLS.md) for the verified skill setup and restore commands. The intended publication target is `Czar-16/aeropath-ai`. Push the finished, verified branch there. Public application deployment and live provider calls require separate approval.

## Current work

Audit complete. The copied baseline passed 335 offline tests and type checking before rebranding. The sanitized copy retains the CLI and all 335 tests using original fixtures. See [PROGRESS.md](PROGRESS.md).

## Next step

The browser worker and contact-free policy are tested (346 passing). Build the studio around versioned scene state, then integrate the server AI adapter and run browser and production checks.
