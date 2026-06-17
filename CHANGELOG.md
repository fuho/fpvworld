# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Release headers carry a date and time (`YYYY-MM-DD HH:MM`, local) from 0.5.0
onward, so the gap between releases reads as project velocity.

## [Unreleased]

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
