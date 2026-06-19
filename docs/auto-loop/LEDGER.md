# Auto-Loop Ledger — live resume point

> Single source of truth for the **in-flight** autonomous run. On resume: read this,
> check the worktrees/branches named below for committed agent results, then continue.
> When a run CLOSES: snapshot this file to `docs/auto-loop/RUN-YYYY-MM-DD-<name>.md`, then
> reset it back to this stub. The standing constraints + drone order below carry across runs.

## AUTOPILOT STATE (heartbeat reads/writes this — see AUTOPILOT.md)
```
enabled:             true
stop_requested:      false
loop_status:         ACTIVE    # post-reset CEO 1781877899-22641 spawned by heartbeat; claimed expired lease; recovering surviving auto/* branches under new scoped-gate economics
lease_holder:        1781877899-22641   # claimed @ 16:05 (prev 1781873649-85228 expired 15:50)
lease_expires_at:    2026-06-19 16:35 CEST   # now+30m; renew at each wave boundary
window_resets_at:    UNKNOWN   # owner did not state reset time this spawn; track via date, checkpoint conservatively
heartbeat_cron_id:   DELETED 16:20  # killed by board — it billed the full ~250k CEO session every 15m. No auto-resume; owner present + winding down. Overnight would need a SEPARATE minimal-context /schedule haiku, not a cron firing into this session.
last_heartbeat:      2026-06-19 16:19 CEST   # CEO 1781877899-22641 alive (lease valid to 16:35) — no re-spawn
last_wave_completed: P6 banked gates merged → dev 5035d8d. SHIPPED this run: P7, P2, P6. P3 closed (already-on-base, test-only, not merged).
```

## STATUS: ACTIVE — run "feature-waves-2026-06-19b" in flight
Started 2026-06-19 14:53 CEST, short window (resets 15:50). Feature-biased. Start SHA `25d3503`.
Last closed run: **race overhaul + cinewhoop fix**, 2026-06-19 → `docs/auto-loop/RUN-2026-06-19-race-overhaul.md`.
Prior: v0.9.0 code-health → `docs/auto-loop/RUN-2026-06-18-wide-sprint.md`.
`dev` is far ahead of `master` (v0.9.0) and unpushed (owner pushes).

## Standing constraints (always)
- NEVER touch the root checkout's working files except intentional `dev` merges; NEVER
  restart the owner's `:3000` dev server. All agent work in worktrees (sibling dirs).
- Agents: no server/port clashes, don't `git add node_modules`, commit with trailer
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`, do NOT push.
- Perf/map-doc tests are FLAKY under high parallelism — a red gate while many agents run
  is usually those; re-gate clean once the fleet drains. (memory: autoloop-wide-run-gotchas)
- node_modules in each worktree is a symlink to root's; strip it if an agent commits it.
  NEVER `git add -A` in a worktree — see memory [[worktree-node-modules-symlink-trap]].
- Verify `git merge-base HEAD dev` before merging a worktree branch (memory: agent-worktree-base-verify).
- Gate before merge: `npm test` + `npm run build` + `npm run e2e` (+ `cargo test --lib` & rebuilt
  `rust/pkg` if Rust touched). See the `gate-check` and `merge-agent-branch` skills.

## Drone selector order (owner refers to "drone num row N"; main.js spawn order)
1 micro_whoop · 2 cinelog35 · 3 mini_freestyle · 4 air65 · 5 chimera7_pro ·
6 cinelog35_v2 · 7 evoque_f6 · 8 ft5_mkii · 9 helion10 · (10 nazgul5_v3 · 11 toothpick_3in)

## When a run is in flight, track here:
- Run name / start SHA / standing mode: feature-waves-2026-06-19b / `25d3503` / feature-biased
- dev state (HEAD + what it contains): `25d3503` (v0.10.0 race overhaul + cinewhoop). No merges yet this run.
- Active worktrees + branches + their status (board pushed for bolder/more @ 15:06 — scaled to 4 waves):
  - `auto/p2-penalty-ruleset` (../oc_p2_wt) — wave wnnijlmqr GREEN (live-verified); QUEUED for merge behind P7. ⚠ follow-up: builder added ZERO unit tests for genuinely-new logic (RaceRuleset/penalty accrual) — add regression tests later; dead helper advanceToFinish() in race.js. Files: course-picker/finish-screen/main/race-hud/race-start/race.
  - `auto/p7-battery-osd` (../oc_p7_wt) — wave wevs889md build+verify; OSD capacity bar + low-volt voice (files: osd/audio)
  - `auto/p6-banked-gates` (../oc_p6_wt) — wave w4a8zb4xw opus build + DUAL adversarial verify; roll/pitch gate orientation + crossing-plane math (files: gate-types/editor/scorer)
  - `auto/p3-gyro-noise` (../oc_p3_wt) — wave wv7bo32jw opus build + physics-fingerprint; structured gyro noise in imu.rs. ⚠ HELD — do NOT auto-merge even if GREEN (unvalidated global feel change, compounds open cinewhoop caveat; owner must flight-test).
  - All four touch DISJOINT files → P2/P7/P6 merge cleanly in series. P3 held.
- Product passes: w3nhhjkq5 done (P3-P7 added); w9o9l94ox bold L-bets (P8+) in flight.
- Waves done + commits: none merged yet
- RUN OUTCOME (feature-waves-2026-06-19b, closed 15:38 at TIME CHECKPOINT):
  - SHIPPED to dev (gated green each): P7 battery OSD bar+voice (1225823), P2 selectable penalty
    ruleset (d411c5b), P6 banked/tilted gates (5035d8d). dev HEAD after doc commits ~e6f3aa5.
  - P3 gyro-noise CLOSED — physics already on base 25d3503; auto/p3-gyro-noise is test-only, NOT merged.
  - Board mid-run reorg: added CPO + Eng-Director layers (see CHARTER ORG STRUCTURE) and the
    BUILD/VERIFY/GATE ECONOMICS rules (scoped tests; full gate only at merge; mandatory teardown;
    janitor; de-dup). Backlog grown to P1–P15 (CPO added P12–P15).
  - Stopped batch-2/batch-3 directors near reset to halt resource drain; CLEANED UP (killed 31
    playwright tabs + leaked vite servers; pruned 12 worktrees; :3000 owner server intact).
  - SURVIVING UNVERIFIED branches (worktrees removed, branches kept — built by stopped directors,
    NOT gate-verified, candidates for next window IF still valued): auto/p1-racing-line-coach,
    auto/p4-sector-splits-vs-pb, auto/p5-translational-lift (rust feel→HOLD), auto/p8-ghost-battles
    (empty, base only), auto/p9-elim-pursuit, auto/p10-azores-campaign + auto/p10-azores-career-campaign
    (DUP — pick one, discard other), auto/p11-freestyle-trickline.
- Next actions on resume: re-spawned CEO should (1) reconcile the surviving auto/* branches per
  CHARTER RECOVERY (verify-then-merge the good ones with the NEW scoped-gate economics, discard
  the p10 dup + empty p8); (2) continue from backlog P1/P4/P5/P8–P15 using CPO + Eng Director.

## DECISION LOG (the "why" — carries intent across the relay chain)
Append 1-2 lines per non-obvious strategic call: feature chosen + why (vs alternatives),
deferrals, abandoned waves + reason, board steers. NOT play-by-play. Keep ~last 12 entries
here; roll older ones into docs/auto-loop/DECISIONS-ARCHIVE.md (git keeps the full history).
A freshly-spawned CEO reads this tail to inherit intent, not just status.
- 2026-06-19 14:53 — Launched short (57-min) window. Picked P2 (missed-gate +5s penalty ruleset,
  S/low-risk, wiring of already-shipped race-start helpers) over top-ranked P1 (racing-line coach,
  M/risk on optimal-line quality) per PACING: must finish+gate+merge inside the window. P1 stays
  queued for a fuller window.
- 2026-06-19 15:38 — Board steer: parallel approach too costly (full 3774-test suite at build+verify+
  merge = 3x waste; verify-sim leaked 21 sim tabs/servers; director double-planned P10). Response:
  encoded BUILD/VERIFY/GATE ECONOMICS in CHARTER (scope tests to touched files; full gate ONLY at
  merge; mandatory headless teardown; per-batch janitor; de-dup). Wound the run down cleanly instead
  of cranking more: 3 features shipped, stopped in-flight directors, cleaned all resources. Next
  window runs leaner.
- 2026-06-19 15:46 — Board "don't waste it" in the final minutes: spent remaining budget on (a) lean
  batch P14+P15 (branches auto/p14-tune-button, auto/p15-spec-class-lock — committed, likely NOT
  merged before reset → reconcile next window) and (b) TWO research fan-outs writing reports to
  docs/auto-loop/analysis/: TEST-AUDIT.md (keep/chuck/speed-up the suite) + PROCESS-RETRO.md (what
  went wrong + the leaner redesign). POST-RESET CEO MUST: (1) git-add docs/auto-loop/analysis/* (the
  *.md are untracked on disk — persist them); (2) if TEST-AUDIT.md / PROCESS-RETRO.md synthesis
  didn't finish, finish it from the per-lens test-audit-*.md / retro-*.md files; (3) READ both
  reports and fold their fixes into CHARTER before more feature work; (4) reconcile ALL surviving
  auto/* branches (verify+merge the good ones under the new scoped-gate economics; drop the
  p10 dup + empty p8). dev HEAD at checkpoint = 1ff8e4e (+ this commit).
- 2026-06-19 15:52 — KEY LEARNING: lean batch P14+P15 both came back RED, and the targeted
  verify-sim caught defects the SCOPED UNIT TESTS PASSED. P14's test injected a fake
  window.fpvActions (a contract prod never provides); P15 tested pure funcs that nothing calls
  (no UI wiring). Builder-written tests assert fake/partial contracts → FALSE GREEN. Implication
  for the new economics: the independent feature-works VERIFY-SIM is NON-NEGOTIABLE — scoped
  tests + build alone would have shipped both broken. Add to charter/skills: verifiers must treat
  a builder's own passing tests as UNTRUSTED and confirm the real wired contract in the live app;
  builders must wire to real dispatch paths (grep for the hook before assuming window.fpvX exists).
- 2026-06-19 16:20 — ⛔ BOARD WIND-DOWN DIRECTIVE (CEO 1781877899-22641 + any successor MUST honor):
  This is the FINAL batch. Sequence, in order, then STOP — do NOT start any new feature waves:
  (1) PRIORITIZE the TEST-SUITE CLEANUP wave from analysis/TEST-AUDIT.md — chuck the ~10 dead test
      files (e.g. renderer-alloc.test.js), add `test:related`/`test:changed` npm scripts, hoist the
      per-beforeEach dynamic imports to beforeAll. Gate + merge it (it speeds every future gate).
  (2) FINISH the currently in-flight features only (the recovery batch: p1/p4/p9/p10/p11 rework —
      merge the ones that pass the NEW scoped-gate+verify-sim bar; discard the rest incl. the p10 dup).
  (3) WIND DOWN: write a RUN record docs/auto-loop/RUN-2026-06-19-feature-waves-b.md analyzing the
      last ~2 hours (what shipped, what failed + why, the org/economics/enforcement evolution,
      resource waste, costs incl. the heartbeat-into-250k-session charge); fold the durable lessons
      into CHARTER/AUTOPILOT/PRODUCT-AGENT; reset this LEDGER to its stub per the header convention.
  (4) Set loop_status: IDLE, enabled: false, clear the lease (lease_holder: -, lease_expires_at: -),
      and leave a clear "READY FOR CONTEXT CLEAR" note. The owner is present and will clear the token
      window manually — do NOT re-spawn. Heartbeat cron 88e3b492 was DELETED (it billed the full
      250k session every 15m); no auto-resume — within-window baton-pass only if needed.
