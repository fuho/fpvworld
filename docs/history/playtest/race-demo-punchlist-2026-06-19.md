# Race/Training Demo Playtest — Punch List (2026-06-19)

Owner playthrough feedback after the "feature-waves-b" autonomous run merged 7 race
features to `dev`. Most issues cluster into ~6 root-cause bugs. Confirms the run's own
lesson: these features shipped on builder self-tests (untrusted) and were never flown.

Severity: **P0** = race unplayable · **P1** = broken/wrong, plays but bad · **P2** = polish/feel.

---

## RESOLUTION (2026-06-19, same day) — P0 + P1 FIXED on `dev` (10 commits, unpushed)

Fixed in 4 parallel worktree clusters + 1 follow-up, all merged to `dev`, full green-gate
(vitest 3859, build, e2e, Rust 259 + world_collision 14) and browser-verified via verify-sim.

- **#1 stuck-arm** — `armNow()` was called before `sim.arm_drone()`; reordered so a failed arm
  can't advance the race phase, and arm-block now consults `canArm()`. (flight-actions.js)
- **#2 spawn-in-water** — spawn Z clamped to `max(pad,terrain,water)+margin`. Verified: staged
  at z=0.4 over water=-1. (main.js `stagingSurfaceZ`)
- **#3 / GATE_RUSH can't finish** — `checkRaceFinish` required `nextGate===0` (unreachable);
  now finishes on `lapCount>=1`. Verified: full 14-gate lap completes live. (race-modes.js)
- **#4 backwards spawn** — new `set_drone_yaw` Rust export; drone faces gate 0. (lib.rs, main.js)
- **#5 no gate collision** — race gates routed into the existing Rust gate-physics path
  (`set_gates`), full yaw/pitch/roll, open center passable. (world.rs, simulation.rs, lib.rs, main.js)
- **#6 buried/in-house/in-water gates** — raised buried gates; rerouted Flag Chicane off the
  settlement to the west flank. (bundled-challenges/index.js)
- **#7 Forest Canyon pad** — dive tube moved off spawn origin (0,0)→(0,-35). (canyon-layout.js)
- **#8 orientation** — TWO causes: (a) bundled courses already turn via `withYaw`; added
  `withBank()` for Whoop Bowl figure-8; (b) **the baked startup time-trial track (Rust
  `world.rs`) had its gate yaw NEGATED** — every opening mirrored off the line (6/14 backward).
  One-line sign fix. Verified: 14/14 gates now align, natural line clears the whole lap.
- **#10 HUD guidance** — gate numbers + next-gate highlight ON by default for races, off-screen
  next-gate chevron, prominent `GATE n/N` progress badge. (race-hud.js, renderer.js)

**STILL OPEN — P2 (deferred; not in the P0+P1 scope chosen this pass):** #11 crash toggle,
#12 training window chrome, #13 hover-hold Start dead, #14 hover-hold 2× size, #15 gate-sprint
more-gates/longer, #16 ideal-ribbon chevrons.

**Needs a quick visual sign-off when you next fly** (logic verified, look not eyeballed):
Island Circuit east arc gates float over open sea (cleared water but may read odd); Whoop Bowl
bank magnitude at small scale; chevron/badge placement feel; confirm the "all gates same way"
report is gone (it was the negated baked track).

---

---

## P0 — Blocking (cannot complete a race)

### 1. Stuck-arm bug — "asked to arm, pressed arm, countdown starts, drone never arms, can't arm again"
- Affects: Technical Slalom, MultiGP UTT, Allianz Stadium, BMW Welt (likely all countdown races).
- Root cause: `frontend/src/flight-actions.js:112` only checks `raceStart.dq`; it never calls
  `raceStart.canArm()` (race-start.js:116-119). The arm-handler / `armNow()` /
  `sim.arm_drone()` path (flight-actions.js:102-157) can desync: race phase advances
  STAGING→ARMED but the sim arm fails / `setArmed` never fires, leaving `isStaging` false
  AND drone disarmed → no path re-arms it. Needs exact-mechanism confirmation while fixing.
- Files: flight-actions.js:102-157, race-start.js:77-219, main.js:175-595.

### 2. Island Circuit spawns IN the water → instant crash on launch
- Teleports player in front of a gate, gravity drops drone below water level, arm+launch
  crosses water surface at speed → crash.
- Root cause: spawn offset from gate 0 with no terrain/water-height clamp.
  `main.js:576-589` sets position 6m behind gate 0 plane but does not clamp to ground/pad.
- Files: main.js:576-589, bundled-challenges/index.js:191.

### 3. Cannot finish a single race (detection)
- Compound: strict forward plane-crossing only (race.js:65-89), no gate collisions, plus
  spawn/orientation issues mean the drone often approaches gates wrong. Turn-marker
  wrong-side breaks progress (race.js:255).
- Files: race.js:65-89, 213-314.

---

## P1 — Broken but plays

### 4. Drone spawns BACKWARDS at the start line (most races)
- Root cause: `_armRace` calls `sim.reset_drone()` (zeros orientation) and sets position,
  but never applies a spawn yaw to face gate 0. Reads `g0.yaw_rad` only for the offset math.
- Files: main.js:576-589.

### 5. Gates have NO collision (fly straight through the frame)
- Root cause: custom race-course gates are only sent to the lap tracker
  (`race.setGates`) and renderer (`renderer.setGates`); they are NEVER passed to
  `set_world_colliders`. Only the 2 baked world gates have Rust physics.
- Files: main.js:535-545 (no collider call), main.js:334-339 (world colliders), rust/src/world.rs:470-530.

### 6. Gates placed inside/under world geometry & terrain
- Half-buried gates; gates inside a house; Island Circuit gate in water.
- Root cause: gate `center:[x,y,z]` are hand-authored in bundled-challenges with NO
  terrain-height clamp and NO collision-avoidance vs buildings.
- Files: bundled-challenges/index.js:125-428.

### 7. Forest Canyon — cylindrical object in the middle of the launch pad (drones inside it)
- Root cause: world asset overlaps the pad/spawn row. World-asset placement, not race data.

### 8. Gate orientation wrong
- First race: all gates oriented the same way. Whoop Bowl: gates not perpendicular to the
  ideal path; ideal ribbon never banks/twists (suggests "ideal drone" flew flat).
- Root cause: gate yaw derived once at authoring time from gate→next-gate vector
  (bundled-challenges/index.js:95-101); colinear/badly-authored gates stay mis-aimed.
  Pitch/roll only set on a few special gates.

### 9. "Ideal" racing line routes through solid geometry
- Flag Chicane: ideal path through a house, twice. Whoop Bowl: ideal line flat (no roll)
  through gates it should bank through.
- Root cause: racing line follows the (bad) gate data with no obstacle awareness.

### 10. Race HUD missing in-world guidance
- Gates not numbered, not highlighted.
- No indicator for which way / which gate is next (HUD text exists race-hud.js:179-184 but
  no in-world arrow/beacon; courseViz overlay defaults OFF).
- No prominent "passed X of Y" progress that the player actually noticed.

---

## P2 — Crash behavior, training, polish

### 11. "*** CRASH ***" should be toggleable, default OFF
- Annoying; forces constant re-arm. Want: only trigger when drone is genuinely
  non-flyable (prop destroyed/detached, battery detached), not on any hard contact.
- Current: hardcoded velocity/tilt thresholds in Rust
  (rust/src/physics/realistic.rs:192-195, 1364-1370; world.rs:14,502), overlay always-on
  (osd.js:350-352), forces DNF+disarm (main.js:848-859), any-contact = training fail
  (training-eval.js:219,258,314,392,465).
- Hook a toggle into settings-panel.js SETTINGS_SCHEMA (localStorage `fpvsim_*`).

### 12. Training window does not behave like other windows
- Blocks screen center, not draggable, not transparency-cyclable.
- Root cause: custom fixed-position card (training.js:295-305), not wrapped in the shared
  window-chrome system (window-chrome.js — drag handle, bg cycle solid/dim/transparent,
  persisted to `fpvwin_*`). Fix = wrap it.

### 13. Training "Hover Hold" → clicking Start does nothing
- Handler exists (training.js:186-198, buttons training-hud.js:157-159). Likely
  pointer-events/z-index or rebuild-after-bind issue. Needs live repro.

### 14. Hover Hold targets too small (feel impossible) — 2x the box size
- hover_hold_1 boxHalfM {1.5,1.5,1.0}; hover_hold_2 {0.8,0.8,0.5} (training-eval.js:40-76).
  Double all dimensions.

### 15. Gate Sprint — too few gates, time too short
- requiredGates:5, timeLimitMs:30000 (training-eval.js:78-90). Found only 4 gates in-world.
  Want more gates sprinkled around the map and a longer limit.

### 16. Add chevrons to the "ideal" ribbon (like the prediction ribbon)
- Racing-line ribbon is a flat band, no chevrons (renderer.js:673-748).
- Reuse trajectory chevron pool + per-sample orient logic (renderer.js:513-540, 585-664).

---

## Feel
Everything flies; feels hard — owner will keep flying before any feel verdict. No action yet.
