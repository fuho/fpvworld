# Project history archive

Cold storage for **concluded** runs/sprints. Originally agent-memory files; archived here once a run closes so they stop loading into live recall but remain fully retrievable. The agent's `MEMORY.md` index points here — that's the daily-read breadcrumb. Don't resume any of these; they're done.

---

## Archived run-logs & retros

| File | What it is | Outcome |
|------|------------|---------|
| `2026-sprint-loop-ledger.md` | Sprint loop ledger + map-editor rebuild narrative | 36 features shipped as **v0.8.0**. Concluded 2026-06-18. |
| `2026-06-13-parallel-sprint-fleet.md` | 18-team parallel sprint | Wind/drones/tests merged to dev. |
| `2026-06-14-parallel-sprint.md` | 6-team token-window sprint | ESC/race/validation/audio/world/UX merged to dev. |
| `2026-06-18-integration-plan.md` | Plan to merge 6-wave `integration` branch into dev/master | DONE 2026-06-18. |

Active run-logs still in their live home:

| Path | What it is |
|------|------------|
| `../auto-loop/LEDGER.md` | Most recent run + closure |
| `../auto-loop/RUN-2026-06-18-wide-sprint.md` | v0.9.0 code-health run |
| `../auto-loop/RUN-2026-06-19-feature-waves-b.md` | Feature-waves-b run |
| `../auto-loop/RUN-2026-06-19-race-overhaul.md` | Race-overhaul run |
| `../auto-loop/RUN-2026-06-20-overnight-feature-asset-waves.md` | Overnight feature+asset waves |
| `../auto-loop/analysis/` | Process retros + test audits |
| `../playtest/race-demo-punchlist-2026-06-19.md` | Race demo playtest punch list |
| `../audit/control-loop-mah-audit-2026-06-17.md` | MAH control-loop audit |
| `../sprint/` | 37 per-feature specs from the v0.8.0 sprint |

---

## Documentation map

All docs live under `docs/`. Links are relative from this file (`docs/history/`).

### Players

| Doc | Description |
|-----|-------------|
| `../../README.md` | FPV Drone Simulator — project overview + quick-start |
| `../guide/getting-started.md` | Getting Started & Controls |
| `../guide/flight-modes-and-tuning.md` | Flight Modes, Drones & Tuning |
| `../guide/blackbox-and-filters.md` | Blackbox & FPV Video Filters |
| `../guide/world-and-maps.md` | World, Maps & Editors |

### Developers

| Doc | Description |
|-----|-------------|
| `../../CONTRIBUTING.md` | Contributing guide |
| `../../ROADMAP.md` | Roadmap |
| `../README.md` | Documentation index |
| `../dev/architecture.md` | Architecture Overview |
| `../dev/dev-loop-and-testing.md` | Dev Loop, Testing & Tooling |
| `../dev/physics-internals.md` | Physics Internals |
| `../dev/betaflight-alignment.md` | Betaflight Alignment |
| `../dev/blackbox-format.md` | Blackbox Format & Recorder |
| `../dev/headless-harness.md` | Headless Physics & Tuning Harness |
| `../dev/world-assets-and-editors.md` | World Assets & Editors |

**Code-reference subsystem docs** (`docs/dev/reference/`):

| Doc | Description |
|-----|-------------|
| `../dev/reference/README.md` | Reference docs index |
| `../dev/reference/fc-loop-mixer-esc.md` | Flight-Controller Loop: PID → Mixer → ESC → Motor |
| `../dev/reference/imu-filter-noise-chain.md` | Sensor & Filter Chain: IMU, Gyro Noise, LPFs, Attitude Estimator |
| `../dev/reference/aerodynamics-and-contact.md` | Aerodynamics and Ground Contact Resolution |
| `../dev/reference/wasm-js-bridge.md` | The WASM ↔ JS Boundary |
| `../dev/reference/input-and-controller-mapping.md` | Input Pipeline: Gamepad/Keyboard, Role Mapping, and Actions |
| `../dev/reference/renderer-and-camera.md` | Renderer, Cameras, Shadows, and Post-FX |
| `../dev/reference/fpv-video-link.md` | FPV Video-Link Simulation: Signal, Filters, and Glitch VFX |
| `../dev/reference/race-and-gate-system.md` | Race, Gates, Splits, Countdown, and Ghosts |
| `../dev/reference/map-editor-mapdoc.md` | Map Editor and the MapDoc Format |
| `../dev/reference/audio-engine.md` | Audio Engines: Motor Synth, Wind, Doppler, and the Master Gate |
| `../dev/reference/drone-builder.md` | Drone Builder: Parts, Assembly, and Compile-to-Config |
| `../dev/reference/autotune-and-tuner.md` | Tuning Tools: JS Autotune Analyzer and the Rust Headless Tuner |
| `../dev/reference/replay-blackbox-spectral.md` | Flight Recording: Replay, Blackbox Export, and Spectral Analysis |

### Research

| Doc | Description |
|-----|-------------|
| `../research/README.md` | Research index |
| `../research/drones.md` | Real-Drone Reference Dossiers |
| `../research/audio-references.md` | Audio Reference Datasets |

### Maintainer / Autonomous loop

| Doc | Description |
|-----|-------------|
| `../auto-loop/README.md` | Autonomous Loop — Operations |
| `../auto-loop/AUTOPILOT.md` | Autopilot trigger + playbook |
| `../auto-loop/CHARTER.md` | Agent org charter |
| `../history/` | Archived run-logs, retros, sprint specs, playtest punch lists, audits |
| `../research/` | Research corpus (drone dossiers, audio refs, velocidrone archive) |
