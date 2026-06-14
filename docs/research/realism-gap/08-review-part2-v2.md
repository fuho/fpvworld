# Review & Comparison — Part 2 v2 (re-prompted) vs v1

> Assessment of [07-gemini-report-part2-v2.md](07-gemini-report-part2-v2.md) against
> [05-gemini-report-part2.md](05-gemini-report-part2.md) and the v1 review
> ([06-review-part2.md](06-review-part2.md)). Reviewed 2026-06-14.
>
> **Verdict: the re-prompt clearly won.** v2 is the strongest output of the whole effort and
> fixed 4 of the 5 issues flagged in v1. Build from v2, not v1. Three caveats remain.

## What the re-prompt fixed (v1 flag → v2 status)

| v1 issue | v2 resolution |
|---|---|
| `unbalance_coeff` looked implausibly hot, unexplained | **Resolved + justified.** Recast as `c_k·(RPM/1000)²`; the large magnitudes (±500–1000 deg/s at 25–30k RPM) are now stated as real *unfiltered* blackbox values. My v1 "too hot" critique was partly wrong — raw unfiltered noise genuinely is that large; the point is it must be filtered. |
| Harmonic↔resonance coupling described but not implemented | **Improved.** Explicit H1:H2:H3 = 1.0:0.3:0.8 energy ratio (H3=blade-pass), and resonance now applied as a biquad over the summed motor+broadband signal so harmonics get amplified through the band. |
| Axis correlation perfect (shared scaled noise) | **Resolved.** Per-motor scalar vibration projected via a quad-X geometric sign matrix → proper per-motor, per-axis structure. |
| Gyro bias missing → bounce-back wouldn't appear | **Resolved.** `gyro_bias=[0,0,0.00087]` (~0.05 deg/s yaw) injected before integration. |
| Nyquist energy simply omitted | **Resolved + upgraded.** Now models real **aliasing** — harmonics >500 Hz fold back (1200→200 Hz), matching the descending secondary band in real logs. More correct than v1. |

Also genuinely better in v2: the **recurrence (Goertzel) oscillator** (1 mult + 1 sub/harmonic,
trig only on RPM-change) replaces v1's phase-accumulator+LUT — cheaper and cleaner; explicit
coning/sculling treatment; sharper phase-margin chain (5 ms @ 50 Hz = 90°, −180° = instability).

It also reads like it did more real reasoning (defensible blackbox magnitudes, blade-pass
physics, Q-from-ζ derivation) — though still light on formal citations/links.

## Caveats that remain before building

1. **The headline "Punch-Out Tilt" validation may not fire as described — physics tension.**
   A 30°/2g punch produces accelerometer specific force ≈ 2 g → squared norm ≈ 4 → **outside
   the [0.81,1.21] trust window → accel REJECTED**. During rejection the estimate rides the
   gyro, and there is *no pitch-axis bias* (only yaw), so pitch would NOT drift → little/no
   bounce-back from a clean hard punch. Real bounce-back arises from *partial/intermittent*
   accel trust during noisier, lower-g transitions and from accumulated gyro error — subtler
   than the deterministic 15–25° the report promises. **Action:** expect the dramatic effect
   to need either moderate-g maneuvers (where |f| dips into the window) + injected gyro noise,
   or a small pitch-axis bias. Don't treat the 15–25° figure as guaranteed.

2. **Recurrence oscillator has two real implementation gotchas (new, introduced by v2's better
   algorithm).** (a) **Seeding:** if y1=y2=0 it outputs zero forever — must initialize state to
   a nonzero condition (e.g. y1=sin(ω0), y2=0). (b) **Amplitude drift under frequency
   modulation:** the direct `2cos(ω0)` form does not preserve amplitude when ω0 changes (RPM
   sweeps), so amplitude glitches/decays on throttle changes. Use a magnitude-stabilized
   ("magic-circle"/coupled) form, or renormalize state periodically, or accept and clamp.

3. **Pseudocode is still transcription-corrupted** in both blocks (quaternion indices stripped:
   `q*q − q*q`; `gyro_bias` unindexed). Math intent is clear; re-derive, don't paste. Same
   sign/frame caution as v1: `f = R·g − v̇_body` and the DCM gravity row must match our Z
   convention (see [[fpv-sim-project-state]]).

## What made the re-prompt better (for future prompting)

The win came from asking for *more rigor and physical grounding per claim*, not "more length."
v2 is longer because each number now carries a derivation (ζ→Q, F=mrω²→n=2, aliasing math) —
that's the right kind of length. Still missing: inline literature citations. If a v3 is ever
wanted, force per-number sources + web search; but most of these we should **calibrate against a
real strapped-down blackbox via the [[headless-physics-harness]]**, not ask the model to refine.

## Net build guidance (unchanged target, better spec)

- Gyro noise → `rust/src/imu.rs` (seeded PRNG + white-noise hook already there). Use v2's
  recurrence oscillator + geometric projection + aliasing wrap; fix seeding & amplitude-drift.
- Estimator → run real Mahony, feed the **estimated** quaternion into the Angle/Horizon
  controller in `physics/realistic.rs` instead of true attitude.
- Calibrate c1/c2/c3, resonance amplitude/f_center, and bias magnitudes against a real
  blackbox via the harness; the spectrogram + punch-out targets are the tier-2/3 harness checks.
