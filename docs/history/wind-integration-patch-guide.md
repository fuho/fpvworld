# Wind & Turbulence Integration Guide

This document is the **proposed, unapplied** patch for wiring the new
`rust/src/wind.rs` `WindField` into the realistic flight model. The wind module
itself is complete, tested, and registered (`mod wind;` in `rust/src/lib.rs`).
Nothing in `realistic.rs` has been changed — apply the steps below when you are
ready.

Base: branch `sprint/wind`, commit base `5591762`.

---

## TL;DR

Drag is currently computed from the drone's *ground* velocity. To make wind
matter, drag must be computed from the drone's velocity **relative to the air**:

```
v_air = v_drone_world - wind_world
```

So the only physics change is to subtract a sampled world-frame wind vector from
`self.state.linear_velocity` before it is rotated into the body frame for the
drag calculation. Everything else (gravity, thrust, torque) is unchanged.

---

## 1. Owning a `WindField` on the engine

The engine struct is `RealisticPhysics` (declared at line 26; `impl` at line
193). It already imports `crate::imu::Rng` (line 12) and already seeds stochastic
sub-models with named seed constants (e.g. `PROPWASH_SEED` at line 191,
`Imu::new(0xF1EE7)` at line 238), so adding a wind field is idiomatic.

### 1a. Import (top of `rust/src/physics/realistic.rs`, near line 16)

Anchor — the existing import block ends with:

```rust
use crate::world::Terrain;
```

Add directly below it:

```rust
use crate::wind::WindField;
```

### 1b. Seed constant

Follow the existing `PROPWASH_SEED` idiom (line 191). Near it add:

```rust
/// Per-engine wind/turbulence seed; independent of gyro/propwash streams.
const WIND_SEED: u64 = 0x57494E44_47555354; // "WINDGUST"
```

### 1c. Struct field

Add a field to the `RealisticPhysics` struct (declared at line 26). Place it
next to the other stochastic members (e.g. near `imu` / `propwash_rng`). Example:

```rust
    /// World-frame atmospheric wind sampled into the relative-airspeed term of
    /// drag. Calm by default; configured via `set_wind*`.
    wind: WindField,
```

### 1d. Construction in `RealisticPhysics::new` (line 194)

In the struct literal returned by `new` (the `Self { ... }` starting at line
236, where `imu: Imu::new(0xF1EE7)` sits at line 238), add:

```rust
            wind: WindField::new(WIND_SEED),
```

`new` does not take a `seed` parameter — the existing sub-models use fixed named
constants for reproducibility, so a constant `WIND_SEED` matches the convention.

---

## 2. The drag patch in `calculate_forces`

`calculate_forces(&self) -> (DVec3, DVec3)` begins at **line 737**. The drag
block is lines **767–786**; the relevant anchor is **line 772**:

```rust
        let v_body = self.state.orientation.inverse() * self.state.linear_velocity;
```

This is the single line to change. Replace it so the body-frame velocity is the
*air-relative* velocity:

### Exact diff

```diff
@@ rust/src/physics/realistic.rs  (calculate_forces, ~line 767)
         // Orientation-dependent aerodynamic drag: per body axis,
         // F_i = -1/2 * rho * Cd * A_i * |v_i| * v_i. Presets that ship real
         // silhouette areas use them directly; otherwise the scalar preset
         // area is the disc-plane (frontal-when-falling) area and edge-on the
         // quad is much slimmer, so forward flight is cleaner than a flat fall.
-        let v_body = self.state.orientation.inverse() * self.state.linear_velocity;
+        // Drag acts on velocity *relative to the air*: subtract the sampled
+        // world-frame wind before rotating into the body frame, so steady
+        // wind, gusts and turbulence all push the craft through drag.
+        let wind_world = self.wind.sample(self.state.position, self.wind_time);
+        let v_air_world = self.state.linear_velocity - wind_world;
+        let v_body = self.state.orientation.inverse() * v_air_world;
         let areas = match self.config.drag_areas_m2 {
```

Lines 773–786 (the `areas` match, `half_rho_cd`, the per-axis `drag_body`, and
`let drag = self.state.orientation * drag_body;`) stay **unchanged** — they
already operate on `v_body`, which now carries the wind.

### Why line 772 is the only anchor

* `v_body` is used **only** by the drag block (773–786). Thrust (line 764),
  gravity (765) and torque (738–761) do not use `linear_velocity`, so wind
  correctly affects drag alone — exactly the aerodynamic coupling we want.
* The per-motor airflow sampling (lines ~608–619, used for thrust/RPM effects)
  is a **separate** velocity computation. Adding wind there is optional and out
  of scope for this patch; the drag coupling above is the load-bearing one.

### Borrow-checker note

`calculate_forces` takes `&self`, and `WindField::sample(&self, ...)` is a pure
read (it returns the turbulence vector last advanced by `step`). So the call
above compiles under `&self` with no borrow conflict. The mutation
(`WindField::step`) happens elsewhere — see §3.

---

## 3. Advancing the wind each tick

The turbulence is stepped once per physics tick, **before** forces are
computed. The integrator lives in the `step`/`update` path; the force call is at
**line 1003**:

```rust
        let (force, torque) = self.calculate_forces();
```

Immediately **before** that line, advance the wind by the same `dt`:

```diff
+        // Advance atmospheric turbulence one tick before sampling it in drag.
+        self.wind.step(dt);
+        self.wind_time += dt;
         let (force, torque) = self.calculate_forces();
```

This needs `&mut self` — the surrounding integrator method already has it (it
writes `self.state.linear_velocity` at line 1008). Add a `wind_time: f64` field
to the struct (initialized to `0.0` in `new`) to carry the absolute time passed
to `sample`. Alternatively, drop `wind_time` and call
`self.wind.sample_now(self.state.position)` in §2 — `WindField` already tracks
its own time internally (`sample_now` reads it), which removes the extra field
entirely. **Recommended: use `sample_now` and skip `wind_time`:**

```diff
-        let wind_world = self.wind.sample(self.state.position, self.wind_time);
+        let wind_world = self.wind.sample_now(self.state.position);
```

and the §3 hunk becomes just:

```diff
+        self.wind.step(dt);
         let (force, torque) = self.calculate_forces();
```

### `reset`

`RealisticPhysics::reset` begins at line **1031** and already re-seeds the
propwash RNG (`self.propwash_rng = Rng::new(PROPWASH_SEED);`, line 1037) before
rebuilding `self.state`. Alongside that propwash re-seed, add:

```rust
        self.wind.reset();
```

so a drone reset also clears accumulated turbulence and any in-flight gust
(parameters and steady wind are preserved by `WindField::reset`).

---

## 4. Configuration & exposure

The `WindField` API is already designed for this:

| Need | Call |
| --- | --- |
| Constant prevailing wind | `wind.set_steady(DVec3)` |
| Turbulence intensity / correlation | `wind.set_turbulence(sigma_xyz, tau_xyz)` |
| One-shot 1-cosine gust | `wind.trigger_gust(peak, rise, hold)` |

### 4a. Engine-level setters (in `realistic.rs`, optional)

Add thin pass-throughs on `RealisticPhysics` next to the other `set_*` methods:

```rust
    pub fn set_wind(&mut self, steady: DVec3) {
        self.wind.set_steady(steady);
    }

    pub fn set_wind_turbulence(&mut self, sigma: DVec3, tau: DVec3) {
        self.wind.set_turbulence(sigma, tau);
    }

    pub fn trigger_wind_gust(&mut self, peak: DVec3, rise: f64, hold: f64) {
        self.wind.trigger_gust(peak, rise, hold);
    }
```

### 4b. WASM / JS exposure (in `rust/src/lib.rs`, optional, separate task)

Mirror the existing `WasmSimulation` setter style (e.g. `set_drone_config`,
`set_god_mode`) to expose wind to the frontend. Note `lib.rs` was touched in
this sprint **only** for the one-line `pub mod wind;`; the wrappers below are a
follow-up:

```rust
    pub fn set_wind(&mut self, drone_id: DroneId, x: f64, y: f64, z: f64)
        -> Result<(), JsError> {
        let drone = self.sim.get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.engine.set_wind(glam::DVec3::new(x, y, z));
        Ok(())
    }
```

(Field/accessor names — `drone.engine` — follow the existing pattern used by
`export_blackbox` at lib.rs line 139.)

### 4c. Defaults

`WindField::new` ships a calm, lightly-turbulent default (sigma 0.8 m/s
horizontal / 0.5 m/s vertical, tau 1.0 s / 0.4 s) tuned for a small quad at a
few metres altitude — alive but controllable. With no `set_*` calls the craft
flies as before plus gentle turbulence; set a steady vector for noticeable
drift, or larger sigma for gusty conditions. See the defaults/constants at the
top of `rust/src/wind.rs`.

---

## 5. Verification after applying

```sh
cd rust && cargo test
```

Suggested smoke test to add in the `realistic.rs` test module: with a strong
steady crosswind set via `set_wind`, an armed hovering drone should drift
downwind (its position's horizontal component moves toward the wind direction)
rather than holding station, confirming the wind couples through drag. With zero
wind and zero turbulence (`set_turbulence(DVec3::ZERO, ...)`) behaviour must be
bit-identical to the pre-patch engine.

---

## Summary of the minimal patch

1. `use crate::wind::WindField;` (import).
2. `wind: WindField` struct field + init in `new` (`WindField::new(seed ^ ...)`).
3. In `calculate_forces` line 772: subtract `self.wind.sample_now(self.state.position)`
   from `linear_velocity` before rotating to body frame.
4. Before line 1003 (`calculate_forces()` call): `self.wind.step(dt);`.
5. In `reset`: `self.wind.reset();`.
6. (Optional) `set_wind` / `set_wind_turbulence` / `trigger_wind_gust`
   pass-throughs and WASM wrappers.

That is the entire integration — one changed line in the force math, one stepped
line in the integrator, plus plumbing.
