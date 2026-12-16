# FPV Drone Simulator

Browser-based FPV drone simulator with realistic physics, built with
Rust/WASM and Three.js.

## Features

- Betaflight-style flight controller at 1 kHz: BF rate curves (Actual +
  classic), rate PIDs in BF-configurator units, feed-forward, I-term
  relax, airmode, simulated gyro (noise/lag), RC link model with
  rc-smoothing
- Flight modes: Acro, Angle, Horizon (3-pos aux switch or keyboard)
- Blackbox recorder with Betaflight `.bbl` export — logs load in
  [Blackbox Explorer](https://blackbox.betaflight.com)
- Motor electrical model (back-EMF, winding resistance, rotor inertia)
  driven by a sagging LiPo pack; flight ends when the pack is empty
- Procedural motor audio synthesized from per-motor RPM and load
- Procedural island world: fBm terrain with rim mountains and sea, a
  settlement with roads, river, bridges and power lines — and its ~3300
  collision shapes live in the physics, hit by a real contact hull
  (body box + prop rims, with prop damage)
- Sun driven by real solar geometry over São Miguel, Azores: pick date
  and time (Sun & time panel), scrub ±12 h, fly at night; shadows follow
  the drone
- Propwash (descent into own wake), ground effect, prop unloading,
  orientation-dependent drag
- Predicted-trajectory ribbon (Y): forward-sims the engine under held
  sticks — attitude band, chevrons, impact marks
- Eleven presets in `frontend/drones/*.json`, fitted from factory thrust
  tables where available. Edit them live in Tuning and the Configurator,
  reset individual fields, or import and export JSON.
- Nine quads load on keys **1–9**. In **Fly**, click the quad name or use
  the arrows to preview any preset and its slot. ★ Circuit marks earned
  rewards. Launching a new quad fills a free slot first, then reuses the
  highest inactive, untouched stock slot. Fly keeps tuned quads, Builder
  designs and Drone Manager additions. If all slots are protected, free
  one in **Tools → Drone manager**.
- Change sites in Fly to bring the roster, tuning edits and original reset
  values along in the same tab. This uses session storage once per move.
  A normal refresh starts from the defaults. Export your config as JSON
  in the Configurator to keep it for another session.
- Tune profiles: save named PID+rates snapshots per drone and swap
  between them in flight (J to cycle, a TX switch, or the tuning panel);
  persisted per drone and bundled into the config JSON export
- Autotune (menu bar): step-response analysis of the recorder's raw buffer —
  measures rise/overshoot/settling/ringing per axis and suggests PIDF
  gains (analyze → suggest, never a closed loop). Runs on normal flying
  ("Analyze last flight") or on a scripted active test maneuver; the
  suggestion can be applied or saved as a tune. A fit-quality readout
  flags low-confidence runs
- FPV video-link filters (X): digital (720p, sharpening halos, banding,
  macroblock bursts) and analog (480-line CVBS — chroma bleed, snow,
  scanlines, tear bands); rendered at the link's native resolution
- Clean-feed mode (H): hide all HUD/UI except the camera view
- Multiple drones at once (drone manager), turtle mode, god mode, pause
- Audio lab at `/audiolab`: tune the motor-sound synth against blackbox
  replays and reference recordings, MIDI controller support
- Asset library at `/library` (also `/assets`): an orbitable 3D browser
  for every procedural world-asset generator — scale grid + axis triad,
  live size/collider readout, collider-wireframe overlay, and a seed
  re-roll
- Gamepad support with per-axis mapping UI (tested with a Radiomaster
  Pocket over USB); every discrete action is mappable to axes/switches
  or buttons (arm, pause, camera, HUD, filters, panels, drone select...);
  keyboard fallback

## World Studio V2

Open **World Studio V2 ↗** beside **Flying site** in the flight menu, or
visit `/maps/editor?v2`. Choose **New** to set the landform, seed, size
and starting settlements. You can jump between stages at any time.

- Use **Map** for a north-up view at a constant scale. Drag to pan, scroll
  to zoom and click **Map** again to fit the world. **Done** or **Esc**
  leaves the current editing tool.
- Edits autosave in this browser. **Save** (Ctrl/Cmd+S) creates a checkpoint.
  Click the world name for previous versions and pinned worlds. Use **Export
  JSON** to move a recipe to another browser.
- **Test Fly** runs in the editor. Return with **Esc**. Open **Race** to
  set a start pad, fly in the main simulator, or build a timed course.
  After terrain changes, check for flagged gates before launching.

## Controls

| Input | Action |
|---|---|
| Gamepad axes | Throttle / yaw / pitch / roll (map in the controller panel) |
| aux1 (3-pos) | Flight mode: low Angle, mid Horizon, high Acro |
| aux2 (toggle) | Air Mode on/off |
| WASD (left hand) | Throttle (W/S, sticky ramp) + yaw (A/D) — keyboard |
| Arrow keys (right hand) | Pitch (↑/↓) + roll (←/→) — keyboard |
| Space | Arm / disarm |
| R | Reset drone |
| C | Fix drone (recharge LiPo + fit fresh props, stay put) |
| V | Camera (FPV / chase / global orbit / cinematic — cycles all four) |
| F | Toggle fullscreen |
| 1–9 | Select drone |
| N / B | Cycle flight mode / toggle Air Mode (when aux unmapped) |
| J | Cycle saved tunes (named PID+rates profiles, also TX-mappable) |
| P | Pause (also mappable to a TX switch in the controller panel) |
| Y | Toggle predicted-trajectory ribbon (on / off) |
| - | Toggle race-course guide (gate numbers, next-gate highlight, path arrow) |
| = | Toggle optimal racing-line overlay (best line + brake/accel coloring through the race gates) |
| K | Keymap / rebind keys panel |
| U | Turtle mode (flip over after crash) |
| G | God mode (no crashes, battery frozen) |
| H | Hide HUD (clean feed — camera view + hint line only) |
| X | FPV video-link filter (none / digital / analog) |
| M | Master audio mute/unmute |
| L | Download blackbox log (.bbl) |
| Top menu bar | All panels — Tuning, Configurator, Autotune, Drone manager, Sun & time, Blackbox viewer, Settings, Gate editor (each also TX-mappable) |

## Documentation

Full documentation index: [docs/README.md](docs/README.md)

| Topic | Location |
|-------|----------|
| Roadmap — agreed sequencing, what's done and next | [ROADMAP.md](ROADMAP.md) |
| Changelog — per-release notes | [CHANGELOG.md](CHANGELOG.md) |
| Dev loop & testing | [docs/dev/dev-loop-and-testing.md](docs/dev/dev-loop-and-testing.md) |
| Physics internals — FC-loop design + improvement plan | [docs/dev/physics-internals.md](docs/dev/physics-internals.md) |
| Betaflight alignment — formulas, scales, conventions | [docs/dev/betaflight-alignment.md](docs/dev/betaflight-alignment.md) |
| Blackbox — log contents, .bbl format, viewer compatibility | [docs/dev/blackbox-format.md](docs/dev/blackbox-format.md) |
| Drone specs — sourced spec dossiers + factory thrust tables | [docs/research/drones.md](docs/research/drones.md) |
| Audio references — vetted recordings/datasets for motor-sound tuning | [docs/research/audio-references.md](docs/research/audio-references.md) |
| Research archive | [docs/research/](docs/research/) |

## Quick start / setup

### Prerequisites

- Rust (with wasm-pack)
- Node.js (v18+)
- Modern web browser

### Setup

```bash
# Build WASM (output is checked in under rust/pkg)
cd rust
wasm-pack build --target web

# Install frontend dependencies and start the dev server (port 3000)
cd ../frontend
npm install
npm run dev

# One-time: install the pre-commit WASM-staleness guard
cd .. && scripts/install-hooks.sh
```

## Dev loop

```bash
scripts/watch.sh     # while coding: scoped Rust + vitest re-run on save
scripts/gate.sh      # before commit: the full green-gate (vitest + build + e2e,
                     #   plus cargo test + WASM rebuild if Rust changed)
```

`scripts/gate.sh` is the one-command green-gate; `scripts/install-hooks.sh` adds a
pre-commit guard that blocks committing Rust code without a rebuilt `rust/pkg/`.
See [scripts/README.md](scripts/README.md) and
[docs/dev/dev-loop-and-testing.md](docs/dev/dev-loop-and-testing.md) for the
full contract.

### Headless physics harness

The Rust core is native-buildable (no browser) and deterministic. The `autotune`
binary flies scripted step-response maneuvers and optimizes PIDs offline:

```bash
cd rust
cargo run --bin autotune -- ../frontend/drones/nazgul5_v3.json --all-profiles \
  --out tuning-output/nazgul5_v3 --bbl tuning-output/nazgul5_v3
```

`--bbl PATH` writes a Betaflight `.bbl` of the tuned flight, openable in
[Blackbox Explorer](https://blackbox.betaflight.com). See `--help` for all flags.

## Project structure

- `rust/` — physics core (WASM)
  - `physics/realistic.rs` — the integrator: FC loop, modes, forces
  - `physics/aero.rs` — aerodynamic parameters and force logic (propwash,
    VRS, ground effect)
  - `physics/contact.rs` — ground/crash/prop-strike contact logic
  - `pid.rs`, `rates.rs`, `mixer.rs`, `imu.rs`, `filters.rs` — FC pieces
  - `motor.rs`, `battery.rs` — power train
  - `blackbox.rs` — recorder + .bbl encoder
  - `world.rs` — island terrain, launch pad, gates, world colliders
  - `tuner.rs`, `analysis.rs`, `bin/autotune.rs` — headless PID tuner +
    step-response analysis (native, deterministic; `autotune --bbl` exports)
  - `presets/` — test-fixture drone configs (the flyable library is
    `frontend/drones/*.json`; the audio lab also spawns these)
- `frontend/` — JS + Three.js
  - `src/main.js` — game loop (1 kHz accumulator), input push, UI orchestration
  - `src/input.js`, `src/controller-mapping.js` — keyboard/gamepad, mapping UI
  - `src/renderer.js`, `src/fpv-filter.js`, `src/ui.js`,
    `src/telemetry-chart.js`, `src/motor-audio.js`
  - `src/world-layout.js`, `src/world-assets.js` — procedural settlement +
    colliders (`world-assets.js` is a barrel over the category modules in
    `src/assets/`)
  - `src/sun-position.js`, `src/sun-panel.js` — solar geometry, Sun & time
    panel
  - `src/tuning-panel.js`, `src/configurator-panel.js`,
    `src/drone-manager-panel.js`, `src/drone-library.js`
  - `drones/*.json` — the drone library (all drones, incl. the former
    wasm presets), fitted from factory thrust data where published
  - `src/audiolab/` — the `/audiolab` sound-tuning entry (audiolab.html)
  - `src/asset-gallery.js` — the `/library` asset-browser entry (assets.html)
- `docs/` — project documentation ([index](docs/README.md))
- `scripts/` — dev-loop helpers: `gate.sh` (green-gate), `watch.sh`,
  the WASM-staleness pre-commit guard, `install-hooks.sh`
  ([scripts/README.md](scripts/README.md))

## License

MIT
