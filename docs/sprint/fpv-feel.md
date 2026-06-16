# FPV Feel Sprint — Wave 2 Changelog
## Epic: Crash VFX + Signal Realism (#6, #7)

Branch: `sprint/fpv-feel`
Manager: MANAGER F (Wave 2)
Base: `71bb138` (integration HEAD, includes Wave-1 crash-audio)

---

## Feature #6a — Crash smoke/spark particle burst (commit `6d2efc0`)

**What:** On collision/crash, a Three.js `Points`-based particle system fires at the
crash site in world space, giving the impact a visual counterpart to the existing
`triggerImpact` sound.

**Files:**
- `frontend/src/crash-particles.js` — new. Two particle pools: 40 grey smoke puffs
  (size 0.35, lifetime 1.0–1.5 s) + 20 orange sparks (size 0.15, lifetime 0.5–0.9 s).
  Exports `initCrashParticles(scene)`, `spawnCrashBurst(threePos, velocityMag)`,
  `updateCrashParticles(dt)`. All DOM/WebGL access guarded for Node/vitest.
- `frontend/src/crash-particles.test.js` — new. 7 tests covering no-throw, aging,
  reset path.
- `frontend/src/main.js` — additive: imports `spawnCrashBurst`; in the existing
  `crashed && !getWasCrashed()` block (lines 461–467), calls `spawnCrashBurst` with
  physics→Three coord conversion `{x: pos.x, y: pos.z, z: -pos.y}` after `triggerImpact`.
- `frontend/src/renderer.js` — additive: imports `initCrashParticles, updateCrashParticles`;
  calls `initCrashParticles(this.scene)` in constructor after PostFx init;
  calls `updateCrashParticles(this._frameDt || 0)` at the start of `render()`.

**Tuning flags:**
- Burst counts (40 smoke / 20 sparks) and lifetimes are top-of-file constants in
  `crash-particles.js` — easy to tune from a pilot-eye view.
- Smoke puffs inherit a fraction of impact velocity (scaled by `velocityMag / 20`).

---

## Feature #6b — OSD RSSI bars/dBm field (commit `b73316c`)

**What:** The OSD top-right corner now shows a 4-bar RSSI icon and dBm readout,
driven by the live signal value from `fpv-signal.js` / `renderer._signalSmoother`.

**Files:**
- `frontend/src/osd.js` — added exported `rssiFromSignal(signal)` (signal [0,1] →
  `{bars: 0–4, dbm: -100 to -50}`); added private `drawRssiBars(x, y, bars, color, dimColor)`;
  extended `updateOsd` signature with `signal = 1` 5th param (backward compatible).
  RSSI drawn at top-right: bars at `w-80`, dBm text right-aligned at `w-16`, y=54.
  Color: COLOR_OK (4 bars), COLOR_WARN (2-3), COLOR_CRIT (0-1). 0-bar blinks `NO SIGNAL`.
- `frontend/src/osd.test.js` — added 8 tests for `rssiFromSignal` covering boundary
  values, clamping, undefined default.
- `frontend/src/main.js` — extracts `linkSignal = renderer._signalSmoother?.value ?? 1`
  and passes it as 5th arg to `updateOsd`.

**Note on dBm math:** `Math.round(-62.5)` = `-62` in JS (rounds toward +∞ at .5),
so s=0.75 → -62 dBm, s=0.25 → -87 dBm. Tests pin to these exact values.

---

## Feature #7 — Signal-driven sync-loss blink overlay (commit `f0d7d44`)

**What:** A Canvas-2D overlay (z-index 14, below OSD at 15, above WebGL) draws
analog-style video breakup over the FPV view when signal drops below 0.30.

Three tiers:
- **≥0.30**: no overlay (link fine)
- **0.15–0.30**: faint dark scanlines every 4px, opacity scales with degradation
- **<0.15**: 4 Hz blink cycle — grey static fill + dark horizontal tears + brief
  blue tint (simulates analog "going to blue screen" at link loss)

**Files:**
- `frontend/src/signal-vfx.js` — new. Exports `initSignalVfx()`, `updateSignalVfx(signal, cameraMode, dt)`.
  All DOM access guarded (`typeof window === 'undefined'`). Canvas created idempotently
  (HMR safe). Non-fpv camera modes clear the overlay immediately.
- `frontend/src/signal-vfx.test.js` — new. 10 tests: all signal tiers, null signal,
  non-fpv mode, pre-init safety, time accumulation.
- `frontend/src/main.js` — imports `initSignalVfx, updateSignalVfx`; calls `initSignalVfx()`
  after `initOsd()` in the async init block; calls `updateSignalVfx(linkSignal, renderer.getCameraMode(), frameDt)`
  each frame after `updateOsd`.

**Tuning flags:**
- Signal thresholds (0.30 / 0.15) and blink rate (4 Hz) are named inline in `signal-vfx.js`.
- The static/blue-flash appearance is intentionally dramatic for analog feel — can be
  tuned down if the visual is too distracting at moderate range.

---

## Quality gates

- **vitest:** 40 test files, **867 tests, all passed**
- **vite build:** clean, 681 ms

---

## Integration notes for orchestrator

- `main.js` edits are minimal and additive; stayed near the crash-hook region (lines
  44, 71, 307-308, 468-471, 627-629). The race-loop region was not touched.
- All three new modules (`crash-particles`, `signal-vfx`, `osd` additions) are fully
  guarded for Node import — no window/DOM access at module load time.
- `renderer.js` gets two additive hooks (constructor + render loop) for crash particles.
  These do not touch the FPV filter path or the PostFx pipeline.
- The signal-vfx overlay is Canvas-2D on top of WebGL, never touching the shader
  pipeline — zero risk of GPU state corruption.
- **Pilot-eye tuning recommended:** (a) crash burst particle counts/lifetimes;
  (b) sync-loss threshold (0.15/0.30) and blink frequency — current values are
  conservative for usability but the drama can be cranked up.
