---
name: parallel-sprint-2026-06-13-fleet
description: "18-team parallel sprint (2026-06-13 PM): what merged to dev, what's held/ready, hotkey-collision + worktree-git-leak lessons"
metadata: 
  node_type: memory
  type: project
  originSessionId: 427c4701-7085-4458-af03-df73c3f0ce71
---

18-team background-agent sprint, 2026-06-13 ~13:45. Each team = opus lead in an
isolation:worktree, base-pinned to dev HEAD 5591762, told to own/avoid a reserved
file set so the prop-damage work stayed conflict-free. See [[fpv-sim-project-state]].

**MERGED to dev, verified green (211 rust + 253 JS tests):**
- `wind` — new `rust/src/wind.rs` (OU/Dryden turbulence WindField, 10 tests) + one-line
  `pub mod wind;`. NOT integrated into flight — realistic.rs untouched; the wiring is a
  documented unapplied patch in repo root `WIND_INTEGRATION.md` (drag uses v_air = v - wind).
- `drone-library` — 3 sourced JSON drones: toothpick_3in (XING2 1404 3"), evoque_f6
  (Nazgul Evoque F6 6"), helion10 (iFlight Helion 10 cinelifter). Auto-discovered by glob.
- `tests` — +166 tests (rust: world_collision/rates_curves/battery_sag; JS: drone-json
  schema, tune-store round-trip, controller-mapping edges). Fixed its hardcoded "8 drones"
  guard to 11 after the drone-library merge (commit 59900a5).
- `e2e-smoke` — `tools/e2e/smoke.mjs` self-contained headless Playwright smoke test (boots
  its own vite preview + chromium, drives arm/throttle/panels, 13 assertions) + `npm run e2e`
  script + `.gitignore` for artifacts. Playwright NOT a committed dep (README documents
  `npx playwright install chromium`). dev now @ 3f7e498.

**HELD for user check — prop-damage phase 1** on branch `sprint/prop-damage-phase1`
(@28b5a5f), NOT merged (honoring the original "stop for my check" gate). Phase 1 =
damage now drives the motor coefficients: k_thrust·(1-d)³, k_q·(1-d)⁴ in motor.rs step()
(+damage arg, +back-EMF free-run ceiling); deleted the 40% thrust floor and
PROP_DAMAGE_THRUST_LOSS. Effects (cargo-test-proven): d=1→~0 thrust, damaged prop
free-runs ~10-15% faster while current drops, one dead corner = real PID-fought bias,
residual yaw emergent. Phases 2 (imbalance vibration) + 3 (audio signature) NOT started.

**INTEGRATED into dev 2026-06-13 (commit 8afc311):** all 13 overlay features landed
in one pass with a deconflicted keymap (Z OSD, I radar, ; ambient, ' cine, , shot,
. clip, [ ghost-rec, ] ghost-play, \ race-reset, - weather, = bbview, ` settings,
0 gate-editor, ? help; weather-cycle + tutorial role-only). Done by checking out the
conflict-free new module files + hand-authoring the 7 shared hook files (input.js,
controller-mapping.js, flight-actions.js, main.js, renderer.js, ui.js, index.html)
ONCE — not 13 git-merges. So `git branch --merged dev` still lists the sprint/* branches
as unmerged (content cherried, commits not), and they are now redundant/deletable. 479
frontend tests + vite build green; MCP-browser runtime smoke: 0 console errors, every
subsystem inits + toggles. Prop-damage phase 1 also merged + wasm rebuilt (7dcab40).

**(historical) READY but UNMERGED — all collided and needed key-deconfliction first:** the frontend
overlays each grabbed KeyZ and/or KeyI and edited the same hook files (input.js KEY_MAP,
controller-mapping.js ROLE_ACTIONS, flight-actions.js, main.js, index.html). KeyZ wanted
by minimap/ghost/ambient-audio/cinecam/weather/capture; KeyI by ghost/osd/tutorial/
weather/settings/tutorial/gate-editor/capture. Branches (12): `sprint/`{minimap, osd, ghost,
help-overlay, cinecam, tutorial, weather, settings, capture, gate-editor, bbviewer, race}.
Each is green on its own base. gate-editor is visual-only (no wasm gate setters — would need
add_gate/set_gates + a wasm rebuild); race derives gate passes in JS from position vs gate
planes (no Rust event). Integrate as a SET: assign unique keys, merge one, resolve the
shared-file seams once, repeat.

**LESSON (critical): agent isolation:worktree git ops leak into the main checkout.**
Agents running `git reset --hard 5591762` / `git switch -c sprint/x` to fix their drifted
worktree base (the [[agent-worktree-base-verify]] quirk) moved the MAIN repo's HEAD onto
their branches. Result: the main tree was on `sprint/prop-damage-phase1` and my first
`git merge` of wind landed there instead of dev. The `dev` ref itself stayed pristine, so
recovery was just `git switch dev` + re-merge. ALWAYS `git -C <main> rev-parse --abbrev-ref
HEAD` and confirm `== dev` immediately before AND after each merge during a worktree sprint.
wasm NOT rebuilt (no merged change alters the runtime sim); rebuild when prop-damage and/or
the wind integration actually land.

**CLEANUP DONE 2026-06-13 (later session):** all redundant `sprint/*` (19) and
`worktree-agent-*` (18) branches deleted — repo now holds only `master` + `dev`
(no worktrees attached, so `git branch -D` was safe). The post-0.6.0 dev work
(top menu bar, window-chrome cockpit, asset-library `/library` viewer) is now
committed on dev (c38fd78); see [[world-asset-library]].

**LESSON 2: don't trust an agent's "committed" claim — verify the ref moved.** The e2e
agent reported "committed to sprint/e2e-smoke" but no ref contained the work; the files
(tools/e2e/* untracked + .gitignore/package.json modified) were sitting UNcommitted in its
worktree (its git commit was likely sandbox-denied). Recovered by committing in the worktree
(`git -C <worktree> add <paths> && commit`) then merging. Before merging any sprint branch,
`git -C <main> log --oneline <branch>` (or diff vs base) to confirm it actually advanced
past 5591762; if a branch == base but the agent claims work, check its worktree working tree.
