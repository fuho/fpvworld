# Follow-up Report v2 (re-prompted) — Structured Gyro Noise & Attitude Estimator

> **Source:** Gemini Pro, re-prompted run, 2026-06-14. Supersedes
> [05-gemini-report-part2.md](05-gemini-report-part2.md). Comparison + review in
> [08-review-part2-v2.md](08-review-part2-v2.md). Prose condensed; all numbers/formulas/code
> structure preserved verbatim.

## PART 1 — Structured Gyro Noise

### Spectral structure (3 classes)
- **Broadband floor (white):** MPU6000 5.0 mdps/√Hz → **0.1118 deg/s RMS** over 500 Hz BW;
  ICM-42688-P 2.8 mdps/√Hz → 0.0626 deg/s RMS. Continuous excitation source.
- **Motor harmonics (narrowband):** f0 = RPM/60, sweeping 50→500 Hz (3k→30k RPM). Overtones
  from imbalance + blade-pass + magnetic interactions. **Energy ratio H1:H2:H3 ≈ 1.0 : 0.3 :
  0.8** — H3 = blade-pass frequency (triblade) often exceeds H2.
- **Frame resonance (bandpass):** CFRP bending/torsion modes 100–250 Hz; ζ≈0.05–0.06 →
  **Q = 1/(2ζ) ≈ 8.3–10**. Couples *multiplicatively* with harmonics: when a harmonic sweeps
  through f_center it's amplified by Q → transient spikes.

### Aliasing (NEW vs v1 — now modeled, not omitted)
1 kHz loop → Nyquist 500 Hz. MPU6000 lacks hardware anti-alias filter, so energy >500 Hz
**folds back**. Example: 24k RPM → H3 at 1200 Hz aliases to |1200−1000| = 200 Hz, appearing as
a secondary diagonal that *descends* as throttle rises. The generator must wrap harmonics
around the 500 Hz boundary to match real blackbox spectra.

### Amplitude scaling
Unbalance centripetal force F = m·r·ω² and aerodynamic force ∝ thrust ∝ RPM² → unified
exponent **n = 2**. Raw unfiltered noise at 25–30k RPM realistically peaks **±500 to ±1000
deg/s** (per blackbox logs). Functional form:

`A_{i,k}(RPM) = c_k · (RPM_i/1000)²  [deg/s]`,  with **c1=1.2, c2=0.36, c3=0.96**.

### Generator (NEW: recurrence oscillator, zero trig in hot path)
Avoid 36 sin() calls/tick. Use a **2nd-order recursive (Goertzel/digital-waveguide)
oscillator**: `y[n] = 2cos(ω0)·y[n-1] − y[n-2]` (1 mult + 1 sub per harmonic). ω0 =
2π·k·RPM_i/(60·fs). Recompute the `2cos(ω0)` coefficient **only when RPM changes > ~10**
(keeps trig out of the hot loop). Frame resonance via Direct-Form biquad bandpass at f_center.
Per-motor scalar vibration projected to roll/pitch/yaw via a **static quad-X geometric sign
matrix** (not redundant per-axis synthesis). **Aggregate < 50 FLOPs/tick.**

```rust
// 4 motors × 3 harmonics = 12 oscillators
struct MotorHarmonic { y1: f32, y2: f32, coef: f32, amplitude: f32 } // coef = 2cos(ω0)
const C_H1: f32 = 1.20; const C_H2: f32 = 0.36; const C_H3: f32 = 0.96;
const RPM_TO_RAD: f32 = (2.0*PI) / (60.0*1000.0);

fn generate_tick(&mut self, rpms: &[f32;4]) -> [f32;3] {
    let mut nx = self.fast_gaussian()*0.1118; // broadband floor
    let mut ny = self.fast_gaussian()*0.1118;
    let mut nz = self.fast_gaussian()*0.1118;
    for (i,&rpm) in rpms.iter().enumerate() {
        let rpm_sq = (rpm*0.001)*(rpm*0.001);
        let scales = [C_H1,C_H2,C_H3];
        let mut vib = 0.0;
        for k in 1..=3 {
            let s = &mut self.harmonics[i*3+(k-1)];
            let y = s.coef*s.y1 - s.y2;     // recurrence oscillator
            s.y2 = s.y1; s.y1 = y;
            vib += y * scales[k-1] * rpm_sq;
        }
        // quad-X geometric projection (signs per motor)
        let sr = if i==0||i==3 {-1.0} else {1.0};
        let sp = if i==0||i==1 { 1.0} else {-1.0};
        let sy = if i==0||i==2 {-1.0} else {1.0};
        nx += vib*sr*0.707; ny += vib*sp*0.707; nz += vib*sy*0.500;
    }
    nx = self.resonance_biquad(nx,0); ny = self.resonance_biquad(ny,1); // 180Hz Q=8
    [nx,ny,nz]
}
```

### Param table
| Param | Real range | Default | Unit |
|---|---|---|---|
| broadband_density | 0.05–0.25 | 0.1118 | deg/s RMS |
| c1 / c2 / c3 | — | 1.2 / 0.36 / 0.96 | deg/s per (kRPM)² |
| resonance f_center | 100–250 | 180 | Hz |
| resonance Q | 8.3–10 | 8 | — |

### Tuning theory (why filters must bite)
PID D-term = high-pass: differentiation multiplies amplitude by ω, so 300 Hz noise is amplified
~30× more than a 10 Hz maneuver. Unfiltered → ESC duty chatter → current surging → heat
(modeled by our motor model → thrust saturation/clipping/rough flight). Every causal filter
adds phase lag: PT1 `φ = −arctan(f/fc)`. A conservative BF stack ≈ 4–7 ms delay; **5 ms at
50 Hz = 90° phase shift** (Δφ = 360·f·Δt). Crossing −180° open-loop → instability. RPM filter
(bidir-DShot) tracks f0/2f0/3f0 with narrow notches → kills noise at far lower phase cost than
broad LPFs. Net: the sim enforces the same P/D ceiling as real hardware.

### Validation (spectrogram, throttle sweep 0→100% / 10 s, PIDtoolbox)
- Broadband floor uniform ≈ −40 dB/Hz.
- H1 sharp diagonal tracking RPM/60 up to ~400 Hz.
- H3 diagonal tracking 3·RPM/60, hits Nyquist and **folds backward** (aliasing).
- Frame resonance = static horizontal band at 180 Hz, decoupled from throttle.
- Filters active → D-term clean; disabled → saturation/chatter.

## PART 2 — Attitude Estimator (Angle / Horizon)

### Algorithm
Betaflight = nonlinear passive complementary filter (**Mahony AHRS** on SO(3), `imu.c`), not
EKF. Predict: integrate gyro into quaternion. Correct: rotate body Z, cross-product vs measured
accel → angular error, scaled by **Kp = imu_dcm_kp/10000 = 2500/10000 = 0.25**. Accel rejected
unless squared norm ∈ **[0.81, 1.21]** (0.9–1.1 g). ki omitted (BF default 0).

### Error modes (what feeding true orientation hides)
1. **Linear-accel contamination ("punch-out tilt"):** accel reads specific force f = g − a.
   Hard forward accel pushes f backward; if |f| stays in trust window, Kp=0.25 drags the
   estimate at ~14 deg/s → sustained 3 s burst can skew "level" up to ~40°; stick release →
   drone "bounces back"/rears up, takes seconds to recover.
2. **Vibration rejection drift:** spikes push |accel| > 1.21 g → accel rejected for long windows
   → pure gyro dead-reckoning → slow roll/pitch wander at centered sticks.
3. **Coning/sculling:** first-order Euler integration of non-commutative rotations rectifies
   orthogonal oscillations into DC drift ∝ ½ω²Δt. Minimal at 1 kHz but real under heavy vibe.
4. **Yaw drift:** no magnetometer → Z integrates gyro only; ~0.05 deg/s thermal bias walk →
   heading drifts, needs constant micro-yaw.

### Estimator (run real Mahony on synthetic specific force)
`a_sensor = R_world→body · [0,0,1g] − v̇_body_linear`, + Gaussian accel white noise (accel is
heavily LPF'd pre-fusion, so structured vibe less critical than on gyro). **~80 FLOPs/tick, 2
invSqrt.** Gyro bias injected (NEW vs v1): `gyro_bias = [0,0,0.00087]` rad/s ≈ 0.05 deg/s yaw.

```rust
struct MahonyAhrs { q:[f32;4], kp:f32 /*0.25*/, gyro_bias:[f32;3] /*[0,0,0.00087]*/ }
fn update(&mut self, g:[f32;3], a:[f32;3], dt:f32) {
    let acc_sq = a[0]*a[0]+a[1]*a[1]+a[2]*a[2];
    let (mut ex,mut ey,mut ez)=(0.0,0.0,0.0);
    if acc_sq > 0.81 && acc_sq < 1.21 {            // BF trust window = vibe rejection
        let inv = 1.0/acc_sq.sqrt();
        let (nax,nay,naz)=(a[0]*inv,a[1]*inv,a[2]*inv);
        // estimated gravity dir from quaternion (DCM third row)
        let vx = 2.0*(q.x*q.z - q.w*q.y);
        let vy = 2.0*(q.w*q.x + q.y*q.z);
        let vz = q.w*q.w - q.x*q.x - q.y*q.y + q.z*q.z;
        ex=(vy*naz - vz*nay)*kp; ey=(vz*nax - vx*naz)*kp; ez=(vx*nay - vy*nax)*kp;
    }
    let gc = [g[0]+ex+bias[0], g[1]+ey+bias[1], g[2]+ez+bias[2]];
    // first-order Euler quaternion integrate (preserves coning), then normalize
}
```

### Validation — "Punch-Out Tilt"
Angle mode, full forward pitch (30°) + 100% throttle, hold 3 s, release. Expect: NO instant
snap to 0°; drone rears back **~15–25°** then drifts to level over 2–3 s as Kp overrides the
false integration. Mirrors real punch-out-recovery blackbox.
