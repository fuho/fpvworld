# Blackbox recorder & .bbl export

The sim records a Betaflight-style blackbox log of every FC loop (1 kHz)
while armed, and exports a `.bbl` file that loads in the official
[Blackbox Explorer](https://blackbox.betaflight.com), `blackbox_decode`,
and PIDtoolbox. Verified end-to-end against Explorer v2025.12.1.

## Using it

- A session starts on **arm** and ends on **disarm** (crash and
  battery-death disarms end it too).
- **L** downloads the active drone's last session as
  `fpvsim_<drone>_<timestamp>.bbl`.
- Only the **latest** session is kept — re-arming wipes the previous one,
  so download before you re-arm.
- ~40 bytes/frame ≈ 2.4 MB per minute, capped at 6 minutes (the header
  gets `H Sim note:log truncated at frame cap` when the cap hits).
- API: `WasmSimulation.export_blackbox(droneId)` returns the bytes
  (`window.fpvSim.export_blackbox(0)` in the console).
- **Headless** (no browser): `cargo run --bin autotune -- <drone.json> --bbl
  out.bbl` flies the tuned config and writes a `.bbl` straight from the native
  Rust core (same encoder). Useful for inspecting physics changes in Blackbox
  Explorer without the app — see the headless-harness section in the README.

## What's recorded per frame

| Log field | Source | Units in file |
|---|---|---|
| `loopIteration`, `time` | tick counter, sim time | count, µs |
| `axisP/I/D/F[0..2]` | `PidController::last_terms()` | BF pid units (mix × 1000) |
| `rcCommand[0..3]` | post-smoothing sticks | roll/pitch/yaw × 500; throttle 1000–2000 |
| `setpoint[0..3]` | rate targets (post mode logic) | deg/s; throttle × 1000 |
| `vbatLatest`, `amperageLatest` | battery model | 0.01 V, 0.01 A |
| `gyroADC[0..2]` | simulated IMU output | deg/s |
| `motor[0..3]` | mixer duties post-airmode | 0–2047 (`motorOutput:0,2047`) |
| `debug[0..3]` | **motor RPM** (sim extra) | RPM |

Axis order and signs are Betaflight's: `[0]`=roll (right +), `[1]`=pitch
(**nose up** +), `[2]`=yaw (right +). The mapping from the physics body
frame (x=right/pitch axis, y=forward/roll axis, z=up/yaw axis) happens in
`realistic.rs` where `bb_gyro`/`bb_setpoint`/`bb_rc` are staged:
roll=`+y`, pitch=`+x`, yaw=`−z`, rc pitch=`−stick` (forward stick is
negative in BF logs).

## File format choices (read before touching the encoder)

The .bbl header *declares* per-field predictors and encodings and
compliant parsers obey them, which lets the encoder stay simple:

- **Frames alternate I and P** (`I interval:2`, `P interval:1/1`).
- **I frames**: predictor 0 (none) for every field; signed fields use
  signed-VB (encoding 0), unsigned use unsigned-VB (encoding 1).
- **P frames**: `loopIteration` predictor 6 (INC) with encoding 9 (NULL —
  zero bytes on the wire); `time` predictor 2 (straight line); everything
  else predictor 1 (previous value); all residuals signed-VB.
- Trailer: `E\xff` + `End of log\0`.

Hard-won compatibility facts (cost a debugging session each — do not
regress):

1. **`Field P predictor`/`Field P encoding` header lines are mandatory**
   even though P names/count are copied from I. The Explorer's
   `parseHeader` throws "missing required definitions for P frames"
   without them, and the whole file is rejected ("No logs in this file
   could be parsed successfully").
2. **At least one actual P frame must exist in the data.** The Explorer's
   `getStats()` reads `stats.frame.P.field` unconditionally; an
   I-frames-only log parses but the analyser throws
   `Cannot read properties of undefined (reading 'field')`, which aborts
   the grapher constructor (`…resize is not a function`) and leaves a
   black canvas with empty default graphs. This is why we emit
   alternating I/P rather than the even-simpler all-I scheme.
3. **Predictor history semantics**: after an I frame the parser sets
   *both* history slots (previous and before-previous) to that frame, so
   the first P frame's straight-line time prediction is
   `2·I − I = I`. The encoder mirrors this exactly (`prev = prev2 = q`
   on every I frame).
4. The residuals must be computed on the **quantized integers**, not the
   floats — `quantize()` runs first, predictors second.
5. Header keys the Explorer actually consumes for display/scaling:
   `looptime` + `gyro_sync_denom` + `pid_process_denom` (loop rate in the
   footer and FFT sample rate), `gyro_scale:0x3f800000` (gyro already in
   deg/s), `motorOutput` (motor % scaling), `vbatref` + cell headers
   (battery readout), `motor_poles` (RPM-vs-frequency spectrum view),
   `rates_type`/`rc_rates`/`rates`/`rc_expo` (stick-overlay rate scaling;
   Actual rates store center/10 and max/10, expo×100), `rollPID` etc.
   (header info dialog), `debug_mode`/`fields_disabled_mask` (field
   presentation).

A real Betaflight 4.3 log for header reference lives in the
`DusKing1/PID-Evaluator` GitHub repo under `logs/`. When chasing a
viewer incompatibility, the productive procedure was:

1. Load a real log → works? Then the viewer is fine, our file is wrong.
2. Strip the real log's header down to our key set (python, keep data) →
   still works? Then header keys are sufficient; suspect frame data.
3. Read the actual parser: viewer bundle at
   `https://blackbox.betaflight.com/assets/index-*.js` (search for the
   error string, then for `.frame.P` / `getStats` / `parseHeader`), or
   the sources at `betaflight/blackbox-log-viewer` (`flightlog_parser.js`,
   `flightlog_index.js`, `flightlog.js`, `graph_config.js`).

## Implementation map

- `rust/src/blackbox.rs` — `BbFrame` (engine-native floats), `Blackbox`
  (session buffer), `quantize()` (float→int with the units above),
  `write_header`/`write_iframe`/`write_pframe`. Unit tests decode the
  stream back with a viewer-equivalent parser and assert exact equality.
- `rust/src/physics/realistic.rs` — `record_blackbox_frame()` at the end
  of `step()`, BF-order staging in `run_flight_controller()`, sessions in
  `arm()`/`disarm()` plus a catch in `step()` for crash disarms.
- `rust/src/pid.rs` — `PidTerms`/`last_terms()` expose P/I/D/FF per axis.
- `rust/src/lib.rs` — `export_blackbox(drone_id) -> Vec<u8>`.
- `frontend/src/main.js` — `downloadBlackbox()` on the L key.

## S frames — flight-mode strip

S (slow) frames let Blackbox Explorer render the mode strip showing when
ARM / ANGLE / HORIZON / AIRMODE are active.

### Header lines (must match `write_sframe` exactly)

```
H Field S name:flightModeFlags,stateFlags,failsafePhase,rxSignalReceived,rxFlightChannelsValid
H Field S signed:0,0,0,0,0
H Field S predictor:0,0,0,0,0
H Field S encoding:1,1,7,7,7
```

Encoding numbers sourced from Betaflight `blackbox.c` `blackboxSlowFields[]`:
`UNSIGNED_VB = 1`, `TAG2_3S32 = 7` (from `blackbox-tools/src/blackbox_fielddefs.h`).

### flightModeFlags bit positions (BF 4.3 / POST_3_3 after splices)

Confirmed against Explorer `src/flightlog_fielddefs.js` — the POST_3_3
array with RANGEFINDER/CAMTRIG/LEDMAX/LLIGHTS/GOV/GTUNE removed at 3.5,
then BARO/GPSHOME/GPSHOLD removed at 4.0 (no further removals at 4.3):

| Bit | Mode        | Set when |
|-----|-------------|----------|
| 0   | ARM         | always (blackbox only records while armed) |
| 1   | ANGLE       | `FlightMode::Angle` |
| 2   | HORIZON     | `FlightMode::Horizon` |
| 20  | AIRMODE     | `state.airmode == true` |

The helper `blackbox::flight_mode_flags(armed, angle, horizon, airmode)`
returns the packed `u32`.

### Emission timing

- **One S frame is emitted right after the first I frame** (session start).
- **A new S frame is emitted whenever the flag set changes** (mode switch,
  airmode toggle). It appears immediately after the I or P frame it follows.
- S frames do **not** participate in I/P predictor history — they are
  transparent to the `prev`/`prev2` history slots.
- The `decode_replay` function skips S frames; the test decoder also skips
  them.

### TAG2_3S32 encoding

The last three fields (`failsafePhase`, `rxSignalReceived`,
`rxFlightChannelsValid`) share a single TAG2_3S32 token. We write
`(0, 1, 1)` — no failsafe, RX signal present, channels valid. The encoder
(`write_tag2_3s32`) picks the smallest case that fits (case 0 = 2-bit,
case 1 = 4-bit, case 2 = 6-bit, case 3 = 8/16/24/32-bit per field,
matching the decoder in `blackbox-tools/src/decoders.c`).

## Planned on top of this (see ROADMAP)

- **Sound-tuning replay rig**: feed a recorded session back through
  `motor-audio.js` (RPM is already logged in `debug[0..3]`) with live
  synth-parameter sliders — A/B sound tweaks against an identical flight.
- **In-sim autotune**: consumes the Rust-side frame buffer directly
  (never needs the .bbl encoding).
