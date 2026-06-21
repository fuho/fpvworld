# Flight-Controller Loop: PID → Mixer → ESC → Motor

Inner control/actuation chain — Rust physics subsystem.

**Body-frame convention** (all files): x = right (pitch axis), y = forward (roll axis), z = up (yaw axis). Angular velocity and torques are in this frame throughout.

---

## Signal flow overview

```
RC stick input
    │
    ▼  update_rc_link()           realistic.rs:391
    │  Latch fresh frame at rc_link_hz (default 150 Hz);
    │  between frames FC keeps last latched values.
    │
    ▼  Pt3Filter RC smoothing     realistic.rs:496-499
    │  [throttle, roll, pitch, yaw] smoothed at 0.25*rc_link_hz.
    │
    ▼  Rate curves (AxisRates)    rates.rs / drone.rs
    │  Stick deflection → target body rates (deg/s).
    │  Sign map: +pitch stick = nose-down = -x rate;
    │            +roll stick = roll-right = +y rate;
    │            +yaw stick = yaw-right = -z rate.
    │
    ▼  Level/Horizon mode         realistic.rs:542-560
    │  Angle mode: level_rate_targets() replaces x/y with an
    │    angle P-controller (level_strength deg/s per deg error).
    │  Horizon: blend of acro rate + fading level torward flat.
    │  Feed-forward always derives from raw stick rates,
    │    never from the level-loop's modified setpoint.
    │
    ▼  IMU (simulated gyro)       imu.rs / realistic.rs:517-519
    │  angular_velocity (rad/s) → noisy gyro (deg/s).
    │  Structured RPM-keyed vibration + white noise + bias + LPF + delay.
    │  RPM vector sampled 1-tick-stale (previous update_power_train).
    │
    ▼  PidController::update_with_overrides()  pid.rs:151
    │  Per axis: P + I (with relax) + D-on-measurement + FF.
    │  Gains pre-scaled to motor-mix units with BF scale factors.
    │  TPA × D-min applied as d_scale; anti-gravity as i_boost.
    │
    ▼  mix_motors()               mixer.rs:8
    │  throttle ± per-axis PID output, weighted by motor geometry.
    │  Produces raw [0..1] duty per motor.
    │
    ▼  apply_airmode()            mixer.rs:28
    │  Two-phase clamp: lift floor to motor_idle (0.04),
    │  then cap ceiling to 1.0. Final hard-clamp to [0, 1].
    │
    ▼  EscState::step()           esc.rs:42
    │  Per motor: deadband → PT1 slew → active braking → clamp.
    │
    ▼  ElectricalMotor::step()    motor.rs:110
    │  Electrical → mechanical: back-EMF, winding resistance,
    │  rotor inertia integration → omega (rad/s) → thrust (N) + RPM.
    │
    ▼  RPM fed back to gyro on next tick (1-tick lag)
```

---

## Where the step happens

### realistic.rs integrator entry

`PhysicsEngine::step()` (realistic.rs:910) is the single entry point per physics tick:

1. `update_rc_link(input, dt)` — latch or hold the RC frame.
2. Mode/airmode resolution from aux1/aux2.
3. **`run_flight_controller(dt)`** → returns `mix: Vec<f64>` (motor duties [0,1]).
   Called only while armed and not in turtle mode.
4. **`update_power_train(&mix, dt)`** — battery voltage, ESC, motor electrical model, RPM staged into `self.state.motors` and `self.motor_reaction_nm`.
5. `calculate_forces()` → (world-frame force, body-frame torque).
6. Euler integration: linear velocity/position, angular velocity (torque/MOI), RPM-scaled angular damping, quaternion update.
7. `apply_ground_contact(dt)`.

### calculate_forces interleaving and summation order

`calculate_forces()` (realistic.rs:764) is deliberately a `&self` read-only method: it reads `self.state.motors[i].thrust` (staged by `update_power_train`) and `self.motor_reaction_nm` (also staged there). The loop accumulates `total_thrust`, differential `torque` from `arm × thrust_vector`, and `torque.z += reaction_torque_nm * direction * thrust_sign` in motor index order (0..3).

**This summation order is load-bearing.** The `validation_fingerprint` golden tests pin the exact float trajectory of every motor's contribution. Any reordering of the accumulation — even mathematically equivalent — changes the floating-point result and breaks the goldens. The split of aero/contact logic into sibling files (`aero.rs`, `contact.rs`) was done as a code-motion refactor that leaves the summation and `calculate_forces` body in `realistic.rs` unchanged for exactly this reason.

---

## PID stage (pid.rs)

### Types

- `PidConfig { p, i, d, ff: f64 }` — BF configurator units (P~45, I~80, D~40, F~120 on a real quad). Presets use larger numbers because the sim plant has toy-scale authority.
- `PidProfile { roll, pitch, yaw: PidConfig }` — yaw default has `d: 0.0` and higher I.
- `PidController` — single-axis stateful controller with filters and I-term state.

### Gain scaling

BF scale factors (pid.rs:32-36), with `PID_MIXER_SCALING=1000` already folded in:

| Term | Formula | Value |
|------|---------|-------|
| P | `config.p * P_SCALE` | `P_SCALE = 0.032029e-3` |
| I | `config.i * I_SCALE` | `I_SCALE = 0.244381e-3` |
| D | `config.d * D_SCALE` | `D_SCALE = 0.000529e-3` |
| FF | `config.ff * FF_SCALE` | `FF_SCALE = 0.013754 * 0.01e-3` |

Output is in motor-mix units (additive contribution to the [0,1] duty range). A BF tune drops in 1:1 numerically.

### D-on-measurement

```rust
let d_raw = -(measured - self.prev_measurement) / dt;  // pid.rs:195
let d = self.kd * d_scale * self.dterm_lowpass.apply(d_raw, dt);
```

D is computed from the negative derivative of the measurement (gyro), not the error, so setpoint steps (stick inputs) do not spike D. `dterm_lowpass` is a Pt1 at 100 Hz (pid.rs:110).

### I-term relax (BF `applyItermRelax` parity)

The I-term operates on `target` (the rate setpoint fed to this PID), matching BF's `currentPidSetpoint`. In Angle/Horizon the level controller's output is the setpoint, so relaxing on it damps the angle-mode limit cycle correctly.

Mechanism (pid.rs:178-189):
- A Pt1 at `ITERM_RELAX_CUTOFF_HZ = 15.0 Hz` low-passes the setpoint.
- The high-pass residue `|target - lpf(target)|` measures how fast the stick is moving.
- When residue ≥ `ITERM_RELAX_SETPOINT_THRESHOLD = 40.0 deg/s`, `iterm_error` scales to zero (I freezes).
- I is **always** allowed to unwind (decrease toward zero): the relax only blocks accumulation, never release.

Anti-windup hard clamp: `I_TERM_LIMIT = 0.3` motor-mix units (pid.rs:93).

### Feed-forward

```rust
let setpoint_velocity = (ff_setpoint - self.prev_setpoint) / dt;
let ff = self.kf * self.ff_lowpass.apply(setpoint_velocity, dt);  // pid.rs:199-200
```

`ff_setpoint` is passed separately from `target`. In Angle/Horizon mode `update_with_ff()` / `update_with_overrides()` supply the raw stick rate as `ff_setpoint` while `target` carries the level-loop output. This prevents attitude feedback from reaching the FF differentiator (realistic.rs:596-604). `ff_lowpass` is a Pt1 at 50 Hz (pid.rs:111).

### Yaw

`pid_yaw` is constructed with `.with_iterm_relax(false)` (realistic.rs:233). No D (`d: 0.0` in default yaw config). Driven by `self.pid_yaw.update(target_z, gyro.z, dt)` — the basic two-argument form where `target == ff_setpoint`.

---

## Mixer stage (mixer.rs)

### Motor geometry coupling

`mix_motors(throttle, torque_x, torque_y, torque_z, motors)` (mixer.rs:8):

```rust
throttle
    + torque_x * m.position.y.signum()   // +x torque (nose-up) → front motors (+y pos) up
    - torque_y * m.position.x.signum()   // +y torque (roll-right) → left motors (-x pos) up
    + torque_z * m.direction as f64       // +z torque → motors with reaction direction +1 up
```

`MotorConfig.direction: i8` is +1 or -1 (the motor's spin direction; determines which prop direction creates +z yaw torque). `position` is the body-frame arm vector (x=right, y=forward, z=0 in the motor plane).

The mixer is purely additive; no per-motor clamping here. Clamping is airmode's job.

### Airmode two-phase clamp

`apply_airmode(mix, idle)` (mixer.rs:28):

1. Find `min` of all motor values. If `min < idle`, add `(idle - min)` to every motor (lift floor to idle without changing differential).
2. Find `max`. If `max > 1.0`, subtract `(max - 1.0)` from every motor (push ceiling to 1.0 without changing differential).
3. Hard clamp each motor to `[0.0, 1.0]`.

Idle value: `FcConfig.motor_idle`, default `0.04` (drone.rs:126 in `FcConfig::default`). This is the dshot idle equivalent.

Without airmode (realistic.rs:617-619): each motor is simply clamped to `[motor_idle, 1.0]` if positive, or 0.0 if negative (no airmode authority preservation).

---

## ESC stage (esc.rs)

`EscState::step(esc: &EscConfig, commanded: &[f64], dt: f64) -> [f64; 4]` (esc.rs:42).

Per motor, in order:

1. **Input clamp** — commanded duty clamped to `[0, 1]` to prevent integrator wind-up from bad callers (esc.rs:51).

2. **Deadband** — `if cmd < esc.deadband { target = 0.0 }` (esc.rs:54). Below the deadband the motor is commanded off. Default `deadband = 0.02`.

3. **PT1 slew** — `alpha = 1 - exp(-dt / tau)`, `new_slewed = slewed + alpha * (target - slewed)` (esc.rs:57). `tau = esc.response_time`, default `0.02 s`. Adds lag on top of the motor's own rotor inertia; `tau=0` is clamped to `1e-6`. The `slewed_duty` state tracks the physical RPM trajectory before braking.

4. **Active braking** — only when spinning down (`target < slewed_duty`). `extra_pulldown = braking * (new_slewed - target).max(0)`. Effective duty = `(new_slewed - extra_pulldown).max(0)` (esc.rs:60-67). `braking=0` (default) = coast; `braking=1` = hard brake. The braking pulls duty below the natural slew trajectory.

5. **Final clamp** — `duty = effective.clamp(min_throttle, max_throttle)` (esc.rs:71-75). Exception: if `effective == 0.0` or `target == 0.0` (deadband kill), output is exactly `0.0`, bypassing the `min_throttle` floor so the motor can fully stop.

The four motors have independent `slewed_duty` entries; no cross-motor coupling.

### EscConfig fields (drone.rs:187)

| Field | Default | Meaning |
|-------|---------|---------|
| `deadband` | 0.02 | Duty below which motor is commanded off |
| `min_throttle` | 0.05 | Floor after slew (bypassed when target=0) |
| `max_throttle` | 1.0 | Ceiling after slew |
| `throttle_curve` | 1.0 | Collective expo: `throttle^curve` applied before mixer in realistic.rs:571-576 |
| `response_time` | 0.02 s | PT1 slew time constant |
| `braking` | 0.0 | Active braking strength [0=coast, 1=hard] |

Note: `throttle_curve` is applied to collective throttle in `run_flight_controller()` (realistic.rs:571-576), before the mixer call, not inside `EscState::step`. The expo map is `throttle.powf(curve)` normalized to `f(1)=1`.

---

## Motor stage (motor.rs)

### Model

`ElectricalMotor` implements a synchronous buck-converter / average-value brushless motor + prop model.

**Electrical** (motor.rs:120):
```
phase_current = (duty * V_pack - back_emf) / resistance
back_emf = omega / kv_rad        (kv_rad = kv_rpm * pi/30)
```

**Mechanical** (motor.rs:122-127):
```
drive_torque   = kt * phase_current        (kt = 1/kv_rad)
friction_torque = kt * idle_current
prop_torque    = k_q_eff * omega^2
net_torque     = drive_torque - prop_torque - friction_torque
omega += net_torque / inertia * dt
omega = max(omega, 0)
```

**Calibration** (motor.rs:62-71): `k_q` and `k_thrust` are solved at construction time from `LOADED_SPEED_FRACTION = 0.85` (motor.rs:7). At full throttle on a nominal-voltage pack, the loaded speed is `0.85 * kv_rad * V_nom`. From that operating point:
- `k_q = kt * load_current / omega_loaded^2`
- `k_thrust = max_thrust / omega_loaded^2`

`load_current = (V_nom * (1 - 0.85) / resistance) - idle_current`. This pins full-throttle current to match spec.

**Battery interface**: the battery sees `battery_current = duty * phase_current` (not raw phase current), implementing the synchronous buck relationship (motor.rs:138).

### Prop damage

`step(duty, pack_voltage, damage, dt)` — `damage` in [0, 1] (from `DroneState.prop_damage`):
- `k_thrust_eff = k_thrust * (1-damage)^3` (thrust drops cubically with damage).
- `k_q_eff = k_q * (1-damage)^4` (drag-torque drops faster; a chipped prop free-runs at higher RPM with less thrust and less yaw authority).

### Rotor speed ceiling guard

After integrating omega, a hard ceiling clamps to `kv_rad * V_pack` (motor.rs:131-134). This prevents a near-destroyed prop (near-zero `k_q_eff`) from integrating omega to infinity/NaN when the aerodynamic brake nearly disappears.

### MotorStepOutput

| Field | Units | Meaning |
|-------|-------|---------|
| `phase_current_a` | A | Winding current (negative during hard-braking coast) |
| `battery_current_a` | A | `duty * phase_current` (buck-converter battery view) |
| `thrust_n` | N | `k_thrust_eff * omega^2` |
| `rpm` | RPM | `omega / (pi/30)` |
| `reaction_torque_nm` | N·m | `drive_torque - friction_torque`; equals prop drag at steady state; positive spin-up = kick; braking = negative |

`reaction_torque_nm` is staged into `self.motor_reaction_nm[i]` by `update_power_train` and read by `calculate_forces` to produce the yaw torque `torque.z += reaction * direction * thrust_sign`.

---

## FC tuning params (drone.rs FcConfig)

All fields are part of `FcConfig` (drone.rs:20), stored in `DroneConfig.fc` and accessed throughout `run_flight_controller`.

### TPA (Throttle PID Attenuation)

`tpa_d_scale(throttle)` (realistic.rs:433):
- Below `tpa_breakpoint` (default 0.25): D scale = 1.0.
- Above: `scale = 1 - tpa_rate * (throttle - breakpoint) / (1 - breakpoint)`.
- `tpa_rate = 0.0` (disabled) by default; BF default is 0.65.
- Applied as `d_scale` in `update_with_overrides` to both roll and pitch (yaw has no D).

### Anti-gravity

`update_anti_gravity(throttle, dt)` (realistic.rs:451):
- PT1 at `AG_THROTTLE_LPF_HZ = 2.5 Hz` tracks throttle (realistic.rs:140).
- High-pass = `|throttle - lpf(throttle)|` — dimensionless fraction, frame-rate independent.
- `i_boost = 1 + anti_gravity_gain * AG_GAIN_SCALE * throttle_hpf`.
- `AG_GAIN_SCALE = 0.01` (realistic.rs:144): BF gain 80 → sim 0.8. Default `anti_gravity_gain = 0.0` (disabled).
- Passed as `i_boost` to `update_with_overrides`; multiplies Ki before I accumulation.

### D-min ("damped light")

`update_dmin_scale(axis, gyro_deg_s, setpoint_deg_s, dt)` (realistic.rs:465):
- axis 0 = roll (body y), axis 1 = pitch (body x).
- `d_min_ratio` (drone.rs:66-70): fraction of full D at rest. Default 0.0 = disabled (full D always).
- Gyro activity: PT1 at `DMIN_GYRO_LPF_HZ = 22.0 Hz` (realistic.rs:148) of `|gyro|`.
  `gyro_boost = (d_min_gyro_gain * gyro_act / DMIN_GYRO_REF_DEG_S).clamp(0, 1)`.
  `DMIN_GYRO_REF_DEG_S = 200.0 deg/s` normalizer (realistic.rs:154). Default `d_min_gyro_gain = 37.0`.
- Setpoint advance: PT1 at `DMIN_SETPOINT_LPF_HZ = 7.0 Hz` (realistic.rs:150) of `|setpoint|`.
  `sp_boost = (d_min_advance * sp_act / DMIN_SETPOINT_REF_DEG_S).clamp(0, 1)`.
  `DMIN_SETPOINT_REF_DEG_S = 300.0 deg/s` (realistic.rs:156). Default `d_min_advance = 20.0`.
- `d_scale = d_min_ratio + (1 - d_min_ratio) * max(gyro_boost, sp_boost)`.
- Combined: `d_scale_axis = tpa * dmin_axis` (realistic.rs:592-593).

### Level/Horizon mode params

| Field | Default | Meaning |
|-------|---------|---------|
| `angle_limit_deg` | 60.0 | Angle mode max commanded lean |
| `level_strength` | 5.0 | (deg/s) rate setpoint per degree of attitude error |
| `horizon_transition` | 0.75 | Stick deflection at which leveling fades to zero |

### RC link model

`rc_link_hz` (default 150.0 Hz): fresh stick frames latched at this rate; between frames the FC interpolates via the Pt3 RC smoother at `0.25 * rc_link_hz` cutoff.

---

## Remaining realistic.rs FC/damping constants

These 10 constants live at the top of `realistic.rs` (lines 137-183) and are not part of `AeroParams` (which covers propwash/VRS/hub-force/translational-lift). They are physical FC/structural parameters with derivations documented in the source:

| Constant | Value | Meaning |
|----------|-------|---------|
| `AG_THROTTLE_LPF_HZ` | 2.5 Hz | Anti-gravity throttle PT1 cutoff |
| `AG_GAIN_SCALE` | 0.01 | Maps BF agGain units to normalized throttle/s; `gain 80 → 0.8` |
| `DMIN_GYRO_LPF_HZ` | 22.0 Hz | D-min gyro-activity PT1 cutoff |
| `DMIN_SETPOINT_LPF_HZ` | 7.0 Hz | D-min setpoint advance PT1 cutoff |
| `DMIN_GYRO_REF_DEG_S` | 200.0 deg/s | Normalizer: gyro magnitude at which `d_min_gyro_gain=37` reaches full D |
| `DMIN_SETPOINT_REF_DEG_S` | 300.0 deg/s | Normalizer for setpoint advance signal |
| `ANG_DAMP_K0` | 0.458 s⁻¹ | Idle aerodynamic damping (tau ≈ 2 s at zero RPM) |
| `ANG_DAMP_K1` | 4.566e-4 s⁻¹/(rad/s) | RPM-proportional damping coefficient |
| `WIND_SEED` | `0x57494E44...` | RNG seed for atmospheric turbulence; independent of gyro/propwash |
| `RAD_TO_DEG` | 180/π | Unit conversion for gyro handoff |

### RPM-scaled damping derivation

Applied unconditionally after torque integration (realistic.rs:968-975):

```rust
let mean_motor_omega_rad_s = Σ(rpm_i / 60 * 2π) / n;
let damp_rate = ANG_DAMP_K0 + ANG_DAMP_K1 * mean_motor_omega_rad_s;
self.state.angular_velocity *= (-damp_rate * dt).exp();
```

The exponential form (`exp(-rate * dt)`) is unconditionally stable for any dt. It models combined aerodynamic angular damping from the rotating discs (higher RPM = more gyroscopic + flapping damping).

Two-point calibration (realistic.rs:159-179, comments):
- At hover RPM (~2650 rad/s for 1S 19kV whoop): `damp_rate ≈ 1.667 s⁻¹` → τ ≈ 0.6 s.
- At full-throttle RPM (~6300 rad/s): `damp_rate ≈ 3.333 s⁻¹` → τ ≈ 0.3 s.
- At idle (Ω=0): `damp_rate = ANG_DAMP_K0 = 0.458 s⁻¹` → τ ≈ 2 s.

These are placeholder values pending blackbox calibration. They provide continuity with the old fixed-τ behavior while adding the physically motivated RPM dependence.

---

## Mapping a Betaflight tune

1. Copy P/I/D/FF numbers from BF configurator directly into `PidConfig` fields. Units match 1:1.
2. TPA: set `tpa_rate` (BF tpa_scale ÷ 100) and `tpa_breakpoint` (BF breakpoint as 0-1 fraction). BF default is rate=0.65, breakpoint=0.25.
3. Anti-gravity: set `anti_gravity_gain` to BF anti_gravity_gain value. `AG_GAIN_SCALE=0.01` handles the unit mapping.
4. D-min: set `d_min_roll` / `d_min_pitch` as a fraction of D (not absolute BF D-min value). `d_min_gyro_gain=37`, `d_min_advance=20` match BF defaults.
5. I-term relax is always enabled on roll/pitch; off on yaw — matches BF `ITERM_RELAX_RP`.
