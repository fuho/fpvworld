# FPVWorld — FPV Drone Simulator & WorldBuilder

Browser-based **FPV drone simulator** and standalone **deterministic planet generator**, built with Rust/WASM and Three.js.

This repository brings together three connected layers:

- **FPV Drone Simulator** (`rust/` + `frontend/`, port `3000`) — 1 kHz Betaflight-style flight physics, procedural island world with ~3,300 collision shapes, drivable truck mode, Audio Lab (`/audiolab`), Asset Library (`/library`), and **World Studio V2** (`/maps/editor?v2`).
- **WorldBuilder V7.1.0** (`worldbuilder/`, port `4527`) — standalone Rust workspace and Three.js workbook that simulates rocky planets from accretion, volumetric mantle convection, and rotating plate tectonics down to `0.25 m` local terrain, with Observatory capture/replay and deterministic CLI/ZIP export bundles.
- **Living World Research** (`docs/research/living-world/`) — `R1`–`R8` mathematical specs, pure-Rust/WASM prototype (`C3`), and drop-in `planet-living` crate interface for evolving WorldBuilder planets over millennia into infrastructure, settlements, and architecture for the simulator.

## WorldBuilder V7.1.0 (`worldbuilder/`)

WorldBuilder runs independently of the simulator at the repository root. Its Six-Step workbook walks continuously from planetary scale down to a local metre-scale extract:

1. **Planet & tectonics** — star, orbit, rocky-planet origins, volumetric mantle Stokes convection, and rotating plates with two-way mantle coupling.
2. **Weather & rivers** — zonal winds, rainout, seasonal gradients, glaciation, and the refined `k=8` drainage network.
3. **Continental** — watershed evolution from inherited relief through runoff routing, evaporation, and incision.
4. **Regional** — valleys, glacial carving/till repose, coasts, and receiving lakes.
5. **Mesoscale** — channel carving, erosion, and rotatable/resizable local extract placement.
6. **Local extract** — soil, groundwater, biomass, interactive strip preview, full bake, and export bundle (`0.25–5,000 m` spacing, up to 32M pixels).

Key V7.1 capabilities:

- **Shared planetary clock** (default `4.54 Gyr`: `100 Myr` cooling/impacts + `4,440 Myr` crustal transport) plus a `1 Myr` recent climate trajectory (`1,001` samples) and `12` glacial sea-level states.
- **Sub-cell plate-contact tracking** and thermally/stress-coupled rifting, reducing mesh-aligned ridge artifacts.
- **Cubic-tapered lake banks, radial coarse relief & glacial till repose** (`spread_till`) to avoid cliff walls at storage boundaries and converging-glacier spikes.
- **Valley-fitted shared river paths** with movable confluences and block-packed skeletonization for river vector exports.
- **Deterministic BLAKE3 exports** (`worldbuilder-7.1.0` namespace, schema 3 descriptor): `manifest.json`, `elevation.bin`, `soil_hydro.bin`, `masks.bin`, `hydrology_vectors.geojson`, and `sparse_3d_volumes.json`.
- **Observatory** — local SQLite capture, grouping, replay, and pixel-diff comparison of evolving globes and terrain previews (works independently under `npm run dev` / `npm run preview`).

See [worldbuilder/README.md](worldbuilder/README.md) for the full workbook guide, [DECISIONS.md](worldbuilder/DECISIONS.md), [WORLD_CLOCK.md](worldbuilder/WORLD_CLOCK.md), and [VERIFICATION.md](worldbuilder/VERIFICATION.md).

## FPV Drone Simulator Features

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
visit `/maps/editor?v2`. Choose **File → New world** to set the landform,
seed, size and starting settlements. You can jump between stages at any time.
The [map creation plan and precision audit](docs/research/map-editor-v2/06-map-creation.md)
shows the decisions at each stage and how zoom, terrain spacing and paint
resolution affect the result.

- Enter dimensions in metres in **New world** or **Terrain → Resize**.
  **Auto** picks a grid spacing for the requested area. The preview shows
  the final dimensions, spacing, estimated memory and any rounding needed
  to fit whole cells. A finer grid preserves more detail for roads and lots.
  Large worlds use lower paint resolution to keep texture memory bounded.
- Choose **Help** to search the reference, or hover a label and use **?**
  for a short explanation. **Learn more** opens that setting directly.
  The title bar on each panel lets you dock left, dock right or float it.
- In **Terrain → Shape**, change Basin north and Basin east offset to move
  the depression. Its default center is 162 m north of the terrain origin
  and follows the valley bend. The sill stays fixed. Depth lowers the bed,
  while drainage determines how much water remains.
- In **Towns**, adjust Site count, Settlement seed and Site density. Zero
  seed ranks suitable sites without extra randomness. A higher density
  allows smaller separations. Select a pin to edit a town, then lock it
  before choosing **Suggest sites** to regenerate the other centers.
  Choose **Inter-town roads** for the connection class. Diagnostics lists
  disconnected networks and flags sharp turns or grades on difficult terrain.
- **Fly in main sim** saves a checkpoint and opens the full simulator in
  a new tab with your usual controller and physics. Free flight works
  without gates. Use **Race** to set the start pad or create a timed
  course, then choose **Send to Race**. **Flight → Assisted preview** stays
  in the editor and uses keyboard input with ground-following assistance.
- In the main simulator, choose **Bring truck to drone** or press
  **Shift+Tab** while flying. The truck looks for a drivable road approach
  outside the camera view, then tries open ground. If it cannot drive into
  view it can park nearby. **Tab** switches to driving.
- Pause while dragging a generation slider for a preview of that stage.
  A longer pause fills in the remaining landscape. Release over the slider
  to apply one edit. Release outside it or press **Esc** to discard.
- Use analysis layers and the grid for inspection. The object icons change
  which features the recipe includes. Disabling Water skips erosion, and
  disabling Roads removes generated towns. **Terrain only** changes all
  feature switches. Use Undo to restore the previous selection.
  **Diagnostics** opens stage reports, flight checks and performance data.
- **Map** fits the world north up. Left drag grabs terrain and wheel zoom
  follows the pointer. Middle drag orbits the picked point in perspective
  or rotates the plan in Map. Choose **View → Navigation** to switch between
  Maps, Blender, CAD and Trackpad. On touchscreens pinch to zoom and drag
  with two fingers to pan while navigating.
  **Aerial** gives an angled overview. **Launch** looks down the pad
  heading. **Bridge**, **Grove** and **Tunnel** visit generated features
  when available. **Done** or **Esc** leaves the current editing tool.
- Edits autosave in this browser. **Save** (Ctrl/Cmd+S) creates a checkpoint.
  **Projects** opens saved worlds, pins and history. Use **File → Export JSON**
  and **File → Import recipe** to move a recipe between browsers or ports.

## Living World Research (`docs/research/living-world/`)

The [Living World research program](docs/research/living-world/README.md) specifies how to evolve abiotic WorldBuilder planets over millennia into materials, biomes, polities, trade networks, roads, bridges, settlements, and architecture (`R1`–`R8`, all toy-validated at `C3` with bit-exact native ↔ WASM BLAKE3 parity). See the drop-in [`planet-living` crate interface spec](docs/research/living-world/PLANET-LIVING-CRATE-SPEC.md) and the [Phase 10 whole-system audit](docs/research/living-world/reports/phase10-system-audit-and-v71-interface.md) for the WorldBuilder V7.1 integration contract and `MapDoc` v2 handoff.

## Controls (FPV Simulator)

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

## Quick start / setup

### FPV Drone Simulator

Prerequisites: Rust (with `wasm-pack`), Node.js (v18+), and a modern web browser.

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

### WorldBuilder V7.1.0

Prerequisites: Node.js with built-in `node:sqlite` enabled (tested on Node.js 26), `npm`, Rust (`rustup`), Bash, and a WebGL 2 browser.

```bash
cd worldbuilder

# One-time Rust toolchain setup
rustup target add wasm32-unknown-unknown
rustup component add rust-src
cargo install wasm-bindgen-cli --version 0.2.122 --locked

# Install dependencies and start the dev server (http://127.0.0.1:4527/)
npm ci
npm run dev
```

- Run `npm run wasm` after Rust edits and reload the page.
- `npm run build` builds both single-threaded and threaded WASM variants, type-checks the workbook, and writes `dist/`; `npm run preview` serves it on port `4528`.
- The worker uses up to six threads under cross-origin isolation (COOP/COEP headers). Open `http://127.0.0.1:4527/?single` to force the single-threaded module.
- Export directly from the native CLI:

```bash
cargo run --release -p planet-cli -- examples/check.json map-out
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

## Documentation

Full documentation index: [docs/README.md](docs/README.md)

| Topic | Location |
|-------|----------|
| WorldBuilder V7.1.0 — guide, examples, Observatory & export format | [worldbuilder/README.md](worldbuilder/README.md) |
| WorldBuilder decisions & model limits | [worldbuilder/DECISIONS.md](worldbuilder/DECISIONS.md) |
| WorldBuilder shared planetary clock | [worldbuilder/WORLD_CLOCK.md](worldbuilder/WORLD_CLOCK.md) |
| WorldBuilder verification record | [worldbuilder/VERIFICATION.md](worldbuilder/VERIFICATION.md) |
| Living World research index (`R1`–`R8`) | [docs/research/living-world/README.md](docs/research/living-world/README.md) |
| Living World `planet-living` crate interface spec | [docs/research/living-world/PLANET-LIVING-CRATE-SPEC.md](docs/research/living-world/PLANET-LIVING-CRATE-SPEC.md) |
| Roadmap — agreed sequencing, what's done and next | [ROADMAP.md](ROADMAP.md) |
| Changelog — per-release notes | [CHANGELOG.md](CHANGELOG.md) |
| Dev loop & testing | [docs/dev/dev-loop-and-testing.md](docs/dev/dev-loop-and-testing.md) |
| Physics internals — FC-loop design + improvement plan | [docs/dev/physics-internals.md](docs/dev/physics-internals.md) |
| Betaflight alignment — formulas, scales, conventions | [docs/dev/betaflight-alignment.md](docs/dev/betaflight-alignment.md) |
| Blackbox — log contents, .bbl format, viewer compatibility | [docs/dev/blackbox-format.md](docs/dev/blackbox-format.md) |
| Drone specs — sourced spec dossiers + factory thrust tables | [docs/research/drones.md](docs/research/drones.md) |
| Audio references — vetted recordings/datasets for motor-sound tuning | [docs/research/audio-references.md](docs/research/audio-references.md) |
| Research archive | [docs/research/](docs/research/) |

## Project structure

- `rust/` — FPV simulator physics core (WASM)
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
- `frontend/` — FPV simulator JS + Three.js
  - `src/main.js` — game loop (1 kHz accumulator), input push, UI orchestration
  - `src/input.js`, `src/controller-mapping.js` — keyboard/gamepad, mapping UI
  - `src/renderer.js`, `src/fpv-filter.js`, `src/ui.js`,
    `src/telemetry-chart.js`, `src/motor-audio.js`
  - `src/world-layout.js`, `src/world-assets.js` — procedural settlement +
    colliders (`world-assets.js` is a barrel over the category modules in
    `src/assets/`)
  - `src/maps-editor/` — World Studio V2 map editor
  - `src/sun-position.js`, `src/sun-panel.js` — solar geometry, Sun & time
    panel
  - `src/tuning-panel.js`, `src/configurator-panel.js`,
    `src/drone-manager-panel.js`, `src/drone-library.js`
  - `drones/*.json` — the drone library (all drones, incl. the former
    wasm presets), fitted from factory thrust data where published
  - `src/audiolab/` — the `/audiolab` sound-tuning entry (audiolab.html)
  - `src/asset-gallery.js` — the `/library` asset-browser entry (assets.html)
- `worldbuilder/` — standalone WorldBuilder V7.1.0 planet generator (Rust/WASM + Three.js)
  - `crates/` — `math`, `topology`, `core`, `solvers`, `export`, `cli`, `wasm`
  - `src/` — Three.js workbook UI, worker, globe/terrain views, Observatory client
  - `examples/` — controlled world descriptors (`river.json`, `bare-river.json`, `tilted-river.json`, `long-history.json`, etc.)
  - `tests/` — Playwright and regression suites
  - `observatory/` — local Observatory API & CLI tooling
- `docs/` — project documentation ([index](docs/README.md)), including [Living World research](docs/research/living-world/README.md)
- `scripts/` — dev-loop helpers: `gate.sh` (green-gate), `watch.sh`,
  the WASM-staleness pre-commit guard, `install-hooks.sh`
  ([scripts/README.md](scripts/README.md))

## License

MIT
