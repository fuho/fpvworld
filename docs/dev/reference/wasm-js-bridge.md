# The WASM ↔ JS Boundary

This document describes the complete API surface between the Rust physics engine and the JavaScript frontend: the `WasmSimulation` FFI object, serialization conventions, the drone/controller lifecycle, per-step inputs and outputs, world geometry plumbing, and the JS-side consumer patterns in `wasm-bridge.js` and `drone-state.js`.

---

## Boundary overview

### WasmSimulation as the single FFI object

All physics calls cross the boundary through one class: `WasmSimulation` (defined in `rust/src/lib.rs`, exported via `wasm-bindgen`). It owns a `Simulation` value (`rust/src/simulation.rs`) and re-exports every method on it as `pub fn` on the `#[wasm_bindgen] impl WasmSimulation` block. Nothing else is exported from the WASM module to JS.

A standalone function `parse_blackbox(bytes: &[u8])` is also exported for the `/audiolab` page; it has no dependency on any simulation instance.

### JsValue / JSON serialization conventions

The boundary uses two serialization paths:

- **`serde_wasm_bindgen::to_value`** — used for all read-only getters that return structured data (`get_drone_state`, `get_drone_config`, `get_gates`, `get_terrain`, `get_launch_pad`, `get_blackbox_frames`). The returned JS value is a plain JS object (not a JSON string). All `DVec3`/`DQuat` fields are flattened through `DroneStateRepr`/`Vec3Repr`/`QuatRepr` intermediate structs (`rust/src/drone.rs:452–524`) so every component is a plain `{x, y, z}` or `{x, y, z, w}` object.
- **`serde_json::from_str`** — used for all write paths that carry rich types: `add_drone_from_json`, `set_drone_config`, `set_world_colliders`, `add_river_segments`, `set_terrain_from_json`, `set_gates`. The JS caller must pass a JSON string (use `JSON.stringify`). Errors surface as `JsError` (they throw in JS).

Numeric IDs (`DroneId = u32`, `ControllerId = u32`) cross the boundary as bare numbers; `wasm-bindgen` maps `u32` ↔ JS `number` directly. `list_drones()` returns a `Uint32Array`.

### `init()` lazy-load via wasm-bridge.js

`frontend/src/wasm-bridge.js` manages the singleton lifecycle. `initWasm()` is async: it calls the generated `init({ module_or_path: wasmUrl })` (the default `wasm-bindgen` init function), then constructs `new WasmSimulation()`. A module-level `initialized` flag makes every subsequent call to `initWasm()` a no-op that returns the cached instance.

```js
// frontend/src/wasm-bridge.js
export async function initWasm() {
  if (initialized) return wasmSim;
  try {
    await init({ module_or_path: wasmUrl });
    wasmSim = new WasmSimulation();
  } catch (e) {
    showFatalError('Failed to load the physics engine', e);
    throw e;
  }
  initialized = true;
  return wasmSim;
}
export function getSim()         { return wasmSim; }
export function isInitialized()  { return initialized; }
```

The `@wasm` import alias in `frontend/vite.config.js:70` resolves to `../rust/pkg`, so `import ... from '@wasm/fpv_physics.js'` and `wasmUrl from '@wasm/fpv_physics_bg.wasm?url'` both point at the wasm-bindgen output directory `rust/pkg/`.

`WasmSimulation.list_presets()` is a static method (no instance needed) and is called through `wasm-bridge.js#listPresets()` before `initWasm()` completes.

The `#[wasm_bindgen(start)] pub fn init()` in `lib.rs:451` is the module entry point that wasm-bindgen wires to `WebAssembly.instantiate`; it has an empty body — initialization side-effects happen in `WasmSimulation::new()`.

---

## Drone & controller lifecycle

### Three parallel collections in simulation.rs

`Simulation` (`rust/src/simulation.rs:102`) holds:
- `drones: HashMap<DroneId, Drone>` — keyed by monotonically incrementing `next_drone_id`
- `controllers: HashMap<ControllerId, Controller>` — keyed by `next_controller_id`
- `bindings: Vec<ControllerBinding>` — pairs of `(controller_id, drone_id)`

IDs are never reused after removal. `list_drones()` returns keys from the HashMap in arbitrary order; the JS side sorts them ascending for a stable slot order (`drone-state.js:64`).

### Adding drones

Two paths:

- `add_drone(preset_name: &str)` — looks up a built-in `DroneConfig` via `presets::get_preset`. Throws if `preset_name` is not one of `"micro_whoop"`, `"cinelog35"`, `"mini_freestyle"` (`rust/src/presets/mod.rs`). The current frontend does not use this path for the main game loop; it exists for convenience.
- `add_drone_from_json(json: &str)` — deserializes a full `DroneConfig` from JSON. This is the path used by `drone-state.js#addDroneFromLibrary` / `addDroneFromJson`, which load configs from `frontend/drones/*.json` via the drone-library. All three WASM presets map to JSON files on disk; the old `add_drone` call sites in the frontend are replaced.

After insertion, `Simulation::add_drone` (simulation.rs:134) immediately calls:
1. `drone.engine.set_terrain(self.world.terrain.clone())` — the new drone gets the current terrain `Rc`.
2. `drone.engine.set_static_colliders(self.world.colliders.clone())` — same for world colliders.
3. `drone.engine.set_wind(self.wind_steady)` and, if set, `set_wind_turbulence` — so a drone spawned after a `set_wind` call inherits the weather immediately.

Both `remove_drone` and `remove_controller` clean up the `bindings` Vec automatically (`simulation.rs:216, 240`).

### Controllers and bindings

A controller is just a named slot for a `ControllerInput`. The typical single-player setup:
1. `add_controller()` → `controllerId`
2. `add_drone_from_json(...)` → `droneId`
3. `bind_controller(controllerId, droneId)` → `true` on success

`bind_controller` enforces that both IDs exist and replaces any existing binding for that controller (one controller → one drone; simulation.rs:257). A drone can receive input from at most one bound controller at a time; multiple controllers on different drones are supported. An unbound drone never advances its physics in `step()` because the step loop walks only the `bindings` Vec.

`unbind_controller(controller_id)` removes the binding without removing the controller or drone.

---

## Per-step API

### `set_controller_input`

```rust
pub fn set_controller_input(
    controller_id: u32,
    throttle: f32, yaw: f32, pitch: f32, roll: f32,
    armed: bool,
    aux1: f32, aux2: f32,
)
```

Stores a `ControllerInput` on the named controller slot. The value is read at the next `step()` call. All stick axes are normalized `[-1, 1]` (throttle `[0, 1]`). The `armed` flag here is the stick arm switch (passed to the FC logic); the FC acts on it but the simulation's `arm_drone`/`disarm_drone` methods bypass the controller.

`ControllerInput::default()` has `aux1: 1.0` and `aux2: 1.0` (`controller.rs:24`) meaning Acro mode with airmode enabled when no controller is bound.

`aux1` selects flight mode: `< -0.5` → Angle, `-0.5..=0.5` → Horizon, `> 0.5` → Acro (`drone.rs:7`).

### `step(dt: f64)`

Advances every bound drone by `dt` seconds. The loop (`simulation.rs:282`):
1. For each binding, reads the controller's stored `ControllerInput`.
2. Calls `drone.step(dt, &input)` — runs the full physics engine (aero, motor model, PID/FC, ESC slew, battery).
3. Calls `self.world.resolve_collisions(drone.engine.state_mut(), radius)` where `radius = wheelbase_m * 0.5`. If it returns `true` (hard impact), `drone.disarm()` is called.

Unbound drones do not step. Drones with no controller but explicit arm via `arm_drone()` also do not move; the physics only runs through the bindings loop.

### `get_drone_state(drone_id)`

Returns the drone's current `DroneStateRepr` as a JS object (via `serde_wasm_bindgen`). Fields:

| Field | Type | Notes |
|---|---|---|
| `position` | `{x, y, z}` | metres, physics frame (x=right/east, y=forward/north, z=up) |
| `orientation` | `{x, y, z, w}` | unit quaternion, physics frame |
| `linear_velocity` | `{x, y, z}` | m/s |
| `angular_velocity` | `{x, y, z}` | rad/s, body frame |
| `motors` | array of `{current_rpm, target_rpm, thrust, current_draw_a}` | per-motor |
| `battery_voltage` | number | volts |
| `battery_remaining_mah` | number | mAh consumed so far |
| `battery_current_a` | number | total pack current (motors + avionics) |
| `armed` | bool | |
| `on_ground` | bool | contact with terrain or world surface |
| `crashed` | bool | hard impact; FC stays disarmed until re-armed |
| `flight_mode` | `"acro"` / `"angle"` / `"horizon"` | |
| `airmode` | bool | |
| `god_mode` | bool | |
| `turtle_mode` | bool | |
| `prop_damage` | `[f64; 4]` | 0=pristine, 1=destroyed; per-prop |

`DroneState` is the internal Rust type; `to_repr()` (`drone.rs:487`) copies it into `DroneStateRepr` replacing `DVec3`/`DQuat` glam types with plain `{x,y,z}`/`{x,y,z,w}` structs so `serde_wasm_bindgen` serializes them as plain JS objects rather than opaque WASM pointers.

### `get_drone_config(drone_id)`

Returns the live `DroneConfig` for the drone as a JS object. On the JS side, `drone-state.js` caches a copy in `droneConfigs` after every `set_drone_config` call (see Config cache flow below).

### `set_drone_config(drone_id, json: string)`

Applies a new `DroneConfig` to a live drone while preserving position, orientation, velocity, and armed state. `Simulation::Drone::set_config` (`simulation.rs:43`) clamps `battery_remaining_mah` to the new capacity if the battery was downgraded.

---

## World plumbing

### `set_world_colliders(json: string) → number`

Installs an array of `ColliderShape` (capsule / cylinder / sphere / box) from the JS world layout. The JSON schema is `[{ type: "box", center: [x,y,z], half: [hx,hy,hz], yaw: rad }, ...]` etc. (variants are tagged by the enum's Rust serde representation). The count of shapes installed is returned.

The collider set is stored on `world.colliders` as `Rc<ColliderSet>` and pushed to every already-live drone engine (`simulation.rs:185–189`). Drones added after this call inherit it at spawn. World-collider collision detection runs in `world.resolve_collisions` each `step()`, outside the drone engine itself, so the engine doesn't need its own copy per se — the `Rc` is the same allocation.

### `add_river_segments(json: string) → number`

Registers `RiverSegment` objects (`{cx, cy, half_along, half_across, yaw_rad, surface_z}`) produced by the JS river-trace after `buildWorldLayout`. River segments are stored inside the `Terrain` struct. Because `Terrain` is behind an `Rc`, `set_river_segments` must clone the terrain, mutate the clone, re-wrap it, update `world.terrain`, and fan the new `Rc` out to every live drone engine (`simulation.rs:196–205`). Passing new segments replaces all prior ones.

### `set_terrain_from_json(spec_json: string)` — the HARD RULE

Accepts a `TerrainSpec` JSON produced by the map editor's `toTerrainSpec(doc)` and constructs a `Terrain` struct field-for-field from it (`lib.rs:404–418`). The spec schema (locked, `lib.rs:30–49`):

```
{
  width_m, height_m, spacing_m,   // grid dimensions
  cols, rows,                      // number of cells
  heights: f32[],                  // row-major, rows*cols entries
  water_level_m,
  origin: { lat, lon, alt_m, x_m, y_m },   // optional
  lakes:   [{ cx, cy, radius_m, surface_z }],  // optional
  rivers:  [{ cx, cy, half_along, half_across, yaw_rad, surface_z }]  // optional
}
```

**HARD RULE**: this method never calls `Terrain::generate` or alters any physics constant. It installs exactly the heights array passed by the editor. The new terrain is fanned out to all live drone engines via `Simulation::set_terrain` (`simulation.rs:209`).

### `set_gates(json: string) → number` / `get_gates() → JsValue`

`set_gates` installs `Gate` objects for the active race course. Gate JSON schema:

```
[{
  center: [x, y, z],
  yaw_rad: number,
  pitch_rad?: number,   // default 0
  roll_rad?: number,    // default 0
  radius_m: number,     // center to tube midline
  tube_radius_m: number // tube thickness
}]
```

Gates are stored on `world.gates` and read by `world.resolve_collisions` every step. The drone bounces off the gate frame (the torus tube); the open center is passable. Pass `[]` to clear gate physics when a race ends.

`get_gates()` returns the currently-installed gates as a JS array — the renderer reads this to draw exactly what the physics collides with. The default world (`World::default_track`) installs baked gates at construction; `set_gates` replaces them.

### `sample_height(x: f32, y: f32) → f32`

Samples the terrain heightfield at physics coordinates (metres). Delegates to `Terrain::height_at` which bilinearly interpolates and clamps out-of-bounds coordinates to the grid boundary, so this never panics. Returns `0.0` when no terrain has been installed (flat default).

---

## Conventions and footguns

### `set_drone_yaw` — yaw convention

```rust
pub fn set_drone_yaw(drone_id: DroneId, yaw_rad: f64)
```

Sets a yaw-only orientation on the (disarmed) drone so it faces a world heading. The convention: `yaw_rad = 0` → facing +Y (north); increasing yaw rotates clockwise (when viewed from above). Body forward (`+Y`) ends up at `(sin yaw, cos yaw, 0)` in the physics frame. Internally this applies `DQuat::from_rotation_z(-yaw_rad)` (`lib.rs:252`); the unit test in `lib.rs:463` pins this.

Call order: `reset_drone()` → `set_drone_yaw()` → `arm_drone()`. The FC snaps its attitude estimate to current orientation at the first post-arm tick; calling `set_drone_yaw` after `arm_drone` will set the physical orientation but the FC's internal estimate is already latched.

### `reset_drone()` vs `repair_drone()`

- `reset_drone()` — full reset: position teleports back to wherever the engine's reset default is (origin + pad height), velocity zeroed, battery recharged, fresh props. Used when re-spawning.
- `repair_drone()` — in-place repair: battery recharged to full, props reset to pristine, but position / orientation / velocity / armed state are all preserved. Backs the "fix" key for field recovery.

### `arm_drone()` / `disarm_drone()`

Direct imperative arm/disarm bypassing the controller's `armed` flag. Used by `drone-state.js#selectDrone` (to disarm the outgoing drone) and `_armRace` (to arm for a race start). Both throw `JsError` if the drone ID is not found.

### `set_god_mode(drone_id, enabled: bool)`

God mode: impacts never crash or disarm; battery state of charge is frozen (voltage sag from instantaneous current still applies). Stored on `DroneState.god_mode` (`simulation.rs:78`); survives `reset()` and `arm()` because it is user intent, not flight state.

### `set_turtle_mode(drone_id, enabled: bool)`

Turtle (flip-over-after-crash) mode: while armed, stick deflection spins one motor pair in reverse to lever an upside-down craft back upright. Toggle off and re-arm to fly away. Stored on `DroneState.turtle_mode`; cleared by `reset()`.

### `predict_trajectory` — flat-array stride and event-window binning

```rust
pub fn predict_trajectory(
    drone_id: DroneId,
    horizon_s: f64,
    dt: f64,
    stride: u32,
) -> Result<Vec<f64>, JsError>
```

Clones the drone engine (`clone_for_prediction`, a deep copy that does not affect the live sim), steps it for `(horizon_s / dt).round()` iterations with the drone's currently-stored controller input held constant, and samples state every `stride` steps.

Output format: a flat `Float64Array` of 8 values per sample, starting at the current state:

```
[x, y, z, qx, qy, qz, qw, event, ...]
```

- Positions and orientations in the physics frame (same as `get_drone_state`).
- `event = 1.0` if a collision or terrain touchdown occurred during that stride window, else `0.0`. Touchdown edges (first contact) are flagged, not continuous ground-slide contact (`simulation.rs:359–360`).
- First sample (index 0) is the current state with `event = 0.0`.
- Total samples: `floor(steps / stride) + 1` (the current state + one per stride window).

The prediction runs through the same `world.resolve_collisions` that the live loop uses, so crashes disarm the cloned engine and the path continues through the tumble/slide.

---

## JS consumer side

### drone-state.js: spawn position formula

`drone-state.js#spawnX(droneId)` computes the X spawn offset as `−3.5 + (droneId % 9) * 0.875`, spreading drones across the 8 m launch slab in one row of up to 9 slots. IDs are sparse after removals; the modulo re-uses slab positions.

`spawnZ()` reads `sim.get_launch_pad().top_m` once and caches it. Drones spawn at `(spawnX(id), 0, padTop)` (`drone-state.js:131`).

### Config cache and apply flow

`drone-state.js` maintains two Maps:
- `droneConfigs: Map<droneId, config>` — the live config, kept in sync with Rust after every `set_drone_config` round-trip.
- `baselineConfigs: Map<droneId, config>` — deep copy of the config at the moment the drone was added; used by the configurator's per-row Reset button.

`applyActiveConfig(cfg)` (`drone-state.js:87`):
1. Optionally overlays a `getDramaticRatesOverride()` on the rates fields (an owner-gated feel experiment; behavior-neutral unless the flag is on).
2. `sim.set_drone_config(activeDroneId, JSON.stringify(cfg))` — pushes to WASM.
3. `sim.get_drone_config(activeDroneId)` — reads the validated config back (Rust is the source of truth).
4. Updates `droneConfigs` and rebuilds the renderer mesh (physical changes like wheelbase affect visuals).

### Preset list

`listPresets()` in `wasm-bridge.js` calls the static `WasmSimulation.list_presets()` which returns the three baked preset names: `["micro_whoop", "cinelog35", "mini_freestyle"]` (`rust/src/presets/mod.rs:16`). These are Rust-baked configs usable via `add_drone(name)`; all three also have corresponding `frontend/drones/*.json` files consumed through `add_drone_from_json` for the main game loop.

The drone library (`frontend/src/drone-library.js`) is separate: it bundles `frontend/drones/*.json` files eagerly via `import.meta.glob` at build time and exposes them by filename key (`listJsonDrones`, `getJsonDrone`). It has no dependency on the WASM module.
