# Follow-up Deep Research Prompt — Gyro-Noise Model & Attitude-Estimator Realism

> Second-round research, narrowly scoped to the two areas the first report
> ([02-gemini-report.md](02-gemini-report.md)) under-specified: (1) a *quantitative,
> buildable* structured-gyro-noise model, and (2) the attitude-estimator realism gap it
> skipped entirely. **Attach [00-context-brief.md](00-context-brief.md) first** so the
> researcher knows what the simulator already models.
>
> **Note on output:** This prompt deliberately asks for depth — derivations, numeric
> parameter ranges, pseudocode, worked examples, and citations. We want a long, technical,
> implementation-grade document, NOT an executive summary. Do not omit math to save space.

---

## PROMPT

You are an expert in MEMS inertial sensors, multirotor vibration, digital filter design, and
flight-controller attitude estimation. I have a browser-based FPV quadcopter simulator (Rust →
WebAssembly, fixed 1000 Hz tick, single-threaded, runs in a browser tab alongside WebGL
rendering). It already runs an exact Betaflight-compatible PID/rate/filter stack at 1 kHz, a
physically-grounded brushless-motor model with true RPM available, per-axis quadratic drag,
and the rigid-body dynamics described in the attached context brief.

**The problem:** the simulator currently feeds the flight controller a *perfect, noiseless*
gyro signal and lets the FC level off the *true* body orientation. As a result, (a) every
gyro/RPM/notch filter in our Betaflight port is effectively inert, so users can tune P and D
gains to physically impossible levels and remain stable, and (b) Angle/Horizon mode is
unrealistically perfect because there is no attitude-estimation error. I need a deeply
technical, implementation-grade research report on how to fix both, cheaply, at 1 kHz in
single-threaded WASM. I want equations, numeric parameter values with ranges, pseudocode, and
citations — not a high-level overview. Be exhaustive; length is welcome where it carries
technical content.

Cover the following in depth.

### PART 1 — Structured gyro noise model (make the filters bite)

1. **Noise sources & spectral structure.** Characterize the real gyro noise spectrum on a
   5-inch FPV quad. For each component give frequency location, bandwidth, and amplitude in
   physical units (deg/s RMS or PSD):
   - Motor-harmonic noise: fundamental f0 = RPM/60 (and the per-motor variation), plus the
     2nd/3rd/higher overtones — how many overtones actually matter, and how their amplitude
     decays with harmonic order.
   - Frame structural resonance: typical resonant frequencies and Q for a carbon 5" frame,
     amplitude, and how it couples (does it ride on top of motor harmonics or stand alone?).
   - Broadband sensor noise floor: typical MEMS gyro noise density (e.g. ICM-42688-P,
     MPU6000-class) in mdps/√Hz, and how it compares in magnitude to the structured noise.
   - Any aliasing / sample-rate artifacts relevant at an 8 kHz or 1 kHz gyro sample rate.
2. **Amplitude vs operating point.** How does each noise component scale with throttle / RPM /
   thrust? Give a defensible functional form (e.g. harmonic amplitude ∝ RPM^n or ∝ thrust),
   with exponents and typical coefficients drawn from blackbox logs or vibration studies.
3. **A minimal real-time generator.** Specify a concrete synthetic-noise generator that runs
   in ~20–40 FLOPs/tick: a bank of RPM-locked sinusoids (how many, which harmonics, what
   amplitudes), plus a colored-noise / resonant second-order section for frame resonance, plus
   a white floor. Give the exact recurrence relations / biquad coefficients, the per-axis
   correlation (are roll/pitch/yaw independent?), and how to keep it deterministic and
   numerically stable. Provide pseudocode.
4. **Closing the loop — why this matters for tuning.** Quantify the mechanism: how does this
   noise, once injected, propagate through the D-term to (a) motor duty noise and (b) the
   effective phase margin of the rate loop? Give the relationship between D-term filter cutoff,
   added phase delay (in degrees and milliseconds), and the maximum stable P/D gain. Explain
   how the dynamic notch and bidirectional-DShot RPM filter remove specific spectral lines and
   what phase penalty they cost. The end goal: after this change, the *same* tune that is stable
   in the sim should be stable on a real quad, and an over-tuned setup should visibly oscillate
   and "hot-motor" in the sim. Tell me how to parameterize so that correspondence holds.
5. **Validation.** Exactly what a blackbox gyro spectrogram / PIDtoolbox noise-floor plot of a
   real quad looks like, and the quantitative targets our simulated spectrogram must hit
   (harmonic band slopes, noise-floor level, notch depth) to be considered calibrated.

### PART 2 — Attitude-estimator realism (Angle / Horizon mode)

1. **What real FCs actually run.** Describe Betaflight's attitude estimator (complementary /
   Mahony-style fusion of gyro + accelerometer, and magnetometer where present): the fusion
   equations, the gain/time-constant that trades gyro drift against accel trust, and the
   default values Betaflight ships.
2. **The error modes we're missing.** Our sim levels off *true* orientation, so there is zero
   estimation error. Enumerate and quantify the real error sources a complementary filter
   suffers, and the magnitude/duration of attitude error each produces:
   - Accelerometer contamination by linear acceleration ("the accelerometer can't tell gravity
     from a hard acceleration") — how big is the false-tilt error during a hard punch-out or
     fast cornering, and how long does it persist?
   - Vibration contamination of the accel feed, and how it forces a low accel-trust gain.
   - Gyro bias / drift and temperature dependence; how fast does yaw drift without a mag?
   - Coning/sculling and large-angle integration error at 1 kHz with our quaternion
     integrator.
3. **Perceptible consequences for an FPV pilot.** In Angle/Horizon mode specifically, what does
   a pilot feel from these errors — self-leveling that "bounces back" after a hard stop,
   tilt drift during sustained acceleration, slow yaw wander? Rank which errors are perceptible
   vs negligible for a 5" quad.
4. **A minimal real-time estimator to add.** Specify the cheapest credible model that
   reproduces the *perceptible* error modes: i.e. instead of leveling off true orientation, run
   an actual complementary filter fed by (true gyro + injected noise) and a synthetic
   accelerometer signal = true specific force (gravity minus body linear acceleration) + noise.
   Give the equations, the gain/time-constant to use, the per-tick cost, and pseudocode.
   Confirm whether feeding it our true linear acceleration is enough to reproduce
   acceleration-induced false tilt without a full IMU sensor model.
5. **Validation.** How to confirm the estimator behaves like a real one — e.g. compare
   simulated vs real attitude error during a logged hard-acceleration maneuver.

### Output format

- No executive-summary compression. Lead each Part with the physics, then the model, then
  pseudocode, then parameter tables with numeric ranges, then validation targets.
- Every numeric claim (frequencies, amplitudes, gains, time constants, FLOP counts) should
  carry a source or an explicit "estimated by analogy — uncertain" flag.
- Prefer primary literature, vibration/IMU datasheets, Betaflight source/docs, and real
  blackbox-log studies over blogs. Cite inline.
- Give me cheap-but-credible models that fit a hard 1 kHz single-threaded WASM budget, and
  state the per-tick cost of each.
