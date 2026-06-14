# Critical Review — Part 2 Report (Gyro Noise & Attitude Estimator)

> Our assessment of [05-gemini-report-part2.md](05-gemini-report-part2.md), reviewed
> 2026-06-14. Verdict: **the strongest output of the three** — implementation-grade and
> directly buildable into `rust/src/imu.rs`. Reads "short" because it's dense code + tables,
> not prose. Real errors below; fix before building.

## Why it reads short but isn't thin

Deep-research length comes from *breadth* (many subtopics + cited web sources). This prompt was
deliberately narrow (2 parts) and asked for code/tables/numbers, not exposition — so the value
is density, not page count. Caveat: it shows little sign of real multi-source crawling (few
citations, numbers stated unsourced). If we want literature grounding per number, a redo must
explicitly force per-claim citations + web search. But honestly, most of these numbers we
should **calibrate ourselves with the headless harness** ([[headless-physics-harness]]) against
a real blackbox, not ask the model to guess.

## Errors / fixes before building

### Part 1 (gyro noise)
1. **`unbalance_coeff` default looks far too hot.** With `amp = coeff·hz²`, the default 5e-4 at
   hz=500 (30k RPM) → 125 deg/s sinusoid *per motor*. Even at hover (~12k RPM, hz=200) → 20
   deg/s. That's implausibly large. The quadratic is right physics (F=mrω²) but the coefficient
   needs empirical calibration against a real strapped-down blackbox, plus likely a saturation
   cap. Treat the default as a placeholder, not a value.
2. **Harmonic↔resonance coupling is described but not implemented.** Validation target #2 says
   motor lines should "burn brighter where they cross the resonance band," but the generator
   gives harmonics a flat ω² amplitude and only routes the *white* noise through the resonance
   biquad. To match the stated target, pass the summed harmonic signal through the resonance
   filter too (or boost harmonic amplitude near f_center).
3. **Axis correlation is perfect, not independent.** Same `harmonic_noise`/`res_noise` scaled
   across all 3 axes → perfectly correlated. Real vibration is roughly independent per axis;
   use separate noise streams (we already have a seeded per-engine PRNG to fork).
4. **Nyquist omission is pragmatic but under-represents noise.** Dropping >500 Hz harmonics is
   fine for a 1 kHz sim, but real aliasing folds that energy back into band — part of what real
   filters fight. Acceptable simplification; just know it slightly understates the stress.

### Part 2 (attitude estimator)
1. **The "bounce-back" effect won't appear from the pseudocode as written.** The narrative
   attributes drift-during-punchout to *gyro bias*, but the code adds **no bias term** to
   `true_gyro` — only the Part-1 noise would drive it. To reproduce the described effect you
   MUST inject a small constant (and slowly-varying) gyro bias and/or feed the Part-1 noisy
   gyro into the estimator. Without that, recovery snaps clean.
2. **Sign/frame convention is a live bug risk.** `specific_force = g_world − a_linear` and the
   R^T rotation must match our Z-up/Z-down and body-frame conventions (see frame notes in
   [[fpv-sim-project-state]]). Accelerometer specific-force sign is a classic bug source —
   derive it against our actual conventions, don't paste.
3. **Pseudocode is transcription-corrupted** (`let mut sine_table =;`, `q*q[2]`,
   `true_rotation_matrix*specific_force_world` missing indices). Treat both code blocks as
   pseudocode to re-derive, not paste-ready.

## What's solid and should be built

- Running the **actual Mahony filter** (matching Betaflight `imuMahonyAHRSupdate`) on
  synthesized specific force is exactly right, cheap (~40 FLOPs + 1 invSqrt), and the single
  highest-value change for Angle/Horizon realism. `dcm_kp=0.25`, ki=0, 0.9–1.1g reject clamp
  all match real BF.
- The phase-delay → phase-margin → tuning-ceiling chain (PT1 100 Hz = 45° = 1.25 ms) is
  correct and is the precise mechanism that makes our shipped filter UI meaningful.
- Phase-accumulator + sine-LUT + Direct-Form-II biquad is the right cheap generator structure.
- Broadband number checks out: 5.0 mdps/√Hz × √500 Hz ≈ 0.11 deg/s RMS.

## Build notes (slots into existing code)

- Gyro noise belongs in `rust/src/imu.rs` (already has a seeded PRNG + the white-noise hook
  flagged as the known gap). Fork independent per-axis streams from the existing engine PRNG.
- The estimator replaces "FC levels off true orientation" — feed the **estimated** quaternion
  into the Angle/Horizon controller in `physics/realistic.rs` instead of true attitude.
- Calibrate `unbalance_coeff`, resonance amplitude, and the accel/gyro-bias magnitudes against
  a real strapped-down blackbox via the headless harness — don't ship the guessed defaults.
- This pairs with validation: the spectrogram + bounce-back targets are exactly the tier-2/3
  checks the harness should automate.
