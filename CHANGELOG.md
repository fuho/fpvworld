# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Release headers carry a date and time (`YYYY-MM-DD HH:MM`, local) from 0.5.0
onward, so the gap between releases reads as project velocity.

## [Unreleased]

Reserved for the next autonomous feature loop (CEO/CTO autopilot — see
`docs/auto-loop/`). Features land here per wave as they merge to `dev`.

### Added

- **Dev-loop tooling** (`scripts/`): `gate.sh` runs the whole green-gate as one
  command (auto-detects Rust changes → adds full `cargo test` + WASM rebuild;
  `--full`/`--quick`/`--no-e2e` flags); `watch.sh` + npm `test:watch`/`watch`
  give tight inner-loop feedback; `npm run gate`/`gate:quick` expose the gate
  from `frontend/`. See `scripts/README.md`.
- **WASM-staleness pre-commit guard** (`scripts/check-wasm-fresh.sh`, installed
  via `scripts/install-hooks.sh`): blocks committing Rust production code without
  a rebuilt `rust/pkg/` (the frontend sees physics only through `pkg/`), while
  auto-allowing test-only Rust edits. Leaves the Git LFS hooks untouched.
- **Autotune Betaflight `.bbl` export** (`autotune --bbl PATH`): flies the tuned
  config (roll→pitch→yaw on one continuous armed flight) and writes a Betaflight
  blackbox log openable in Blackbox Explorer — the last gap in the headless
  harness now that the codec is wired to the CLI. `--all-profiles` writes
  `PATH.<profile>.bbl`.
- **Documentation tree overhaul** (`docs/`): audience-split structure —
  `docs/guide/` (player guides), `docs/dev/` + `docs/dev/reference/` (13 new
  code-reference docs for previously under-documented subsystems: FC loop/mixer/
  ESC, IMU/filter/noise chain, aerodynamics/contact, WASM↔JS bridge, renderer/
  camera, race/gate, map editor, autotune, audio, FPV video-link, replay/spectral,
  drone builder, input mapping), `docs/research/` (spec + audio dossiers), each
  with its own index, plus a new `CONTRIBUTING.md`.

### Changed

- **Docs reorganized + verified**: relocated all prose docs into the new tree and
  **archived 62 superseded specs, run-logs and retros** into `docs/history/` cold
  storage (pure `git mv` — no content lost). Adversarially fact-checked all 34
  docs against the source and corrected stale/invented claims (recomputed every
  drone TWR from JSON, real Rust/WASM signatures, swapped module tables, off-by-one
  line refs, missing index entries).

### Fixed

- **README staleness**: `Y` is a predicted-trajectory toggle (not a "cycle
  horizon" control); only nine of eleven drones spawn at startup (`MAX_DRONES = 9`,
  the boot loop skips the rest); added the missing `C` (fix-drone) hotkey;
  corrected the camera list to four modes; repointed all documentation links.

### Removed

- **Root duplicate docs consolidated into `docs/`**: deleted `DRONES.md`,
  `AUDIO_REFERENCES.md`, `BETAFLIGHT_ALIGNMENT.md` (→ `docs/research/` + `docs/dev/`),
  `BLACKBOX.md` (→ `docs/dev/blackbox-format.md`, a strict superset), and `TESTING.md`
  (→ `docs/dev/dev-loop-and-testing.md`). All live code/doc references repointed;
  the repo root now holds only `README`, `CHANGELOG`, `ROADMAP`, `CONTRIBUTING`.

## [0.10.0] - 2026-06-19 14:47

Race overhaul + cinewhoop vibration fix (autonomous run, 2026-06-19). Owner
punch list B1–B6 plus the #1-pain vibration fix, shipped to `dev`, each unit
individually gated (vitest green at every merge, builds clean) and the whole
overhaul browser-smoke-tested end-to-end (0 bugs), then adversarially bug-hunted
with 4 real gameplay bugs found and fixed. **Flight-feel change pending owner
flight-test** (see Changed → gyro delay).

### Added

- **Race start sequence (B1)** (`race-start.js`): `RaceStart` state machine
  Staging → Armed → RandomHold(0.5–3 s) → StartTone → Live. Teleport-to-pad,
  arm-lock that genuinely blocks takeoff before the tone (15 % throttle cap,
  enforced at the input poll + verified against the Rust motor-gating path),
  jump-start detection (lift-off / throttle-punch / gate-cross) with a 1st-offense
  −1-lap warning and 2nd-offense DQ, DRL-style countdown HUD.
- **Race course visualization (B2)** (`race-course-viz.js`): floating gate
  numbers, next-gate highlight, directional path arrow, per-gate accent color.
  Toggle `-` (also Race-menu + TX-mappable as `courseViz`).
- **Optimal racing line (B4)** (`racing-line.js`): centripetal Catmull-Rom line
  through the gate sequence, Menger-curvature speed profile from per-drone
  friction-circle limits (two-pass brake/accel), blue→white→red brake/hold/accel
  coloring. Reuses the prediction-ribbon renderer. Toggle `=`.
- **Tiny race course (B5)** (`course-scale.js`): global 0.25× course scale on
  spacing/extent with a micro gate-opening clamp (~0.40 m) so whoop gates stay
  flyable; "Whoop Bowl" bundled challenge (advisory star for whoop-class drones).
- **Gate shapes + turn markers (B3)** (`gate-types.js`, `gate-mesh-factory.js`):
  gates carry a scored `type`/`side`/`tag`. Two archetypes — fly-through
  (square/round/hoop/shaped/finish, plane-crossing) and turn marker (flag/pylon,
  scored by rounding the correct side; wrong side = no credit + "WRONG SIDE"
  banner). Backward-compatible (typeless gate → square). "Flag Chicane" example.
- **Iconic tracks (B6)** (`bundled-challenges/`): MultiGP UTT (5 gates + 5 flags,
  the "standard candle"), Allianz Stadium, BMW Welt Showroom, Gates of Hell.
- **DRL LED gate aesthetics**: emissive glowing gate frames + flag panels,
  per-track theme color, white-hot double-bright checkered hero finish gate;
  bloom-safe via the existing post-FX pipeline.
- **Diagnostics & docs**: `rust/examples/vibe_trace.rs` (native limit-cycle
  harness: per-drone gyro RMS, dominant frequency, motor saturation, current,
  roll-step rise/overshoot; `FPV_GYRO_LPF_HZ` env sweep). Research docs
  `docs/research/race-design.md` and `docs/research/cinewhoop-vibration.md`.

### Changed

- **Cinewhoop vibration fix (owner's #1 pain) — GLOBAL FEEL CHANGE, NEEDS
  FLIGHT-TEST** (`rust/src/imu.rs`): gyro transport delay 2 → 1 sample (1 ms,
  also more realistic for a 1 kHz loop). Root cause (two independent agents
  converged): the 2-sample delay added ~25–40° of phase lag where low-inertia
  high-authority cinewhoops close their rate loop, tipping them into a
  motor-railing limit cycle (the 75 A "crazy current" was motors railing 0↔1).
  Verified on the harness: cinelog35_v2 hover 75 A / 31 % sat / 120 °/s →
  4 A / 0 % / clean; nazgul5_v3 unchanged. Side effect: removing the cycle
  unlocks true full-throttle performance fleet-wide (some drones' top RPM ~2×,
  climb 2–3×; values now near kv-limited max). WASM `rust/pkg` rebuilt so the
  app gets it. A global gyro LPF was tried and **rejected** (adds lag → worse).
- **Drone tunes**: `cinelog35_v2` pitch PID symmetrized to match roll (was a bad
  asymmetric import); `toothpick_3in` yaw P 140 → 60 (was ~3× too hot for a 3").

### Fixed

- **Lap permanently stalls when one tick crosses two gate planes** (`race.js`,
  M1, critical): a lag spike / fast pass / teleport crossing gate N and N+1 in
  one frame credited only N, then `_prevPos` was past N+1 whose forward-crossing
  test could never fire again. `update()` now loops the crossing test over the
  segment, crediting each gate in order, bounded to one lap.
- **2nd-offense DQ was structurally unreachable** (`race-start.js`, M2): the
  per-window de-dup flag only cleared on re-stage. Now clears when the drone
  settles back below lift-off, so a distinct second jump-start reaches DQ.
- **Race-start DQ/arm-lock leaked into free-fly** (`main.js`, M3): the active
  `RaceStart` singleton was never cleared, so a DQ'd heat blocked arming in all
  later free-fly. Cleared on race finish / DNF dismissal.
- **Pausing during the start sequence desynced the countdown** (`main.js`,
  `race-start.js`, M4): the wall-clock random hold expired during a pause (GO
  tone fired while frozen on the pad). The schedule is now frozen while paused;
  early-start detection suspended while paused.
- **`node_modules` symlink accidentally tracked** (`.gitignore`): a worktree's
  `node_modules` symlink got committed and clobbered the root install; untracked
  and `.gitignore` hardened (slash-less `node_modules`).

## [0.9.0] - 2026-06-18 15:00

Autonomous code-health loop — 55 units across waves 1–8 (2026-06-18).
Bug fixes, performance wins, module decomposition, UX polish, and test coverage
improvements. Waves 1–7: no Rust changes. Wave 8: groundH terrain sampling ported
to Rust (`WasmSimulation::sample_height`, ~2–5× world-build speedup); dead
`ANGULAR_DAMPING_TIME_CONSTANT` constant removed. All units individually gated:
vitest green (baseline 2014→2609 tests), build ok, e2e smoke pass on each
integration tip.

### Fixed

- **`_recorder` null deref on export click** (`replay-panel.js`): opening the
  replay panel before any flight and clicking Export threw a TypeError. Guard
  added; `_onExportClick` extracted as a named export for testability.
- **Leaderboard stale in course picker**: `_updateGhostBtnVisibility` closed
  over `board2` loaded once at render time — a PB saved after the picker opened
  (race finish while picker was visible) left ghost buttons hidden. Now reloads
  `loadLeaderboard()` fresh on each call.
- **Race HUD sector content blanked every 66 ms** (`race-hud.js`): `updateRaceHud`
  rebuilt the whole `node.innerHTML` every tick, destroying `#race-hud-sectors`
  content that `updateSectorHud` had written. Replaced with stable cached child
  elements mutated in place; sector readout is now continuous.
- **Ghost rate-limiter bypassed on deserialized buffers** (`ghost.js`): `appendSample`
  read bare `samples._t0`; a plain array (sliced / leaderboard ghost) lacked the
  non-enumerable `_t0`, making `base` NaN and every sample append throttle-exempt.
  Guard: default `t0` to 0 when not a number.
- **Course load errors silently swallowed** (`course-picker.js`): `#cp-start`
  click-handler queried `#cp-error`, but the error element was appended *after*
  the listener was wired in `_renderMyCourses`, so `querySelector` returned null
  on mid-click re-renders and errors disappeared. Moved the append above the
  listener wiring.
- **Replay blob download empty on Firefox** (`replay-panel.js`): Firefox revokes
  blob object URLs synchronously after `a.click()`, before the download starts.
  Wrapped `URL.revokeObjectURL` in `setTimeout(…, 1000)`; `_download` extracted
  as a named export for testability.
- **SPV chase-camera allocated per frame** (`renderer.js` / `spv-camera-helpers.js`):
  `updateSpvCamera` created new `THREE.Quaternion` and `THREE.Vector3` instances
  each call on the per-frame rAF path. Reused pre-allocated scratch.
- **`resample()` division by zero on coincident waypoints** (`world-layout-helpers.js`):
  two waypoints at the same position produced `segLen = 0`, causing an infinite
  `while(walked < segLen)` loop and NaN ribbon/dash geometry. Guard skips
  zero-length segments.
- **Replay scrubber null deref** (`replay-panel.js`): scrubber `input` handler
  called `_recorder.getDuration()` without guarding `_recorder` (inconsistent
  with the adjacent guarded branch). Extracted `scrubValueToTime(value, recorder)`
  pure helper that returns 0 when recorder is absent.
- **Personal best silently discarded in course picker** (`course-picker.js`):
  `_pb = getPersonalBest(…)` result was unused in the challenge row HTML.
  Renamed to `pb`, wired into a new `_buildPbLine(pb, tiers)` pure helper that
  renders the medal glyph and formatted time.
- **Training tip cycling stuck at first tip** (`training.js`): `_buildOverlay`
  hardcoded `tips[0]`; tips never rotated. Replaced with exported `cycleTips()`
  helper; `_destroyOverlay` now calls the returned cleanup function instead of
  `clearInterval` (cycleTips returns a cleanup fn, not an interval id — silent
  correctness catch).
- **Course picker PB silent discard** (`course-picker.js`): personal-best result
  was assigned to `_pb` and never rendered in challenge rows. Now rendered with
  medal glyph via `_buildPbLine`.
- **Prop-geometry cache permanently rejected** (`renderer.js`): `_loadPropGeometry`
  cached a rejected Promise permanently; a transient load failure permanently
  blocked that prop shape. Added `.catch()` to evict on failure so the next
  `addDrone` call retries.
- **Training tip drill cycling** (`training.js`): tips array index was always 0;
  setInterval cycle logic re-implemented inline when `cycleTips` already existed.
  Consolidated.
- **`activeState` position/velocity deref on pre-arm / mid-crash frames**
  (`main.js`): race, drill, hover-init, and Doppler paths derefed `.position` /
  `.linear_velocity` on `activeState` without null-checking the fields — a
  game-loop crash on the first frame before arm or mid-crash. Race/drill now
  skip the frame; hover and Doppler guarded.
- **FLYBY_DOPPLER_DRAMA wired to wrong arg** (`main.js`): the documented ~2.4×
  flyby Doppler exaggeration was passed as `dopplerFactor`'s 4th argument
  (listener velocity) instead of the 5th (exaggeration), silently stuck at 1.
  Fixed; flybys now pitch-shift ~2.4× more dramatically as designed.
- **`localStorage` unguarded at module init** (`filterlab.js`, `audiolab.js`):
  accessing `localStorage` at module top level crashes the page in private-
  browsing mode (SecurityError). Guarded with try/catch.
- **`localStorage` quota failures silent on preset save/delete**
  (`filterlab.js`, `audiolab.js`): `setItem` / `removeItem` could throw on
  quota exceeded with no user feedback. Wrapped.
- **`mapDoc.loadLocal` threw on corrupt JSON / bad version** (`map-doc.js`):
  unguarded `JSON.parse` + version mismatch threw synchronously. Returns null
  instead; `saveLocal` returns false on quota failure.
- **Training HUD YAW_SPIN label NaN** (`training.js`): `hudLabelText` YAW_SPIN
  branch had `(params.requiredRotations * 360) ?? 360`; since NaN is not
  null/undefined, the `??` fallback was unreachable and the drill label always
  showed NaN. Fixed to an explicit null check.
- **Null deref in `traceRiver()`** (`world-layout.js`): added null guard for
  edge case that could crash procedural world generation.
- **Y/Z axis-label positions swapped** in the debug-view overlay (`renderer.js`).
- **Y/Z axis-label colors swapped** in the debug-view overlay (`renderer.js`).
- **`FpvFilter` constructor accessed `localStorage` without a guard** —
  private-mode crash on import. Guarded; 6 regression tests added.
- **`main.js` dead imports, unused private helper, unused locals** cleaned up
  (ESLint pass): 3 dead imports in `maps-editor/main.js`, unused `_buildPbLine`
  in `map-doc.js`, unused local in `terrain-mesh.js`, 4 API-parity params
  prefixed in `topdown.js`.
- **`main.js` DOM lookups for crash-flash and loading overlay** unguarded (null
  deref if elements absent). Added null guards.
- **Dead variables removed** across 6 files: `world-layout.js`, `race-hud.js`,
  `bando-layout.js`, `course-picker.js`, `crash-particles.js`,
  `settings-panel.js`.
- **Menu submenu overflow-clip regression** (`menu-bar.js`): `overflow-x:auto`
  on the menu container clipped submenus that extended beyond the bar. Fixed CSS
  containment; e2e coverage added.
- **`first_flight` coachmark fired on arm not liftoff** (`main.js`): the "first
  flight" coachmark triggered immediately on arm instead of waiting for actual
  liftoff (positive altitude). Guard added: coachmark delayed until altitude > 0.
- **Race HUD first-update-of-new-race skipped** (`race-hud.js`): `resetRaceHud`
  was not called at race start, leaving stale sector/split data from the previous
  race visible for one full update cycle.
- **Course-picker "Your best" always blank on Challenges tab** (`course-picker.js`):
  PB lookup on the Challenges tab queried only the active drone id; now scans all
  drone ids so a PB set on any drone is found.
- **Course-picker double tab-listener** (`course-picker.js`): `_renderEmpty`
  wired a `click` listener on the tab bar on every call; opening the picker
  multiple times stacked duplicate listeners. Listener now wired once.
- **Training tips null-deref guard** (`training.js`): `_buildOverlay` could
  deref `tips[idx]` when the tips array was empty, crashing the overlay render.
  Guard added.

### Added

- **`'?'` / `Esc` keydown toggles the keymap/rebind panel** (`keymap-view.js`):
  the panel was only reachable via an obscure `K` shortcut; `'?'` now opens it
  directly. Fixed a stale index.html hint that said `Shift+?` opened it.
- **Training drill ladder with locked/unlocked icons and medal badges**
  (`training.js`): 7-drill ladder in the training overlay showing locked/unlocked
  state, medal glyphs (🥇/🥈/🥉) and formatted PB times, and a Start CTA.
  Built from `getDrillSequenceStatus` + the `loadProfile` canonical key.
- **Training 3D waypoint and speed-burst markers** (`renderer.js`, `training-viz.js`):
  WAYPOINT_RUN shows sphere pool markers (next = full-size cyan, captured = hidden,
  future = dim gray) plus a torus equator ring; SPEED_BURST shows a chase ring
  12 m ahead (amber coasting / green in-burst). Visual only; no physics change.
- **XSS guard on race-mode label in countdown HUD** (`race-hud.js`):
  `updateCountdownHud` interpolated `raceModeLabel` raw into `innerHTML` on the
  GO phase. Added `_escHtml()` (escapes `&`, `<`, `>`, `"`).
- **Map-editor save toast extracted** (`map-doc.js`): `_showToast` inline closure
  promoted to exported `showEditorToast()` with DOM guard — now vitest-importable
  and independently tested.
- **Race finish-screen per-sector split times + deltas vs PB** (`finish-screen.js`):
  post-race summary now shows each sector's split time alongside the delta vs
  personal best (green/red colour-coded), giving pilots actionable sector-level
  feedback.
- **Flight-feel "dramatic rates" flag** (`main.js`): `window.fpvFeelOverride.dramaticRates`
  devtools flag (default OFF) boosts rate-feel for demonstration / tuning without
  altering physics constants; flag is documented in the devtools guide.

### Refactored

- **`renderer.js` terrain + sun cluster extracted** → `renderer-terrain-sun.js`:
  `setSunDate`, `getSunDate`, `getSunAzEl`, `_updateSunPlacement`,
  `_createGroundTexture`, `addTerrain`, `addLaunchPad` + scratch Colors moved to
  a `createTerrainSun(scene, sunLight, wideSunLight, hemiLight, opts)` factory
  (closure owns `_sunDate`, `_sunAzEl`, `_sunDirThree`, `_launchPad`). `Renderer`
  retains thin delegation wrappers; public API unchanged. renderer.js **−279 net**
  (≈1649 → 1370 lines). 28 characterization tests; both adversarial reviewers
  confirmed behavior-preservation + correct state ownership.
- **`renderer.js` debug-view cluster extracted** → `debug-view.js`:
  `createDebugView(canvas)` factory (258 lines); `brightenColor` + `createTextSprite`
  re-exported. renderer.js 1760 → 1502 lines. 50 characterization tests.
- **`renderer.js` SPV chase-camera block extracted** → `spv-camera-helpers.js`:
  `computeSpvDroneSize`, `updateSpvForward`, `computeSpvCameraPosition`,
  `physicsVecToThreeLocal`, `updateSpvCamera` (5 exports). Camera state passed as
  args (no `this` coupling). 21 characterization tests.
- **`renderer.js` drone build block extracted** → `drone-mesh-factory.js`:
  `addDrone` in renderer is now a thin delegating wrapper. `bodyBoxHeight`
  consolidated to one source (`drone-mesh-helpers.js`). renderer.js −127 lines.
  29 tests.
- **`renderer.js` FPV camera math extracted** → `fpv-camera-helpers.js`:
  4 pure math functions. renderer.js −37 lines.
- **`renderer.js` `_bodyBoxHeight`** pure function extracted →
  `drone-mesh-helpers.js`; thin delegation wrapper; 10 characterization tests.
- **`training.js` evaluation logic extracted** → `training-eval.js`:
  training.js 1125 → 569 lines; 0 behavior changes.
- **`training.js` medal helpers extracted** → `training-medals.js`.
- **`world-layout.js` `resample()` + `footprintOf()`** → `world-layout-helpers.js`;
  world-layout.js −31 lines. 23 tests.
- **`world-layout.js` material constants + `mergeStaticMeshes()`** extracted →
  `world-materials.js` + `world-merge.js`; verbatim copies removed from
  `bando-layout.js` (−55) and `canyon-layout.js` (−33); world-layout.js −86 lines.
  32 characterization tests.
- **`main.js` `speedMag` + `radToDeg` extracted** → `flight-math.js`
  (DOM/WASM-free); 14 tests. Centralises rad→deg used at 3 sites.
- **`main.js` `main-loop-split` Phase A**: 4 `speedMag` regression tests +
  8 todo `createGameLoop` contract specs + a 5-step seam-isolation roadmap in
  `game-loop.test.js`. Phase B blocked pending runFrame close-over reduction.
- **`groundH` terrain sampling ported to Rust** (`world-layout-helpers.js` →
  `WasmSimulation::sample_height`): the hot per-vertex height lookup during world
  build now executes in Rust; JS calls a single WASM export. ~2–5× world-build
  speedup; JS helper retained as a thin wrapper for non-WASM paths.
- **`main.js` `runFrame` split into 5 tick functions + coordinator**
  (`game-loop.js`): `runFrame` monolith decomposed into `tickPhysics`,
  `tickAudio`, `tickHud`, `tickReplay`, `tickDebug`, orchestrated by
  `createGameLoop`; coordinator owns the rAF handle. main.js reduced by ~120
  lines; 14 unit tests for the coordinator.
- **`renderer.js` drone-roster cluster extracted** → `drone-roster.js`:
  `addDrone`, `removeDrone`, `getDroneCount`, and roster state moved to a new
  module; `Renderer` retains thin delegation wrappers. renderer.js −95 lines.
  18 tests.
- **Dead Rust `ANGULAR_DAMPING_TIME_CONSTANT` constant removed** (`lib.rs`):
  constant was defined but never referenced post-refactor; removed to keep the
  physics surface clean.

### Performance

- **`setSunDate` scratch Color allocations eliminated** (`renderer.js`):
  6 per-call `new THREE.Color` allocations replaced with 6 static scratch Colors
  reused via `.set()` / `.lerp()` / `.copy()`. Adversarial review caught a
  reference-aliasing trap (scene.background must `.copy()` the scratch, not hold
  it directly).
- **`projectVelToScreen` per-frame heap allocations eliminated** (`renderer.js`):
  3 `new THREE.Vector3` per call on the per-frame `_screenVel → _buildLinkCtx →
  FPV-filter` path. Takes optional scratch args (back-compat); `_screenVel` wires
  pre-existing unused instance scratch `_tmpVel/_tmpRight/_tmpUp`. Returns
  `[u, v]` scalars. Opus adversarial review: SURVIVE (aliasing-clean, 11/11).
- **Debug-view per-frame allocations eliminated** (`renderer.js`): 4 per-frame
  heap allocs in `updateDebugView` (Color ×N motors, Quaternion, 2×Vector3)
  replaced with ctor-cached scratch reused via `.set()` / `.copy()`.
- **`buildWorldLayout` groundH budget measured** (`world-layout-helpers.js`):
  ~18 ms median, 11× inside the 200 ms budget (72 M lookups/s, Float32Array
  bilinear). No optimization warranted; 2 benchmark regression tests added to
  lock the headroom.
- **SPV camera per-frame `THREE.Quaternion` / `THREE.Vector3` allocations removed**
  (`spv-camera-helpers.js`): `updateSpvCamera` pre-allocates scratch objects at
  module init; zero heap allocs on the per-frame rAF path.

### Tests

- **+595 net new tests** (baseline 2014 → 2609; +8 todo stubs);
  - `handleActions` dispatch hub: +24 tests (`flight-actions.js`).
  - `FinishScreen` post-race UX: +29 tests (`finish-screen.js`).
  - `GhostController` contract: +35 tests (`ghost.js`).
  - `race-hud` pure DOM functions: +36 tests.
  - `training-eval` evaluation logic: +53 tests.
  - `motor-audio` state machine: +27 tests.
  - `motor-audio` params: +19 tests.
  - `training-drills` drill logic: +33 tests.
  - `controller-mapping` pure: +25 tests.
  - `course-picker` pure: +24 tests.
  - `fpv-camera-helpers` math: +25 tests.
  - `gate-editor` pure: +22 tests.
  - `training-medals` pure: +22 tests.
  - `drone-state` edge cases: +33 tests.
  - `training-drill-ux-progression` ladder HTML: +23 tests.
  - `training-viz` pure data helpers: +30 tests.
  - `sun-position` math: +14 tests.
  - `renderer-link-helpers` / `projectVelToScreen`: +9 tests.
  - Wave 8 additions (+159 further tests, 2450 → 2609):
    - `menu-bar` submenu e2e coverage.
    - `race-hud` `resetRaceHud` contract: +12 tests.
    - `finish-screen` split-times + PB-delta: +28 tests.
    - `course-picker` "Your best" + double-listener: +18 tests.
    - `training` null-guard + coachmark: +14 tests.
    - `game-loop` coordinator: +14 tests.
    - `drone-roster` extracted module: +18 tests.
    - `main.js` dramatic-rates flag: +11 tests.
    - `world-layout-helpers` Rust sample_height bridge: +22 tests.
    - Miscellaneous wave-8 characterization: +22 tests.

## [0.8.0] - 2026-06-18 01:55

### Changed
- **`M` is now "mute all", not "motor sound"** — one key is a complete
  mute/unmute over every audio engine (motor, environment, wind). It's an
  *overlay*: muting silences everything at once and unmuting restores each bus to
  exactly the on/off state it had in the Audio Mixer, so the per-bus balance is
  never clobbered. The per-bus toggles lost their own hotkeys (the `;`
  environment key is gone) — set them in the Audio Mixer, the Audio menu, or a
  mapped TX switch. New `masterMute` TX role; a "Mute all" row in the mixer and
  the Audio menu mirror the key.
- **Trajectory ribbon start is now time-based, not distance-based** — the FPV
  ribbon used to skip a fixed 1 m of path; it now skips a fixed *lead time*
  (default 500 ms) and spans a *duration* (default 5000 ms). Both are exposed
  as runtime knobs on `window.fpvLoopState` (`predictionLeadMs`,
  `predictionDurationMs`) for live tuning. The **Y** key (and menu) now simply
  toggles the ribbon on/off instead of cycling fixed horizons; the FPV root
  width tracks the actual start distance so it keeps a steady on-screen size.

### Fixed
- **Deep-dive bug sweep.** Multi-agent review of the Rust sim + JS frontend;
  fixes verified against source and covered by tests (cargo 196 lib + frontend
  790, all green).
  - **Best laps were keyed by drone name only** (`course-store.js`), so flying a
    second course on the same drone compared against and overwrote the first
    course's record. Now keyed per course × drone; `main.js` re-seeds the PB on
    course *or* drone change (was drone-only) and saves under the course key.
    One-time PB reset (no migration of the old drone-only keys). New
    `course-store.test.js`.
  - **Physics loop had no step-drop escape** (`main.js`): a slow frame could bank
    time and spiral into an unrecoverable slideshow. Added `MAX_STEPS_PER_FRAME`
    cap that sheds leftover accumulator instead of banking it.
  - **Forward-prediction reset ESC slew to zero** (`realistic.rs`
    `clone_for_prediction`): a mid-flight predicted path bent downward from a
    fresh ESC duty instead of the live hover duty. Now clones live ESC state;
    new `test_predict_from_settled_hover_matches_live` (the prior test predicted
    from a freshly-armed state and masked it).
  - **Anti-gravity used a loop-rate-coupled throttle derivative**
    (`realistic.rs`): switched to BF continuous-mode throttle high-pass
    (`throttle − pt1(throttle)`, dimensionless), so `agGain` transfers 1:1 to
    Betaflight. AG is off by default; alignment doc updated.
  - **Doppler used source velocity only** (`doppler.js`): a matched chase
    produced a spurious shift. Now uses relative (source − listener) radial
    velocity. The per-frame compute is gated off until per-drone audio voices
    exist (nothing consumed it). New regression tests.
  - **Raceflight super-rate** missing BF's `constrain(·, 0, 0.99)` clamp
    (`rates.rs`).
  - **Settings export/reset** now cover race records (best-lap + leaderboard
    keys), which were previously omitted.
  - **FPV signal-occlusion scan** recomputed per render-frame (cost scaled with
    refresh rate); now gated to ~20 Hz wall-time (`renderer.js`).
  - `FpvFilter`/`PostFx` gained `dispose()` to release GPU resources on teardown.
  - Documented the blackbox `vbatLatest` centivolt vs. `vbat_scale` mismatch
    (affects third-party `.bbl` viewers only; internal pipeline is consistent).
- **Deep-dive bug sweep — round 2.** Second multi-agent review pass; each fix
  verified against source, all tests green (cargo 196 lib + frontend 790).
  - **IMU gyro-noise PRNG was never reset** (`imu.rs`): `reset()` cleared the
    filters/delay buffer but left the noise RNG advanced, so a reset/re-arm flight
    no longer replayed bit-for-bit (the propwash RNG is re-seeded for exactly this
    reason). Store the seed and rebuild the RNG on reset.
  - **Crash check counted tangential speed as crash energy** (`realistic.rs`): a
    fast, level skim that merely grazed terrain (near-zero closing speed) tripped
    the `CRASH_TOTAL_SPEED` gate. Crash now decides on closing speed into the
    surface normal plus the props-first tilt test; removed the unused constant.
  - **Prop-inflow factor was a divide artifact at ~0 rpm** (`realistic.rs`): the
    unloading factor divided by `pitch_speed.max(1e-6)`, a magnitude floor that
    makes the ratio meaningless below spin-up. Returns a neutral 1.0 there now.
  - **AM blade-chop floor control did nothing** (`motor-audio.js`): `amBase` was a
    GainNode with no input source, so it injected silence into `amGain.gain` and
    the floor was stuck at the param default of 1.0 — `amFloor`/`chop` had no
    effect. Drive the floor via the gain param's own value; drop the dead node.
  - **Ambient bird scheduler died when the tab was hidden** (`ambient-audio.js`):
    `playBird()` returned early on a suspended context *without* re-arming the
    timer, so birds never resumed. Reschedule before the early return.
  - **Race finish delta compared a lap against itself** (`main.js`): `deltaMs` read
    the personal best *after* inserting the new lap, collapsing to ~0. Snapshot the
    prior PB before insertion. Also normalize the drone name once — `saveBestLap`
    previously got the raw (possibly empty) name while the leaderboard keyed on the
    `'drone'` fallback, silently skipping the per-drone PB.
  - **Input poll leaked across HMR** (`main.js`): the 250 Hz `setInterval` handle
    was discarded, so a Vite hot-reload stacked a second poll into a stale `sim`.
    Capture the handle and `clearInterval` on `import.meta.hot.dispose`.
  - **`select drone N + arm` armed the previous drone** (`flight-actions.js`):
    `activeDroneId` was captured before the same batch's drone-select ran. Process
    selection first.
  - **Course names were interpolated unescaped into innerHTML** (`gate-editor.js`):
    a quote broke the load dropdown and imported-JSON names could inject markup.
    Added an attribute-safe `escapeHtml`.
  - **`maxRpm` rpm-ratio divide was unguarded** (`renderer.js`): a `kv:0` /
    `cell_count:0` config produced NaN/Infinity that blanked the prop visuals.
    Floor `maxRpm` at 1.
  - **Evaluated, deliberately not changed:** solving the battery pack voltage
    against the post-ESC duty (instead of the raw FC mix) — it couples the battery
    into the rate loop and regresses the hover limit cycle / rate authority, and
    SoC accounting already uses the real ESC duties downstream. Kept mix-referenced
    with an explaining comment.
- **Sea plane bobbing at altitude** — the FPV camera spans a 3 mm near plane
  (to render the drone's own props) out to 1.2 km, and a linear depth buffer
  quantised distant surfaces to metres up high, so gyro-noise jitter made the
  sea appear to vibrate up and down by several metres. Switched to a
  logarithmic depth buffer, which holds precision across the whole range.
- **Shoreline shimmer** — terrain just under the water line was near-coplanar
  with the flat water plane and z-fought at altitude; the submerged shelf is now
  sunk to clear the plane by a guaranteed margin, opening a clean depth gap (on
  top of the earlier open-sea-floor deepening and water/road `polygonOffset`).
- **Open-sea shimmer** — deepened the seafloor (the surface was only ~3 m down,
  inside the depth buffer's resolution at altitude) so the transparent sea and
  floor can't z-fight.
- **Water + roads shimmering at altitude** — `polygonOffset` biases these flat
  surfaces toward the camera so they stop fighting the terrain beneath them.
- **Trajectory ribbon vs. prop** — the path line now shows through the spinning
  prop and is occluded like a real prop blade (per-fragment), not all-or-nothing.
- **Stale gamepad axis** no longer forces the wrong flight mode after an AFK
  reload.
- **Paused audio** — wind whoosh is silenced while the sim is paused; props and
  sound freeze with it.
- **Motor mute on arm** is honoured; duplicate wind whoosh de-duped.

### Added
- **World Editors spine** — shared foundation for the Map Editor (`/maps/editor`)
  and 3D Object Builder (`/builder`) feature teams. Delivers: two new Vite pages with
  URL rewrites, `src/maps-editor/map-doc.js` (MapDoc model + TerrainSpec converter),
  `src/edit-core/edit-core.js` (orbit rig, raycast pick, transform gizmo, snap helpers),
  stub page bootstraps in `src/maps-editor/main.js` and `src/builder/main.js`, and
  a frozen interface contract in `src/WORLD-EDITORS-INTERFACE.md`.
- **Map Editor (`/maps/editor`)** — author a map and fly it. Top-down mode sculpts
  land shape + height (raise/lower/flatten brush, carve below water level) and
  paints surface zones (grass/sand/water/gravel/rocks); 3D mode places, rotates
  (yaw) and uniform-scales world objects from the existing asset generators; a
  2D/3D toggle shares one `MapDoc`. **Test-Fly** spawns a forgiving `cinelog35`
  into the authored terrain and runs the real fixed-step sim loop. New Rust
  `set_terrain_from_json` (mirrors `set_world_colliders`) swaps a custom
  heightfield into the physics world at runtime; WASM rebuilt. New modules:
  `terrain-mesh.js`, `topdown.js`, `objects-3d.js`, `palette.js`, `test-fly.js`.
- **3D Object Builder (`/builder`)** — build a drone from parametric parts and
  fly it. Five basic part types (frame, arm, camera hood, battery, foot) snap
  onto frame mount points (4 arms + symmetry enforced); `compile-to-drone.js`
  derives `motors[].position` from wheelbase + arm geometry + CW/CCW pattern,
  sums part masses into `total_mass_g`, maps the battery, and inherits
  esc/fc/props/drag from a base craft — emitting a config that passes both the
  JS drone-JSON schema and the Rust serde path. Export registers the craft;
  Test-Fly spawns it through the existing path. New modules: `part-schema.js`,
  `part-library.js`, `assembly.js`, `compile-to-drone.js`.
- **Control-loop & mAh audit** — `docs/audit/control-loop-mah-audit-2026-06-17.md`.
  Every stage (rates, PID, mixer, motor electrical, coulomb counting, sag/OCV)
  confirmed correct against Betaflight source + UIUC/MQTB data; **no code
  changed**. Four calibration constants flagged for pilot review (I-term clamp,
  loaded-RPM fraction, sag voltage, OCV cutoff) — left untouched pending a real
  flight-log/MQTB fit.
- **Audio settings persist across reload** — every mute now survives a reload
  alongside the volumes that already did: the master mute (`fpvsim.audioMuted`)
  and each bus's own mute (`fpvsim.motorMuted` / `ambientMuted` / `windMuted`).
  A bus you silence in the mixer stays silenced next session. The environment
  volume and wind parameters (and all four mute flags) also joined the Settings
  panel, so export / import / reset finally covers the whole audio setup.
- **Audio mixer panel** — per-bus faders decoupled from the wind whoosh, with a
  motor-sound checkmark and live UI refresh. Fader taper tuned from linear →
  logarithmic → a gentler curve halfway between linear and dB.
- **"Fix" action** — recharge the LiPo and fit fresh props in place, without
  moving the drone.
- **Prop damage in the debug view** — surfaced alongside the freeze-while-paused
  behaviour.

## [0.7.0] - 2026-06-15 15:58

### Added
- **Realism-gap epics 1–6 (2026-06-15)** — physics-fidelity pass, merged to `dev`
  (cargo 217 lib + all integration suites green, wasm builds, determinism preserved).
  All new tunables ship as documented **placeholder coefficients pending blackbox
  calibration** — flight feel not yet validated. Coordinator playbook + per-epic
  ledger in `docs/research/realism-gap/IMPLEMENTATION-LOG.md`.
  - **Structured gyro noise** (`imu.rs`, `filters.rs`): RPM-keyed harmonic vibration
    (magic-circle oscillators + per-axis quad-X projection), a 180 Hz frame-resonance
    biquad, white floor and Nyquist fold-back. `Imu::update` now takes motor RPMs; new
    `Biquad` primitive.
  - **RPM/airspeed angular damping** (`realistic.rs`): constant-τ angular-rate decay
    replaced with `ω *= exp(-(k0 + k1·Ω̄)·dt)` — damping tightens at high throttle and
    relaxes near idle (continuity: τ ≈ 0.6 s at hover).
  - **Translational lift + hub-force pitch-back**: in-plane rotor hub force applied at
    the hub position yields speed-dependent nose-up pitch-back; a small translational-
    lift boost drops altitude-hold throttle with forward speed.
  - **Mahony attitude estimator** (`attitude.rs`): Betaflight-parity complementary
    filter fed by the noisy gyro + injected bias; Angle/Horizon now level off the
    *estimated* attitude (so a hard punch-out shows non-instant return). Acro unaffected.
  - **VRS / Wayne Johnson inflow**: momentum-theory mean thrust loss in the descent
    window (−2 < v_z/v_h < 0), smoothly blended and layered over the existing
    stochastic propwash burble.
  - **Validation harness scaffold** (tests only): headless throttle-sweep `.bbl`/CSV
    export, a gyro/D-term filter-bite assertion, a UIUC C_T(J)/C_P(J) polynomial fit,
    and an MQTB steady-state motor cross-check. (Motor-inertia-from-transients and a
    real-blackbox spectrogram match left as documented TODOs.)
- **Parallel sprint — 9 epics (2026-06-14)**, integrated on `sprint/integration`
  (cargo 275 + vitest 760 + e2e smoke + build all green). Per-epic logs in
  `docs/sprint/*.md`; see `SPRINT_2026-06-14.md` for the full handoff.
  - **ESC layer + active braking** (Track C3): new `esc.rs` (clamp → deadband →
    PT1 slew → active braking → final clamp), `EscConfig.braking`, ESC throttle
    curve wired; all 11 drone JSONs + presets updated; BF-alignment doc updated.
    Several propwash/flip/hands-off tolerances re-pinned for ESC lag — *flight-test pending.*
  - **Physics validation harness**: `rust/tests/validation_{metrics,fingerprint}.rs`
    (spec-vs-sim metrics + golden fingerprints) + `tools/validation/report.js`. Caught
    and fixed two data bugs — mini_freestyle thrust placeholder and helion10 idle current.
  - **Racing loop**: race modes (time-trial / N-laps / gate-rush), countdown,
    personal-best leaderboard, finish screen, ghost-vs-PB, course picker.
  - **Audio realism**: airspeed wind-rush, Doppler on other drones, weather howl,
    audiolab Bank C.
  - **Onboarding/UX**: controller calibration wizard, rebindable keymap view,
    contextual tips.
  - **New environments**: Warehouse Bando and Forest Canyon scenes via `?scene=`
    picker + 5 new generators in `/library`.
  - **Cinematic rendering**: cine-cam depth-of-field / motion-blur / bloom,
    procedural sky dome, render-quality panel, photo mode (FPV path untouched).
  - **Telemetry analysis**: step-response/tracking panel + spectral PSD view on a
    dependency-free radix-2 FFT engine.
  - **Flight replay**: full-session ring-buffer recorder + scrubber player (slerp
    interpolation) with JSON export/import.
  - **Hardening**: fixed a pre-existing e2e smoke failure (HUD windows now
    click-through via `pointer-events` while titlebars stay draggable; tutorial
    overlay suppressed in headless). Hotkeys deconflicted: spectral `/`,
    replay `` ` ``, course-picker `E`, photo-mode `O`, render-quality `Q`.
  - **Accessibility**: UI scale (0.75–1.5, via `--ui-scale`), colorblind-safe HUD
    palette (off / deuteranopia / protanopia, Wong/IBM colors), grouped settings.
  - **Build/perf**: scene layouts code-split via dynamic import, three.js isolated
    into a shared `vendor-three` chunk — the 604 kB chunk warning is gone, main
    entry smaller, behavior identical.
- Realistic, motion-driven FPV video-link filters (2026-06-14 00:52): the
  analog/digital filters went from a single fullscreen pass of hardcoded GLSL
  constants to a two-stage pipeline whose artifacts respond to flight, range and
  line-of-sight — which is what makes a feed read as a real radio link.
  - **Camera stage** (`CAMERA_FRAGMENT`, both modes): barrel/fisheye distortion,
    edge chromatic aberration, rolling-shutter "jello" from yaw/pitch rate, AGC
    auto-exposure that pumps when you fly into and out of the sun, optional bloom,
    and vignette — all before the link downsample. The OSD overlay stays flat
    (it's a separate canvas, post-link, as on real goggles).
  - **Link stage**, driven by a per-frame signal scalar: *analog* gets snow,
    comet streaks, sync-roll tear, dot-crawl and a **chroma-killer** (colour dies
    before luma); *digital* stays pristine then **cliffs** into a frozen frame +
    macroblock breakup + motion-vector smear.
  - **Signal model** (`fpv-signal.js`): range falloff × line-of-sight occlusion
    over the world colliders × antenna/attitude null, through an asymmetric
    smoother (fast to drop, slow to recover) — so flying behind a building
    degrades the feed and it claws back with lag. No Rust changes.
  - Every value is a tunable in `FILTER_PARAMS` (seeded from the old constants, so
    the look is unchanged until tuned) and persists to localStorage.
  - **`/filterlab`** page (mirrors `/audiolab`): a live FPV feed on a looping
    flythrough, MIDI-mappable knob/pad grid (MPK Mini), a manual signal slider
    that sweeps the whole degradation arc, mode toggle, presets and **copy-as-code**
    to bake a tuning back into the defaults.
  - **`tools/filtersheet`** (`npm run filtersheet`): bakes an N×N param-sweep
    contact sheet with an identical pinned pose/clock/seed per cell, so winning
    tunings are reproducible. Self-contained Playwright harness like the e2e smoke
    test (no new package.json deps).
- Asset library page (2026-06-13 19:41) at `/library` (also `/assets`): an
  orbitable 3D browser for every procedural world-asset generator (46 of them).
  Sidebar grouped by category, a live bounding-box + collider-count readout, a
  1 m scale grid and axis triad, a seed re-roll, and a collider-wireframe
  overlay that doubles as a physics-shape sanity check. The generators moved out
  of the single `world-assets.js` into category modules under `src/assets/`
  (nature, structures, infrastructure, race, freestyle, verticality, dressing,
  island); `world-assets.js` is now a barrel that preserves the original import
  surface, so nothing downstream changed. The asset library and the audio lab
  are both reachable from the **Help** menu now (each opens in a new tab).
- Window system + cockpit polish (2026-06-13 19:00): a shared `window-chrome.js`
  gives every panel **and** three HUD readouts (top-left Telemetry, top-centre
  Flight data, bottom-right Drone debug view) a uniform titlebar with a `✕` close
  and a `◉/◐/○` background cycle (solid → dim → transparent). Windows are
  **draggable + resizable**; position, size, background and (for the HUD windows)
  open/closed state persist in localStorage. The top menu now reports every
  window's open state consistently, and the closed HUD windows reopen from the
  View menu.
  - **Fullscreen** mode — `F` (also View menu); the keyboard flight-mode cycle
    moved off `F` to **`N`** to make room.
  - Artificial **horizon** and **crosshair** are now independent toggles (View
    menu) and only draw in first-person view.
  - The **radar / minimap** is a window now too, so the menu tracks its open
    state like everything else.
  - Menu items show their **live value** — Camera view, FPV filter and
    Trajectory predict read out the current setting on the right.
  - The verbose bottom hint strip is gone; a small "Shift+? for keymap" remains
    and hides with the rest of the HUD in clean-feed mode.
  - The remaining HUD readouts are windows too: the **V/A/W power graph**, the
    **top-right status block** (drone / armed / mode / sound), the **race info**,
    and the **stick overlay** — each closeable from the View menu.
  - Window titlebars (title + controls) now **only appear on hover**, so windows
    show just their content until you mouse over them.
- Cockpit feature batch (2026-06-13 15:03): 13 features from a parallel build
  sprint, integrated onto dev in one pass with a deconflicted keymap. Every
  action is also a TX-mappable role (controls help overlay documents the live
  map).
  - FPV goggles **OSD** overlay — voltage/current/throttle/timer/mode +
    artificial horizon + low-batt/crash warnings (`Z`)
  - Corner **radar / minimap** — drone heading, other craft, gates, pad, shore
    (`I`)
  - **Ghost replay** ("race your ghost") — record a run, race a translucent
    clone of your best/last (`[` record, `]` play)
  - **Cinematic cameras** — fly-by / slow orbit / crane / ground-track spectator
    shots; also a 4th mode in the `V` camera cycle (`'`)
  - **Weather & atmosphere** — fog/haze, cloud deck, light rain, tied to the sun
    system (`-` panel; weather-cycle is a role)
  - **Ambient soundscape** — procedural wind/sea/birds that ride airspeed &
    altitude, mixed under the motor audio (`;`)
  - **Race / lap timer** — sequential gate passes, per-gate splits, per-drone
    best lap persisted (`\` reset)
  - **Gate / course editor** — add/move/reorder gates, save/load named courses
    (`0`; visual-only until wasm gate setters land)
  - In-app **blackbox chart viewer** — gyro/PID/motors/power strips with zoom &
    scrub, no .bbl round-trip (`=`)
  - Unified **settings panel** — view/reset + export/import all persisted prefs
    as one JSON (`` ` ``)
  - Searchable **controls & keybindings help overlay** — every action with its
    live key + radio mapping (`?`)
  - First-run **onboarding tutorial** (role-only; auto-shows once)
- Wind & turbulence physics module (2026-06-13 13:38): `rust/src/wind.rs` —
  steady wind + 1-cosine gusts + Ornstein-Uhlenbeck/Dryden band-limited
  turbulence, with statistical unit tests. NOT yet wired into flight; the
  drag-term integration is documented (unapplied) in `WIND_INTEGRATION.md`.
- Three new library drones (2026-06-13 13:42): 3" toothpick (XING2 1404),
  iFlight Nazgul Evoque F6 (6"), iFlight Helion 10 cinelifter (10"), each from
  sourced real-world specs.
- Headless end-to-end smoke test (2026-06-13 13:57): `tools/e2e/smoke.mjs` boots
  its own vite preview + Chromium, arms/flies/toggles panels, asserts no console
  errors (`npm run e2e`; Playwright installed on demand).
- Test coverage +166 (2026-06-13 13:40): world colliders & gate-collision math,
  Betaflight rate curves, battery sag/cutoff, tune-store import/export
  round-trip, drone-JSON schema for all library drones, controller-mapping edges.
- Top **menu bar** (2026-06-13 17:10): View / Tools / World / Audio / Race / Sim /
  Help launcher across the top, driven by a registry. Each item fires the same
  action the keyboard/TX does (routed through `triggerAction`, no duplicate
  wiring), draws a ✓ on open panels, and shows a key hint where one still exists.

### Changed
- Keyboard remap — Mode-2 split + menu-only panels (2026-06-13 17:35): flight
  moved to two hands — **left hand on WASD** (W/S throttle ramp, A/D yaw),
  **right hand on the arrow keys** (↑/↓ pitch, ←/→ roll). The old `Q/E` yaw and
  `Shift/Ctrl` throttle bindings are gone. **Panels are now menu-only** — Tuning,
  Configurator, Autotune, Drone manager, Sun, Weather, Blackbox viewer, Settings
  and the Gate editor dropped their hotkeys (freeing T, C, N, K, O and the
  punctuation/0 keys they had borrowed) and open from the top menu bar instead;
  each keeps its TX-mappable role. The keyboard map is now just in-flight toggles + drone
  select. Help overlay, onboarding tutorial, in-app hint strip and README updated
  to match.
- Prop damage is now physically realistic — phase 1 (2026-06-13 14:20): damage
  drives the motor's coefficients (thrust ∝ (1−d)³, drag-torque ∝ (1−d)⁴)
  instead of a post-hoc thrust multiplier. The old 40% thrust floor is gone, so
  a fully destroyed prop makes ~zero thrust; a damaged prop free-runs ~10–15%
  faster while drawing less current, and one dead corner creates a real attitude
  bias the PID must fight. wasm rebuilt. (Phases 2 — imbalance vibration — and 3
  — audio signature — are not yet done.)

### Fixed
- Fullscreen (`F`) works now: the request runs directly inside the keypress /
  menu-click gesture (`fullscreen.js`) instead of being deferred through the
  per-frame action loop, where the transient user activation was lost.
- The Controller window stays closed across a refresh — it persists its
  open/closed state like the other HUD windows instead of always reopening.
- Game view no longer renders *under* the top menu bar (2026-06-13 19:00): the
  canvas starts below the 26 px bar and fills the rest; the renderer sizes to the
  canvas box (not the window), so the FPV feed is neither squished nor clipped.
- Controls & keybindings overlay (`?`) is usable again: its list scrolls and the
  `✕` closes it — it lived inside the `pointer-events:none` UI overlay and never
  re-enabled events.
- Removed stale "(key to close)" hints from panel titles — panels are menu-only
  and now close with their window `✕`.

## [0.6.0] - 2026-06-13 13:17

### Added
- In-sim autotune (2026-06-13 13:16): step-response analyzer that consumes the
  recorder's raw buffer via a new `get_blackbox_frames` wasm export (raw
  `Vec<BbFrame>`, no .bbl round-trip). Finds step-and-hold setpoint
  transitions, measures rise / overshoot / settling / ringing / steady-state
  error per axis, and suggests PIDF gains through transparent heuristics
  (ringing/overshoot → P↓ D↑; sluggish → P↑ FF↑; offset → I↑), clamped to
  ±25%/run and BF ranges; rates are never touched. Two data sources, one
  analyzer: "Analyze last flight" (normal flying) and "Run active test" (a
  scripted acro stick program, god mode forced on for safety). Output is
  analyze→suggest in the O panel (per-axis before/after + a fit-quality
  readout); the suggestion can be applied or saved as a tune. No closed loop,
  no auto-apply. 25 unit tests (analyzer + schedule) over synthetic responses.
- Tune profiles (2026-06-13 12:52): named PID+rates snapshots per drone,
  swappable in flight. Save/update/rename/delete from a TUNES section in the
  T panel; cycle with the J key or a TX-mappable `tune` switch; a status toast
  names the active tune on swap. Tunes persist per drone (localStorage, keyed
  by drone name) and travel with the configurator's JSON export/import under a
  `_tunes` key. Swaps round-trip through the same config path the tuning panel
  uses, so in-flight state is preserved. 19 unit tests.

## [0.5.0] - 2026-06-13 01:44

### Added
- Betaflight FC features (default-off, "BF FEATURES" section in the T tuning
  panel): TPA (throttle PID attenuation), anti-gravity, and D-min — tuned to
  match Betaflight behaviour and parameter ranges
- Wide shadow cascade: a second sun light renders a 600 m / 2048 px shadow map
  at 50% intensity alongside the tight drone-following frustum, so distant
  terrain and scenery cast shadows beyond ~70 m of the drone
- Prop-damage feedback: visual bent/missing-blade state on damaged props plus a
  HUD indicator; a regression test pins the no-damage baseline
- World polish: container depot, road surface markings and improved road
  visibility, village layout v3
- Rust gap tests: multi-drone add/remove lifecycle and terrain edge cases
  (17 tests)

### Changed
- Rebuilt WASM after the TPA/anti-gravity/D-min merge

## [0.4.0] - 2026-06-13

### Added
- Procedural island world: fBm terrain with rim mountains, sea that extends
  past the heightfield (the world ends in water, not an invisible wall),
  concrete launch pad whose visual top sits exactly on the physics plateau
- Settlement layout v2 from a 15-generator procedural asset library:
  footprint-aware placement with plinths, a valley-traced river with
  automatic bridges, lane hamlets, connected roads, power lines (catenary
  wires), fences and trees
- World colliders: the layout's ~3300 collision shapes cross into the Rust
  physics (`set_world_colliders`), so houses, poles, trees and containers
  actually collide
- Real drone contact hull: body box derived from the drag areas plus four
  prop rims, impulse-based contacts, per-prop damage state
- Sun by real solar geometry over São Miguel, Azores: K panel picks date and
  time (defaults to real time), quick times of day, a ±12 h shift slider;
  day/night lighting, sunset sky/fog, faint moonlight keeps night flyable;
  shadow frustum follows the active drone (~3.5 cm/texel — a whoop casts a
  readable shadow)
- FPV video-link filters (X key, mappable, persisted): digital — 720p feed
  with sharpening halos, compression banding and macroblock breakup in
  bursts; analog — 480-line CVBS with chroma bleed, luma smear, scanlines,
  per-line sync jitter, rolling tear bands, RF snow and vignette. The scene
  renders at the link's native line count, so the softness is genuine
  undersampling; filters apply only to the FPV view
- Clean-feed mode (H, mappable): hides all HUD/UI except the camera view
  and the bottom hint line (status toasts stay)
- Every discrete action is mappable to TX buttons or axis switches: flight
  mode, airmode, god/turtle, audio, blackbox, prediction, HUD, FPV filter,
  all panels, drone slots 1–9 (roles derive from one ROLE_ACTIONS map)
- Configurator: edits auto-apply on field commit (Apply/Reload buttons
  removed); per-row R buttons and a Reset All restore the drone's
  spawn-time config
- Per-drone FPV cameras with a configurable mount tilt (`camera.angle_deg`)
  that the radio can still adjust live; glb prop blades with true spin and
  a motion-blur crossfade
- Per-motor prop inflow (aerodynamic pitch/roll damping), directional drag
  areas (`drag_areas_m2`), splashdown crashes, crash-slide dig-in
- Blackbox S (slow) frames carrying flight-mode flags (ARM/ANGLE/HORIZON/
  AIRMODE), emitted at session start and on every mode change — Blackbox
  Explorer now shows the mode strip; bit positions verified against the
  viewer's field definitions
- Tuning panel: FC LINK & LEVEL section with rc_link_hz (20–500 Hz), Angle-
  mode strength, and angle limit (10–80°) knobs
- Audio lab: scripted synthetic profiles as a third source (hover, punch-out
  & chop, flips, propwash flutter, slow sweep) — audition the synth across
  the full RPM range with battery-sag pitch droop, no flight log needed
- Frontend test suite (Vitest, `npm test`): 55 tests pinning controller
  mapping — axis-as-button edge detection, persistence round-trips,
  deadzone/inversion, camera-angle presets
- Error surfacing: full-screen overlay when wasm fails to load or the
  physics engine panics (loop stops once, no 60 Hz spam); banner when the
  gamepad disconnects mid-flight ("keyboard active") and a one-time toast
  when controller-mapping saves hit storage failures
- Sun panel ±12 h shift slider relative to the picked date

### Changed
- Every drone is a JSON config: the three wasm presets are translated to
  `frontend/drones/*.json` (micro_whoop, cinelog35, mini_freestyle; the
  Rust sources remain as test fixtures), the whole 8-drone library spawns
  at startup filling number-row slots 1–8 (classic trio keeps 1–3), spread
  in one row across the launch slab; the drone manager has one unified ADD
  list
- Ground contact convention: the terrain heightfield is the actual surface
  and a resting craft holds its CoG its standing height above it (drones no
  longer sink into the launch slab)
- Static world scenery batched into ~25 draw calls (was ~5000 meshes — about
  22 ms of per-frame draw-call overhead); DOM text panels and controller
  bars refresh at ~15 Hz instead of every frame
- main.js split into focused modules (drone-state, flight-actions,
  perf-meter, error-overlay, status-banner): 421 → 255 lines, behavior
  preserved; sortedDroneIds() now cached instead of re-sorted ~6×/frame
- CineLog35 preset (C3): corrected mass/TWR to real DRONES.md specs — AUW 490 g
  (Analog 263.8 g dry + 226 g 6S 1300 mAh), 9.081 N/motor (TWR ≈ 7.6 vs old
  toy value ≈ 1.85); PID gains rescaled; hover throttle updated in tests.
- Propwash retuned alongside the contact-hull work

### Fixed
- Camera-angle preset-up from an off-preset angle jumped to the lowest
  preset (-10°) instead of the next higher one (found by the new test suite)

### Removed
- Orphaned `simple` physics engine source (575 lines, no longer compiled),
  pre-audiolab aeroacoustics HTML prototypes, and the completed v0.1.1
  controller-mapping plan document
- Preset buttons in the drone manager (superseded by the unified JSON
  library; the wasm preset API remains for tests and the audio lab)

## [0.3.0] - 2026-06-12

### Added
- Predicted-trajectory ribbon (Y): forward-sims the physics engine under
  held sticks for 1–20 s — a translucent attitude band that twists with
  predicted roll, chevrons showing yaw/tilt along the path, and red X marks
  at predicted impacts and gate hits; works while paused; long horizons
  (>5 s) recompute at ~30 Hz to bound sim load
- Sim actions (pause, arm, reset, camera, drone select, camera-angle
  presets) are mappable to TX switches: in the controller panel an axis can
  take any button role, and 2-/3-position switch flips fire the action; a
  switch resting deflected when the radio connects does not fire
- Turtle mode (U): Betaflight-style flip-over-after-crash — while turtled,
  stick deflection picks a motor pair and drives it with reversed thrust to
  flip the craft back over
- Audio lab at `/audiolab` (second Vite entry): tune the motor-sound synth
  live against blackbox replays (`.bbl` decoded in wasm) and dropped-in
  reference recordings with a spectral overlay; MPK Mini MIDI map with
  MIDI-learn, A/B preset recall, instrument mode; tunings persist and carry
  into the sim automatically
- Quadrupled map area with a 14-gate course in three gate sizes
- Five real drones as bundled JSON configs (BetaFPV Air65, GEPRC CineLog35
  V2, TBS FT5 MKII, iFlight Chimera7 Pro, iFlight Nazgul5 V3) with motor
  params fitted from factory thrust-bench tables (tools/fit_motor_bench.py);
  they appear in the drone manager (N) alongside the wasm presets
- Configurator: export the active drone's config as JSON and import one from
  file (with validation errors surfaced), plus a live derived-stats panel
  (TWR, hover throttle, est. hover current, flight time, disc loading) with
  red sanity warnings
- Ground effect: thrust rises up to +25% within ~1.5 prop diameters of the
  surface (classic image-rotor model), so low hovers float and takeoffs pop
- Propwash: descending into the props' own wake (vortex ring state) buffets
  roll/pitch with a low-frequency torque burble and per-motor thrust
  flutter, scaled by disc loading — the gyro/D-term and motor audio feel it
- God mode (G): the active drone can't crash (impacts still bounce, but the
  crash flag and auto-disarm are suppressed) and its battery charge is frozen
  at the level it had when enabled — voltage sag from instantaneous current
  draw still applies; gold GOD badge in the status panel
- FPV camera is configurable per drone in the configurator (C): field of
  view in degrees and format (fill screen, 4:3, or 16:9 — fixed formats
  render letterboxed/pillarboxed)
- Drone manager (N): add drones from any preset and remove them at runtime
  (up to 9); the number row 1–9 selects drones in stable ascending-id order,
  and the panel lists slots with click-to-select and per-drone Remove
- Pause (P): freezes the physics while the UI and cameras stay live, with a
  PAUSED badge; unpausing does not fast-forward the missed time
- Blackbox recorder: every FC loop while armed is recorded (gyro, setpoints,
  rcCommand, per-axis P/I/D/F terms, motor duties, RPM, pack V/I); sessions
  run arm-to-disarm and L downloads a Betaflight `.bbl` that loads in
  Blackbox Explorer (verified), with PIDtoolbox-compatible field names/units
- Angle and Horizon flight modes on a 3-pos aux1 switch (low Angle, mid
  Horizon, high Acro) and Air Mode toggle on aux2; keyboard fallback: F
  cycles modes, B toggles airmode; HUD shows the active mode. Angle mode
  levels from any attitude (including inverted) via gravity-vector error
- RC link model: gamepad polling decoupled from monitor refresh (~250 Hz
  timer), the FC latches stick frames at a configurable `rc_link_hz`
  (default 150, ELRS-style) and bridges them with PT3 rc-smoothing; the
  debug bar shows the measured controller update rate
- Betaflight Actual Rates (default) and classic super-rate curves with the
  exact BF formulas, selectable per drone in the tuning panel; preset rates
  raised to realistic values (whoop 670, cinelog 420, freestyle 800 deg/s)

### Changed
- Yaw torque is now the motors' real reaction torque (kt·(I−I0) from the
  electrical model) instead of thrust×0.01: spin-up transients kick, a
  throttle chop yaws the other way, and per-class yaw authority is physical
  (cinelog/5" yaw gains rescaled down to match; whoop unchanged)
- Thrust unloads with axial airspeed (prop pitch-speed limit): punch-outs
  taper off and top speed emerges from the prop instead of drag alone;
  descending rams in up to +15%
- Drag is orientation-dependent: edge-on (forward flight) area is 0.35× the
  disc-plane area, so dives and forward flight are cleaner than a flat fall
- PID gains are now entered/displayed in Betaflight-configurator units and
  converted internally with BF's exact scales; preset tunes converted 1:1
- I-term relax matches BF's setpoint mode (15 Hz setpoint lowpass, 40 deg/s
  threshold, roll/pitch only); feedforward always derives from stick-
  commanded rates so Angle-mode attitude feedback can't ring the rate loop
- Keyboard throttle ramp is time-based (1.2 units/s) instead of per-frame
- Ground contact physics: Coulomb friction (no more endless sliding), a
  righting spring that settles the craft level — or turtled when it lands
  inverted — and a small bounce on hard vertical hits; contact strength
  scales with the weight actually resting on the ground
- Crash detection: hard touchdowns (fast, steep, or props-first) disarm the
  flight controller, flag the drone as crashed (red vignette flash +
  CRASHED status) until re-armed or reset
- Gate collision: gates are now physics objects (torus colliders) owned by
  the simulation world; the renderer draws them from `get_gates()`. Contact
  pushes the drone out, bounces/scrubs velocity, and hard hits crash
- Global camera is orbitable (drag) and zoomable (wheel), tracking the
  active drone
- Terrain: rolling hills (+-8 m) outside a flat 30 m spawn/track zone, owned
  by the physics world and rendered from the same heightfield; ground
  contact is slope-aware (land on a hillside, settle aligned to it)
- Drone configurator panel (C key): edit the active drone's mass, frame,
  motors, props, battery, and avionics live; drone visuals rebuild on apply

- Motor electrical model: back-EMF, winding resistance, rotor inertia, prop
  load torque; per-preset `resistance_ohm`, `rotor_inertia_kg_m2`,
  `idle_current_a`. Rotors spool up/down physically and brake on back-EMF
  after disarm
- Battery model: LiPo voltage-vs-charge curve, internal resistance derived
  from C rating (sag under load), capacity drain including avionics draw;
  the pack collapses when empty and the flight ends
- Live scrolling voltage/current/power chart panel (right-stack UI) with
  remaining-charge bar and low-battery warning
- `battery_current_a` in drone state telemetry
- Procedural motor audio for the active drone (M to toggle, starts on first
  arm): per-motor blade-pass harmonics, AM-chopped turbulence noise and ESC
  whine driven by requested-vs-actual RPM; pitch ceiling follows pack voltage
  so battery sag is audible
- Perf readout in the debug bar: render FPS, sim steps/s, physics load %

### Changed
- FPV camera FOV is now interpreted as diagonal (real-camera convention)
  and converted to vertical per active aspect; the default 120° previously
  rendered ~144° horizontal
- Terrain appearance: procedural grass texture, slope tint, lighting
  contrast
- Drones render at true physical size (was 5x), so visuals match colliders;
  chase/global cameras and fog retuned to suit
- Controls hint moved below the virtual sticks, single line
- ESC first-order RPM filter replaced by the motor's electrical dynamics;
  pack terminal voltage is solved implicitly against motor loads each tick

### Fixed
- Axis-as-button mapping now fires on -1/+1 toggle switches: press
  detection discretizes the switch position and fires on state change
  instead of an abs-threshold edge that a 2-position switch never crosses
- Camera-angle axis mapping now actually tilts the FPV camera: the mapped
  axis drives the stored angle (renderer + UI read it), instead of being
  computed and discarded
- Gamepad input follows the connected pad's index instead of always polling
  slot 0; on disconnect, input falls back to another connected pad
- Drone mesh rebuilds (configurator/tuning apply) dispose old geometries and
  materials instead of leaking GPU memory
- Rust crate version synced with the frontend (0.2.0)

## [0.2.0] - 2026-06-06

### Added
- Controller mapping system with always-visible configuration panel (bottom-left)
- Live axis value display with bar indicators and numeric readout
- Per-axis invert checkboxes and role dropdowns (throttle, yaw, pitch, roll, aux1, aux2, cameraAngle, none)
- Per-button role dropdowns (arm, reset, switchCamera, selectDrone1-3, cameraAnglePresetUp/Down, none)
- Edge-triggered button detection (fires on press, not hold)
- Camera angle system with preset angles (-10° to 50°) and continuous axis control
- Smooth camera angle interpolation in FPV view
- Per-controller mapping persistence via localStorage
- "No controller detected" message when no gamepad is connected

### Changed
- Removed hardcoded gamepad axis mapping (was wrong for Radiomaster Pocket)
- Stick display now uses configured axis roles instead of hardcoded indices
- Keyboard input remains as fallback, unaffected by controller mapping

## [0.1.1] - 2026-06-06

### Fixed
- Stick containers now render as squares instead of circles
- WASM state serialization now correctly converts glam types (DVec3, DQuat) to JavaScript objects
- WASM initialization deprecation warning resolved
- Added null checks in UI update to prevent crashes
- Added gamepad connection event logging for debugging

## [0.1.0] - 2026-06-06

### Added
- Initial project structure (Rust/WASM + Three.js frontend)
- Rust physics core with swappable engine trait
- SimplePhysics engine (gravity + thrust)
- Drone config types (frame, motors, props, battery)
- Controller input types (Mode 2)
- Three preset drones: Micro Whoop (65mm), CineLog35 V2 (3.5"), Mini Freestyle (5")
- Frontend: Vite dev server, Three.js renderer, gamepad input, FPV/SPV cameras
- Stick position overlay UI
- Centralized physics constants
