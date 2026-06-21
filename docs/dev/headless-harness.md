# Headless Physics & Tuning Harness

Developer reference for the offline autotune binary and the Rust step-response
analysis internals. For player-facing tuning guidance (rate targets per class,
in-game autotune workflow, tune profiles) see
[`docs/guide/flight-modes-and-tuning.md`](../guide/flight-modes-and-tuning.md).

---

## Native-buildable deterministic Rust core

The physics core (`rust/`) compiles to both `cdylib` (for WASM/browser) and
`rlib` (for native binaries). No browser runtime is needed for the tuner or
analysis paths. Key properties:

- **Fixed timestep** — the tuner drives the sim at a 1 kHz FC loop
  (`TUNER_DT = 0.001 s`), matching the in-game loop rate. Every run is
  bit-identical given the same inputs.
- **Seeded RNG** — wind turbulence and IMU noise use a fixed seed inside the
  engine; no non-determinism from system randomness.
- **Arbitrary drones from JSON** — `Simulation::add_drone` accepts a
  `DroneConfig` parsed from any `frontend/drones/*.json` preset. No hardcoded
  drone list.
- **Hot-swappable PIDs** — `Drone::set_config` (via `sim.get_drone_mut(id).unwrap().set_config(config)`) replaces the FC parameters
  mid-flight without respawning the drone.
- **Blackbox recorder** — `blackbox.rs` records setpoint + gyro per axis at
  every FC step; `export_blackbox()` returns a valid Betaflight `.bbl` byte
  stream openable in Blackbox Explorer.

The native example `rust/examples/control_test.rs` demonstrates a minimal
headless flight loop. The working units throughout are genuine Betaflight
configurator units (P, I, D, FF in the BF scale); see `pid.rs:30-36` for the
scale factors.

---

## autotune binary: scripted step-response maneuvers, offline PID optimization

**Source:** `rust/src/bin/autotune.rs`, `rust/src/tuner.rs`,
`rust/src/analysis.rs`.

### Pipeline

1. Load a `DroneConfig` from a drone JSON.
2. Spawn the drone airborne at 50 m in god mode (no ground contact, no crash),
   armed, with body rate zeroed.
3. Fly a **per-axis isolated step-response program** — each axis (roll, pitch,
   yaw) gets its own fresh simulation with a 1 s warm-up at hover, then a
   settle/+amp/center/-amp/center step train. The other two sticks stay
   centered. Axes are isolated because this core's yaw loop can limit-cycle at
   hover at high gains, and a combined program lets the yaw transient bleed into
   roll/pitch measurements via motor saturation.
4. Measure step-response metrics from the blackbox frames (`analysis.rs`).
5. Score the metrics against a weighted objective and minimize P/I/D/FF for all
   three axes with a deterministic **Nelder-Mead simplex** (12-D parameter
   vector: [roll P/I/D/FF, pitch P/I/D/FF, yaw P/I/D/FF]).
6. Print a before → after report and optionally write the tuned PIDs as JSON
   and/or export a `.bbl` of the tuned flight.

### Scripted maneuver parameters (`tuner.rs`)

| Constant | Value | Meaning |
|---|---|---|
| `TUNER_DT` | 0.001 s | Physics timestep (1 kHz) |
| `WARMUP_S` | 1.0 s | Per-axis hover warm-up before any step |
| `HOVER_THROTTLE` | 0.55 | Throttle during all step phases |
| `AMPLITUDE` | 0.5 | Stick deflection (normalized, ±) |
| `PHASE_S` | 0.45 s | Duration of each step phase |
| `SETTLE_S` | 0.5 s | Initial settle before the first step |

The stick program drives `aux1=1.0` (Acro) and `aux2=1.0` (Air Mode) so the
rate PID — not the leveling loop — is measured and I-term is active at low
throttle. This mirrors the in-browser Active Test (`autotune-runner.js:117-118`).

### PID clamp ranges (Betaflight units)

| Param | Range |
|---|---|
| P | [10, 150] |
| I | [0, 250] |
| D | [0, 80] |
| FF | [0, 1500] |

Yaw D is forced to zero throughout (matches the presets and the PID controller
design — no propwash kickback on yaw).

### Optimizer details (`tuner.rs`)

**Algorithm:** standard Nelder-Mead simplex, clamped to BF ranges after every
vertex update. Simplex size: N+1 = 13 vertices (N=12 params). Nelder-Mead
coefficients: α=1.0 (reflection), γ=2.0 (expansion), ρ=0.5 (contraction),
σ=0.5 (shrink).

**Seeding:** the simplex starts from the better of (a) the shipped tune and (b)
a "damped seed" that nudges roll/pitch D upward by 35 and clamps yaw P≤110 /
I≤180. Most shipped presets have too little D for this physics core; the damped
seed gives Nelder-Mead a foothold in the well-damped basin. The better of the
two candidates is verified by evaluating the objective, so the search never
starts from a worse point than the shipped tune.

**Initial simplex step sizes:** P±12, I±20, D±24 (large — the damped basin sits
~40 D-units above the shipped start), FF±120.

**Roll/pitch symmetrize post-step:** after convergence, the algorithm copies the
better of {roll→pitch, pitch→roll} if it lowers the objective. A quad-X is
mechanically symmetric; the 12-D simplex can otherwise converge asymmetrically.

**Convergence criterion:** objective spread across all simplex vertices < `tol`
(default 1e-3), or `max_iters` iterations (default 120).

### Objective function (`tuner.rs`)

The objective is the sum of per-axis costs. Each axis cost is:

```
cost = w.rise * (rise_ms / 60.0)
     + w.overshoot * (overshoot_pct / 15.0)
     + w.settle * (settle_ms / 150.0)
     + w.ss_err * (ss_err_pct / 10.0)
     + w.noise * oscillations
```

If an axis yields no clean steps (craft tumbled), a flat `no_data_penalty` (6.0)
is charged instead.

**Feel profiles** select different objective weights (`Weights::named`):

| Profile | rise | overshoot | settle | ss_err | noise | Character |
|---|---|---|---|---|---|---|
| `balanced` (default) | 1.0 | 1.0 | 1.0 | 1.0 | 0.5 | Fast rise, ≤10% overshoot, low noise |
| `racy` | 2.5 | 0.6 | 1.5 | 1.2 | 0.15 | Weight tracking & stiffness; tolerate noise |
| `smooth` | 0.5 | 2.5 | 0.8 | 1.0 | 1.5 | Penalize overshoot & noise; accept slower rise |

---

## CLI flags

```
autotune <drone.json> [--iters N] [--tol F] [--wind]
         [--profile balanced|racy|smooth] [--all-profiles]
         [--out PATH] [--bbl PATH] [--quiet]
```

| Flag | Default | Description |
|---|---|---|
| `<drone.json>` | (required) | Path to a drone JSON (`frontend/drones/*.json`) |
| `--iters N` | 120 | Nelder-Mead iteration budget |
| `--tol F` | 1e-3 | Convergence tolerance (objective spread across simplex) |
| `--wind` | off | Fly in a steady breeze (4 m/s +X) + light turbulence |
| `--profile NAME` | `balanced` | Single feel-profile to tune (`balanced`, `racy`, `smooth`) |
| `--all-profiles` | off | Tune all three profiles; overrides `--profile` |
| `--out PATH` | stdout only | Write tuned PIDs JSON here. With `--all-profiles`, PATH is a stem: `PATH.<profile>.json` |
| `--bbl PATH` | off | Fly the tuned config once more and write a Betaflight `.bbl`. With `--all-profiles`: `PATH.<profile>.bbl` |
| `--quiet` | off | Suppress the human-readable report (still writes `--out`) |
| `--help` / `-h` | | Print usage |

### Examples

Single drone, balanced tune, JSON + BBL output:

```bash
cd rust
cargo run --release --bin autotune -- \
  ../frontend/drones/nazgul5_v3.json \
  --out tuning-output/nazgul5_v3 \
  --bbl tuning-output/nazgul5_v3
```

All 11 drones, all three profiles, 150 iterations (the calibrated report run):

```bash
cd rust
cargo build --release --bin autotune
for d in ../frontend/drones/*.json; do
  n=$(basename "$d" .json)
  ./target/release/autotune "$d" --all-profiles --iters 150 --out "tuning-output/$n"
done
```

The `--out` files are written under `rust/tuning-output/`; the source
`frontend/drones/*.json` files are intentionally never modified by the tuner.

---

## Step-response analysis (`analysis.rs`)

A faithful Rust port of `frontend/src/autotune.js` (`findSteps` /
`measureStep` / `aggregateMeasures`). The headless tuner and the in-app
Step-Response view (T key) optimize and display the same metric.

### Preprocessing

Before step detection, each gyro axis is passed through a **PT1 low-pass at
80 Hz** (`GYRO_LPF_HZ`). The sim's raw gyro carries IMU broadband noise and a
180 Hz frame-resonance peak (`imu.rs`). Without filtering, even known-flyable
presets measured at 300–600% overshoot with 8–14 "oscillations" — pure noise
artifact. 80 Hz is below the resonance but well above a real closed-loop rate
step (~10–40 ms rise = ~25–100 Hz content), so the filtered signal preserves
genuine dynamics. The setpoint is left unfiltered (it is a clean digital
command; filtering would smear the edge used for step detection and rise-time
zeroing).

After normalization, a centered 5-tap moving average (`RESPONSE_SMOOTH_HALFWIDTH
= 2`) is applied to the normalized response before oscillation and settling
detection. This removes single-sample jitter without shifting overshoot or
settling of any real response.

### Step detection (`find_steps`)

A setpoint transition counts as a step when:

- The setpoint jump within a `edge_window_s` (40 ms) window exceeds
  `min_step_deg_s` (60 deg/s).
- Edges closer than `max_step_gap_s` (50 ms) are merged into one event.
- The post-edge setpoint stays within `flat_tolerance_deg_s` (40 deg/s) of the
  target for the full `analysis_window_s` (350 ms) window.

### Measured metrics

| Metric | Definition |
|---|---|
| `rise_ms` | 10%→90% crossing of the normalized response |
| `overshoot_pct` | Peak beyond 1.0 × 100 (0 if peak ≤ target) |
| `settle_ms` | Last time the normalized response sits outside ±5% of target |
| `ss_err_pct` | Mean deviation of the final 20% of the window from target, × 100 |
| `oscillations` | Count of alternating excursions outside ±10% deadband after the 90% crossing |

**Oscillation counter design:** the counter requires the error to swing past
±10% (`osc_deadband`) on alternating sides to register one oscillation. This
gates out the residual micro-ripple around a settled value (which a raw
sign-flip counter tallies as 8–14 phantom oscillations) while still detecting
genuine ringing (osc ≥ 3+ on a truly limit-cycling axis). A clean, fast-
settling step reads 0–1; genuine instability reads 3+.

### Aggregation

Multiple steps per axis are combined with **per-metric medians** (matching
`aggregateMeasures` in the JS analyzer). The median is robust to single bad
steps.

### Good / bad benchmarks

| Condition | Interpretation |
|---|---|
| Rise ~40–60 ms, overshoot ≤10%, settle <150 ms, osc 0–1 | Well-tuned |
| Slow rise, no overshoot | P too low |
| Overshoot + osc ≥ 3 | P too high / D too low |
| Never reaches 1.0 (high ss_err) | I too low |

---

## Design direction for the headless Rust auto-tuner

This section records the design rationale; the tuner is **fully shipped** as of
`rust/src/bin/autotune.rs` + `tuner.rs` + `analysis.rs`.

**Why a headless Rust tuner instead of web-sourced PIDs:** the PID units are
genuine Betaflight configurator units (correct scales in `pid.rs:5-36`), but
optimal gains are a property of the actual plant — inertia, thrust curve, motor
response, drag — all of which are approximations in this sim. Same units ≠ same
plant ≠ same optimum. The shipped presets confirm this: yaw P of 241–290 and FF
900+ on 5" frames are 3–5× any real quad's values; the presets were eyeballed,
not measured. Only a tuner that runs against this sim's actual plant yields
reliable gains.

**Why Nelder-Mead over gradient-based methods:** the objective function requires
a full physics simulation per evaluation (non-differentiable, expensive). A
derivative-free simplex method is the natural choice for a 12-D problem at this
evaluation budget. CMA-ES would also be appropriate for larger budgets (see
memory: "Arbor autonomous-research eval").

**Why per-axis isolated flights:** cross-axis contamination — particularly the
yaw loop limit-cycling and bleeding into roll/pitch via motor saturation — made
a combined-axis program produce inconsistent measurements. Isolated flights
measure each axis independently and cleanly.

**The calibration fix (committed separately from the initial ship):** the first
tuner run used the raw (unfiltered) gyro and a sign-flip oscillation counter.
Both were wrong. The three-part fix (gyro PT1 at 80 Hz; deadband oscillation
counter; per-axis isolated flights) is described in detail in
`rust/tuning-output/REPORT.md`. A calibration gate
(`tuner::tests::calibration_gate_tuned_preset_measures_sane`) asserts that a
real preset tunes to roll/pitch overshoot < 40%, oscillations ≤ 2, and at
least one axis settling < 350 ms. If this test regresses, the tuner's output
is not trustworthy.

**Three feel-profiles per drone** are generated with different objective weight
vectors (see Objective function table above), stored as per-profile JSON
artifacts under `rust/tuning-output/`. They map to the in-app tune-profile
cycle (J key, `tune-store.js`).

**Known physics floor:** small ducted whoops (Air65, CineLog35 variants) lock
into a ~12 Hz pitch limit cycle that the optimizer cannot escape from the
shipped start — roll tunes cleanly but pitch rings at 100–149% overshoot. 5"
frames with yaw D forced to 0 sit on the yaw stability boundary (100–167%
overshoot on yaw). These are real plant limitations of this toy-scale physics
core, not tuner bugs. The documented floor is in `rust/tuning-output/REPORT.md`.

---

## Reproducing the calibrated tuner report

The generated artifacts in `rust/tuning-output/` — the per-drone per-profile
JSON files and `REPORT.md` — are reproducible outputs. Do not delete them; they
serve as a reference baseline and are tracked in version control.

To regenerate all 11 drones at 150 iterations (the iteration count used for the
current `REPORT.md`):

```bash
cd rust
cargo build --release --bin autotune
for d in ../frontend/drones/*.json; do
  n=$(basename "$d" .json)
  ./target/release/autotune "$d" --all-profiles --iters 150 \
    --out "tuning-output/$n"
done
```

The run takes several minutes on a modern machine (each drone × 3 profiles ×
3 axes × up to 150 iterations × ~3 s of simulated flight per evaluation).

To also export Betaflight `.bbl` logs for inspection in
[Blackbox Explorer](https://blackbox.betaflight.com), add
`--bbl "tuning-output/$n"`. Each profile produces a separate
`<stem>.<profile>.bbl`.

To tune a single drone interactively during development:

```bash
cd rust
cargo run --release --bin autotune -- \
  ../frontend/drones/micro_whoop.json \
  --profile balanced --iters 40 \
  --out /tmp/micro_whoop_test.json
```

The `--iters 40` budget is enough for a quick sanity check; the full 150-iter
run tightens the objective further but is slow.
