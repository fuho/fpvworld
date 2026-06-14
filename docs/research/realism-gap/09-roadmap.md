# Realism Roadmap — Epics Ordered by Feel-Gain

> Synthesis of the realism-gap research ([02](02-gemini-report.md), [03](03-review.md),
> [05](05-gemini-report-part2.md), [06](06-review-part2.md), [07](07-gemini-report-part2-v2.md),
> [08](08-review-part2-v2.md)) into an ordered, buildable epic list. Ordered by how much each
> closes the gap to *drone feel indistinguishable from reality* — not academic accuracy.
> Authored 2026-06-15.

## Where we stand

At parity-or-ahead vs VelociDrone on rigid-body, motor/ESC/battery, per-axis drag, and wind.
We diverge from reality in two clusters:

1. **Aerodynamic feel** — forward flight is "on-rails" (no pitch-back/translational lift),
   cornering damping is a constant-τ scalar, steep-descent VRS is an arbitrary heuristic.
2. **Sensor/FC honesty** — the gyro is mathematically perfect, so every filter in our
   Betaflight port is inert and users can tune P/D to physically impossible levels and stay
   stable. The tuning UI is currently *dishonest*.

The single un-hand-waveable weakness is **no empirical validation** — every coefficient below
is a guess until matched against a real blackbox via the headless harness.

## Sequencing

`1 → 2 → 3` are the cheap, instantly-felt winners. `4` (validation) runs alongside them so
nothing ships on guessed coefficients. `5` and `6` are high-value but situational. `7` and `8`
are the principled endgame — defer until the cheap versions prove the feel and a payload
feature needs them.

---

## Epic 1 — Structured gyro noise (make the filters bite)

**Description.** Inject realistic, RPM-keyed vibration into the gyro signal so the Betaflight
filter stack stops being decorative. Today the gyro is perfect, so every LPF/notch/RPM filter
is inert and a user can tune P/D to impossible levels and stay rock-stable.

**Tasks**
- RPM-locked harmonic generator in `rust/src/imu.rs`: 4 motors × 3 harmonics via recurrence
  (Goertzel) oscillators `y[n] = 2cos(ω₀)·y[n-1] − y[n-2]`; recompute `2cos` only on RPM
  change >~10. Energy ratio H1:H2:H3 ≈ 1.0 : 0.3 : 0.8 (H3 = triblade blade-pass), amplitude
  ∝ (RPM/1000)².
- Frame-resonance biquad bandpass (~180 Hz, Q≈8) over the summed harmonic+broadband signal so
  harmonics brighten through the band.
- White broadband floor (~0.11 deg/s RMS, MPU6000-class); per-axis projection via a static
  quad-X sign matrix (independent per axis, not one shared stream).
- Model aliasing fold-back (harmonics >500 Hz wrap around Nyquist).
- Route noise into the **D-term path**, not just cosmetic display jitter.
- Fix the two oscillator gotchas: seed state nonzero (else outputs 0 forever); use a
  magnitude-stabilized form to avoid amplitude drift during RPM sweeps.

**Expected effect.** Tuning becomes honest — over-tuned setups visibly oscillate and
"hot-motor"; the same tune stable in the sim is stable on a real quad. Pilots feel the genuine
phase-delay-vs-gain ceiling. *Validation:* spectrogram shows 4 diagonal motor lines, a static
180 Hz band, ~−40 dB floor; D-term clean with filters on, saturating with them off.

**Cost.** Cheap (<50 FLOPs/tick). **Spec:** build-ready in
[07-gemini-report-part2-v2.md](07-gemini-report-part2-v2.md).

---

## Epic 2 — RPM/airspeed-dependent angular damping

**Description.** Replace the constant τ=0.6 s exponential angular-velocity decay with
rotor-drag-based damping that scales with prop RPM and body rate — sharp at high throttle, soft
at idle.

**Tasks**
- Remove the `ω *= exp(-dt/τ)` constant-τ block in the integrator.
- Derive a clean speed/RPM-proportional damping torque. Do **not** copy Gemini's
  Faessler/Scaramuzza matrix — that model is *translational* rotor drag, not angular damping
  ([06](06-review-part2.md), [03](03-review.md)).
- Expose damping coefficient(s) per drone for calibration.

**Expected effect.** Cornering and fast-forward handling stop feeling floaty/uniform. Rotation
snaps tighter under power, loosens near idle — a "this is fake" tell on every corner and
snap-roll disappears.

**Cost.** Cheap (~15 FLOPs/tick).

---

## Epic 3 — Translational lift + hub-force pitch-back

**Description.** Model the forward-flight aerodynamics we omit entirely: increased mass-flow
lift and the rearward tip-path-plane tilt that produces a nose-up pitch-back moment. Kills the
"on-rails" feel.

**Tasks**
- Resolve world velocity into each rotor's planar (in-disc) component per tick.
- Apply lumped hub force `H ≈ C_H · v_xy · Ω` at each rotor hub → solver generates
  speed-dependent pitch-back torque.
- Add base-thrust boost ∝ horizontal-speed² (effective translational lift) so altitude-hold
  throttle drops with forward speed.
- Make `C_H` and the lift coefficient calibratable.

**Expected effect.** Pilots must hold forward pitch to maintain speed; the nose rears up when
they stop pushing. The most instantly-noticeable aero gap today. Cheap lumped precursor to the
BEMT surrogate (Epic 7).

**Cost.** Moderate (per-rotor velocity resolve).

---

## Epic 4 — Validation harness + empirical calibration *(enabler, parallel)*

**Description.** Build out the headless harness (~80% done) into a calibration + regression rig
so Epics 1–3 stop shipping on guessed coefficients.

**Tasks**
- Wire UIUC Propeller Database coefficients for prop thrust/torque.
- Pull MiniQuadTestBench (2207/2306-class) telemetry for motor spin-up / current.
- PIDtoolbox `.bbl` export + step-response and spectrogram comparison pass.
- Automated tier-2/3 checks: gyro-noise spectrogram targets, damping step-response overlay,
  punch-out bounce-back curve.
- Fit `c1/c2/c3` (gyro), damping coeffs, `C_H` against a real strapped-down + flight blackbox.

**Expected effect.** Turns "feels about right" into measured parity — provable overlay against
real blackbox logs. Force-multiplies Epics 1, 2, 3, 6. Highest-leverage infrastructure.

**Cost.** Infra effort, not per-tick.

---

## Epic 5 — Attitude estimator (real Mahony filter)

**Description.** Today the FC levels off *true* orientation, so Angle/Horizon self-leveling is
unrealistically perfect. Run the actual Betaflight complementary filter, fooled by linear
acceleration like the real thing.

**Tasks**
- Port `imuMahonyAHRSupdate` (Kp=0.25, ki=0, accel reject outside 0.9–1.1 g).
- Synthesize body-frame specific force `f = R·g − a_linear` + accel white noise; verify
  sign/frame convention against our Z conventions (classic bug source).
- Inject small gyro bias/noise (feed Epic 1's noisy gyro) — without it the bounce-back won't
  fire.
- Feed the **estimated** quaternion into the Angle/Horizon controller in
  `physics/realistic.rs` instead of true attitude.

**Expected effect.** Self-leveling "bounces back"/rears up after hard punch-outs, drifts subtly
under sustained acceleration. *Caveat:* the dramatic 15–25° figure isn't guaranteed (a clean
2 g punch rejects accel entirely); expect a subtler effect needing moderate-g maneuvers +
injected noise. Ranked here, not higher, because most freestyle/race is flown in Acro.

**Cost.** Cheap (~80 FLOPs/tick).

---

## Epic 6 — VRS / Johnson inflow, layered on the burble

**Description.** Add the Wayne Johnson momentum-theory polynomial for the *mean* descent inflow
/ thrust-loss, on top of (not replacing) our existing stochastic propwash burble.

**Tasks**
- Implement the Johnson induced-velocity polynomial for −2 < v_z/v_h < 0 (resolves the
  momentum-theory singularity).
- Use it for the mean thrust curve; **keep the burble** for the asymmetric oscillation pilots
  fight (Gemini's "replace" framing is wrong — Johnson gives the mean, not the oscillation;
  see [03](03-review.md)).

**Expected effect.** Authentic, physics-grounded loss of thrust and control authority in steep
dives and split-S, with correct entry/recovery instead of an arbitrary threshold. Situational.

**Cost.** Cheap (~10 FLOPs/motor/tick).

---

## Epic 7 — BEMT polynomial surrogate *(architectural, defer)*

**Description.** Precompute blade-element-momentum results offline from UIUC prop data, fit a
cubic `C_T(μ,λ)` / `C_Q(μ,λ)` surface, evaluate as scalar algebra at 1 kHz. One surrogate
unifies thrust + translational lift + VRS inflow.

**Tasks**
- Offline BEMT solve for 5040/5045-class props → polynomial fit.
- Replace `k·ω²` + the axial-inflow clamp with the surrogate evaluation.
- Subsume Epics 3 & 6 into the unified model.

**Expected effect.** BEMT-grade aero across all regimes at scalar-algebra cost. Do it *after*
the cheap lumped versions prove the feel.

**Cost.** Big offline + integration effort; cheap at runtime.

---

## Epic 8 — Non-diagonal inertia + CG offset

**Description.** Move from diagonal-only inertia (CG at origin) to a full 3×3 tensor with
off-diagonal products and a displaced CG, so a nose-GoPro / top-LiPo induces real pitch↔roll
cross-coupling.

**Tasks**
- Parallel-axis-shift mass to a configurable CG; populate `I_xz`/`I_yz`.
- Integrate the full Euler equation `ω̇ = I⁻¹(τ − ω×(Iω))` with a one-time 3×3 inversion at
  init/payload change.

**Expected effect.** A pure roll command induces a measurable pitch moment — the asymmetric
handling of payload-carrying quads. Gate on a payload/camera-config feature; without it the
effect is academic.

**Cost.** Cheap (one-time inversion).

---

## Explicitly skip

- **DShot quantization** — rotor inertia low-passes it away; imperceptible.
- **Motor thermal fade** — negligible for 2–3 min sessions (Gemini self-contradicted:
  "dominant" vs "#8 negligible").
- **Gyroscopic precession** — counter-rotating props cancel net angular momentum to ≈0;
  <1 N·m even in violent rolls. Rigor-only, not feel.
