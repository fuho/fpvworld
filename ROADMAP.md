# Roadmap

Agreed sequencing (2026-06-10). Each track ends in a flyable, committed state.

## Track 1 — Flight feel (done 2026-06-10)
- [x] Per-preset aerodynamic drag (A9): ½·ρ·Cd·A·v² from preset values; retire
      global `LINEAR_DRAG_COEFF`/`QUADRATIC_DRAG_COEFF` placeholders
- [x] Per-preset FC tunes: PID gains derived from each craft's torque/inertia
      ratio; per-preset rates (whoop nimble, cinewhoop smooth, 5" fast)
- [x] Reduce passive angular damping in the realistic engine (PID does the work)
- [x] Stick deadzone in controller mapping (B2)
- [x] Live tuning panel (T key): edit rates/PID of the active drone mid-flight

## Track 2 — World & crashes (done 2026-06-11)
- [x] Ground friction + resting pose in physics, not just the renderer (A7):
      Coulomb friction, righting spring to the nearest flat pose (level or
      turtled), restitution bounce; contact scales with weight on the ground
- [x] Crash detection on hard impacts (disarm + crashed flag + red flash cue)
- [x] Gate collision: gates moved into the physics world (`world.rs`, torus
      colliders, simulation-level collision pass); renderer draws from the sim
- [x] Orbitable/zoomable global camera (OrbitControls, target tracks the
      active drone)

## Track 3 — Physics depth
- [x] Motor electrical model: back-EMF, winding resistance, rotor inertia
      (PHYSICS_IMPROVEMENTS.md phase 5) → honest current draw (2026-06-11)
- [x] Battery model (A6): voltage-vs-charge curve, sag under load, flight ends
      when empty; C-rating sets internal resistance (2026-06-11). Live V/I/P
      chart panel in the right-stack UI.
- [x] Propwash / turbulence on descent into own wake (VRS torque burble +
      thrust flutter, 2026-06-11)
- [x] Damped light, TPA, anti-gravity (ce3af74; default-off, T-panel BF FEATURES
      section; 2026-06-13)
- [x] Ground effect (image-rotor model in the engine; old `GROUND_EFFECT_*`
      constants deleted, 2026-06-11)

## Track 4 — World detail
- [x] Terrain: heightfield hills/valleys in the physics world, rendered from
      the same grid; slope-aware ground contact (2026-06-11)
- [x] ~~Scatter Kenney Nature Kit assets~~ superseded by the procedural
      asset library (now 46 generators in category modules under `src/assets/`,
      barrelled through world-assets.js) — see Tracks 6–7

## Track 5 — Betaflight alignment (done 2026-06-11)
- [x] Real BF rate curves: Actual Rates (default, center/max deg/s) + classic
      super-rate; presets at realistic max rates (whoop 670, cinelog 420,
      5" 800 deg/s); curve selector in the tuning panel
- [x] PID gains in BF-configurator units (exact PTERM/ITERM/DTERM/FF scales);
      honest units expose that toy-scale thrust/inertia needs huge numbers
- [x] I-term relax: BF setpoint-mode formulation (15 Hz lowpass, 40 deg/s
      threshold, roll/pitch only, I always allowed to unwind)
- [x] RC link model: input polling decoupled from monitor refresh (~250 Hz),
      FC latches frames at `rc_link_hz` (default 150), PT3 rc-smoothing
      between frames; measured controller update rate in the debug bar
- [x] Angle/Horizon flight modes on aux1 (3-pos), Air Mode toggle on aux2;
      keyboard F cycles modes, B toggles airmode; HUD mode indicator;
      gravity-vector leveling that also rights an inverted quad
- [x] Blackbox recorder: per-FC-loop recording (PID terms, gyro, setpoint,
      motors, RPM, battery), arm-to-disarm sessions, Betaflight .bbl export
      (L key) verified in Blackbox Explorer

## Blackbox / tuning — next
- [x] Log flight-mode flags as blackbox S frames (mode strip in the viewer)
      (2026-06-12; bits verified against Explorer fielddefs)
- [x] Blackbox replay rig for sound tuning: the `/audiolab` page feeds .bbl
      sessions through motor-audio.js with live knobs (2026-06-11), plus
      scripted synthetic profiles — hover/punch/flips/propwash/sweep — so no
      log is needed (2026-06-12)
- [x] Tune profiles (2026-06-13): named PID+rates snapshots per drone,
      swappable in flight (J key / TX `tune` switch / T-panel selector),
      persisted per drone and bundled into the config JSON export
- [x] In-sim autotune prototype consuming the recorder's raw buffer
      (2026-06-13): step-response analyzer (all axes, full PIDF) over
      get_blackbox_frames; rise/overshoot/settle/ringing/ssErr → suggested
      gains via transparent heuristics. Runs on a passive flight buffer or an
      active scripted acro test maneuver; analyze→suggest only (apply or save
      as a tune), no closed loop. O-panel with per-axis report + fit quality.
      Active test on later axes is best-effort (acro attitude accumulates);
      passive analysis of real flight is the reliable path
- [x] Headless native Rust auto-tuner (2026-06-21): `cargo run --bin autotune`
      optimizes P/I/D/FF on all axes via deterministic Nelder-Mead against the
      real sim plant (balanced/racy/smooth profiles); `--bbl` exports the tuned
      flight as a Betaflight `.bbl`. Closes the "headless tuner" design item
      (docs/tuning/autotune-and-tuning-analysis.md)
- [x] rc_link_hz / level strength / angle limit knobs in the tuning panel
      (2026-06-12)

## Cross-cutting / soon
- [x] Drone configurator panel (C key): edit mass/frame/motors/props/battery
      of the active drone live, tuning-panel style (2026-06-11)
- [x] Render drones at true physical size; visuals match colliders
      (2026-06-11)
- [x] Motor audio synthesized from per-motor RPM + load, adapted from
      `cowork/fpv_aeroacoustics_synth.html` (2026-06-11; M to toggle, auto-on
      at first arm; maxRPM = voltage×kv so sag drops pitch)
- [x] Perf readout: render FPS, sim steps/s, sim load % in the debug bar
      (2026-06-11; sim load ~0.1% at 1 kHz — plenty of headroom)
- [x] Frontend bugs: camera-angle axis mapping end-to-end (B1), gamepad
      index tracking (B6), geometry disposal (2026-06-11); WASM init promise
      cache (B5) was already correct on inspection
- [x] Housekeeping: Cargo.toml version sync (C1), CHANGELOG updates
      (2026-06-11)
- [x] Housekeeping: CineLog35 mass/TWR numbers (C3) — preset updated to real
      DRONES.md specs: 490 g AUW, 9.081 N/motor (TWR ≈ 7.6), PID rescaled

## Track 6 — Island world (done 2026-06-12)
- [x] Island map: fBm terrain, rim mountains, sea with visible water past the
      heightfield, concrete launch pad flush with the physics plateau
- [x] Procedural asset library (15 generators) + terrain-aware layout v2:
      footprint placement with plinths, valley-traced river with auto
      bridges, lane hamlets, connected roads/wires/fences/trees
- [x] World colliders live in the physics: the layout's ~3300 shapes cross
      into the Rust sim (`set_world_colliders`), so scenery actually collides
- [x] Real contact hull: body box (from drag areas) + four prop rims,
      impulse contacts, per-prop damage state
- [x] Sun by real solar geometry at São Miguel, Azores: K panel with
      date/time, quick times, ±12 h shift slider; day/night lighting and a
      drone-following shadow frustum (~3.5 cm/texel)
- [x] Static scenery batched into ~25 draw calls (was ~5000 meshes ≈ 22 ms
      of draw-call overhead per frame)
- [x] Rust gap tests: multi-drone add/remove lifecycle + terrain edge cases
      (cc0143a; 17 tests; 2026-06-13)
- [x] Track 6 world niceties: container depot polish, road texture/visibility,
      village layout (f2bb4fa; 2026-06-13)
- [x] Shadow coverage beyond 70 m of the drone (7556963; two-light cascade,
      600 m / 2048 px wide at 50% intensity; 2026-06-13)
- [x] Prop-damage visuals/HUD (74fe40f; thrust derating already existed;
      2026-06-13)

## Track 7 — Cockpit UX (done 2026-06-13)
- [x] All drones are JSON configs (`frontend/drones/*.json`, former wasm
      presets translated); the whole library spawns at startup on slots 1–8
- [x] Configurator auto-applies on field commit; per-row R + Reset All
      restore the drone's spawn-time config
- [x] Clean-feed mode (H): hide all HUD/UI except camera view + hint line
- [x] Every discrete action mappable to TX buttons/switches (roles derived
      from ROLE_ACTIONS — one map to extend)
- [x] FPV video-link filters (X, mappable): digital 720p and analog
      480-line CVBS looks, rendered at link-native resolution
- [x] Top menu bar (7a2c077): a registry-driven panel/feature launcher, every
      item also a TX-mappable action; a shared window-chrome gives panels and
      HUD readouts draggable/resizable titlebars with persisted state, plus
      fullscreen (c38fd78)
- [x] Asset library expanded 16 → 46 procedural generators, split into category
      modules under `src/assets/` behind a `world-assets.js` barrel; a `/library`
      (also `/assets`) 3D browser to eyeball each generator — 1 m grid + axis
      triad, size/collider readout, collider-wireframe overlay, seed re-roll;
      reachable from the Help menu (c38fd78)
