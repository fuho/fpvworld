---
name: parallel-sprint-2026-06-14
description: "2026-06-14 6-team token-window sprint — worktrees, branches, agent IDs, epics, merge plan"
metadata: 
  node_type: memory
  type: project
  originSessionId: 5bdf35e1-ed9f-44d4-9d6e-278f6c6dacd8
---

5h token-window sprint (CTO/CPO mode): user away, fill the window, run many parallel teams frugally. 6 PM agents (sonnet), each owns one epic in its own worktree + branch off dev HEAD `04886c8`. Worktrees: `/Users/fuho/Repos/oc_sprint_wt/<epic>` with `frontend/node_modules` symlinked from main. Each team writes its OWN changelog `docs/sprint/<epic>.md` (root CHANGELOG.md left untouched to avoid conflicts), commits often, does NOT merge to dev (branches left for review).

Teams (epic — branch — agentId):
- ESC layer/active braking (C3, exclusive rust/src owner) — sprint/esc-physics — a34fe63ca4de5dcf3
- Race gameplay loop (lap timing/PB/ghost/modes/course IO) — sprint/race-loop — a425086745cb8698a
- Physics validation harness (READ-ONLY on physics, adds rust/tests/validation_*.rs + tools/) — sprint/validation — aed94bff4dfe3494a
- Audio realism (wind-rush/doppler) — sprint/audio — a124b677ce7367a43
- New environments/scenes — sprint/world — a22baebff705ed208
- Onboarding/controller/keymap UX — sprint/ux — a735925863654d96c

Batch 2 LAUNCHED: EPIC-VIS (sprint/vis, af2067b37d8599f2e — renderer post-FX/cine-cam DoF+motion-blur/sky) and EPIC-TELEM (sprint/telem, affd1301f0a518225 — blackbox step-response + FFT/PSD dashboard, JS-only).

COMPLETIONS:
- AUDIO done: commit c6abc71, 536 tests green. wind-audio.js + doppler.js + audiolab bank C. Minor follow-on left: apply doppler factor to motor voices, gust whoosh.
- RACE done: commit 5362c17, 573 tests green. race-modes/leaderboard/finish-screen/course-picker + race-hud/main.js. GAP: window.fpvOpenCoursePicker needs a keybinding/menu item to be reachable (add in flight-actions.js at merge).

- UX done: commit d25762a, 541 tests green. calibration-wizard.js + keymap-view.js + tips.js. FLAGS: bound keymap view to K which COLLIDES with sun/weather panel hotkey — pick a free key at merge; guided first-run onboarding lighter than specced (tips cover part).

- TELEM done: commit a1c495c, 524 tests green. fft.js (radix-2, tested) + step-response-view.js + spectral-view.js. FLAGS: bound T (collides with tuning panel) and K (collides with sun panel AND UX keymap-view) — deconflict at merge.

- WORLD done: commits 2f13093 + 4c63a57, 533 tests green. Two scenes (warehouse bando ?scene=bando, forest canyon ?scene=canyon) via URL-param scene picker + World menu items; 5 new generators in assets/bando.js (in /library). Colliders via existing set_world_colliders. Minimal main.js touch.

- VIS done: commit 374556a, 516 tests green. post-fx.js (DoF/motion-blur/bloom/ACES) + sky.js (sky dome + render-quality panel) + photo-mode.js. Bound Q=render-quality, O=photo-mode (O COLLIDES with autotune panel). Cine path only; FPV untouched.
- REPLAY launched (batch 3): sprint/replay — full-session recorder + scrub timeline + export, JS-only new files, told to bind BracketLeft ([).

- REPLAY done: commit 792aab3, 561 tests green. replay-recorder.js (ring buffer 50Hz×600s) + replay-player.js (slerp/lerp scrub) + replay-panel.js + JSON export/import. Bound KeyT (it's free in input.js KEY_MAP but tuning-panel handles T outside input.js) — so T is now TRIPLE-booked.

HOTKEY DECONFLICTION (do ONE pass at merge): collisions on K (sun-panel vs ux:keymap-view vs telem:spectral), T (tuning-panel vs telem:step-response vs replay:toggleReplayPanel), O (autotune vs vis:photo-mode), Q (vis:render-quality — verify free). Reassign new panels to free keys. This is a recurring sprint hazard — see [[parallel-sprint-2026-06-13-fleet]].

- VALID done: commit 905118a, 267 rust tests green. rust/tests/validation_metrics.rs + validation_fingerprint.rs (additive, no rust/src edits) + tools/validation/report.js spec-vs-sim delta table. FINDINGS for physics/data: F-01 throttle_curve unapplied (esc team fixing); F-02 ControllerInput.armed doesn't arm rust engine (WASM-path asymmetry, real bug); F-03 mini_freestyle.json max_thrust=3.5N placeholder (sinks at full throttle); F-04 helion10.json idle_current_a=2.5A inflates hover current ~10x.

- ESC-PHYSICS done (LAST epic): commits 0b9f953 + 3a8d5aa, 242 cargo + 504 JS green. esc.rs (clamp→deadband→PT1 slew→braking→clamp), EscConfig.braking added, throttle_curve wired, wasm rebuilt, BETAFLIGHT_ALIGNMENT updated. Re-pins (documented): propwash 80→600 deg/s, flip 20→200, hands-off 0.5→300 deg/s window, hover current >0.4A — ESC lag amplifies VRS/limit-cycles; NEEDS human flight-test. Also: response_time cut to 3-5ms (was double-counting rotor TC), min_throttle≤motor_idle fixed in 3 JSONs. Caught+fixed a duty wind-up bug.

ALL 9 EPICS DONE. INTEGRATION CAPSTONE launched: agent a94acf276bbd61080, branch sprint/integration (worktree oc_sprint_wt/integration). Merges all 9 sprint/* (order: esc-physics, validation, then frontend union-merging main.js/input.js), re-baselines validation_fingerprint goldens (pre-ESC), deconflicts hotkeys, applies F-03/F-04, wires race course-picker key, runs cargo+npm+build. Leaves branch for review (no merge to dev).

INTEGRATION CAPSTONE DONE: branch sprint/integration (24 commits ahead of dev, tree clean), all 9 merged, NOT pushed/not merged to dev. cargo test 275 green, npm test 760 green (INDEPENDENTLY re-verified 760), npm build OK, wasm rebuilt. Hotkeys deconflicted: telem-spectral K→Slash(/), replay T→Backquote(`), vis kept O+Q, race course-picker→KeyE. F-03 mini_freestyle max_thrust 3.5→7.848N + F-04 helion10 idle 2.5→0.35A applied. Fingerprint goldens re-baselined (ESC cuts peak RPM ~10-20%).
HUMAN FOLLOW-UPS recorded by integrator: (1) rust/src/presets/mini_freestyle.rs still has OLD max_thrust 3.5 — update to match JSON; (2) any static help/keymap text for replay/telem keys; (3) flight-test the ESC re-pins (big propwash/flip tolerance loosenings). To ship: user reviews sprint/integration then merges to dev. Worktrees under oc_sprint_wt/ can be removed after.

VERIFIED INDEPENDENTLY: cargo test 275/0 (exit0, summed per-binary), npm test 760/0, app boots with NO console/page errors (109 modules). Handoff doc committed: SPRINT_2026-06-14.md on sprint/integration (now 25 commits ahead). E2E SMOKE: fails identically on BOTH dev AND integration at smoke.mjs:238 (canvas focus-click intercepted by debug-info HUD window in #window-layer) — PRE-EXISTING bug, NOT a sprint regression; app boots fine.
KEY NUANCE on mini_freestyle.rs preset fix: NOT a one-liner — would break test_mini_freestyle_config, hover-throttle expectation (realistic.rs:2352 =0.53), and preset fingerprint golden. It's a physics retune; preset is test/legacy-only (runtime uses JSON which is fixed). Correctly left for human flight-test.
POLISH ROUND launched: agent adb7f17b319988573 on sprint/integration — fix pre-existing e2e (pointer-events:none on HUD window backgrounds, keep titlebars clickable), verify in-app keymap labels for reassigned keys (/ ` E O Q), investigate F-02 only if trivial. Gated on all suites staying green. MUST re-verify after it finishes (it edits the deliverable).

WAVE 1 FULLY VERIFIED + HARDENED + SHIPPED to sprint/integration (27→ commits ahead of dev): polish commit e8a3f58 fixed the pre-existing e2e (HUD windows click-through via pointer-events + titlebar auto; tutorial suppressed headless; stale panel asserts updated) — e2e now exits 0 with substantive PASSes. Independently re-verified: cargo 275/0, vitest 760, e2e PASS, build OK. CHANGELOG consolidated (2d8ab18). Handoff: SPRINT_2026-06-14.md. F-02 documented (ControllerInput.armed is dead in physics step loop — design decision, not fixed).
WAVE 2 launched (off integration, pre-authorized "prepare more work"): a11y (a85fc58b7550e07ac, sprint/a11y — UI scale + colorblind HUD + settings grouping) and perf (ab386d392b67edc28, sprint/perf — code-split 604kB chunk). Both green-gated, must keep e2e+tests green. When done: merge both into sprint/integration, re-verify, done. Sent user a PushNotification at wave-1 completion.

SPRINT FULLY COMPLETE. Both wave-2 merged into sprint/integration (HEAD eb5f8af, 32 commits ahead of dev, tree clean). FINAL VERIFY (independent): cargo 275/0, vitest 781, npm run build clean (no size warning), e2e 14 PASS/0 FAIL. 11 epics total (9 wave-1 + a11y + perf). 12 worktrees under oc_sprint_wt/ (11 epic branches + integration) — removable after the user merges sprint/integration→dev. SPRINT_2026-06-14.md + CHANGELOG [Unreleased] are the canonical summary on the branch.
REMAINING = PILOT-ONLY (do NOT auto-do): flight-test ESC re-pins; mini_freestyle.rs preset retune (physics, breaks 3 pinned tests by design); F-02 arming design decision. Loop STOPPED — sprint goal achieved at high quality; further autonomous work would need user steering. When esc-physics finishes -> launch INTEGRATION CAPSTONE: new integration branch off dev, merge all sprint/* in sequence, resolve hotkey collisions + main.js additive blocks + drone-JSON edits, apply validation F-03/F-04 JSON fixes, run full cargo test + npm test + build, report. Then a QA/verify round.

MERGED TO DEV (2026-06-14, later session): `sprint/integration` (eb5f8af, 32 ahead, dev 0 ahead) fast-forwarded into dev cleanly; all 12 sprint worktrees pruned (`git worktree remove`) + empty oc_sprint_wt/ dir removed. Sprint branches still exist. Post-merge UX fixes committed on dev (f858176 + a497e5f): (1) ";" env-audio bug — arming re-enabled ambient AND the separate wind-audio howl that ";" never controlled; fixed so ";" gates BOTH ambient-audio + wind-audio in lockstep and both respect an explicit-mute flag so arming won't override (ambient-audio.js/wind-audio.js userMuted + setWindAudioEnabled; flight-actions.js). (2) Menu gaps — surfaced the orphan windows/features the sprint left key-only: Spectral analysis, Step response, Replay session, Select course, Photo mode, Render quality/post-FX, Keymap/rebind (all already wired to keys / T ` E O Q K, just absent from menu-bar.js). (3) Battery/power chart relabeled (header + spelled-out Voltage/Current/Power strips; window title Power→"Battery / power"). SECOND round (a497e5f): (4) render-quality panel (Q) was a bare position:fixed div — now a window-chrome window in #window-layer (chrome+drag, hidden by H); (5) photo-mode (O) snapped back to the cine preset every idle frame — added renderer._photoFreeze to suppress cineCam.update() while OrbitControls owns the cine cam + enabled screen-space pan/arrow-key move; (6) UI-scale slider was a no-op (dead --ui-scale var; windows live in #window-layer sibling of #ui-overlay) — now applies CSS `zoom` to #ui-overlay/#menu-bar/#window-layer live, and window-chrome drag is zoom-aware (freeze + pointermove divide visual coords by layerZoom()) so dragging stays 1:1 at any scale. NOTE for future: zoom on #window-layer means any new drag/resize math must stay zoom-aware. All verified in-browser (Playwright): drag 1:1 at 1.3x, photo idle-drift 0, render-quality hides with HUD. vitest 781 green, build clean, 0 console errors. PILOT follow-ups below still open.

MERGE-TIME TODOs (DONE at FF-merge except pilot items): wire race course-picker keybinding; resolve hotkey collisions (K/T/O above); resolve main.js additive blocks across race/audio/world/ux/vis/telem/replay; resolve drone-JSON edits (esc team); apply VALID findings F-03/F-04. — All were resolved on sprint/integration before the merge.

Contention note: only esc-physics touches rust/src. Several teams make MINIMAL additive edits to main.js — expect to hand-resolve main.js + drone-JSON merges at review. Continue a team with SendMessage to its agentId. See [[parallel-sprint-2026-06-13-fleet]] for prior worktree-leak hazards.
