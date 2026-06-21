# Sensor & Filter Chain: IMU, Gyro Noise, LPFs, Attitude Estimator

Subsystem: Sensor model + filter primitives — `rust/src/imu.rs`, `rust/src/filters.rs`, `rust/src/attitude.rs`, `rust/src/analysis.rs`, `rust/src/noise.rs`

---

## Sensor pipeline overview

```
true body rates (rad/s, physics integrator)
  │  multiply × RAD_TO_DEG  →  deg/s
  ▼
imu::Imu::update()
  ├─ RPM-keyed harmonic oscillators × 4 motors × 3 harmonics
  │    (magic-circle form; amplitude ∝ rpm²)
  ├─ per-axis 180 Hz bandpass biquad (frame resonance shaping)
  ├─ Gaussian white floor (added AFTER biquad)
  ├─ + static bias (placeholder: roll+0.1, pitch−0.07, yaw+0.05 deg/s)
  ├─ 150 Hz PT1 low-pass (per axis)
  └─ 1-sample transport delay (VecDeque)
           │
           │  filtered_gyro_deg_s
           ▼
  attitude::MahonyEstimator::update()     (Angle/Horizon mode only)
           │   fuses noisy gyro + synthetic specific force
           │   → estimated orientation quaternion
           │
           ▼
  PID rate controller (flight_controller in realistic.rs)
           │   gyro consumed directly as rate feedback
           │
           ▼
  analysis::extract_axis_trace()          (headless autotune only)
           └─ 80 Hz PT1 gyro LPF before step detection
```

The `Imu` struct (`imu.rs`) is owned by `RealisticPhysics` (`physics/realistic.rs:35`). `Imu::update` is called once per physics tick (`realistic.rs:517–519`) with the 1-tick-stale motor RPMs from the previous `update_power_train` call — this is intentional and documented; stale by one tick is acceptable for noise generation purposes.

---

## imu.rs — noise model

### Key constants (`imu.rs:20–51`)

| Constant | Value | Meaning |
|---|---|---|
| `BROADBAND_DENSITY` | 0.5 deg/s RMS | Gaussian white floor per axis. Calibrated placeholder: physspec value is ~0.11 deg/s (MPU-6000 5 mdps/√Hz × √500 Hz). Will be lowered once calibrated against real blackbox data. |
| `C1` | 0.006 deg/s/(kRPM)² | H1 (fundamental unbalance) amplitude coefficient |
| `C2` | 0.0018 deg/s/(kRPM)² | H2 (twice per rev) amplitude coefficient |
| `C3` | 0.0048 deg/s/(kRPM)² | H3 (3-blade blade-pass) amplitude coefficient |
| `RESONANCE_HZ` | 180.0 Hz | Frame-resonance biquad centre (stiff 5" carbon arm) |
| `RESONANCE_Q` | 8.0 | Quality factor (ζ ≈ 0.06) |
| `SAMPLE_RATE_HZ` | 1000.0 Hz | Assumed tick rate |
| `RPM_RECOMPUTE_THRESHOLD` | 10.0 RPM | Minimum RPM change before recomputing oscillator `k` |
| `ROLL_PITCH_PROJECTION` | 0.707 | Roll/pitch coupling of motor vibration |
| `YAW_PROJECTION` | 0.5 | Yaw coupling (smaller: yaw is mechanically decoupled) |

All coefficient values are marked `PLACEHOLDER` — calibrate against a strapped-down Blackbox throttle sweep before treating them as physically accurate.

### RPM-keyed harmonic oscillators

Each of the 4 motors has 3 harmonic oscillators stored as `harmonics: [Oscillator; 12]` indexed `[motor * 3 + harmonic_idx]`. Each harmonic `h ∈ {1, 2, 3}`:

1. Target frequency: `f = h × rpm / 60` Hz; aliased via `f_alias = |f − fs × round(f/fs)|` when above Nyquist (`imu.rs:290–295`).
2. Amplitude scale: `amp_scale = (rpm / 1000)²` — quadratic in RPM (`imu.rs:278`).
3. Oscillator stepped one sample; output `u` multiplied by `coeff × amp_scale`.

The scalar per-motor vibration is projected onto roll/pitch/yaw axes using `QUAD_X_ROLL_SIGN`, `QUAD_X_PITCH_SIGN`, `QUAD_X_YAW_SIGN` (±1 Quad-X layout, Betaflight default M1-FR/M2-FL/M3-RR/M4-RL) times the respective projection constants (`imu.rs:313–315`). Vibration couples equally in magnitude; signs are used but RMS sums are unsigned.

### Magic-circle oscillator (`imu.rs:67–138`)

```
struct Oscillator { u: f64, w: f64, k: f64 }

// Per step:
u += k * w
w -= k * u
// k = 2 * sin(π * f / sample_rate)
```

This is the amplitude-stable "magic-circle" coupled oscillator. Unlike the 2cos-ω form, amplitude is preserved when `k` changes (RPM changes), making it safe for frequency-modulated vibration without energy drift.

`set_freq()` recomputes `k` from Hz and renormalises `(u, w)` to unit amplitude to bound the energy drift from a `k` jump (`imu.rs:99–111`). `step()` also renormalises after every step (`imu.rs:122–130`) — the `sqrt` fires 12 times per 1 kHz tick (4 motors × 3 harmonics) which is negligible.

Oscillators are only recomputed when RPM changes by more than `RPM_RECOMPUTE_THRESHOLD` (10 RPM), keeping `sin()` out of the hot inner loop (`imu.rs:299–302`).

### Frame-resonance biquad

After accumulating the per-axis harmonic sums, each axis passes through a `Biquad::bandpass(180.0, 8.0, sample_rate)` (`imu.rs:219, 328–331`). This shapes motor lines so they brighten as their harmonics sweep through the ~180 Hz band.

The white floor is added **after** this biquad (`imu.rs:333–337`). Applying the 180 Hz bandpass to broadband noise would convert it to a coherent 180 Hz tonal disturbance, which the D-term derivative amplifies — destabilising existing PID tunes. Keeping the floor broadband is the lowest-risk departure from a naive "everything through the biquad" design.

### Static bias

`bias_deg_s: DVec3::new(0.1, -0.07, 0.05)` is added to the noisy signal before the LPF (`imu.rs:340`). These are placeholder values matching the corresponding constants in `attitude.rs::GYRO_BIAS_DEG_S` so both the IMU and the Mahony estimator share the same calibration target.

### 150 Hz PT1 gyro LPF

Three per-axis `Pt1Filter::new(150.0)` instances, updated with the current `dt` (`imu.rs:342–346`). Mirrors a typical Betaflight `gyro_lowpass_hz` value.

### Transport delay and the 1-sample decision (`imu.rs:226–237`)

The output of the PT1 filter is pushed into a `VecDeque`; the front element (oldest) is returned after the buffer reaches `delay_samples + 1` entries.

`delay_samples = 1` (was 2). The change is documented at `imu.rs:227–237`: the extra millisecond of delay (1 sample at 1 kHz) caused 25–40° of phase lag at the 30–100 Hz where small, low-inertia cinewhoops close their rate loop. That lag pushed them past their stability margin into a sustained limit cycle (motors railing 0↔1, ~40–75 A hover current, mushy throttle). Larger craft (nazgul5_v3 etc.) are unaffected at either delay value. See `docs/research/cinewhoop-vibration.md` for the analysis.

### `Imu::reset()` (`imu.rs:355–370`)

Resets all PT1 filters, clears the delay buffer, resets all oscillators to canonical state `(u=0, w=1)`, zeroes resonance biquads, clears `last_rpm` (forcing full recompute on next tick), and restores `rng` from the stored `seed`. The seed restore is critical: it makes a reset flight replay bit-for-bit, which is required for deterministic replay and the validation fingerprint goldens.

### PRNG (`imu.rs:143–173`)

`struct Rng(u64)` — xorshift64* with Box-Muller normal sampling. Used by `Imu` for the white floor, by `MahonyEstimator` (seeded at `0xF1EE7 + 1` — one more than the `Imu` seed — to keep accel and gyro noise statistically independent), and by `wind.rs` and `physics/aero.rs` for propwash/wind noise — same PRNG type, separate instances, separate seeds. `noise.rs` is entirely separate (terrain, not PRNG-based).

---

## filters.rs — filter primitives

### PT1 — `Pt1Filter` (`filters.rs:3–34`)

First-order IIR low-pass. Bilinear-approximation coefficient:

```
rc = 1 / (2π × cutoff_hz)
k  = dt / (dt + rc)
state += k × (input − state)
```

On the first call after construction or `reset()`, the filter is initialised to the input sample (no DC transient). Units: whatever the input is; `cutoff_hz` in Hz, `dt` in seconds.

Used by: gyro LPF in `Imu` (150 Hz), RC smoothing, propwash PT1, various aero filters, and the analysis pre-filter (80 Hz).

**Use PT1 when:** you need a simple, computationally cheap smooth or single-pole roll-off; rate loop filters, sensor smoothing with known cutoff.

### Biquad — `Biquad` (`filters.rs:47–97`)

Second-order IIR, Direct-Form II transposed:

```
y[n]  = b0·x[n] + s1
s1    = b1·x[n] − a1·y[n] + s2
s2    = b2·x[n] − a2·y[n]
```

Only the `bandpass` constructor is present. Coefficients are from the RBJ cookbook (constant-skirt-gain peak):

```
w0    = 2π × f_center / sample_rate
alpha = sin(w0) / (2 × Q)
b0 =  alpha / a0,  b1 = 0,  b2 = −alpha / a0
a1 = −2cos(w0) / a0,  a2 = (1−alpha) / a0
(a0 = 1 + alpha, used only for normalisation)
```

`apply(&mut self, x: f64) -> f64` takes a single sample (no `dt` argument — sample rate is baked into the coefficients at construction). The biquad must be rebuilt if the sample rate changes; `Imu::update` detects tick-rate changes via `last_dt` and rebuilds accordingly (`imu.rs:260–266`).

`reset()` zeroes `s1` and `s2` (the two delay lines). A reset followed by zero input gives zero output immediately (`filters.rs:93–97`).

Used by: frame-resonance bandpass in `Imu` (180 Hz, Q=8), and available for notch/shelf use elsewhere.

### PT3 — `Pt3Filter` (`filters.rs:99–138`)

Three cascaded PT1 stages with Betaflight's cutoff correction constant applied so the −3 dB point lands on the specified `cutoff_hz`:

```
const PT3_CUTOFF_CORRECTION: f64 = 1.961459177;  // 1/sqrt(2^(1/3) − 1)
rc = 1 / (2π × cutoff_hz × PT3_CUTOFF_CORRECTION)
k  = dt / (dt + rc)
stages[0] += k × (input − stages[0])
stages[1] += k × (stages[0] − stages[1])
stages[2] += k × (stages[1] − stages[2])
```

The correction constant `1.961459177` matches Betaflight's `pt3FilterGain` (`filters.rs:109`). On first call the three stages are all initialised to `input`, eliminating the startup transient.

**Use PT3 when:** you need steeper roll-off than PT1 with a calibrated −3 dB point; RC input smoothing where BF parity matters. PT3 has more lag than PT1 at the same nominal cutoff (confirmed by `test_pt3_lags_more_than_pt1`).

### `reset()` semantics (all three types)

All three filters use the same pattern: zero internal state and set `initialized = false` (or zero the biquad delay lines). The next `apply()` call re-initialises from the new input. This means after a reset the filter output equals the input on the first sample and then begins filtering — no startup spike.

---

## attitude.rs — Mahony complementary filter

### Purpose

`MahonyEstimator` fuses the noisy Epic-1 gyro output with a synthetic body-frame specific force derived from the true physics linear acceleration. It maintains `q_est: DQuat` (body → world rotation). The estimated quaternion feeds the Angle and Horizon level loop rate-target generator (`realistic.rs:540, 549, 557`). Acro mode uses the gyro directly; the estimator is updated every tick regardless of mode but only its output is gated by flight mode.

### Coordinate convention (`attitude.rs:9–14`)

- X = right (pitch axis), Y = forward (roll axis), Z = up (yaw axis).
- `q_est` rotates body → world: `v_world = q * v_body`.
- Gravity in world frame: `(0, 0, −g)`. Specific force (what an accelerometer reads) at hover: `(0, 0, +g)` in both world and body frames.

### Specific-force derivation (`attitude.rs:171–195`)

The caller (`realistic.rs`) supplies `true_linear_accel_world` — total kinematic acceleration `(force+gravity+drag)/mass`, which is zero in hover and upward-positive during a punch-out.

The specific force that a real MEMS accelerometer reads:

```
f = a_total + g_up_world       (g_up_world = (0, 0, +9.81))
```

In body frame: `g_body = R^T × (a_total + g_up_world)` where `R^T = true_orientation.inverse()` (the caller-supplied true physics orientation, not the estimated `q_est`). Using the true orientation here means the synthetic accelerometer reads the real body-frame gravity, giving the Mahony filter a ground-truth specific-force to correct against regardless of any drift in `q_est`.

This was corrected from an earlier (wrong) form `g_up − a_total` — the regression test `test_realistic_2g_punch_exits_trust_window` guards this (`attitude.rs:379–430`).

Accel white noise (`ACCEL_NOISE_G = 0.005 g` RMS) is added per axis via the estimator's own `Rng` (seeded at `0xF1EE7 + 1`, independent from `Imu`'s RNG seeded at `0xF1EE7`).

### Trust window

The accel correction is skipped if the specific-force magnitude-squared falls outside `[ACCEL_TRUST_SQ_LO, ACCEL_TRUST_SQ_HI]` — i.e. `[0.81, 1.21]` g² (`attitude.rs:60–66`). The bounds are checked on the SQUARED magnitude, matching Betaflight's `accSquaredNorm` implementation. At 2 g punch: `|f|² = 9 g²` — well outside, so accel is suppressed and the estimator runs gyro-only.

### Algorithm steps (`attitude.rs:171–242`)

1. Compute `f_body`; check trust window.
2. Compute cross-product error: `err = f_hat × (q_est.inverse() × Z)` where `Z = (0,0,1)` is world-up. The second term is the estimated gravity direction in body frame (third column of `R^T`).
3. Integral accumulator: `integral_err += err × KI × dt`. `KI = 0.0` (BF default), so this term is dormant.
4. Correct gyro: `gyro_rad_s = gyro_deg_s × DEG_TO_RAD + err × KP + integral_err`. `KP = 0.25` (BF default `imuMahonyKp`).
5. Quaternion integration (first-order axis-angle): `delta = from_axis_angle(ω / |ω|, |ω| × dt)`, then `q_est = normalise(q_est × delta)`. Skipped when `|ω| < 1e-10` to avoid divide-by-zero.

### `reset()` (`attitude.rs:121–124`)

Accepts the true orientation quaternion (provided by `RealisticPhysics` on arm). Sets `q_est` to that value and zeroes `integral_err`. The `Rng` is NOT reset — accel noise does not need to replay deterministically since the trust window means a few samples of noise are immaterial. The lazy-init flag `mahony_needs_init` in `realistic.rs` ensures `reset` is called on the first FC tick after arm.

### Drift behaviour

With `KI = 0`, there is no integral wind-up. Gyro bias drift is counteracted only by the proportional Mahony correction (Kp-weighted cross-product). A constant gyro bias at hover stays suppressed by the accel correction; during sustained high-g manoeuvres (accel outside trust window) the estimator integrates the raw biased gyro and drifts, producing realistic bounce-back when the pilot relaxes the stick.

---

## analysis.rs — step-response analyzer

### Purpose

`analysis.rs` is a faithful 1:1 Rust port of `frontend/src/autotune.js`'s `findSteps` / `measureStep` / `aggregateMeasures` so the headless Rust tuner optimises against exactly the same metrics shown in the in-app Step-Response view (`analysis.rs:1–12`).

Consumes `BbFrame` slices (`setpoint` + `gyro` per axis, deg/s, BF order [roll, pitch, yaw]).

### 80 Hz gyro LPF rationale (`analysis.rs:19–35`)

```rust
pub const GYRO_LPF_HZ: f64 = 80.0;
```

The raw `Imu` output carries ~0.5 deg/s broadband noise and a 180 Hz frame-resonance peak. Feeding that to the step analyzer causes noise sign-changes to be counted as oscillations and noise spikes to be counted as overshoot — stock presets measure at 300–600% overshoot with 8–9 oscillations on an otherwise flyable tune. Real Betaflight analysis works on the already-LPF'd data from the flight controller's logged gyro (the FC itself runs a D-term PT1 at ~100 Hz). The 80 Hz pre-filter mirrors that: it rejects the 180 Hz resonance and broadband hash while leaving a real ~40 Hz closed-loop rate step (~10–20 ms rise) essentially untouched. Applied only to `gyro`; `setpoint` is left raw so the step edge is clean for detection and rise-time zeroing.

The LPF is a `Pt1Filter::new(GYRO_LPF_HZ)` applied inside `extract_axis_trace()` (`analysis.rs:108`), not a separate pass.

### Oscillation deadband (`analysis.rs:62–70`)

```rust
pub osc_deadband: f64,  // default: 0.10
```

An oscillation is counted only when the normalised error `r[k] − 1.0` exceeds `±osc_deadband` on alternating sides of zero. Without this gate, the counter tallies every micro-sign-flip of residual noise around the settled value — even a cleanly settled response reads 8–14 phantom oscillations. A real ring peak is a sizeable excursion (overshoot / undershoot), so the settle-band fraction (10% of the commanded step) is a practical threshold. The logic (`analysis.rs:344–370`) tracks the sign of the last counted excursion and requires a sign flip before counting a new one.

### `AnalysisOpts::default()` (`analysis.rs:73–87`)

| Field | Default | Meaning |
|---|---|---|
| `min_step_deg_s` | 60.0 | Minimum setpoint jump to treat as a step |
| `pre_window_s` | 0.03 | Baseline window before the step |
| `edge_window_s` | 0.04 | Window over which the jump occurs (also rc-smoothing skip) |
| `analysis_window_s` | 0.35 | How long after the edge to watch the response |
| `flat_tolerance_deg_s` | 40.0 | Setpoint must stay within this of target after the step |
| `settle_band` | 0.05 | ±5% band for settling time |
| `max_step_gap_s` | 0.05 | Merge edges closer than this |
| `osc_deadband` | 0.10 | ±10% of commanded step to count an oscillation |

These match the JS `DEFAULTS` object byte-for-byte.

### Relationship to the JS analyzer

`analyze_axes()` → `extract_axis_trace()` → `find_steps()` → `measure_step()` → `aggregate_measures()` produces `[AxisSummary; 3]`. The JS view reads the same metrics from logged data. Both paths must agree on the pre-filter (80 Hz) and the oscillation deadband; the Rust test `gyro_filter_rejects_high_freq_vibration_on_a_clean_step` guards the measurement-fix guard (`analysis.rs:534–556`).

---

## noise.rs — value-noise and fBm for terrain

### Design intent (`noise.rs:1–5`)

Used exclusively by `world.rs` for procedural terrain height. Not related to the IMU noise model. The shared design goal — no trig, no lookup tables, no platform-specific RNG — ensures bit-exact results across native and WASM, keeping terrain and physics in lockstep.

### `lattice()` (`noise.rs:11–22`)

Hashes a 2D integer lattice point `(ix, iy)` plus a `seed` into a value in `[−1, 1]` using an `fmix32`-style avalanche chain:

```rust
h = ix.wrapping_mul(0x9E3779B1)
  ^ iy.wrapping_mul(0x85EBCA77)
  ^ seed.wrapping_mul(0xC2B2AE3D)
// two rounds of (h ^= h >> N; h = h.wrapping_mul(K)), then a final h ^= h >> 16
result = (h as f64 / u32::MAX as f64) * 2.0 - 1.0
```

No trig, no table lookup. The multiply-xorshift constants are from Murmur/Fibonacci hashing; the final `/ u32::MAX` maps the full u32 range to `[0, 1]` before centering.

### `fade()` (`noise.rs:26–28`)

Quintic smoothstep: `t³(t(6t − 15) + 10)`. Zero first and second derivative at `t = 0` and `t = 1` — ensures terrain normals are continuous across lattice-cell boundaries (no crease artifacts).

### `value_noise2()` (`noise.rs:31–45`)

Smooth 2D value noise in `[−1, 1]`. Bilinear interpolation of four lattice-corner values using the quintic fade on both axes. Input `x`/`y` are in lattice cells (wavelength = 1 lattice unit).

### `fbm2()` (`noise.rs:49–63`)

Fractal Brownian Motion: `octaves` layers of `value_noise2`, each at double frequency and half amplitude, normalised back to `[−1, 1]` by dividing by the sum of amplitudes. Each octave shifts the seed by `octave` index via `seed.wrapping_add(octave)` to decorrelate the layers.

`world.rs` uses domain warping: two 2-octave fBm calls displace `(x, y)` before evaluating the terrain height fBm, producing overhanging-cliff variation without geometry complexity.

### Determinism guarantee

Because `lattice()` is pure-function integer arithmetic, identical inputs always produce identical outputs regardless of platform, endianness, or Rust toolchain version. The test `test_noise_is_deterministic` asserts bit-equality via `.to_bits()` (`noise.rs:73`). This property is shared by `imu.rs::Rng` (xorshift64* is also pure integer arithmetic) and `attitude.rs::Rng` (same type), meaning all three noise sources in the sim — terrain, gyro, and accel — are deterministic from their seeds.
