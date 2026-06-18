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

## IN-FLIGHT (launched 2026-06-19, off dev f6a3d77) — CHECK THESE ON RESUME
Worktrees under ../oc_race_wt/<slug>, branches feat/race-<slug>:
- **physics** (Opus) RUNNING — cinewhoop vibration root-cause + Rust fix (gyro LPF
  hypothesis); empty-air IMU/motor/current traces via headless harness; before/after for
  cinelog35_v2 (bad) vs nazgul5_v3 (good). Writes docs/research/cinewhoop-vibration.md.
  Affects flight feel → owner-validate. Check feat/race-physics for commits + report.
- **research** (Sonnet) RUNNING — writes docs/research/race-design.md (real racing rules,
  gate types+sizes, numbering/path-viz, tiny-race scale, 3-6 iconic tracks). Feeds the
  feature units below. Check feat/race-research.

## STAGED (worktrees exist, agents NOT yet launched — launch after research lands)
Off dev f6a3d77, branches feat/race-<slug>, ../oc_race_wt/<slug>:
- **gateviz** — gate numbering + path/next-gate visualization (race.js + new race-course-viz
  module + renderer hooks). Self-contained; can launch now.
- **racingline** (Opus, meaty) — optimal racing-line analyzer, toggleable, reuse path-
  prediction ribbon (rust predict_trajectory + the JS ribbon renderer), color-gradient by
  speed/throttle. Self-contained; can launch now.
- **racestart** — teleport-to-start + arm-lock/countdown/DQ (needs race-design.md rules).
- **tinyrace** — smaller-scale race course for tiny drones (needs race-design.md scale).
- (gate shapes #3 + track recreation #6 — fold into research-informed units, new worktrees.)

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
