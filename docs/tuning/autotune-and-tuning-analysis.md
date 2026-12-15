# Tuning, Autotune, Rates & the Headless-Tuner Question — Reference

> Status: investigation/reference doc (2026-06-18). Captures how the sim's tuning
> stack works today, the state of every in-game drone's tune, and the design
> direction for fixing the "everything feels mistuned" problem. No code changed by
> this doc. File:line refs are accurate as of branch `dev` on this date — verify
> before relying on a specific line number.
>
> **Update (2026-06-21): the headless Rust auto-tuner described below as "the
> correct fix" is SHIPPED.** `rust/src/bin/autotune.rs` + `tuner.rs` +
> `analysis.rs`: deterministic Nelder-Mead over P/I/D/FF on all three axes with
> balanced/racy/smooth objective profiles. Run it with
> `cargo run --bin autotune -- <drone.json> [--all-profiles] [--out PATH]
> [--bbl PATH]`; `--bbl` exports the tuned flight as a Betaflight `.bbl`. The
> design rationale below still holds; treat the "missing piece" framing as
> historical.

## TL;DR

- **Autotune tunes only P/I/D/FF per axis.** It never touches rates, filters, or
  physical params. The analysis + suggestion logic is **all JavaScript**; only the
  PID *controller* is Rust.
- **The felt "mistuning" is overwhelmingly the PIDs, not the rates.** Preset rates
  are roughly sane per class; several presets have wildly non-physical PIDs
  (e.g. yaw P of 241–290, 3–5× any real quad).
- **Hand-copying real-world Betaflight PIDs into this sim is unreliable.** Units are
  genuine BF-configurator units, but the *plant* (inertia/thrust/motor/drag) is an
  approximation, so optimal gains differ — and the presets prove the numbers were
  eyeballed, not measured.
- **The correct fix is a headless Rust auto-tuner** that optimizes against the real
  sim plant. The Rust core is already native-buildable, deterministic, and exposes
  everything needed. No fundamental blockers; missing piece is just the optimizer +
  objective + CLI shell (~1–2k LOC MVP).
- **Rates are the exception**: a rate curve is a pure stick→deg/s mapping,
  plant-independent, so real-world rate targets transfer and are worth applying.

---

## 1. How autotune works

### 1.1 Files
- `frontend/src/autotune.js` — step-response analyzer + PID suggestion heuristics.
- `frontend/src/autotune-runner.js` — the scripted "active test" stick program.
- `frontend/src/autotune-panel.js` — the Autotune window UI (O key).
- `frontend/src/tune-store.js` — named `{rates, pid}` profiles in localStorage.
- `rust/src/blackbox.rs` — the flight recorder (the data both modes analyze).
- `rust/src/pid.rs` — the actual PID controller (Rust). **Not** the tuner.

### 1.2 What it can tune
Only **P, I, D, FF** per axis (roll/pitch/yaw). Clamps (`autotune.js:32-35`):
P [10–150], I [0–250], D [0–80], FF [0–1500]; **max ±25% change per run**. It
explicitly leaves `fc.rates` untouched (`autotune.js:251`).

Heuristic rules (`autotune.js:212-229`), all transparent fixed nudges:
- Ringing (≥3 oscillations): P −10%, D +20%, I −5%.
- High overshoot (>20%): P −8%, D +15%, I −4%.
- Sluggish (overshoot <4%, rise >90 ms): P +12%, FF +8%, I +8%.
- Steady-state offset / slow settle: I +12%.
- I gently tracks the P ratio.

It is a **hint generator, not an optimizer** — no gradient/simplex/search anywhere.

### 1.3 "Analyze last flight" vs "Run active test"
Same analyzer; different data source.

- **Last flight** = the blackbox buffer of your most recent **arm→disarm** session.
  It **clears on every arm** and records ~1 frame per FC loop (~1 kHz, up to ~6 min /
  360k frames) while armed (`blackbox.rs:121,138-148`). So "last flight" = "since you
  last armed until you last disarmed." If you flew smoothly it finds no clean step
  transitions and asks for sharper flicks.
- **Active test** = the sim flies a **scripted** ~7.8 s stick program (level/punch →
  yaw → roll → pitch steps), then analyzes it (`autotune-runner.js:97-129`). It
  **forces god-mode on** for safety and **forces Acro + Air Mode** (`:106,117-118`).
  - Why **Acro**: in Angle/Horizon the leveling loop (not the rate loop) shapes the
    response and saturates the rate command off-level — you'd measure the wrong
    controller (`autotune-runner.js:24-27`).
  - Why **Air Mode**: so the I-term isn't disabled at low throttle during the test.
  - **RC-smoothing**: the analyzer skips the first ~40 ms edge window so the still-
    rising smoothed setpoint doesn't drag the measured target (`autotune.js:85-89`).

### 1.4 The "fit quality" number (the thing you called "80% alignment")
`autotune.js:241-247`, shown as e.g. "fit 60%". It is a **confidence-in-the-
measurement** score, **not** how well-tuned you are:

```
fitQuality = 0.4 * (axesWithEnoughSteps / 3)   // ≥2 clean steps on an axis
           + 0.6 * min(1, totalSteps / 18)     // ~6 clean steps per axis saturates
```

So "80%" means "I gathered solid evidence on most axes," not "you're 80% optimal."
Below 40% the panel says "low confidence, treat as a hint." No metric labeled
literally "alignment" exists — if that word appears in the UI somewhere specific,
re-check; it's this metric.

### 1.5 Fresh-open behavior (today)
A freshly-opened Autotune window shows only the two action buttons + an instruction
string; `report` is null so no rates/PIDs are displayed (`autotune-panel.js:57-100`).
**Desired:** show current rates + PIDs immediately (see §6, Q9).

### 1.6 Debug hook
`window.fpvSim` (set in `main.js:410-416`) exposes the sim; useful calls:
`window.fpvSim.get_blackbox_frames(droneId)` and `get_drone_config(droneId)`. There
is **no** dedicated `window.fpvAutotune`.

---

## 2. Rates

### 2.1 What rates are, and how they relate to tuning
A **rate curve** maps stick position [−1,1] → a **target angular rate (deg/s)**.
That's pure "feel." **PIDs** are the controller that makes the craft *achieve* that
target. So **rates = the goal, PID = how well it's met.** Autotune tunes PIDs to
track whatever the rates demand and never edits rates. A "mistuned" drone usually
has fine rates but PIDs that overshoot/lag/ring chasing them.

### 2.2 The math (Rust)
`rust/src/rates.rs` implements 5 curve types — **Betaflight, Raceflight, KISS,
Actual, Quick** (`:120-174`). Stick→setpoint conversion happens in
`physics/realistic.rs:700-703` via `RateConfig::target_rate_deg_s(stick)` per axis
(pitch and yaw sign-inverted to body frame). Raw curve params are stored as `u8`
(0–255) so they transfer 1:1 with a Betaflight CLI diff.

For the **Actual** curve (what the presets use), roughly: `rc_rate*10` ≈ center
sensitivity (deg/s per unit stick at center), `super_rate*10` ≈ max rate (deg/s),
`rc_expo` softens the center.

### 2.3 The rates dropdown "doesn't move the table" — explained
The dropdown (`tuning-panel.js:145-149`, handler `:265-275`) selects the **curve
*type*** and writes it to `fc.rates.*.curve`. The table shows the **three raw
integers** (RC Rate, Expo, Rate), which are stored identically regardless of curve —
only their *interpretation* changes. So the table doesn't visibly change. This is
**by design** ("per-type display scaling is a future nicety," per code comment) but
is genuinely confusing UX. The right fix is the rate-curve graph (§6, Q6), which
visibly reshapes even when the integers don't.

### 2.4 Sensible per-class max-rate targets (transferable from the real world)
Because rates are plant-independent, real-world targets apply directly:

| Class | Max rate (deg/s) | Notes |
|---|---|---|
| Whoop / micro | 500–650 | moderate expo |
| 3" / 5" freestyle | 700–850 | |
| 5" race | 850–1000+ | |
| Cinewhoop | 350–450 | **high expo**, smooth center |
| 6"/7" long range | 450–550 | smooth |
| 10" heavy | 250–400 | very smooth |

The presets are already roughly in these bands → rates are **not** the main problem.

---

## 3. The analysis windows

### 3.1 Step Response / Tracking (T key) — `frontend/src/step-response-view.js`
Consumes blackbox `setpoint` vs `gyro` per axis. Three views:
- **TRACKING** — commanded setpoint (white) vs actual gyro (colored) over the whole
  flight + an error strip. Watch for lag, overshoot, oscillation.
- **STEP** — the money view. Each sharp flick normalized to 0=start, 1=target,
  overlaid. **Good**: rise ~40–60 ms, ≤10% over the target line, settle <150 ms, no
  ringing. **Bad → fix**: slow rise + no overshoot → P too low; overshoot + ringing →
  P too high / D too low; never reaches 1.0 → I too low. Metrics computed in
  `autotune.js` (`findSteps`/`measureStep`/`aggregateMeasures`, `:69-180`).
- **ERROR** — gyro − setpoint; above zero = overshooting, below = lagging.

Workflow: run active test (or fly sharp flicks) → open STEP → read rise/overshoot/
settle → accept suggestion or adjust → re-run → compare.

### 3.2 Spectral Analysis (/ key) — `frontend/src/spectral-view.js`
FFT power spectrum (one-sided PSD via `frontend/src/fft.js`) of **gyro** or
**D-term**, per axis, 0–500 Hz. It's a **noise diagnostic**, not a tuning view.
- **Good**: smooth roll-off, peak below ~100 Hz, "RMS >100 Hz" <~0.1.
- **Bad → cause**: tall high-freq spikes on both gyro & D-term → mechanical/prop
  noise; clean gyro but spiky D-term → D gain too high.
- Caveat: **no windowing** is applied, so treat exact peak frequencies as
  approximate. Linear power scale (not dB).

---

## 4. The drone catalog (11 drones, `frontend/drones/*.json`)

Tuning-relevant master table (full physical params live in each JSON):

| Drone | Class | Mass | TWR | Rates R/P/Y super | Roll P/I/D/FF | Yaw P/I/D/FF |
|---|---|---|---|---|---|---|
| BetaFPV Air65 | 65mm whoop | 26 g | 5.3 | 67/67/56 | 18/36/3/214 | 27/52/0/154 |
| Micro Whoop 65 | indoor whoop | 28 g | 4.9 | 67/67/56 | 27/53/4/315 | 55/107/0/315 |
| Toothpick 3" | 3" freestyle | 190 g | 10.1 | 85/85/60 | 30/60/4/320 | 200/300/0/700 |
| Mini Freestyle 5" | 5" freestyle | 650 g | 4.8 | 80/80/50 | 88/170/13/970 | 290/440/0/1100 |
| CineLog35 | 3.5" cine | 490 g | 7.4 | 42/42/32 | 21/42/4/247 | 80/131/0/349 |
| CineLog35 V2 HD | 3.5" cine | 512 g | 7.1 | 62/62/62 | 38/102/29/101 | 82/134/0/357 |
| FT5 MKII | 5" cine/LR | 720 g | 8.1 | 80/80/50 | 37/73/6/408 | 186/283/0/720 |
| Nazgul5 V3 | 5" race/free | 652 g | 9.7 | 80/80/50 | 36/70/5/395 | 241/367/0/932 |
| Evoque F6 | 6" hybrid | 760 g | 7.0 | 78/78/48 | 38/72/5.2/400 | 250/380/0/950 |
| Chimera7 Pro | 7" LR | 1621 g | 5.1 | 50/50/40 | 111/218/17/1224 | 222/337/0/856 |
| Helion 10 | 10" heavy | 1912 g | 3.2 | 50/50/35 | 48/85/7/250 | 280/420/0/600 |

### 4.1 Drone schema (per JSON)
Top-level: `name`, `frame{wheelbase_m, arm_length_m, weight_g}`, `motors[4]{kv,
position[3], direction, max_thrust, weight_g, resistance_ohm, rotor_inertia_kg_m2,
idle_current_a}`, `props{diameter_m, pitch, blade_count}`, `battery{cell_count,
capacity_mah, c_rating}`, `esc{deadband, min_throttle, max_throttle, throttle_curve,
response_time, braking}`, `total_mass_g`, `drag_coefficient`,
`cross_sectional_area`, `drag_areas_m2[3]?`, `avionics_power_w`,
`fc{rates{roll,pitch,yaw}{curve, rc_rate, rc_expo, super_rate}, pid{...}{p,i,d,ff},
airmode, motor_idle, rc_link_hz, ...}`, `camera{fov_deg, format, angle_deg}`.
Filters (gyro/D-term LPF, notch, RPM) are **not** in JSON — engine defaults.

Loader: `frontend/src/drone-library.js` (Vite glob, no registration needed).
Validated by `frontend/src/drone-json-schema.test.js` and
`rust/tests/drone_json_schema.rs`.

---

## 5. Why "research optimal PIDs online" has a low ceiling for THIS sim

The PID numbers are in **genuine Betaflight-configurator units**, converted with
Betaflight's exact scales (`pid.rs:5-36`: `P_SCALE=0.032029/1000`, etc.). So in
theory a real tune transfers 1:1. **In practice it won't fly well:**

1. **The plant is an approximation.** Optimal gains are a property of the actual
   inertia/thrust/motor-response/drag in *this* sim, which only approximate the real
   craft. Same units ≠ same plant ≠ same optimum.
2. **The presets prove the numbers were eyeballed.** Roll P (36–38) is real-ish, but
   **yaw P 241–290 and FF 900+ are 3–5× any real 5"** (real yaw P ≈ 45–90). Internally
   inconsistent → not measured.
3. The code says so: *"the sim presets run much higher numbers than a real quad …
   honest BF units come out large"* (`pid.rs:8-10`).

Conclusion: **don't hand-author 33 sets of web-sourced PIDs** — they'd likely fly
badly. The reliable path is to **measure this sim's plant and optimize against it.**
Rates, being plant-independent, are the exception and *are* worth sourcing (§2.4).

---

## 6. Design direction — answers to the open questions

**Q1 — Does tuning work in Rust?** No. PID *loop* is Rust; the autotuner (analysis +
heuristics + active-test script) is all JS, and there is **no optimizer** anywhere.

**Q2 — Headless Rust auto-tuner: feasible?** **Yes, very — the recommended fix.**
Already in place: 100%-Rust flight controller (`pid.rs`, `mixer.rs`,
`physics/realistic.rs:688-819`); native build (`crate-type=["cdylib","rlib"]`) with a
working non-WASM example (`rust/examples/control_test.rs`); arbitrary drones from
JSON (`add_drone_from_json`); **hot-swappable PIDs** mid-flight (`set_drone_config`);
full deterministic, seeded **wind** (`wind.rs`); fixed-timestep deterministic sim
(seeded RNG) — ideal for optimization. Empty world ± wind both trivial.
Missing (the tuner shell): an **objective function** (minimize step-response error
s.t. overshoot/noise limits), an **optimizer** (CMA-ES or Nelder-Mead; "tune to
perfection, parameterizable" = iteration budget / tolerance), a Rust port of the
step-response measurement (~200 LOC, logic exists in `autotune.js`), and a CLI
harness. ~1–2k LOC MVP. See also memory: "Headless physics harness" /
"Arbor autonomous-research eval" (use CMA-ES, not Arbor, for pure coefficient fits).

**Q3 — Three tunes per drone.** Generate all three from the headless tuner with
different **objective weightings**, stored as `tune-store.js` profiles (cyclable
with J):
- **Optimal/default** — balanced: fast rise, ~5–10% overshoot, low noise.
- **Locked-in / racy** — weight tracking & stiffness up (higher P/D), tolerate noise.
- **Smooth / floaty** — weight overshoot & noise down (lower P, softer D, more FF).

**Q4 — Rates ↔ tuning.** Decoupled by design; rates = target, PID = tracking. See §2.1.

**Q5 — Rates dropdown.** Selects curve *type*; table shows raw integers reinterpreted
→ doesn't visibly move. By design but confusing; fixed by Q6. See §2.3.

**Q6 — Rate-curve graph in FC Tuning.** Add `rate-curve-chart.js`: sample stick
∈[−1,1] at ~120 pts, compute deg/s per axis (reimplement `rates.rs:120-174` in JS or
expose `target_rate_deg_s` over WASM), plot stick-deflection (x) vs deg/s (y), three
axes colored, live-updating. Insert after the rates table (`tuning-panel.js:~162`).
Raw `<canvas>` (DPR-scaled pattern in `telemetry-chart.js:28-41`); no chart library
in the repo. Also resolves the Q5 confusion.

**Q7 — Step Response window usage.** See §3.1.

**Q8 — Spectral Analysis usage.** See §3.2.

**Q9 — Show rates on Autotune open.** Render a static "Current rates / PIDs" table
from `ctx.getConfig().fc` before any test (`autotune-panel.js:57-100`). Minor wiring:
ensure the panel context has a `getConfig` getter. Pairs with Q6.

---

## 7. Recommended sequence (for discussion)

1. **Headless Rust auto-tuner** (Q2) — highest leverage; the only reliable source for
   genuinely-optimal PIDs + the 3 feel-profiles (Q3) across all 11 drones.
2. **UI legibility wins** (Q6 rate graph, Q9 show-rates-on-open, Q5 clarity) — small,
   independent, immediately felt.
3. **Apply rate targets** (§2.4) where presets are off.
4. **Do NOT** hand-author web-sourced PID sets (§5).

Open decision: which of the above to build first.
