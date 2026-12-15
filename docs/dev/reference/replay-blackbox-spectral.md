# Flight Recording: Replay, Blackbox Export, and Spectral Analysis

Subsystem: Recording and post-flight analysis (frontend + Rust)

Source files: `frontend/src/replay-recorder.js`, `replay-player.js`, `replay-panel.js`, `fft.js`, `spectral-view.js`, `step-response-view.js`. The blackbox data these consume is produced by `rust/src/blackbox.rs` and surfaced via `sim.get_blackbox_frames(droneId)` (`rust/src/lib.rs:172`).

---

## Recorder (`replay-recorder.js`)

### Purpose

Captures kinematic drone state at a fixed 50 Hz into a pre-allocated ring buffer. No DOM, no Three.js. The buffer is created once; no allocations occur during flight.

### Constants

| Name | Value | Meaning |
|---|---|---|
| `SAMPLE_RATE_HZ` | 50 | Capture rate |
| `MAX_DURATION_S` | 600 | Maximum recording length (10 minutes) |
| `MAX_SAMPLES` | 30 000 | `SAMPLE_RATE_HZ * MAX_DURATION_S`; ring size |
| `SAMPLE_INTERVAL_MS` | 20 | Minimum interval between accepted samples |

### Ring buffer layout

`createRecorder()` pre-fills a `new Array(30000).fill(null)`. Two internal counters track state:

- `head` — index where the **next** write goes (wraps modulo `MAX_SAMPLES`)
- `count` — number of logical samples currently stored (≤ 30 000)

Logical index 0 is always the oldest sample. When the ring is not yet full (`count < MAX_SAMPLES`), the physical index equals the logical index. When full, the oldest slot is at `head`, so `physicalIndex(i) = (head + i) % MAX_SAMPLES` (replay-recorder.js:82–87).

### Sample shape

Each slot holds a plain object (V8 shape-stable):

```
{
  t: number,           // absolute wall-clock ms (performance.now())
  px, py, pz,          // position, meters
  ox, oy, oz, ow,      // orientation quaternion (unit)
  vx, vy, vz,          // linear velocity, m/s
  motorRpm: Float32Array, // per-motor target RPM — compact typed array
  throttle: number,    // mean RPM / peakRpm — normalized 0..1
  armed: boolean,
  flightMode: string,
  crashed: boolean,
}
```

`motorRpm` is stored as `Float32Array` for memory efficiency. It is expanded to a plain `number[]` only in `exportSession()`.

### `meanRpm` and `packMotors`

- `meanRpm(motors)` — averages `motor[i].target_rpm` over all motors. Used to compute `sample.throttle`. Returns 0 for empty/null input (replay-recorder.js:23–28).
- `packMotors(motors)` — packs `target_rpm` values into a `new Float32Array(motors.length)`. Returns `Float32Array(0)` for empty/null input (replay-recorder.js:30–35).

### `sample(state, nowMs)`

Entry point from the game loop. Rate-limited: calls arriving fewer than 20 ms after the previous sample are silently dropped (replay-recorder.js:98). Guards against pre-physics-step state objects by requiring both `state.position` and `state.orientation`.

`throttle` is computed as `meanRpm(motors) / peakRpm` after updating the running peak from the current frame. When `peakRpm` is 0 (no motors have spun yet), `throttle` stays 0 (replay-recorder.js:106).

### Export / import

`exportSession()` returns a JSON-serializable object:

```json
{
  "version": 1,
  "sampleRateHz": 50,
  "peakRpm": <number>,
  "exportedAt": "<ISO-8601>",
  "samples": [...]
}
```

All `Float32Array` motorRpm fields are widened to plain `number[]` arrays (replay-recorder.js:180).

`importSession(obj)` validates `version === 1`, that `samples` is a non-empty array, and that the first sample has numeric `t`, numeric `px`, and an array `motorRpm` before clearing any internal state. On import, `motorRpm` arrays are reconverted to `Float32Array`. If the stored `peakRpm` is 0 or missing, it is recomputed from the imported data (replay-recorder.js:241–247).

---

## Replay interpolation (`replay-player.js`)

### Architecture

`createPlayer(recorder)` is a stateful shell driven by the game loop via `update(nowMs, dtS)`. The pure helpers — `lerpVec3`, `slerpQuat`, `interpolateSamples`, `findBracket` — are exported separately and have no side-effects, so they unit-test cleanly.

### `slerpQuat(a, b, t)`

Spherical-linear quaternion interpolation (replay-player.js:40–82):

1. Clamps `dot = a·b` to `[-1, 1]` to guard `acos` domain.
2. Double-cover: if `dot < 0`, negates `b` (flips to the same hemisphere) and negates `dot`, so the interpolation always takes the shorter arc.
3. **NLERP fallback**: when `dot > 0.9995` (quats nearly identical, `|angle| < ~1.8°`), falls back to component-wise linear blend followed by normalization. Avoids `sin(omega) ≈ 0` divide.
4. **Denormal guard**: even after the `dot > 0.9995` branch, `sinOmega < 1e-10` short-circuits to returning `a`. This guards pathological denormal inputs that passed the dot check (replay-player.js:70).
5. Full SLERP: `s0 = sin((1-t)*omega)/sinOmega`, `s1 = sin(t*omega)/sinOmega`.

### `lerpVec3(a, b, t)`

Component-wise linear interpolation. Returns `{x, y, z}` (replay-player.js:23–29).

### `interpolateSamples(sA, sB, t)`

Blends two compact recorder samples into a renderer-ready state object:

- Position and velocity: `lerpVec3`.
- Orientation: `slerpQuat`.
- Discrete fields (`armed`, `flightMode`, `crashed`): taken from `sA` (floor sample — no interpolation).
- Motors: expands both `Float32Array` motorRpm fields and linearly interpolates per-motor `target_rpm`. `sA.motorRpm.length` is canonical; if `sB.motorRpm` is shorter or absent, the missing slots are filled with `sA` values (replay-player.js:126–129).

Returns an object in the same shape as `sim.get_drone_state()` output so `renderer.updateDrone()` accepts it without modification.

### `findBracket(recorder, timeS)`

Binary-searches the recorder's logical sample list to find the floor/ceiling pair bracketing the given playhead position (replay-player.js:161–193):

- `timeS` is seconds relative to the first sample; internally converted to absolute ms by adding `recorder.getSampleAt(0).t`.
- Returns `{ iA, iB, frac }` — floor index, ceiling index (clamped to `count-1`), and the interpolation fraction in `[0, 1]`.
- Returns `null` when fewer than 2 samples are stored.
- `frac` is computed as `(targetMs - sA.t) / (sB.t - sA.t)`; guarded against zero span.

### Player state machine

`activate()` sets `_playing = false`, seeks the playhead to `recorder.getDuration()` (shows the final recorded frame), and sets `loopState.paused = true` to halt the physics loop.

`deactivate()` restores `loopState.paused = false`. The live sim resumes immediately.

`update(nowMs, dtS)`:
- When `_playing`, advances `_currentTimeS += dtS * _speed`.
- Clamps at `recorder.getDuration()` and sets `_playing = false` (auto-stop at end of recording).
- Calls `_pushFrame()` on every active frame regardless of play/pause state.

`stepFrame(dir)` moves the playhead by exactly `1/50 s` (one sample interval) in either direction and pushes the frame (replay-player.js:202, 331–333).

Speed presets available: 0.25×, 0.5×, 1×, 2×, 4× (`setSpeed(s)`).

---

## Replay panel (`replay-panel.js`)

### Initialization

`initReplayPanel(recorder, player)` builds the DOM once and registers it with `window-chrome.js` as `id='replay-panel'`, title `'Replay'`, centered at bottom, starts closed, and persists its open/closed state across sessions.

### Scrubber

The scrubber `<input type="range">` has `min=0 max=10000 step=1` — an integer range of 10 001 steps. `scrubValueToTime(value, recorder)` converts it back: `(parseInt(value) / 10000) * recorder.getDuration()` (replay-panel.js:50–51). This gives sub-20 ms resolution for a 10-minute recording.

On `pointerdown`, the scrubber captures `_wasPlaying` and pauses the player. On `pointerup` it restores playback if `_wasPlaying` was true (replay-panel.js:141–153). This prevents the playhead from jumping during a scrub.

`updateReplayPanel()` is called every render frame from `main.js`. It:
- Disables all transport controls when there are fewer than 2 samples or the player is not active.
- Updates the time display as `M:SS / M:SS`.
- Syncs the scrubber position to `(currentTime / duration) * 10000` when not dragging.

### Export / import

Export: calls `_recorder.exportSession()`, serializes to JSON, and triggers a browser download as `fpvsim_replay_<ISO-timestamp>.json`. The blob URL is revoked after 1 000 ms to give Firefox time to initiate the download before invalidation (replay-panel.js:67–72).

Import: reads a file with `FileReader`, parses JSON, calls `_recorder.importSession(obj)`. On success, calls `_player.activate()` so the imported recording is immediately viewable. On failure (invalid JSON or unrecognized format), shows an error notice in the panel.

---

## FFT core (`fft.js`)

### Algorithm

Radix-2 Cooley-Tukey Decimation-in-Time (DIT) FFT. In-place, operates on split `Float64Array` real/imaginary pairs. Input length must be a power of 2.

`fft(re, im)` (fft.js:28–63):

1. **Bit-reversal permutation** — standard iterative algorithm, swaps `re[i]` with `re[j]` and `im[i]` with `im[j]` for each `i < j` (fft.js:32–40).
2. **Butterfly passes** — iterates `len` from 2 to N doubling each pass. Twiddle factor starts at 1 and rotates by `wRe + j*wIm = e^{-j*2π/len}` each step. Uses the standard DIT butterfly: `u ± (w * v)` (fft.js:43–63).

### Utilities

- `nextPow2(n)` — smallest power of 2 ≥ n (fft.js:8–12).
- `zeroPadToPow2(signal)` — returns a new `Float64Array` of length `nextPow2(signal.length)`, zero-padded (fft.js:16–20).
- `realFft(signal)` — allocates zero imaginary part, calls `fft(re, im)`, returns `{ re, im }` as `Float64Array` pairs (fft.js:69–75).

### One-sided PSD normalization (`psd`)

`psd(signal, sampleRateHz)` returns `{ freqs, power }` as `Float64Array` pairs with `N/2 + 1` bins (fft.js:83–101):

- Frequencies: `freqs[k] = k * sampleRateHz / N`.
- Power normalization:
  - DC bin (`k=0`) and Nyquist bin (`k=N/2`): `|X[k]|² / N²`
  - All other bins: `2 * |X[k]|² / N²` (factor of 2 folds the negative-frequency mirror into the one-sided spectrum)

Units of `power` are the square of the signal's units per sample (not normalized to bandwidth).

---

## Spectral view (`spectral-view.js`)

### Overview

In-app PSD panel. Toggled via `toggleSpectralView({ getFrames })`, where `getFrames` is `() => sim.get_blackbox_frames(droneId)` (flight-actions.js:441). Registered with `window-chrome.js` as `id='spectral-view'`, title `'Spectral Analysis'`, default size 400 × 520.

### Signal sources

Two signals are available, selected per render:

| `signalKey` | Field used | Source |
|---|---|---|
| `'GYRO'` | `frame.gyro[axisIdx]` | deg/s |
| `'D-TERM'` | `frame.axis_d[axisIdx]` | motor-mix units |

Axis index 0 = ROLL, 1 = PITCH, 2 = YAW (color-coded: `#ff5d5d`, `#5dff9e`, `#5db8ff`).

### Sample rate derivation

`computePSD()` derives the sample rate from the first two frame timestamps: `sampleRateHz = 1 / (frames[1].time_s - frames[0].time_s)`. Falls back to 1 000 Hz if only zero or one frames are present (spectral-view.js:181–184). This makes the panel adaptive to whatever rate the Rust blackbox recorded at.

### PSD pipeline

1. Extract the signal array from `frames`.
2. `zeroPadToPow2(raw)` — zero-pad to next power of 2.
3. `psd(padded, sampleRateHz)` — compute one-sided PSD.
4. Truncate display to `min(500 Hz, Nyquist)` (`MAX_DISPLAY_HZ = 500`).

### Canvas layout

| Constant | Value |
|---|---|
| `CANVAS_W` | 360 px |
| `CANVAS_H` | 280 px |
| `PAD_L` | 44 px (Y labels) |
| `PAD_R` | 10 px |
| `PAD_T` | 12 px |
| `PAD_B` | 32 px (X labels) |

The canvas is DPR-scaled (`devicePixelRatio`) to stay crisp on retina displays.

### Visual elements

- **Vertical grid lines** every 50 Hz (spectral-view.js:236–244).
- **Noise-floor reference line** at `NOISE_FLOOR_HZ = 100 Hz`, dashed orange (`#ffaa00`), (spectral-view.js:247–257).
- **Filled spectrum area** — axis color at 0.35 alpha fill, solid 1.5 px stroke (spectral-view.js:259–281).
- **Peak bin marker** — tick mark + `"peak NNNhz"` label in the axis color (spectral-view.js:283–302).
- **X labels** at 0, 100, 200, 300, 400, 500 Hz (filtered to ≤ Nyquist).
- **Y labels** — 5 ticks (loop `i = 0..yTicks` inclusive, `yTicks = 4`), auto-range with 5% headroom. Values formatted by `fmtPower()`: exponential notation below 1, one decimal place below 1 000, `Nk` above 1 000.

### Noise metrics

Displayed below the canvas:

- **Peak noise frequency** — Hz of the highest-power bin in the display range.
- **RMS above 100 Hz** — `sqrt(mean(power[i]) for freqs[i] >= 100)` — a scalar noise floor metric (spectral-view.js:347–356).

State (`axisIdx`, `signalKey`) persists across toggles. A new `getFrames` reference is only adopted when one is actually supplied to `toggleSpectralView`; bare toggles do not clobber the existing context.

---

## Step-response view (`step-response-view.js`)

### Overview

In-app step-response and tracking analysis panel. Toggled via `toggleStepResponseView({ getFrames })`, where `getFrames` is the same `() => sim.get_blackbox_frames(droneId)` as the spectral view. Registered as `id='step-response-view'`, title `'Step Response'`, default size 400 × 580.

### Frame snapshot

`loadFrames()` is called once each time the panel opens. It snapshots `getFrames()` into the module-level `frames` array and clears the `axisCache` (step-response-view.js:66–77). Subsequent tab switches re-render from the cached snapshot, not from a fresh WASM call.

### Per-axis cache (`axisCache`)

`getAxisCache(ai)` computes and memoizes per-axis analysis results on first access. The cache entries are cleared on every open and on any error in `loadFrames()`. Each entry stores:

```
{
  trace,    // { t[], sp[], gyro[] } — from autotune.extractAxisTrace()
  steps,    // step descriptors — from autotune.findSteps()
  measures, // per-step metrics — from autotune.measureStep()
  summary,  // aggregated metrics — from autotune.aggregateMeasures()
  curves,   // normalised step curves for the STEP view — pre-computed here
}
```

Cache invalidation is entirely by `loadFrames()` nulling all three slots; there is no dependency tracking (step-response-view.js:64–65, 76–77).

### Relationship to `autotune.js`

All step detection and measurement runs through the same `autotune.js` functions used by the autotune panel and `autotune-runner.js`:

- `extractAxisTrace(frames, axis)` — pulls `time_s`, `setpoint[axis]`, and `gyro[axis]` out of the `BbFrame` array into parallel arrays `{ t, sp, gyro }` (autotune.js:46–54). Units: deg/s.
- `findSteps(trace)` — detects step-and-hold setpoint transitions with `|jump| >= 60 deg/s` over a 40 ms edge window, requiring a 350 ms flat hold after (autotune.js DEFAULTS). Returns step descriptors with `{ index, tStart, before, gyroBefore, target, winEnd }`.
- `measureStep(trace, step)` — computes rise time (10%→90% crossing), overshoot %, settling time (last exit from ±5% band), steady-state error % (mean of last 20% of window), and sign-change oscillation count (autotune.js:109–165).
- `aggregateMeasures(measures)` — median across all valid steps (autotune.js:168–180).

### Relationship to Rust `analysis.rs`

The step-response view is **entirely frontend**: it runs its own JS implementation of step detection and measurement over the `BbFrame[]` array returned from WASM. It does not call into Rust `analysis.rs`. The Rust `analysis.rs` is used by the headless tuner (`rust/src/bin/autotune.rs`) and the autotune-runner's suggestion path, not by this panel directly.

### Three views

#### TRACKING view

Three vertically stacked strips, each rendered with `drawStripFromData()`:

1. **setpoint** — `trace.sp` (deg/s), color `rgba(255,255,255,0.55)`.
2. **gyro** (axis name) — `trace.gyro` (deg/s), axis color.
3. **error** — `trace.gyro[i] - trace.sp[i]` (deg/s), axis color at 0.65 alpha.

Each strip uses `decimateMinMax()` (from `blackbox-decimate.js`) to reduce data to `MAX_BUCKETS = 356` buckets. Renders a filled envelope (min/max) at 0.18 alpha plus a midline at `(min+max)/2` at 1.1 px stroke (step-response-view.js:314–338).

Strip height: `STRIP_H = 64 px`, header: `HEAD_H = 14 px`, gap: `STRIP_GAP = 10 px`.

#### STEP view

Overlaid normalized step-response curves:

- X axis: 0 to 350 ms after step edge (`STEP_X_SPAN_S = 0.35`).
- Y axis: −0.2 to 1.5 (`STEP_Y_LO`, `STEP_Y_HI`). Y = 0 is pre-step gyro; Y = 1 is the commanded target.
- Normalization: `r = (gyro[i] - step.gyroBefore) / (step.target - step.gyroBefore)`.

Alpha per curve is `max(0.12, min(0.65, 1/sqrt(N+1)))` — curves fade as more are overlaid (step-response-view.js:421).

A dashed white line at Y = 1 marks the target. Invalid steps (where `|commanded| < 60 deg/s`) are excluded from `curves` (step-response-view.js:88–89).

Metrics block below the canvas (only in STEP view):

```
Steps     : N
Rise      : N ms
Overshoot : N.N %
Settle    : N ms
SS error  : N.N %
```

All metrics are medians across valid detected steps from `aggregateMeasures()`.

#### ERROR view

Single strip: `gyro[i] - setpoint[i]` over the full session. Zero-line drawn when the range spans zero (step-response-view.js:303–309). Otherwise identical rendering to the TRACKING strips.

### Canvas sizing

STEP view uses a fixed `STEP_PLOT_H = 200 px` canvas height. TRACKING and ERROR views both use the same formula: `(STRIP_H + HEAD_H) * 3 + STRIP_GAP * 2 + 18` — the three-strip height is used for both even though ERROR only draws one strip. All canvases are DPR-scaled.

### Context guard

Both `toggleStepResponseView` and `toggleSpectralView` only adopt a new `getFrames` function when `ctxArg && ctxArg.getFrames` is truthy. A bare toggle (hotkey with no args, or the window-chrome close callback) preserves the existing context so the next reopen sees the same data source (step-response-view.js:115).
