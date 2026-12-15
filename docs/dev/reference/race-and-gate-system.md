# Race, Gates, Splits, Countdown, and Ghosts

Subsystem: Race/lap engine + gate vocabulary (frontend + Rust)

## Coordinate frame

All positions are in the physics frame: x east, y north, z up (metres). This convention is shared by `race.js`, `world.rs`, and every piece of code in this subsystem. Gate forward / travel-through axis: `n = (sin(yaw), cos(yaw), 0)` for a flat (pitch=0) gate; `yaw_rad = 0` means the opening faces +y (north).

---

## Gate vocabulary

### Frontend: `gate-types.js`

Two scoring archetypes cover every obstacle in the course vocabulary:

- **FLY-THROUGH** (`SCORING.FLY_THROUGH`): has an opening; scored by passing through the gate plane+ring in the correct (forward) direction. All of `square`, `champ`, `round`, `hoop`, `whoop`, `whoop_hoop`, `tri`, `penta`, `hexa`, and `finish` are fly-through. They differ only in silhouette (`shape`) and size; the pass test is identical across all of them.
- **TURN MARKER** (`SCORING.TURN_MARKER`): a flag or pylon with no opening; scored by passing on the correct side (`side: 'left'|'right'`). Types: `flag`, `pylon` (alias of flag).

The `GATE_TYPES` map (gate-types.js:44) is the single authoritative type vocabulary. Orientation/elevation tags (`ground`, `tower`, `dive`, `launch`) are descriptive metadata on a fly-through gate and do not change scoring.

`DEFAULT_GATE_TYPE` is `'square'`. Any gate missing or carrying an unknown type falls back to square so pre-existing courses (no `type` field) score as before.

`normalizeGate(gate)` (gate-types.js:145) is the canonical loader normalizer: fills `type`, and for turn markers fills and normalizes `side`; strips `side` from fly-through gates. Every loader funnels through this.

Helper predicates: `isFlyThrough(gate)`, `isTurnMarker(gate)`, `gateShape(gate)` (render silhouette key).

### Gate normal / orientation (`gateNormal`, gate-types.js:129)

Full intrinsic yaw→pitch→roll Euler, same convention as the Rust `Gate::basis()`:

1. **yaw** (`yaw_rad`) — heading about world +z. Forward `f = (sin yaw, cos yaw, 0)`, local right `r = (cos yaw, -sin yaw, 0)`.
2. **pitch** (`pitch_rad`) — tilts the opening up(+)/down(-) about the gate's local right axis. +pitch lifts the normal toward +z (launch gate); -pitch dives it. Missing pitch_rad defaults to 0, preserving legacy yaw-only behavior identically.
3. **roll** (`roll_rad`) — banks about the forward axis. Roll does NOT move the crossing plane's normal (it only spins the ring silhouette within the plane), so it is absent from `gateNormal` and the Rust forward-pass test.

Returned as a unit vector `[x, y, z]`.

`leftVector(yaw_rad)` (gate-types.js:106) returns `[-cos(yaw), sin(yaw), 0]` — the pilot's left for a given heading. Used by turn-marker side scoring.

### Rust `Gate` struct (`world.rs:25`)

Fields: `center: DVec3`, `yaw_rad: f64`, `pitch_rad: f64` (default 0), `roll_rad: f64` (default 0), `radius_m: f64` (major radius, gate center to tube center), `tube_radius_m: f64` (minor radius, tube thickness).

`Gate::basis()` (world.rs:47) returns `(right, up, forward)` — the orthonormal gate frame. The ring lies in the plane spanned by `(right, up)`; `forward` is the opening normal. Implements the same yaw→pitch→roll sequence as the frontend's `gateNormal`. Used exclusively by `resolve_collisions`.

### Gate collision (`World::resolve_collisions`, world.rs:524)

Called every physics step with a drone modeled as a sphere of `drone_radius`. For each gate:

1. Decomposes the drone-to-gate-center offset into gate-frame coordinates `(a, b, axial)` using `basis()`.
2. Finds the closest point on the ring circle in the gate plane: projects `(a, b)` radially to `radius_m`.
3. Computes drone distance to that ring point; if within `tube_radius_m + drone_radius` there is a penetration.
4. Pushes the drone out along the normal, bounces the normal velocity component (restitution `GATE_RESTITUTION = 0.35`), scrubs tangential velocity (keep factor `GATE_TANGENTIAL_KEEP = 0.6`).
5. Normal impact speed > `GATE_CRASH_SPEED = 3.0 m/s` sets `crashed = true` — the caller disarms the flight controller.
6. God mode (`state.god_mode`): the bounce still resolves physically, but `crashed` is forced false and `state.crashed` is never set.

`World::set_gates(gates)` swaps the active gate list; called by the WASM layer when a custom race course is armed (or with an empty Vec to clear gate physics). The default track bakes 14 gates via `World::default_track()`.

#### Yaw convention in `default_track`

Each gate's opening is aimed at the next gate on the loop: `yaw_rad = atan2(Δeast, Δnorth)` (world.rs:493). The alternative `atan2(Δnorth, Δeast) - 90°` is the negation and mirrors every gate's opening off the racing line — that form must not be used.

---

## Race engine

### `RaceTracker` (`race.js:144`)

Pure class: no DOM, no WASM. Fed gate transforms once (`setGates`) and the drone's world position each frame (`update`). Derives sequential gate passes, maintains the lap clock, and records per-gate cumulative splits.

#### Gate-pass detection

**Critical invariant — position format**: `update(pos, nowMs, ruleset)` expects `pos` as a `[x, y, z]` array. Passing a `{x, y, z}` object produces NaN in the plane-distance test and silently breaks all detection. Drive a fresh tracker instance; the startup track default is the gates baked in Rust `world.rs` via `sim.get_gates()`.

**Fly-through gates** (`segmentCrossesGate`, race.js:65): for each frame, forms the segment `prev→cur`. A gate pass requires:
- The segment crossed the gate plane in the **forward direction only** (started on the `-axis` side, ended on the `+axis` side). Backward crossings (re-crossing a plane while looping back) are explicitly excluded — `dPrev < -PLANE_EPS && dCur >= 0`.
- The parametric intersection point is within `radius_m * (1 + RING_SLACK)` of the gate center, measured radially in the plane. `RING_SLACK = 0.15` (15% of radius), giving real-gate tube clipping some credit.
- `PLANE_EPS = 1e-6 m` guards against a segment grazing the plane (both endpoints within this distance are treated as not crossing).

**Turn markers** (`segmentRoundsMarker`, race.js:108): same forward-plane crossing test, but instead of an in-ring radial test:
- The crossing point must be within `MARKER_PASS_RADIUS_M = 12 m` of the marker center in the plane (the drone actually rounded it, not flew past in the far distance).
- The crossing point is projected onto `leftVector(yaw)` to determine which side. Returns `{ crossed: bool, correct: bool }`. Wrong side (`!correct`) sets `event.wrongSide = true` and makes no progress — the same gate remains the chased gate.

**Multi-gate credits per tick**: a lag spike, teleport, or fast pass through tightly-spaced gates can cross multiple planes in one tick. The `update` loop iterates up to `gateCount` times per frame, advancing `nextGate` for each gate credited in order. This prevents the tracker silently stalling forever when `_prevPos` has already passed the plane of a gate it was chasing.

#### Lap timer and splits

The lap clock starts when gate 0 is crossed for the first time (`lapStartMs = nowMs`; no split is recorded for gate 0 itself — it is the start line). Each subsequent gate pass pushes a **cumulative** millisecond value onto `this.splits`. The finish line is the last gate (`index === gateCount - 1`).

On finish:
- `lastLapMs`, `lastSplits`, `lapCount` are updated.
- `event.lapCompleted = true`, `event.lapMs` carries the total, `event.isBest = true` if a new best.
- `bestLapMs` is updated in-place; it persists across `reset()` calls (it is the standing record for the session).
- The tracker immediately arms the next lap: `lapStartMs = nowMs`, `nextGate = 1`.

`reset()` wipes `nextGate`, `lapStartMs`, `splits`, `lastLapMs`, `lapCount`, `_prevPos`, and `dnfReason`, but leaves `bestLapMs` intact.

#### DNF

`dnf()` sets `dnfReason = 'DNF — crashed'` and clears `lapStartMs`. After a DNF `update()` returns a no-op event for all subsequent frames. `isDnf` is the read-only check.

#### Best-lap persistence

`bestLapMs` is initialized from the `bestLapMs` constructor argument (milliseconds, or null). The caller (`course-store.js` / `race-hud.js`) handles loading from and saving to `localStorage`; the tracker itself only compares and updates.

#### Ruleset: `+5s` / missed gates

When `ruleset === '+5s'` is passed to `update()`: if the pilot is mid-lap with `nextGate < lastGate` and crosses the finish plane, the tracker auto-advances `nextGate` to the finish, sets `event.missedGates` with the count of skipped gates, and lets the normal finish logic run. The caller then calls `raceStart.applyMissedGatePenalty(event.missedGates)`. In `'strict'` mode (default) the pilot must backtrack; `RaceTracker` withholds lap credit until gates are passed in order.

#### Rewind target

`rewindTarget(BACK_M = 6)` (race.js:333) returns `{ position: [x, y, z], yaw_rad }` — a spawn pose `BACK_M` behind the last passed gate's plane on the approach side, with yaw aimed at the next gate. Returns `null` when no gate has been passed yet or when no gates are loaded. Does not mutate any tracker state. The caller (`main.js`) is responsible for Z-clamping to terrain/water + margin and zeroing the drone's velocity.

#### Snapshot

`snapshot(nowMs)` returns `{ gateCount, nextGate, running, currentMs, lastLapMs, bestLapMs, lapCount, splits, lastSplits, isDnf, dnfReason }`. `currentMs` is the live lap clock elapsed (0 if not running).

#### `advanceToFinish()`

Advances `nextGate` directly to the last gate, returning the number of skipped gates. Exists to support the `+5s` path when called externally; the `update()` loop calls this internally via the same inline logic.

#### Formatting

`formatLapTime(ms)` (race.js:408): formats milliseconds as `M:SS.mmm` (or `SS.mmm` under a minute). Returns `'--:--'` for null/non-finite input. Shared by the HUD and unit tests.

---

## Race modes and finish conditions

### `race-modes.js`

Four modes (`RaceMode`):

| Mode | Value | Finish condition |
|---|---|---|
| `TIME_TRIAL` | `'time_trial'` | Never auto-finishes; pilot ends manually |
| `N_LAPS` | `'n_laps'` | `lapCount >= laps` (default 3) |
| `GATE_RUSH` | `'gate_rush'` | `lapCount >= 1` (one full pass through all gates) |
| `ELIMINATION` | `'elimination'` | `lapCount >= 1`; pace-deficit DNF fires separately in `main.js` |

`createModeConfig(mode, opts)` builds the mode config `{ mode, laps, gateRushTarget, eliminationTarget }`. `RaceTracker` owns all timing; the mode config only describes the stopping condition.

`checkRaceFinish(snap, modeConfig)` inspects a `RaceTracker.snapshot()` and returns `null` (still racing) or `{ reason }` (done).

`checkRaceDnf(snap, crashed)` returns `{ reason }` when `crashed && snap.running`.

**GATE_RUSH note**: `RaceTracker.update` rolls `nextGate` to 1 (not 0) after a finish, so the old guard `nextGate === 0` could never be true on a multi-gate course and was a false green. The current code tests only `lapCount >= 1` (race-modes.js:117).

### Sector splits

`computeSectors(currentSplits, bestSplits)` (race-modes.js:186) converts cumulative split arrays to per-sector times and compares each sector against the reference lap. Sector 0 is start-to-gate-1; sector `i` is `splits[i] - splits[i-1]`. Returns `[{ sectorMs, deltaMs }]`.

`formatSplitDelta(deltaMs)` (race-modes.js:165) formats a signed delta as `'+0.123'`, `'-0.456'`, or `'±0.000'`.

---

## START sequence

### `RaceStart` (`race-start.js:77`)

Pure class. The game loop feeds it wall-clock ms + drone state each frame; it returns what the loop must enforce.

#### State machine

```
STAGING → (armNow) → ARMED → (random hold: 0.5–3 s) → TONE → (GO_FLASH_MS: 500 ms) → LIVE
```

- **STAGING**: drone teleported to pad, disarmed. Arm switch is ignored (`canArm()` returns false). The drone is placed `STAGING_BACK_M = 6 m` behind gate 0's plane facing the gate opening (`computeStartStagePose`, race-start.js:304).
- **ARMED**: pilot called `armNow(nowMs)`. Throttle capped to `ARM_THROTTLE_CAP = 0.15` (15%) — props spin at idle+, below hover. A randomized hold of `[HOLD_MIN_MS, HOLD_MAX_MS]` = `[500, 3000]` ms is picked; the GO tone fires after the hold. `pauseShift(dtMs)` slides the scheduled tone forward while the game is paused so pause time is not counted against the hold.
- **TONE**: GO flash, lasts `GO_FLASH_MS = 500 ms`. Throttle cap is lifted (`preTone` covers only STAGING and ARMED; during TONE `throttleCap()` returns 1.0).
- **LIVE**: track open; `throttleCap()` returns 1.0. Lap timing runs off the first gate-0 crossing in `RaceTracker`, not the tone instant.

`setActiveRaceStart(rs)` / `getActiveRaceStart()` (race-start.js:326) provide a module-level singleton so `flight-actions.js` and the input poll in `main.js` can query the active start sequence without circular imports.

#### Early-start detection (`checkEarlyStart`, race-start.js:184)

Called every pre-tone frame. Any of these is a jump-start:
- `altAbovePadM > LIFT_OFF_M` (0.30 m) — lifted off the pad.
- `throttle > ARM_THROTTLE_CAP + THROTTLE_VIOLATION_EPS` (0.02) — punched past the cap.
- `gateCrossed === true` — drifted/launched through a gate plane.

De-dup: one offense is logged per continuous lift-off/violation window. Settling back to the pad (`!violating`) re-arms detection so a distinct second jump counts as offense #2.

Penalties:
- First offense: `lapPenalty += EARLY_START_LAP_PENALTY` (1 lap deduction). Warning message set.
- Second offense: `dq = true`. The pilot cannot re-arm; `canArm()` returns false.

`takeWarning()` consumes and returns the one-shot HUD warning string.

#### Missed-gate penalties (`applyMissedGatePenalty`, race-start.js:229)

Called by the loop when `event.missedGates > 0` (the `+5s` ruleset). Adds `missedCount * MISSED_GATE_PENALTY_MS` (5000 ms per gate) to `timePenaltyMs`. Returns the total ms added.

`missedGateCount(expected, crossed, gateCount)` (race-start.js:280) computes how many sequential gates were skipped: `max(0, crossed - expected)`.

---

## Ghost system

### Pure core (`ghost.js`)

`poseFromState(state, time)` extracts `{ t, position:{x,y,z}, orientation:{x,y,z,w} }` from a sim drone-state. Returns null if fields are missing.

`newBuffer(startTime)` creates a recording array with `._t0` set to the start wall-clock (seconds) so `appendSample` can rebase all timestamps to t=0 relative.

`appendSample(samples, pose, minDt, maxSamples)` rate-limits recording to `SAMPLE_MIN_DT = 0.02 s` (50 Hz) and caps at `MAX_SAMPLES = 30000` entries (~10 minutes). First sample is always stored at t=0; subsequent samples are rebased against `samples._t0`. Returns true if stored.

`sampleAt(samples, t)` binary-searches for the segment containing relative time `t`, then linearly interpolates position and slerp-interpolates orientation. Clamps to endpoints outside the recorded span.

`slerp(a, b, t)` (ghost.js:100): quaternion SLERP with double-cover handling (negates `b` if `dot < 0`) and falls back to NLERP for nearly-parallel quats (`dot > 0.9995`).

`runDuration(samples)` — last sample's `t` (seconds, 0 for empty). `runDistance(samples)` — total Euclidean path length (metres).

`isBetterRun(candidate, best)` — longer travelled distance wins; ties break on duration. Used when deciding whether to update the stored best.

#### Decimation

`decimateRun(samples, maxSamples)` uniformly sub-samples a recording to `maxSamples` entries (default `LEADERBOARD_GHOST_MAX_SAMPLES = 600`) for leaderboard/sharing storage, always keeping first and last.

#### Storage: per-course v2

Storage key: `ghost_runs_v2:<courseName>`. V1 used a single global key; v2 keys by course name so each course has its own ghost. A one-time migration copies any v1 data under key `'default'` then deletes the v1 key.

`loadRuns(courseName, storage)` / `saveRuns(courseName, runs, storage)` handle `{ last, best }` pairs. Both accept an injectable `storage` for testing.

### `GhostController` (ghost.js:320)

Stateful shell driven by the game loop. Dependencies injected via `deps`: `{ renderer, getActiveDroneId, getDroneName }`.

**Recording**: `toggleRecording()` starts/stops. On stop, if `isBetterRun`, updates `lastSavedRuns.best` and persists both `last` and `best` to `localStorage`. If the buffer has fewer than 2 samples it is discarded.

**Playback**: `togglePlayback()` loads the best run (falling back to last), calls `renderer.addGhostDrone(srcId)` to spawn the translucent clone drone, and sets `playStartMs = performance.now()`.

**Frame drive**: `onActiveState(state, now)` feeds the recorder and — when playing — computes `t = (now - playStartMs) / 1000`, wraps by `runDuration` (looping), calls `sampleAt`, and calls `renderer.updateGhostPose(pose)`.

**Ghost replay is wall-clock time based, not gate-synchronized**. The ghost loops the recorded run duration continuously; it has no awareness of where the live pilot is on the course.

`setCourseName(name)` reloads the ghost runs for the new course and stops any in-progress playback.

`loadGhost(samples)` starts playback from an arbitrary samples array (e.g. from a leaderboard entry) — same flow as `togglePlayback` but bypasses the best/last storage lookup.

### Rival ghost (`RivalGhostController`, ghost.js:579)

Uses the renderer's **rival ghost slot** (`addRivalGhost` / `removeRivalGhost` / `updateRivalPose`) so it never clobbers the self-ghost (PB ghost used by P12 ghost-delta).

`loadRival(blobStr, expectedCourse)` decodes and validates a blob (must be v2, must match `expectedCourse` if provided), spawns the magenta ghost, and starts playback.

`onFrame(now)` drives the rival pose each frame; loops by `runDuration` (`t %= dur`).

#### Rival blob format (v2)

`exportRunBlob(samples, courseId)` decimates to 600 samples, compacts each pose from `{t, position:{x,y,z}, orientation:{x,y,z,w}}` to `{t, px,py,pz, ox,oy,oz,ow}`, then base64-encodes the JSON `{ v:2, courseId, dur, samples }`. Result is safe for clipboard/URL.

`importRivalBlob(blobStr, expectedCourse)` validates `v === 2`, `courseId` (non-empty string), `samples.length >= 2`, and field types on the first and last samples only (full scan would be expensive). Returns `{ samples, courseId, dur }` with poses expanded back to the full format, or null on any failure.

---

## Racing-line analyzer

### `racing-line.js`

Toggleable overlay (B4). Builds a smooth path through the gate sequence, estimates a speed profile, and produces a ribbon payload for `renderer.setRacingLine`.

All computation is in the physics frame; no THREE.js.

#### Spline (`buildSplinePath`, racing-line.js:74)

Centripetal Catmull-Rom spline (`alpha = 0.5`) through gate centers. The centripetal parameterization avoids the cusps/overshoot of uniform Catmull-Rom on unevenly-spaced gates. The loop is closed: wrap indices `(i-1+n)%n` and `(i+2)%n` so the last gate connects back to the first. Default 16 samples per gate-to-gate segment.

#### Curvature (`curvatureProfile`, racing-line.js:101)

Menger curvature at each polyline point: `kappa = 4 * area / (|ab| * |bc| * |ca|)` using the triangle formed by each point and its two neighbours. Returns a `Float64Array`. Zero on a straight line, large in a tight turn.

#### Drone limits (`droneLimits`, racing-line.js:143)

Extracts physically-grounded limits from the drone config:
- `massKg` from `total_mass_g` or `frame.weight_g` (fallback 500 g).
- `thrustN` from `sum(motors[].max_thrust)`.
- Horizontal accel budget: `sqrt(TW^2 - 1) * g` (friction-circle radius for a multirotor that tilts to translate); clamped to `>= 2 m/s^2`.
- `vMax` from drag-limited terminal speed `sqrt(2 * m * aHoriz / (rho * Cd * area))`; clamped to 5–90 m/s.

Returns `{ massKg, thrustN, tw, aLat, aAccel, aBrake, vMax }`.

#### Speed profile (`speedProfile`, racing-line.js:184)

Classic three-step method on the closed loop:
1. Cornering cap: `v_i = min(vMax, sqrt(aLat / kappa_i))`.
2. Backward pass: limit braking into each point; run twice so the seam converges.
3. Forward pass: limit acceleration out of each point; run twice.

Returns `{ speed: Float64Array, segLen: Float64Array }`.

#### Color encoding (`colorProfile`, racing-line.js:237)

Mode `'accel'` (default): colors by longitudinal acceleration implied by the speed profile. Normalized to `[-1, +1]` by `aBrake` / `aAccel`. Mapped blue (braking) → white (coasting) → red (accelerating). A pilot reads brake zones blue, drive-out red.

Mode `'speed'`: colors by absolute speed (blue → red, no white midpoint).

Returns `Float32Array` of length `n * 3` (r,g,b per point).

#### Public entry point (`computeRacingLine`, racing-line.js:302)

Takes `gates` (array of `{ center:[x,y,z], ... }`) and `config` (drone config). Returns `{ positions: Float32Array, colors: Float32Array, speed, kappa, segLen, limits, count }` or `null` if fewer than 2 gates. The flat `positions` and `colors` arrays are what `renderer.setRacingLine` consumes directly.

#### Optimal lap estimate (`computeOptimalLapMs`, racing-line.js:335)

Integrates the speed profile: `sum(segLen_i / vAvg_i) * 1000`. Returns milliseconds. Lower bound consistent with the friction-circle model.

#### Coach ghost pose (`coachPoseAt`, racing-line.js:361)

Given a `line` from `computeRacingLine` and elapsed time `t` (seconds), returns `{ position:{x,y,z}, orientation:{x,y,z,w} }` interpolated along the optimal line at the friction-circle speed profile. Orientation is a pure yaw quaternion derived from the XY tangent: `angle = atan2(tx, ty)`, `q = (0, 0, sin(angle/2), cos(angle/2))`. A cumulative time table (`line._cumTime`) is built on first call and memoized on the line object. `t` wraps by lap duration automatically.

---

## Pursuit/elimination pace logic

`RaceMode.ELIMINATION` reuses single-pass (GATE_RUSH) semantics from `race-modes.js`: `eliminationTarget = 1`, finish condition is `lapCount >= 1`. The pace-deficit DNF logic is **not** in `race-modes.js`; it lives in `main.js` as `checkPursuitElimination` (FEAT-5). That function reads the tracker's per-gate splits against a pace reference and calls `tracker.dnf()` if the pilot falls behind by `ELIM_MARGIN_MS` at any gate.

---

## Course picker handoff

The course picker (frontend UI) selects a course and calls `sim.set_gates(gates)` (WASM) to install the physical gate colliders into Rust's `World`. Simultaneously it feeds the same gate array to `RaceTracker.setGates(gates)` for scoring and to `computeRacingLine(gates, config)` for the ribbon overlay. The two consumers must be kept in sync: if `set_gates` is called without updating `RaceTracker`, gate detection breaks; if `RaceTracker.setGates` is called without `set_gates`, gates score without physical collision. `GhostController.setCourseName(name)` is called alongside to switch the ghost storage bucket to the new course.
