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
- **physics** — gyro-LPF hypothesis DISPROVEN + REVERTED. The harness proved a global PT1
  gyro LPF does NOT fix cinelog35_v2 vibration and makes it WORSE (pitch_rms 120→182,
  overshoot 16.5→37.6%) + changes feel for all drones. KEPT the diagnostic harness:
  `rust/examples/vibe_trace.rs` committed `3052747` on feat/race-physics (run:
  `cd rust && cargo run --example vibe_trace --release -- ../frontend/drones/<d>.json`,
  FPV_GYRO_LPF_HZ env for sweeps). REAL BUG (unsolved): cinelog35_v2 hover = PITCH-ONLY
  limit cycle ~120 deg/s, motorSat 31%, 75A; roll stays ~0.6. Symmetric inertia (Ixx==Iyy),
  symmetric mixer, and EVEN symmetric gains still blow up pitch only — energy injected
  asymmetrically into pitch. Reproduces owner's exact complaint. Suspect: motor electrical
  model (75A@45% is ~4x too high for a real cinewhoop) driving saturation→limit-cycle, or a
  genuine engine pitch/roll asymmetry. Opus agent **a794975a02d77ae0c** RUNNING to root-cause
  + fix + write docs/research/cinewhoop-vibration.md. Gate: pitch_rms ≤~5, sane current,
  nazgul unchanged. VERIFY WITH HARNESS BEFORE MERGE — last fix was confidently wrong.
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

## WAVE 3 IN-FLIGHT (off dev 90011c4)
- **gateshapes** RUNNING agent **a27ed19e59f85a056** (Opus, feat/race-gateshapes, worktree
  ../oc_race_wt/gateshapes) — gate `type`/`shape` field (square/round fly-through vs flag/pylon
  turn-marker scored by side); distinct rendering; turn-marker scoring in race.js; flag gates
  authorable in course data. Backward-compatible (default = current square). Owner B3.
  >> BLOCKS track-recreation (UTT needs flag turn-markers). Verify + merge before launching #7.

## STILL STAGED (after gateshapes lands)
- **track-recreation** #6 — iconic tracks as bundled challenges (MultiGP UTT "standard candle"
  = 5 gates + 5 flags FIRST, then DRL archetypes). Additive to bundled-challenges/index.js.
- Possible: gate-shape orientation variants (tower/dive/launch), DRL LED-gate aesthetics.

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
