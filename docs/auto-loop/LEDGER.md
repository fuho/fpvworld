# Auto-Loop Ledger — live resume point

> Single source of truth for the **in-flight** autonomous run. On resume: read this,
> check the worktrees/branches named below for committed agent results, then continue.
> When a run CLOSES: snapshot this file to `docs/auto-loop/RUN-YYYY-MM-DD-<name>.md`, then
> reset it back to this stub. The standing constraints + drone order below carry across runs.

## AUTOPILOT STATE (heartbeat reads/writes this — see AUTOPILOT.md)
```
enabled:             false
stop_requested:      false
loop_status:         IDLE      # ACTIVE while the CEO/CTO is running a turn
loop_status_at:      -         # date stamp; bumped each wave/nap. Stale ACTIVE = died mid-turn
window_resets_at:    -         # set at launch from owner's "resets in X"
heartbeat_cron_id:   -         # set when the 15-min haiku cron is armed; needed to stop
last_heartbeat:      -
last_wave_completed: -
```

## STATUS: IDLE — no run in flight
Last closed run: **race overhaul + cinewhoop fix**, 2026-06-19 → `docs/auto-loop/RUN-2026-06-19-race-overhaul.md`.
Prior: v0.9.0 code-health → `docs/auto-loop/RUN-2026-06-18-wide-sprint.md`.
`dev` is far ahead of `master` (v0.9.0) and unpushed (owner pushes). Don't start a run without a fresh task.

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
- Run name / start SHA / standing mode (feature-biased vs tests):
- dev state (HEAD + what it contains):
- Active worktrees + branches + their status (merged / gated / in-progress):
- Waves done + commits:
- Next actions on resume:
