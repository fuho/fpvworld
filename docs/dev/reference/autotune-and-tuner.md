# Tuning Tools: JS Autotune Analyzer and the Rust Headless Tuner

Two separate but parallel systems handle PID/rate tuning analysis in this
codebase: a browser-side step-response analyzer that works on live blackbox
data, and a native Rust headless tuner that optimizes gains offline.  They
share the same step-detection logic, measurement metrics, and maneuver shape,
but serve different workflows.

---

## 1. JS Step-Response Analyzer (`frontend/src/autotune.js`)

Consumes the raw blackbox frames from `sim.get_blackbox_frames()` — setpoint
vs gyro per axis, in deg/s, BF order `[roll, pitch, yaw]` — and returns a
report plus a suggested FC config.  Nothing is applied automatically; the panel
shows the report and the user accepts it.

The same code runs on passive normal-flight buffers or on the clean steps from
the active scripted test maneuver (see §2).  It only cares about setpoint/gyro
traces, not how they were produced.

### 1.1 `extractAxisTrace(frames, axis)` — trace extraction

Pulls one axis (0/1/2 = roll/pitch/yaw, same index as BF order) out of the
raw frame array into three parallel arrays `{ t, sp, gyro }` (seconds, deg/s,
deg/s).  No filtering is applied here; the raw gyro values from the blackbox
are used directly.

> Contrast with the Rust port (`analysis.rs:extract_axis_trace`), which applies
> a PT1 80 Hz LPF to `gyro` before detection because the native sim's raw gyro
> carries IMU broadband and 180 Hz frame-resonance noise.  The in-browser
> analyzer reads the blackbox log, which has already been through the FC's own
> gyro LPF, so it operates on a signal that is effectively pre-smoothed.

### 1.2 `findSteps(trace, opts)` — step detection

Scans for setpoint transitions that look like clean step-and-hold maneuvers.
Returns an array of step descriptors.

Detection parameters (all in `DEFAULTS`, all overridable via `opts`):

| Key | Value | Meaning |
|-----|-------|---------|
| `minStepDegS` | 60 deg/s | Minimum setpoint jump to count as a step |
| `preWindowS` | 0.03 s | Baseline window immediately before the edge |
| `edgeWindowS` | 0.04 s | Window over which the jump must happen; also skipped after edge to let the rc-smoothing ramp finish |
| `analysisWindowS` | 0.35 s | How long after the edge to watch the gyro response |
| `flatToleranceDegS` | 40 deg/s | Post-edge setpoint must stay within this of the measured target |
| `maxStepGapS` | 0.05 s | Edges closer than this are merged as one event |
| `settleBand` | 0.05 (±5%) | Fraction of commanded step for the settling-time band |

Per detected edge the function computes:

- `before` — mean setpoint over the pre-window (`preStart..jStart`)
- `gyroBefore` — mean gyro over the same window (the pre-step gyro baseline)
- `target` — mean setpoint over the post-ramp hold window (`settleStart..winEnd`), where `settleStart` skips one `edgeWindowS` beyond the edge to avoid the still-rising setpoint dragging the mean

A step is rejected if the setpoint does not hold flat (within `flatToleranceDegS`) over the entire post-ramp window, or if `|target - before| < minStepDegS`.

### 1.3 `measureStep(trace, step, opts)` — normalized response metrics

Measures the gyro response to one step descriptor.  All normalization is
relative to the commanded change:

```
commanded = step.target − step.gyroBefore
```

This is the change in gyro rate that the PID controller is asked to achieve,
not simply the setpoint jump, so a pre-existing gyro offset does not skew the
normalized response.

The gyro response is normalized to `[0, 1]`:

```
r[i] = (gyro[i] − step.gyroBefore) / commanded
```

Metrics extracted from `r`:

| Metric | How computed |
|--------|-------------|
| `riseMs` | Time from first crossing of r=0.1 to first crossing of r=0.9, in ms |
| `overshootPct` | `(peak − 1) × 100` where `peak = max(r)`; 0 if no overshoot |
| `settleMs` | Time of last sample outside `±settleBand` of r=1, in ms |
| `ssErrPct` | `|mean(r[80%..end]) − 1| × 100` — tail deviation from target |
| `oscillations` | Sign-change count of `(r − 1)` after first reaching r=0.9 |

Returns `{ valid: false }` if `|commanded| < minStepDegS`.

> The oscillation counter in this JS version has no deadband — it counts every
> sign flip of the error signal.  The Rust `analysis.rs` port adds an
> `osc_deadband` (default 10%) that gates out micro-jitter, which is important
> when running on the native physics where the gyro is noisier.

### 1.4 `aggregateMeasures(measures)` — per-axis robust summary

Filters to valid steps and takes the **median** of each metric across all valid
steps.  Median is used instead of mean to be robust against outlier steps (a
crash, a bad edge detection).

Returns `{ stepCount, riseMs, overshootPct, settleMs, ssErrPct, oscillations }`.

### 1.5 `suggestGains(metrics, current)` — heuristic gain adjustments

Maps a per-axis metric summary to suggested PIDF gains.  Pure transparent
heuristics in the spirit of PIDtoolbox / PID-Analyzer; not a control-theoretic
optimizer.

**Branch logic (exclusive, first match wins):**

1. `oscillations >= 3` → ringing: P × 0.9, D × 1.2, I × 0.95
2. `overshootPct > 20` → overshoot: P × 0.92, D × 1.15, I × 0.96
3. `overshootPct < 4 && riseMs > 90` → sluggish: P × 1.12, FF × 1.08, I × 1.08
4. Otherwise → response is within target (no change to factors)

**Steady-state additive I bump** (independent of the branch above, applied when
`overshootPct <= 15`):

- `ssErrPct > 8` or `settleMs > 200` → I additionally × 1.12

**Safeguards applied to every suggestion:**

- `MAX_REL_CHANGE = 0.25`: each gain factor is clamped to `[0.75, 1.25]` so no
  single run moves any gain more than 25%.
- Absolute BF-range clamps: P `[10, 150]`, I `[0, 250]`, D `[0, 80]`,
  FF `[0, 1500]`.  Values are rounded to one decimal place.

I is also deliberately tracked with P (even outside the steady-state branch)
because Betaflight keeps a roughly fixed P:I ratio; otherwise moving P while
leaving I flat drifts the ratio and the next run's I suggestion becomes
misleading.

### 1.6 `analyzeFrames(frames, fc, opts)` — top-level entry point

Runs `extractAxisTrace` → `findSteps` → `measureStep` (per step) →
`aggregateMeasures` → `suggestGains` for each axis, assembles the per-axis
results, then:

- Builds `suggestedFc` as a deep clone of `fc` with `fc.pid` replaced by the
  per-axis suggestions (rates are untouched).
- Computes `fitQuality` (0..1): `0.4 × (axes_with_≥2_steps / 3) + 0.6 × min(1, total_steps / 18)`.
  Saturates at ~6 clean steps per axis on all three axes.

Returns `{ frameCount, durationS, axes, fitQuality, suggestedFc }`.

---

## 2. Active-Test Stick Program (`frontend/src/autotune-runner.js`)

Produces the clean data source for the analyzer by driving a repeatable
stick schedule against the sim.  The analyzer (`autotune.js`) is identical
regardless of whether the data came from here or from a manual flight.

### 2.1 `buildTestSchedule(opts)` — piecewise-constant stick program

Returns `{ phases: [{ tEnd, roll, pitch, yaw, throttle }], totalS }`.

Phase constants (all overridable via `opts`):

| Constant | Default | Purpose |
|----------|---------|---------|
| `PHASE_S` | 0.45 s | Hold duration per stick position |
| `SETTLE_S` | 0.5 s | Centered settle before each axis or major segment |
| `AMPLITUDE` | 0.5 (normalized) | Stick deflection (~120-150 deg/s with default rates) |
| `HOVER_THROTTLE` | 0.55 | Throttle for all rate-step phases |
| `PUNCH_THROTTLE` | 0.95 | Throttle for punch blips |
| `LOW_THROTTLE` | 0.18 | Throttle for cut blips |

`PHASE_S = 0.45 s` is deliberately longer than the analyzer's `analysisWindowS
= 0.35 s` so every step's hold window fits inside before the next edge arrives.

The order of the program (as scheduled in `buildTestSchedule`):

1. Level settle
2. Punch (PUNCH_THROTTLE, sticks centered)
3. Cut (LOW_THROTTLE)
4. Punch again
5. Yaw steps: settle, +amp, center, -amp, center — at HOVER_THROTTLE
6. Level settle
7. Punch
8. Level settle
9. Roll steps (same pattern)
10. Pitch steps

The punch/cut segments exercise the vertical/throttle response; the per-axis
step pairs give the analyzer clean step-and-hold transitions.

### 2.2 `sampleSchedule(schedule, t)` — time-sampled stick values

Pure function: given elapsed time `t` in seconds, walks the phase list and
returns the first phase whose `tEnd > t`.  Returns zeros after the schedule
ends.

### 2.3 `runActiveTest(ctx)` — async runner

`ctx: { sim, droneId, setArmed, throttle?, now? }`.

Steps:

1. Saves the current god-mode state, then forces god mode on so a drifting
   craft cannot crash during the test.
2. Disarms then re-arms the drone (arm clears the blackbox recorder, starting a
   fresh session).
3. Installs a `setInputOverride` callback that calls `sampleSchedule` on each
   frame, with `aux1 = 1` (Acro) and `aux2 = 1` (Air Mode).  The test must run
   in Acro — in Angle mode the leveling controller shapes the response and
   saturates the rate command, which breaks the step-response measurement.
4. Awaits `schedule.totalS × 1000 + 100` ms.
5. In `finally`: clears the input override, restores the prior god-mode setting.
6. Returns `sim.get_blackbox_frames(droneId)`.

---

## 3. Rust Headless Tuner (`rust/src/tuner.rs`)

Native (non-WASM) optimizer.  Uses `crate::simulation::Simulation` directly
at a fixed 1 kHz timestep (`TUNER_DT = 0.001 s`) for full determinism.

### 3.1 Per-axis isolated flights

The tuner deliberately flies each axis (roll, pitch, yaw) on its **own fresh
simulation instance** rather than one combined flight.  The reason (documented
in `build_axis_schedule`): yaw sits on a high-gain loop that limit-cycles at
hover, and a combined program's earlier yaw steps wind that cycle up so it
bleeds into the later roll/pitch steps via motor saturation and cross-coupling.
The same gains then measure very differently on roll vs pitch depending on where
the yaw contamination arrives.

`build_axis_schedule(axis: usize)` builds a per-axis piecewise-constant
schedule mirroring the JS runner:

- 1.0 s warm-up at HOVER_THROTTLE with all sticks centered — lets the spawn
  spin-up transient and the FC's I-terms reach a steady hover before the steps
  start.
- settle (0.5 s), +amp, center, -amp, center — all at HOVER_THROTTLE.

Phase constants match the JS: `PHASE_S = 0.45`, `SETTLE_S = 0.5`,
`AMPLITUDE = 0.5`, `HOVER_THROTTLE = 0.55`.

`fly_and_measure(config, wind) -> [AxisSummary; 3]` calls `fly_one_axis` for
each of roll (0), pitch (1), yaw (2), each on a fresh sim spawned by
`spawn_airborne`.

`spawn_airborne(config, wind)` places the drone at (0, 0, 50 m), sets god mode,
arms it, zeros angular velocity, and (when requested) sets steady wind via
`sim.set_wind` and turbulence via `sim.set_wind_turbulence`.  The wind field is
seeded inside the engine for determinism.

After the schedule runs, `fly_one_axis` calls `analyze_axes(frames,
&AnalysisOpts::default())[axis]` from `crate::analysis` — the same step
detection and measurement logic as the JS analyzer, ported 1:1.

`fly_for_blackbox(config, wind) -> Vec<u8>` runs all three axes back-to-back on
a **single** continuous flight and exports the result as a Betaflight `.bbl`
file (`drone.engine.export_blackbox()`), openable in Blackbox Explorer.  Used
by the `--bbl` CLI flag, not by the optimizer itself.

### 3.2 Objective and `Weights`

`Weights` controls how each metric contributes to the scalar cost.

```rust
pub struct Weights {
    pub rise: f64,         // weight on normalized rise time
    pub overshoot: f64,    // weight on overshoot %
    pub settle: f64,       // weight on settle time
    pub ss_err: f64,       // weight on steady-state error %
    pub noise: f64,        // weight on oscillation count (noise proxy)
    pub no_data_penalty: f64,   // per-axis cost when no clean steps found
    pub rise_norm_ms: f64,      // normalizer: this many ms → score 1.0
    pub settle_norm_ms: f64,
    pub overshoot_norm_pct: f64,
    pub ss_err_norm_pct: f64,
}
```

Three named presets:

| Profile | `rise` | `overshoot` | `settle` | `ss_err` | `noise` | Intent |
|---------|--------|-------------|----------|----------|---------|--------|
| `balanced` (default) | 1.0 | 1.0 | 1.0 | 1.0 | 0.5 | Fast rise, ~5-10% overshoot tolerated |
| `racy` | 2.5 | 0.6 | 1.5 | 1.2 | 0.15 | Tracking and stiffness up; noise tolerated |
| `smooth` | 0.5 | 2.5 | 0.8 | 1.0 | 1.5 | Overshoot and noise penalized hard |

`no_data_penalty` (default 6.0) applies per axis when `step_count == 0` — i.e.,
when the gains made the craft untrackable (tumbled, limit-cycled into noise, or
failed to generate detectable steps).  This acts as a strong barrier: any
measurable response is better than none.

`axis_cost(s, w)` normalizes each metric by its `*_norm_*` denominator so that
a "typically bad" value maps to ~1.0, then weights and sums.  Unmeasured rise
time (NaN) is treated as a 2.0 penalty (double the normalizer).

`objective(summaries, w)` sums the three axis costs.  The optimizer minimizes
this scalar.

### 3.3 Parameter vector

12-D parameter vector: `[roll_p, roll_i, roll_d, roll_ff, pitch_p, pitch_i,
pitch_d, pitch_ff, yaw_p, yaw_i, yaw_d, yaw_ff]`.

Yaw D is **permanently held at 0** (index 10 is always clamped to 0).  The
Betaflight controller does not run D on yaw (propwash kickback is not an issue
on the yaw axis), and the presets all ship with yaw D = 0.  `clamp_param`
enforces this regardless of what the optimizer proposes.

BF ranges applied to every parameter evaluation:
- P: `[10.0, 150.0]`
- I: `[0.0, 250.0]`
- D: `[0.0, 80.0]`
- FF: `[0.0, 1500.0]`

`config_to_params` and `params_to_profile` convert between the vector and
`PidProfile`.

### 3.4 Nelder-Mead simplex

`tune(base, weights, opts) -> TuneResult`

Standard Nelder-Mead with coefficients α=1.0 (reflect), γ=2.0 (expand),
ρ=0.5 (contract), σ=0.5 (shrink).  Convergence criterion: spread of objective
values across the simplex `< opts.tol` (default 1e-3).  Default budget:
`max_iters = 120`.

**Seed selection.** Many shipped presets land in an underdamped / limit-cycling
region (too little roll/pitch D, yaw P/I too high) where the objective is
flat — a poor place to start a local search.  Before building the simplex the
optimizer evaluates a "damped seed" that nudges D up by +35 on roll and pitch
(clamped to BF range), and clamps yaw P to 110 and yaw I to 180.  Whichever of
the damped seed or the stock tune has the lower objective becomes the base
vertex; this cannot make the result worse than the shipped tune.

**Initial simplex construction.** N+1 vertices.  Each non-base vertex perturbs
one parameter upward by a class-scaled step:
- P: +12
- I: +20
- D: +24 (deliberately large — the damped basin is far from under-damped starts)
- FF: +120

The D step of 24 is the key design choice: a small first D excursion strands the
simplex in the ringing local minimum and barely moves D.  A large first D
excursion gives Nelder-Mead an immediate foothold in the damped basin.

**Post-convergence symmetrization.** After the simplex converges, the optimizer
tries copying the best of {roll P/I/D/FF, pitch P/I/D/FF} onto the other axis.
A quad-X is nearly roll/pitch symmetric, but the 12-D simplex can converge
asymmetrically (e.g., roll stuck at 100%+ overshoot while pitch settles
cleanly).  The symmetrized candidate is kept only if it actually improves the
objective.

`TuneResult` fields:

```rust
pub struct TuneResult {
    pub best_params: [f64; N_PARAMS],
    pub best_objective: f64,
    pub start_objective: f64,
    pub iterations: usize,
    pub start_summaries: [AxisSummary; 3],  // stock tune metrics
    pub best_summaries: [AxisSummary; 3],   // tuned metrics
}
```

`start_summaries` always reflects the shipped tune even when the damped seed is
chosen as the simplex base, so the "before" in the report is honest.

---

## 4. Autotune CLI (`rust/src/bin/autotune.rs`)

Headless binary built by `cargo build --bin autotune`.

### 4.1 Usage

```
autotune <drone.json> [--iters N] [--tol F] [--wind]
         [--profile balanced|racy|smooth] [--all-profiles]
         [--out PATH] [--bbl PATH] [--quiet]
```

| Flag | Default | Effect |
|------|---------|--------|
| `--iters N` | 120 | Nelder-Mead iteration budget |
| `--tol F` | 1e-3 | Convergence tolerance on objective spread |
| `--wind` | off | Fly in a steady 4 m/s breeze + light turbulence (`default_wind()`) |
| `--profile NAME` | `balanced` | Which `Weights` preset to use |
| `--all-profiles` | off | Tune all three profiles; overrides `--profile` |
| `--out PATH` | stdout-only | Write tuned-PID JSON here; for `--all-profiles` this is a stem and `.balanced.json` etc. are appended |
| `--bbl PATH` | none | Fly the tuned config and write a Betaflight `.bbl` log; for `--all-profiles` this is also a stem |
| `--quiet` | off | Suppress human-readable report (still writes `--out`) |

### 4.2 Flow

1. `parse_args()` — manual arg parsing (no external crate).  Errors print to stderr with usage and exit 1.
2. Read and deserialize `<drone.json>` as `DroneConfig`.
3. Build `TuneOpts` from `--iters`, `--tol`, and `--wind`.
4. For each profile in the run list:
   a. Resolve `Weights::named(prof)`.
   b. Call `tuner::tune(&base, &weights, &opts)` → `TuneResult`.
   c. Unless `--quiet`: `print_report` prints a table of objective improvement,
      before/after metrics for each axis, and before/after PID values.
   d. If `--out`: call `write_output` to emit a self-contained JSON artifact
      (does **not** modify the source drone JSON).
   e. If `--bbl`: clone the base config with the tuned profile, call
      `tuner::fly_for_blackbox`, and write the raw bytes.

### 4.3 Output JSON schema

`write_output` emits a standalone artifact with these top-level keys:
`drone`, `profile`, `tuned_pid`, `original_pid`, `objective`
(`before`/`after`/`iterations`), `metrics_before`, `metrics_after`.  Each
per-axis metrics block has: `step_count`, `rise_ms`, `overshoot_pct`,
`settle_ms`, `ss_err_pct`, `oscillations` (or just `{ "step_count": 0 }` if no
steps were found).

### 4.4 Wind determinism

`--wind` passes `default_wind()` (steady `[4.0, 0.0, 0.0]` m/s, turbulence
sigma `[1.0, 1.0, 0.5]`, tau `[1.0, 1.0, 1.0]`) into `TuneOpts.wind`, which
threads through to every `spawn_airborne` call.  The turbulence field uses the
engine's fixed RNG seed, so results are bit-identical across runs with the same
flags.

---

## 5. Rate Curves: Betaflight Parity (`rust/src/rates.rs` + `frontend/src/rate-curve.js`)

Both files implement the same five rate curve formulas, verbatim from
`betaflight/src/main/fc/rc.c`.  They are kept in parallel (Rust for the physics
core, JS for the live rate graph in the FC-tuning panel) rather than bridging
through WASM so the graph can update synchronously while the user edits raw BF
integers.

### 5.1 Shared constants

Both files define the same two BF constants:

| Constant | Value | Applied to |
|----------|-------|-----------|
| `RC_RATE_INCREMENTAL` | 14.54 | Betaflight curve only: extra gain on `rc_rate/100 > 2.0` |
| `SETPOINT_RATE_LIMIT` | 1998.0 deg/s | KISS and Quick curves: output is clamped here |

### 5.2 Stored rate parameters

`RateConfig` (Rust) / the `cfg` object (JS) store the raw BF rate-profile
integers exactly as a CLI `diff`/`dump` would show them:

| Field | BF name | Range |
|-------|---------|-------|
| `rc_rate` / `rc_rate` | `rcRates[axis]` | 0-255 |
| `rc_expo` / `rc_expo` | `rcExpo[axis]` | 0-100 |
| `super_rate` / `super_rate` | `rates[axis]` | 0-255 |
| `quick_rates_rc_expo` | `quickRatesRcExpo` | bool |
| `curve` | `rates_type` | see below |

The raw integers are stored — not a normalized re-encoding — so values
transfer 1:1 with BF CLI output.  The Rust `RateCurve` enum serializes via
`serde(rename_all = "snake_case")`.

Default `RateConfig` is `Actual` curve with `rc_rate=7`, `rc_expo=30`,
`super_rate=67`, giving a 670 deg/s max rate and 70 deg/s center sensitivity.

### 5.3 The five curve families

All five curves are zero at stick=0, odd-symmetric (f(-x) = -f(x)), and
monotonically increasing.  KISS and Quick clamp output at ±SETPOINT_RATE_LIMIT.

**Betaflight** (`curve: 0`/`'betaflight'`):
- `e = rc_expo / 100`; expo factor: `f = x·|x|³·e + x·(1−e)` (cubic blend)
- `rc = rc_rate / 100`; when `rc > 2.0`, `rc += RC_RATE_INCREMENTAL × (rc − 2.0)` (aggressive extra gain above the 2.0 threshold)
- Super rate: `superFactor = 1 / clamp(1 − |x|·(super_rate/100), 0.01, 1)`
- Output: `200 × rc × f × superFactor`

**Raceflight** (`curve: 1`/`'raceflight'`):
- Curved: `(1 + 0.01·rc_expo·(x²−1))·x`; scale: `10 × rc_rate × curved`
- Acro+ super: `× (1 + clamp(|x|·super_rate·0.01, 0, 0.99))`

**KISS** (`curve: 2`/`'kiss'`):
- `curvef = rc_expo / 100`; `useRates = 1 / clamp(1 − |x|·(super_rate/100), 0.01, 1)`
- `cmd = (x³·curvef + x·(1−curvef)) × (rc_rate / 1000)`
- Output: `clamp(2000 × useRates × cmd, ±SETPOINT_RATE_LIMIT)`

**Actual** (`curve: 3`/`'actual'`, default):
- `centerSensitivity = rc_rate × 10` (deg/s at center)
- `stickMovement = max(super_rate × 10 − centerSensitivity, 0)` (extra rate beyond center)
- `ex = |x| × (x⁵·e + x·(1−e))` where `e = rc_expo / 100`
- Output: `x × centerSensitivity + stickMovement × ex`
- Human-readable: `rc_rate × 10` = center sensitivity in deg/s; `super_rate × 10` = max rate in deg/s.

**Quick** (`curve: 4`/`'quick'`):
- `rc = rc_rate × 2`; `maxDps = max(super_rate × 10, rc)`
- `superFactorConfig = (maxDps/rc − 1) / (maxDps/rc)`
- When `quick_rates_rc_expo = true` (BF default): expo applied to **signed** stick; `curve = x³·e + x·(1−e)`, then hyperbolic super, then clamp.
- When `quick_rates_rc_expo = false`: expo applied to **|x|**; `curve = |x|³·e + |x|·(1−e)`, then hyperbolic super on the shaped magnitude, then restore sign.
- The two modes are identical at endpoints (|stick|=1) and differ only in mid-stick shape.

### 5.4 JS API

```js
targetRateDegS(cfg, stick)   // stick ∈ [-1, 1] → deg/s
maxRateDegS(cfg)             // |stick|=1 → deg/s
sampleCurve(cfg, n=81)       // n evenly-spaced {x, y} points over [-1, 1]
```

`RATE_CURVES = ['betaflight', 'raceflight', 'kiss', 'actual', 'quick']` is the
canonical ordering used in the curve-selector UI.  An unknown `cfg.curve` falls
back to `'actual'`.

### 5.5 Rust API

```rust
RateConfig::target_rate_deg_s(&self, stick: f64) -> f64
RateConfig::max_rate_deg_s(&self) -> f64
RateCurve::bf_id(self) -> u8   // 0-4, matches BF rates_type for blackbox headers
```

`AxisRates { roll, pitch, yaw: RateConfig }` holds a full per-axis rate profile.
