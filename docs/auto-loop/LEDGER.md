# Auto-Loop Ledger — live resume point

> Single source of truth for the **in-flight** autonomous run. On resume: read this,
> check the worktrees/branches named below for committed agent results, then continue.
> When a run CLOSES: snapshot this file to `docs/auto-loop/RUN-YYYY-MM-DD-<name>.md`, then
> reset it back to this stub. The standing constraints + drone order below carry across runs.

## AUTOPILOT STATE (heartbeat reads/writes this — see AUTOPILOT.md)
```
enabled:             false   # board wound the loop down 2026-06-19 16:20; owner present + clearing context manually. Re-trigger to resume.
stop_requested:      false
loop_status:         IDLE    # clean stop after the reconcile + test-cleanup batches; READY FOR CONTEXT CLEAR
lease_holder:        -       # released on clean wind-down
lease_expires_at:    -
window_resets_at:    -       # daytime-only until a durable + minimal-context heartbeat is built & verified (retro P0 #3)
heartbeat_cron_id:   -       # DELETED 16:20 — old cron re-spawned the full ~250k CEO session every 15m (billed each fire). Overnight needs a SEPARATE minimal /schedule haiku that only checks lease/state, NOT a cron firing into a heavyweight session.
last_heartbeat:      -
last_wave_completed: 2026-06-19 reconcile — 4 features merged to dev (P11/P10/P1/P4); test-cleanup HELD on red pre-existing gate.
```

## STATUS: IDLE — no run in flight. READY FOR CONTEXT CLEAR.
Last closed run: **feature-waves-2026-06-19b + post-reset reconcile** → `docs/auto-loop/RUN-2026-06-19-feature-waves-b.md`.
Prior closed runs: race overhaul + cinewhoop fix → `RUN-2026-06-19-race-overhaul.md`; v0.9.0 code-health → `RUN-2026-06-18-wide-sprint.md`.
`dev` HEAD `845a05f` (7 features ahead of the 25d3503 race-overhaul base; far ahead of `master` v0.9.0). Unpushed — owner pushes.

## ⚠ OPEN ITEMS FOR THE NEXT WINDOW (read RUN-2026-06-19-feature-waves-b.md for full context)
1. **cinelog35 climb-rate regression** — `validate_cinelog35_climb_rate` FAILS on dev@db6c936 (43.5 m/s
   vs ≤25 tol). PRE-EXISTING, was hidden by the old `--lib`-only gate. FIRST PRIORITY: triage
   `rust/tests/validation_metrics.rs:793` (fix climb physics OR deliberately re-pin tolerance — re-pin is
   a HUMAN decision), THEN merge `auto/test-cleanup` (built green except this; lands gate-honesty + speed).
2. **Held feel-changes (owner flight-test → keep or revert):** `auto/p5-translational-lift`, `auto/p3-gyro-noise`.
3. **Rework branches (false-green, kept):** `auto/p9-elim-pursuit`, `auto/p14-tune-button`, `auto/p15-spec-class-lock`
   — all need REAL UI/dispatch wiring, not the fake/partial contracts their builder tests asserted.
4. **Backlog open:** P12 (live ghost-delta ticker), P13 (Send-to-Race from map editor). P1/P4/P9/P10/P11/P14/P15 resolved/marked.
5. **Merged branches safe to prune:** auto/p1, auto/p4, auto/p7, auto/p2, auto/p6, auto/p10-azores-career-campaign, auto/p11.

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
- Gate before merge (per the corrected gate-check skill / merge gate): full `npm test` + `npm run build`
  + `npm run e2e` (+ `cargo test` ALL targets — NOT `--lib`, which silently skips the integration
  goldens — & rebuilt `rust/pkg` if Rust touched). See the `gate-check` + `merge-agent-branch` skills.
- ENFORCEMENT now lives in CHARTER (post-retro): inject scoped-test/untrusted-builder-tests prompts,
  existence-check + de-dup gates, 3-team cap, CEO-turn janitor, model decision tree, merge node_modules guard.

## Drone selector order (owner refers to "drone num row N"; main.js spawn order)
1 micro_whoop · 2 cinelog35 · 3 mini_freestyle · 4 air65 · 5 chimera7_pro ·
6 cinelog35_v2 · 7 evoque_f6 · 8 ft5_mkii · 9 helion10 · (10 nazgul5_v3 · 11 toothpick_3in)

## When a run is in flight, track here:
(none — IDLE. The director-batch / worktree / wave tracking goes here when a run starts.)

## DECISION LOG (the "why" — carries intent across the relay chain)
Append 1-2 lines per non-obvious strategic call. Keep ~last 12 here; older → DECISIONS-ARCHIVE.md.
- 2026-06-19 16:05 — Post-reset CEO 1781877899-22641 claimed the expired lease, confirmed the two
  analysis reports were committed, READ both, and folded their P0/P1 fixes into a CHARTER ENFORCEMENT
  section (rules were advice → now mandatory prompt-injection + gates). Then reconciled surviving branches.
- 2026-06-19 ~16:35 — Reconcile batch: merged P11/P10/P1/P4 (all live-verified, full gate green at merge).
  P9 caught as false-green (unreachable funcs) → rework. De-duped P10 (career-campaign keys by course.name
  and actually clears stages; the other masked the bug with its own test → deleted). p8 empty → discarded.
  Confirms the retro's verdict: independent verify-sim is non-negotiable; builder tests are untrusted.
- 2026-06-19 ~16:45 — Test-cleanup wave (TEST-AUDIT Wave A+B) built clean (3792 tests, −34 intended) but
  HELD on branch auto/test-cleanup: the Wave-A `cargo test --lib`→all-targets gate fix immediately exposed
  a PRE-EXISTING red integration test (cinelog35 climb-rate 43.5 m/s) the old gate was silently skipping.
  Did NOT merge a red full gate; did NOT guess-patch a physics golden unattended (re-pin = human decision).
  Wound down per the board's 16:20 directive: ran the test wave, finished in-flight features, wrote the RUN
  record, reset this LEDGER, set enabled:false. No new feature waves. READY FOR CONTEXT CLEAR.
