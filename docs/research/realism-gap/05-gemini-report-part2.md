# Follow-up Report — Structured Gyro Noise & Attitude-Estimator Realism

> **Source:** Gemini Pro, returned 2026-06-14, in response to
> [04-followup-research-prompt.md](04-followup-research-prompt.md). Verbatim capture; our
> critical review is in [06-review-part2.md](06-review-part2.md).

---

## PART 1 — Structured gyro noise model (make the filters bite)

### Physics: Noise Sources & Spectral Structure

MEMS gyroscopes (MPU6000, ICM-42688-P) are highly sensitive to mechanical vibration through the carbon airframe. On a 5" quad the spectrum has three components:

1. **Motor-harmonic noise (narrowband):** imbalance → centripetal force → sinusoidal vibration. Fundamental `f0 = RPM/60`, plus `2f0, 3f0` from non-linear frame compliance. Betaflight tracks up to 3 harmonics per motor (12 peaks).
2. **Frame structural resonance (bandpass):** carbon 5" frame primary bending mode 150–300 Hz, damping ratio ζ≈0.05 (Q≈10). Amplifies harmonics sweeping through the band.
3. **Sensor broadband (white):** MPU6000 ≈ 5.0 mdps/√Hz; ICM-42688-P ≈ 2.8 mdps/√Hz.

At 1 kHz sim tick, Nyquist = 500 Hz. A 30,000 RPM motor → 500 Hz fundamental, so 2f0/3f0 exist above Nyquist and would alias in a real ADC. Since noise is synthesized at 1 kHz, harmonics above Nyquist can be omitted (saves FLOPs) while still stressing the FC.

### Model: Amplitude vs Operating Point

Unbalance force `F = m·r·ω²` → fundamental vibration amplitude scales **quadratically** with RPM.

`N_gyro(t) = N_white + N_frame_res(t) + Σ_{i=1..4} ( A · ω_i² · sin(ω_i t + φ_i) )`

where A is an empirical unbalance coefficient, N_frame_res is white noise through a resonant bandpass.

### Minimal Real-Time Generator & Pseudocode

Avoid per-tick `sin()`/`cos()` for 4 motors. Use a phase accumulator + small sine LUT, and a Direct-Form-II biquad for frame resonance. **~25 FLOPs/tick, 4 LUT lookups, no branching.**

```rust
// Init (once)
const SINE_TABLE_SIZE: usize = 1024;
// sine_table[i] = sin(i * 2π / SINE_TABLE_SIZE)

// State
let mut motor_phases: [f32; 4] = [0.0; 4]; // 0..1
let mut biquad_v1 = 0.0; let mut biquad_v2 = 0.0;

// 1000 Hz
fn generate_gyro_noise(base_gyro: [f32;3], motor_rpms: [f32;4], params: &NoiseParams, dt: f32) -> [f32;3] {
    let mut harmonic_noise = 0.0;
    for i in 0..4 {
        let hz = motor_rpms[i] / 60.0;
        motor_phases[i] += hz * dt;
        if motor_phases[i] >= 1.0 { motor_phases[i] -= 1.0; }
        let index = (motor_phases[i] * SINE_TABLE_SIZE as f32) as usize % SINE_TABLE_SIZE;
        let sin_val = sine_table[index];
        let amplitude = params.unbalance_coeff * hz * hz; // quadratic
        harmonic_noise += amplitude * sin_val;
    }
    // Frame resonance: bandpass-filtered white noise (Direct Form II biquad)
    let raw_white = fast_gaussian_rng() * params.broadband_density;
    let v = raw_white - params.bp_a1 * biquad_v1 - params.bp_a2 * biquad_v2;
    let res_noise = params.bp_b0 * v + params.bp_b1 * biquad_v1 + params.bp_b2 * biquad_v2;
    biquad_v2 = biquad_v1; biquad_v1 = v;
    // Combine (roll/pitch see more than yaw)
    [ base_gyro[0] + harmonic_noise*1.0 + res_noise*1.0 + fast_gaussian_rng()*params.broadband_density,
      base_gyro[1] + harmonic_noise*0.9 + res_noise*0.9 + fast_gaussian_rng()*params.broadband_density,
      base_gyro[2] + harmonic_noise*0.3 + res_noise*0.3 + fast_gaussian_rng()*params.broadband_density ]
}
```

### Parameter Table

| Parameter | Description | Real range | Sim default | Unit |
|---|---|---|---|---|
| `broadband_density` | sensor noise, 5.0 mdps × √500Hz | 0.05–0.25 | 0.11 | deg/s RMS |
| `unbalance_coeff` | quadratic motor-noise multiplier | 2e-4 to 1e-3 | 5e-4 | deg/s / Hz² |
| Resonance f_center | carbon frame resonance center | 150–300 | 220.0 | Hz |
| Resonance Q | frame quality factor | 8.0–15.0 | 10.0 | — |
| biquad b0,b1,b2 | precomputed bandpass at 1 kHz | — | DSP cookbook | — |

### Closing the Loop: Why This Matters for Tuning

D-term differentiates the gyro. Noiseless → D=100 is free. With noise, D amplifies the harmonics; filters off → D-term spikes (500+ on the PID sum), max alternating duty every ms → motor heating / stutter. Enabling filters costs **phase delay**: a PT1 at 100 Hz = exactly 45° lag at 100 Hz = 1.25 ms. Two PT1 + a notch push response back in time, shrinking phase margin; too-high P/D crosses −180° → physical oscillation. The sim then enforces the same tuning ceiling as reality.

### Validation Targets

Strap down (no props), sweep throttle 0→100%, export blackbox, open in PIDtoolbox:
1. Four diagonal lines (motor fundamentals) sweeping ~50→500 Hz with throttle.
2. A persistent horizontal band at f_center (e.g. 220 Hz), brighter where motor lines cross it.
3. Noise floor ~ −40 dBm (ambient MEMS white).

---

## PART 2 — Attitude-Estimator Realism (Angle / Horizon mode)

### Physics: What Real FCs Run

Betaflight runs no EKF (MCU constraints) — a **nonlinear complementary filter** (Mahony), in `imu.c` `imuMahonyAHRSupdate`. Gyro accurate short-term but drifts; accel noisy short-term but tracks gravity long-term. Integrate gyro into quaternion, compute cross-product error between *estimated* gravity and *measured* accel, scale by `imu_dcm_kp` (default 2500 → internal Kp=0.25), feed back to correct drift.

### Error Modes We're Missing (we feed true orientation → zero error)

1. **Accel contamination by linear acceleration:** accel measures specific force `f = g − a_linear`. Hard punch-out (~15 m/s²) → specific force points diagonally backward, not "down". Trusting it → false pitch-up → commands pitch-down. Betaflight rejects accel when |accel| outside 0.9g–1.1g.
2. **Gyro drift during rejection:** hard accel > 1.1g → accel ignored → pure gyro integration. Bias 0.5 deg/s over a 4 s punch-out → 2.0° attitude error.
3. **Coning / integration error:** integrating 3D rotation at 1 kHz with linear approximations drifts (non-commutativity), on top of sensor drift.

### Perceptible Consequences

In Angle/Horizon: pitch forward hard → accelerate → >1.1g → accel ignored → gyro drifts. Center stick to brake → decelerate → specific force re-enters 0.9–1.1g → Mahony re-accepts accel → detects discrepancy → snaps back to true level. Pilots feel a drone that **"bounces back"/fights to level** after hard maneuvers. Also, no magnetometer → yaw drift couples into pitch/roll when banking → slow horizon tilt.

### Minimal Real-Time Estimator & Pseudocode

Don't model proof-masses. Generate specific force from the rigid-body solver, add noise, run the actual Mahony algorithm. **~40 FLOPs/tick, 1 invSqrt.**

```rust
// State: q = [w,x,y,z]
fn update_attitude_estimator(true_gyro: [f32;3], true_linear_accel: [f32;3],
    R: [[f32;3];3], params: &EstimatorParams, dt: f32) -> [f32;4] {
    // 1. Specific force f_world = g_world - a_world, then rotate to body via R^T
    let g_world = [0.0, 0.0, 9.81];
    // sf_world = g_world - true_linear_accel; ax,ay,az = R^T * sf_world
    // add accel white noise (~70 µg/√Hz); normalize to g
    // 2. Mahony: reject if |a|² outside [0.81, 1.21]; else normalize,
    //    estimate gravity dir from q, cross-product error e = a × v
    // 3. g_corr = true_gyro + Kp * e ; integrate quaternion 0.5*dt; normalize
    q
}
```
*(Betaflight 0.9–1.1g clamp = squared [0.81,1.21]. imu_dcm_ki omitted — BF default 0.)*

### Parameter Table

| Parameter | Description | Real range | Sim default | Unit |
|---|---|---|---|---|
| `dcm_kp` | Mahony P gain (imu_dcm_kp/10000) | 0.10–0.50 | 0.25 | — |
| `accel_noise_density` | accel white noise | 0.05–0.20 | 0.10 | m/s² RMS |

### Validation Targets

1. **Hover:** feed estimated quaternion (not true) into the FC → hovers level in Angle mode.
2. **Acceleration test:** full forward pitch 3 s in Angle, release to center.
3. **Bounce-back:** pitch doesn't snap to exact 0.0 — over-rotates slightly / drifts back to 0
   over ~500 ms as Mahony reconciles accumulated gyro drift against the re-trusted specific
   force. Mimics a real punch-out-recovery blackbox.
