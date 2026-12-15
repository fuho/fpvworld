# Betaflight Alignment

Canonical BF-fidelity reference. How the sim's flight controller maps to real
Betaflight (aligned 2026-06-11; refreshed 2026-06-13 after Track A shipped real
yaw torque, TPA, anti-gravity, D-min, and propwash; ESC layer added Track C3
2026-06-14). Goal: tunes, rates, and blackbox logs transfer 1:1 between the sim
and BF tooling, and BF tuning lore applies directly.

---

## Rate curves — `rust/src/rates.rs`

Five curves are implemented (`RateCurve` enum): `Betaflight`, `Raceflight`,
`Kiss`, `Actual` (default), `Quick`. All five formulas are verbatim from
`betaflight/src/main/fc/rc.c` and verified by unit tests with hand-computed
reference values.

**Actual rates** (`RateCurve::Actual`): explicit `center_sensitivity` and
`max_rate` in deg/s.

```
rate = center·x + (max − center)·|x|·(x⁵·expo + x·(1 − expo))
```

where `center = rc_rate × 10`, `max = super_rate × 10`, `expo = rc_expo / 100`.
Default profile: center 70, max 670, expo 0.3 → max rate 670 deg/s (confirmed
by `test_default_is_actual_670`).

**Classic Betaflight** (`RateCurve::Betaflight`): hyperbolic super rate.

```
f = x·|x|³·e + x·(1 − e)          (expo blend, e = expo/100)
rc = rc_rate/100; if rc > 2.0: rc += 14.54·(rc − 2.0)
rate = 200·rc·f / (1 − |x|·super_rate/100)
```

`RC_RATE_INCREMENTAL = 14.54`. At rc_rate 1.0 / super_rate 0.70:
`200 / (1 − 0.7) = 666.67 deg/s` (matches `test_betaflight_reference`).

**KISS and Quick** are clamped to `SETPOINT_RATE_LIMIT = 1998 deg/s`.

Raw fields (`rc_rate`, `rc_expo`, `super_rate`) match BF CLI `diff`/`dump` and
blackbox headers exactly. The tuning panel (T) has a curve selector applying to
all three axes, matching BF `rates_type`.

---

## PID gain units — `rust/src/pid.rs`

`PidConfig` stores **BF-configurator numbers** (e.g. P=62, I=123) and converts
internally with BF's exact scales from `flight/pid.h`, with
`PID_MIXER_SCALING = 1000` folded in because the PID output is in motor-mix
units:

| Term | Formula | Constant |
|------|---------|----------|
| P | `p × 0.032029 / 1000` | `P_SCALE` |
| I | `i × 0.244381 / 1000` | `I_SCALE` |
| D | `d × 0.000529 / 1000` | `D_SCALE` |
| FF | `ff × 0.013754 × 0.01 / 1000` | `FF_SCALE` |

FF semantics match BF: `gain × d(setpoint)/dt`, where BF's
`pidSetpointDelta × pidFrequency` equals the sim's per-second setpoint
velocity (`ff_setpoint − prev_setpoint) / dt`).

D is applied **on measurement**, not error, so setpoint steps do not spike D.
D passes through a fixed 100 Hz PT1 lowpass (`dterm_lowpass`); FF passes
through a 50 Hz PT1 (`ff_lowpass`).

I-term is clamped to `±0.3` mixer units (`I_TERM_LIMIT`). Audit note: BF's
`itermLimit` is ~0.40 (looser) — see [Correctness audit](#correctness-audit-findings).

**Why legacy preset numbers are large** (e.g. freestyle yaw P=937 vs a real
quad's ~30): presets are toy-scale (TWR ≈ 2 instead of 6–10), so the plant has
less authority and honest BF units come out proportionally bigger. The
real-drone JSONs in `frontend/drones/` are bench-fitted with tunes in normal BF
ranges.

### I-term relax

BF setpoint mode: `target` (the rate setpoint) is filtered through a 15 Hz PT1
(`ITERM_RELAX_CUTOFF_HZ = 15.0`); the high-pass residue scales I accumulation
by `max(0, 1 − |hpf| / 40)` (`ITERM_RELAX_SETPOINT_THRESHOLD = 40.0`). Applied
to roll and pitch only — yaw PID is constructed with `with_iterm_relax(false)`,
matching BF `ITERM_RELAX_RP`. I is **always** allowed to unwind toward zero
regardless of relax (BF `isDecreasingI` anti-windup path).

### Airmode

Airmode on (default): the mixer applies BF's `applyMixerAdjustment`-style
offset-shift so all four motors stay at or above `motor_idle` under any attitude
demand, even at zero throttle. Airmode off: the mixer clamps to
`[motor_idle, 1]` — the unloaded motor pair winds down to zero duty on throttle
chop.

Airmode is enabled when `config.fc.airmode && rc_frame.aux2 > −0.5`. Keyboard:
**B** toggles; unmapped controllers default aux2 to +1 (airmode on).

### Anti-gravity — `rust/src/physics/realistic.rs`

BF continuous mode: the throttle high-pass
`throttleHpf = throttle − PT1(throttle, AG_THROTTLE_LPF_HZ=2.5 Hz)`
is a **dimensionless** 0..1 fraction, not a per-second derivative, so the boost

```
i_boost = 1 + (agGain × AG_GAIN_SCALE) × |throttleHpf|
```

is frame-rate independent and `agGain` transfers 1:1 to BF.
`AG_GAIN_SCALE = 0.01`, so BF gain 80 → sim multiplier 0.8 on top of 1.0.
`i_boost` is passed to `PidController::update_with_overrides` as the I boost
factor (anti-gravity only affects I; P, D, FF are unchanged).

### TPA — `rust/src/physics/realistic.rs`

Above `tpa_breakpoint` throttle, D (only) is attenuated:

```
frac = (throttle − bp) / (1 − bp)     # 0..1 above breakpoint
tpa_d_scale = max(0, 1 − tpa_rate × frac)
```

Matches BF PD attenuation without the VBat correction. With `tpa_rate = 0` the
scale is always 1.0. TPA is computed once per FC tick and passed as `d_scale` to
all axes.

### D-min — `rust/src/physics/realistic.rs`

D rides between `d_min_ratio` and full D on the larger of two activity signals,
per axis (roll/pitch only):

- **Gyro activity**: `PT1(|gyro|, DMIN_GYRO_LPF_HZ=22 Hz) / DMIN_GYRO_REF_DEG_S(200)`, scaled by `d_min_gyro_gain`.
- **Setpoint advance**: `PT1(|setpoint|, DMIN_SETPOINT_LPF_HZ=7 Hz) / DMIN_SETPOINT_REF_DEG_S(300)`, scaled by `d_min_advance`.

```
boost = max(gyro_boost, sp_boost).clamp(0, 1)
dmin_scale = d_min_ratio + (1 − d_min_ratio) × boost
```

The final D multiplier per axis is `tpa_d_scale × dmin_scale`.

---

## RC link and RC-smoothing model

**Real chain**: RC packets at link rate → FC smooths between frames.

**Sim chain**: JS polls the gamepad on a ~250 Hz `setInterval` (decoupled from
monitor refresh so feel does not depend on rAF rate). The engine latches a stick
frame every `1/rc_link_hz` of sim time (`FcConfig.rc_link_hz`, default 150 Hz
like ELRS). Four PT3 filters (`rc_smooth[0..3]`, cutoff =
`rc_smoothing_cutoff_hz = max(link_hz × 0.25, 10) Hz`) bridge the steps at FC
loop rate — matching BF auto-smoothing order of magnitude.

The debug bar shows the *measured* controller update rate from
`Gamepad.timestamp` changes (only advances on fresh HID data; wiggle a stick to
read the true device report rate).

**Audit note**: the exact PT3 cutoff frequency cannot be verified without a
blackbox capture. Structure matches BF; numerical calibration is open.

---

## Flight modes mapping — `rust/src/physics/realistic.rs`

`aux1` (3-position switch):

| aux1 value | Mode |
|-----------|------|
| `< −0.5` | Angle |
| `−0.5 .. 0.5` | Horizon |
| `> 0.5` | Acro |

Unmapped controllers default to **+1 = Acro** (set in
`ControllerInput::default()` and keyboard fallback). Keyboard: **N** cycles
modes.

**Angle**: sticks command lean angle up to `angle_limit_deg` (60°). A P
controller (`level_strength = 5 (deg/s)/deg`, equivalent to BF level P 50/10)
on the per-axis gravity-vector angles produces rate setpoints. Levels from any
attitude including inverted. Yaw stays a rate command.

**Horizon**: Acro rates plus leveling-toward-flat whose strength fades linearly
to zero at `horizon_transition` (0.75) stick deflection — full stick still
flips.

FF note: feedforward derives from raw stick input (`ff_setpoint`), not from the
Angle-mode level controller setpoint. Running FF on the latter feeds attitude
back through d/dt, acting as large negative rotor inertia and ringing the rate
loop (~20 Hz, ±140 deg/s on the whoop). BF computes FF from RC deltas for the
same reason.

---

## Yaw torque and throttle curve

### Real yaw torque — `rust/src/motor.rs`, `rust/src/physics/realistic.rs`

Yaw authority is the motors' electromagnetic reaction torque, not a thrust
proxy. Each motor returns:

```
reaction_torque_nm = kt × (I − I₀)
```

At steady state this equals the prop drag torque `k_q × ω²`; spin-up
transients add the rotor-acceleration kick; braking goes negative.
`calculate_forces` sums `reaction_torque_nm` into `torque.z` per motor with the
spin direction (and turtle sign). The braking-transient yaw kick on throttle
chop is real and preserved.

### Throttle curve — `rust/src/esc.rs`, `rust/src/physics/realistic.rs`

`esc.throttle_curve` is an expo applied to collective throttle *after* the RC
link and smoothing, *before* the motor mixer (in `run_flight_controller`, line
~565 in `realistic.rs`):

```
throttle = throttle.powf(throttle_curve)   # curve > 1 = softer low-end
```

**Divergence from BF `thr_mid/thr_expo`**: BF's `thr_mid`/`thr_expo` are
FC-side features remapping `rcCommand[THROTTLE]` before the mixer, adjusting
pilot stick-to-throttle feel. The sim's `throttle_curve` is an ESC-side expo
applied after the link model and smoothing. The power-law form
`f(x) = x^curve` (1.0 = linear) is simpler than BF's cubic mid/expo formula
and is closer to the ESC's own thrust-linearisation feature (AM32 auto advance)
than to the BF FC-side feature. It shifts physical throttle response, not the
perceived stick curve.

---

## ESC layer — `rust/src/esc.rs`

`EscState` holds per-motor slew state (`slewed_duty: [f64; 4]`) and sits between
the FC mixer output and `ElectricalMotor::step`. Pipeline per motor per tick:

1. **Deadband**: `duty < esc.deadband` → 0 (motor off; bypasses `min_throttle`
   floor so the motor can fully stop).
2. **PT1 slew**: `alpha = 1 − exp(−dt / tau)`, `tau = esc.response_time`.
   Models ESC signal latency *in addition to* rotor inertia, which `motor.rs`
   already integrates mechanically.
3. **Active braking**: when `commanded < slewed` (spinning down),
   `effective = slewed − braking × (slewed − commanded)`.
   `braking = 0` → coast; `braking = 1` → full hard-brake pull-down.
4. **Final clamp** to `[esc.min_throttle, esc.max_throttle]`. Zero effective
   duty (deadband kill or braked to floor) bypasses the floor.

`esc.step()` is called in `update_power_train()` after the voltage solve;
returned `esc_duties` replace raw `mix[i]` in `ElectricalMotor::step()`.
`reset()` clears `EscState::new()` so slew state does not leak across resets.

### Tuned response times

`response_time` was reduced from 15–25 ms (originally authored as overall motor
response) to 3–5 ms (DShot signal latency: ~0.1 ms electronic + ~2 ms signal
period at DShot150 / 1 kHz loop). The original values double-counted mechanical
dynamics already modeled in `motor.rs`, causing ~20° phase delay at propwash
frequencies (~15 Hz), VRS limit-cycles, and suppressed climb rates.

| Drone class | response_time |
|------------|--------------|
| 5-inch (all) | 0.003 s |
| Micro whoop | 0.003 s |
| CineLog35 | 0.004 s |
| (old defaults) | 0.015–0.025 s |

### `min_throttle` constraint

`esc.min_throttle` must be ≤ `fc.motor_idle`. The FC's airmode floor operates
at `motor_idle`; if the ESC clamps above that, the FC loses authority to idle.
Three JSON files were corrected at Track C3 (`chimera7_pro`, `cinelog35`,
`micro_whoop`).

### Tuning panel exposure

`frontend/src/tuning-panel.js` exposes `throttle_curve` (0.5–3.0) and `braking`
(0.0–1.0) in the **ESC** section of the T panel, reading from `config.esc`.

---

## Axis and sign conventions

Physics body frame: **x = right (pitch axis), y = forward (roll axis),
z = up (yaw axis)**. `+pitch` stick = nose down = **−x** rate; `+roll` stick =
right = **+y**; `+yaw` stick = right = **−z**.

Betaflight order/signs (blackbox export and any BF-facing surface):
index 0 = roll (right +) = `+y`; 1 = pitch (nose-up +) = `+x`; 2 = yaw
(right +) = `−z`. BF `rcCommand[pitch]` is positive for pull-back, i.e.
`−pitch_stick`. Yaw PID terms flip sign along with the axis.

---

## Correctness audit findings

Audit conducted 2026-06-17 against Betaflight source, UIUC propeller DB, and
MiniQuadTestBench motor pages. Full record:
`docs/history/audit/control-loop-mah-audit-2026-06-17.md`.

**Verdict: clean.** Zero unit errors, zero sign errors, zero constants wrong
enough to be a bug. No code was changed by the audit.

| Stage | Location | Finding | Reference |
|-------|----------|---------|-----------|
| RC → rates | `rates.rs:113-173` | 5 BF curves map stick→deg/s; sign map correct | verbatim BF `rc.c`; unit test Actual670 == 666.67 |
| PID | `pid.rs:32-194` | P/I/D/FF scales, D-on-gyro, I-relax (15 Hz / 40 dps), FF on raw stick | matches BF `pid.c` |
| Mixer + airmode | `mixer.rs:8-46` | geometry mix + shift/clamp saturation | == BF `applyMixerAdjustment` |
| Motor / ESC | `motor.rs:110-143` | `I=(duty·V − ω/kv)/R`, `T∝ω²`, `I_batt=duty·I`, `ω≤kv_rad·V` | SI identity; buck power balance; UIUC DB; MQTB |
| Coulomb counting | `realistic.rs:758-760` | `drained_mah = I·dt·1000/3600` | exact mAh; 50 A → 1300 mAh in 93.6 s |
| Sag / OCV / refill | `battery.rs` + `realistic.rs` | `V = OCV − IR·I`; LiPo OCV curve; arm-refill freeze | 0.9 V/cell at rated C by construction |

### Four calibration placeholders (pilot-review, not bugs)

These are tunable values where "correct" depends on a real flight-log or MQTB
fit that does not yet exist. Changing them shifts feel; they were left untouched.

1. **I-term clamp ±0.3** — `pid.rs:93`. BF `itermLimit` is ~0.40 (looser).
   Tightening/loosening changes how hard acro holds under sustained demand.
2. **`LOADED_SPEED_FRACTION = 0.85`** — `motor.rs:7`. Real props sit ~0.80–0.88;
   best resolved by fitting MQTB thrust/RPM curves. Shifts punch.
3. **`SAG_VOLTS_AT_MAX_C = 0.9 V/cell`** — `battery.rs:5`. Implies ~6.9 mΩ/cell
   at a heavy 130 A draw. Plausible but no vendor dataset yet; affects sag feel.
4. **OCV 1%→0% cutoff cliff** — `battery.rs:10-24`. The discharge curve drops
   sharply at the bottom; confirm the cutout behavior is intentional.

**RC-smoothing cutoff** (`realistic.rs:133-135`, `rc_smoothing_cutoff_hz =
max(link_hz × 0.25, 10) Hz`) structurally matches BF; the exact cutoff needs a
blackbox capture to validate.

---

## What is simplified or not yet implemented

### Simplified (deliberate)

- **IMU**: white Gaussian noise + 150 Hz PT1 + 1-sample delay (`imu.rs`). No
  structured gyro noise (RPM harmonics, frame resonance) by default, so BF's
  filter stack would have nothing to filter. (Structured noise is a future track
  tied to the BF filter pipeline.)
- **Loop rate**: one shared 1 kHz tick for FC + physics + motors (`PHYSICS_DT`
  in `main.js` is the single source). IMU delay is in samples; noise power is
  per-sample; preset tunes are test-pinned at 1 kHz. Raising it is a deliberate
  project, not a casual constant.
- **D-term lowpass**: single fixed 100 Hz PT1 (BF: dual + dynamic notch).
- **Throttle curve**: power-law ESC-side expo, not BF's FC-side cubic
  `thr_mid/thr_expo` (see [Throttle curve](#throttle-curve) above).

### Probably never

- Angle/horizon attitude *estimator* (the FC currently levels off true
  orientation behind an `attitude()`-shaped seam; a complementary filter +
  simulated accelerometer could slot in).
- Absolute control, I-term rotation, integrated yaw.
- Thrust linearization (TPA covers the practical effect).
- DShot quantization (11-bit, ~0.05 %, invisible).

### Future (shared with sound realism track)

Structured gyro noise (motor harmonics into IMU) + BF filter pipeline (dual gyro
LPF, dynamic notch, RPM filter — the sim has perfect RPM knowledge, no
bidir-dshot model needed) + possibly 8 kHz sampling (only pays off once noise
content above 500 Hz exists). Pole count would be required for eRPM harmonic
frequencies; it is irrelevant to the current torque/thrust model.

### Landed (no longer "not yet")

TPA, anti-gravity, D-min, propwash (VRS torque burble + thrust flutter), real
prop-reaction yaw torque, and the full ESC layer (Track C3: deadband + PT1 slew
+ active braking + duty clamp + throttle_curve) — all documented above.
