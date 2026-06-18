# Auto-Loop Ledger

> Single source of truth for the autonomous code-health loop. READ FIRST on every wake.
> Operating rules: `/AUTONOMOUS_LOOP_PROMPT.md`. Keep this terse (bullets, not prose).
>
> **ORCHESTRATOR PROTOCOL (you own strategy + acceptance ONLY — never run tools on the tree):**
> each wake → read this → make strategic calls → spawn ONE fresh Director (it assesses ground
> truth, runs the wave, maintains this file) → await its report → delegate final-acceptance
> verification → checkpoint. If you reach for git/grep/sed/npm/Edit, you've overstepped.

## Window status
- captured at: 2026-06-17T23:44Z · window_end: 2026-06-18T02:24Z (≈ capture + "resets in 2h40m") · % used: 13
- window_start (= end − 5h): 2026-06-17T21:24Z
- derived: mins to reset = window_end − now · source: owner-reported snapshot
- 2026-06-18T00:15Z heartbeat: dashboard read FAILED (browser not logged in); using stored window_end ⇒ ~2h09m to reset. Wave-1 (5 units) done; still under-paced.

## Baselines (frontend/)
- vitest: 1512/1512 pass · 66 files · build: ok · captured 2026-06-17T23:44Z
- branch base: dev @ 622aa0c6d17687f514af1cdc7cbe32b3c9b288a5
- integration branch: auto/integration @ 6807e15 (worktree ../oc_auto_wt/integration) — 1533/1533 tests, build ok, 5 units merged, merge-base verified = dev 622aa0c. NOT pushed/merged to dev — awaits owner.
- note: master = last tagged release (v0.8.0); dev = live mainline the loop builds on
- node: v25.8.1 · test cmd: `npm test` (= vitest run) from frontend/
- NOTE: this checkout's frontend/node_modules had a broken vitest symlink; fixed via `npm install`
  2026-06-17T23:43Z. Fresh worktrees off dev will need their own `npm install`.

## In-flight (the concurrent pool — one row per active unit)
- WAVE 2 launching: test-flight-actions, test-drone-state, fix-objects3d-const-expr + 2nd discovery pass

## Queue (prioritized)
- [ ] fix-no-empty-pattern — 7 eslint `no-empty-pattern` errors across ~7 files; mechanical but spread footprint (serialize carefully) — S
- [ ] (candidate hotspots: renderer.js 1883, world-layout.js 1161, training.js 1075, main.js 997)

## Discovery findings (2026-06-18, from Sonnet pass — source units)
- #1 yaw-spin-drill-stuck (bug, main.js): trainingState omits yawRateDegSec → evaluateYawSpin always 0% → in main-bug-fixes
- #2 training-hud-nan (bug, training.js:807) → in training-hud-fixes
- #3 training-result-text-hover-only (bug, training.js:836-867) → in training-hud-fixes
- #4 replay-wrong-velocity-field (bug, state field is linear_velocity not velocity; replay-recorder.js:43, replay-player.js:135, test masks it) → in replay-velocity-fix
- #5 dup-speed-magnitude (dup, main.js:647/650/883/945) → in main-bug-fixes
- #6 dead-axisWidth (renderer.js:513) → in renderer-cleanup
- #7 dead-ghost-material-guard (renderer.js:1607/1616, needs-verify) → in renderer-cleanup
- #8 droneConfigs-leak (renderer.js removeDrone missing delete, needs-verify) → in renderer-cleanup
- #11 addterrain-dead-rows-sizeH (renderer.js:367-375, needs-verify) → in renderer-cleanup

## Done (newest first) — all on auto/integration @ 6807e15, gate-green, NOT pushed
- [x] training-hud-fixes — per-drill HUD + result text (no more NaN); +20 tests; commit a3c9d98; gate 1533/1533
- [x] add-eslint-prettier — ESLint 9 flat config + Prettier + 4 scripts; no source reformat; surfaced 78 issues; commit 26ceffc
- [x] replay-velocity-fix — record/replay `linear_velocity` end-to-end (was silently 0); +1 test; commit 802734d
- [x] renderer-cleanup — removed 3 dead-code items + fixed droneConfigs Map leak in removeDrone; commit f69eabc
- [x] main-bug-fixes — wired yawRateDegSec for yaw_spin drill (was stuck 0%) + speedMag DRY helper; commit bb47941

## Flags for human (e.g. needed Rust change, risky finding)
- auto/integration @ 6807e15 ready for owner review (5 units, 1533/1533, build ok). Owner pushes/merges to dev.
- eslint surfaced `no-constant-binary-expression` at frontend/src/objects-3d.js:469 — likely a real logic bug; wave-2 unit investigating.
- bulk JS→Rust migration candidates → docs/auto-loop/RUST-CANDIDATES.md (none catalogued yet)
