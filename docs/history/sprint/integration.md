# Sprint Integration Log

Branch: `sprint/integration` (based on `dev` HEAD `04886c8`)
Integration started: 2026-06-14 02:45
Integration completed: 2026-06-14 03:10

---

## Merge Order

1. sprint/esc-physics — Rust ESC layer, drone JSONs, tuning panel
2. sprint/validation — physics validation harness (goldens re-baselined after ESC)
3. sprint/race-loop — full racing loop, leaderboard, finish screen, course picker
4. sprint/audio — wind/Doppler/weather audio (Bank C)
5. sprint/ux — calibration wizard, keymap-view, tips
6. sprint/world — Warehouse Bando + Forest Canyon scenes + scene picker
7. sprint/vis — cinematic DoF/bloom, sky dome, render-quality panel, photo mode
8. sprint/telem — step-response panel, spectral PSD view, FFT engine
9. sprint/replay — ring-buffer recorder + scrubber player

---

## Hotkey Deconfliction

### Pre-merge collision analysis

| Key | Claimed by (base)   | Claimed by (sprint) | Action taken                      |
|-----|---------------------|---------------------|-----------------------------------|
| K   | sun-panel (menu-only, NOT in KEY_MAP) | ux: toggleKeymapView | Keep K for ux ✓ (sun is menu-only) |
| K   | (above)             | telem: toggleSpectralView | Reassign telem K → `Slash` (/) |
| T   | tuning (menu-only, NOT in KEY_MAP) | telem: toggleStepResponseView | Keep T for telem ✓ |
| T   | (above)             | replay: toggleReplayPanel | Reassign replay T → `Backquote` (`` ` ``) |
| O   | autotune (menu-only, NOT in KEY_MAP) | vis: togglePhotoMode | Keep O for vis ✓ |
| Q   | (free)              | vis: toggleRenderQuality | Keep Q for vis ✓ |

### Course picker key (race-loop TODO)
`window.fpvOpenCoursePicker` had no keybinding. Added `KeyE` → `openCoursePicker`
(E was free). Wired in flight-actions.js via window.fpvOpenCoursePicker delegate.

### Final authoritative KEY_MAP (complete, post-integration)

| Code         | Action                 | Feature/source         |
|--------------|------------------------|------------------------|
| Space        | toggleArm              | base                   |
| KeyR         | reset                  | base                   |
| KeyV         | switchCamera           | base                   |
| KeyM         | toggleAudio            | base                   |
| KeyF         | toggleFullscreen       | base                   |
| KeyN         | cycleFlightMode        | base                   |
| KeyB         | toggleAirmode          | base                   |
| KeyG         | toggleGodMode          | base                   |
| KeyU         | toggleTurtleMode       | base                   |
| KeyL         | downloadBlackbox       | base                   |
| KeyP         | togglePause            | base                   |
| KeyY         | cyclePrediction        | base                   |
| KeyH         | toggleHud              | base                   |
| KeyX         | cycleFpvFilter         | base                   |
| KeyJ         | cycleTune              | base                   |
| KeyT         | toggleStepResponseView | telem (T free: tuning is menu-only) |
| Slash        | toggleSpectralView     | telem (was K, deconflicted) |
| KeyZ         | toggleOsd              | sprint/base            |
| KeyI         | toggleMinimap          | sprint/base            |
| Semicolon    | toggleAmbientAudio     | sprint/base            |
| Quote        | cycleCinePreset        | sprint/base            |
| KeyQ         | toggleRenderQuality    | vis                    |
| KeyO         | togglePhotoMode        | vis (O free: autotune is menu-only) |
| Comma        | screenshot             | sprint/base            |
| Period       | toggleClipRecording    | sprint/base            |
| BracketLeft  | toggleGhostRecord      | sprint/base            |
| BracketRight | toggleGhostPlay        | sprint/base            |
| Backslash    | raceReset              | sprint/base            |
| KeyE         | openCoursePicker       | race-loop (NEW, was unbound) |
| KeyK         | toggleKeymapView       | ux                     |
| Backquote    | toggleReplayPanel      | replay (was T, deconflicted) |
| Digit1-9     | selectDrone0-8         | base                   |

Panel hotkeys handled OUTSIDE input.js KEY_MAP (menu/TX roles only):
- C: configurator, K: sun panel, O: autotune, T: tuning panel
(These are NOT in KEY_MAP — flight hotkeys above have no conflict with them.)

---

## Merges

### 2026-06-14 02:47 — sprint/esc-physics

Clean merge (--no-ff). 23 files changed. Adds rust/src/esc.rs, updates
physics/realistic.rs, all 11 frontend/drones/*.json, tuning-panel.js,
BETAFLIGHT_ALIGNMENT.md, rust/pkg.

No conflicts.

### 2026-06-14 02:47 — Data fixes (F-03, F-04)

**F-03 (mini_freestyle.json)**: max_thrust was placeholder 3.5 N/motor — drone
sinks at full throttle. Corrected to 7.848 N/motor (TWR ≈ 4.9:1 at 650 g).
Reference: toothpick_3in = 4.709, cinelog35 = 9.081. 5" freestyle with 2450KV
55g motors on 4S is consistent with ~7.8 N/motor at full load.

**F-04 (helion10.json)**: idle_current_a was 2.5 A/motor (4× = 10 A idle on 8Ah
pack → 2.9 min simulated vs 30 min spec). Corrected to 0.35 A/motor. Reference:
idle draw for 900KV large brushless at low throttle is 0.2-0.5 A.

F-01 (throttle_curve) and F-02 (armed-asymmetry) not addressed — physics-layer
changes outside the data JSON scope.

### 2026-06-14 02:48 — sprint/validation

Clean merge. Adds rust/tests/validation_fingerprint.rs (10 golden snapshot
tests) and rust/tests/validation_metrics.rs (23 tolerance-range tests).

### 2026-06-14 02:50 — Fingerprint re-baseline

All 9 fingerprint goldens failed post-ESC-physics (expected per brief). The ESC
layer (response_time, deadband) reduces peak RPM by ~10-20% in the 1-s burst
test — physically correct (ESC lag limits spin-up speed).

Per-drone RPM shift (pre-ESC → post-ESC):
- micro_whoop: 37335 → 29960 (−20%)
- cinelog35 preset: 29752 → 25033 (−16%)
- cinelog35_v2: 23617 → 20118 (−15%)
- mini_freestyle.json: 17294 → 10737 (−38%; ESC lag + F-03 max_thrust fix)
- mini_freestyle preset: 17294 → 15174 (−12%; ESC lag only, preset not updated)
- nazgul5_v3: 20567 → 18211 (−11%)
- ft5_mkii: 20752 → 18089 (−13%)
- evoque_f6: 14636 → 12304 (−16%)
- helion10: 13099 → 13194 (+1%; F-04 idle fix offset, minimal net change)

Goldens updated to actual values. validation_metrics: all 23 pass unchanged
(TWR/hover/climb/flight-time tolerances not breached). No tolerance widening.

### 2026-06-14 02:52 — sprint/race-loop

Clean merge. Adds race-modes.js, leaderboard.js, finish-screen.js,
course-picker.js; extends race-hud.js, main.js. window.fpvOpenCoursePicker
exposed. Key binding for course picker added in final hotkey pass (KeyE).

### 2026-06-14 02:53 — sprint/audio

Auto-merged (main.js auto-resolved). Adds wind-audio.js, doppler.js.
updateWindAudio + computeDopplerFactors wired in runFrame.

### 2026-06-14 02:53 — sprint/ux

**Conflict: main.js** (import block). Race-loop imports (HEAD) vs UX imports.
Resolution: UNION — kept both import groups back-to-back.

input.js: KeyK → toggleKeymapView (clean, K is free).

### 2026-06-14 02:55 — sprint/world

Auto-merged. Adds bando-layout.js, canyon-layout.js. Scene picker via
`?scene=bando|canyon` URL param.

### 2026-06-14 02:56 — sprint/vis

**Conflict: main.js** (module-level state). Race-loop vars (HEAD) vs `skyDome`
var. Resolution: UNION — kept both.

**Conflict: flight-actions.js** (imports). audio `enableWindAudio` (HEAD) vs
vis `togglePhotoMode`. Resolution: UNION — kept both imports.

input.js: KeyQ → toggleRenderQuality, KeyO → togglePhotoMode (both free).

### 2026-06-14 02:59 — sprint/telem

Auto-merged (main.js + flight-actions clean). **input.js had duplicate KeyK**
(auto-merge kept both telem's `toggleSpectralView` AND ux's `toggleKeymapView`
both under KeyK). Fixed: telem `toggleSpectralView` reassigned to `Slash` (/);
ux `toggleKeymapView` keeps K.

telem KeyT (`toggleStepResponseView`) kept — T is free in KEY_MAP.

### 2026-06-14 03:05 — sprint/replay

**Conflict: input.js**: replay `KeyT → toggleReplayPanel` vs telem's `KeyT`.
Resolution: replay reassigned to `Backquote` (`` ` ``).
Also added `KeyE → openCoursePicker` (race-loop unbound gap filled here).

**Conflict: main.js** (import block): race-loop+ux imports (HEAD) vs replay
imports. Resolution: UNION.

**Conflict: main.js** (runFrame): skyDome update (HEAD) vs updateReplayPanel().
Resolution: UNION — both kept.

**Conflict: flight-actions.js** (imports): audio+photo-mode (HEAD) vs
toggleReplayPanel. Resolution: UNION.

**Conflict: flight-actions.js** (handlers): toggleKeymapView (HEAD) vs
toggleReplayPanel. Resolution: UNION — both handlers kept, comments updated.

Course picker handler added: `openCoursePicker` → `window.fpvOpenCoursePicker()`.

---

## Data Fixes Applied

| Finding | File                          | Change                                   |
|---------|-------------------------------|------------------------------------------|
| F-03    | frontend/drones/mini_freestyle.json | max_thrust 3.5 → 7.848 N/motor    |
| F-04    | frontend/drones/helion10.json | idle_current_a 2.5 → 0.35 A/motor       |
| F-01    | (not addressed — physics layer)| Recorded only                           |
| F-02    | (not addressed — physics layer)| Recorded only                           |

---

## WASM Rebuild

`cd rust && wasm-pack build --target web` — succeeded (wasm-pack 0.14.0).
Output: 292.75 kB (gzip: 126.41 kB). Committed to rust/pkg/.

---

## Final Test Results

| Suite              | Tests | Passed | Failed |
|--------------------|-------|--------|--------|
| cargo test (total) | 275   | 275    | 0      |
| npm test (vitest)  | 760   | 760    | 0      |
| npm run build      | —     | OK     | —      |

Cargo breakdown: 195 unit + integration, 16 esc tests, 2 preset, 15 collision,
10 fingerprint (re-baselined), 23 metrics, 14 world collider tests.

Build: bando chunk 604 kB (> 500 kB warning, cosmetic — pre-existing from
warehouse scene asset size). Not a build failure.

---

## Polish & Harden Pass — 2026-06-14 03:28

### E2E Smoke Fix (Task 1)

**Root cause 1 — Tutorial overlay**: `hasSeenTutorial()` checks localStorage
`fpv_tutorial_seen`; headless Playwright starts with empty storage so the
tutorial always showed on first run. The tutorial has `pointer-events: auto` and
covers the full viewport → intercepted the canvas click at `{x:640, y:400}`.

**Fix**: added `page.addInitScript()` before `page.goto()` to pre-set
`fpv_tutorial_seen='1'` in localStorage, suppressing the tutorial overlay.

**Root cause 2 — HUD windows**: `app-window[data-win="debug-info"]` (and other
HUD readout windows) has `pointer-events: auto` on the outer wrapper. This was a
secondary interceptor. Fixed by adding a `hud: true` option to `registerWindow()`
which stamps `data-hud=""` on the outer `.app-window`. A new CSS rule:
```css
.app-window[data-hud] { pointer-events: none; }
.app-window[data-hud] .win-titlebar { pointer-events: auto; }
.app-window[data-hud] .win-titlebar:hover { opacity: 1; }
```
makes HUD windows fully click-through while keeping their titlebars draggable
and closable. HUD windows affected: telemetry, debug-info (flight data),
debug-view, telemetry-chart, right-stack (status), sticks.

**Root cause 3 — Stale panel tests**: the smoke test asserted `display:block`
for `#config-panel` (C key) and `#tuning-panel` (T key). Both were moved to
menu-only (not in KEY_MAP) and now live in window-chrome wrappers which use
`display:flex` (not `display:block`) when open. Updated:
- Step-response view (T key → `toggleStepResponseView`, `data-win` wrapper check)
- Keymap view (K key → `toggleKeymapView`, direct display:block/none check)
- Added canvas `{ force: true }` refocus before second K press so the
  keymap search-box focus doesn't trap the close keystroke.

**Root cause 4 — Flight flakiness**: after the arm/disarm cycle the drone sits
at z≈0.366 m (terrain surface). The rAF loop may run during the sleep and tip
the drone, causing an immediate terrain-collision disarm on the first step(). 
Fixed by replacing `keyboard.press('Space') + sleep(100)` with direct API calls:
`disarm_drone()` + `reset_drone()` + `set_drone_position(id, 0, 0, 5)`. This
ensures the timed flight always starts upright at 5 m with zero velocity and
cold motors — deterministic regardless of rAF timing.

**e2e result**: `npm run e2e` exits 0; 3 consecutive green runs verified.

### Keymap Labels (Task 2)

Both `help-overlay.js` and `keymap-view.js` derive key labels dynamically from
the imported `KEY_MAP` (input.js). No hardcoded stale labels were found. The
5 deconflicted keys are all present in KEY_MAP:
- `Slash` → `toggleSpectralView`
- `Backquote` → `toggleReplayPanel`
- `KeyE` → `openCoursePicker`
- `KeyO` → `togglePhotoMode`
- `KeyQ` → `toggleRenderQuality`

All 5 are wired end-to-end through input.js → flight-actions.js handlers.
No label corrections needed.

### F-02 Armed-Asymmetry — Root Cause (Task 3)

**Not fixed — documented here per task instructions.**

`ControllerInput.armed` (set via `set_controller_input()` every 4 ms from
`main.js:isArmed()`) is stored in `controller.input.armed` but **never read
in `RealisticPhysics::step()`**. The `step()` function (realistic.rs:1013) only
looks at `self.state.armed` which is set by `engine.arm()` / `engine.disarm()`.

Two arming paths exist:
1. **WASM path** (works): `fpvSim.arm_drone(id)` → `Drone::arm()` →
   `RealisticPhysics::arm()` → `state.armed = true`
2. **Controller path** (dead): `set_controller_input(…, armed=true, …)` stores
   the flag in `ControllerInput` but `step()` ignores `input.armed` entirely.
   `rc_frame` latches `*input` at the RC link rate but none of
   `update_rc_link` / the `step()` body read `rc_frame.armed`.

**Fixing this requires deciding** whether `ControllerInput.armed` should become a
second arming path (toggle via stick switch, like a real radio), or whether the
field should be removed as dead code. Either option touches the arming flow in
non-trivial ways (e.g. arm-via-controller needs a stick-guard / arm-switch idiom
to avoid accidental arm). EPIC-PHYS owns this decision.

### Final Test Counts After Polish Pass

| Suite              | Tests | Passed |
|--------------------|-------|--------|
| cargo test         | 275   | 275    |
| npm test (vitest)  | 760   | 760    |
| npm run e2e        | —     | PASS   |

No physics tuning, PID/rate values, drone JSONs, presets, or test tolerances
were changed.

---

## Items for Human Review / Flight Test

1. **mini_freestyle preset vs JSON divergence**: JSON max_thrust fixed to
   7.848 N; Rust `presets/mini_freestyle.rs` still has old value. EPIC-PHYS
   should update the preset to match (or the F-03 fix is only half done).

2. **F-01 throttle_curve**: not addressed — physics layer change for EPIC-PHYS.

3. **F-02 armed-asymmetry**: `ControllerInput.armed` is dead in `step()`. See
   root-cause analysis above. Design decision for EPIC-PHYS before fixing.

4. **mini_freestyle.json vz=-0.48 m/s at full throttle** in fingerprint: the
   1-s burst test ends with drone still accelerating (ESC lag). Actual hover
   is fine (validation_metrics hover throttle passes). But worth a flight test
   to confirm the 5" feels right at real throttle levels.

5. **replay KeyT→Backquote**: in-app help-overlay and keymap-view auto-reflect
   the correct key (derived live from KEY_MAP). Any EXTERNAL documentation or
   onboarding text referring to "T for replay" needs updating.
