# Blackbox & FPV Video Filters

## What the blackbox records and how to download (.bbl)

The sim records a Betaflight-style flight log at 1 kHz while the drone is
armed. Each frame captures:

- Gyro (deg/s), RC commands, setpoints
- PID P/I/D/FF terms per axis
- Motor outputs (0–2047) and motor RPM (in the `debug[0..3]` fields)
- Battery voltage (0.01 V) and current (0.01 A)

A session begins on **arm** and ends on **disarm** (crash and battery-death
count as disarms). Only the **latest session is kept** — re-arming wipes the
previous one.

**To download:** press **L** (or use the top menu → Export blackbox (.bbl)).
The file saves as `fpvsim_<drone>_<timestamp>.bbl`.

Size: ~40 bytes/frame, ~2.4 MB/min. Logs are capped at 6 minutes; truncated
logs include `H Sim note:log truncated at frame cap` in the header.

**Console API:** `window.fpvSim.export_blackbox(droneId)` returns the raw
bytes for drone `droneId` (0-indexed).

The encoding contract (frame layout, predictor choices, header keys) is
documented separately in [../dev/blackbox-format.md](../dev/blackbox-format.md).

## Opening logs in Betaflight Blackbox Explorer

The `.bbl` files load in:

- [Blackbox Explorer](https://blackbox.betaflight.com) (web, verified against
  v2025.12.1)
- `blackbox_decode` (CLI)
- PIDtoolbox

Open the Explorer, drag in the `.bbl` file, and use the normal Explorer
controls. The mode strip shows ARM / ANGLE / HORIZON / AIRMODE states. The
`debug[0..3]` fields contain motor RPM, visible in the analyser when
`debug_mode` is set (the header sets it automatically).

**Headless (no browser):** `cargo run --bin autotune -- <drone.json> --bbl
out.bbl` flies the tuned config and writes a `.bbl` from the native Rust
core — useful for inspecting physics changes in the Explorer without loading
the app. See the headless-harness section in the root README for all flags.

## FPV video-link filters (digital vs analog) and how to toggle

Press **X** to cycle through three modes: **none → digital → analog → none**.
The selection persists across sessions via localStorage.

### digital

Models a DJI-style HD digital link at a genuine 720p:

- Mild oversharpening halos (the "digital tell")
- Color banding
- A sharp signal-cliff effect: pristine feed → freeze → macroblock bursts as
  link margin drops

### analog

Models a 5.8 GHz CVBS analog link at a genuine 480 lines:

- Chroma bleed, luma smear, scanlines
- Per-line sync jitter and rolling tear bands
- RF snow, comet streaks
- Chroma-killer: color drops before luma as signal degrades

The pipeline runs two render passes — a CAMERA stage at the link's native
line count (barrel distortion, edge chroma, rolling shutter, AGC, bloom,
vignette), then a LINK stage that adds transmission artifacts and upscales to
the screen. The undersampling at 480/720 lines is genuine, not a blur
approximation. Artifacts scale with a per-frame signal-quality scalar
(derived from range to the ground station, antenna null angle, and world
occlusion); drone velocity and angular rate are fed separately to drive
rolling-shutter shear and macroblock smear.

All filter parameters are tunable. Access the tuning interface at
**/filterlab** (top menu → Filter lab).

## Audio lab pointer

The audio lab at **/audiolab** (top menu → Audio lab) lets you tune the
motor-sound synthesiser against blackbox replays. Motor RPM is already
recorded in `debug[0..3]` of every `.bbl`, so the lab can feed a captured
session back through `motor-audio.js` with live synth-parameter sliders —
A/B sound tweaks against an identical flight. MIDI controller input is
supported.
