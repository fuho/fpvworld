# Auto-Loop Ledger

> Single source of truth for the autonomous code-health loop. READ FIRST on every wake.
> Operating rules: `/AUTONOMOUS_LOOP_PROMPT.md`. Keep this terse (bullets, not prose).
>
> **ORCHESTRATOR PROTOCOL (you own strategy + acceptance ONLY — never run tools on the tree):**
> each wake → read this → make strategic calls → spawn ONE fresh Director (it assesses ground
> truth, runs the wave, maintains this file) → await its report → delegate final-acceptance
> verification → checkpoint. If you reach for git/grep/sed/npm/Edit, you've overstepped.

## Window status
- **2026-06-18T09:25Z — AMBITION-REGIME WAVE 3 START.** Director assessing ground truth. Window_end ≈ 2026-06-18T12:44Z (owner-captured ~11:05Z: 54% used, ~1h39m to reset → window_end = 12:44Z). Current time: 09:25Z → ~79 min to reset. Source: orchestrator directive (wall-clock only; Playwright logged out). **LEDGER RECONCILIATION this wave:** dev main-checkout LEDGER was stale (wave-1 checkpoint only — 6c1abba); integration branch had wave-2 record (8dadbf1). Reconciled: integration's LEDGER content written to dev main-checkout as this docs commit; integration branch LEDGER then reset to match (same SHA content) to prevent future merge conflict. Integration code tip unchanged: `41fc278` (13 units). All prior history below is union of both copies.
- **2026-06-18T09:18Z — AMBITION-REGIME WAVE 2 COMPLETE.** Pinned base STABLE at dev `b295441`. CONTINUED wave-1's `auto/integration` (f6689f8 → **`41fc278`**) by merging 6 wave-2 units SERIALLY (no reset). Final gate on auto/integration: **2111/2111 vitest + 8 todo · build ok · INTEGRATION E2E PASS** (vite :5199, Playwright: app boots, drone+HUD+sticks render, sun/terrain lit, only a benign favicon-404 — 0 JS errors). 2 renderer.js units (drone-mesh T3 + sun-alloc T4) serialized; drone-mesh hit a `_bodyBoxHeight` conflict with wave-1's renderer-bodybox → rebased onto integration twice (stale-base caught + fixed) → clean. Window ~95min remaining at start; paced well, fleet 6-wide. All worktrees removed; only integration worktree remains. NOT pushed. Director exiting.
- **WAVE-1 (prior, ambition regime):** auto/integration FRESH off b295441 → f6689f8 (2014/2014). See wave-1 Done block below.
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
- vitest: **2111/2111 pass + 8 todo · 93 files · build ok** — verified on auto/integration @ `41fc278` 2026-06-18T09:18Z (wave-2 final gate + integration e2e).
- **PINNED base: dev @ `b295441`** (STABLE across wave-1+2; merge-base of auto/integration verified == b295441). dev tip may be ahead (docs/LEDGER commits) — IGNORE for branching.
- integration branch: **auto/integration @ `41fc278`** (worktree `/Users/fuho/Repos/oc_auto_wt/integration`). Wave-1 (f6689f8) + 6 wave-2 units, all merged serially, gate re-run after each. Owner reviews/pushes this (or cherry-picks `auto/*`).
- note: master = last tagged release (v0.8.0); dev = live mainline the loop builds on
- node: v25.8.1 · test cmd: `npm test` (= vitest run) from frontend/
- NOTE: this checkout's frontend/node_modules had a broken vitest symlink; fixed via `npm install`
  2026-06-17T23:43Z. Fresh worktrees off dev will need their own `npm install` (each does, harmless 0.4.0→0.8.0 package-lock version bump — units revert it to keep diffs clean).

## In-flight (the concurrent pool — one row per active unit)
- (none at wave-3 start) — assessing ground truth; units TBD.

## Queue (prioritized) — REMAINING after wave-2 (line nums vs b295441, SHIFTED on integration — re-grep)
### WAVE-2 SHIPPED 6 of the seeded queue: world-layout-material-registry, training-drill-ux, renderer-drone-mesh-factory, main-loop-split (Phase A), renderer-sun-alloc, + the T1 red-team bug-fix. Remaining T2–T4 specs:
- [ ] (T3) renderer-debug-view-extract — extract debug-view cluster (renderer.js, ~248 lines) → debug-view.js createDebugView() factory. **renderer.js-locked — serialize.** Owner-gated: no.
- [ ] (T2) training-viz (speed-burst + waypoint markers) — add 3D viz for SPEED_BURST + WAYPOINT_RUN drills (only hover-hold has a marker today). training.js + renderer.showHoverTarget + new training-viz.js. Owner-gated: no (visual only).
- [ ] (T2) training-medal-glyphs — drill-ux ladder shows medal badges but the glyph/color population from real profile records is a documented follow-up; wire MEDAL_GLYPH into the ladder rows now that loadProfile() is correctly used. Small.
- [ ] (T3) main-loop-split Phase B — UNBLOCK via the 5-step seam-isolation roadmap in game-loop.test.js (group 30 close-overs into ref objects → ≤5 → extract). Multi-wave, incremental.
- [ ] (carried, T0) test-buildLinkCtx — 6+ class-state deps; needs a Renderer mock or further T3 extraction first.
- [ ] (carried, T0) test-fpv-filter-dsp — FpvFilter ctor instantiates THREE.js; needs WebGL mock; only if testable.
- [ ] **STANDING — RED-TEAM runtime hunt** (§3, non-depleting): drive the app via Playwright to break it (fuzz/extreme stick inputs, malformed save/replay/localStorage, weird window sizes, rapid mode/scene switches, arm/disarm/crash cycles). Wave-2 ran a STATIC red-team pass that found 2 real main.js bugs (shipped); next wave run it LIVE against the server.

## Wave outcomes (§3a depletion tracking)
- ambition-wave-3 (2026-06-18): TBD — wave in progress.
- ambition-wave-2 (2026-06-18): real bugs found: **2** (static red-team: 4 unguarded activeState derefs collapsed into 1 fix-unit + 1 doppler-exaggeration mis-wiring) · tracks: T1×1 T2×1 T3×3 (one Phase-B-blocked) T4×1 = 6 units. Well NOT dry: ~4 T2–T4 specs still queued, red-team static pass STILL productive (found real bugs), runtime red-team not yet run (live source). Renderer.js now has a clean factory seam (drone-mesh, fpv-camera, bodybox, debug-alloc all extracted) — 1 cluster (debug-view) remains.
- ambition-wave-1 (2026-06-18): real bugs: 4 (red-team storage-guards) · tracks: T0×2 T1×1 T2×2 T3×1 T4×1 = 7 units.

## Red-team findings (2026-06-18, static fuzz pass — runtime hunt deferred, dev server was down)
- ALL 4 FIXED this wave (storage-guards). The red-team ran STATIC because http://localhost:3000 was not up. **Wave-3: if owner's dev server is running, run the LIVE Playwright fuzz** (extreme stick inputs, malformed save/replay, rapid mode switches, resize, arm/disarm cycles) — this source does not deplete.
- Verified-clean (no bug): all JSON.parse in ghost/leaderboard/player-profile/training/keymap-view/gate-editor/settings-panel/configurator/weather/course-store/tune-store/controller-mapping/window-chrome/replay-panel/motor-audio/wind-audio/fpv-filter/audiolab-midi are properly wrapped; HUD/OSD NaN guards present (formatTimer/batteryFraction/throttlePercent/formatSplitDelta); ui.js velocity null-guarded.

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

## Done (newest first)
### AMBITION-REGIME WAVE 2 (2026-06-18) — 6 units CONTINUED onto auto/integration f6689f8 → `41fc278` (off pinned dev `b295441`), gate + (for T2–T4) inline e2e re-run after EACH serial merge, NOT pushed. Track mix: T1×1 T2×1 T3×3 T4×1. Final: 2111/2111 +8 todo · build ok · integration e2e PASS.
- [x] renderer-sun-alloc [T4] — eliminated 6 per-call THREE.Color allocs in setSunDate → 6 static scratch Colors reused via .set()/.lerp()/.copy(). Adversarial review caught a reference-aliasing trap (scene.background must .copy(sky), not hold the scratch ref). +8 ctor-spy/float tests; commit 5db200b; merge **41fc278**; gate 2111/2111 + build ok; e2e :5200 sky renders 0 errors.
- [x] renderer-drone-mesh-factory [T3] — extracted ~190-line drone build block from renderer.js addDrone → drone-mesh-factory.js (renderer.js −127); addDrone now a thin delegating wrapper; bodyBoxHeight consolidated to ONE source (drone-mesh-helpers.js, re-exported via factory); no this-leak; motorVisuals in group.userData before return. +29 tests (7 pure + 22 smoke). **Conflicted with wave-1 renderer-bodybox → rebased twice** (first rebase went stale vs a newer integration HEAD, caught + re-rebased --onto). commit ab81d48; merge **70f5adc**; gate 2104/2104 + build ok; e2e :5201/:5202 drone renders 0 errors.
- [x] main-loop-split [T3 Phase A] — Phase B BLOCKED (runFrame closes over 30 module vars > 15 threshold; a 30-field deps obj > the closure in maintainability). Phase A: 4 speedMag regression tests + 8 todo createGameLoop contract specs + a 5-step seam-isolation roadmap to reach ≤5 close-overs for a future safe extraction. commit e9087a0; merge **bd9e754**; gate 2075/2075 +8 todo + build ok.
- [x] fix-position-guards [T1] — TWO real bugs: (1) activeState null-checked but .position/.linear_velocity deref'd raw at 4 sites (race/drill update, hover init, doppler) → game-loop crash / garbage on pre-arm/mid-crash frames; race/drill now SKIP (not feed [0,0,0] = false gate-pass at origin), hover+doppler guarded. (2) FLYBY_DOPPLER_DRAMA (2.4) passed as dopplerFactor's 4th arg (listenerVel) not 5th (exaggeration) → (2.4)?.x→0, exaggeration silently stuck at 1 → documented ~2.4× flyby drama NEVER applied; fixed. Real red→green tests in doppler.test.js (null-arg guard + exaggeration-slot wiring). main.js sites un-vitest-importable (WASM). commit 66e73ff; merge **3da58df**; gate 2071/2071 + build ok; e2e :5199 0 errors.
- [x] training-drill-ux-progression [T2] — 7-drill ladder in training overlay: locked/unlocked icons, medal badges, Start CTA. Uses getDrillSequenceStatus; Director FIXED the unit's hardcoded wrong profile key → `loadProfile()` (canonical versioned `fpvsim_player_profile_v1`); XSS-escaped interpolation (adversarial finding). +23 tests (buildDrillLadderHtml pure). commit c9daf2b; merge **d3ec8dc**; gate 2036/2036 + build ok; e2e :5199 7 drills render (6 locked, 1 Start), 0 app errors.
- [x] world-layout-material-registry [T3] — extracted 6 material consts + drapeOffset → world-materials.js, mergeStaticMeshes → world-merge.js; ALSO deduplicated verbatim mergeStaticMeshes copies out of bando-layout.js (−55) + canyon-layout.js (−33); world-layout.js −86. +32 characterization tests; verified zero runtime mutation of shared material singletons (1 reviewer REJECT was speculative, refuted by grep). commit 53e91d3; merge **031ae30**; gate 2068/2068 + build ok; e2e :5199 terrain renders 0 errors.
### AMBITION-REGIME WAVE 1 (2026-06-18) — 7 units on FRESH auto/integration @ `f6689f8` (off pinned dev `b295441`), gate re-run after EACH serial merge, NOT pushed. Track mix: T0×2 T1×1 T2×2 T3×1 T4×1. Final gate: 2014/2014 + build ok.
- [x] storage-guards [T1] — guarded 4 unprotected localStorage sites (red-team finds): filterlab/audiolab module-init getItem (private-mode blank-page CRASH), filterlab/audiolab preset save/delete (silent quota fail), map-doc loadLocal (corrupt-JSON/bad-version throw), map-doc saveLocal (quota throw→now returns false). map-doc fixes have runtime red→green tests; filterlab/audiolab pattern-only (non-vitest-importable). +4 tests; commit 704a3ba; merge f6689f8; gate 2014/2014 + build ok
- [x] keymap-view [T2] — wired '?'/Esc keydown to toggle the keymap/rebind panel (was only reachable via obscure 'K'); fixed index.html hint that wrongly said 'Shift+?' opened keymap (it opens controls-ref). 2 exported pure predicates + 8 tests; commit c72e02f; merge a97cb1e; gate 2010/2010 + build ok. e2e DEFERRED (dev server down) — manual: press '?' → keymap panel toggles.
- [x] renderer-alloc [T4] — eliminated 4 per-frame heap allocs in updateDebugView (per-frame from main.js): Color (×N motors)→in-place setRGB; Quaternion + 2×Vector3→ctor-cached scratch reused via .set()/.copy(). +14 float-equivalence tests; commit 432f8b1; merge 28d6207; gate 2002/2002 + build ok. e2e DEFERRED (server down) — manual: enable debug view, fly, confirm overlay + no console errors. NOTE: branched pre-bodybox; git 3-way merge preserved BOTH the bodyBoxHeight extraction AND alloc fix (Director verified both present post-merge).
- [x] editor-toast [T2/DRY] — extracted map-editor inline _showToast → tested importable showEditorToast() (guarded DOM, vitest-importable); save action uses it. +9 tests; commit 1a4bf95; merge 20e63ec; gate 1988/1988 + build ok. e2e DEFERRED (server down) — manual: /maps editor, Ctrl+S, expect green toast.
- [x] eslint-cleanup [T0] — removed 3 dead imports (maps-editor/main.js), an unused private helper (map-doc.js), an unused local (terrain-mesh.js), prefixed 4 API-parity params (topdown.js); 66→57 warnings (rest are test destructures + intentional generator params); commit 0d1b340; merge eece5f2; gate 1979/1979 + build ok
- [x] renderer-bodybox [T3] — extracted _bodyBoxHeight (pure config→number, zero `this`) → drone-mesh-helpers.js w/ thin delegating wrapper (no call-site churn); +10 characterization tests pinning numeric behavior (first clean renderer.js decomposition seam). commit beaeaf6; merge 91591da; gate 1979/1979 + build ok
- [x] main-helpers [T0] — extracted speedMag + new radToDeg (centralizes rad→deg repeated at 3 sites) → flight-math.js (DOM/WASM-free, importable); +14 tests; commit 2d60b24; merge 9a54276; gate 1969/1969 + build ok
### wave-5 of OLD 10-wave batch (2026-06-18) — superseded; merged on consumed auto/integration @ 8e13a4e (now in dev). 2 units.
- [x] fix-dead-vars-cleanup — removed confirmed dead variables (H860→_H860, acc, baseZ in world-layout.js; COLOR_OK destructure in race-hud.js; 4 unused imports in bando-layout.js; _pb in course-picker.js; _PARTICLES_PER_BURST in crash-particles.js; SCALE_DEFAULT import in settings-panel.js); commit d36a740 (branch) + merge 8e13a4e; gate 1955/1955 + build ok
- [x] fix-training-yaw-deg-fallback — REAL BUG: training.js hudLabelText YAW_SPIN branch had `(params.requiredRotations * 360) ?? 360` where the `?? 360` was unreachable (NaN is not null/undefined), silently producing NaN in the drill HUD label; fixed to explicit null check `params.requiredRotations != null ? params.requiredRotations * 360 : 360`; commit c797dc4 on integration directly (FM fix conflicted due to pre-refactor base); gate 1955/1955 + build ok
### wave-4 of new 10-wave batch (2026-06-18) — 3 units.
- [x] test-gate-editor-pure — +22 edge-case tests; commit 6d2cac4; merge c9864f2; gate 1955/1955 + build ok
- [x] test-fpv-camera-helpers — +25 tests; commit dbd23a2; merge 9d5d057; gate 1933/1933 + build ok
- [x] test-training-medals-pure — +22 tests; commit 8dc196f; merge 7523bf4; gate 1908/1908 + build ok
### wave-3 of new 10-wave batch (2026-06-18) — 3 units.
- [x] extract-fpv-camera-helpers — PURE REFACTOR: extracted 4 FPV camera math functions → fpv-camera-helpers.js; renderer.js −37 lines; commit 4aed9ff; merge eb2d21b; gate 1886/1886 + build ok.
- [x] test-controller-mapping-pure — +25 tests; commit ce9e9ce; merge 2c48897; gate 1862/1862 + build ok.
- [x] test-course-picker-pure — +24 tests; commit c1221b9; merge 4aaeafd; gate 1886/1886 + build ok.
### wave-2 of new 10-wave batch (2026-06-18) — 3 units.
- [x] test-training-eval — +53 tests; commit c52631a; merge d8cffe2; gate 1837/1837 + build ok
- [x] test-motor-audio-state — +27 tests; commit 198d618; merge 9faedcd; gate 1783/1783 + build ok
- [x] fix-world-layout-river-null — null guard in traceRiver(); commit aa3459c; merge 7b05a27; gate 1756/1756 + build ok
### wave-1 of new 10-wave batch (2026-06-18) — 3 units.
- [x] test-training-drills — +33 tests; commit b7af90b; merge a32f320; gate 1756/1756 + build ok
- [x] extract-training-eval — PURE REFACTOR: ~516 lines → training-eval.js; training.js 1125→569 lines; commit 0326a88; merge a2327e8; gate 1723/1723 + build ok
- [x] test-motor-audio-params — +19 tests; commit 10bbb94; merge c6df883; gate 1723/1723 + build ok
### wave-5 (2026-06-18, FINAL Director of prior run) — 3 units.
- [x] test-renderer-link-helpers — extracted projectVelToScreen; +9 tests; commit bb8ff3e; merge 112a768; gate 1704/1704 + build ok.
- [x] test-sun-position — +14 tests; commit dc3adba; merge 58bb03d; gate 1695/1695 + build ok.
- [x] fix-renderer-axis-label-colors — fixed swapped Y/Z axis-label COLORS; commit 01c722f; merge bb7b86e; gate 1681/1681 + build ok.
### wave-4 (2026-06-18) — 5 units.
- [x] fix-main-dom-guards — null-guarded crash-flash + loading DOM lookups; commit a174bc8; merge 3c030e6; gate 1681/1681 + build ok.
- [x] fix-renderer-axis-labels — REAL bug: Y/Z axis-label positions swapped; commit 844cfbd; merge 4693482; gate 1681/1681 + build ok.
- [x] fix-fpv-filter-localStorage-guard — REAL latent bug: FpvFilter ctor unguarded localStorage; +6 tests; commit f6543e8; merge 059bcb7; gate 1681/1681 + build ok.
- [x] test-drone-state-extra — +33 edge-case tests; commit 61de45e; merge bbd38a5; gate 1675/1675 + build ok.
- [x] extract-training-helpers — medal helpers → training-medals.js; commit c1f5c00; merge 8b4715d; gate 1642/1642 + build ok.
### prior waves (all merged into dev @ ea83517 via consumed auto/integration @ 8e13a4e)
- [x] test-renderer-helpers; extract-river-helpers; test-replay-interp; test-flight-actions; test-drone-state; test-fpv-filter; fix-dup-imports-main; fix-no-empty-pattern; fix-objects3d-const-expr; training-hud-fixes; add-eslint-prettier; replay-velocity-fix; renderer-cleanup; main-bug-fixes

## Flags for human (e.g. needed Rust change, risky finding)
- **LEDGER RECONCILIATION (wave-3 Director, 2026-06-18T09:25Z):** dev main-checkout was stale at wave-1 checkpoint (6c1abba). Integration branch had wave-2 record (8dadbf1). Resolution: integration's LEDGER content written to dev main-checkout (this docs commit). Integration branch LEDGER will be reset to this same content (so auto/integration→dev merge won't conflict on LEDGER). All future LEDGER updates go to dev main-checkout only (docs-only commits), never the integration branch.
- **WAVE-2 AMBITION REGIME COMPLETE (2026-06-18):** 6 units CONTINUED onto `auto/integration @ 41fc278` (off pinned dev `b295441`), **2111/2111 +8 todo · build ok · integration e2e PASS** (vite :5199, app boots / drone+HUD+sticks render / sun+terrain lit / 0 JS errors). NOT pushed. Owner reviews/pushes auto/integration (or cherry-picks `auto/*`). Track mix T1×1 T2×1 T3×3 T4×1. Wave-2 `auto/*` branches for cherry-pick: world-layout-material-registry(53e91d3), training-drill-ux(c9daf2b), fix-position-guards(66e73ff), main-loop-split(e9087a0), renderer-drone-mesh(ab81d48), renderer-sun-alloc(5db200b). Combined with wave-1's 7 units, auto/integration now holds **13 units** on top of dev b295441.
- **WAVE-2 REAL BUGS (2 shipped, both user-facing):** (1) 4 unguarded `activeState.position`/`.linear_velocity` derefs in main.js runFrame → game-loop crash on pre-arm/mid-crash frames (race/drill/hover/doppler). (2) **FLYBY_DOPPLER_DRAMA (2.4) was wired to the wrong dopplerFactor arg** — the documented ~2.4× flyby Doppler exaggeration was silently inert (exaggeration stuck at 1). NOW FIXED → flybys will pitch-shift ~2.4× more dramatically. ⚠️ This is an AUDIBLE behavior change (restores intended drama, not a new feel constant) — worth an owner ear-check on a flyby.
- **E2E met inline for ALL wave-2 T2–T4 units** (the wave-1 deferral is cleared for new work): each ran Playwright on a non-3000 vite port before merge; final integration e2e re-run on the merged tree.
- **3 T2–T4 specs still queued (none owner-gated):** renderer-debug-view-extract (T3, last renderer cluster), training-viz (T2), training-medal-glyphs (T2), + main-loop-split Phase B (incremental, roadmap in game-loop.test.js). No owner-gated work (flight FEEL constants, bulk JS→Rust) was touched.
- **PACING / WELL:** well is NOT dry — static red-team still found real bugs, ~4 specs queued, live runtime red-team untouched. Loop can run ≥1 more productive ambition wave. Recommend owner: review/merge auto/integration→dev to bank 13 units before the queue thins further.
- **WAVE-1 e2e DEFERRED on 3 T2/T4 units (dev server was NOT running).** editor-toast, keymap-view, renderer-alloc passed vitest+build but their REQUIRED Playwright e2e couldn't run. Manual gestures recorded per-unit in Done. Recommend smoke before pushing: (1) keymap '?' toggles panel, (2) map-editor Ctrl+S shows toast, (3) debug-view overlay renders + no console errors.
- WAVE-5 BATCH-2: fixed real ESLint ERROR in training.js hudLabelText (silent NaN in yaw-spin HUD when requiredRotations absent); 6-file dead variable cleanup.
- **CODE-HEALTH VALUE THIN — now ADDRESSED by the ambition regime** (§4a: features/perf/refactors + §3 red-team). Honest assessment after wave-5: 36 units done; real bugs largely exhausted; remaining lint warnings are low-value. The two solid items (test-buildLinkCtx, FpvFilter WebGL tests) are explicitly blocked by class mocks. Recommend pausing loop and letting owner merge auto/integration to dev first; resume after next feature wave.
- NEW LOW-RISK (queued): _buildLinkCtx test coverage deferred — 6+ class-state deps; viable with a full Renderer mock or further state refactor.
- RESOLVED: fpv-filter localStorage flag — wave-4 fix-fpv-filter-localStorage-guard found real gap was the CONSTRUCTOR; guarded + regression test (f6543e8).
- LESSON: tests written off pinned dev base can fail when merged onto integration if an already-merged unit changed the API. Future: discovery should flag cross-unit API overlaps.
- LESSON: renderer.js axis-label fix in wave-4 + color fix in wave-5 both from same dev base produced a merge conflict; resolved cleanly by Director. Mitigation: flag same-widget follow-on units as needing rebase onto integration, not dev.
- bulk JS→Rust migration candidates → docs/auto-loop/RUST-CANDIDATES.md (none catalogued yet)
