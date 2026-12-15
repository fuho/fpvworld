# Documentation Index

Single map of everything under `docs/`. Follow links for detail. Start here.

Root files: [README.md](../README.md) · [ROADMAP.md](../ROADMAP.md) · [CONTRIBUTING.md](../CONTRIBUTING.md)

Claude Code skills (`.claude/skills/`): `gate-check` · `merge-agent-branch` · `physics-fingerprint` · `verify-sim`

---

## Players — `docs/guide/`

| Doc | What it covers |
|-----|----------------|
| [guide/getting-started.md](guide/getting-started.md) | First launch, controls, arming, flying basics |
| [guide/flight-modes-and-tuning.md](guide/flight-modes-and-tuning.md) | Acro/Angle/Horizon modes, drone selection, PID tuning UI |
| [guide/blackbox-and-filters.md](guide/blackbox-and-filters.md) | Blackbox export, FPV video filter lab |
| [guide/world-and-maps.md](guide/world-and-maps.md) | Environments, map editor, custom track import |

---

## Developers — `docs/dev/`

| Doc | What it covers |
|-----|----------------|
| [dev/architecture.md](dev/architecture.md) | Codebase layout: Rust physics core, WASM bridge, JS/Three.js frontend |
| [dev/dev-loop-and-testing.md](dev/dev-loop-and-testing.md) | Local dev, vitest, cargo, e2e smoke, gate-check skill |
| [dev/physics-internals.md](dev/physics-internals.md) | `realistic.rs` integrator, aero/contact subsystems, tuning constants |
| [dev/betaflight-alignment.md](dev/betaflight-alignment.md) | How rates, filters, and PID stack map to Betaflight source |
| [dev/blackbox-format.md](dev/blackbox-format.md) | `.bbl` frame layout, recorder implementation, field mapping |
| [dev/headless-harness.md](dev/headless-harness.md) | Native Rust headless harness: deterministic runs, autotune, validation goldens |
| [dev/world-assets-and-editors.md](dev/world-assets-and-editors.md) | Procedural world-asset generators, collider pipeline, map-editor internals |

### Code Reference — `docs/dev/reference/`

Adversarially-verified, code-derived reference docs for every major subsystem.

| Doc | What it covers |
|-----|----------------|
| [dev/reference/README.md](dev/reference/README.md) | Index of all reference docs |
| [dev/reference/fc-loop-mixer-esc.md](dev/reference/fc-loop-mixer-esc.md) | Flight-controller loop, mixer, ESC/motor model |
| [dev/reference/imu-filter-noise-chain.md](dev/reference/imu-filter-noise-chain.md) | IMU, gyro-noise model, PT1/biquad filter chain |
| [dev/reference/aerodynamics-and-contact.md](dev/reference/aerodynamics-and-contact.md) | Aero forces: propwash, VRS, ground effect, contact/crash |
| [dev/reference/wasm-js-bridge.md](dev/reference/wasm-js-bridge.md) | Rust→WASM→JS boundary: bindings, shared state, call conventions |
| [dev/reference/input-and-controller-mapping.md](dev/reference/input-and-controller-mapping.md) | Gamepad/keyboard input pipeline, stick mapping, arm/disarm |
| [dev/reference/renderer-and-camera.md](dev/reference/renderer-and-camera.md) | Three.js renderer, camera modes, FPV/SPV/global/cine cycle |
| [dev/reference/race-and-gate-system.md](dev/reference/race-and-gate-system.md) | Race tracker, gate detection, lap timing, leaderboard |
| [dev/reference/map-editor-mapdoc.md](dev/reference/map-editor-mapdoc.md) | Map editor UI, MapDoc format, save/load/export |
| [dev/reference/autotune-and-tuner.md](dev/reference/autotune-and-tuner.md) | Autotune optimizer, headless tuner CLI, PID analyzer |
| [dev/reference/audio-engine.md](dev/reference/audio-engine.md) | Web Audio motor/prop sound synthesis, RPM-keyed filters |
| [dev/reference/fpv-video-link.md](dev/reference/fpv-video-link.md) | FPV video-link simulation: latency, noise, DVR artifacts |
| [dev/reference/replay-blackbox-spectral.md](dev/reference/replay-blackbox-spectral.md) | Blackbox replay, spectral analysis, Goertzel filter diagnostics |
| [dev/reference/drone-builder.md](dev/reference/drone-builder.md) | Drone builder: frame/motor/prop config, profile management |

---

## Research — `docs/research/`

| Doc / Subtree | What it covers |
|---------------|----------------|
| [research/README.md](research/README.md) | Index of the full research corpus |
| [research/drones.md](research/drones.md) | Real-drone reference dossiers: specs, prop data, motor curves |
| [research/audio-references.md](research/audio-references.md) | Audio reference datasets used for motor/prop sound calibration |
| `research/realism-gap/` | Deep-research series: context brief, reports, review, roadmap, epic plans, calibration datasets |
| `research/velocidrone-physics/` | VelociDrone physics comparison archive; extracted claims vs. sim parity analysis |

---

## Autonomous-Loop Operations — `docs/auto-loop/`

| Doc | What it covers |
|-----|----------------|
| [auto-loop/README.md](auto-loop/README.md) | Operations index: entry point for the auto-loop system |

---

## History (cold storage) — `docs/history/`

**Do not resume any of these.** Concluded run logs and sprint specs archived out of live agent memory. Read git for full detail.

| Dir / File | What it was |
|------------|-------------|
| [history/README.md](history/README.md) | Full index of all archived sprint and run records |
