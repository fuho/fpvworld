# EPIC-TELEM Sprint Changelog

Branch: `sprint/telem` (off dev HEAD)

---

## 2026-06-14 01:35 — Initial implementation

### Features shipped

**fft.js** (`frontend/src/fft.js`)
- Radix-2 Cooley-Tukey in-place FFT (`fft(re, im)`)
- Real-signal wrapper `realFft(signal)` → `{ re, im }`
- One-sided PSD `psd(signal, sampleRateHz)` → `{ freqs, power }` (N/2+1 bins)
- Utilities: `nextPow2(n)`, `zeroPadToPow2(signal)`
- No external dependencies

**fft.test.js** (`frontend/src/fft.test.js`)
- 8 test groups: nextPow2, zeroPadToPow2, FFT DC, FFT single-frequency, realFft round-trip (hand-computed DFT values), PSD pure-sine peak bin, PSD DC, PSD bin count
- 20 new tests added (all passing)

**step-response-view.js** (`frontend/src/step-response-view.js`)
- Exports `toggleStepResponseView({ getFrames })` / `isStepResponseViewVisible()`
- Window id: `step-response-view`, title: "Step Response", key: `T`
- Three views per axis (ROLL/PITCH/YAW):
  - **TRACKING**: setpoint vs gyro time-series (decimated min/max strips, same idiom as blackbox-viewer.js)
  - **STEP**: overlaid normalised step-response curves (all detected steps on the axis); X=0..350ms, Y normalised 0=before/1=target; dashed target line; metrics summary (rise ms, overshoot %, settle ms, SS error %)
  - **ERROR**: tracking error trace (gyro−setpoint) with zero-line
- Reuses autotune.js: `extractAxisTrace`, `findSteps`, `measureStep`, `aggregateMeasures`
- Reuses blackbox-decimate.js: `decimateMinMax`, `seriesRange`, `valueToY`

**spectral-view.js** (`frontend/src/spectral-view.js`)
- Exports `toggleSpectralView({ getFrames })` / `isSpectralViewVisible()`
- Window id: `spectral-view`, title: "Spectral Analysis", key: `K`
- Signal selector: GYRO | D-TERM per axis (ROLL/PITCH/YAW)
- PSD plot: filled area + solid stroke, linear X up to 500 Hz
- Grid lines every 50 Hz; dashed orange reference at 100 Hz (noise floor)
- Peak bin tick + frequency label; Y auto-ranged
- Stats below: peak noise frequency, RMS noise power above 100 Hz
- Uses fft.js `psd()` + `zeroPadToPow2()`

### Wiring (minimal, additive)

**flight-actions.js** — 2 new imports + 2 new action handlers (toggleStepResponseView, toggleSpectralView). Both follow identical pattern as `toggleBlackboxViewer`.

**input.js** — 2 new KEY_MAP entries:
- `KeyT` → `toggleStepResponseView`
- `KeyK` → `toggleSpectralView`

### Test status
- Baseline: 22 files / 504 tests
- After: 23 files / 524 tests (all passing)
- New: fft.test.js (20 tests)
