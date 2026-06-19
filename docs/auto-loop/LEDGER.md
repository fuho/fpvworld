# Auto-Loop Ledger — live resume point

> Single source of truth for the **in-flight** autonomous run. On resume: read this,
> check the worktrees/branches named below for committed agent results, then continue.
> When a run CLOSES: snapshot this file to `docs/auto-loop/RUN-YYYY-MM-DD-<name>.md`, then
> reset it back to this stub. The standing constraints + drone order below carry across runs.

## AUTOPILOT STATE (heartbeat reads/writes this — see AUTOPILOT.md)
```
enabled:             true
stop_requested:      false
loop_status:         ACTIVE    # board said "don't waste it" @ 15:40 — running ONE lean batch (P14+P15) under new economics in the final ~10m; lease still held to 15:50 for clean reset
lease_holder:        1781873649-85228   # held to reset; expires at 15:50 so the FIRST post-reset heartbeat reclaims + re-spawns a fresh CEO on the improved charter
lease_expires_at:    2026-06-19 15:50 CEST   # = window_resets_at (note: heartbeat cron 88e3b492 is SESSION-ONLY; overnight resume needs a /schedule cloud cron)
window_resets_at:    2026-06-19 15:50 CEST   # set at launch from owner's "resets in 57m" @ 14:53
heartbeat_cron_id:   88e3b492  # session CronCreate (durable flag ignored → session-only; fine for this 57m window, this session stays alive through the 15:50 reset). For overnight, re-arm via /schedule cloud cron.
last_heartbeat:      2026-06-19 15:37 CEST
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
