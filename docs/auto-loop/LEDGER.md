# Auto-Loop Ledger — live resume point

> Single source of truth for the **in-flight** autonomous run. On resume: read this,
> check the worktrees/branches named below for committed agent results, then continue.
> When a run CLOSES: snapshot this file to `docs/auto-loop/RUN-YYYY-MM-DD-<name>.md`, then
> reset it back to this stub. The standing constraints + drone order below carry across runs.

## AUTOPILOT STATE (heartbeat reads/writes this — see AUTOPILOT.md)
```
enabled:             true
stop_requested:      false
loop_status:         ACTIVE    # ACTIVE while a CEO/CTO holds the baton (human-readable flag)
lease_holder:        1781873649-85228   # unique id of the CEO instance holding the baton (single-writer)
lease_expires_at:    2026-06-19 15:46 CEST   # date stamp; holder renews each wave/nap (~+30m). Expired = reclaimable
window_resets_at:    2026-06-19 15:50 CEST   # set at launch from owner's "resets in 57m" @ 14:53
heartbeat_cron_id:   88e3b492  # session CronCreate (durable flag ignored → session-only; fine for this 57m window, this session stays alive through the 15:50 reset). For overnight, re-arm via /schedule cloud cron.
last_heartbeat:      2026-06-19 15:20 CEST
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
- Next actions on resume: merge GREEN P2/P7/P6 serially via merge-agent-branch (re-gate each on dev),
  log wave, mark backlog [x]. P3 stays on its branch for owner. GREEN-but-unmerged at 15:50 reset →
  leave committed for recovery (do NOT discard). If capacity frees with time left: queue P4 (PB
  sector splits — but it overlaps race-hud.js with P2, so build it only AFTER P2 merges) and P5
  (translational lift, rust — also feel-risk/hold). Watch for flaky perf/map-doc reds under the
  high parallelism (re-gate clean once fleet drains).

## DECISION LOG (the "why" — carries intent across the relay chain)
Append 1-2 lines per non-obvious strategic call: feature chosen + why (vs alternatives),
deferrals, abandoned waves + reason, board steers. NOT play-by-play. Keep ~last 12 entries
here; roll older ones into docs/auto-loop/DECISIONS-ARCHIVE.md (git keeps the full history).
A freshly-spawned CEO reads this tail to inherit intent, not just status.
- 2026-06-19 14:53 — Launched short (57-min) window. Picked P2 (missed-gate +5s penalty ruleset,
  S/low-risk, wiring of already-shipped race-start helpers) over top-ranked P1 (racing-line coach,
  M/risk on optimal-line quality) per PACING: must finish+gate+merge inside the window. P1 stays
  queued for a fuller window.
