# Plan: physics realism + real-drone data pipeline

Agreed 2026-06-11 evening. Two tracks; A is sequential (the steps interact
in the forces pipeline), B is independent. Commit per step, run
`cd rust && cargo test` after every physics step, rebuild wasm
(`wasm-pack build --target web` in rust/) once per push of frontend-visible
changes. Flight-test feedback gates final tuning numbers.

Status:
- [x] A1 groundwork: `MotorStepOutput.reaction_torque_nm = kt·(I−I0)`
      exposed in motor.rs (commit 7cd6e22). Not yet consumed.
- [x] A1 real yaw torque (281a273). Retune deviation: whoop keeps its old
      yaw gains — instantaneous authority (kt·V/R per duty) carries its
      loop, and the planned ×3.7 saturates the mix on gyro noise; cinelog
      ×0.36, 5" ×0.42 as planned. Yaw tracking within 1% on all presets.
- [x] A2 prop unloading (700baff), climb-settles test included.
- [x] A4 orientation drag (02d4b22), edge-on fraction 0.35 pending flight
      test.
- [x] A5 ground effect (bd11ec1): GROUND_EFFECT_FACTOR rewired as the cap,
      GROUND_EFFECT_DISTANCE deleted.
- [x] A3 propwash (8b254a4): VRS torque burble + thrust flutter,
      deterministic per-engine rng, 0.3 amplitude pending flight test.
- [x] Track B merged (f96f116): fitter (b3b99e6), five drone JSONs +
      schema-guard test (e928a18), drone-manager loading (0220ce6),
      import/export (9d97315), derived stats (b468984). Deviations: fitter
      uses the torque-balance current form I = 0.15·V·d²/R + I0·d(1−d²)
      (idle drops out of the prescribed chain); big motors' idle clamps to
      0 and the Air65 absorbs 1.24 A idle (its motor_idle raised to 0.055);
      chimera7 battery C taken as 9 (listed 17.5C implausible); FT5 bench
      table is for the T5143S prop while the JSON keeps stock props.
- [ ] Flight-test pass over the Verification list.

Context for a fresh session: dossiers + factory thrust tables in
`DRONES.md`; preset examples in `rust/src/presets/`; engine in
`rust/src/physics/realistic.rs` (forces in `calculate_forces`, per-step
power in `update_power_train`, contact in `apply_ground_contact`);
`PHYSICS_IMPROVEMENTS.md` has the broader missing-list. A background-agent
session limit blocked delegation on 2026-06-11 — if limits are back,
Track B parallelizes cleanly into a worktree agent (do NOT let it touch
rust/src/physics/, rust/src/motor.rs, or rust/pkg).

## Track A — physics realism (sequential, in this order)

### A1. Real yaw torque (replaces `thrust * 0.01 * direction`)
- realistic.rs: add engine field `motor_reaction_nm: [f64; 4]`; fill in
  `update_power_train` from `out.reaction_torque_nm`; in
  `calculate_forces` replace the fake with
  `torque.z += reaction * motor_config.direction as f64`.
  Keep the existing `direction` sign convention (mixer already assumes
  +direction motor spin-up → +z torque); the physical minus sign is
  absorbed by it.
- Expected authority shifts at full throttle (kt·(V·0.15/R − I0) vs
  0.01·max_thrust): whoop drops to ~27% of old, 5" rises ~2.4×,
  cinelog in between. Yaw PID/FF per preset must be rescaled by the
  inverse ratio (whoop yaw gains ×~3.7, 5" ×~0.42); iterate until
  `test_all_presets_track_commanded_rates` passes with margin. The
  braking-transient yaw kick (negative reaction on throttle chop) is
  real — keep it.

### A2. Airspeed-dependent thrust (prop unloading)
- In `update_power_train` (state velocity/orientation available):
  axial inflow `v_a = state.linear_velocity · (orientation * Z)`;
  pitch speed `v_p = (rpm/60) · props.pitch · 0.0254` (m/s);
  `motor.thrust = out.thrust_n * clamp(1 − v_a / max(v_p, ε), 0.0, 1.15)`.
  At hover v_a≈0 → unchanged (ground/hover tests unaffected); climbing at
  pitch speed → zero thrust (top speed now emerges from the prop);
  descending gives ≤ +15%. Current draw correction is second-order —
  document as not modeled.
- Add a test: level full-throttle flight settles at a finite speed below
  pitch speed; static thrust unchanged.
- NOTE: turtle mode reverses thrust sign downstream (thrust_sign array) —
  apply the inflow factor before the sign flip; clamp ≥ 0 keeps reversed
  math sane.

### A4 (do before A3). Orientation-dependent drag
- Replace scalar drag in `calculate_forces`: transform velocity to body
  frame, per-axis `F_i = −½·ρ·Cd·A_i·|v_i|·v_i` with `A_z =
  cross_sectional_area` (disc plane), `A_x = A_y = 0.35 ·
  cross_sectional_area` (edge-on), rotate force back to world. Same Cd.
  0.35 is a starting guess — flight test. Whoop ducts are draggier
  edge-on (maybe 0.5 for ducted; tie to a future prop-geometry layer).
- Terminal velocities change; preset drag numbers may need touching
  (flat-fall terminal ~unchanged, forward-flight drag drops).

### A5. Ground effect
- In `update_power_train`: `h` = CoG height above `terrain.height_at`
  minus ~half frame height, `R` = prop radius; classic
  `T *= min(1/(1 − (R/(4h))²), 1.25)` for `h > R/2`, fading to no boost
  by `h > 1.5 · prop diameter`. Cheap, per-step, all motors equally
  (per-motor h over slopes is overkill).
- Re-wire or delete the dead `GROUND_EFFECT_*` constants (ROADMAP C4).

### A3. Propwash (last — feel-tuning heavy)
- VRS-ish condition: descending into own wake — `v_a < −2 m/s` AND
  horizontal speed < ~1.5·|v_a|. Intensity ramps 0→1 over v_a −2→−6 m/s,
  scaled by disc loading (weight / total prop area) relative to a 5".
- Effect: PT1-filtered (~15 Hz) zero-mean noise torque on roll/pitch with
  amplitude `intensity · weight · arm_length · 0.3`, plus ±10% thrust
  flutter. Deterministic xorshift/LCG seeded per engine (tests stay
  reproducible; do NOT use Imu's rng).
- The gyro feels it through the existing IMU path → D-term activity,
  audible in motor audio via RPM flutter. Flight test the 0.3.
- Wall effect: deferred until the world has walls/obstacles.

## Track B — real drones as data (parallelizable)

### B1. tools/fit_motor_bench.py (stdlib only)
- Input: rows (throttle %, grams, amps) + kv + cells, from DRONES.md
  tables. Model contract (motor.rs): full duty at nominal V settles at
  0.85·kv·V where thrust = max_thrust; full-throttle current =
  V·0.15/R + idle. Fit: max_thrust from 100% row; R from least-squares on
  current over rows (duty ≈ sqrt(thrust fraction) per row — our duty→ω²
  mapping); idle_current_a from lowest-throttle residual. Print fitted
  params + modeled-vs-bench table per drone.

### B2. frontend/drones/*.json — five DroneConfigs
- air65, cinelog35_v2, ft5_mkii, chimera7_pro, nazgul5_v3 from DRONES.md.
- Schema guard: rust unit test that `serde_json` round-trips one JSON via
  `include_str!` (glam DVec3 = [x,y,z] arrays!).
- Motor params from B1 fits; positions ±45° X from wheelbase/2,
  directions 1,−1,1,−1; total_mass_g = AUW; camera fov_deg DIAGONAL
  (RaceCam R1 165° horizontal → ~171° diagonal; DJI 155 as-is).
- FC tunes: CineLog35 V2 uses GEPRC's official BF CLI PIDs (in DRONES.md
  — our gains are BF units now). Others scale from nearest preset class;
  chimera7 gains down by inertia ratio ~(327/245)², max rates ~500 deg/s.
  rotor_inertia scales ~(prop diameter)⁴ from preset anchors.
- avionics_power_w: whoop 2, analog 5", ~6, O3/O4 ~10.

### B3. Dynamic loading
- Load frontend/drones/*.json (import.meta.glob), list them in the drone
  manager (N) next to wasm presets, spawn via existing
  `add_drone_from_json`. Keep main.js droneConfigs Map semantics.

### B4. Import/export UI (configurator)
- Export: download active drone's live config JSON. Import: file picker →
  validate → applyActiveConfig path; surface parse errors.

### B5. Derived stats + sanity checks (configurator, live)
- TWR = Σmax_thrust/(g·mass); hover throttle ≈ sqrt(1/TWR) (duty→ω²→T);
  est. hover current from V·(1−0.85·duty_h)/R model + idle ×4 + avionics;
  flight time = capacity/hover current; disc loading.
- Red warnings: TWR < 1.5, hover > 60%, flight < 2 min or > 30 min,
  C·capacity < 3× hover current.

## Track C — VelociDrone catch-up (easy wins, in this order)

Added 2026-06-13 after the VelociDrone physics research
(`docs/research/velocidrone-physics/`). These are the gaps where we are behind
and can catch up cheaply. Same discipline as Track A: commit per step,
`cd rust && cargo test` after each, BF-facing surfaces stay verbatim per
`BETAFLIGHT_ALIGNMENT.md`. Net finding: we are at parity or ahead on motor /
battery / per-axis drag / propwash; the real distance is the items below plus
the BF C# port (out of scope here) and empirical validation.

Status:
- [x] C1 wind → drag (dbcf0ed): air-relative velocity in `calculate_forces`,
      stepped per tick, reset, engine setters, 2 smoke tests.
- [x] C1b wind exposure (13b2b11): WASM set_wind/set_wind_turbulence/
      trigger_wind_gust → Simulation fan-out (+ inherited by drones spawned
      later) → EngineType. Weather panel (Z) WIND section: Speed/Dir/Turb +
      Gust; presets carry wind. Sim-level drift test.
- [x] C2 KISS/QuickRates/FL1 rates: stored as **raw BF u8** (rc_rate/rc_expo/
      super_rate) with per-axis `curve`; all 5 `apply*` verbatim from rc.c; FL1 =
      Raceflight. Blackbox export now emits raw integers directly (true 1:1).
      Decisions/deviations: (a) per-axis `curve` kept to avoid call-site churn;
      (b) preset center-sensitivities snapped to the BF rcRates×10 grid
      (round-half-up: whoop/freestyle yaw 65→70, freestyle roll 75→80, cinelog
      roll 45→50) — full-stick max unchanged so rate-tracking tests stay green;
      (c) tuning panel edits raw integers — per-type display scaling (show 1.20
      for rcRates 120) is a follow-up (C2b); (d) `quick_rates_rc_expo` defaults
      true, not yet exposed in the panel. 11 drone JSONs migrated. Verified:
      233 rust tests + 490 JS tests green, prod build clean, wasm rebuilt.
- [ ] C3 ESC layer (note: drone JSONs already carry an `esc` block — investigate
      what's wired before adding duty-slew/braking).

### C1. Wind → drag (FINISH the built-but-unwired module)
- `rust/src/wind.rs` `WindField` is complete + tested + registered but nothing in
  `realistic.rs` consumes it. VelociDrone doesn't even document wind, so finishing
  this puts us ahead. The full line-anchored patch is `WIND_INTEGRATION.md`.
- Minimal coupling: drag must act on air-relative velocity. In
  `calculate_forces` (drag block ~line 767) compute
  `v_air = linear_velocity − wind.sample_now(position)` before rotating to the
  body frame; everything else (thrust/gravity/torque) unchanged. Advance
  `self.wind.step(dt)` once per tick before `calculate_forces()` (~line 998);
  `self.wind.reset()` in `reset` (~line 1041). Add `wind: WindField` field +
  `WindField::new(WIND_SEED)` in `new`/`clone_for_prediction`, plus
  `WIND_SEED` const near `PROPWASH_SEED`.
- Engine setters `set_wind` / `set_wind_turbulence` / `trigger_wind_gust`
  (inherent on `RealisticPhysics`). WASM/JS exposure on `WasmSimulation` is a
  follow-up (C1b), not required for the physics coupling.
- Test: strong steady crosswind → hovering armed quad drifts downwind; zero
  wind + zero turbulence → bit-identical to pre-patch (default field is lightly
  turbulent, so the bit-identical test must zero turbulence explicitly).

### C2. KISS / QuickRates / FL1 rate curves
- Gap: VelociDrone ships QuickRates, Actual, KISS, FL1; we have Actual +
  Betaflight-classic (`rust/src/rates.rs`, clean `RateCurve` enum dispatch). The
  `RateConfig` struct already carries every field these need
  (`rc_rate`, `super_rate`, `expo`, `center_sensitivity`, `max_rate`). Pure math
  — no physics-loop integration, since rates only feed the PID setpoint.
- Add `RateCurve::{Kiss, Quick, Raceflight}` and a formula branch each in
  `target_rate_deg_s()` and `max_rate_deg_s()`. **Formulas verbatim from
  `betaflight/src/main/fc/rc.c`** (`applyKissRates`, `applyQuickRates`,
  `applyRaceflightRates`) so tunes transfer 1:1 — this is the
  `BETAFLIGHT_ALIGNMENT.md` rule. NOTE: VelociDrone's "FL1" = FlightOne ≈
  Raceflight (`RATES_TYPE_RACEFLIGHT`); confirm the mapping when implementing.
- Per-curve unit tests mirroring the existing Actual/BF tests (zero-stick→0,
  full-stick→max, expo softens center, odd symmetry). Wire the new variants into
  the `T` tuning-panel curve selector (`rates_type`-style, all axes).
- Follow-on (C2b, not "easy"): three rate profiles per model like VelociDrone —
  needs state plumbing + an aux-channel switch, deferred.

### C3. Wire the (dead) ESC block + add active braking — DESIGN LOCKED 2026-06-13
- FINDING: `EscConfig {deadband, min_throttle, max_throttle, throttle_curve,
  response_time}` already exists on `DroneConfig` (drone.rs) and is populated
  per-drone in all 11 JSONs, but has ZERO consumers — fully dead. So C3 is
  "wire it up + add braking", not "build from scratch".
- The stage sits in `update_power_train`, per motor, just before
  `motor.step(duty, …)` (~realistic.rs:653); collective `throttle_curve` applies
  to `throttle` before the mixer (~:523).
- Decisions (from the C3 interview):
  - **Active braking: YES** — add a new `EscConfig.braking` field (0 = coast,
    1 = hard brake). When commanded duty < current effective duty, apply extra
    spin-down torque so chop is faster than the bare `k_q·ω²` coast. THE feel
    win (snappier throttle, punchier dives). Add to struct + 11 JSONs + presets.
  - **throttle_curve: WIRE IT** — ESC throttle map (curve>1 = gentler low-end),
    applied to collective throttle. Document the divergence from BF's FC-side
    thr_mid/thr_expo (update BETAFLIGHT_ALIGNMENT — it currently lists thrust
    linearization as "probably never").
  - **Duty floor: ESC = final clamp** — ESC applies `[min_throttle,
    max_throttle]` as the LAST stage; `fc.motor_idle` stays the airmode floor
    upstream (mixer). Matches real hardware (ESC has final say).
  - **Realism over neutrality** — let the bench-authored esc values take effect
    everywhere; ACCEPT feel changes and re-pin affected tests (rate-tracking,
    hover-throttle, propwash). NOT retune-neutral. Expect to touch preset/JSON
    tunes and the pinned-number tests; flight-test after.
  - `response_time`: PT1 duty slew (tau = response_time); augments rotor inertia
    (small extra lag), not a replacement. `deadband`: duty below it → 0.
- Likely a new `rust/src/esc.rs` holding per-motor slew state, called from
  `update_power_train`. cargo test (+ retunes), then wasm rebuild + flight test.

## Verification
- cargo test green after every A step (retunes included).
- Flight test list for the user: yaw feel per preset (A1), punch-out
  taper + top speed (A2), dive acceleration (A4), low hover float (A5),
  fast-descent wobble (A3), each new drone JSON hover + flip.
- /audiolab: blackbox replay of an A2/A3 flight should sound right
  (RPM flutter under propwash).
- Track C flight feel: downwind drift + gust shove (C1), each new rate curve
  feels right end-to-end against a real-quad profile (C2), snappier throttle /
  faster spin-down without desync weirdness (C3).
