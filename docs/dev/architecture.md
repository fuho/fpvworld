# Architecture Overview

> Audience: developer onboarding or returning contributor.
> For the green-gate contract see [`scripts/README.md`](../../scripts/README.md) and [`dev-loop-and-testing.md`](dev-loop-and-testing.md).

---

## High-level

```
┌─────────────────────────────────────────────────────────┐
│  Browser                                                 │
│                                                          │
│  ┌─────────────────────────┐   ┌──────────────────────┐ │
│  │  Three.js frontend      │   │  Rust/WASM core      │ │
│  │  (frontend/src/)        │◄──┤  (rust/src/ → pkg/)  │ │
│  │                         │   │                      │ │
│  │  game loop (main.js)    │──►│  WasmSimulation      │ │
│  │  input / panels / HUD   │   │  1 kHz physics       │ │
│  │  renderer / audio       │   │  FC + motors + world │ │
│  └─────────────────────────┘   └──────────────────────┘ │
└─────────────────────────────────────────────────────────┘

     headless / native path
     cargo run --bin autotune   (no WASM, deterministic)
```

**Rust/WASM physics core** — compiled with `wasm-pack` into `rust/pkg/` (checked
in). The JS side loads it via `@wasm/fpv_physics.js` (aliased in
`vite.config.js`). The core is also fully native-buildable for offline tuning and
deterministic replay.

**Three.js frontend** — Vite dev server on port 3000. Drives the WASM core at a
fixed 1 kHz accumulator: each `requestAnimationFrame` callback advances a
`while (accumulator >= PHYSICS_DT)` loop calling `sim.step(PHYSICS_DT)`.

**WASM boundary** — `rust/src/lib.rs` re-exports all public modules, declares
`WasmSimulation` (the `#[wasm_bindgen]` struct wrapping `Simulation`), and
`parse_blackbox`. The JS wrapper is `frontend/src/wasm-bridge.js`, which imports
`WasmSimulation` and exposes a thin `sim` object to the rest of the frontend.

Key crossing-point functions (all on `WasmSimulation`):

| JS call | Effect |
|---|---|
| `new WasmSimulation()` | create world + empty sim |
| `add_drone_from_json(json)` | spawn a drone from a `DroneConfig` JSON |
| `set_controller_input(id, throttle, yaw, pitch, roll, armed, aux1, aux2)` | push RC frame from gamepad/keyboard |
| `step(dt)` | advance physics one sub-step (1 ms) |
| `get_drone_state(id)` | read back position, attitude, battery, etc. |
| `set_world_colliders(json)` | load procedural asset collision shapes |
| `set_terrain_from_json(json)` | load heightfield from `TerrainSpec` |
| `set_gates(json)` | update race gate positions/orientations |
| `export_blackbox(id)` | get `.bbl` bytes for download |
| `predict_trajectory(id, horizon_s, dt, stride)` | forward-sim N seconds, return ribbon points |

---

## Rust module map

Root: `rust/src/`

### Physics subsystem — `physics/`

| File | Content |
|---|---|
| `physics/mod.rs` | `PhysicsEngine` trait; sub-module declarations (`aero`, `contact`, `realistic`) |
| `physics/realistic.rs` | Main engine: FC loop (1 kHz BF-style), flight modes (Acro/Angle/Horizon), force accumulation, integrator; owns the remaining 10 FC/damping/wind consts |
| `physics/aero.rs` | `AeroParams` struct (18 hub-force/TL/propwash/VRS calibration params); propwash PT1 cutoff + seed consts, `update_propwash`, `compute_vrs_mean_factor`, `ground_effect_boost`; 10 aero unit tests |
| `physics/contact.rs` | 12 ground/crash/prop-strike constants + `apply_ground_contact` logic |
| `physics/test_support.rs` | Shared `airborne()` / `input_with()` test helpers (cfg(test) only) |

### Flight controller pieces

| File | Content |
|---|---|
| `pid.rs` | PID controller in BF-configurator units |
| `rates.rs` | BF rate curves — Actual + classic modes |
| `mixer.rs` | Motor mixing |
| `imu.rs` | Simulated gyro (RPM-keyed noise, frame resonance, lag) |
| `filters.rs` | RC-smoothing, gyro filters |

### Power train

| File | Content |
|---|---|
| `motor.rs` | Back-EMF electrical model, winding resistance, rotor inertia |
| `esc.rs` | ESC model |
| `battery.rs` | Sagging LiPo pack; flight ends on pack empty |

### World & sensors

| File | Content |
|---|---|
| `world.rs` | Island terrain (fBm + rim mountains + sea), launch pad, race gates, river segments; `Terrain` heightfield, `Gate` list |
| `colliders.rs` | `ColliderShape` / `ColliderSet` — static world collision shapes (body box + prop rims) |
| `blackbox.rs` | 1 kHz flight recorder; `.bbl` (Betaflight binary log) encoder |
| `imu.rs` | Simulated gyro signal (see above) |
| `wind.rs` | Steady wind + turbulence + gust model |
| `noise.rs` | Shared noise utilities |

### Controllers & simulation harness

| File | Content |
|---|---|
| `controller.rs` | `ControllerInput` struct; `Controller` bindings |
| `drone.rs` | `Drone` entity (wraps a `PhysicsEngine`); `DroneState`, `DroneConfig` |
| `config.rs` | `DroneConfig` JSON schema (deserialized from `frontend/drones/*.json`) |
| `simulation.rs` | `Simulation` — owns the `World`, all drones, all controllers; drives the `step` loop and collision passes; exposes `WasmSimulation` via `lib.rs` |
| `attitude.rs` | Attitude representation helpers |

### Headless tuner

| File | Content |
|---|---|
| `tuner.rs` | Headless PID tuner loop (native, deterministic) |
| `analysis.rs` | Step-response analysis: rise/overshoot/settling/ringing per axis; PIDF suggestion |
| `bin/autotune.rs` | CLI binary — flies scripted maneuvers, optimizes PIDs offline, exports `.bbl` |
| `presets/` | Test-fixture drone configs (flyable library lives in `frontend/drones/*.json`) |

---

## Frontend module map

Root: `frontend/src/`

### Game loop & core

| File | Content |
|---|---|
| `main.js` | Entry point: 1 kHz accumulator, input push, UI orchestration, panel registration |
| `wasm-bridge.js` | Loads `WasmSimulation`; exposes `sim` to the rest of the app |
| `input.js` | Keyboard and gamepad polling |
| `controller-mapping.js` | Per-axis/switch mapping, mapping UI |

### Rendering

| File | Content |
|---|---|
| `renderer.js` | Three.js scene, cameras (`fpv` / `spv` / `global` / `cine`), shadow setup |
| `fpv-filter.js` | FPV video-link filter pipeline (digital 720p + analog CVBS, rendered at link-native resolution) |
| `post-fx.js` | Post-processing pass chain |
| `sky.js` | Sky / atmosphere |
| `world-materials.js` | Shared terrain and object materials |

### World & layout

| File | Content |
|---|---|
| `world-layout.js` | Procedural settlement: roads, river, bridges, power lines, launch pad; pushes colliders via `set_world_colliders` |
| `world-assets.js` | Barrel over `src/assets/` category modules |
| `src/assets/` | Category generators: `island.js`, `nature.js`, `structures.js`, `props.js`, `race.js`, `freestyle.js`, `infrastructure.js`, `verticality.js`, `dressing.js`, `bando.js`; shared kit: `_kit.js` |
| `world-layout-math.js`, `world-layout-helpers.js` | Geometry helpers split out for testability |
| `rivers.js` | River spline geometry |
| `sun-position.js`, `sun-panel.js` | Real solar geometry over São Miguel, Azores; K panel (date/time scrub) |
| `weather.js` | Wind + weather state |

### HUD & panels

| File | Content |
|---|---|
| `ui.js` | Core HUD elements |
| `osd.js` | On-screen display (battery, flight mode, arm state) |
| `menu-bar.js` | Top menu bar; opens panels |
| `tuning-panel.js` | Live PID + rate edit, per-field reset, JSON import/export |
| `configurator-panel.js` | Full drone configurator with auto-apply |
| `drone-manager-panel.js` | Spawn / remove drones; select active |
| `drone-library.js` | Drone selector UI backed by `frontend/drones/*.json` |
| `autotune-panel.js`, `autotune-runner.js` | Step-response autotune UI; drives `analysis.rs` result suggestions |
| `blackbox-viewer.js` | In-browser `.bbl` viewer |
| `sun-panel.js` | Sun & weather panel |
| `settings-panel.js` | App-level settings |
| `gate-editor.js` | In-flight gate editor (race course) |
| `telemetry-chart.js` | Live telemetry strip chart |

### Race & modes

| File | Content |
|---|---|
| `race.js`, `race-modes.js` | Race session, start/finish, penalties |
| `race-hud.js` | Race HUD (sector splits, delta, gate count); `computeGhostDeltaMs` ghost-delta ticker |
| `racing-line.js` | Optimal racing-line overlay |
| `ghost.js` | Ghost replay, `GhostController` (game-loop shell), `RivalGhostController` (rival ghost battles) |
| `leaderboard.js`, `spec-class.js` | Leaderboard, spec-class filtering |
| `course-store.js`, `course-picker.js` | Saved course management |
| `campaign.js`, `campaign-screen.js` | Campaign mode |
| `pursuit.js` | Pursuit / elimination mode |
| `training.js`, `training-session.js` | Training drills, medals |
| `freestyle-mode.js`, `freestyle-score.js` | Freestyle scoring |

### Audio

| File | Content |
|---|---|
| `motor-audio.js` | Procedural motor sound synthesised from per-motor RPM + load |
| `audio-master.js`, `audio-mixer.js` | Master bus, mixing |
| `ambient-audio.js` | Wind, environment audio |
| `collision-audio.js` | Crash / impact sounds |
| `doppler.js` | Doppler pitch shift |
| `wind-audio.js` | Wind audio model |

### Entry-point sub-apps

| Directory / File | URL | HTML file |
|---|---|---|
| `src/audiolab/` | `/audiolab` | `frontend/audiolab.html` |
| `src/filterlab/` | `/filterlab` | `frontend/filterlab.html` |
| `src/asset-gallery.js` | `/library` or `/assets` | `frontend/assets.html` |
| `src/maps-editor/` | `/maps/editor` | `frontend/maps/editor.html` |
| `src/builder/` | `/builder` | `frontend/builder.html` |

---

## Map-editor & builder interface contract

> The following section is preserved verbatim from
> `frontend/src/WORLD-EDITORS-INTERFACE.md`, which is a **frozen contract**.
> Do not edit either file without coordinating with the map-editor team,
> the builder team, and the Rust agent.

---

### Page Paths

| Page              | File                            | URL             |
|-------------------|---------------------------------|-----------------|
| Map Editor        | `frontend/maps/editor.html`     | `/maps/editor`  |
| 3D Object Builder | `frontend/builder.html`         | `/builder`      |

Both rewrites are registered in `frontend/vite.config.js` by the spine agent and are FROZEN.

---

### Folder Ownership

```
frontend/src/
  maps-editor/     ← MAP EDITOR TEAM owns this directory
    main.js        (bootstrap — extend, do not replace)
    map-doc.js     (MapDoc model — frozen API)
    map-doc.test.js
    [+ team additions]

  builder/         ← BUILDER TEAM owns this directory
    main.js        (bootstrap — extend, do not replace)
    [+ team additions]

  edit-core/       ← SPINE owns; NEITHER TEAM edits this
    edit-core.js   (shared primitives — frozen API)
    edit-core.test.js

frontend/maps/     ← MAP EDITOR TEAM (the html file)
frontend/builder.html ← BUILDER TEAM (the html file)
frontend/vite.config.js ← SPINE ONLY — no team edits
```

**Rule**: neither team edits `vite.config.js` again (routing and inputs are frozen).
Neither team forks `edit-core/`; file issues if a new primitive is needed.

---

### MapDoc Shape (LOCKED — feature/editor-datamodel)

Produced by `createMap(opts)` in `src/maps-editor/map-doc.js`.

```js
{
  name:          string,         // display name

  origin: {                      // geo / local-frame origin metadata
    lat:   number | null,        // WGS-84 latitude, degrees (null = unknown)
    lon:   number | null,        // WGS-84 longitude, degrees (null = unknown)
    alt_m: number,               // altitude above MSL, metres (default 0)
    x_m:   number,               // local easting offset, metres (default 0)
    y_m:   number,               // local northing offset, metres (default 0)
  },

  width_m:       number,         // map width in metres (X / east axis)
  height_m:      number,         // map depth in metres (Z / north axis)
  spacing_m:     number,         // metres between heightfield samples
  cols:          number,         // grid columns: Math.round(width_m/spacing_m)+1
  rows:          number,         // grid rows:    Math.round(height_m/spacing_m)+1

  heights:       Float32Array,   // [cols × rows], row-major, metre altitudes
                                 // idx(doc, col, row) = row * cols + col
                                 // centred at world origin — row 0 = north (pos-Z),
                                 // col 0 = west (neg-X); matches Rust Terrain layout
  zones:         Uint8Array,     // same length as heights; ZONE enum values (see below)
  water_level_m: number,         // water plane altitude
  objects:       Array<{         // world objects
    generator: string,           // asset generator id (e.g. "tree", "rock")
    seed:      number,
    params:    Object,
    x: number, y: number, z: number,  // world position
    yaw:   number,               // rotation about Y axis (radians)
    scale: number,               // uniform scale factor
  }>,
}
```

#### Derivation rules
```
cols = Math.round(width_m  / spacing_m) + 1
rows = Math.round(height_m / spacing_m) + 1
idx(doc, col, row) = row * cols + col
```

The default `createMap()` call produces a **square** 512×512 m map with 2 m spacing
(cols = rows = 257) — backward-compatible with all existing tests.

#### ZONE enum

```js
export const ZONE = {
  GRASS:  0,
  SAND:   1,
  WATER:  2,
  GRAVEL: 3,
  ROCKS:  4,
};
```

#### MapDoc API (all functions in map-doc.js)

```js
createMap(opts?)                 → MapDoc
idx(doc, col, row)               → number         // flat index: row*cols+col
getHeight(doc, col, row)         → number
setHeight(doc, col, row, value)
getZone(doc, col, row)           → number
setZone(doc, col, row, zone)
addObject(doc, obj)              → index
removeObject(doc, index)
updateObject(doc, index, patch)
toJSON(doc)                      → plain object (typed arrays → Array, version=2)
fromJSON(raw)                    → MapDoc          // auto-migrates v1 square docs
saveLocal(doc, key?)
loadLocal(key)                   → MapDoc | null
toFile(doc, filename?)           → triggers browser download
fromFile(file)                   → Promise<MapDoc>
toTerrainSpec(doc)               → TerrainSpec    // see below
```

#### Backward compatibility

`fromJSON` detects **version-1 documents** (those with `size_m`/`samples`, no `width_m`) and
automatically migrates them: `width_m = height_m = size_m`, `cols = rows = samples`,
default origin (all-zero, lat/lon null).

---

### TerrainSpec — Rust Handoff Contract (LOCKED)

`toTerrainSpec(doc)` produces this shape, which the Rust function
`set_terrain_from_json` must accept:

```json
{
  "width_m":       512,
  "height_m":      512,
  "spacing_m":     2,
  "cols":          257,
  "rows":          257,
  "heights":       [0.0, 0.0, ...],
  "water_level_m": 0.0,
  "origin": {
    "lat":   null,
    "lon":   null,
    "alt_m": 0,
    "x_m":   0,
    "y_m":   0
  },
  "lakes":         [],
  "rivers":        []
}
```

Fields:
- `width_m`         — total map width in metres (X / east axis)
- `height_m`        — total map depth in metres (Z / north axis)
- `spacing_m`       — metres between adjacent grid samples
- `cols`            — number of grid points along X; idx formula: iy * cols + ix
- `rows`            — number of grid points along Z
- `heights`         — `cols * rows` float values, row-major, metre altitudes
- `water_level_m`   — altitude of the water plane
- `origin`          — geo/local-frame metadata (physics ignores lat/lon; stores for export)
- `lakes`           — reserved for future lake polygons; always `[]` from this version
- `rivers`          — reserved for future river splines; always `[]` from this version

The Rust fn signature (mirrors `set_world_colliders` at `rust/src/simulation.rs`):

```rust
#[wasm_bindgen]
pub fn set_terrain_from_json(&mut self, spec_json: &str) -> Result<(), JsValue>
```

---

### edit-core Public API

Module: `frontend/src/edit-core/edit-core.js`

```js
// Camera rig (wraps THREE OrbitControls)
createOrbitRig(camera, domElement, opts?)
  → { controls: OrbitControls, update: () => void, dispose: () => void }

  opts:
    target?:        THREE.Vector3   (default origin)
    minDistance?:   number          (default 1)
    maxDistance?:   number          (default 2000)
    maxPolarAngle?: number          (default Math.PI/2)


// Raycast pick helper
pick(eventOrNdc, camera, objects, raycaster?)
  → THREE.Intersection | null

  eventOrNdc: MouseEvent with clientX/Y, OR plain { x, y } NDC coords
  raycaster:  optional THREE.Raycaster to reuse


// Transform gizmo (translate / rotate-Y / uniform-scale)
createTransformGizmo(scene, opts?)
  → Gizmo {
      attach(object3D):         void
      detach():                 void
      setMode(mode):            void   // 'translate' | 'rotate' | 'scale'
      update():                 void   // call each frame
      onChange(cb):             void   // cb(type, delta)
      dispose():                void
      root:                     THREE.Group
    }

  opts:
    mode?: 'translate' | 'rotate' | 'scale'  (default 'translate')
    size?: number                             (default 1)


// Grid snap (mutates vec in-place)
snapToGrid(vec3, step)
  → THREE.Vector3


// Anchor snap (returns new Vector3; does not mutate pos)
snapToAnchor(pos, anchors, radius)
  → THREE.Vector3


// NDC conversion
ndcFromEvent(event, domElement)
  → { x: number, y: number }   // both in [-1, 1]
```

---

### Collision rules (team ownership)

- Map editor team: `src/maps-editor/**`, `maps/editor.html`, Rust `set_terrain_from_json`
- Builder team: `src/builder/**`, `builder.html`
- Spine / shared: `src/edit-core/**`, `vite.config.js` (frozen)

If a conflict arises (e.g. edit-core needs a new function), open an issue against the
spine branch rather than forking the file.

---

## Entry points

| URL | HTML | JS entry | Purpose |
|---|---|---|---|
| `/` | `frontend/index.html` | `frontend/src/main.js` | Main simulator |
| `/audiolab` | `frontend/audiolab.html` | `frontend/src/audiolab/main.js` | Motor-sound synth lab; tune against blackbox replays, MIDI controller support |
| `/library` or `/assets` | `frontend/assets.html` | `frontend/src/asset-gallery.js` | Orbitable 3D browser for all procedural world-asset generators; live size/collider readout, seed re-roll |
| `/maps/editor` | `frontend/maps/editor.html` | `frontend/src/maps-editor/main.js` | Map editor (heightfield + object placement); exports `TerrainSpec` to Rust |
| `/builder` | `frontend/builder.html` | `frontend/src/builder/main.js` | 3D drone-part builder; parametric glb part library |
| `/filterlab` | `frontend/filterlab.html` | `frontend/src/filterlab/main.js` | FPV video-link filter tuning lab |

All URL rewrites are registered in `frontend/vite.config.js` (spine-owned, frozen).

---

## Drone library

Eleven drones ship as JSON configs in `frontend/drones/*.json`, fitted from factory
thrust tables where published. All spawn at startup in order (classic trio first, then
alphabetically). Every parameter is
live-editable via the tuning panel and configurator. The `DroneConfig` schema is
validated at load time; the Rust `config.rs` is the source of truth for field names
and units.

The headless `autotune` binary accepts the same JSON:

```bash
cd rust
cargo run --bin autotune -- ../frontend/drones/nazgul5_v3.json --all-profiles \
  --out tuning-output/nazgul5_v3 --bbl tuning-output/nazgul5_v3
```

---

## Dev loop quick reference

```bash
# build WASM (output checked in to rust/pkg/)
cd rust && wasm-pack build --target web

# dev server (port 3000)
cd frontend && npm install && npm run dev

# watch mode (scoped Rust + vitest re-run on save)
scripts/watch.sh

# full green-gate before commit
scripts/gate.sh

# install pre-commit WASM-staleness guard (once)
scripts/install-hooks.sh
```

See [`scripts/README.md`](../../scripts/README.md) and [`dev-loop-and-testing.md`](dev-loop-and-testing.md) for the full contract.
