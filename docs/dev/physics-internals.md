# Physics Internals

Developer reference for the non-obvious internals of the realistic flight-physics engine.

---

## The 1 kHz FC + force model

The primary engine is `RealisticPhysics` in `rust/src/physics/realistic.rs`.
It is a Betaflight-style flight controller in the loop: sticks command target
body rates (rate curves); a simulated gyro feeds per-axis rate PIDs; PID
outputs drive the motor mixer with airmode; motors are electrical models
(back-EMF, winding resistance, rotor inertia) powered by a sagging LiPo pack.

The public `step(dt, input)` method (called from `rust/src/simulation.rs` and
exposed to JS as `WasmSimulation::step`) is free-running — the caller supplies
`dt` and the engine advances one physics tick. Typical caller dt is 1/500 s
(500 Hz), but the gyro comment in `imu.rs` calls out 1 kHz as the nominal loop
rate; the engine is dt-agnostic and the Imu re-derives sample rate from the
live `dt` each tick.

### Module split (physics subsystem)

`realistic.rs` was refactored into three sibling files; all live inside
`rust/src/physics/` as `pub(in crate::physics)` submodules:

| File | Contents |
|---|---|
| `realistic.rs` | Integrator, flight controller (PIDs, airmode, anti-gravity, D-min, Mahony), hub-force/TL term (interleaved in `calculate_forces`), remaining FC/damping/wind consts |
| `aero.rs` | `AeroParams` struct (all calibration placeholders as one `Default`-able struct) + logic: `update_propwash`, `compute_vrs_mean_factor`, `ground_effect_boost` |
| `contact.rs` | 12 ground/crash/prop-strike physical constants (`pub(in crate::physics) const`) + `apply_ground_contact` logic |
| `test_support.rs` | `airborne()` / `input_with()` helpers (cfg(test) only) |

Methods from `aero.rs` and `contact.rs` are `impl RealisticPhysics` blocks;
they access fields widened to `pub(in crate::physics)`. The hub-force and
translational-lift terms stay in `calculate_forces` in `realistic.rs` because
they are interleaved with the float accumulation of the main force/torque
sum — moving them would change floating-point summation order.

Body frame: x = right (pitch axis), y = forward (roll axis), z = up (yaw axis).

---

## Aero terms

All aero coefficients live in `AeroParams` (`rust/src/physics/aero.rs`) and
are held on `RealisticPhysics` as `pub(in crate::physics) aero_params:
AeroParams`. `AeroParams::default()` reproduces the pre-refactor constants
exactly. The struct is the surface the headless CMA-ES tuner targets.

### Propwash

`update_propwash` (called every tick) gates on: axial descent speed >
`propwash_onset_m_s` (default 3.0 m/s) AND horizontal speed < 1.5× the axial
speed (the "slow descent through own wake" condition). Inside the gate,
intensity ramps linearly to full at `propwash_full_m_s` (default 8.0 m/s) and
scales with disc loading relative to the 5-inch reference
(`propwash_ref_disc_loading`, default 126 N/m²). The stochastic output is:

- **Torque noise** — PT1-filtered xorshift noise on body x/y axes; amplitude
  = `intensity × weight × arm_length × propwash_torque_scale` (default 0.12).
- **Flutter** — per-motor thrust multipliers ~1.0 ± `propwash_flutter×intensity`
  (default peak 10%), each shaped through a separate PT1.

The PT1 cutoff (`PROPWASH_CUTOFF_HZ = 15.0`, in `aero.rs`) is a
construction-time constant, not a tunable field, because changing it requires
rebuilding the filter.

### Ground effect

`ground_effect_boost` (called inside `update_power_train`) uses the classical
image-rotor formula `1 / (1 - (R/4h)²)`, capped at `GROUND_EFFECT_FACTOR`
(1.25 in `rust/src/config.rs`) and faded back to 1.0 above 1.5 prop diameters.
Height `h` is the prop-disc height (CoG above terrain minus
`FRAME_HALF_HEIGHT_M` from `contact.rs`). Applied as a multiplier on every
motor's thrust while armed.

### Translational lift

Translational lift (TL) is a fractional per-motor thrust boost proportional to
`v_h²` (in-plane ground speed squared):

```
frac = min(k_tl × v_h², tl_max_frac)
tl_thrust += frac × motor.thrust  (per motor, if ω ≥ tl_omega_min)
```

Defaults: `k_tl = 6.5e-4`, `tl_max_frac = 0.085` (8.5% max), `tl_omega_min = 1.0 rad/s`
(calibrated against 73,585 400 Hz Vicon samples from 5 agile UZH-RPG NeuroBEM 5"
quadrotor flights, reducing high-speed translational-lift bias from −5.16% to −1.6%).
Scaling on the motor's own thrust (not an absolute N/(m/s)² term) keeps the
boost fleet-correct across disc sizes. TL is gated on motor spin to suppress
the boost on a crashed/sliding craft.

TL uses **ground-frame** velocity (not air-relative `v_body`), as does hub
force — see the design note in `calculate_forces`.

### Hub-force pitch-back

The translating rotor disc develops an in-plane reaction force opposing the
disc's motion:

```
H_body = -(c_h × thrust_i) × v_inplane_body   (per motor, body frame)
```

`c_h` default = 2.0e-3 (calibrated via UIUC cross-check and Leishman
advance-ratio bound μ/2 ≈ 0.03 at J=0.19 → c_h ≈ 2e-3).

The torque arm includes `hub_height_above_cog_m` (default 0.015 m) as the
z-offset, so the cross-product `arm × h_body` has a pitch component.
Without the z-offset it collapses to pure yaw.

At the calibrated value the effect is imperceptible in flight (≤1.3° lean /
≤1.1 m/s drag at 15 m/s cruise); it becomes felt only at ~10–30× physical
value. The rate PID and the small moment arm absorb it in normal flight.
See the coefficient table in the `c_h` doc comment in `aero.rs` for the full
sweep.

Hub force also uses **ground-frame** velocity to avoid coupling stochastic
wind turbulence into the pitch-back torque and perturbing the PID-controlled
hover equilibrium.

### VRS (vortex ring state)

The Wayne-Johnson cubic VRS mean-thrust correction is layered on top of
propwash flutter. It uses the normalised descent rate λ = v_axial / v_h (where
v_axial = v · body_up is the velocity component along the body thrust axis, and
v_h is the hover-induced velocity). Inside the VRS window
(`vrs_onset_lambda` to `vrs_deep_lambda`, default −0.15 to −2.0) a cubic
polynomial shapes the mean-thrust factor:

```
ratio = c0 + c1·λ + c2·λ² + c3·λ³
```

Defaults: `c0=1.0, c1=0.0, c2=-0.48, c3=-0.24` (calibrated against 73,585 400 Hz
UZH-RPG NeuroBEM flight samples alongside the ram-air `inflow_factor`, reducing
VRS descent thrust RMSE from 8.38% to 6.29% and overall thrust RMSE from 7.58%
to 6.58%, while preserving the Johnson trough and windmill-brake recovery at
λ=−2). The edges blend with `vrs_blend_margin` (default 0.15 λ units) to avoid
a step.

The `vrs_mean_factor` is staged each tick by `update_propwash` and applied
inside `update_power_train` as a multiplier on all motor thrusts.

---

## Wind & turbulence

### WindField module

`rust/src/wind.rs` is registered in `rust/src/lib.rs` as `pub mod wind;`.
`WindField` produces a world-frame wind velocity (m/s) as:

```
wind = steady + gust + turbulence
```

- **steady** — constant prevailing vector.
- **gust** — deterministic MIL-F-8785C 1-cosine burst triggered on demand.
- **turbulence** — three independent Ornstein-Uhlenbeck processes (one per
  world axis): exact-discretized OU with configurable sigma (std dev) and tau
  (correlation time). The stationary variance stays `sigma²` for any dt.

Default turbulence: sigma = 0.8 m/s horizontal / 0.5 m/s vertical,
tau = 1.0 s horizontal / 0.4 s vertical. Calm (sigma=0) gives bit-identical
behaviour to the pre-wind engine.

### Integration in realistic.rs

`WindField` is fully wired into `RealisticPhysics`. The struct field is:

```rust
wind: WindField,   // initialized with WindField::new(WIND_SEED)
```

`WIND_SEED = 0x57494E44_47555354` ("WINDGUST") — a named constant following
the `PROPWASH_SEED` convention for reproducibility.

**Step order (each tick):**

1. `self.wind.step(dt)` — advance turbulence OU processes (before force
   sampling, so the step and sample are in the same tick).
2. `calculate_forces()` — inside, drag uses air-relative velocity:
   ```rust
   let v_air_world = self.state.linear_velocity - self.wind.sample_now(self.state.position);
   let v_body = self.state.orientation.inverse() * v_air_world;
   ```
   `sample_now` reads the already-stepped turbulence state; no `wind_time`
   field is needed.
3. Thrust, gravity, and angular torques are **not** affected by wind — only
   the aerodynamic drag couples to wind, as intended.

On `reset()`, `self.wind.reset()` is called alongside the propwash re-seed;
parameters and steady wind are preserved.

### Config setters

`RealisticPhysics` exposes three setters that delegate to `WindField`:

```rust
set_wind(steady: DVec3)
set_wind_turbulence(sigma: DVec3, tau: DVec3)
trigger_wind_gust(peak: DVec3, rise: f64, hold: f64)
```

These propagate through `Simulation::set_wind*` to every drone, including
drones spawned after the call (the simulation caches the steady wind and
applies it in `add_drone`).

### WASM / JS exposure

All three setters are exposed on `WasmSimulation` in `rust/src/lib.rs`:

```
set_wind(x, y, z)                           // steady vector m/s
set_wind_turbulence(sx, sy, sz, tx, ty, tz) // sigma + tau per axis
trigger_wind_gust(x, y, z, rise, hold)      // 1-cosine gust
```

---

## Calibration placeholders

The following coefficients are explicitly marked as **placeholders** pending
blackbox-log calibration. Until calibrated they are tuned by hand or left at
physically-motivated defaults.

| Coefficient | Location | Default | Notes |
|---|---|---|---|
| `c_h` | `AeroParams` (`aero.rs`) | `2.0e-3` | Hub-force coefficient. Calibrated via UIUC/Leishman; imperceptible at this value. |
| `hub_height_above_cog_m` | `AeroParams` | `0.015` | Hub moment arm z-offset. |
| `k_tl` | `AeroParams` | `7.0e-5` | Translational-lift fraction coefficient. |
| `tl_max_frac` | `AeroParams` | `0.06` | TL hard cap. |
| `vrs_jw_c0..c3` | `AeroParams` | `1.0, 0.0, -0.30, -0.15` | Johnson VRS cubic. Two-point fit only. |
| `vrs_onset_lambda`, `vrs_deep_lambda` | `AeroParams` | `-0.15, -2.0` | VRS window bounds. |
| `propwash_torque_scale` | `AeroParams` | `0.12` | Torque noise amplitude. |
| `ANG_DAMP_K0`, `ANG_DAMP_K1` | `realistic.rs` consts | `0.458, 4.566e-4` | RPM-scaled angular damping; two-point fit at hover/full-throttle RPM. |
| Gyro structured noise harmonics | `imu.rs` (`C1`, `C2`, `C3`) | `0.006, 0.0018, 0.0048` | Conservative placeholder (~1200× below spec); needs calibration against a strapped-down Blackbox throttle sweep. |

The full fittable surface is `AeroParams`; `Default::default()` reproduces
the pre-refactor constants. The headless CMA-ES tuner targets this struct.

---

## Validation harness

Source: `rust/tests/validation_fingerprint.rs` and
`rust/tests/validation_metrics.rs` (from `sprint/validation`).

### fingerprint tests (`validation_fingerprint.rs`)

10 snapshot tests, one per drone. Each test:

1. Arms at z = 50 m (above terrain, god_mode on).
2. Full throttle for 1.0 s (500 steps at 500 Hz, `DT = 1/500`).
3. Records the mean over the last 0.5 s (250 steps):
   - `mean_rpm` — mean motor RPM across all motors
   - `mean_current_a` — mean battery current (A)
   - `mean_vz` — mean vertical velocity (m/s)

Tolerance: **±5% relative** on each metric (±0.5 m/s absolute floor for vz).

These are the regression gate for physics changes. Any `rust/src/` change that
shifts these values by >5% will fail and prompt a re-pin.

**How to re-pin:**

```sh
cd rust
cargo test --test validation_fingerprint -- --nocapture
```

Copy the "actual" column values to the golden literals in
`rust/tests/validation_fingerprint.rs`. Re-pin only when the shift is
**intentional** (e.g. a new aero term) — unexpected shifts mean a regression.
Use the `/physics-fingerprint` skill to walk through this process.

### metrics tests (`validation_metrics.rs`)

23 tests across 9 drone configs (micro\_whoop.json, micro\_whoop preset,
cinelog35 preset, cinelog35\_v2.json, mini\_freestyle.json, nazgul5\_v3.json,
ft5\_mkii.json, evoque\_f6.json, helion10.json) — not every drone has all four
metrics; the split is: TWR (all 9), hover% (8), flight time (4), climb rate (3).

**Tolerance rationale:**

- **TWR** — ±15% relative for most drones (±30% for micro\_whoop which uses a
  wider spec due to uncertainty in the 1S bench data). Static thrust formula is
  well-understood; tolerance absorbs rounding in `max_thrust` JSON values.
- **Hover throttle** — per-drone absolute range of ≈ ±0.15 around the
  analytical value. Computed analytically
  (`sqrt(hover_thrust / max_thrust)`) to avoid PID-airmode instability in
  simulation.
- **Climb rate** — ±50% relative + absolute floor. Measured over 5 s of full
  throttle; wide to catch catastrophic regressions (sign flip) without noise
  failures from PID oscillation.
- **Flight time** — ±60% or per-drone wider bounds. Analytical
  steady-state; spec values are "typical pilot" not physics-maximum.

### Diagnostic harness

`rust/examples/vibe_trace.rs` — the native hover-vibration diagnostic. Runs a
god-mode airborne hover → throttle steps → roll step and reports per-axis gyro
AC-RMS, motor saturation %, mean current, and roll-step rise/overshoot. Used
to measure the cinewhoop gyro-delay fix and to detect new limit cycles.

```sh
cargo run --example vibe_trace -- ../frontend/drones/cinelog35_v2.json
cargo run --example vibe_trace -- ../frontend/drones/nazgul5_v3.json
```

Runs are deterministic (fixed seed).

### Running the full gate

The gate-check skill (`/gate-check`) runs all cargo targets (not `--lib`
alone) so integration tests such as `validation_fingerprint` cannot silently
regress. The `validation_fingerprint` tests live under `rust/tests/` and are
excluded from `cargo test --lib`.

---

## Known feel issues & fixes

### Cinewhoop hover vibration (gyro transport delay)

**Status:** fixed. Committed to `imu.rs` at `8c967ab`.

**Symptom:** small ducted cinewhoops (`cinelog35_v2`, `cinelog35`,
`toothpick_3in`) vibrated violently at stock PIDs even at hover, drew absurd
current (40–75 A), and barely responded to throttle. Larger craft
(`nazgul5_v3`) were unaffected.

**Root cause:** phase-margin collapse in the gyro→PID rate loop. The simulated
IMU applied a **2-sample (2 ms) transport delay** before the rate PIDs. At the
30–100 Hz where small, low-inertia, high-authority cinewhoops close their rate
loop, 2 ms is ~25–40° of additional phase lag — enough to push the loop past
its stability margin into a sustained limit cycle railing the motors. A real
8 kHz-gyro / 1–2 kHz-PID FC has ~0.5–1 ms of sample→filter→actuation
latency, so **1 sample (1 ms) is also the more realistic value.**

**Fix:** `imu.rs` `delay_samples` 2 → 1. The comment at the field explains the
rationale and cross-links this document.

**Secondary fix:** `cinelog35_v2` had an asymmetric tune leftover from an
incomplete revert (`pitch` P/I/FF ~1.5× `roll` on a symmetric airframe).
Brought `pitch` := `roll` (`P38 I102 D38 FF101`).

**Evidence from `vibe_trace`:**

| Drone | Gyro RMS R/P/Y before | Current before | Gyro RMS R/P/Y after | Current after |
|---|---|---|---|---|
| cinelog35_v2 | 0.61 / 120.4 / 0.48 deg/s | 75 A | 0.65 / 0.99 / 0.48 | 4.0 A |
| cinelog35 | 6.31 / 4.19 / 135.7 | 39 A | 0.36 / 0.41 / 0.49 | 3.9 A |
| toothpick_3in | 0.52 / 0.59 / 142.3 | 28 A | 0.36 / 0.40 / 0.39 | 2.1 A |
| nazgul5_v3 | 0.34 / 0.39 / 0.47 (clean) | 12.6 A | 0.33 / 0.35 / 0.39 | 12.6 A |

**Why rejected fixes failed:**
- A global BF-style ~100 Hz gyro PT1 *adds* lag — opposite of what the
  margin-starved loop needs.
- Raising D ≥ 44 reintroduces a high-frequency limit cycle (D differentiates
  the gyro noise floor). Stable D window is ~29–40.

**Residual:** `cinelog35_v2` throttle-transient buzz at hard punch (0.45→0.75
step). Far milder than the baseline limit cycle. Candidate for flight-test; may
be helped by trimming its `total_mass_g` from 512 g toward the real AUW
(~340 g).

Full root-cause analysis: `docs/research/cinewhoop-vibration.md`.

---

## Appendix: wind-integration patch steps (historical)

`docs/history/wind-integration-patch-guide.md` (originally `WIND_INTEGRATION.md`
at the repo root) was written as a *proposed unapplied patch* guide when wind.rs
was first committed (base `sprint/wind`, commit `5591762`). **The patch is now
fully applied** — `WindField` is wired into `RealisticPhysics` and all three
setters are live. The document's implementation steps describe exactly what was
applied; the step-by-step instructions are no longer needed for applying the
patch, but are preserved in `docs/history/wind-integration-patch-guide.md` for
historical reference.

Discrepancies from the original patch guide that were resolved in the final
implementation:

- The guide offered a `wind_time: f64` field + `sample(pos, t)` API, and
  recommended switching to `sample_now`. The final code uses `sample_now`
  and no `wind_time` field.
- The guide showed `§4b` WASM wrappers as a follow-up task. These are
  implemented in `rust/src/lib.rs` (`WasmSimulation::set_wind`,
  `set_wind_turbulence`, `trigger_wind_gust`).
- `trigger_wind_gust` on `WasmSimulation` passes `rise` and `hold` directly
  (no drone-id parameter), consistent with the fleet-broadcast pattern.
