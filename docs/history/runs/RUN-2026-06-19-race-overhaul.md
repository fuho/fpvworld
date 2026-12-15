# Auto-Loop Ledger — resume point

> Single source of truth for the in-flight autonomous run. On resume: read this,
> check the worktrees/branches named below for committed agent results, then continue.
> (The prior code-health loop that this file used to track CONCLUDED + shipped as v0.9.0 —
> see memory [[auto-loop-ready-080]]. This is a NEW feature-focused run, 2026-06-19.)
> Standing mode: **AUTONOMOUS_LOOP_PROMPT.md, FEATURE-BIASED** — owner said "err on
> side of features not tests, we have way too many tests." Minimal tests: only for
> genuinely new logic, NO coverage padding.

## Standing constraints (always)
- NEVER touch the root checkout's working files except intentional `dev` merges; NEVER
  restart the owner's `:3000` dev server. All agent work in worktrees (sibling dirs).
- Agents: no server/port, don't `git add node_modules`, commit with trailer
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`, do NOT push.
- Perf/map-doc tests are FLAKY under high parallelism — a red gate while many agents run
  is usually those; re-gate clean once the fleet drains. (see memory autoloop-wide-run-gotchas)
- node_modules in each worktree is a symlink to root's; strip it if an agent commits it.

## dev state
- `dev` HEAD `f6a3d77` — contains EVERYTHING from the wide sprint (26 code-health units +
  19 bug fixes) AND the tuning epic (rate graphs, calibrated tuner, applied PIDs) AND
  built-in Default/Sport/Cruise tunes dropdown. 3533 vitest green, build ok, cargo --lib 255/0.
  **NOT PUSHED** (owner pushes). dev is far ahead of master (v0.9.0).
- Recent tuning iteration on dev: applied calibrated balanced PIDs to all 11 drones
  (`1fcdb81`), then REVERTED air65/cinelog35/cinelog35_v2 to stock (`6073493`) after the
  owner flight-tested vibration. Built-in tunes merged (`f6a3d77`).

## Drone selector order (owner refers to "drone num row N"; main.js spawn order)
1 micro_whoop · 2 cinelog35 · 3 mini_freestyle · 4 air65 · 5 chimera7_pro ·
6 cinelog35_v2 · 7 evoque_f6 · 8 ft5_mkii · 9 helion10 · (10 nazgul5_v3 · 11 toothpick_3in)

## OWNER FEEDBACK driving current work (2026-06-19)
**A. Vibration (top pain):** small ducted whoops/cinewhoops vibrate even at STOCK PIDs.
Worst = #6 cinelog35_v2: vibrates at any throttle, draws crazy current, barely responds to
throttle (motors saturated fighting a limit cycle). #2 cinelog35, #4 air65 also buzz.
Bigger craft fine. Owner hint: "testable in empty air applying various inputs + observing
IMU traces." LEADING HYPOTHESIS: the LIVE PID loop runs on under-filtered gyro (no BF-style
gyro lowpass before P/D); add one.

**B. Race overhaul (features):**
1. Teleport user to race start; lock arming until countdown (or DQ/penalty on early arm /
   missed gate). Research real rules (MultiGP/DRL).
2. Make gate order/number + the path through them OBVIOUS (numbers, arrows, next-gate hi).
3. Gate shapes square vs circle — meaning/standards? Document + use.
4. Optimal-path ANALYZER per drone (toggleable racing line; REUSE the path-prediction
   ribbon; color gradient blue→white→red = brake→hold→accelerate, or speed gradient).
5. Smaller-scale race for the tiny drones.
6. Research real race events + recreate iconic tracks in-game.

## SECOND-SESSION UPDATE (2026-06-19, after /clear resume) — current truth
The pre-/clear physics+research agents partly survived. State now:
- **research** DONE → `feat/race-research` @ `fa31a19` (docs/research/race-design.md:
  rules, gate prefab table w/ sizes, tinywhoop 1:4 scale + min-opening clamp, 6 iconic
  tracks incl. MultiGP UTT "standard candle" + DRL archetypes). Ready to feed features.
- **physics** DONE+MERGED to dev `a437b9d`. See memory [[cinewhoop-vibration-fix]] for the
  full story. TL;DR: two independent agents converged → root cause = gyro **transport delay**
  (2-sample/2ms → phase lag → marginal-stability limit cycle on low-inertia cinewhoops); the
  axis is a RED HERRING. Fix = imu.rs delay_samples 2→1 + symmetrize cinelog35_v2 pitch +
  toothpick yaw P 140→60. Gyro-LPF hypothesis DISPROVEN (adds lag, worse). Verified via
  vibe_trace harness (cinelog35_v2 75A/31%→4A/0%/clean; nazgul unchanged), cargo --lib 255/0,
  fingerprints 10/10, **wasm pkg rebuilt+committed** (fd3eb6d). ⚠ GLOBAL FEEL CHANGE,
  UNVALIDATED — full-throttle perf up ~2x fleet-wide; owner must flight-test, may revert.
- **gateviz** DONE+MERGED to dev `7f10f54` — frontend/src/race-course-viz.js, toggle '-'.
- **racingline** DONE+MERGED to dev `3ecece1` — frontend/src/racing-line.js, toggle '='
  (HOTKEY DECONFLICTED: both viz agents claimed '-' in parallel; I moved racing-line to '=' at
  merge — KEY_MAP/ROLE_ACTIONS/README/help-overlay). vitest 3567 green on dev.
  >> LESSON: parallel UI agents collide on hotkeys; assign distinct keys up front next wave.

## WAVE 2 DONE+MERGED to dev (both clean, no race.js conflict — both avoided editing race.js)
- **racestart** MERGED `90011c4` — frontend/src/race-start.js (Staging→Armed→RandomHold→Tone→
  Live + arm-lock via flight-actions toggleArm + main.js throttle clamp + early-start DQ).
  NOTE: missed-gate +5s helpers shipped but NOT wired (RaceTracker's strict in-order backtrack
  is the active behavior); owner can opt into +5s model. main.js auto-merged w/ tinyrace clean.
- **tinyrace** MERGED — frontend/src/course-scale.js (0.25 scale + 0.40m min opening clamp) +
  "Whoop Bowl" bundled challenge, selectable in course picker (advisory star for whoops).
- dev now `90011c4`; vitest **3625 green**, vite build clean. All of owner B1/B2/B4/B5 shipped.

## WAVE 3 DONE+MERGED — gateshapes (B3) to dev `7aa7ad6`
- frontend/src/gate-types.js (SSOT) + gate-mesh-factory.js: gate `type`/`side`/`tag`; two
  scored archetypes (fly-through plane-cross vs flag/pylon pass-correct-side + WRONG SIDE
  banner). Backward-compatible (typeless→square). New "Flag Chicane" course + `flag()` helper.
  vitest 3668 green. >> ALL owner B1-B5 + B3 now SHIPPED to dev.

## WAVE 4 DONE+MERGED — tracks (B6) to dev `d7b74dc`. >> OWNER PUNCH LIST B1-B6 COMPLETE.
- 4 iconic bundled courses: MultiGP UTT (5 gates+5 flags, the standard candle), Allianz Stadium
  (8 gates climbing into stands, DRL shaped gates + LED finish), BMW Welt Showroom (7 gates, two
  levels), Gates of Hell (8-gate vertical gauntlet to 22m). vitest 3729 green.

## WAVE 5 DONE — INTEGRATION VERIFY: ALL 6 FEATURES PASS, ZERO BUGS (Playwright, port 4317)
- Confirmed end-to-end: app loads clean (0 console errors), all 6 new courses enumerate+load,
  '-'/'=' overlays toggle INDEPENDENTLY (collision fix verified via window.fpvLoopState),
  race-start BLOCKS arming pre-tone, tiny race loads small-scale, flag vs fly-through gates
  render distinctly. Couldn't fly (no gamepad injection) — verified up to the armed-takeoff gate.
  verify worktree + branch + screenshots removed; root checkout clean.
- NOTE: owner's :3000 runs dev w/ HMR → all merges (incl. cinewhoop wasm) already hot-reloaded
  into their sleeping session.

## WAVE 6 DONE+MERGED — DRL LED gate aesthetics (polish) to dev `f99bfea`
- Emissive gate frames + glowing flag panels, accent resolution (explicit > course theme >
  course-order hue > LED cyan), white-hot checkered hero FINISH gate. 4 iconic tracks themed.
  Bloom-safe. Backward-compatible. vitest 3748.

## WAVE 7 DONE+MERGED — adversarial bug-hunt + FIXES to dev `d4b1985`
- Read-only bug-hunt (agent ab8b79ec) of the dynamic paths the browser verify couldn't fly
  found 4 REAL gameplay bugs; I fixed + regression-tested all 4 (branch fix/race-logic):
  - M1 (crit) race.js: one tick crossing two gate planes (lag/teleport/fast pass) stalled the
    lap forever — update() now loops crossings, bounded to one lap. +regression test.
  - M2 race-start.js: 2nd-offense DQ was structurally unreachable — de-dup flag now clears on
    settle-back-to-pad. Rewrote the test to the real path.
  - M3 main.js: RaceStart singleton never cleared → DQ leaked into later free-fly. Added
    _endRaceStart() on finish/DNF.
  - M4 main.js+race-start.js: pause let the wall-clock hold expire → countdown desync. Added
    RaceStart.pauseShift(dt); early-start suspended while paused.
  - m5/m6 (missed-gate +5s unwired) left by-design. vitest 3749 green.
- ⚠ INCIDENT + RECOVERED: a `git add -A` in the racefix worktree committed its node_modules
  SYMLINK, merged to dev, and clobbered the root's real install with a self-symlink. Fixed:
  untracked it (`49a11ac`), `npm ci` restored it, `.gitignore` now also ignores slash-less
  `node_modules`. See memory [[worktree-node-modules-symlink-trap]] — NEVER `git add -A` in a wt.

## STATUS: OWNER PUNCH LIST B1-B6 + cinewhoop fix COMPLETE, VERIFIED, POLISHED, BUG-FIXED.
dev @`49a11ac`, vitest 3749 + rust 255 green, builds clean, 33 commits since run base f6a3d77.
All ../oc_race_wt/* (physics/research/gateviz/racingline/racestart/tinyrace/gateshapes/tracks/
ledgates) are MERGED — safe to `git worktree remove`. racefix removed already.
Remaining candidate work (lower value, owner-driven): cinelog35/air65 roll-step retune (FEEL),
missed-gate +5s wiring, gate orientation variants, refactor large race.js/main.js.

## AFTER WAVE 4 (owner punch list complete) — candidate next work
- Polish: gate orientation variants (tower/dive/launch tags exist, not yet used in layouts),
  DRL LED-gate aesthetics, race-start +5s missed-gate model (currently strict-backtrack only).
- Documented physics residual: cinelog35/air65 roll-STEP overshoot retune (separate from the
  shipped hover fix; feed the headless tuner) — FEEL change, owner should drive.
- User OK'd refactoring when out of features. Candidates: race.js is getting large (RaceTracker
  + start + viz hooks); consider extracting. VERIFY nothing breaks (3668 tests).

DISJOINTNESS: keep gateviz (gate labels/course-viz) and racingline (prediction ribbon /
new analyzer module) on separate modules; minimize renderer.js edits in both to avoid
conflict. Serialize anything touching race.js.

## NEXT ACTIONS on resume
1. Check feat/race-physics + feat/race-research results (git log / reports). Merge physics
   fix into dev only after gating (cargo native+wasm) — it changes feel, flag for owner test.
2. Merge race-design.md; then launch gateviz + racingline (now) and racestart + tinyrace
   (using the doc's rules/scale). Then gate shapes + track recreation.
3. Integrate each gated-green feature into dev (disjoint, serial). Owner playtests; iterate.

## Housekeeping
- 37 stale worktrees from prior waves under ../oc_auto_wt/* and ../oc_tuning_* — all merged
  to dev, safe to remove. OWNER CLEANUP PENDING ("clean up" → `git worktree remove` + delete
  merged auto/* branches). The 6 new ../oc_race_wt/* are ACTIVE — do not remove.
- Run record of the prior sprint: docs/auto-loop/RUN-2026-06-18-wide-sprint.md.

---

## 🏁 RUN CLOSED — 2026-06-19 (final state; this section supersedes "PENDING" notes above)
The autonomous loop paused ~02:48 and did NOT auto-resume after the token-window reset
(see memory [[auto-loop-resume-gap]] — ScheduleWakeup maxes at 1h, can't bridge a multi-hour
reset). Owner resumed manually and closed the run:

- **Punch list B1–B6 + cinewhoop fix:** ALL shipped to `dev` @ `49a11ac` (unpushed at close).
  vitest 3749 + cargo --lib 255 green, vite build clean, browser-verified (0 bugs), adversarially
  bug-hunted (4 gameplay bugs found + fixed, waves above). CHANGELOG `[Unreleased]` written.
- ⚠ **Cinewhoop gyro-delay fix is a GLOBAL FEEL CHANGE, still UNVALIDATED** — pending owner
  flight-test, may be reverted. Full story: memory [[cinewhoop-vibration-fix]].
- **Worktree cleanup DONE:** removed all 46 stale worktrees (oc_auto_wt/*, oc_race_wt/*,
  oc_tuning_*) + their 46 branches — each verified contained in `dev` before deletion. Rescued
  2 docs-only branches first (commit `99971c4`: docs/tuning/autotune-and-tuning-analysis.md +
  docs/research/race-design.md). Repo now = root worktree + `dev`/`master` only.
- **Branch state at close:** origin/dev = `f924707` (owner pushed), local `dev` ahead 1 (the
  rescue commit, unpushed). No crons existed.
- **Candidate next work (lower value, owner-driven):** cinelog35/air65 roll-step retune (FEEL),
  missed-gate +5s wiring, gate-orientation layout variants, refactor large race.js/main.js.
