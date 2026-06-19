# Test Audit — HIGH-VALUE / KEEP

Generated 2026-06-19. All paths relative to repo root.

---

## Rust integration tests (rust/tests/) — ALL DO-NOT-TOUCH

These run via `cargo test` and pin actual physics math at ±5% tolerances.
Any silent regression in motor, battery, filter, or collision logic shows up here.

- **rust/tests/validation_fingerprint.rs** — HIGHEST PRIORITY.
  Per-drone golden table: mean RPM, battery current, vertical velocity after a 1-s
  full-throttle burst across 9 drones (presets + JSON). Catches any motor/ESC/PID/
  battery-model change that alters flight behavior. ±5% tol, ±0.5 m/s abs for vz.
  Re-pinning requires deliberate decision; do not auto-accept.

- **rust/tests/rates_curves.rs** — Rate-curve reference values.
  Pins Actual, Betaflight, KISS, QuickRates formulas to hand-computed reference
  points mirroring betaflight/rc.c. A refactor that changes any curve feel fails here.
  Includes full-stick independence of expo, mid-point reference values, and symmetry.

- **rust/tests/battery_sag.rs** — LiPo OCV curve + sag model.
  Pins monotonicity, endpoint clamp, interpolation between knots, sag-at-max-C
  relationship, and pack voltage scaling with cell count. Core to discharge modeling.

- **rust/tests/test_filter_bite.rs** — PT1 filter attenuation verification.
  Asserts the gyro LPF (150 Hz) and D-term LPF (100 Hz) actually attenuate
  400 Hz noise by ≥2× (amplitude), and the D-term chain by ≥10×. Guards the
  Epic 1 gyro-noise + filter chain interaction.

- **rust/tests/world_collision.rs** — Collider install/replace/clear API + torus gate.
  Exercises `set_world_colliders` end-to-end. Covers point_hit, replace-not-append,
  and that colliders installed after drone spawn still reach the drone engine.

- **rust/tests/drone_json_schema.rs** — DroneConfig deserialization from JSON.
  All 11 drone JSON files are parsed and validated for required fields. Catches
  field renames, missing defaults, and type errors before they reach WASM runtime.

- **rust/tests/validation_metrics.rs** — Complementary simulation metrics (checked
  but not detailed above; assumed coverage of steady-state / hover metrics).

- **rust/tests/test_mqtb_calibration.rs**, **rust/tests/test_uiuc_calibration.rs**,
  **rust/tests/test_throttle_sweep.rs** — Calibration dataset and sweep regression
  guards. Keep together with validation_fingerprint.

---

## JS vitest tests — HIGH-VALUE / KEEP

### Race & scoring logic

- **frontend/src/race.test.js** (545 lines) — HIGHEST PRIORITY JS.
  Full RaceTracker exercised: gate axis geometry, segment-crossing math, sequencing
  (ordered gates, no skipping), lap timing, split recording, best-lap seeding and
  persistence across reset, multi-gate-crossed-in-one-tick lag fix (M1 regression
  guard), single-gate loop, DNF state, snapshot isolation. Also covers turn markers
  (flag/pylon): correct-side advances, wrong-side cut rejected, `wrongSide` event.
  Any refactor of race.js without passing this suite will silently break scoring.

- **frontend/src/gate-banked.test.js** — Pitched/banked gate crossing geometry.
  Pins `gateNormal` 3-D normal vector construction (yaw+pitch, roll ignored),
  sign conventions (+pitch → +z, −pitch → −z), backward compat for yaw-only gates,
  and `segmentCrossesGate` against a 45°-pitched gate. Guards the CRITICAL-RISK
  normal-vector sign flip documented in the file header. DO-NOT-TOUCH.

- **frontend/src/gate-types.test.js** — Gate type vocabulary and normalizeGate.
  Pins fly-through vs turn-marker classification, backward-compat unknown→square,
  `leftVector` perpendicularity, normalizeSide, and that normalizeGate never
  mutates its input. Shared by scorer and renderer.

- **frontend/src/race-modes.test.js** — CountdownTimer, mode configs, checkRaceFinish,
  checkRaceDnf, formatSplitDelta, computeSectors. Pins all race-mode finish
  conditions (TIME_TRIAL / N_LAPS / GATE_RUSH), sector delta math, and DNF gating.

- **frontend/src/course-store.test.js** — Best-lap persistence (localStorage).
  Pins course×drone key isolation (regression guard for the drone-only-key bug),
  faster-only overwrite, clear-one-leaves-others, invalid-input rejection.

### Physics parameters & feel overrides

- **frontend/src/rate-curve.test.js** (376 lines) — JS rate-curve port vs Rust.
  Reference values mirror rust/tests/rates_curves.rs. Covers all 5 curves (actual,
  betaflight, kiss, quick, raceflight): zero-stick=0, odd-symmetry, monotonicity,
  max-rate=full-stick, clamping, string-typed DOM inputs, extreme parameter combos.
  Any drift between JS and Rust rate math fails here.

- **frontend/src/feel-overrides.test.js** — dramaticRates flag and rate math.
  Verifies the flag passes through unchanged when off (all 3 axes), applies correct
  delta (+rc_rate 7→8, +super_rate 67→77) when on, and that exact deg/s values match
  hand-computed Actual-curve formula (142.8/164.0 at stick=0.5). Regression guard for
  the feel override wiring in drone-state.js.

- **frontend/src/physics-overrides.test.js** — `window.fpvPhysicsOverride` API.
  Pins null-safe access (non-object, null, undefined, missing key all return null),
  falsy 0/false are NOT treated as null. Guards the debug-hook contract used by
  verify-sim and headless tests.

### Filter system

- **frontend/src/fpv-filter.test.js** — FILTER_PARAMS schema invariants.
  Pins: every param has id/label/min/max/def/scope/bank; min≤def≤max for all params
  (in-range defaults); unique IDs; 3 filter modes. Guards the filter lab + sim
  param contract. A param added out of range would silently corrupt user sessions.

- **frontend/src/fpv-filter-guard.test.js** — FpvFilter constructor without localStorage.
  Guards the specific regression (localStorage.getItem in constructor without
  try/catch) that caused crashes in Worker/SSR contexts. Also pins mode=none default,
  saved-mode restore, and invalid-saved-mode fallback.

### Autotune (PID analysis)

- **frontend/src/autotune.test.js** (447 lines) — Full autotune pipeline with
  synthetic 2nd-order and 1st-order responses. Pins: findSteps detects/ignores/
  merges correctly; measureStep recovers overshoot%, riseMs, settleMs, ssErr;
  aggregateMeasures uses median and filters invalids; suggestGains direction
  (heavy ringing → lower P/raise D; sluggish → raise P/FF; high ssErr → raise I)
  and 25%-per-run + absolute clamping. analyzeFrames end-to-end leaves unchanged
  axes alone and fitQuality in [0,1].

### Serialization round-trips

- **frontend/src/tune-store-roundtrip.test.js** — Tune export/import fidelity.
  Full JSON-serialization round-trip (simulates config-file save/load), deep-clone
  isolation (post-export mutations don't leak), overwrite-not-merge semantics,
  active-index preservation, and hostile-payload robustness (bad activeIndex,
  missing rates/pid, non-array, garbage input).

- **frontend/src/drone-json-schema.test.js** — All 11 shipped drone JSON files.
  Validates exact file list (guards accidental drone addition/removal), required
  fields, 4-motor X layout with ±45° symmetry, TWR ≥1.5, and that rate curve
  integers are u8-safe (0..255, rc_expo ≤100). This is the JS side of the Rust
  integration test and must stay in sync with rust/tests/drone_json_schema.rs.

- **frontend/src/maps-editor/map-doc.test.js** — MapDoc model create/read/write/JSON.
  Pins createMap dimensions (square + non-square), height/zone read-write, toJSON/
  fromJSON round-trip, object add/remove/update, and toTerrainSpec output shape.
  The map editor's entire persistence model depends on this contract.

### Signal processing

- **frontend/src/fft.test.js** — FFT/PSD correctness.
  Pins fft against DC and pure cosine reference values, realFft against hand-
  computed DFT for [1,2,3,4], psd peak bin accuracy, one-sided scaling (DC/Nyquist
  un-doubled, others doubled), frequency-bin spacing. Used by autotune spectral
  view and filter lab. Math errors here corrupt analysis displays silently.

- **frontend/src/blackbox-decimate.test.js** — Telemetry chart decimation.
  Pins min/max envelope (spike-preservation invariant — a lone +9000 spike must
  survive decimation), monotone-x, seriesRange with padding/fallback/NaN-filtering,
  valueToY clamping and degenerate-range centering, scrubWindow clamp/zoom. Guards
  the blackbox chart data pipeline end-to-end.

---

## Ranked recommendations (top 10)

1. `rust/tests/validation_fingerprint.rs` — only test that catches global flight-feel
   regressions across the full drone fleet; any physics PR without passing this is
   invalid.
2. `frontend/src/race.test.js` — entire lap timing, gate sequencing, DNF, and turn-
   marker scoring; a break here means races score wrong silently in production.
3. `frontend/src/gate-banked.test.js` — banked gate normal-vector sign contract; the
   header explicitly marks it CRITICAL-RISK. One wrong sign flips which direction
   counts as a valid pass.
4. `rust/tests/rates_curves.rs` — rate-curve formula parity with Betaflight; a feel
   regression shows up here before any user notices.
5. `frontend/src/rate-curve.test.js` — JS-side mirror of the Rust rate tests; drift
   between the two implementations would cause the tuning UI to show different
   numbers than what the sim actually flies.
6. `frontend/src/autotune.test.js` — gain suggestion direction tests; a sign flip in
   suggestGains would make the autotune raise P on an oscillating drone.
7. `rust/tests/battery_sag.rs` — OCV curve monotonicity and sag model; battery drain
   is used for voltage callouts and the battery-callout HUD.
8. `frontend/src/drone-json-schema.test.js` — fleet integrity guard; a drone with
   a TWR < 1.5 or out-of-range rate integers would deserialize silently and sink.
9. `frontend/src/tune-store-roundtrip.test.js` — config serialization; a regression
   here would silently corrupt user-saved tuning profiles on next load.
10. `frontend/src/fft.test.js` — math correctness for the spectral analysis pipeline;
    a wrong PSD scaling would show incorrect filter resonance in the filter lab.
