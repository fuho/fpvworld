# Implementation Plan — Epic 1: Structured Gyro Noise (make the filters bite)

> Concrete plan grounded in the current code (`rust/src/imu.rs`, `rust/src/physics/realistic.rs`,
> `rust/src/pid.rs`, `rust/src/filters.rs`). Spec source:
> [07-gemini-report-part2-v2.md](07-gemini-report-part2-v2.md), reviewed in
> [08-review-part2-v2.md](08-review-part2-v2.md). Authored 2026-06-15.

## Goal

Replace the IMU's flat white-noise model with RPM-keyed structured vibration (motor harmonics +
frame resonance + white floor) so the gyro signal carries the spectral content real Betaflight
filters exist to fight. Once the noise reaches the D-term, the fixed gyro/D-term low-passes stop
being decorative: cranking D or disabling filtering produces real motor-duty chatter, and the
sim enforces a real tuning ceiling.

## Current state (what the code does today)

- `imu.rs` `Imu::update(true_rate_deg_s, dt)` (lines 68–88): adds constant bias + **flat Gaussian
  white noise** (`noise_stddev_deg_s = 0.5`), runs a 150 Hz PT1 gyro LPF, applies a 2-sample
  delay. **No RPM input. No spectral structure.**
- Call site: `realistic.rs:522` — `let gyro = self.imu.update(self.state.angular_velocity *
  RAD_TO_DEG, dt);`. The returned `gyro` feeds the PID directly (D on measurement), so anything
  on the gyro flows into the D-term automatically.
- D-term path: `pid.rs` has a single fixed `dterm_lowpass: Pt1Filter::new(100.0)` (line 110,
  applied 191). **There is no dynamic notch and no RPM filter anywhere in the codebase.**
- Motor RPM is available at the gyro read via `self.motors_elec[i].rpm()` / `.omega`
  (`motor.rs:46,98`). It's from the *previous* tick's `update_power_train` (`realistic.rs:1042`,
  which runs after the FC step) — a 1-tick-stale RPM, which is fine for noise generation.
- Determinism: `Imu` owns a private `Rng` (xorshift64*). Propwash deliberately uses a *separate*
  rng so "gyro noise stays reproducible regardless of flight path" (`realistic.rs:64–66`).
  **⚠ This invariant changes:** structured noise is RPM- (thus throttle-, thus flight-path-)
  dependent by physics. Same-seed + same-input determinism still holds; the comment at 64–66
  needs updating to "reproducible for identical control history."

## Design decisions

1. **Keep noise generation inside `imu.rs`.** Extend `Imu::update` to take motor RPMs:
   `update(true_rate_deg_s: DVec3, motor_rpms: [f64; 4], dt: f64)`. Update the one call site.
   All state (oscillators, biquads) lives in `Imu` so `Clone`/`reset` stay local.
2. **f64 throughout** (not the spec's f32) to match `DVec3` and the rest of the core.
3. **Magnitude-stabilized oscillator**, not the raw `y[n]=2cos(ω₀)y[n-1]−y[n-2]` form. The review
   ([08](08-review-part2-v2.md) caveat 2) flags that the direct form drifts in amplitude when ω₀
   changes (every throttle move). Use the coupled "magic-circle" form which holds amplitude under
   frequency modulation:
   ```
   // state (u, w); k = 2*sin(ω₀/2)
   u += k * w;
   w -= k * u;     // u ≈ sin, w ≈ cos, amplitude preserved as ω₀ varies
   ```
   Recompute `k` only when that motor's RPM moves >~10 RPM (keeps `sin` out of the hot loop).
   Seed `u=0, w=1` (nonzero — the review's gotcha 2a: an all-zero state outputs zero forever).
4. **Per-axis independence.** Project each motor's scalar vibration onto roll/pitch/yaw via the
   static quad-X sign matrix (deterministic, no rng), and draw the white floor from independent
   per-axis rng samples (already the case). Run a frame-resonance biquad **per axis** (3 states).
5. **Resonance over the summed signal**, so harmonics brighten through the band (review fix 2 of
   [06](06-review-part2.md)): feed `harmonic + white` into the biquad, not white alone.
6. **Aliasing fold-back:** when harmonic k's frequency `f = k·rpm/60` exceeds Nyquist (500 Hz at
   1 kHz), reflect it: `f ← |f − 1000·round(f/1000)|`. Drive the oscillator at the folded
   frequency so the spectrogram shows the descending alias band real logs have.

## Phase A — core noise model (the epic's deliverable)

**A1. New noise state in `Imu`** (`imu.rs`)
- Add fields: `harmonics: [Oscillator; 12]` (4 motors × 3), `last_rpm: [f64; 4]`,
  `resonance: [Biquad; 3]` (per axis), and noise params (see table). `Oscillator { u, w, k }`,
  `Biquad { x1, x2, y1, y2, b0, b1, b2, a1, a2 }`.
- Add a small `Biquad` bandpass to `filters.rs` (RBJ cookbook, f_center=180 Hz, Q=8 at 1 kHz),
  precompute coeffs once at construction. Reuse the existing PT1/PT3 module style + tests.
- Derive `Clone` (already derived) and extend `reset()` (imu.rs:90) to re-seed oscillators
  (`u=0,w=1`), zero the biquads, and clear `last_rpm`.

**A2. Harmonic generator** (`imu.rs`, replaces the white-only block at 69–75)
- For each motor i, each harmonic k∈{1,2,3}: target freq `f = k·rpm[i]/60`, fold past Nyquist;
  if RPM moved >10 since `last_rpm[i]`, recompute `k = 2·sin(π·f/1000)`; step the magic-circle
  oscillator; amplitude `A = c_k · (rpm[i]/1000)²`. Accumulate `vib_i = Σ_k A·u_k`.
- Project per motor with quad-X signs (from [07](07-gemini-report-part2-v2.md)):
  `nx += vib_i·sr·0.707; ny += vib_i·sp·0.707; nz += vib_i·sy·0.5` (yaw sees less).
- Add independent white floor per axis: `+= rng.next_gaussian() · broadband_density`.
- Pass each axis through its resonance biquad. Then keep the **existing** bias, 150 Hz gyro PT1,
  and 2-sample delay (they are the realistic gyro-LPF + transport delay).

**A3. Wire RPM through** (`realistic.rs`)
- Build `let rpms = [m0,m1,m2,m3]` from `self.motors_elec[i].rpm()` just before line 522; pass to
  `self.imu.update(...)`. Update the comment at 64–66 re: the determinism invariant change.

**A4. Tests** (`imu.rs` `#[cfg(test)]`)
- Keep `test_imu_deterministic` (now pass identical RPM history) and
  `test_imu_tracks_constant_rate` (tracking tolerance widens — assert mean over a window is
  within bias, not instantaneous).
- New: `test_noise_scales_with_rpm` (RMS at 24k RPM ≫ RMS at 6k RPM, quadratically-ish).
- New: `test_oscillator_amplitude_stable_under_rpm_sweep` (sweep one motor 5k→25k over 1 s; the
  per-harmonic envelope stays within ±20 % — guards the review's amplitude-drift gotcha).
- New: `test_noise_zero_at_zero_rpm` (motors stopped → only the white floor remains).

## Phase B — targeted filters so the "filter benefit" story is real *(follow-on, optional)*

Phase A already makes the **fixed** D-term/gyro LPFs meaningful (more noise → more D-term
chatter → the user must lower D or accept hot motors). But the research's "RPM filter removes
specific lines at low phase cost" benefit can't be shown without a tracking notch — there is none
today. If we want that:
- Add an RPM-tracked notch (bidirectional-DShot analogue): one biquad notch per axis centered on
  the mean motor f0 (we have perfect RPM), optionally f0/2f0/3f0. Far cheaper phase penalty than
  a broad LPF — demonstrates why real pilots run it.
- Optionally a single dynamic-notch placeholder. Keep this **out of Phase A** to keep the epic
  scoped; it's a distinct feature with its own tuning UI surface.

## Parameter table (defaults — placeholders until calibrated)

| Param | Symbol | Default | Unit | Source / note |
|---|---|---|---|---|
| Broadband floor | `broadband_density` | 0.11 | deg/s RMS | MPU6000 5 mdps/√Hz × √500 Hz ([07](07-gemini-report-part2-v2.md)) |
| Harmonic 1 coeff | `c1` | 1.2 | deg/s per (kRPM)² | quadratic unbalance |
| Harmonic 2 coeff | `c2` | 0.36 | deg/s per (kRPM)² | |
| Harmonic 3 coeff | `c3` | 0.96 | deg/s per (kRPM)² | triblade blade-pass > H2 |
| Resonance center | `f_center` | 180 | Hz | carbon 5" bending mode |
| Resonance Q | `Q` | 8 | — | ζ≈0.06 |
| Yaw projection | — | 0.5 | — | yaw sees less than roll/pitch (0.707) |

**These are guesses.** Per [08](08-review-part2-v2.md) and [[headless-physics-harness]], calibrate
`c1/c2/c3`, `f_center`, and the resonance amplitude against a **real strapped-down blackbox**
before shipping — do not ship the defaults as final.

## Validation (hooks into existing blackbox)

The FC already stages `bb_gyro` (`realistic.rs:52`) into the per-arm `Blackbox`. Use it:
1. **Strapped-down throttle sweep** in the headless harness: ramp throttle 0→100 % over 10 s with
   the craft pinned, export `.bbl`, open in PIDtoolbox. Targets ([07](07-gemini-report-part2-v2.md)):
   4 diagonal motor-fundamental lines sweeping ~50→500 Hz; a static ~180 Hz resonance band that
   brightens where lines cross it; an H3 line that folds backward past Nyquist; ~−40 dB floor.
2. **Filter-bite test:** same hover, sweep D / toggle the gyro+D-term LPFs. With filters off the
   D-term and motor-duty RMS must blow up (chatter); with them on it settles — proving the tuning
   ceiling. Automate as a tier-2 harness assertion (D-term RMS ratio off:on > threshold).

## Cost & risk

- **Cost:** 12 oscillators (1 mul + 1 add each via magic-circle), 3 biquads, 3 rng draws, the
  fold/coeff recompute only on RPM change → **< 50 FLOPs/tick.** Comfortably inside the 1 kHz
  budget.
- **Risks:** (1) amplitude-drift gotcha — mitigated by the magic-circle form + the sweep test.
  (2) determinism invariant change — documented, still deterministic per identical input.
  (3) the existing 150 Hz gyro PT1 attenuates a lot of structure before the PID — that's
  realistic, but means defaults must be hot enough that *post-LPF* noise still bites; the
  calibration step settles this.

## Touch list

- `rust/src/filters.rs` — add `Biquad` (bandpass + notch builders) + tests.
- `rust/src/imu.rs` — oscillator/biquad state, new `update` signature, generator, `reset`, tests.
- `rust/src/physics/realistic.rs` — gather `rpms`, pass to `imu.update` (line 522), fix the
  64–66 determinism comment.
- `rust/src/motor.rs` — none (`rpm()` already public).
- Harness/validation — add the throttle-sweep spectrogram + filter-bite checks (Epic 4 overlap).

## Suggested commit breakdown (per [[commit-often-preference]])

1. `feat(filters): biquad bandpass/notch primitive + tests`
2. `feat(imu): RPM-keyed harmonic + resonance gyro noise generator`
3. `feat(physics): feed motor RPM into the gyro model`
4. `test(imu): rpm-scaling, amplitude-stability, zero-rpm coverage`
5. (Phase B, separate) `feat(filters): RPM-tracked gyro notch`
