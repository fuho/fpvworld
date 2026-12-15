# Roadmap

Agreed sequencing (origin 2026-06-10; physics-realism tracks added
2026-06-11/13; consolidated 2026-06-21). Each track ends in a flyable,
committed state.

Cross-references:
- Physics internals: `docs/dev/physics-internals.md` — internals orientation
  doc; see also `rust/src/physics/realistic.rs`, `aero.rs`, `contact.rs`.
- Betaflight alignment detail: `docs/dev/betaflight-alignment.md` (see also
  `docs/dev/betaflight-alignment.md`).

---

## Status legend

| Mark | Meaning |
|---|---|
| `[x]` | Shipped, gate-green, committed to `dev` |
| `[ ]` | Open — not yet started or in flight |
| *(note)* | Deviation or caveat recorded at ship time |

---

## Track 1 — Flight feel (done 2026-06-10)

- [x] Per-preset aerodynamic drag: ½·ρ·Cd·A·v² from preset values; retired
      global `LINEAR_DRAG_COEFF`/`QUADRATIC_DRAG_COEFF` placeholders.
- [x] Per-preset FC tunes: PID gains derived from each craft's torque/inertia
      ratio; per-preset rates (whoop nimble, cinewhoop smooth, 5" fast).
- [x] Reduced passive angular damping in the realistic engine (PID does the
      work).
- [x] Stick deadzone in controller mapping.
- [x] Live tuning panel (T key): edit rates/PID of the active drone mid-flight.

---

## Track 2 — World & crashes (done 2026-06-11)

- [x] Ground friction + resting pose in physics (Coulomb friction, righting
      spring to nearest flat pose, restitution bounce; contact scales with
      weight on ground). Logic in `rust/src/physics/contact.rs`.
- [x] Crash detection on hard impacts (disarm + crashed flag + red flash cue).
- [x] Gate collision: gates moved into the physics world (`world.rs`, torus
      colliders, simulation-level collision pass); renderer draws from the sim.
- [x] Orbitable/zoomable global camera (OrbitControls, target tracks the
      active drone).

---

## Track 3 — Physics depth

- [x] Motor electrical model: back-EMF, winding resistance, rotor inertia,
      prop drag torque; rotors brake on back-EMF after disarm (`motor.rs`).
      (2026-06-11)
- [x] Battery model: voltage-vs-charge curve, sag under load, flight ends when
      empty; C-rating sets internal resistance (`battery.rs`). Live V/I/P chart
      panel in the right-stack UI. (2026-06-11)
- [x] Propwash / VRS turbulence on descent into own wake: PT1-filtered
      roll/pitch torque noise + thrust flutter, deterministic per-engine xorshift
      RNG seeded with `PROPWASH_SEED`; torque scale 0.12 (reduced from the
      original 0.3 placeholder). Logic in `rust/src/physics/aero.rs`.
      (2026-06-11)
- [x] Damped light, TPA, anti-gravity (default-off, T-panel BF FEATURES
      section). (2026-06-13)
- [x] Ground effect: image-rotor model in the engine; old `GROUND_EFFECT_*`
      constants deleted. (2026-06-11)

---

## Track 4 — World detail

- [x] Terrain: heightfield hills/valleys in the physics world, rendered from the
      same grid; slope-aware ground contact. (2026-06-11)
- [x] Procedural asset library (now 57 generators in category modules under
      `src/assets/`, barrelled through `world-assets.js`); superseded the
      original Kenney Nature Kit scatter plan.

---

## Track 5 — Betaflight alignment (done 2026-06-11)

- [x] Real BF rate curves: Actual Rates (default), Classic BF, KISS, QuickRates,
      Raceflight/FL1 — verbatim from `betaflight/src/main/fc/rc.c`
      (`applyKissRates`, `applyQuickRates`, `applyRaceflightRates`); all in
      `rust/src/rates.rs` with per-curve unit tests. Curve selector in T panel.
      *(Note: KISS/Quick/Raceflight shipped in the C2 sprint, not the original
      Track 5 window.)*
- [x] PID gains in BF-configurator units (exact PTERM/ITERM/DTERM/FF scales from
      `flight/pid.h`; `PID_MIXER_SCALING = 1000` folded in).
- [x] I-term relax: BF setpoint-mode formulation (15 Hz lowpass,
      40 deg/s threshold, roll/pitch only, I always allowed to unwind).
- [x] RC link model: input polling decoupled from monitor refresh (~250 Hz),
      FC latches frames at `rc_link_hz` (default 150), PT3 rc-smoothing between
      frames; measured controller update rate in the debug bar.
- [x] Angle/Horizon flight modes on aux1 (3-pos), Air Mode toggle on aux2;
      keyboard F cycles modes, B toggles airmode; HUD mode indicator;
      gravity-vector leveling that also rights an inverted quad.
- [x] Blackbox recorder: per-FC-loop recording (PID terms, gyro, setpoint,
      motors, RPM, battery), arm-to-disarm sessions, Betaflight `.bbl` export
      (L key) verified in Blackbox Explorer.

---

## Track 6 — Island world (done 2026-06-12)

- [x] Island map: fBm terrain, rim mountains, sea with visible water past the
      heightfield, concrete launch pad flush with the physics plateau.
- [x] Procedural asset library (15 generators at Track 6 ship → 57 now) +
      terrain-aware layout v2: footprint placement with plinths, valley-traced
      river with auto-bridges, lane hamlets, connected roads/wires/fences/trees.
- [x] World colliders live in the physics: layout's ~3300 shapes cross into the
      Rust sim (`set_world_colliders`), so scenery actually collides.
- [x] Real contact hull: body box (from drag areas) + four prop rims, impulse
      contacts, per-prop damage state.
- [x] Sun by real solar geometry at São Miguel, Azores: K panel with date/time,
      quick times, ±12 h shift slider; day/night lighting and a drone-following
      shadow frustum (~3.5 cm/texel).
- [x] Static scenery batched into ~25 draw calls (was ~5000 meshes ≈ 22 ms of
      draw-call overhead per frame).
- [x] Rust gap tests: multi-drone add/remove lifecycle + terrain edge cases
      (14 tests).
- [x] Shadow coverage beyond 70 m of the drone (two-light cascade, 1200 m /
      2048 px wide at intensity 0 — shadow map only, no extra diffuse).
- [x] Prop-damage visuals/HUD; thrust derating already existed.

---

## Track 7 — Cockpit UX (done 2026-06-13)

- [x] All drones are JSON configs (`frontend/drones/*.json`, 11 files); the
      whole library spawns at startup on slots 1–8.
- [x] Configurator auto-applies on field commit; per-row R + Reset All restore
      the drone's spawn-time config.
- [x] Clean-feed mode (H): hide all HUD/UI except camera view + hint line.
- [x] Every discrete action mappable to TX buttons/switches (ROLE_ACTIONS
      registry — one map to extend).
- [x] FPV video-link filters (X, mappable): digital 720p and analog 480-line
      CVBS looks, rendered at link-native resolution.
- [x] Top menu bar: registry-driven panel/feature launcher, every item also a
      TX-mappable action; shared window-chrome gives panels draggable/resizable
      titlebars with persisted state, plus fullscreen.
- [x] `/library` (also `/assets`) 3D browser: eyeball each generator — 1 m
      grid + axis triad, size/collider readout, collider-wireframe overlay, seed
      re-roll; reachable from the Help menu.

---

## Blackbox / tuning — shipped

- [x] Log flight-mode flags as blackbox S frames (mode strip in the viewer).
      (2026-06-12)
- [x] Blackbox replay rig for sound tuning: `/audiolab` page feeds `.bbl`
      sessions through `motor-audio.js` with live knobs, plus scripted
      synthetic profiles — hover/punch/flips/propwash/sweep. (2026-06-12)
- [x] Tune profiles: named PID+rates snapshots per drone, swappable in flight
      (J key / TX `tune` switch / T-panel selector), persisted per drone and
      bundled into the config JSON export. (2026-06-13)
- [x] In-sim autotune prototype: step-response analyzer (all axes, full PIDF)
      over `get_blackbox_frames`; rise/overshoot/settle/ringing/ssErr →
      suggested gains via transparent heuristics. Passive flight buffer or an
      active scripted acro test maneuver. O-panel with per-axis report + fit
      quality. (2026-06-13)
- [x] Headless native Rust auto-tuner (`cargo run --bin autotune`): Nelder-Mead
      optimization of P/I/D/FF on all axes against the real sim plant
      (balanced/racy/smooth profiles); `--bbl` exports the tuned flight as a
      Betaflight `.bbl`. Binary at `rust/src/bin/autotune.rs`. Closes the
      "headless tuner" design item from
      `docs/tuning/autotune-and-tuning-analysis.md`. (2026-06-21)
- [x] `rc_link_hz` / level strength / angle limit knobs in the tuning panel.
      (2026-06-12)

---

## Cross-cutting — shipped

- [x] Drone configurator panel (C key): edit mass/frame/motors/props/battery
      of the active drone live, tuning-panel style. (2026-06-11)
- [x] Render drones at true physical size; visuals match colliders. (2026-06-11)
- [x] Motor audio synthesized from per-motor RPM + load (M to toggle, auto-on
      at first arm; `maxRPM = voltage × kv` so sag drops pitch). (2026-06-11)
- [x] Perf readout: render FPS, sim steps/s, sim load % in the debug bar;
      sim load ~0.1% at 1 kHz. (2026-06-11)

---

## Active physics-realism roadmap

Sourced from `docs/history/plan-physics-data.md` (2026-06-11/13), merged here as the
single forward-looking plan. Track A is sequential (steps interact in the
forces pipeline). Track B is independent. Track C are VelociDrone catch-up
wins. Commit per step; run `cd rust && cargo test` after every physics step;
rebuild WASM (`wasm-pack build --target web` in `rust/`) per push of
frontend-visible changes.

See `docs/dev/physics-internals.md` for internals orientation and
`docs/dev/betaflight-alignment.md` for alignment rules.

### Track A — Physics realism (sequential; steps A1–A5 shipped, C3 shipped)

All steps below are shipped and gate-green. The remaining open item is the
flight-test validation pass.

- [x] **A1. Real yaw torque** — `motor_reaction_nm` field populated in
      `update_power_train` from `MotorStepOutput.reaction_torque_nm = kt·(I−I0)`;
      consumed in `calculate_forces` replacing the old `thrust × 0.01 × direction`
      fake. Yaw gains rescaled per preset (whoop retains old gains due to
      instantaneous authority; cinelog ×0.36, 5" ×0.42). Yaw tracking within
      1% on all presets. (commits 7cd6e22, 281a273)
- [x] **A2. Airspeed-dependent thrust (prop unloading)** — axial inflow per
      motor computed in `update_power_train`; per-motor inflow factor
      `clamp(1 − local_inflow / pitch_speed, 0.0, 1.15)`; applied before the thrust
      sign flip; pitch rate produces a per-motor inflow asymmetry. Climb-settles
      test included. (commit 700baff)
- [x] **A4. Orientation-dependent drag** — body-frame per-axis drag with
      `edge_on_area_fraction` (default 0.35, pending flight-test confirmation;
      field in `AeroParams`). (commit 02d4b22)
- [x] **A5. Ground effect** — image-rotor model; `GROUND_EFFECT_FACTOR` rewired
      as cap; `GROUND_EFFECT_DISTANCE` deleted. (commit bd11ec1)
- [x] **A3. Propwash** — VRS torque burble + thrust flutter; deterministic
      per-engine xorshift; torque scale `AeroParams.propwash_torque_scale`
      (calibrated to 0.12, down from initial 0.3 placeholder). Onset/full
      descent speeds and disc-loading scaling all in `AeroParams`.
      (commit 8b254a4)
- [x] **C3. ESC layer + active braking** — `rust/src/esc.rs`: throttle-curve
      → deadband → PT1 duty slew (tau = `response_time`) → active braking →
      final clamp. `EscConfig.braking` (0 = coast, 1 = hard brake) wired into
      all 11 drone JSONs. ESC throttle map (`throttle_curve`) applied to
      collective throttle before the mixer. `response_time` augments rotor
      inertia. All retune-non-neutral: accept feel changes, re-pin affected
      tests, flight-test after.

**Open gate — flight-test pass:**
- [ ] **Flight-test verification list** (owner action): yaw feel per preset
      (A1), punch-out taper + top speed (A2), dive acceleration (A4), low-hover
      float (A5), fast-descent wobble (A3), each new drone JSON hover + flip,
      snappier throttle / faster spin-down without desync (C3). Run `/audiolab`
      blackbox replay of an A2/A3 flight to confirm RPM flutter sounds right.

### Track B — Real drones as data (shipped)

- [x] **B1. `tools/fit_motor_bench.py`** — stdlib-only fitter; input: rows
      (throttle %, grams, amps) + kv + cells from `docs/research/drones.md`; fits
      `max_thrust`, winding resistance `R`, `idle_current_a`; prints modeled-vs-
      bench table. Deviations: fitter uses torque-balance form
      `I = 0.15·V·d²/R + I0·d(1−d²)`; big motors' idle clamps to 0; Air65
      absorbs 1.24 A idle (`motor_idle` raised to 0.055); Chimera7 battery C
      taken as 9 (listed 17.5C implausible); FT5 bench table is for T5143S prop
      while JSON keeps stock props. (commit b3b99e6)
- [x] **B2. `frontend/drones/*.json`** — 11 `DroneConfig` JSONs: air65,
      cinelog35, cinelog35_v2, chimera7_pro, ft5_mkii, nazgul5_v3, helion10,
      evoque_f6, toothpick_3in, micro_whoop, mini_freestyle; plus schema-guard
      Rust unit test (`serde_json` round-trip via `include_str!`). CineLog35 V2
      uses GEPRC's official BF CLI PIDs. Camera `fov_deg` is DIAGONAL
      (RaceCam R1 165° horizontal → ~171° diagonal; DJI 155 as-is). (commit
      e928a18)
- [x] **B3. Dynamic loading** — `import.meta.glob` over `frontend/drones/*.json`;
      drone manager (N) lists them next to WASM presets; spawned via
      `add_drone_from_json`. (commit 0220ce6)
- [x] **B4. Import/export UI** — Export downloads active drone's live config
      JSON; Import: file picker → validate → `applyActiveConfig`; parse errors
      surfaced. (commit 9d97315)
- [x] **B5. Derived stats + sanity checks** — TWR, hover throttle, estimated
      hover current, flight time, disc loading displayed live in the
      configurator; red warnings for TWR < 1.5, hover > 60%, flight < 2 min or
      > 30 min, C·capacity < 3× hover current. (commit b468984)

### Track C — VelociDrone catch-up

Net finding from `docs/research/velocidrone-physics/`: the sim is at parity
or ahead on motor / battery / per-axis drag / propwash. Remaining gaps:

- [x] **C1. Wind → drag** — air-relative velocity in `calculate_forces`;
      `WindField` stepped per tick, reset; engine setters `set_wind` /
      `set_wind_turbulence` / `trigger_wind_gust` fanned out to all drones
      (including those spawned later). Weather panel (Z) WIND section with
      Speed/Dir/Turb + Gust; presets carry wind config; sim-level drift test.
      (commits dbcf0ed, 13b2b11)
- [x] **C2. KISS / QuickRates / Raceflight (FL1) rate curves** — verbatim
      formulas from `betaflight/src/main/fc/rc.c`; stored as raw BF u8
      (`rc_rate`/`rc_expo`/`super_rate`) with per-axis `curve`; blackbox export
      emits raw integers (true 1:1); 11 drone JSONs migrated. Deviations:
      per-axis `curve` kept to avoid call-site churn; preset center-sensitivities
      snapped to BF rcRates×10 grid (whoop/freestyle yaw 65→70, freestyle roll
      75→80, cinelog roll 45→50 — full-stick max unchanged); tuning panel edits
      raw integers (display scaling is a follow-up). (commit range in C2 sprint)
- [x] **C3. ESC layer + active braking** — see Track A above.
- [ ] **C2b. Three rate profiles per drone** — like VelociDrone; needs state
      plumbing + an aux-channel switch. Deferred; not in scope for current
      sprint.

---

## Next items

### Blackbox / tuning features

- [ ] **Gyro noise structured per motor harmonics** — RPM-keyed harmonic
      injection into the IMU path; dynamic notch + RPM filter (shared work with
      sound realism). Today: white noise + single PT1. `auto/p3-gyro-noise` was
      a held branch — merged 2026-06-20 (spectral tests only; noise itself was
      already on `dev`).
- [ ] **Full J-dependent prop Ct/Cq curves** — thrust/torque vs RPM from real
      prop bench data; prop unloading vs axial airspeed landed (A2), but full
      advance-ratio curves are still missing.
- [ ] **Attitude estimator fidelity** — Angle mode currently levels off true
      orientation; a complementary filter + simulated accelerometer would add
      realism. Deferred.
- [ ] **C2b rate profile aux-switch** — three swappable rate profiles per drone
      (VelociDrone parity); needs aux-channel plumbing.

### Maintenance

- [ ] **Push `dev` to `origin/dev`** — `dev` is well ahead of
      `origin/dev`; owner pushes.
- [ ] **Fitter re-run after blackbox calibration** — `tools/fit_motor_bench.py`
      can re-fit any drone once real flight-log data are available (see
      Calibration placeholders below).

---

## Calibration placeholders pending blackbox data

The `AeroParams` struct in `rust/src/physics/aero.rs` holds all tunable
aerodynamic coefficients as a single `Default`-able, headless-tuner-fittable
struct. Every field below is a placeholder pending real blackbox fits; the
defaults reproduce the pre-refactor constants exactly.

| Parameter | Field | Default | Calibration target |
|---|---|---|---|
| Hub-force coefficient | `c_h` | 2e-3 | Leishman μ/2 bound; imperceptible at 2e-3, felt at 2e-2. Sweep documented in `aero.rs`. |
| Hub moment-arm | `hub_height_above_cog_m` | 0.015 m | Half prop radius for a 1S whoop; taller frames larger. |
| Translational-lift coefficient | `k_tl` | 7e-5 | ~1.6% thrust boost at 15 m/s; zero at hover. |
| TL boost cap | `tl_max_frac` | (default) | Hard cap on per-motor TL fraction. |
| TL RPM floor | `tl_omega_min` | (default) | Suppress TL on a stopped disc. |
| Edge-on drag fraction | `edge_on_area_fraction` | 0.35 | Starting guess; ducted whoops may need ~0.5. Flight-test gate. |
| Propwash onset | `propwash_onset_m_s` | (default) | Above normal landing approach. |
| Propwash full intensity | `propwash_full_m_s` | (default) | Flight-test gate. |
| Propwash torque scale | `propwash_torque_scale` | 0.12 | Reduced from 0.3 placeholder; flight-test gate. |
| Propwash flutter | `propwash_flutter` | (default) | Per-motor peak flutter fraction. |
| VRS Johnson c0–c3 | `vrs_jw_c0`…`c3` | two-point fit | Washizu/Wolkovitch ~15% peak loss at λ=−1; all placeholders pending flight-log calibration. |
| VRS onset / deep λ | `vrs_onset_lambda`, `vrs_deep_lambda` | (default) | Window boundaries for the Johnson correction. |

The hub-force / translational-lift terms (Epic 3) are already wired in
`calculate_forces` and confirmed bit-identical in the validation fingerprint
goldens (their contribution is zero on the golden climb axes, so no re-pin
was needed when they shipped). All other `AeroParams` fields are similarly
zero-impact at default; raise them deliberately after blackbox data exist.

**Re-pinning goldens:** if a calibration changes the feel, run
`cd rust && cargo test --test validation_fingerprint -- --nocapture` to see
which golden axes diverge, then update the pins in
`rust/tests/validation_fingerprint.rs` with a comment citing the calibration
commit. Never re-pin without a physical justification.
