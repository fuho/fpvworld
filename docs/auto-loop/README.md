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
| [getting-started](../guide/getting-started.md) | Getting Started & Controls |
| [flight-modes-and-tuning](../guide/flight-modes-and-tuning.md) | Flight Modes, Drones & Tuning |
| [blackbox-and-filters](../guide/blackbox-and-filters.md) | Blackbox & FPV Video Filters |
| [world-and-maps](../guide/world-and-maps.md) | World, Maps & Editors |

### Developers
| Doc | Title |
|-----|-------|
| [README.md](../../README.md) | FPV Drone Simulator (project root) |
| [CONTRIBUTING.md](../../CONTRIBUTING.md) | Contributing |
| [ROADMAP.md](../../ROADMAP.md) | Roadmap |
| [architecture.md](../dev/architecture.md) | Architecture Overview |
| [dev-loop-and-testing.md](../dev/dev-loop-and-testing.md) | Dev Loop, Testing & Tooling |
| [physics-internals.md](../dev/physics-internals.md) | Physics Internals |
| [betaflight-alignment.md](../dev/betaflight-alignment.md) | Betaflight Alignment |
| [blackbox-format.md](../dev/blackbox-format.md) | Blackbox Format & Recorder |
| [headless-harness.md](../dev/headless-harness.md) | Headless Physics & Tuning Harness |
| [world-assets-and-editors.md](../dev/world-assets-and-editors.md) | World Assets & Editors (Dev) |

#### Code-Reference docs (`docs/dev/reference/`)
| Doc | Title |
|-----|-------|
| [reference/README.md](../dev/reference/README.md) | Reference Index |
| [reference/fc-loop-mixer-esc.md](../dev/reference/fc-loop-mixer-esc.md) | FC Loop, Mixer & ESC |
| [reference/imu-filter-noise-chain.md](../dev/reference/imu-filter-noise-chain.md) | IMU, Filter & Noise Chain |
| [reference/aerodynamics-and-contact.md](../dev/reference/aerodynamics-and-contact.md) | Aerodynamics & Contact |
| [reference/wasm-js-bridge.md](../dev/reference/wasm-js-bridge.md) | WASM–JS Bridge |
| [reference/input-and-controller-mapping.md](../dev/reference/input-and-controller-mapping.md) | Input & Controller Mapping |
| [reference/renderer-and-camera.md](../dev/reference/renderer-and-camera.md) | Renderer & Camera |
| [reference/race-and-gate-system.md](../dev/reference/race-and-gate-system.md) | Race & Gate System |
| [reference/map-editor-mapdoc.md](../dev/reference/map-editor-mapdoc.md) | Map Editor & MapDoc |
| [reference/autotune-and-tuner.md](../dev/reference/autotune-and-tuner.md) | Autotune & Tuner |
| [reference/audio-engine.md](../dev/reference/audio-engine.md) | Audio Engine |
| [reference/fpv-video-link.md](../dev/reference/fpv-video-link.md) | FPV Video Link |
| [reference/replay-blackbox-spectral.md](../dev/reference/replay-blackbox-spectral.md) | Replay, Blackbox & Spectral |
| [reference/drone-builder.md](../dev/reference/drone-builder.md) | Drone Builder |

### Research
| Doc | Title |
|-----|-------|
| [research/README.md](../research/README.md) | Research Index |
| [research/drones.md](../research/drones.md) | Real-Drone Reference Dossiers |
| [research/audio-references.md](../research/audio-references.md) | Audio Reference Datasets |

### History (cold storage — do not resume)
Concluded run-logs, retros, and sprint ledgers are in **[docs/history/](../history/)**. The
index there (`docs/history/README.md`) maps every file. Closed auto-loop `RUN-*.md` snapshots
migrate there once they are no longer needed for operational continuity.

Analysis and retros from the 2026-06-19 post-run review are archived in
[docs/history/retros/](../history/retros/) (PROCESS-RETRO.md and sub-retros).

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

**Closed run snapshots** (archived to `docs/history/runs/`):

| File | Summary |
|------|---------|
| [RUN-2026-06-20-overnight-feature-asset-waves.md](../history/runs/RUN-2026-06-20-overnight-feature-asset-waves.md) | 8 features + 4 bug fixes + asset polish; 59 commits; 4 relayed CEO instances. |
| [RUN-2026-06-19-feature-waves-b.md](../history/runs/RUN-2026-06-19-feature-waves-b.md) | 7 features shipped to `dev`. |
| [RUN-2026-06-19-race-overhaul.md](../history/runs/RUN-2026-06-19-race-overhaul.md) | Race demo playtest P0/P1 fixes. |
| [RUN-2026-06-18-wide-sprint.md](../history/runs/RUN-2026-06-18-wide-sprint.md) | v0.9.0 code-health run (30 units). |
