# Blackbox Format & Recorder

Developer reference for the `.bbl` encoding contract. For the user-facing
download workflow and viewer usage see `docs/guide/blackbox-and-filters.md`
(cross-link target; the guide doc may not exist yet). For the headless physics
harness see the headless-harness section in the root README.

## Frame format (I/P/S frames) and field encoding

### Alternating I/P scheme

The encoder emits frames alternating between I (intra/absolute) and P
(inter/predicted), declared in the header as `I interval:2` / `P interval:1/1`.

- **I frame** marker byte `b'I'` — all 35 fields written as absolute integers.
  Unsigned fields use unsigned variable-byte (UVB); signed fields use signed
  variable-byte (SVB).
- **P frame** marker byte `b'P'` — predictors applied, residuals written as SVB.
  `loopIteration` uses predictor INC with null encoding (zero bytes on the
  wire). `time` uses straight-line predictor. All other fields use
  previous-value predictor.
- **S frame** marker byte `b'S'` — slow frame carrying flight-mode flags.
  Does not participate in I/P predictor history.
- **Trailer**: `E\xff` + `End of log\0`.

### Variable-byte encodings

- **UVB (unsigned VB)**: 7 bits per byte, high bit = continuation. This is
  encoding `1` in the header.
- **SVB (signed VB)**: zigzag-encode (`(v << 1) ^ (v >> 31)`) then UVB. This
  is encoding `0` in the header.
- **Null encoding**: encoding `9` — zero bytes emitted (used only for
  `loopIteration` in P frames with predictor INC).
- **TAG2_3S32**: encoding `7` — packs three signed 32-bit values into a compact
  multi-byte word with a 2-bit case selector in the high bits of the lead byte:
  - Case `0b00`: all three values fit in 2-bit signed (-2..1); 1 byte total.
  - Case `0b01`: all three fit in 4-bit signed (-8..7); 2 bytes total.
  - Case `0b10`: all three fit in 6-bit signed (-32..31); 3 bytes total.
  - Case `0b11`: variable 8/16/24/32-bit per field; lead byte encodes size of
    each field. Reference: `blackbox-tools/src/decoders.c`
    `streamReadTag2_3S32`.

### Predictor history semantics

After every I frame both history slots (`prev` and `prev2`) are set to that
frame's quantized values (`prev = prev2 = q`). The first P frame's
straight-line time prediction therefore evaluates to `2·I − I = I`, matching
the Explorer's parser behavior. The encoder mirrors this exactly.

Residuals are computed on the **quantized integers**, not the source floats:
`quantize()` runs first, then predictors.

## Header & field definitions

### Field table (all 35 fields, in FIELDS order)

| # | Name | Signed | I encoding | P predictor | Units in file |
|---|------|--------|------------|-------------|---------------|
| 0 | `loopIteration` | no | UVB (1) | INC (6) / null (9) | count |
| 1 | `time` | no | UVB (1) | straight-line (2) / SVB (0) | µs |
| 2-4 | `axisP[0..2]` | yes | SVB (0) | previous (1) | mix × 1000 |
| 5-7 | `axisI[0..2]` | yes | SVB (0) | previous (1) | mix × 1000 |
| 8-10 | `axisD[0..2]` | yes | SVB (0) | previous (1) | mix × 1000 |
| 11-13 | `axisF[0..2]` | yes | SVB (0) | previous (1) | mix × 1000 |
| 14-16 | `rcCommand[0..2]` | yes | SVB (0) | previous (1) | stick × 500 |
| 17 | `rcCommand[3]` | no | UVB (1) | previous (1) | throttle 1000–2000 |
| 18-20 | `setpoint[0..2]` | yes | SVB (0) | previous (1) | deg/s |
| 21 | `setpoint[3]` | no | UVB (1) | previous (1) | throttle × 1000 |
| 22 | `vbatLatest` | no | UVB (1) | previous (1) | centivolts (V × 100) |
| 23 | `amperageLatest` | yes | SVB (0) | previous (1) | centiamps (A × 100) |
| 24-26 | `gyroADC[0..2]` | yes | SVB (0) | previous (1) | deg/s |
| 27-30 | `motor[0..3]` | no | UVB (1) | previous (1) | 0–2047 |
| 31-34 | `debug[0..3]` | yes | SVB (0) | previous (1) | RPM |

`debug[0..3]` carries motor RPM — this is a sim extension; it does not match
any standard Betaflight debug mode.

### Axis order and sign conventions

Betaflight ordering: `[0]`=roll (right +), `[1]`=pitch (nose up +), `[2]`=yaw
(right +). The physics body frame uses x=right/pitch axis, y=forward/roll axis,
z=up/yaw axis. Mapping applied in `realistic.rs` when staging `bb_gyro`,
`bb_setpoint`, `bb_rc`: roll=`+y`, pitch=`+x`, yaw=`−z`. RC pitch is negated
(`rc pitch = −stick`) because forward stick is negative in BF logs.

### Quantization

Float-to-integer conversion (`quantize()` in `rust/src/blackbox.rs`):

- `loopIteration`: frame index, integer pass-through.
- `time`: `time_s * 1e6` → µs.
- `axisP/I/D/F[0..2]`: `value * 1000.0` (mix units × 1000).
- `rcCommand[0..2]`: `stick * 500.0` (roll/pitch/yaw in -1..1 range).
- `rcCommand[3]`: `1000.0 + throttle.clamp(0,1) * 1000.0` → 1000–2000.
- `setpoint[0..2]`: deg/s, round-to-integer.
- `setpoint[3]`: `throttle.clamp(0,1) * 1000.0`.
- `vbatLatest`: `vbat_v * 100.0` — **centivolts, not raw ADC**. The header
  declares `vbat_scale:110` (real BF meaning), but this encoder stores
  centivolts directly. The sim's own `decode_replay` reads it back as `/100`
  so the round-trip is exact. An external viewer using the BF ADC formula will
  mis-scale the voltage reading. This is a deliberate self-consistency trade-off.
- `amperageLatest`: `amperage_a * 100.0` — centiamps.
- `gyroADC[0..2]`: deg/s, round-to-integer (gyro_scale header `0x3f800000`
  = float 1.0 tells the Explorer the values are already in deg/s).
- `motor[0..3]`: `duty.clamp(0,1) * 2047.0` → 0–2047.
- `debug[0..3]`: RPM, round-to-integer.

### Header keys the Explorer consumes

Key header lines and their purpose:

| Header key | Value / example | Explorer use |
|---|---|---|
| `looptime` | `1000` | Loop rate display; FFT sample rate |
| `gyro_sync_denom` | `1` | Loop rate derivation |
| `pid_process_denom` | `1` | Loop rate derivation |
| `gyro_scale` | `0x3f800000` | Gyro already in deg/s (scale = 1.0) |
| `motorOutput` | `0,2047` | Motor % scaling |
| `vbatref` | `cells * 420` | Battery cell count readout |
| `motor_poles` | `12` | RPM-vs-frequency spectrum view |
| `rates_type` | BF curve id | Rate curve selector |
| `rc_rates` | roll,pitch,yaw | Stick overlay rate scaling |
| `rates` | roll,pitch,yaw | Super-rate |
| `rc_expo` | roll,pitch,yaw | Expo |
| `rollPID` / `pitchPID` / `yawPID` | `P,I,D` | Header info dialog |
| `ff_weight` | roll,pitch,yaw | Feed-forward display |
| `debug_mode` | `0` | Field presentation |
| `fields_disabled_mask` | `0` | Field presentation |
| `I interval` | `2` | Intra-frame cadence |
| `P interval` | `1/1` | Inter-frame cadence |
| `Field I name/signed/predictor/encoding` | (see above) | I-frame field layout |
| `Field P predictor/encoding` | (see above) | P-frame predictor layout |
| `Field S name/signed/predictor/encoding` | (see below) | S-frame field layout |

Rate values are stored as raw Betaflight integers from the drone JSON; no
conversion is applied. `rates_type` is read from `fc.rates.roll.curve.bf_id()`.

## S-frame flight-mode strip, quantization

S frames enable the mode strip in Blackbox Explorer showing ARM / ANGLE /
HORIZON / AIRMODE active intervals.

### S-frame header declarations

```
H Field S name:flightModeFlags,stateFlags,failsafePhase,rxSignalReceived,rxFlightChannelsValid
H Field S signed:0,0,0,0,0
H Field S predictor:0,0,0,0,0
H Field S encoding:1,1,7,7,7
```

Encodings sourced from Betaflight `blackbox.c` `blackboxSlowFields[]`:
`UNSIGNED_VB = 1`, `TAG2_3S32 = 7` (from `blackbox-tools/src/blackbox_fielddefs.h`).
These header lines must match `write_sframe()` exactly.

### `flightModeFlags` bit positions

Confirmed against Explorer `src/flightlog_fielddefs.js` — the POST_3_3 array
as trimmed for BF ≥4.3 (RANGEFINDER/CAMTRIG/LEDMAX/LLIGHTS/GOV/GTUNE removed
at 3.5; BARO/GPSHOME/GPSHOLD removed at 4.0):

| Bit | Mode | Set when |
|-----|------|----------|
| 0 | ARM | always (recording only runs while armed) |
| 1 | ANGLE | `FlightMode::Angle` |
| 2 | HORIZON | `FlightMode::Horizon` |
| 20 | AIRMODE | `state.airmode == true` |

Helper: `blackbox::flight_mode_flags(armed, angle, horizon, airmode) -> u32`.

`stateFlags` is always written as `0` (unused in the sim).
The trailing three fields (`failsafePhase=0`, `rxSignalReceived=1`,
`rxFlightChannelsValid=1`) are packed together into one TAG2_3S32 token,
meaning no failsafe and a healthy RX link.

### S-frame emission timing

- One S frame is emitted right after the **first I frame** (session start).
- A new S frame is emitted after the next I or P frame **whenever
  `flight_mode_flags` changes** (mode switch, airmode toggle).
- S frames do **not** participate in I/P predictor history (`prev`/`prev2`
  slots are not touched).
- `decode_replay` consumes S frames (skipping the UVB fields and the TAG2_3S32
  token) without adding them to the row vectors.

## Betaflight Blackbox Explorer compatibility findings

Verified end-to-end against Blackbox Explorer v2025.12.1. These took a
debugging session each — do not regress.

**1. `Field P predictor` / `Field P encoding` header lines are mandatory.**
P field names and count are copied from I, but the Explorer's `parseHeader`
requires the explicit P predictor and encoding lines. Without them it throws
"missing required definitions for P frames" and rejects the entire file ("No
logs in this file could be parsed successfully").

**2. At least one actual P frame must exist.** The Explorer's `getStats()`
reads `stats.frame.P.field` unconditionally. A log with only I frames parses
but the analyser throws `Cannot read properties of undefined (reading 'field')`,
which aborts the grapher constructor (`…resize is not a function`), producing a
black canvas with empty default graphs. This is why the encoder uses alternating
I/P rather than the simpler all-I scheme.

**3. Predictor history after an I frame.** The Explorer sets both history slots
(previous and before-previous) to the I frame's values, so the first P frame's
straight-line time prediction evaluates to `2·I − I = I`. The encoder mirrors
this exactly: `prev = prev2 = q` on every I frame write.

**4. Residuals must be computed on quantized integers.** `quantize()` runs
before predictor arithmetic. Computing predictors on floats and then quantizing
produces different residuals and breaks the decode.

**5. `vbatLatest` scaling differs from real Betaflight logs.** The encoder
stores centivolts (`vbat_v * 100`) while real BF logs store raw ADC counts
scaled by the header `vbat_scale:110` field. The Explorer will mis-scale
the voltage display. This is intentional; the sim's `decode_replay` is
self-consistent.

### Debugging procedure

When chasing a viewer incompatibility:

1. Load a real BF log in the Explorer — if it works, the viewer is fine; the
   generated file is wrong.
2. Strip the real log's header down to the sim's key set (keep the data block)
   — if it still works, headers are sufficient; suspect frame data.
3. Read the actual parser: viewer bundle at
   `https://blackbox.betaflight.com/assets/index-*.js` (search for the error
   string, then for `.frame.P` / `getStats` / `parseHeader`), or the sources
   at `betaflight/blackbox-log-viewer` (`flightlog_parser.js`,
   `flightlog_index.js`, `flightlog.js`, `graph_config.js`).

A real Betaflight 4.3 log for header reference lives in the `DusKing1/PID-Evaluator`
GitHub repo under `logs/`.

## Headless CLI export (`.bbl`) and `autotune --bbl`

The `autotune` binary (`rust/src/bin/autotune.rs`) uses the same encoder as the
browser: it calls `tuner::fly_for_blackbox(&tuned_cfg, wind)` which runs the
native physics loop and returns `Vec<u8>` from `Blackbox::export()`.

### Usage

```
cargo run --bin autotune -- <drone.json> [options]
```

Relevant options for `.bbl` output:

| Flag | Description |
|------|-------------|
| `--bbl PATH` | Write a `.bbl` for the **tuned** config. For `--all-profiles`, `PATH` is a stem and the output is `PATH.<profile>.bbl`. |
| `--profile NAME` | Objective feel-profile: `balanced` \| `racy` \| `smooth` (default `balanced`) |
| `--all-profiles` | Tune all three profiles; with `--bbl` writes three files |
| `--wind` | Fly in steady breeze + light turbulence |
| `--out PATH` | Write tuned PIDs JSON (separate from `.bbl`) |
| `--quiet` | Suppress human-readable report |

The `--bbl` flow: after the optimizer converges, the tuned `DroneConfig` is
flown through one deterministic step-response program and the resulting blackbox
session is written as a `.bbl` directly from the native Rust core — no browser
or WASM involved, and no quantization difference from the in-browser export.

### In-browser export

- **Key**: `L` triggers `downloadBlackbox()` in `frontend/src/flight-actions.js`.
- **WASM API**: `window.fpvSim.export_blackbox(droneId)` (returns `Uint8Array`).
  Exposed from `rust/src/lib.rs` → `export_blackbox(drone_id) -> Result<Vec<u8>, JsError>`.
- **File name**: `fpvsim_<drone>_<timestamp>.bbl`.
- Only the **latest** session is kept in the buffer; re-arming wipes it.
- Cap: 360,000 frames (~6 minutes at 1 kHz / ~2.4 MB/min). When the cap hits,
  the header includes `H Sim note:log truncated at frame cap`.

### In-sim autotune (no `.bbl` round-trip)

The in-sim autotune analyzer (`src/analysis.rs`) consumes `Blackbox::frames()`
directly — the raw `BbFrame` buffer in engine-native units. No `.bbl` encoding
or decoding is needed, and no quantization loss is introduced.

## Implementation map

| File | Role |
|------|------|
| `rust/src/blackbox.rs` | `BbFrame`, `Blackbox`, `quantize()`, `write_header/iframe/pframe/sframe`, `flight_mode_flags()`, `decode_replay()`, unit tests |
| `rust/src/bin/autotune.rs` | `--bbl` CLI flag; calls `tuner::fly_for_blackbox` |
| `rust/src/physics/realistic.rs` | `record_blackbox_frame()` called in `step()` after `update_power_train` (before physics integration); BF-order staging in `run_flight_controller()`; session lifecycle in `arm()`/`disarm()` |
| `rust/src/pid.rs` | `PidTerms` / `last_terms()` expose P/I/D/FF per axis |
| `rust/src/lib.rs` | `export_blackbox(drone_id) -> Result<Vec<u8>, JsError>` (WASM binding) |
| `frontend/src/flight-actions.js` | `downloadBlackbox()` on L key |
