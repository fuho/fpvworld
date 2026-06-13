# EPIC-AUDIO Sprint Log

## 2026-06-14 01:21 — Sprint start

Branch: `sprint/audio` off dev HEAD.

## 2026-06-14 01:27 — Initial implementation shipped

### Features

**1. Airflow / wind-rush noise (`src/wind-audio.js`)**
- New AudioContext, independent of motor-audio and ambient-audio.
- RUSH voice: broadband bandpass noise whose level (cubic ease-in) and filter
  centre (rushLo → rushHi Hz) rise with the drone's air-relative speed.
  Fully silent at rest; audible above ~5 m/s; dramatic at dives/fast passes.
- HOWL voice: deep low-passed noise swelled by a 0.07 Hz LFO, driven by the
  weather panel's steady wind speed via the new `getWeatherWindSpeed()` export.
  Gives the environmental wind cue when the storm preset is active.
- 8 tunable params (bank C) persisted to `fpvsim.windParams` in localStorage.
- Pure maths (`rushGain`, `rushFilterHz`, `howlGain`) exported for testing.
- Enabled by the arm keypress (flight-actions.js) — same gesture as motor/ambient.

**2. Doppler pitch correction (`src/doppler.js`)**
- Pure-math `dopplerFactor(listenerPos, sourcePos, sourceVel)` implements the
  classical `f' = f × c / (c + v_radial)` formula, clamped to [0.5, 2.0].
- `computeDopplerFactors(activeDroneState, otherDroneStates)` returns a
  `Map<id, factor>` — wired into the main loop each frame.
- `setDopplerFactor / getDopplerFactor` registry for callers (future multi-drone
  voice builders can query the current factor by drone id without re-computing).
- No AudioContext created; zero browser dependency; testable in Node/vitest.
- Registered in `window.fpvDoppler` for console inspection.

**3. Audiolab — Bank C (wind params)**
- `WIND_PARAMS` merged into the audiolab knob system via `ALL_PARAMS`.
- Bank-routing helpers `getBankParamValues / setBankParam / resetBankParams`
  route A/B to motor-audio, C to wind-audio.
- Bank cycle (pad 7 / `setBank`) now steps A→B→C→A.
- Bank C button added to `audiolab.html` (#btn-bank-c).
- Reset pad resets only the active bank (not all banks at once).

**4. Weather wind export (`src/weather.js`)**
- Added `getWeatherWindSpeed()` — one-liner getter for the live `state.windSpeed`.
  Minimal/additive; no logic change.

### main.js touch-points
- Import: `enableWindAudio`, `updateWindAudio` from `./wind-audio.js`
- Import: `computeDopplerFactors`, `setDopplerFactor` from `./doppler.js`
- Import: `getWeatherWindSpeed` from `./weather.js`
- Per-frame: `updateWindAudio(airspeedMs, getWeatherWindSpeed())` after
  `updateAmbientAudio`.
- Per-frame: Doppler factor computation loop over all non-active drones.

### flight-actions.js touch-points
- Import: `enableWindAudio` from `./wind-audio.js`
- On arm: `enableWindAudio()` alongside motor/ambient enable.

### Tests
- `src/wind-audio.test.js` — 14 tests covering rushGain, rushFilterHz, howlGain
- `src/doppler.test.js` — 16 tests covering dopplerFactor, radialVelocity,
  computeDopplerFactors, registry
- **Total: 536 tests, 24 test files — all green.**
