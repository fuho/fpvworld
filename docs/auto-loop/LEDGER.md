# Auto-Loop Ledger

> Single source of truth for the autonomous code-health loop. READ FIRST on every wake.
> Operating rules: `/AUTONOMOUS_LOOP_PROMPT.md`. Keep this terse (bullets, not prose).
>
> **ORCHESTRATOR PROTOCOL (you own strategy + acceptance ONLY — never run tools on the tree):**
> each wake → read this → make strategic calls → spawn ONE fresh Director (it assesses ground
> truth, runs the wave, maintains this file) → await its report → delegate final-acceptance
> verification → checkpoint. If you reach for git/grep/sed/npm/Edit, you've overstepped.

## Window status
- **2026-06-18 ~10:10Z — BETWEEN-RUNS CHECKPOINT (owner-driven).** auto/integration @ 8e13a4e MERGED into dev (merge `ea83517`, `--no-ff`, local only, NOT pushed); gate re-verified on the merged dev tree (1955/1955, build ok). Prompt then UPGRADED to the **ambition regime** (dev @ `313f936` — new §4a tracks/proof-bars, §6 e2e gate, §1 Research/Product lead). Owner will clear context + restart with a fresh usage read. dev tip = `313f936`, clean tree, nothing pushed.
- captured at: 2026-06-17T23:44Z · window_end: 2026-06-18T02:24Z (≈ capture + "resets in 2h40m") · % used: 13
- window_start (= end − 5h): 2026-06-17T21:24Z
- derived: mins to reset = window_end − now · source: owner-reported snapshot
- 2026-06-18T00:44Z (Director wave-2/3): dev moved 622aa0c→9b63271 (docs-only commits; pinned base KEPT at 622aa0c — safe). Window past stored end estimate; harness still serving budget. Widened fleet to fill window.
- 2026-06-18T03:04Z (Director wave-4): Playwright heartbeat FAILED (browser logged out → redirected to /login). Fell back to wall-clock vs owner-given reset ~02:19Z; harness still serving budget past it. Ran 4-wide fleet (3 impl + 1 discovery), then a 2-wide follow-on from discovery findings = 5 units total, all gated green + merged serially. Graceful stop: no half-done worktrees; all removed. Director exiting.
- 2026-06-18T08:00Z (Director wave-5/FINAL): Playwright skipped (not needed — window info stale, harness budget present). Ran 3-unit final wave, all gated green + merged serially. **Loop PAUSED for owner review.** No half-done worktrees; all removed. Director exiting.
- 2026-06-18T08:26Z (Director wave-1 of new 10-wave batch): Playwright skipped. Ran 3-wide fleet (discovery → 3 units). All gated green + merged serially. 1 merge conflict resolved (training.js dual re-export). No half-done worktrees; all removed. Director exiting.
- 2026-06-18T08:37Z (Director wave-2 of new 10-wave batch): Playwright skipped. Ran 3-wide fleet (1 bug-fix + 2 test units). All gated green + merged serially. No conflicts. No half-done worktrees; all removed. Director exiting.
- 2026-06-18T08:52Z (Director wave-3 of new 10-wave batch): Playwright skipped. Ran 3-wide fleet (1 renderer extraction + 2 test units). All gated green + merged serially. No conflicts (package-lock auto-resolved). No half-done worktrees; all removed. Director exiting.
- 2026-06-18T09:04Z (Director wave-4 of new 10-wave batch): Playwright skipped. Ran 3-wide fleet (3 test units). All gated green + merged serially. No conflicts (package-lock auto-resolved; source files byte-identical on integration). No half-done worktrees; all removed. Director exiting.
- 2026-06-18T09:22Z (Director wave-5 of new 10-wave batch): Playwright skipped. VALUE THIN — honest assessment: discovery found only 2 real units remaining. Shipped both: (1) fix-training-yaw-deg-fallback (real ESLint ERROR — constant nullishness in hudLabelText YAW_SPIN branch, silent NaN bug); (2) fix-dead-vars-cleanup (dead vars in world-layout/race-hud/bando-layout/course-picker/crash-particles/settings-panel). FM for training fix conflicted (branched from 622aa0c, targeted pre-refactor _updateHud); Director applied 1-line fix directly to integration's hudLabelText instead. Both merged; 1955/1955; build ok. **REMAINING VALUE IS VERY THIN** — see honest assessment below. No half-done worktrees; all removed. Director exiting.

## Baselines (frontend/)
- vitest: **1955/1955 pass · 85 files · build ok** — now ON DEV (post-merge, verified 2026-06-18T10:05Z).
- **NEXT-RUN pinned base: dev @ `313f936`** (= `ea83517` merge of the 36-unit batch + the upgraded prompt). Old pin 622aa0c (v0.8.0) is SUPERSEDED — its units are now in dev. Next Director: re-pin to current dev HEAD, verify merge-base, start a FRESH auto/integration off it.
- integration branch: **auto/integration @ 8e13a4e is CONSUMED (merged to dev `ea83517`).** The `../oc_auto_wt/integration` worktree still points at the stale 8e13a4e — next Director resets/recreates it off the new dev base.
- note: master = last tagged release (v0.8.0); dev = live mainline the loop builds on
- node: v25.8.1 · test cmd: `npm test` (= vitest run) from frontend/
- NOTE: this checkout's frontend/node_modules had a broken vitest symlink; fixed via `npm install`
  2026-06-17T23:43Z. Fresh worktrees off dev will need their own `npm install` (each does, harmless 0.4.0→0.8.0 package-lock version bump — units revert it to keep diffs clean).

## In-flight (the concurrent pool — one row per active unit)
- (none) — between-runs checkpoint after a 5-wave measured batch + owner merge to dev. Only the stale integration worktree remains (reset it next run).

## Queue (prioritized)
- [ ] **FIRST WAVE — run OPPORTUNITY discovery** (Research/Product lead, §1): seed a T2–T4 backlog (features/perf/refactors as SPECS with acceptance criteria). The static DEFECT well is dry (§3a — 3 bugless waves), so new value is forward-looking under the §4a ambition regime.
- [ ] **Stand up the RED-TEAM runtime bug hunt** (§3 defect stream): drive the app via Playwright to break it (fuzz inputs, malformed save/replay data, rapid mode switches) — doesn't deplete like static reading.
- [ ] (carried, T3) extract-renderer-hotspot — renderer.js ~1865 lines; drone-mesh/ghost/OSD clusters are class-bound → now ELIGIBLE as a **T3 harden-then-change** refactor (characterization tests → decompose), no longer a blocker.
- [ ] (carried, T0) test-buildLinkCtx — 6+ class-state deps; needs a Renderer mock or the T3 refactor above first.
- [ ] (carried, T0) test-fpv-filter-dsp — FpvFilter ctor instantiates THREE.js; needs WebGL mock; only if testable.
- [ ] (carried) discovery: fresh defect pass — remaining coverage targets less obvious (race-hud pure fns, audio-mixer).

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

## Done (newest first) — all merged on auto/integration @ 8e13a4e, gate-green, NOT pushed
### wave-5 of new 10-wave batch (2026-06-18) — 2 units, gate re-run on integration after each; no worktree conflicts (training FM fix conflicted — Director applied 1-line equivalent directly to integration; dead-vars merged cleanly)
- [x] fix-dead-vars-cleanup — removed confirmed dead variables (H860→_H860, acc, baseZ in world-layout.js; COLOR_OK destructure in race-hud.js; 4 unused imports in bando-layout.js; _pb in course-picker.js; _PARTICLES_PER_BURST in crash-particles.js; SCALE_DEFAULT import in settings-panel.js); commit d36a740 (branch) + merge 8e13a4e; gate 1955/1955 + build ok
- [x] fix-training-yaw-deg-fallback — REAL BUG: training.js hudLabelText YAW_SPIN branch had `(params.requiredRotations * 360) ?? 360` where the `?? 360` was unreachable (NaN is not null/undefined), silently producing NaN in the drill HUD label; fixed to explicit null check `params.requiredRotations != null ? params.requiredRotations * 360 : 360`; commit c797dc4 on integration directly (FM fix conflicted due to pre-refactor base); gate 1955/1955 + build ok
### wave-4 of new 10-wave batch (2026-06-18) — 3 units, merge-base all = pinned 622aa0c, gate re-run on integration after each merge; no conflicts (source files byte-identical on integration; package-lock auto-resolved)
- [x] test-gate-editor-pure — +22 edge-case tests extending existing gate-editor.test.js (gate-editor.test.js already existed at pinned base with 47 tests; FM added 22 more for OOB boundaries, zero-delta, atan2 heading math, serialization edge cases); commit 6d2cac4; merge c9864f2; gate 1955/1955 + build ok
- [x] test-fpv-camera-helpers — +25 tests for normalizeCameraConfig (defaults/partial/format validation), formatAspect (4:3/16:9/unknown), makeFpvCamera (PerspectiveCamera construction, near/far, userData), applyFpvProjection (diagonal→vertical FOV math, aspect selection); fpv-camera-helpers.js extracted in wave-3 with no tests until now; commit dbd23a2; merge 9d5d057; gate 1933/1933 + build ok
- [x] test-training-medals-pure — +22 tests for MEDAL_GLYPH/MEDAL_COLOR constants + medalFor (gold/silver/bronze thresholds, boundary, no-match null) + nextTierDelta (improvement delta, already-best, empty tiers); training-medals.js extracted in wave-4-prior with no tests until now; commit 8dc196f; merge 7523bf4; gate 1908/1908 + build ok
### wave-3 of new 10-wave batch (2026-06-18) — 3 units, merge-base all = pinned 622aa0c, gate re-run on integration after each merge; no conflicts (package-lock auto-resolved)
- [x] extract-fpv-camera-helpers — PURE REFACTOR: extracted 4 FPV camera math functions (_normalizeCameraConfig, _makeFpvCamera, _applyFpvProjection, _formatAspect) from renderer.js → new fpv-camera-helpers.js w/ back-compat thin delegators in renderer.js; renderer.js 1883→ -37 lines; commit 4aed9ff; merge eb2d21b; gate 1886/1886 + build ok. setFpvCameraConfig class method unchanged (still on Renderer class).
- [x] test-controller-mapping-pure — +25 tests for applyDeadzone (deadzone rescale math, 11 cases) + valueToColor ([-1,1]→RGB gradient, 14 cases); both functions exported; new controller-mapping-pure.test.js; commit ce9e9ce; merge 2c48897; gate 1862/1862 + build ok.
- [x] test-course-picker-pure — +24 tests for _boardHasGhostForCourse (null safety, key matching, length guard) + _getBestGhostSamples (null, no-ghost, fastest-selection); both functions exported; new course-picker-pure.test.js; commit c1221b9; merge 4aaeafd; gate 1886/1886 + build ok.
### wave-2 of new 10-wave batch (2026-06-18) — 3 units, merge-base all = pinned 622aa0c, gate re-run on integration after each merge; no conflicts
- [x] test-training-eval — +53 tests for training-eval.js (EvalType/DRILL_STAGES/isInsideHoverBox/evaluateHoverHold/GatePass/SpeedBurst/YawSpin/WaypointRun/DrillObjective); new training-eval.test.js; commit c52631a; merge d8cffe2; gate 1837/1837 + build ok
- [x] test-motor-audio-state — +27 tests for motor-audio.js state management (getMotorAudioState shape, setMotorAudioPaused/setMotorMasterMuted/setSynthMonitorGain with stubbed AudioContext); new motor-audio-state.test.js; commit 198d618; merge 9faedcd; gate 1783/1783 + build ok
- [x] fix-world-layout-river-null — defensive null guard in traceRiver() before `let [x, y] = seed` (crash if groundH returns non-finite for all 48 scan points); waterfall findIndex already correctly guarded (no change needed); world-layout.js +1 line; commit aa3459c; merge 7b05a27; gate 1756/1756 + build ok
### wave-1 of new 10-wave batch (2026-06-18) — 3 units, merge-base all = pinned 622aa0c, gate re-run on integration after each merge; 1 conflict resolved (training.js dual re-export)
- [x] test-training-drills — +33 tests for loadDrillBest/saveDrillBest/getDrillSequenceStatus/isDrillAvailable in training.js (pure DI storage fns); new training-drills.test.js; commit b7af90b; merge a32f320; gate 1756/1756 + build ok
- [x] extract-training-eval — PURE REFACTOR: extracted EvalType/DRILL_STAGES/isInsideHoverBox/evaluate* (~516 lines) from training.js → new training-eval.js w/ back-compat re-exports; training.js 1125→569 lines; merge conflict with training-medals re-export resolved cleanly; commit 0326a88; merge a2327e8; gate 1723/1723 + build ok
- [x] test-motor-audio-params — +19 tests for motor-audio.js AUDIO_PARAMS schema + setAudioParam/getAudioParamValues/resetAudioParams/isMotorAudioEnabled; new motor-audio.test.js; commit 10bbb94; merge c6df883; gate 1723/1723 + build ok
### wave-5 (2026-06-18, FINAL Director of prior run) — 3 units, merge-base all = pinned 622aa0c, gate re-run on integration after each merge
- [x] test-renderer-link-helpers — extracted `projectVelToScreen(vel, cameraQuat)` as exported pure helper from `_screenVel`; +9 tests (physics-to-screen projection math: zero vel, each axis, saturation clamp, roll/yaw camera); renderer.js +13 lines; commit bb8ff3e; merge 112a768; gate 1704/1704 + build ok. _buildLinkCtx deferred (complex class state, no safe extraction).
- [x] test-sun-position — +14 tests for sun-position.js NOAA solar-calculator (HOME constant, elevation at noon/midnight, azimuth south at noon, default args, far-past dates, east/west symmetry); new file sun-position.test.js; commit dc3adba; merge 58bb03d; gate 1695/1695 + build ok.
- [x] fix-renderer-axis-label-colors — fixed swapped Y/Z axis-label COLORS in _addWorldAxes (zLabel 0x00ff00→0x0000ff blue, yLabel 0x0000ff→0x00ff00 green to match line materials); resolved merge conflict combining wave-4 position fix + this color fix; commit 01c722f; merge bb7b86e; gate 1681/1681 + build ok.
### wave-4 (2026-06-18, this Director) — 5 units, merge-base all = pinned 622aa0c, gate re-run on integration after each merge
- [x] fix-main-dom-guards — null-guarded crash-flash (flashCrash@169) + loading (main@470) DOM lookups in frontend/src/main.js (throw→no-op when absent); commit a174bc8; merge 3c030e6; gate 1681/1681 + build ok. No test (main.js un-importable under vitest — imports build-only @wasm alias; FM verified via throwaway probe).
- [x] fix-renderer-axis-labels — REAL bug: Y/Z axis-label positions swapped in _addWorldAxes (zLabel was at Y endpoint, yLabel at Z); fixed 2 lines frontend/src/renderer.js; commit 844cfbd; merge 4693482; gate 1681/1681 + build ok. FLAG: label COLORS also swapped (→ fixed in wave-5).
- [x] fix-fpv-filter-localStorage-guard — REAL latent bug: FpvFilter constructor (frontend/src/fpv-filter.js:386) called localStorage.getItem UNGUARDED (top-level try/catch was fine, ctor was not) → crash in no-storage contexts; +6 tests incl. regression that fails on unfixed code; commit f6543e8; merge 059bcb7; gate 1681/1681 + build ok. RESOLVES the long-standing fpv-filter localStorage flag.
- [x] test-drone-state-extra — +33 edge-case tests for drone-state (removeDroneById full coverage, selectDrone, spawn modulo-wrap, addDroneFromJson error path, arm/crash cycles); frontend/src/drone-state-extra.test.js; commit 61de45e; merge bbd38a5; gate 1675/1675 + build ok. No bugs found (source behaves to spec). Note: sortedDroneIds cache not invalidated by initDroneState (by design, per source comment).
- [x] extract-training-helpers — PURE REFACTOR: extracted medal helpers (MEDAL_GLYPH/MEDAL_COLOR/medalFor/nextTierDelta) frontend/src/training.js→new training-medals.js w/ back-compat re-export; training.js 1075→1049; suite unchanged proves no behavior change; commit c1f5c00; merge 8b4715d; gate 1642/1642 + build ok. 3 callers (finish-screen/player-profile/course-picker) unchanged.
### prior waves
- [x] test-renderer-helpers — +12 tests for pure coord transforms (physicsVecToThree/physicsQuatToThree/brightenColor); exported 3 file-private helpers (keyword-only); commit 2590284; gate 1642/1642. Finding: renderer.js imports clean under vitest (no unguarded globals).
- [x] extract-river-helpers — PURE REFACTOR: moved 5 river-geometry helpers world-layout.js→new rivers.js w/ back-compat re-export; suite unchanged 1630/1630 proves no behavior change; commit 2adfe6a
- [x] test-replay-interp — +32 tests replay lerp/slerp/bracket+ring-buffer; REWORKED after first merge failed gate (asserted old `velocity`); mirrored linear_velocity rename so byte-identical to integration; commit 1bad665; gate 1630/1630
- [x] test-flight-actions — flight-actions.js is pure side-effect dispatcher (untestable in isolation); pivoted to +hud-colors +perf-meter tests (dropped its redundant fpv-filter-params, already covered by test-fpv-filter); merge 0cade19; gate 1598/1598
- [x] test-drone-state — +30 tests for drone-state selection/armed/spawn/sort/baseline-clone; commit 60bb9dc; gate 1577/1577
- [x] test-fpv-filter — +14 tests fpv-filter param schema/get/set/reset/clamp; commit 0fd4d97; gate 1547/1547. FLAG: fpv-filter.js:82-87 unguarded top-level localStorage (try/catch-wrapped, OK).
- [x] fix-dup-imports-main — consolidated duplicate ghost/weather/training imports in main.js (29+68, 32+53, 80+81); commit 5b1078f; gate 1533/1533
- [x] fix-no-empty-pattern — 6 `{} = {}` → `_opts = {}` in dressing/island/structures.js; 0 no-empty-pattern errors remain; commit f9c9bb0; gate 1533/1533
- [x] fix-objects3d-const-expr — REAL bug: `!x.docIndex !== undefined` (const-true) in maps-editor/objects-3d.js:469 while-loop → fixed to `=== undefined`, removed redundant break; commit 8578d07; gate 1533/1533
- [x] training-hud-fixes — per-drill HUD + result text (no more NaN); +20 tests; commit a3c9d98
- [x] add-eslint-prettier — ESLint 9 flat config + Prettier + 4 scripts; no source reformat; surfaced 78 issues; commit 26ceffc
- [x] replay-velocity-fix — record/replay `linear_velocity` end-to-end (was silently 0); +1 test; commit 802734d
- [x] renderer-cleanup — removed 3 dead-code items + fixed droneConfigs Map leak in removeDrone; commit f69eabc
- [x] main-bug-fixes — wired yawRateDegSec for yaw_spin drill (was stuck 0%) + speedMag DRY helper; commit bb47941

## Flags for human (e.g. needed Rust change, risky finding)
- **DONE + MERGED TO DEV:** the 36-unit code-health batch (1955/1955) is merged into dev @ `ea83517` (local `--no-ff`, NOT pushed); the prompt is upgraded to the ambition regime @ `313f936`. Owner pushes dev when ready. Loop is BETWEEN RUNS — next start re-baselines off dev @ `313f936` and runs the new §4a track-mix.
- **CODE-HEALTH VALUE THIN — now ADDRESSED by the ambition regime** (§4a: features/perf/refactors + §3 red-team). Honest assessment after wave-5: 36 units done; real bugs are largely exhausted; test coverage is broad; remaining lint warnings are mostly unused args in procedural generators (seed, rng parameters kept for API conformity — _-prefix-only, no logic change) and test-file import cleanup (low value). The two solid items still in queue (test-buildLinkCtx, FpvFilter WebGL tests) are explicitly blocked by class mocks. Waves 6–10 would mostly be cosmetic lint cleanup unless new features land on dev. Recommend: **consider pausing the loop** and letting the owner merge auto/integration to dev first; resume after the next feature wave adds testable surface.
- WAVE-5 BATCH-2: fixed real ESLint ERROR in training.js hudLabelText (silent NaN in yaw-spin HUD when requiredRotations absent); 6-file dead variable cleanup (world-layout, race-hud, bando-layout, course-picker, crash-particles, settings-panel).
- WAVE-4 BATCH-2 NEW: +25 tests for fpv-camera-helpers (FPV camera math helpers extracted in wave-3, finally tested); +22 tests for training-medals pure helpers (medalFor/nextTierDelta); +22 gate-editor edge-case tests (existing 47 tests extended with OOB/boundary/atan2 cases).
- WAVE-3 BATCH-2: renderer.js extraction — FPV camera math cluster (normalizeCameraConfig/makeFpvCamera/applyFpvProjection/formatAspect) extracted to fpv-camera-helpers.js, renderer.js down 37 lines; +25 tests for applyDeadzone + valueToColor (controller-mapping.js); +24 tests for ghost-board query helpers (course-picker.js).
- WAVE-2 BATCH-2: +53 tests for training-eval.js; +27 tests for motor-audio state management; fixed null dereference crash in world-layout.js traceRiver().
- wave-5 (FINAL): fixed the Y/Z axis-label COLOR swap in _addWorldAxes (all axis label bugs now resolved); added 14 pure-math tests for sun-position.js NOAA algorithm; extracted `projectVelToScreen` helper from `_screenVel` + 9 tests for screen-velocity projection.
- wave-4 fixed 3 REAL bugs the prior waves missed: (1) FpvFilter ctor unguarded localStorage crash, (2) swapped Y/Z axis-label positions, (3) two unguarded DOM lookups in main.js. Plus +33 drone-state tests and a pure training.js medal-helper extraction.
- NEW LOW-RISK (queued): _buildLinkCtx test coverage deferred — 6+ class-state deps, no safe pure extraction under budget; viable with a full Renderer mock or further state refactor.
- RESOLVED: objects-3d.js:469 no-constant-binary-expression WAS a real bug (dead while-condition half) — fixed in fix-objects3d-const-expr.
- RESOLVED: fpv-filter localStorage flag — wave-4 fix-fpv-filter-localStorage-guard found the real gap was the CONSTRUCTOR (not the try/catch'd top-level) and guarded it + regression test (commit f6543e8).
- LESSON: tests written off pinned dev base can fail when merged onto integration if an already-merged unit changed the API (replay velocity rename broke test-replay-interp). Mitigation: kicked back to rework against integration behavior. Future: discovery should flag cross-unit API overlaps.
- LESSON: renderer.js axis-label fix in wave-4 + color fix in wave-5 both from same dev base produced a merge conflict; resolved cleanly by Director (combined both fixes manually). Mitigation: flag same-widget follow-on units as needing rebase onto integration, not dev.
- bulk JS→Rust migration candidates → docs/auto-loop/RUST-CANDIDATES.md (none catalogued yet)
