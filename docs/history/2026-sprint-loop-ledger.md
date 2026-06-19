---
name: sprint-loop-ledger
description: RESUMABLE LEDGER for the autonomous wave-based sprint loop — read this FIRST on any cron/window-reset wake; holds the loop protocol + current wave state
metadata: 
  node_type: memory
  type: project
  originSessionId: ca6c339d-a22f-4352-bdc4-6a796d2aff37
---

# Autonomous sprint loop — resumable ledger

## 🏁 CONCLUDED + SUPERSEDED (2026-06-18)
> **This wave-based feature sprint is DONE.** Its `integration` branch (36 features) shipped as
> **v0.8.0** (integration→dev→master, tagged `v0.8.0` @ `622aa0c`; master==v0.8.0). See
> [[integration-plan]] (DONE) + [[auto-loop-ready-080]]. The live loop now is the **autonomous
> code-health loop** (`AUTONOMOUS_LOOP_PROMPT.md`, base off `dev`, branch `auto/integration`,
> worktrees under `/Users/fuho/Repos/oc_auto_wt`) — NOT this sprint protocol.
> **Current auto-loop state (2026-06-18 session):** `auto/integration @ 112a768` owner-ready
> (1704/1704 vitest, build clean, 44 commits ahead of `622aa0c`, zero Rust), independently
> verified, **PAUSED at user request** ("one more then pause"). Nothing pushed/merged to dev.
> **DO NOT resume sprint feature-waves.** The stale review-aware cron `c9bcba4e` that heartbeated
> this obsolete loop was **RETIRED 2026-06-18** (CronDelete, user-approved).
> Sprint worktree `/Users/fuho/Repos/oc_sprint_wt/world-editors @ f789fa4` is parked (user's), not
> an orphan — leave it. Everything below is HISTORICAL.

## ✅ NIGHTLY FAN-OUT — FOLDED IN + VERIFIED (2026-06-17, same session, user said "fold it in")
All 6 night/* branches MERGED into `feature/world-editors` (now `3ca4c1f`), then **`integration` FAST-FORWARDED to `3ca4c1f`** at user's request (clean FF, integration was a strict ancestor; integration == feature/world-editors now). Main checkout is on integration@3ca4c1f. **NOTHING pushed — origin/integration still at aa39cd0.** dev/master untouched. Merge order used: menu → proc-params → converter → assets → snap → training. **Unified gate GREEN: vitest 1504/0 (66 files) + `vite build` clean.** Conflict resolutions (all keep-both except noted):
- proc-params: editor-menu-bar.js + main.js — kept both hooks; **dropped proc-gen's `P` menu accelerator** (collided with Plateau sculpt tool; panel is always-visible in sidebar so no loss).
- converter: editor-menu-bar.js File menu — kept built-in-map loaders + Save/Export.
- assets: tool-rail.js — slotted `scatter` into the menu-IA `TOOL_GROUPS` paint group (discarded the stale flat TOOLS array; TOOLS is derived).
- snap: tool-rail.js — kept scatter controls + snap button; **rebound snap hotkey `G`→`B`** (G is View▸Grid in the menu bar) in both the button title and the rail keyHandler.
- training: clean (self-contained).
**REAL BUG the unit suite missed, caught by `vite build` + fixed (`3ca4c1f`):** the assets team named a new prop `createFence`, colliding with infrastructure.js's existing draped `createFence` (used by world-layout/bando-layout/showcases). `world-assets.js` re-exports both via `export *` → ambiguous symbol → rollup drops it → build broke (dev server tolerated it, so 1504 unit tests stayed green). Renamed the new prop + palette/test refs to `createFencePanel`. **LESSON: always run `vite build`, not just vitest, when integrating new modules into a barrel — `export *` collisions are invisible to the dev server and the test runner.**
ANSWERS to user's Qs: (1) work IS fully finished + folded in + double-gated. (2) Follow-ups created: essentially none — grep found zero real TODO/FIXME debt; only a now-stale top-of-file comment in training.js ("later stages are placeholders" — they're implemented now). (3) Proc params ARE exposed: a permanent **Procedural Generation sidebar panel** (`#proc-gen`, 9 live knobs + Regenerate/Random-Seed) AND a **Map ▸ Procedural Gen…** menu jump.
CLEANUP: 6 night worktrees removed (work merged), branch labels kept; empty night/assets-50 branch+worktree deleted. The 50-asset workflow remains unbuilt (saved script if ever wanted: `.../workflows/scripts/asset-fleet-50-wf_7327fc07-4e7.js`).
**NEXT:** user flies feature/world-editors @3ca4c1f on :3000 (hot-reloads); if happy, the FF merge-down (integration→dev→master) is the remaining step, still gated on pilot flight-test of the deliberately-parked feel constants.

## 🌃 NIGHTLY FAN-OUT (2026-06-17, user-driven, time-boxed ~20min) — 6 BRANCHES COMMITTED, NOT MERGED
User ran the nightly "researcher → rank → EM teams" pattern, then mid-run steered hard to: editor procedural-gen param controls, new assets + sprinkle, menu reorg. All teams worked in ISOLATED worktrees off `feature/world-editors @274aadc` (the canonical superset tip: 1 ahead of integration@aa39cd0, 0 behind). node_modules per-worktree via `npm ci` (the main checkout's frontend/node_modules was a broken self-symlink — cleaned). **6 night/* branches, each committed + self-reported green, NONE merged — integration is the unfinished step (ran out of time):**
- `night/proc-params @ca56fef` — Procedural Generation sidebar panel: 9 terrain knobs (seed/freq/octaves/persistence/lacunarity/amplitude/water-level/flatten-beach/auto-zones) + Regenerate/Random-Seed; new proc-gen.js (pure fBm) + proc-gen-panel.js + 16 tests. vitest 1375/0. Touches main.js, editor.html, editor-menu-bar.js (Map menu).
- `night/assets @f038be4` — 4 new prop generators (crate/fence/lamp-post/tyre-stack in new assets/props.js) + Scatter/Sprinkle tool (key X, density+radius sliders, deterministic disc sampling). vitest 1391/0. Touches interaction.js, tool-rail.js, editor-state.js, objects-3d.js, palette.js, main.js.
- `night/menu @ca3b50f` — IA pass: 7 menus (File/Edit/View/Map/Terrain/Object/Help), Terrain holds sculpt brushes, grouped tool rail w/ section labels, Ctrl+T Test-Fly. vitest 1359/0. Left commented INSERTION POINTs for proc-gen (Map ~L171) + scatter (Terrain ~L196, rail TOOL_GROUPS ~L57). Touches editor-menu-bar.js, tool-rail.js, main.js.
- `night/snap @e92176a` — made Snap real: quantises object XZ to spacing_m grid in BOTH 2D (placeObjectAt) + 3D (_onClick); new snapAxis/snapToGrid pure helpers; SNAP toggle + G-key; 23 tests. vitest 1373/0. Touches interaction.js, objects-3d.js, tool-rail.js, editor-state.js.
- `night/converter @918c83d` — procedural-world → MapDoc bridge for all 3 built-in maps (Island heights via `sim.get_terrain()` read-back — NO Rust change; Bando/Canyon flat+full object lists). New procedural-to-mapdoc.js + tests, round-trips toJSON/fromJSON. vitest 1416/0. Touches editor-menu-bar.js (File menu, minimal), main.js. **Resolves ISSUES.md #1 open item.**
- `night/training @5404d32` — 2+ new drill stages: yaw_spin (720° in-box, bleed-back) + waypoint_run (4-pt square) + figure-eight (6-pt); new evaluateYawSpin/evaluateWaypointRun; 35 tests. vitest 1385/0. Self-contained training.js.
**MERGE ORDER when resumed (shared-file contention):** menu first (IA + insertion points) → proc-params + converter (small menu/main.js edits slot into insertion points) → assets + snap (both touch interaction.js/tool-rail.js/objects-3d.js — expect conflicts, keep-both) → training (trivial). Each team verified ONLY its own suite in isolation; a unified `npm ci && npx vitest run` after merge is the UNRUN gate. Worktrees: `/Users/fuho/oc_sprint_wt/night-*`.
**50-ASSET WORKFLOW: launched then STOPPED by user time-call during curation — ZERO files written, clean.** Empty worktree `night/assets-50` left in place; delete or re-run saved script `.../workflows/scripts/asset-fleet-50-wf_7327fc07-4e7.js` (curator→52 disjoint specs→one Sonnet agent per asset→integrator wires palette). NOTHING pushed.

## 🎛️ AUTOTUNE + FLIGHT-QUALITY (2026-06-17, same session, after consolidation) — code DONE, NEEDS pilot fly + npm test
User folded `feature/world-editors`→`integration` (FF, now `aa39cd0`; deep-dive-bugs label deleted — fully absorbed). Then asked for a 36-min mini-sprint on flight quality. Researcher `a2366f11443641933` brief (high quality, saved finding):
- **Autotune I-term**: it DOES adjust I but only in a narrow steady-state gate (`autotune.js:222-226`, needs overshoot≤15% & ssErr>8%/settle>200ms). A pure rate step-test rarely trips that gate, so I stayed flat → user's "doesn't touch I much." FIX SHIPPED: I now tracks P (BF-style fixed P:I ratio) in all 3 P-moving branches (`autotune.js` ~215-225: sluggish iF*=1.08, overshoot iF*=0.96, ring iF*=0.95), still clamped by nudge ±25%.
- **Baselines under-fly** (researcher's #1 biggest impact, NOT YET DONE — FEEL CALL, needs pilot greenlight): the three 5" JSON tunes `frontend/drones/{nazgul5_v3,evoque_f6,ft5_mkii}.json` sit at ~half the plant's tuned default (sim default P62/I123/D9/FF727 per `rust/src/pid.rs:19-28`; these are P~37/I~72/D~5/FF~400). Raise ~1.5-1.6x toward default (P→~58, I→~115, FF→~650, D→~8), keep ratios. PURE JSON gain edit, NO WASM rebuild (live spawn via `add_drone_from_json`, `drone-state.js:126`). `mini_freestyle` is the only one near-right (P88) — after raising siblings it's the high outlier; trim or keep as the punchy one (pilot's call). Rust `src/presets/*.rs` are vestigial/test-only, don't drive live spawns.
- **SHIPPED `274aadc` on feature/world-editors** (1 ahead of integration@aa39cd0; main checkout untouched): autotune-runner.js maneuver routine = pilot's exact order (level/punch/throttle-down/punch/yaw/level/punch/level/roll/pitch) with a throttle channel in buildTestSchedule (22 phases); autotune-panel.js = all 4 buttons in a permanent top toolbar (Apply/Save greyed until a result) + "Auto-apply after tune" checkbox; I-tracks-P fix. autotune-runner.test.js updated for 22-phase schedule. ALL files pass `node --check`.
- ⚠️ **VITEST COULD NOT RUN THIS SESSION** — `npm test` exits 194 with NO output, reproduces even in main checkout on UNEDITED files (e.g. doppler.test.js), so it's a degraded-env issue (worked fine earlier same session at 1359/0), NOT the edits. NEEDS: user runs `npm test` in their env + flies the autotune changes on :3000 (hot-reloads).
- NEXT: (1) pilot greenlight the baseline 5" rescale (researcher #1) — biggest flight-quality win, ready as a JSON diff; (2) verify autotune routine + I-tracks-P feel; (3) once happy, FF integration→274aadc.

## 🧹 CONSOLIDATION (2026-06-17, user: "too many frayed pieces, pull together") — DONE
The repo was NOT diverged — one clean linear FF stack `master →+106 dev →+92 integration →+51 feature/world-editors`. The "frayed" feeling = 29 local branch labels (22 stale, fully absorbed into world-editors) + 4 unmerged stacked layers + 1 genuinely-orphaned branch. User chose (AskUserQuestion) "clean up + unify to one tip" (NOT merge-down — that still waits on pilot flight-test of feel constants).
- **Branch cleanup:** deleted 23 stale labels (all `sprint/*`, all `feature/editor-*`/map-editor/object-builder) + removed redundant `oc_sprint_wt/editor-fixes` worktree. **29 → 5 branches** (master, dev, integration, feature/world-editors, fix/deep-dive-bugs).
- **Folded `fix/deep-dive-bugs` (9 orphaned bugfix commits, 2026-06-14) into `feature/world-editors`** — merge commit `aa39cd0`. These were real rust+frontend fixes that never landed (imu rng-reset determinism, ESC-prediction clone, crash closing-speed, inflow guard, anti-grav HPF, raceflight clamp; race-record integrity, input-poll HMR teardown, doppler relative-velocity, fx/audio leaks, divide guards, course-name escaping). 5 conflicts resolved by COMBINING (both branches improved same realism code): imu.rs (harmonics+resonance AND seed/reset), doppler.js (signature now `(listenerPos,sourcePos,sourceVel,listenerVel=null,exaggeration=1)` — relative-velocity AND exaggeration), flight-actions.js (drone-select relocated to top, kept training blocks), main.js (kept training-suppression guard + ghost-samples + challenge-tiers + finishCourseCtx AND fix's pbBefore delta bugfix using `dn`), CHANGELOG (merged Changed+Fixed+Added, deduped to one Fixed section).
- **WASM rebuilt** (rust/src changed). **GREEN: cargo 328/0, vitest 1359/0, build clean, e2e ALL PASS** (incl. /builder + /maps/editor real-gesture checks).
- **`feature/world-editors @aa39cd0` is now THE single tip** (51 ahead of integration, clean FF, 0 divergence). Main checkout untouched `integration@8615759`. NOTHING pushed/merged to integration/dev. `fix/deep-dive-bugs` branch KEPT until pilot verifies (then delete — it's fully absorbed).
- **ISSUES.md** (user's living punch list, uncommitted in main checkout) rewritten: most 2D-editor issues → "Fixed — ready to verify"; STILL OPEN = (#2) load/clone 3 existing maps converter, (#23) Snap-affects-placement unconfirmed. Bigger items (inland water / race clarity / training) marked partially-shipped → verify.
- NEXT: pilot flies world-editors tip via :3000, verifies the punch list + the folded bugfixes; then the merge-down (integration→dev→master, all FF) is the remaining "pull together" step, gated on flight-testing the deliberately-left feel constants.

## 🏗️ EDITOR FOUNDATION REBUILD (2026-06-17, user awake & engaged) — supersedes the night-build "hold"
User tested the map editor (2D) and filed ~25 issues in ISSUES.md (main checkout). REALITY CHECK: last night's "green" only proved pages LOAD; gestures don't work. I read main.js + topdown.js — root causes: (1) TWO competing toolbars, HTML tool buttons wired to nothing (only topdown's floating bar sets `_tool`) → issues 22,25; (2) naive events on whole viewport + clamped coords → paints on menus/void (issue 8); (3) no camera zoom/pan/per-view-memory (9,17); (4) no brush cursor (14); (5) object placement undiscoverable/2D-absent (13,18,19,24); (6) Test-Fly + ?builder_test=1 hand-offs are stubs (5,7). Plus missing: map params/non-square (11,15), grid toggle (12), load existing maps (2), help (21), Save-vs-Export naming (20), standard menu/toolbar UX (10).

**USER DECISIONS (AskUserQuestion):** (1) FOUNDATION v2 FIRST (rebuild shell, don't patch piecemeal); (2) FULL data model = non-square + geo-origin (touches Rust terrain); (3) BUILD the converter to load/clone the 3 existing maps EARLY (defines format); (4) TEAM pattern BUT I VERIFY HANDS-ON via Playwright before calling done (no more "green=loads").

**PHASED PLAN (each phase verified hands-on before next):**
- ✅ **PHASE 1 — DATA MODEL SPINE** DONE + VERIFIED HANDS-ON + MERGED. feature/world-editors now @`a723fd8` (22 ahead of integration, 0 divergence). cargo 327/0, vitest 1307/0, build clean, e2e pass, wasm rebuilt. Non-square + geo-origin + v1→v2 migration. HANDS-ON (Playwright on :5180): browser-ran new map-doc → non-square 200×100→cols101×rows51=5151 ✓, toTerrainSpec+origin ✓, paint path runs under new model ✓. NOTE: my synthetic migration probe (no `version` field) threw "unsupported version undefined" — FALSE ALARM: real old docs carry `version:1` and migrate fine (old toJSON wrote version:1; new fromJSON handles 1→2). LESSON reaffirmed: page-load e2e ≠ working; drive real gestures.
- ✅ **PHASE 2a — INTERACTION CORE** DONE + VERIFIED HANDS-ON + MERGED. feature/world-editors @`6546a27` (29 ahead, 0 div). vitest 1328/0, build clean, e2e 35 checks. HANDS-ON (Playwright on :5180, used POINTER events — interaction.js binds pointerdown/move/up NOT mouse; my first MouseEvent probe was a false-negative, corrected): tool state CHANGES via rail (zone↔height) ✓; raycast paint mutates terrain mesh (center delta +430k, ray-miss=no paint) ✓; UI-guard blocks paint on rail + palette (#sidebar has data-editor-ui) ✓; wheel zoom narrows ortho frustum ±494→±391 ✓; 2D→3D→2D keeps per-view camera (restored to zoomed ±391) ✓; brush-cursor ring visible in screenshot + tool rail + status bar all rendering ✓. NOTE: zone tool draws horizontal stripes (user issue #26) — PRE-EXISTING, defer to Phase 3 (zone semantics). Modules: editor-state.js, tool-rail.js, interaction.js, camera-memory.js, brush-cursor.js; main.js rewritten.
- ✅ **PHASE 2b — CHROME** DONE + VERIFIED HANDS-ON + MERGED. feature/world-editors @`b384bc4` (38 ahead of integration, 0 div). vitest 1333/0, build clean, e2e extended. HANDS-ON (Playwright on :5180): menu bar File/Edit/View/Map/Object/Help opens on click ✓; **Map Properties resize: width256/height512 → mesh 512×512→256×512, readout "Grid: 129×257 (non-square)", terrain visibly rectangular ✓✓ (data model exercised end-to-end through UI)**; grid toggle pref null→"0" ✓; Ctrl+S → localStorage 'fpvsim.mapdoc.New Map' (Save=localStorage, Export=download split) ✓; '?' opens Help overlay with real shortcut tables ✓. Modules: editor-menu-bar.js, map-properties.js(+remapHeightfield test), help-panel.js, docs/maps-editor-help.md.

**✅ FOUNDATION COMPLETE (Phases 1+2a+2b verified+merged on feature/world-editors @b384bc4). Issues FIXED: #8 paint-on-menus(UI-guard), #9 zoom, #10 menu/toolbar UX, #11+#15 non-square+map params, #12 grid toggle, #14 brush cursor, #16 2D/3D toggle, #17 per-view camera memory, #20 Save-vs-Export, #21 help, #22 dead tool buttons, #25 water-tool-stuck. Likely also #24 draw-in-3D (unified interaction — VERIFY in P3).**

**USER DROVE THE FOUNDATION (2026-06-17) — 2nd feedback round.** Liked it; filed more issues. Launched 2 tracks → BOTH INTERRUPTED BY SESSION LIMIT (resets 18:20 Europe/Prague). Context was 35%.

⚠️ **SESSION-LIMIT CUTOFF — RESUME AFTER 18:20 CEST:**
- ✅ **PHASE 3a — CRITICAL BUG FIXES — DONE + VERIFIED HANDS-ON + MERGED (2026-06-17, resumed).** `feature/world-editors` now @`7576794` (39 ahead of integration, clean FF, ZERO divergence; main checkout untouched on integration@8615759). vitest **1335/0** (59 files; +terrain-mesh-color.test.js regression), build clean, NO rust touched (no WASM rebuild). Squashed the WIP `43d675e` into one clean commit (the old "DO NOT MERGE" message is gone from permanent history); feature/editor-fixes branch also FF'd to 7576794. The WIP built+tested green but page-load ≠ working: driving every gesture via Playwright (:5180, POINTER events) surfaced **5 real bugs the 1333 tests never caught**, all fixed:
  - (8) object placement threw: `_spawnGroup` added the generator's `{group,colliders}` return as if it were an Object3D + used null module `_scene` in 2D → unwrap to `.group` + pass caller scene. VERIFIED: tree+building place, status `objects:0→2`.
  - (9) zone stripes (#26): colour buffer was cell-expanded (colSegs·rowSegs·6) vs indexed PlaneGeometry's cols·rows verts → wrong-offset reads = stripes. Rebuilt vertex-indexed. VERIFIED: solid water/sand blobs on non-square map, regression test added.
  - water z-fight (the *other* "stripes" source): flat map alt0 + water_level0 = coplanar plane → green/blue stripes over ALL grass. Fixed: render plane a hair below level + hide when nothing submerged + reveal on carve. VERIFIED: fresh map = solid green; carved pond = solid blue.
  - (2) 3D paint-vs-orbit: WIP disabled orbit on pointerdown but OrbitControls' own listener (mounted first) won the race → still rotated + setPointerCapture errors. Fixed: gate `mouseButtons.LEFT` by active tool (`setLeftDragOrbit` + `_applyOrbitMode`); right/middle still orbit. VERIFIED: left-drag painted a 28m hill, no spin, no errors.
  - (1) Test-Fly never flew: editor page never boots WASM → always hit fallback. Fixed: lazy `await initWasm()` in startTestFly. Also hid ALL chrome (rail+palette were left visible) via `[data-editor-ui]`. VERIFIED: drone spawns+chases, ESC restores editor.
  - Also (4) zoom-to-cursor, (5) 2D pan [removed right-drag from pan trigger — reserved for "lower"], (6) Frame Map recenter, (7) grid depthTest:false over terrain — all VERIFIED hands-on.
  **USER's :3000 dev server (world-editors worktree) will hot-reload these.** NOTHING pushed, NOTHING merged to integration/dev.
- (historical) ⏸️ PHASE 3a was CUT OFF mid-edit (agent `a4a0d0259b039fe70`); WIP `43d675e` was UNVERIFIED. The 9 items (priority order): P0 (1) Test-Fly dead-end→fly+ESC-exits+RESTORE-menu, (2) 3D paint also rotates orbit→separate paint(left)/orbit(right-or-middle), (3) PERF at 2048×1024@1m→analytic raycast + partial updateRange + recolor-dirty-only + rAF-throttle. P1 (4) zoom-to-cursor, (5) 2D pan, (6) Frame Map broken, (7) grid render-over-everything (depthTest:false), (8) object placement does nothing→wire palette→Objects-tool→click-place, (9) zone paint does nothing/stripes→row-stride bug.
- ✅ **SCULPT TOOL-MODEL RESEARCH — RE-RUN + OWNER-REVIEWED (2026-06-17).** Design agent `af4d450af335958c1` returned a concrete spec; owner reviewed via AskUserQuestion. **APPROVED DESIGN (now BUILDING on feature/world-editors):**
  - 5 brushes, one shared formula `Δh = effect·strength·falloff(dist,radius)`: **Raise** (+1), **Lower** (−1), **Flatten** ((target−h) lerp), **Smooth** (Laplacian (neighbourAvg−h), NEW — apply via scratch buffer so it's order-independent), **Set-Height/Plateau** ((targetH−h) lerp, REPLACES Water).
  - Shared params: **Strength** 0.05–1.0 def 0.3 (tightened from 0.1–2.0); **Falloff** 0.5–4.0 def 2.0 = exponent `p` in `1−(dist/radius)^p`. **Feather CUT** (redundant w/ falloff exponent).
  - **OWNER DECISIONS:** (1) RETIRE `water` tool entirely — no `W` alias; water = Plateau w/ numeric target. (2) KILL right-drag for sculpting — buttons only (remove right-drag→lower in interaction.js). (3) Flatten target = **first-sample frozen at stroke start, Shift = rolling brush-average**. (4) Plateau target via **numeric rail field + eyedropper** — bind eyedropper to **Ctrl-click** (Shift is taken by Flatten-rolling).
  - Build order (worktree `/Users/fuho/Repos/oc_sprint_wt/world-editors`): editor-state(brushFalloff, brushTargetHeight) → topdown.js (falloff() helper + applyRaise/Lower/Flatten/Smooth/SetHeight pure fns, retire applyWaterCarve) → interaction.js (wire ids, kill right-drag, Ctrl-click eyedropper, Shift→rolling) → tool-rail.js (5 buttons + FALLOFF slider + Plateau numeric field) → brush-cursor color. Pure fns = vitest; gestures = Playwright on :5180 POINTER events. Commit per step; NO push/merge.
  - ✅ **BUILT + VERIFIED HANDS-ON + COMMITTED `eb3a2b4`** (feature/world-editors, now 40 ahead of integration, main checkout untouched on integration@8615759). vitest **1345/0** (59 files), build clean, NO rust touched. Hotkey deconfliction: Flatten=F/Plateau=P collided with View Frame-Map(F)/Map-Properties(P) on window keydown → moved those to **Home**/**M**; tool-rail keydown now ignores Ctrl/Meta/Alt. Playwright (:5180, real POINTER events, full pipeline interaction→brush→doc→mesh): raise +301/lower −301 symmetric, plateau→target, **Ctrl-click eyedrops without painting (sampled 18.53)**, Flatten first-sample(+528) vs rolling(−173) different paths, **right-button inert (d=0)**, Plateau-below-water renders water (blue pool screenshot), LOWER cursor red. NOTE: a synthetic right-button PointerEvent in the test triggers an OrbitControls setPointerCapture console error — TEST ARTIFACT (no real backing pointer), not a real bug.
- ✅ **PHASE 3 — OBJECT OUTLINER — DONE + VERIFIED HANDS-ON + COMMITTED `346922e`** (feature/world-editors, now **41 ahead of integration**, main checkout untouched). Owner picked this first of the two Phase-3 items. New `object-outliner.js` sidebar panel (list one row/object, click=select+focus camera, dblclick=inline rename, ×=delete) + `objectDisplayName` pure helper (unit-tested). Selection unified: `objects-3d.js` gained setSelectionCallback / selectObject / getSelectedIndex / deleteObject / focusOn / setDoc; `palette.generatorLabel`+`generatorFn`; main.js owns camera-focus + Selected-Object readout; 2D placement auto-selects. Also fixed 2 latent gaps the outliner exposed: loaded objects never got 3D visuals (added `objects-3d.spawnFromDoc` + Load re-spawns) and 2D→3D didn't re-attach gizmo to carried selection (init re-attaches). **CAUGHT+FIXED via Playwright: delete was inert in 2D** (objects-3d module `_doc` was null because placeObjectAt never set it) → setDoc sync. vitest **1350/0** (60 files), build clean, no rust. Verified: place 3→3 rows+auto-select, click row→highlight+2D cam recentre+props, rename persists, delete re-keys (Tree 1/Building 2), 2D→3D carries selection. NOTE: my `import()` probes hit duplicate HMR module instances (getCamera/getSelectedIndex read stale) — DOM highlight + props are authoritative and confirm the real wired instance.
- ⬜ **DEFERRED**: load/clone existing maps converter (#2 — the OTHER Phase-3 item, owner deferred to 2nd; procedural world→MapDoc, defines format, bigger/riskier), tool redesign extras, minimap, window-paradigm conversion (reuse sim's draggable/resizable/X window for editor panels), inland-water (#3). Object-outliner follow-ups (noted, not built): reorder rows, a 2D selection-box highlight (gizmo only shows in 3D).
- VERIFICATION METHOD that works: `cd <worktree>/frontend && npm run dev -- --port 5180 --strictPort` (bg) → Playwright browser_navigate :5180/maps/editor → browser_evaluate (interaction.js uses POINTER events; import modules via /src/... ; check editor-state/terrain-mesh getTerrainMesh/map-properties). Kill 5180 + close browser after.
- ⬜ **PHASE 3 — FEATURES on new base**: object placement+outliner/navigator+focus-on-select, map-properties panel, LOAD/CLONE existing maps converter (procedural world→MapDoc), grid toggle, Save vs Export rename, help panel, fix Test-Fly + reconsider builder hand-off.
- ⬜ **PHASE 4 — VERIFY**: I drive /maps/editor via Playwright MCP confirming each gesture; add INTERACTION e2e (not just page-load) so it can't regress.
- ON each phase green → I merge its branch into feature/world-editors, verify (incl. hands-on), then next phase. User's dev server runs from the world-editors worktree on :3000 and will hot-reload as phases land. NOTHING pushed/merged to integration/dev.

## 🌙 NIGHT BUILD (2026-06-17 ~02:00 CEST) — NEW DIRECTION, two greenfield tools + correctness audit
**READ THIS FIRST on any window-reset/respawn.** User is asleep; gave a clear standing task for the night and said "at the end of the token window respawn and continue." Session limit ~22% used at start, resets ~04:10 CEST.

**Three tracks tonight (NOT the old feature-wave loop):**
1. **MAP EDITOR** served at `/maps/editor` — create map; draw/manipulate land shape + height; paint surface zones (grass/sand/water/gravel/rocks); place/rotate/resize objects; TOP-DOWN + 3D modes; fly an "ideal" drone to test the layout. Build BASICS → then a research agent picks the most important next features → iterate until ready for first users.
2. **3D OBJECT BUILDER** — build in-game assets AND drone parts (frames/arms/camera hoods/batteries/feet); assemble into a drone with fitting params; test-fly in game or in the map editor. REUSE the existing drone JSON schema / drone-library — don't reinvent. Build BASICS → research pass → task list → team leads form teams.
3. **DRONE CORRECTNESS AUDIT (research-only, SAFE to run)** — NO feel-tuning (pilot tests feel himself). Go through the control loop ITEM BY ITEM + all mAh/battery math; confirm correctness vs REAL datasheet/UIUC data; auto-apply only objectively-correct fixes (unit/sign/constant), write everything else up for the pilot. Leverage existing docs (don't re-derive [[velocidrone-physics-research]] etc.).

**Frugality is a hard constraint:** lowest usable model per agent (Haiku for recon/mechanical, Sonnet for build/synth, Opus only as orchestrator), pass "be frugal" downstream. Worktrees + changelog updates as usual. **NO push, NO merge to dev/master.**

**Branch strategy:** greenfield tools are net-new + low-conflict → build each in its own git worktree branched off current `integration` HEAD `8615759` (they depend on current world/sim code). Branches `feature/map-editor`, `feature/object-builder`. Commit per logical unit; each tool writes its own `docs/sprint/<tool>.md`; update root CHANGELOG at integration. Verify merge-base (worktree base can mis-pin, see [[agent-worktree-base-verify]]).

**✅✅ NIGHT BUILD COMPLETE (2026-06-17, integrated + green). Branch `feature/world-editors` = 11 commits ahead of integration, ZERO divergence (clean FF when user approves). Worktree kept at `/Users/fuho/Repos/oc_sprint_wt/world-editors` for review/preview; sub-worktrees removed (branches feature/map-editor + feature/object-builder preserved). Main checkout untouched on `integration`. NOTHING pushed, NOTHING merged.**
- GREEN on feature/world-editors @5d53135: **cargo 326/0, vitest 1274/1274 (54 files), build clean (both pages emit), e2e ALL PASS** (incl. /builder 5 parts + /maps/editor). WASM rebuilt at integration (pkg already current).
- SHIPPED: Map Editor /maps/editor (rust set_terrain_from_json + topdown sculpt/zone-paint + 3D place/rotate/uniform-scale + Test-Fly cinelog35); 3D Object Builder /builder (5 parametric parts + snap-assembly + compile-to-drone + Test-Fly); audit report `docs/audit/control-loop-mah-audit-2026-06-17.md` (CLEAN, no code changes, 4 feel constants for pilot).
- 1 casualty handled: map-editor lead a93348d killed by transient 529 pre-commit → recovery agent ab129718 verified+committed its WIP (5 commits, nothing broken).
- ✅ BACKLOG agent `a344b754` → committed `af6633d`: docs/sprint/{map-editor,object-builder}-backlog.md. KEY FINDING: smoke-e2e only checks "page loads / no console errors", so 6 P0 gestures were INERT despite green: map(gizmo drag onChange unhandled / test-fly drone not rendered test-fly.js:119-127 / brush hardcoded 'raise' topdown.js:287), builder(Test-Fly round-trip ignored by sim / trySnap never called from onChange / no live validation).
- ✅ P0-WIRING agent `a12d4c6bb5e3930c6` → 6 commits `c0046a2..3b802ab`: all 6 inert gestures wired (map: gizmo drag→MapDoc, test-fly drone render, right-drag lower; builder: test-fly round-trip, snap-on-drag, live validation) + 10 regression tests. main.js hand-off VERIFIED guarded (`?builder_test=1` only, try/catch, consumes key, no-op when absent — normal flight path byte-unchanged). No rust changes.
- ✅✅ FINAL VERIFIED BY ME: feature/world-editors @`3b802ab`, tree CLEAN, **18 commits ahead of integration, ZERO divergence** (clean FF). vitest **1284/1284** (55 files), build clean, **e2e ALL PASS**, cargo 326/0 (unchanged). Main checkout clean on integration.
- **NIGHT DONE.** P1/P2 iterate-to-first-users backlog (docs/sprint/*-backlog.md) HELD for user greenlight — needs pilot's hands on the editor. Nothing pushed, nothing merged.
- **NEXT STEP FOR USER:** (1) re-fly nazgul (held drone tuning still parked); (2) try the editors via `cd /Users/fuho/Repos/oc_sprint_wt/world-editors/frontend && npm run dev` → /maps/editor + /builder; (3) read the audit report + backlogs; (4) if happy: FF `feature/world-editors` → integration, then greenlight the next editor iteration.

**(historical) LIVE STATE during build:**
- ✅ Research workflow `wf_9516fc3f-aa5` (task `wn18qctf2`) DONE — 7 agents. Full result saved at `/private/tmp/claude-501/-Users-fuho-Repos-oc-html-fpv-sim/ca6c339d-a22f-4352-bdc4-6a796d2aff37/tasks/wn18qctf2.output` (volatile /tmp).
- **AUDIT RESULT = CLEAN. Zero code changes tonight.** Control loop (rates/PID/mixer/motor electrical/coulomb/sag/OCV) all confirmed_correct vs Betaflight source + UIUC/MQTB. Zero unit/sign errors, zero auto-apply fixes. 4 PILOT-REVIEW-ONLY calibration items (DO NOT TOUCH — they change feel): I-term clamp ±0.3 vs BF ~0.4 (pid.rs:93); LOADED_SPEED_FRACTION 0.85 (motor.rs:7); SAG_VOLTS_AT_MAX_C 0.9V/cell (battery.rs:5); OCV 1%→0% cutoff cliff (battery.rs:10-24); +RC-smoothing PT1 cutoff cannot-verify-without-blackbox (realistic.rs:700-703). → write these to a docs/ report at integration; change NOTHING in rust.
- **DECISIONS taken (pilot asleep, sensible defaults):** map editor → `/maps/editor`; object builder → `/builder` (resolves the both-wanted-/maps/editor collision); shared 3D `edit-core` built ONCE in the SPINE under `frontend/src/edit-core/`, both features import it (NOT forked); compile-to-drone base template = a representative existing craft (lead picks, e.g. nazgul5_v3/toothpick_3in).
- **WORKTREES:** base branch `feature/world-editors` off integration@8615759, worktree `/Users/fuho/Repos/oc_sprint_wt/world-editors` (node_modules symlinked). Main checkout stays on `integration` — verify before/after every worktree op.
- **BUILD STAGES:**
  1. ✅ SPINE DONE — `feature/world-editors @299befc` (agent af481fbd). 1194 tests green, build clean, subdir routing works natively. Created both pages, vite entries, `src/maps-editor/map-doc.js`, `src/edit-core/edit-core.js`, frozen `WORLD-EDITORS-INTERFACE.md`. Frozen TerrainSpec `{size_m,spacing_m,samples,heights[],water_level_m,lakes[],rivers[]}`; edit-core API `createOrbitRig/pick/createTransformGizmo/snapToGrid/snapToAnchor/ndcFromEvent`.
  2. TEAM LEADS (worktrees off 299befc, node_modules symlinked):
     - ✅ **OBJECT-BUILDER** `feature/object-builder` (agent a791f6af) — DONE: 3 commits `38ace82` part-schema+registry+compile-bridge, `a4d5cf6` assembly binding+tests, `99813d9` shell+UI+/builder e2e. Working tree clean. (Verify green at integration.)
     - ⚠️ **MAP-EDITOR** `feature/map-editor` — original lead `a93348d0501a8ec86` KILLED by a transient 529 overload RIGHT BEFORE verify/commit. All work was on disk uncommitted (rust set_terrain_from_json @lib.rs:351 + wasm REBUILT in rust/pkg; terrain-mesh/topdown/objects-3d/palette/test-fly + 2 test files, 1638 lines; editor.html, main.js, smoke.mjs modified). SendMessage unavailable in this harness → launched RECOVERY agent `ab129718fe1cf4a6d` (Sonnet, bg) to verify green + commit the WIP (NOT rebuild). ⏳ running.
     ON map-editor recovery GREEN → integrate (stage 3). Original task detail:
     - **MAP-EDITOR lead** → branch `feature/map-editor`: owns `src/maps-editor/*`, `maps/editor.html`, AND the new Rust `set_terrain_from_json` (mirror simulation.rs:177-182) + wasm rebuild note. Tasks t3 rust-terrain, t4 terrain-mesh, t5 topdown(height brush+zone paint), t6 objects-3d+palette (consumes edit-core), t7 test-fly (gated on rust terrain api), t8 shell+toggle+/maps/editor e2e.
     - **OBJECT-BUILDER lead** → branch `feature/object-builder`: owns `src/builder/*`, `builder.html`. Tasks part-schema(5 parts: frame/arm/camera_hood/battery/foot), part-library+panel, assembly+snap/fitting(4 arms+symmetry), compile-to-drone (derive motors[].position from wheelbase+arm+CW/CCW, sum massG→total_mass_g, map battery, inherit esc/fc/props/drag from base craft; MUST pass src/drone-json-schema.test.js + rust drone.rs serde; unit-test motor positions vs an existing craft), test-fly via existing spawn path, /builder e2e.
  3. ⬜ INTEGRATE: merge both feature branches onto feature/world-editors, deconflict, **rebuild WASM** (map lead touched rust/src — `cd rust && wasm-pack build --target web`, commit rust/pkg), run cargo+vitest+build+e2e, write CHANGELOG + docs/audit report, update THIS ledger. NO push, NO merge to dev/master.
  4. ⬜ STRETCH (if budget remains): per-feature research agent proposes next features → iterate. Else flag for next session.
- If an agent died/hung: relaunch from this ledger; worktrees + branch state are the source of truth (verify `git -C <wt> log --oneline` before trusting any "done" claim).

**HELD from the pilot-feedback session below (pilot must re-fly nazgul FIRST):** helion10 under-tune, cinelog35 TWR ~2×, micro_whoop rust-preset sync. Do NOT touch these tonight (they're feel/data calls needing the pilot).

## 🎮 PILOT-FEEDBACK SESSION (2026-06-17) — fixes from a real flight test
User flew the build (dev server on :3000) and reported issues. Fixed + committed on `integration` (now 13 commits past 38319e6; vitest 1136/0, e2e ALL PASS, no rust touched so no WASM rebuild):
- `795608c` course-picker infinite recursion on close (Maximum call stack) — BLOCKER, removed self-referential onClose + added window-chrome re-entrancy guard.
- `1c429d2` crash SFX → low sine-body thud (was hi-hat); `db04e76` Doppler now applies to the active drone on flybys (was hard-coded 1.0; exaggerated 2.4× in global/cine view); `596b821` waterfall renders as a slanted curtain not a vertical sheet.
- `ccc5ef8` HOVER DRILL REDESIGN (pilot's spec): semi-transparent green target box (no collider) at spawn XY + target alt; time-on-target accumulates inside, bleeds back at 0.5× outside (forgiving, no hard reset). isInsideHoverBox pure helper; onTarget injected from main.js; renderer.showHoverTarget/hideHoverTarget.
- LIKED (no change): impact spark VFX. UNTESTABLE on fast HW: auto-FPS.
**TUNE WORK (PID investigation agent a5e001ca = NO systemic scaling bug; units BF-faithful; per-preset stale tunes on un-normalized plant, stiffness varies ~7×).** Fixed `132f3f9`: mini_freestyle PID ÷2.2 (confirmed stale-tune bug — gains never retuned after thrust doubled; old tune SANK at full throttle, vz -0.50→+5.04) + micro_whoop PID ÷2.3 (was 2.3× its air65 sibling). JSON gain edits = NO WASM rebuild (runtime add_drone_from_json); re-pinned 2 cargo fingerprints (PID changes mixer saturation). **HELD pending pilot reference read:** helion10 (under-tuned, ×3), cinelog35/v2 TWR (~2× spec, moves fingerprints), micro_whoop rust-preset max_thrust sync (0.15≠0.343).
**PILOT FLEW NAZGUL → "no power, struggles to lift, battery critical on fresh pack."** This was the "baseline is wrong" branch → SYSTEMIC feel issue, NOT PID. Diagnosed (agent ac233e04) + FIXED:
- `54cf2db` THROTTLE CURVE: 5 freestyle/race presets (chimera/evoque/ft5/mini_freestyle/nazgul) had `throttle_curve: 2.0` = `throttle.powf(2)` (realistic.rs:775) → hover needs ~57% stick → gutless. Physically wrong (ESC is ~linear; thrust∝RPM² already). Set →1.0 linear. air65/helion10/micro_whoop already 1.0; cinelog/_v2/toothpick left at 1.5. Full-throttle is curve-independent (1^c=1) so NO fingerprint move, no WASM rebuild (JSON runtime).
- `8615759` BATTERY: arm() never refilled the pack (realistic.rs:1637) → drained across session → "critical on fresh." Made arm() refill to full (fresh LiPo each flight). rust/src change → WASM REBUILT + rust/pkg committed.
- e2e default-drone climb 6.9m→22.7m after throttle fix (confirms restored punch). cargo 325/0, vitest 1136/0.
STILL HELD (pilot to re-fly with the fixes first): helion10/cinelog TWR + PID rescale, micro_whoop preset/JSON sync. ALSO untouched physical: cinelog TWR ~2×, idle_current_a:0.0 on several. 16 commits this session past 38319e6 (HEAD 8615759).
**EARLIER TUNE AUDIT (agent a274668c — TWR audit):** TWRs computed for all 11 presets. No catastrophic TWR now, but SUSPECT: cinelog35/v2 TWR ~7.5 vs cinewhoop spec ~3.7 (drop max_thrust 9.081→~4.7); mini_freestyle TWR 4.92 too LOW for 4S 5" (raise max_thrust 7.848→~11-13) AND its PID/FF are ~10× every other 5" (roll p:197/ff:2181 vs nazgul p:36/ff:395) → prime suspect for "tunes out of whack", verify scaling before changing; micro_whoop Rust preset (0.15) ≠ JSON (0.343) divergence → sync rust/src/presets/micro_whoop.rs; idle_current_a:0.0 on several motors non-physical. helion10 flight-time/climb genuinely BLOCKED-ON-DATA (kv/R can't yield real 30-min spec). NOTE: validation goldens were back-fit to suspect configs, so fixing configs means re-pinning fingerprints + WASM rebuild. AWAITING user steer on which to fix + which preset they were flying.

## 🔬 REVIEW SESSION (2026-06-16, user re-engaged) — working INTEGRATION_PLAN.md §A
User came back and asked to walk INTEGRATION_PLAN.md together + list the 36 features. NOT a resume of feature waves — this is the review/merge phase.
Done so far (all on `integration`, still NOT merged to dev, NOT pushed):
- **§A.1 re-verified green on the machine:** cargo 325/0, vitest 1129/0→**1132/0** (after fixes), build clean, e2e ALL PASS.
- **§A.4 hotkeys:** no collisions (40 unique KEY_MAP actions; Escape handlers mode-scoped). **§A.5 migrations:** ghost v1→v2 / settings / player-profile all SAFE + guarded.
- **§A.2 code-review (8 finder angles + verify):** found 2 real "shipped-but-inert" bugs, BOTH FIXED + committed:
  - **B1** `e65f5ae` — render-quality PRESETS were inert: cycle(`;`)/auto-quality/panel updated state but never called renderer.setRenderQuality; panel never registered. Added single apply-hook (setPresetApplyHook) wired at boot + register panel + apply persisted preset at boot. De-tangled the 2 RQ panels (Q→preset panel only; post-FX panel via its own menu onClick).
  - **B2** `af573b2` — gate-pass drills piggybacked on the world `race` tracker (inherited chase state + fired spurious world-track lap banners/PB saves mid-drill). Gave drills a dedicated RaceTracker; suppress world race scoring while a training session is active.
- **YELLOW ITEMS — user said "fix all"; DONE (8 commits total this session):**
  - `bfd47cf` guard set_world_colliders (stale-wasm) + gate minimap lakes to island scene (no more bleed onto bando/canyon)
  - `245a8be` perf: crash-particles GPU upload only when active; updateFpsBadge cache+skip-unchanged; tickAutoQuality reads _activeId not localStorage per-frame
  - `0061b94` finish-screen: offer "Retry this course" on DNF (Next stays hidden on DNF)
  - `0fc3b65` dedup river width/tangent (was duplicated; physics-OBB vs visual-mesh drift risk)
  - `1d3a2a9` centralize MEDAL_GLYPH/MEDAL_COLOR in training.js (was ×4)
  - `9f815f9` data-drive the 3 inland lakes (was copy-paste blocks)
- **DELIBERATELY NOT "fixed" (data/feel calls, NOT code bugs — left for pilot):** (d) physics validation gates loosened around not-yet-real configs (helion10 climb→20m/s, MQTB bench thrusts 2× shipped) = BLOCKED-ON-DATA, re-tightening needs real flight logs; (e) the 3 inland-lake crash-zone placement + the 2m visible-water-no-splash shoreline ring = intentional design + a pilot feel/look call. Deeper: Rust terrain holds island lakes on every scene (the minimap fix only hid the radar bleed; physics still has them off-island) — flagged for a future scene-aware-terrain pass.
- **FINAL state: cargo 325/0 (no rust touched all session), vitest 1132/0, build clean, e2e ALL PASS.** All 8 commits on `integration`, NOT merged to dev, NOT pushed.
- **REMAINING PLAN STEPS = pilot/user only:** §A.3 fly + judge tuning constants, §B the actual FF-merge to dev + push (loop never pushes).
NEXT integration HEAD = `9f815f9` (was 38319e6). If resuming bookkeeping, base on this.

## ⏸️ STATUS: PAUSED PENDING USER REVIEW (2026-06-16 ~04:40 CEST, after Wave 6)
6 waves done, **36 features on `integration`** (HEAD `38319e6`, 76 commits ahead of dev incl. SPRINT_HANDOFF.md + INTEGRATION_PLAN.md docs, FF-mergeable, ALL GREEN:
cargo 325/0, vitest 1129/0, build clean, e2e ALL PASS, wasm rebuilt). Wave-7 research concluded (C): STOP feature-adding —
value is now gated on human REVIEW, not more code; more waves compound review burden. Handoff doc = `SPRINT_HANDOFF.md` on integration.
**DO NOT launch more feature waves until the user steers** (merges integration, or says resume/keep-going). Cron `c9bcba4e` is now a
review-aware heartbeat (holds unless steered). If user insists on more: prefer ONE deep epic (campaign/playlist progression — Wave-7 contingency) over breadth.
Nothing merged to dev, nothing pushed.

The user (2026-06-16 ~01:54 CEST) gave a STANDING ORDER: run an autonomous wave-based
improvement loop on the FPV sim, using the full token budget productively (real merged
features, not busywork), **wave after wave until the user explicitly stops me**. A durable
cron wakes me at each ~5h token-window reset to resume. THIS FILE is the source of truth that
survives context clears — read it first, then check live agent/branch state before acting.

## The loop protocol (one wave)
1. **Research** — launch ONE research-lead agent (general-purpose, background) to pick the
   top ~10 highest-leverage features. ALWAYS tell it what already shipped (list the
   completed items below) so it doesn't re-pick done work. It must protect its own context
   (delegate heavy reads to sub-agents) and return a tight ranked brief.
2. **Review the brief WITH the user if they're present**; if AFK, pick the frugal high-leverage
   slate myself (group items by file-contention to avoid merge seams).
3. **Managers** — for each chosen epic, create a MANUAL git worktree off current `dev` HEAD
   (NOT isolation:worktree — it can mis-base; see [[agent-worktree-base-verify]]), symlink
   `frontend/node_modules`, branch `sprint/<epic>`. Launch a Sonnet manager per worktree that
   PLANS then delegates impl to Sonnet sub-agents, commits often in-worktree, writes its OWN
   `docs/sprint/<epic>.md` (never root CHANGELOG.md), runs the suites, does NOT merge.
4. **Integrate** — when managers report green, I (orchestrator) merge the sprint/* branches
   onto an `integration` branch (off dev), deconflict hotkeys/shared files, do any cross-team
   call-site WIRING in main.js (managers avoid each other's main.js → they leave wiring seams;
   I connect them), re-run cargo + npm + build, and LEAVE IT FOR USER REVIEW. **Never auto-merge
   to dev, never push.**
   ⚠️ **REBUILD WASM if any wave touched `rust/src`**: `cd rust && wasm-pack build --target web`
   (wasm-pack 0.14.0 IS installed). `rust/pkg/*` is COMMITTED and the runtime reads terrain/physics
   from it — JS tests + vite build do NOT exercise the real wasm, so a Rust change is INERT at
   runtime until rebuilt. (Discovered Wave 6: lake physics from waves 3/5 had been inert.) Commit
   the rebuilt rust/pkg with the wiring.
5. **Flag pilot-only items** (flight-testing physics re-pins, etc.) — do not auto-do.
6. **Loop** — start the next wave (research informed by newly-shipped work).

## Hard rules (from prior-sprint scars)
- ALL agent git ops via `git -C <worktree>`; confirm main repo `HEAD == dev` before AND after
  every merge (worktree git ops leak into the main checkout). See [[parallel-sprint-2026-06-13-fleet]].
- Verify each branch advanced past base (`git -C main log --oneline <branch>`) — don't trust
  an agent's "committed" claim.
- Do ONE hotkey-deconfliction pass at integration (parallel teams grab the same free keys).
- Size the fleet to the budget; Sonnet managers + Sonnet impl, Opus only as orchestrator/synth.
  See [[size-the-tool-to-the-task]].

## Cron
Durable cron fires ~minutes after each 5h window reset (02:5x/07:5x/12:5x/17:5x/22:5x CEST)
to resume this loop. Job ID recorded below. To STOP the loop: user says stop → CronDelete it.

---

## WAVE LOG

### Wave 1 — launched 2026-06-16 ~01:55 CEST (base dev HEAD `1cdcfc8`)
Research brief (agent a21b9c38…) ranked top-10. User chose the 3-manager validation wave.
Worktrees under `/Users/fuho/Repos/oc_sprint_wt/`, all based at `1cdcfc8`, merge-base verified.

| Mgr | agentId | branch / worktree | epic (brief #) | status |
|-----|---------|-------------------|----------------|--------|
| A Audio | a3ce8b599a5c2b595 | sprint/audio-fx / oc_sprint_wt/audio | #1 wire Doppler into audio + #3 crash/impact SFX | ✅ DONE 814 vitest/0 fail, build clean; commits ba072ec,091129a,c5cb050; new files collision-audio.js, doppler-motor.test.js, collision-audio.test.js; main.js touched (audio hooks); follow-ups: doppler clamp aggressive, no SFX mixer fader |
| B Controller | a4f9c39a88b22b51a | sprint/controller-ux / oc_sprint_wt/controller | #4 keybindings in settings export/reset + #5 6 actions TX-mappable | ✅ DONE 811 vitest/0 fail, build clean; commits a52d002,91cccc9,97752ea; no conflicts foreseen |
| C Validation | a0b94a87ba417bbb8 | sprint/validation-calib / oc_sprint_wt/validation | #8 close validation loop (asserts+route UIUC) then #2 per-config flight-time/current calib | ✅ DONE 305 cargo/0 fail; commits 0a6ed63,5d77d7f; re-pinned 3 fingerprints (justified); helion10 30min BLOCKED-ON-DATA; MQTB/UIUC asserts dormant until datasets land |

### Wave 1 — INTEGRATED 2026-06-16 ~02:10 CEST
All 3 branches merged onto **`integration`** (HEAD `71bb138`, off dev `1cdcfc8`), zero conflicts.
Verified GREEN on integration: **cargo 305/0, vitest 836/0, build clean**. Main checkout restored
to dev; wave-1 worktrees removed (branches sprint/audio-fx, sprint/controller-ux, sprint/validation-calib
+ integration preserved for USER REVIEW — NOT merged to dev, NOT pushed).
**SHIPPED (on integration, pending review):** #1 Doppler→audio, #2 flight-time/current calib,
#3 crash SFX, #4 keybind persistence, #5 TX-mappable actions, #8 validation-loop asserts.
**Minor follow-up:** rustc warnings on integration (unused rpm/back_emf in test_mqtb_calibration.rs,
dead speed/altitude fns in validation_metrics.rs) — cosmetic, deferred.
**Pilot/data follow-ups (do NOT auto-do):** doppler clamp [0.5–2.0] may be too aggressive (needs ear);
crash SFX wants crunch layer + mixer fader; helion10 30-min spec blocked on real motor datasheet.
**NEXT WAVE base = integration HEAD `71bb138`** (accumulate on reviewed-pending work, not dev).

**Top-10 brief (Wave 1) — for the NEXT researcher to know what's in-flight/done:**
1 Doppler→audio (A, in-flight) · 2 flight-time/current calib (C) · 3 crash SFX (A) ·
4 keybind persistence (B) · 5 TX-mappable actions (B) · 6 calibrate placeholder physics coeffs
(QUEUED, partly blocked on real flight logs) · 7 structured training mode (QUEUED) ·
8 close validation loop (C) · 9 fixed-timestep/sample-rate decoupling (QUEUED) ·
10 race DNF/crash handling (QUEUED). Excluded: inland-water redesign (own epic), vignette polish,
Epics 7/8 (deferred).

**COMPLETED & ON integration branch (HEAD 71bb138):** Wave-1 items #1,#2,#3,#4,#5,#8 (see Wave 1 INTEGRATED above).

### Wave 2 — research launched 2026-06-16 ~02:12 CEST (agent ae006b26073ffe55c, RUNNING)
Researcher told what shipped (won't re-pick #1-5,#8); base for managers will be **integration HEAD `71bb138`**.
Brief returned (KEY finding: UIUC+MQTB datasets ALREADY on disk → "activate validation" is cheap).
Slate picked (3 managers, base integration HEAD `71bb138`, worktrees /Users/fuho/Repos/oc_sprint_wt/{physics,race,fpv}):

| Mgr | agentId | branch | epic | status |
|-----|---------|--------|------|--------|
| D Physics (rust owner) | a88a26cd294754594 | sprint/physics-calib | #1 activate UIUC asserts + wire C_T/C_P into realistic.rs; #4 MQTB cross-check + retune motor configs | ✅ DONE 305 cargo/0; commits a2bfff0,6f0f391. NUANCE: UIUC asserts already active+passing (not skipping). C_H/K_TL NOT wired — BLOCKED-ON-DATA (placeholder ~1800× off bound; needs fwd-flight blackbox). Fixed 2 real MQTB harness bugs (loaded_omega formula, bench ref values); thrust ratios now 1.00×. No JSON/preset/fingerprint changes. Net = harness-correctness + documented bounds, NOT new flight coeffs. |

**LESSON for future waves:** C_H (hub-force) + K_TL (translational-lift) absolute calibration is BLOCKED-ON-DATA — do NOT schedule wiring them until real forward-flight blackbox logs exist. Same for gyro-noise/propwash/VRS/Mahony. Physics-coeff calibration is largely tapped out until a flight-log corpus exists; favor gameplay/UX/render/feel-VFX epics for autonomous waves.
| E Race | a36cbbe4186ba8380 | sprint/race-fix | #2 DNF/crash-during-race; #8 race-mode UX clarity | ✅ DONE 841 vitest/0, build clean; commits b74f5ac,19ced6c (+1); main.js edits ~L496-512 (race loop block); no menu/role changes |
| F FPV feel | a3a59a673261d894c | sprint/fpv-feel | #6 crash VFX (smoke/sparks) + OSD RSSI; #7 signal-driven video-link degradation | ✅ DONE 867 vitest/0, build clean; commits 6d2efc0,b73316c,f0d7d44(+1); new crash-particles.js, signal-vfx.js; main.js crash-hook+osd region only |

### Wave 2 — INTEGRATED 2026-06-16 ~02:32 CEST
All 3 branches merged onto **`integration`** — HEAD now **`325fe0e`** (was 71bb138). main.js auto-merged clean
(race-loop vs crash-hook regions non-overlapping). Verified GREEN: **cargo 305/0, vitest 872/0, build clean**.
Main restored to dev; wave-2 worktrees removed (branches sprint/physics-calib, sprint/race-fix, sprint/fpv-feel preserved).
**SHIPPED Wave 2 (on integration, pending review):** #1 UIUC asserts confirmed active (C_H/K_TL wiring BLOCKED-ON-DATA, documented),
#4 MQTB harness bug-fixes + bench refs, #2 race DNF/crash handling, #8 race-mode UX clarity, #6 crash VFX + OSD RSSI, #7 signal-driven video degradation.
**Pilot/tuning follow-ups (not auto-done):** crash particle counts/lifetimes, sync-loss thresholds(0.30/0.15)/blink(4Hz), doppler clamp (wave1) all live-tunable constants needing a pilot's eye.
**NEXT WAVE base = integration HEAD `325fe0e`.**

### Wave 3 — research launched 2026-06-16 ~02:28 CEST (agent a5621c8e0d6426763, RUNNING)
Researcher told all wave-1+2 shipped items + the BLOCKED-ON-DATA physics list (steer toward gameplay/UX/world/render/feel/tooling).
Lead candidate: #3 structured training mode (now unblocked — race crash-handling shipped; reuses race timing/HUD/persistence).
Brief returned ~02:30 (fast). Judged wall-clock OK (23 min >> ~11 needed; integration is green-gated so budget-starved
partial work just won't merge). LAUNCHED 3 managers ~02:31, base integration HEAD `325fe0e`, worktrees /Users/fuho/Repos/oc_sprint_wt/{training,cine,water}:

| Mgr | agentId | branch | epic | status |
|-----|---------|--------|------|--------|
| G Training | ac6a36de09ace9852 | sprint/training | #1 training-mode hover-hold vertical slice (data-driven stages) + #2 onboarding fork card | ✅ DONE 896 vitest/0, build clean; commits ca71833,35b724d; new training.js (DRILL_STAGES data-driven, hover-hold live); main.js +1 import +1 block before updateUI; added training/stopTraining roles + Train menu group → integration watch: shares controller-mapping.js/menu-bar.js/flight-actions.js with H |
| H Cine&perf | a2476bcf8df765ec5 | sprint/cine-perf | #5 one-button replay-director cinematic capture + #10 Low/Med/High render presets | ✅ DONE 896 vitest/0, build clean; commit 8cae9ea; new cine-director.js, render-quality.js; main.js NOT touched; added cineCapture role + 2 menu items + renderQualityPreset schema entry → integration watch: shares controller-mapping.js/menu-bar.js/flight-actions.js with G |
| I Inland water (rust owner) | a64a88693dd194330 | sprint/inland-water | #4 phase-1: ONE mountain lake at own level + per-body splash (minimal slice) | ✅ DONE 314 cargo/0, 872 vitest/0, build clean; commits beddf4e,a30725e,9f887f0,c06ec1a; LakeRegion+splash_level_at additive (ocean preserved, regression-tested); ZERO goldens re-pinned; touched realistic.rs+world.rs+island.js+world-layout.js+main.js(scene-attach) |

### Wave 3 — INTEGRATED 2026-06-16 ~02:46 CEST
All 3 merged onto **`integration`** — HEAD now **`60a9d5e`** (was 325fe0e). ONE conflict: flight-actions.js import block (G+H both added imports) → resolved keep-both. main.js auto-merged (G training-hook vs I scene-attach, different regions). Verified GREEN: **cargo 314/0, vitest 920/0, build clean**. Main restored to dev; wave-3 worktrees removed (branches sprint/training, sprint/cine-perf, sprint/inland-water preserved).
**SHIPPED Wave 3 (on integration, pending review):** #1 training mode (hover-hold drill, data-driven stages), #2 first-run Learn/Free-Flight fork, #4 inland lake phase-1, #5 one-button cinematic capture, #10 Low/Med/High render presets.
**Pilot/tuning follow-ups (not auto-done):** training hover-hold params (2m±0.5m, 5s); lake placement/look; render-preset defaults.
**NEXT WAVE base = integration HEAD `60a9d5e`.**

### Wave 4 — research launched 2026-06-16 ~03:26 CEST (agent ad6a47827a4f79e69, RUNNING)
Cron b721e153 fired (~03:26, late but fired). Verified clean: main on dev, integration 60a9d5e, no worktrees, no unintegrated work.
Fresh window (reset ~02:53, next ~07:53) → full budget. Researcher told all 16 shipped items (waves 1-3) + BLOCKED-ON-DATA list.
Brief returned ~03:30 (caught a latent bug: drill best-time save maybe never wired into pass flow — J to reconcile vs G's claim).
LAUNCHED 3 managers ~03:31, base integration HEAD `60a9d5e`, worktrees /Users/fuho/Repos/oc_sprint_wt/{progression,challenges,orientation}:

| Mgr | agentId | branch | epic | status |
|-----|---------|--------|------|--------|
| J Progression | ab93d91906c528783 | sprint/progression | #1 bronze/silver/gold medal tiers + #2 wire drill best-times + ship GATE_PASS/SPEED_BURST drills | ✅ DONE 948 vitest/0, build clean; commit e6ea1a9; medalFor/nextTierDelta + medal badges; 2 new evaluators + 3 new drills. Best-time-save = NO BUG (wired at main.js:637). DEFER→W5: new drills need stage-picker UI (G deferred) + runtime state wiring (state.airspeedMs, state.gatesPassedThisFrame) — not pilot-reachable yet so not inert-exposed |
| K Challenges | a4f20e0d61d7f96ef | sprint/challenges | #4 4-6 curated challenge courses (w/ tiers metadata) + #5 course export-import shareable string | ✅ DONE 995 vitest/0, build clean; commits 23559e9,724282a,aa5c453,57aadfa; 5 bundled courses w/ {gold,silver,bronze}ms tiers + Challenges tab in course-picker; courseTo/FromShareString base64 + 2 gate-editor buttons; controller-mapping.js NOT touched |

### Wave 4 — INTEGRATED 2026-06-16 ~03:42 CEST
All 3 merged onto **`integration`** — HEAD now **`c877ae2`** (was 60a9d5e). ZERO conflicts (fully disjoint file sets).
Plus 1 orchestrator WIRING commit: pass WORLD_POIS to drawMinimap in main.js → activates L's island minimap POI dots (null-guarded for other scenes).
Verified GREEN: **cargo 314/0, vitest 1033/0, build clean**. Main restored to dev; wave-4 worktrees removed (branches sprint/progression, sprint/challenges, sprint/orientation preserved).
**SHIPPED Wave 4 (on integration, pending review):** #1 medal tiers (training drills), #2 +3 drills +2 evaluators (best-time-save = no bug), #4 5 challenge courses + Challenges tab, #5 course share-strings, #3 minimap POIs + launch signpost, #6 controller-detection first-run.
**DEFERRED WIRING (→ Wave 5, NOT yet live):** (a) stage-picker UI + inject state.airspeedMs/state.gatesPassedThisFrame into training tick → makes J's GATE_PASS/SPEED_BURST drills reachable+functional; (b) thread challenge course `tiers` → race finish-screen result so #1 medals show for #4 challenges (currently medals work for training drills only).
**NEXT WAVE base = integration HEAD `c877ae2`.**
| L Orientation | acf9c1ecd8312c74b | sprint/orientation | #3 spawn signpost + minimap POIs + #6 controller-detection first-run branch | ✅ DONE 930 vitest/0, build clean; commits 6b7f4ae,3382af2,1e2d494; WORLD_POIS + createLaunchSignpost (renders) + minimap POI loop + detectInputMode first-run branch; main.js NOT touched; controller-mapping.js only showNoController (clean for K). WIRING: drawMinimap needs WORLD_POIS 5th arg passed in main.js (1-line, do at integration to activate POI dots) |

Disjoint file sets: J=training.js/finish-screen.js/leaderboard.js + main.js training block; K=course-picker/gate-editor/course-store; L=minimap/world-assets/tutorial/input/controller-mapping.
Cross-dep: #4(K) tiers metadata composes with #1(J) medalFor helper — K defines `{gold,silver,bronze}` ms shape, documented for J. K+L both may add a single role line to controller-mapping.js → minor merge friction, told to localize.
DEFERRED to Wave 5: #7 tips-persist + flight-axis remap (med risk, hot input path), #8 more lakes + minimap water, #9 ghost-unification (med risk), #10 replay crash-marker. Excluded: new biome/multiplayer/AI (L/XL).
Wave-4 research agent: ad6a47827a4f79e69 (done).
Original carry-over candidates (researcher decided above):
Strong carry-over candidates (researcher decides, don't force): #3 challenge/scenario layer + medals and #6 course/scenario export-import
(NOW UNBLOCKED — they build on the training/finish-screen/leaderboard spine that shipped Wave 3; the brief said do these AFTER #1, which is done);
#7 spawn-area signposting/minimap POIs; #8 a11y + keyboard-only flyability pass. Heavier/deferred: #4 water phase-2 (rivers/waterfalls),
new biome/scene, multiplayer (XL). Physics-coeff calibration stays BLOCKED until flight logs exist.

## CUMULATIVE PROGRESS (as of Wave 6 integrated)
6 waves, 36 features shipped to `integration` (HEAD 0ad6ace), all green (cargo 325/0, vitest 1129/0, build clean, WASM REBUILT), NONE merged to dev, NONE pushed.
Wave6: per-course-ghost(bugfix), finish-retry/next, leaderboard-ghost-playback, drill-ladder, auto-quality-toggle-live, coachmarks, river+waterfall.
DIMINISHING RETURNS: cheap greenfield tapped out; remaining work = finishing seams + retention + bigger epics. Consider depth (one large epic/wave) or user steer.
--- (older waves) ---
5 waves prior: see Wave 1-5 sections above.
Wave1: #1 doppler-audio, #2 flight-time calib, #3 crash-SFX, #4 keybind-persist, #5 TX-mappable, #8 validation-asserts.
Wave2: UIUC-asserts-confirmed, MQTB-harness-fixes, race-DNF, race-UX-clarity, crash-VFX, OSD-RSSI, signal-video-degradation.
Wave3: training-mode, onboarding-fork, inland-lake, cinematic-capture, render-presets.
Wave4: medal-tiers, +3-drills+2-evaluators, 5-challenge-courses+tab, course-share-strings, minimap-POIs+signpost, controller-detection-firstrun.
Wave5: challenge-medals-live, 4-drills-playable, player-profile-screen, +2-lakes, minimap-water, render-preset-hotkey, auto-quality-watcher(dormant).
USER ACTION WHEN BACK: review `integration` branch → merge to dev if happy. To STOP the loop: tell me, I CronDelete b721e153.

### Wave 6 — research launched 2026-06-16 ~04:06 CEST (agent aac146a7be47c662d, RUNNING); base will be integration HEAD `ff67fec`
ASKED RESEARCHER to be HONEST about diminishing returns (5 waves done; remaining may be polish/finishing). If it confirms, consider shifting to depth (one bigger epic/wave) or flagging for user to steer. Brief returned ~04:08. HONEST SIGNAL confirmed: cheap greenfield tapped out; remaining leverage = finishing seams + retention loops (still real value). Found a BUG: ghost PBs stored under one global key → wrong-course replay.
LAUNCHED 3 managers ~04:09, base integration HEAD `ff67fec`, worktrees /Users/fuho/Repos/oc_sprint_wt/{retention-loop,training-ladder,rivers}:

| Mgr | agentId | branch | epic | status |
|-----|---------|--------|------|--------|
| P Retention-loop | a5f73012772ae19a9 | sprint/retention-loop | #3 per-course ghost keying (BUG) + #2 finish Retry/Next buttons + #5 leaderboard ghost playback | ✅ DONE 1069 vitest/0, build clean; commits 0674fbb,7a0833d,28f4aa2,09e4426; ghost keyed per-course (v1→v2 migration); finish Retry/Next buttons (DNF omits); leaderboard ghost persist+playback (decimate≤600 samples); _armRace() helper + window.fpvArmRace/fpvGhost bridges. Owns main.js this wave |
| Q Training-ladder | adae6eacb47566ac0 | sprint/training-ladder | #4 guided drill sequence/unlock + #1 auto-quality opt-in toggle + #10 first-use coachmarks | ✅ DONE 1085 vitest/0, build clean; commits 509dab7,2b54cc0,31dacc2,da1ffbe,42e8753; drill-ladder pure+badges, auto-quality checkbox LIVE, 4 coachmark tips. main.js NOT touched. INTEGRATION WIRING NEEDED (do after merging P who owns main.js): (1) call syncAutoQualityCheckbox() at boot after loadAutoQualityPrefs; (2) fire triggerTipsEvent('first_flight') at first-arm + triggerTipsEvent('first_pass') in training onPass — else #10 coachmarks never show. Badges are display-only hints (not hard gate, per ISSUES). |
| R Rivers (rust owner) | a09cc95bf4de123ab | sprint/rivers | #6 one river spline + one waterfall + per-body splash (phase 1) | ✅ DONE cargo 325/0, vitest 1099/0, build clean; commits 19fe649,7af7c81,2552ecc; RiverSegment OBB splash (lake>river>ocean) + waterfall quads + minimap river; no goldens; added WASM add_river_segments binding (NEEDS wasm rebuild + main.js call-site wiring) |

### Wave 6 — INTEGRATED 2026-06-16 ~04:28 CEST
All 3 merged onto **`integration`** — HEAD now **`0ad6ace`** (was ff67fec). ZERO conflicts (P/Q/R fully disjoint).
Orchestrator WIRING commit (main.js, all teams avoided each other's): river splash registration sim.add_river_segments(guarded) + minimap river (riverSegments→pts) + triggerTipsEvent('first_flight')@first-arm + ('first_pass')@drill-onPass (activates Q's coachmarks).
⚠️ **WASM REBUILT** (wasm-pack 0.14.0): committed rust/pkg was STALE vs accumulated rust (lakes waves3/5 + rivers wave6) → those physics were INERT at runtime until now. Now live (add_river_segments binding present). **This is why the protocol now mandates wasm rebuild at integration.**
Verified GREEN: **cargo 325/0, vitest 1129/0, build clean**. Main restored to dev; wave-6 worktrees removed (branches sprint/retention-loop, sprint/training-ladder, sprint/rivers preserved).
**SHIPPED Wave 6 (on integration, pending review):** #3 per-course ghost (BUG FIXED, v1→v2 migration), #2 finish Retry/Next, #5 leaderboard ghost playback, #4 drill ladder sequence/badges, #1 auto-quality opt-in toggle (LIVE), #10 first-use coachmarks (triggers wired), #6 river+waterfall+splash.
**DEFERRED (→ Wave 7):** auto-quality checkbox boot-sync (minor cosmetic — syncAutoQualityCheckbox() not called at boot; checkbox works when clicked but may not reflect persisted state on reload).
**NEXT WAVE base = integration HEAD `0ad6ace`.**

### Wave 7 — research launched 2026-06-16 ~04:30 CEST (agent acbf313f031f781af, RUNNING)
Given diminishing returns, asked researcher for a BREADTH-vs-DEPTH-vs-STOP(review&merge) call (A/B/C) + honest read on integration-branch review risk/size. Backlog: #7 replay crash-marker, #8 challenge playlist, #9 photo gallery, river phase-2, auto-quality boot-sync. Will act on its recommendation: if C (well dry / too big to review) → pause autonomous waves, surface to user that integration (36 features) is ready for review/merge, keep cron armed. If A/B → proceed with chosen slate, base 0ad6ace.

Contention: P OWNS main.js (race/ghost regions); Q avoids main.js (frontend panels); R=rust+world-layout/island/minimap. minimap.js: R only this wave. Disjoint otherwise.
DEFERRED to Wave 7: #7 replay crash-marker, #8 challenge playlist (needs #2), #9 photo gallery. Physics-coeff STILL BLOCKED.
INFLECTION NOTE: post-Wave-6, reassess — shift to depth (one bigger epic/wave), or surface to user that autonomous high-leverage work is thinning (they may want to review/merge integration, or redirect). Continue until user stops.
Wave-6 research agent: aac146a7be47c662d (done).
Original candidate list (researcher decided above):
Carry-over: #6 ghost-chase (race the gold-medal ghost), #8 replay crash-marker/jump, #10 guided intro drill (stage picker now exists), auto-quality opt-in toggle UI (finish #4). Plus fresh ideas. Physics-coeff STILL BLOCKED. Excluded: biome/multiplayer/AI.

### Wave 5 — research launched 2026-06-16 ~03:44 CEST (agent a3b7cfe735e6c5cd2, RUNNING); base will be integration HEAD `c877ae2`
Brief returned ~03:48 (verified+excluded 3 already-shipped candidates: flight-axis remap, tips-persist, in-flight reference).
LAUNCHED 3 managers ~03:49, base integration HEAD `c877ae2`, worktrees /Users/fuho/Repos/oc_sprint_wt/{progression-live,water-world,adaptive-perf}:

| Mgr | agentId | branch | epic | status |
|-----|---------|--------|------|--------|
| M Progression-live | a586206fc5fba54ba | sprint/progression-live | #1 course tiers→finish medals + #2 inject drill state + minimal stage-picker (4 drills playable) + #3 player-profile screen | ✅ DONE 1046 vitest/0, build clean; commits fc40b6e,991bee0,44b4bf6; medals now show on challenge finishes; 4 drills playable (startTraining0-3 menu+roles, gatesPassedThisFrame/airspeedMs wired); new player-profile.js + View-menu panel. Added startTraining0-3+playerProfile roles + handlers → SHARES controller-mapping.js + flight-actions.js with O (both additive, hand-resolve at integration) |
| N Water-world (rust owner) | a45b5a55011b2af3c | sprint/water-world | #7 +2-3 inland lakes + #5 render lakes/rivers on minimap | ✅ DONE 316 cargo/0, 1037 vitest/0, build clean; commits 6510d28,c00eca9,6016b0a,7700d40; 3 lakes total (2 new), minimap disks; analytic_height untouched (no goldens); side-fix realistic.rs lakes.len()==1→>=1; drawMinimap +6th lakes param (wired at integration) |

### Wave 5 — INTEGRATED 2026-06-16 ~04:05 CEST
All 3 merged onto **`integration`** — HEAD now **`ff67fec`** (was c877ae2). ZERO conflicts (ort absorbed M+O additive overlap on controller-mapping.js/flight-actions.js).
Plus 1 orchestrator WIRING commit: cache terrain.lakes + pass to drawMinimap 6th arg → 3 lakes render on radar.
Verified GREEN: **cargo 316/0, vitest 1062/0, build clean**. Main restored to dev; wave-5 worktrees removed (branches sprint/progression-live, sprint/water-world, sprint/adaptive-perf preserved).
**SHIPPED Wave 5 (on integration, pending review):** #1 challenge medals now show on race finish, #2 all 4 training drills playable (state-wired + Train menu picker), #3 player-profile/career-stats screen, #7 +2 inland lakes, #5 minimap lake rendering, #9 cycleRenderPreset hotkey(;)+TX, #4 auto-quality FPS watcher.
**DEFERRED (→ Wave 6):** auto-quality (#4) ships ENABLEABLE-BUT-DORMANT — needs an opt-in toggle UI in the render-quality panel (setAutoQualityEnabled is the hook; fpvsim.autoQuality persists). Hotkey #9 works fully.
**Pilot/tuning follow-ups (not auto-done):** lake placements/levels; auto-quality FPS thresholds (45/55) + 2s hold.
**NEXT WAVE base = integration HEAD `ff67fec`.**
| O Adaptive-perf | a60cc3bab2be56627 | sprint/adaptive-perf | #4 auto-quality by FPS (hysteresis+user-lock) + #9 in-flight render-preset hotkey/TX toggle | ✅ DONE 1045 vitest/0, build clean; commits 8466bcf,fce9087; main.js NOT touched (ticks via handleActions). ✅ WATCH1 RESOLVED: Semicolon(;) IS free on integration base (no ; binding, ambient-audio no longer in KEY_MAP — my ;=env-audio memory was stale). No collision. ⚠️ WATCH2: auto-quality ships DISABLED-by-default, opt-in toggle UI deferred → wire a settings toggle at integration if trivial. Added cycleRenderPreset role (controller-mapping.js) + handler+tick (flight-actions.js) — localized for M merge |

Contention: M OWNS main.js this wave; N=rust+minimap+world-layout/island; O avoids main.js (uses render-quality/perf-meter hooks). M+O both add additive lines to controller-mapping.js + flight-actions.js → hand-resolve at integration (told both to localize).
DEFERRED to Wave 6: #6 ghost-chase (med), #8 replay crash-marker (med), #10 guided intro drill (after #2 picker). Physics-coeff STILL BLOCKED. Excluded: biome/multiplayer/AI.
Wave-5 research agent: a3b7cfe735e6c5cd2 (done).
Original candidate list (researcher decided above):
Strong: (A) "make training real" — stage-picker UI + wire airspeedMs/gatesPassedThisFrame so the 5 drills are playable [closes Wave-4 deferred (a)]; (B) thread challenge tiers→finish medals [closes deferred (b)]; (C) #7 tips-persist + flight-axis remap; (D) #8 more lakes + minimap water; (E) #9 ghost-unification (race the gold ghost); (F) #10 replay crash-marker. Physics-coeff calibration STILL BLOCKED. Excluded: new biome/multiplayer/AI.

main.js lanes: G owns the gameplay update-loop region; H told to AVOID main.js (use flight-actions+menu); I minimal/none.
Risk note: I (water) is highest-risk (render+physics coupling); told to ship one lake or honestly report failure — if messy, DON'T integrate it.
DEFERRED to Wave 4: #3 challenge/medals + #6 course-sharing (build on #1's finish/persistence spine), #7 spawn-signposting,
#8 a11y/keyboard pass, #9 angular-damping fit (low-confidence). New scene/biome + multiplayer = excluded (too heavy).
Wave-3 research agent: a5621c8e0d6426763 (done).

main.js contention: E touches race-loop region (~L500-583), F touches crash-hook region — different blocks, hand-check at integration.
DEFERRED to later waves: #3 training mode (L, after #2), #5 inland water (L epic), #9 dt-clamp hardening (downgraded), #10 angular-damping calib (after prop/motor data-anchored).
Wave-2 research agent: ae006b26073ffe55c (done). On integration, base next wave on the new integration HEAD.

**Roadmap note:** `docs/research/realism-gap/09-roadmap.md` + `11-execution-plan.md` are CURRENT;
the validation/integration `sprint/*.md` docs are PARTLY STALE (they repeat a since-fixed
"throttle_curve never applied" finding — it IS applied at rust/src/physics/realistic.rs:762).
