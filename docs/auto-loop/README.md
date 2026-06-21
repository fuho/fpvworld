# Autonomous Loop — Operations

Entry point for maintainers. Covers the live loop files, how to trigger/stop it, and where
archived runs and retros live. Standing orders: [CHARTER.md](CHARTER.md). Launch mechanics:
[AUTOPILOT.md](AUTOPILOT.md).

For the full project documentation index see [docs/README.md](../README.md).

---

## Documentation map

### Players
| Doc | Title |
|-----|-------|
| [../../docs/guide/getting-started.md](../guide/getting-started.md) | Getting Started & Controls |
| [../../docs/guide/flight-modes-and-tuning.md](../guide/flight-modes-and-tuning.md) | Flight Modes, Drones & Tuning |
| [../../docs/guide/blackbox-and-filters.md](../guide/blackbox-and-filters.md) | Blackbox & FPV Video Filters |
| [../../docs/guide/world-and-maps.md](../guide/world-and-maps.md) | World, Maps & Editors |

### Developers
| Doc | Title |
|-----|-------|
| [../../README.md](../../README.md) | FPV Drone Simulator (project root) |
| [../../CONTRIBUTING.md](../../CONTRIBUTING.md) | Contributing |
| [../../ROADMAP.md](../../ROADMAP.md) | Roadmap |
| [../../docs/dev/architecture.md](../dev/architecture.md) | Architecture Overview |
| [../../docs/dev/dev-loop-and-testing.md](../dev/dev-loop-and-testing.md) | Dev Loop, Testing & Tooling |
| [../../docs/dev/physics-internals.md](../dev/physics-internals.md) | Physics Internals |
| [../../docs/dev/betaflight-alignment.md](../dev/betaflight-alignment.md) | Betaflight Alignment |
| [../../docs/dev/blackbox-format.md](../dev/blackbox-format.md) | Blackbox Format & Recorder |
| [../../docs/dev/headless-harness.md](../dev/headless-harness.md) | Headless Physics & Tuning Harness |
| [../../docs/dev/world-assets-and-editors.md](../dev/world-assets-and-editors.md) | World Assets & Editors (Dev) |

### Research
| Doc | Title |
|-----|-------|
| [../../docs/research/README.md](../research/README.md) | Research Index |
| [../../docs/research/drones.md](../research/drones.md) | Real-Drone Reference Dossiers |
| [../../docs/research/audio-references.md](../research/audio-references.md) | Audio Reference Datasets |

### History (cold storage — do not resume)
Concluded run-logs, retros, and sprint ledgers are in **[docs/history/](../history/)**. The
index there (`docs/history/README.md`) maps every file. Closed auto-loop `RUN-*.md` snapshots
migrate there once they are no longer needed for operational continuity.

Analysis and retros from the 2026-06-19 post-run review live in
[docs/auto-loop/analysis/](analysis/) (PROCESS-RETRO.md and sub-retros).

---

## Operational files (live loop — keep in place)

| File | Role |
|------|------|
| [CHARTER.md](CHARTER.md) | Standing orders: org structure, gate economics, enforcement, per-wave loop, lease/anti-twin, stop conditions. Supersedes `AUTONOMOUS_LOOP_PROMPT.md`. |
| [AUTOPILOT.md](AUTOPILOT.md) | Launch protocol, heartbeat prompt, stop procedure, token-exhaustion mechanics. |
| [LEDGER.md](LEDGER.md) | Single source of truth for the in-flight run: AUTOPILOT STATE block, open items, constraints, decision log. Reset to idle stub when a run closes. |
| [PRODUCT-BACKLOG.md](PRODUCT-BACKLOG.md) | Live ranked feature proposals. Features only — no tests/refactors/chores. |
| [PRODUCT-AGENT.md](PRODUCT-AGENT.md) | Standing prompt for the Product Agent. |
| [RUST-CANDIDATES.md](RUST-CANDIDATES.md) | Ranked JS→Rust migration candidates. Research-only; every port is an explicit owner decision. |

**Closed run snapshots** (still in `docs/auto-loop/` for operational continuity):

| File | Summary |
|------|---------|
| [RUN-2026-06-20-overnight-feature-asset-waves.md](RUN-2026-06-20-overnight-feature-asset-waves.md) | 8 features + 4 bug fixes + asset polish; 59 commits; 4 relayed CEO instances. |
| [RUN-2026-06-19-feature-waves-b.md](RUN-2026-06-19-feature-waves-b.md) | 7 features shipped to `dev`. |
| [RUN-2026-06-19-race-overhaul.md](RUN-2026-06-19-race-overhaul.md) | Race demo playtest P0/P1 fixes. |
| [RUN-2026-06-18-wide-sprint.md](RUN-2026-06-18-wide-sprint.md) | v0.9.0 code-health run (30 units). |
