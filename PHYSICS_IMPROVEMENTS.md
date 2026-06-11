# FPV Simulator - Physics & Control Improvements

> **Status note (2026-06-11):** this document is the original improvement
> plan, kept for the design rationale in the phases below. The "Current
> State" snapshot is updated; for what matches real Betaflight exactly
> (formulas, scales, conventions) see BETAFLIGHT_ALIGNMENT.md, and for
> the recorder see BLACKBOX.md.

## Current State (2026-06-11)

### What's Implemented
- **Rate curves**: real BF Actual + classic super-rate formulas (`rates.rs`)
- **Rate PID loop** at 1 kHz: P/I/D-on-measurement/FF, BF-unit gains,
  BF I-term relax, anti-windup (`pid.rs`)
- **IMU simulation**: gyro bias + Gaussian noise + 150 Hz PT1 + 2-sample
  delay (`imu.rs`)
- **RC link model**: stick frames latched at `rc_link_hz` with PT3
  rc-smoothing; input polling decoupled from monitor refresh
- **Flight modes**: Acro / Angle / Horizon on aux1, airmode toggle on aux2
- **Airmode** offset-shift mixer (toggleable)
- **Motor electrical model**: back-EMF, winding resistance, rotor inertia,
  prop drag torque; rotors brake on back-EMF after disarm (`motor.rs`)
- **Battery model**: OCV curve, C-rating-derived IR, implicit sag solve,
  capacity drain incl. avionics (`battery.rs`)
- **Blackbox recorder** with Betaflight .bbl export (`blackbox.rs`)
- Ground contact (friction/righting/bounce/crash), terrain, gates

### Still Missing
1. **TPA / anti-gravity / D-min** - throttle-dependent PID behavior (Track 3)
2. **Damped light** - active braking duty model in flight
3. **Structured gyro noise + BF filter pipeline** - motor harmonics into
   the IMU, dynamic notch, RPM filter (future track, shared with sound
   realism; white noise + single PT1 today)
4. **Prop Ct/Cq curves** - thrust/torque vs RPM from real prop data (prop
   unloading vs axial airspeed landed 2026-06-11; full J-dependent curves
   still missing)
5. **Wind/turbulence** - outdoor feel
6. **Attitude estimator** - Angle mode levels off true orientation; a
   complementary filter + simulated accelerometer would add realism

(Propwash and real reaction-torque yaw landed 2026-06-11 — see CHANGELOG.)

---

## Implementation Plan

### Phase 1: Rate Curves & Target Rates

**Goal**: Map stick position → target angular rate (deg/s)

**Parameters** (per axis: roll, pitch, yaw):
- `rc_rate`: Base rate multiplier (0.5-2.5)
- `super_rate`: Max rate multiplier (0-1.0, adds to rc_rate at full deflection)
- `expo`: Expo curve for finer center control (0-1.0)

**Formula** (Betaflight-style):
```
stick_input = [-1, 1]
expo_curve = stick_input * (1 + expo * (stick_input^2 - 1))
center_rate = rc_rate * 200  // deg/s at center
max_rate = (rc_rate + super_rate) * 200  // deg/s at full deflection
target_rate = expo_curve * max_rate
```

**Files to modify**:
- Add `RateConfig` struct to `rust/src/config.rs`
- Add rate curve calculation to `rust/src/controller.rs` or new `rates.rs`
- Update `ControllerInput` to include target rates instead of raw stick values

---

### Phase 2: IMU Simulation

**Goal**: Simulate gyro sensor with realistic noise, delay, filtering

**Gyro Model**:
- **Latency**: 2ms delay (ring buffer of past angular velocities)
- **Noise**: 0.5 deg/s RMS Gaussian noise
- **Lowpass**: 2nd order Butterworth at 250Hz (configurable)
- **Bias**: Small constant offset (0.1 deg/s), drifts slowly

**Implementation**:
```rust
struct ImuSimulator {
    gyro_delay_buffer: VecDeque<DVec3>,  // 2ms at 1kHz = 2 samples
    gyro_noise_stddev: f64,              // 0.5 deg/s
    gyro_lowpass: LowPassFilter,         // 250Hz 2nd order
    gyro_bias: DVec3,                    // 0.1 deg/s constant
}

impl ImuSimulator {
    fn update(&mut self, true_angular_velocity: DVec3, dt: f64) -> DVec3 {
        // Add bias
        let with_bias = true_angular_velocity + self.gyro_bias;
        
        // Add noise
        let with_noise = with_bias + gaussian_noise(self.gyro_noise_stddev);
        
        // Lowpass filter
        let filtered = self.gyro_lowpass.apply(with_noise);
        
        // Delay
        self.gyro_delay_buffer.push_back(filtered);
        let delayed = self.gyro_delay_buffer.pop_front().unwrap();
        
        delayed
    }
}
```

**Files to add**:
- `rust/src/imu.rs` - IMU simulator with gyro model

---

### Phase 3: PID Controller

**Goal**: Feedback loop from gyro to motor corrections

**PID Structure** (per axis):
```rust
struct PidController {
    p_gain: f64,
    i_gain: f64,
    d_gain: f64,
    feedforward_gain: f64,
    
    i_term: f64,
    prev_error: f64,
    prev_setpoint: f64,
    
    // Filters
    gyro_lowpass: LowPassFilter,
    dterm_lowpass: LowPassFilter,
    
    // Config
    iterm_relax_threshold: f64,
    tpa_factor: f64,
}

impl PidController {
    fn update(&mut self, target_rate: f64, measured_rate: f64, dt: f64) -> f64 {
        // Lowpass gyro
        let filtered_rate = self.gyro_lowpass.apply(measured_rate);
        
        // Error
        let error = target_rate - filtered_rate;
        
        // P term
        let p = self.p_gain * error;
        
        // I term with relax
        let iterm_relax = if (target_rate - self.prev_setpoint).abs() > self.iterm_relax_threshold {
            0.0
        } else {
            1.0
        };
        self.i_term += self.i_gain * error * dt * iterm_relax;
        self.i_term = self.i_term.clamp(-1.0, 1.0);  // Anti-windup
        
        // D term (on measurement, not error)
        let d_raw = self.d_gain * (filtered_rate - self.prev_error) / dt;
        let d = self.dterm_lowpass.apply(d_raw);
        
        // Feed-forward (on setpoint change)
        let setpoint_velocity = (target_rate - self.prev_setpoint) / dt;
        let ff = self.feedforward_gain * setpoint_velocity;
        
        // TPA (throttle PID attenuation)
        let tpa_scale = 1.0 - self.tpa_factor * throttle;
        
        self.prev_error = filtered_rate;
        self.prev_setpoint = target_rate;
        
        (p + self.i_term + d) * tpa_scale + ff
    }
}
```

**Files to add**:
- `rust/src/pid.rs` - PID controller with all features

---

### Phase 4: Airmode & Motor Saturation

**Goal**: Maintain motor authority at zero throttle

**Airmode Logic**:
```rust
fn apply_airmode(motor_outputs: &mut [f64], airmode_enabled: bool) {
    if !airmode_enabled {
        // Just clamp to [0, 1]
        for m in motor_outputs.iter_mut() {
            *m = m.clamp(0.0, 1.0);
        }
        return;
    }
    
    // Find minimum
    let min = motor_outputs.iter().cloned().fold(f64::INFINITY, f64::min);
    
    // If any motor is negative, offset all motors positive
    if min < 0.0 {
        for m in motor_outputs.iter_mut() {
            *m -= min;
        }
    }
    
    // Now clamp to [0, 1]
    for m in motor_outputs.iter_mut() {
        *m = m.clamp(0.0, 1.0);
    }
}
```

**Files to modify**:
- Add airmode to `rust/src/physics/simple.rs` or new `rust/src/mixer.rs`

---

### Phase 5: Rotor Inertia & Damped Light

**Goal**: Realistic motor spin-up/down for propwash

**Rotor Inertia**:
```rust
struct MotorModel {
    kv: f64,
    rotor_inertia: f64,  // kg⋅m²
    current_rpm: f64,
    target_rpm: f64,
}

impl MotorModel {
    fn update(&mut self, voltage: f64, throttle: f64, dt: f64) {
        // Electrical: V = I*R + back-EMF
        // back-EMF = current_rpm / kv
        // Torque = Kt * I = (60/(2π*KV)) * I
        // Angular accel = Torque / rotor_inertia
        
        let back_emf = self.current_rpm / self.kv;
        let voltage_diff = voltage * throttle - back_emf;
        let current = voltage_diff / self.motor_resistance;
        let torque = (60.0 / (2.0 * PI * self.kv)) * current;
        let angular_accel = torque / self.rotor_inertia;
        
        self.current_rpm += angular_accel * dt;
    }
}
```

**Damped Light (Active Braking)**:
```rust
// When throttle drops, apply reverse voltage to brake motor
if throttle < prev_throttle - threshold {
    let brake_voltage = voltage * brake_strength;
    // Apply reverse torque
    let brake_torque = -(60.0 / (2.0 * PI * self.kv)) * (brake_voltage / self.motor_resistance);
    // Add to angular acceleration
}
```

**Config additions**:
- `rotor_inertia_kg_m2: f64` to `MotorConfig`
- `motor_resistance_ohm: f64` to `MotorConfig`
- `damped_light_strength: f64` to `EscConfig`

---

### Phase 6: iTerm Relax

**Goal**: Prevent I-windup during fast stick inputs

**Implementation**:
```rust
fn calculate_iterm_relax(setpoint: f64, prev_setpoint: f64, threshold: f64) -> f64 {
    let setpoint_velocity = (setpoint - prev_setpoint).abs();
    if setpoint_velocity > threshold {
        // Reduce I accumulation
        let factor = threshold / setpoint_velocity;
        factor
    } else {
        1.0
    }
}
```

**Config**:
- `iterm_relax_threshold: f64` (deg/s per tick, default ~100)

---

## Parameter Reference (from Claude)

### Critical (17 parameters)
- Stick axes (4)
- Rates: RC rate, super rate, expo (3 per axis = 12)
- PID: P gain (3)
- KV rating (1)
- Prop: diameter, pitch, thrust coefficient (3)
- Battery: cell count (1)
- Airframe: AUW, wheelbase, MoI (3)
- Aerodynamics: thrust model (1)
- Environment: gravity (1)

### High (13 parameters)
- PID: I gain, D gain, feed-forward (9)
- ESC: damped light (1)
- Motor: Rm, rotor inertia (2)
- Prop: blade count (1)
- Battery: internal resistance (1)
- Airframe: CG offset (1)
- Aerodynamics: induced drag (1)

### Medium (12 parameters)
- Pilot: deadband (1)
- PID: TPA, gyro lowpass, D-term lowpass, iTerm relax (4)
- ESC: PWM rate (1)
- Motor: no-load current (1)
- Prop: chord (1)
- Battery: voltage curve (1)
- Aerodynamics: propwash interaction, parasitic drag, gyroscopic precession (3)
- Environment: air density, wind (2)

### Low (9 parameters)
- PID: anti-gravity (1)
- ESC: motor timing (1)
- Motor: pole count (1)
- Airframe: frame drag (1)
- Aerodynamics: ground effect (1)
- Environment: humidity (1)
- Battery: capacity (1)
- Prop: planform area (1)

---

## Implementation Order

1. **Rate curves** - Foundation for everything else
2. **IMU simulation** - Need gyro for PID
3. **PID controller** - Core stabilization
4. **Airmode** - Zero-throttle authority
5. **Rotor inertia** - Realistic propwash
6. **iTerm relax** - Prevent windup
7. **Feed-forward** - Crisp response
8. **Damped light** - Active braking
9. **Gyro/D-term lowpass** - Noise filtering
10. **TPA** - High-throttle stability

---

## File Structure

```
rust/src/
├── lib.rs              # WasmSimulation bindings
├── simulation.rs       # Multi-drone manager
├── drone.rs            # DroneConfig, DroneState
├── controller.rs       # ControllerInput
├── config.rs           # Constants, RateConfig
├── rates.rs            # Rate curves (NEW)
├── imu.rs              # IMU simulation (NEW)
├── pid.rs              # PID controller (NEW)
├── mixer.rs            # Motor mixing + airmode (NEW)
├── physics/
│   ├── mod.rs          # PhysicsEngine trait
│   ├── simple.rs       # Current simple physics
│   └── realistic.rs    # New realistic physics (NEW)
└── presets/
    ├── mod.rs
    ├── micro_whoop.rs
    ├── cinelog35.rs
    └── mini_freestyle.rs
```

---

## Testing Strategy

1. **Unit tests** for each component (rates, PID, IMU, mixer)
2. **Integration tests** with known drone configs
3. **Comparison tests** against Betaflight blackbox logs (if available)
4. **Manual testing** with gamepad for feel validation

---

## Notes

- Keep `SimplePhysics` for testing/fallback
- New engine: `RealisticPhysics` with full loop
- All parameters should be configurable via JSON
- Presets should include PID tuning defaults
- Consider adding a "tuning mode" to adjust PID in real-time
