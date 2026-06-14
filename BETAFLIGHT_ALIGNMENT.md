# Betaflight alignment

How the sim's flight controller maps to real Betaflight (aligned
2026-06-11; refreshed 2026-06-13 after the Track A physics sprint landed
real yaw torque, TPA, anti-gravity, D-min and propwash). The goal: tunes,
rates, and blackbox logs transfer 1:1 between the sim and BF tooling, and
BF tuning lore applies.

## What matches BF exactly

### Rate curves — `rust/src/rates.rs`

Both formulas are verbatim from `betaflight/src/main/fc/rc.c`:

- **Actual rates** (default, `RateCurve::Actual`): explicit
  `center_sensitivity` and `max_rate` in deg/s,
  `rate = center·x + (max−center)·|x|·(x⁵·expo + x·(1−expo))`.
- **Classic Betaflight** (`RateCurve::Betaflight`):
  `200·rc_rate·shaped(x) / (1 − |x|·super_rate)` with the `x·|x|³` expo
  blend and the `RC_RATE_INCREMENTAL = 14.54` boost above rc_rate 2.0.
  Note rc_rate 1.0 / super 0.7 = **667 deg/s**, not the 340 the old
  homemade curve produced.

The tuning panel (T) has a curve selector; it applies to all axes (like
BF `rates_type`).

### PID gain units — `rust/src/pid.rs`

`PidConfig` stores **BF-configurator numbers** (P=62, I=123, …) and
converts internally with BF's exact scales from `flight/pid.h`, with
`PID_MIXER_SCALING = 1000` folded in because our PID output is already
in motor-mix units:

| Term | Scale | Sim constant |
|---|---|---|
| P | 0.032029 / 1000 | `P_SCALE` |
| I | 0.244381 / 1000 | `I_SCALE` |
| D | 0.000529 / 1000 | `D_SCALE` |
| FF | 0.013754 × 0.01 / 1000 | `FF_SCALE` (BF: `Kf = FEEDFORWARD_SCALE · F · 0.01`) |

FF semantics match BF: gain × d(setpoint)/dt, where BF's
`pidSetpointDelta · pidFrequency` is exactly our per-second setpoint
velocity.

**Why legacy preset numbers look huge** (freestyle yaw P=937 vs a real
quad's ~30): the hand-authored presets are toy-scale (TWR ≈ 2 instead of
6–10), so the plant has far less authority and honest BF units come out
proportionally bigger. Yaw was additionally inflated by the old fake
`thrust·0.01` torque; that is now the real prop-reaction torque (see
below), so a yaw retune was applied with A1 and new yaw gains sit lower.
The real-drone JSONs in `frontend/drones/` (Track B) are bench-fitted and
their tunes already sit in normal BF ranges — the toy presets are the
outliers, not the data-backed drones.

### I-term relax — `rust/src/pid.rs`

BF setpoint mode: the setpoint runs through a 15 Hz PT1
(`ITERM_RELAX_CUTOFF_HZ`); the high-pass residue scales I accumulation by
`max(0, 1 − |hpf|/40)` (`ITERM_RELAX_SETPOINT_THRESHOLD`). Roll/pitch
only (BF `ITERM_RELAX_RP`); yaw keeps full I. I is **always** allowed to
unwind toward zero regardless of relax (BF's `isDecreasingI`).

### RC link & smoothing — `rust/src/physics/realistic.rs`, `frontend/src/input.js`

Real chain: RC packets at link rate → FC smooths between frames. Sim
chain: JS polls the gamepad on a ~250 Hz `setInterval` (decoupled from
monitor refresh — feel no longer depends on rAF rate), the engine latches
a stick frame every `1/rc_link_hz` of sim time (`FcConfig.rc_link_hz`,
default 150 like ELRS), and PT3 filters (`rc_smoothing_cutoff_hz` =
link/4, min 10 Hz — BF auto-smoothing ballpark) bridge the steps at FC
loop rate. The debug bar shows the *measured* controller update rate from
`Gamepad.timestamp` changes (only advances on fresh HID data, so wiggle a
stick to read the true device report rate).

### Flight modes — `rust/src/physics/realistic.rs`

- **aux1** (3-pos): `< −0.5` Angle, `−0.5..0.5` Horizon, `> 0.5` Acro.
  Unmapped controllers default to **+1 = Acro** (set in
  `ControllerInput::default()` and the keyboard fallback) so nothing
  changes for stick-only users. Keyboard: **F** cycles modes.
- **aux2**: airmode, off only when explicitly `< −0.5` (unmapped = on).
  Keyboard: **B** toggles. With airmode off the mixer clamps to
  `[motor_idle, 1]` instead of offset-shifting — at zero throttle the
  unloaded motor pair winds down to zero duty, just like a real quad.
- **Angle**: sticks command lean up to `angle_limit_deg` (60); a per-axis
  P controller (`level_strength`, 5 (deg/s)/deg ≈ BF level P 50 / 10) on
  the gravity-vector angles produces the rate setpoints. Levels from any
  attitude, including righting an inverted quad. Yaw stays a rate.
- **Horizon**: acro rates plus leveling-toward-flat whose strength fades
  linearly to zero at `horizon_transition` (0.75) stick deflection — full
  stick still flips.

### Throttle/activity-dependent terms — `rust/src/physics/realistic.rs`

Landed in the Track A sprint (2026-06-13); BF units, so real tunes carry
over. These make step response throttle-dependent, which autotune
analysis expects.

- **TPA** (`tpa_d_scale`): above `tpa_breakpoint` throttle, D is scaled by
  `1 − tpa_rate · (thr−bp)/(1−bp)`, matching BF `TD_VBAT`-free PD attenuation.
  Disabled at `tpa_rate = 0` → scale 1.0.
- **Anti-gravity** (`update_anti_gravity`): BF continuous mode — the throttle
  high-pass `throttleHpf = throttle − pt1(throttle)` (PT1 at `AG_THROTTLE_LPF_HZ`
  2.5 Hz) is a *dimensionless* 0..1 fraction, so the boost
  `1 + (agGain·AG_GAIN_SCALE)·|throttleHpf|` is frame-rate independent and
  `agGain` transfers 1:1 to BF; `AG_GAIN_SCALE = 0.01` maps BF gain 80 → 0.8.
  (Was previously a per-second throttle derivative `|d(throttle)/dt|`, whose
  magnitude was loop-rate coupled and didn't match BF's units.)
- **D-min** (`update_dmin_scale`): D rides between `d_min_*` and full D on the
  larger of a gyro-activity signal (PT1 at 22 Hz / `DMIN_GYRO_REF_DEG_S` 200) and
  a setpoint-advance signal (PT1 at 7 Hz / `DMIN_SETPOINT_REF_DEG_S` 300). The
  final D multiplier per axis is `tpa · dmin`.

### Real yaw torque — `rust/src/physics/realistic.rs`, `motor.rs`

Yaw authority is the motors' EM reaction torque, not a thrust hack.
`motor.rs` returns `reaction_torque_nm = kt·(I − I0)` (steady state equals
the prop drag torque `k_q·ω²`; spin-up transients add the rotor-accel kick;
braking goes negative). `calculate_forces` sums it into `torque.z` per motor
with the spin direction (and turtle sign). The braking-transient yaw kick on
throttle chop is real and kept.

## Two control-theory lessons baked into the code (don't undo them)

1. **Feedforward must derive from stick-commanded rates only**
   (`PidController::update_with_ff(target, ff_setpoint, …)`). Running the
   FF differentiator on the Angle-mode level setpoint feeds attitude back
   through d/dt: `d(setpoint)/dt = −level_strength·gyro`, which acts like
   large *negative rotor inertia* (~80× J on the whoop) and rings the
   rate loop at ~20 Hz with ±140 deg/s. BF computes FF from RC deltas for
   the same reason.
2. **Per-axis angle decomposition, not a cross-product attitude
   controller.** A 2-axis controller built from `up × target_up` (with
   the body-z component dropped, since angle mode mustn't yaw) is not
   convergent at large tilt — it limit-cycles (steady ~100 deg/s pitch at
   a held 60° lean). Decomposing tilt per axis from the body-frame
   gravity vector (`θ = atan2(−u.y, u.z)`, `φ = atan2(−u.x, u.z)`) and
   P-controlling each error independently is what BF effectively does,
   and it converges.

## Axis & sign conventions

Physics body frame: **x = right (pitch axis), y = forward (roll axis),
z = up (yaw axis)**; `+pitch` stick = nose down = **−x** rate;
`+roll` stick = right = **+y**; `+yaw` stick = right = **−z**.

Betaflight order/signs (used in blackbox export and any future BF-facing
surface): index 0 = roll (right +) = `+y`; 1 = pitch (**nose up** +) =
`+x`; 2 = yaw (right +) = `−z`. BF rcCommand pitch is positive for
*pull-back*, i.e. `−pitch_stick`. Yaw PID terms flip sign along with the
axis.

## Deliberately different / simplified

- **IMU**: bias + white Gaussian noise + 150 Hz PT1 + 2-sample delay
  (`imu.rs`). No structured noise (RPM harmonics, frame resonance), so
  BF's filter stack would have nothing to do — see "not yet" below.
- **Loop rate**: one shared 1 kHz tick for FC + physics + motors
  (`PHYSICS_DT` in `main.js` is the single source). Raising it is a
  deliberate project, not a constant tweak: IMU delay is in samples,
  noise power is per-sample, and the preset tunes are test-pinned at
  1 kHz.
- D-term lowpass is a single fixed 100 Hz PT1 (BF: dual + dynamic).
- **ESC layer** (Track C3, landed 2026-06-14): `rust/src/esc.rs` holds per-motor
  slew state between the FC mixer and `motor.rs`. Pipeline per motor:
  1. Deadband kill (duty < `esc.deadband` → 0).
  2. PT1 slew (tau = `esc.response_time`, default 3 ms for modern DShot ESCs —
     this is *additional* to rotor inertia; it models ESC signal latency, not
     the mechanical time constant which `motor.rs` already integrates).
  3. Active braking: when commanded duty < slewed duty, `esc.braking` (0–1)
     pulls effective duty below the slewed trajectory, shortening spin-down.
  4. Final duty clamp to `[esc.min_throttle, esc.max_throttle]`. Zero duty
     (deadband kill) bypasses `min_throttle` so the motor can fully stop.

  **`throttle_curve` — divergence from BF `thr_mid/thr_expo`**: BF's
  `thr_mid` and `thr_expo` are FC-side features that remap `rcCommand[THROTTLE]`
  before the mixer, adjusting the pilot's stick-to-throttle feel. Our
  `esc.throttle_curve` is an ESC-side expo applied to the collective throttle
  *after* the RC link and smoothing but *before* the motor mixer (in
  `run_flight_controller`, just before `mix_motors`). The exponent form
  `f(x) = x^curve` (curve > 1 = softer low-end; 1.0 = linear) is simpler
  than BF's cubic mid/expo formula; it shifts the physical throttle response,
  not the pilot's perceived stick curve. This makes it more comparable to
  the ESC's own thrust-linearisation feature (DJI/AM32 "auto advance") than
  to the BF FC-side feature.

## Not yet implemented (tiered)

Future track shared with sound realism: structured gyro noise (motor
harmonics into the IMU) + the BF filter pipeline (dual gyro LPF, dynamic
notch, RPM filter — sim has perfect RPM knowledge, no bidir-dshot model
needed) + possibly 8 kHz sampling, which only pays off once there is
noise content above 500 Hz. (Pole count would be needed here, for eRPM
harmonic frequencies — it is irrelevant to the torque/thrust model.)

Landed since the original alignment (no longer "not yet"): **TPA**,
**anti-gravity**, **D-min**, **propwash** (VRS torque burble + thrust
flutter), **real prop-reaction yaw torque**, and **ESC layer** (Track C3:
deadband + PT1 slew + active braking + duty clamp + throttle_curve) — all documented above.

Probably never (no autotune/sound payoff): angle/horizon attitude
*estimator* (FC currently levels off true orientation behind an
`attitude()`-shaped seam; a complementary filter + simulated
accelerometer could slot in), absolute control, I-term rotation,
integrated yaw, thrust linearization (TPA covers the practical effect),
DShot quantization (11-bit, ~0.05 %, invisible).
