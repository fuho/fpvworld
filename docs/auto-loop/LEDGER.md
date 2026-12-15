# Auto-Loop Ledger — live resume point

> Single source of truth for the **in-flight** autonomous run. On resume: read this,
> check the worktrees/branches named below for committed agent results, then continue.
> When a run CLOSES: snapshot this file to `docs/auto-loop/RUN-YYYY-MM-DD-<name>.md`, then
> reset it back to this stub. The standing constraints + drone order below carry across runs.

## AUTOPILOT STATE (heartbeat reads/writes this — see AUTOPILOT.md)
```
enabled:             false   # owner wound the run down 2026-06-20 ~09:20 CEST after reviewing the overnight work. Re-trigger to resume.
stop_requested:      false
loop_status:         IDLE    # clean wind-down; 2 in-flight polish branches gated+merged, worktrees pruned, cron deleted
lease_holder:        -       # released on wind-down
lease_expires_at:    -
window_resets_at:    -       # n/a while IDLE
heartbeat_cron_id:   -       # DELETED 09:20 (was 67c99957). Loop fully stopped. ⚠ session-local cron needs the terminal to stay LOGGED IN — the overnight run died because auth lapsed at the 06:50 reset and the post-refill cron fire got a 401. See [[cloud-routine-cant-restart-local-loop]].
last_heartbeat:      2026-06-20 09:20 CEST
last_wave_completed: 2026-06-20 overnight run — 8 features + 4 bug fixes + whole-library world-asset polish merged to dev (7d83615). See RUN-2026-06-20-overnight-feature-asset-waves.md.
```

## STATUS: IDLE — no run in flight.
Last closed run: **overnight feature + world-asset waves 2026-06-20** → `docs/auto-loop/RUN-2026-06-20-overnight-feature-asset-waves.md` (8 features, 4 bug fixes, whole-library asset polish; dev `09507e1`→`7d83615`, 59 commits, all gate-green, zero Rust touched).
Prior closed runs: feature-waves-b + reconcile → `RUN-2026-06-19-feature-waves-b.md`; race overhaul → `RUN-2026-06-19-race-overhaul.md`; v0.9.0 code-health → `RUN-2026-06-18-wide-sprint.md`.
`dev` HEAD `1d7aabd`. **Unpushed** — owner pushes (origin/dev `c1cbf64`, ~30+ commits behind).

## ⚠ OPEN ITEMS FOR THE NEXT WINDOW (all are HUMAN-decision / owner-action — buildable backlog is DRAINED)
1. ✅ **BUG-0 — cinelog35 climb-rate — RESOLVED 2026-06-20 (dev `1d7aabd`).** Was the physics, not the gate:
   axial drag area (drag_areas_m2 z) was an untuned 0.005 scalar → 43.5 m/s climb. Fixed to 0.06 (measured
   0.0233 m² silhouette from owner's photogrammetry mesh × axial Cd ~2.6) → climb 21.6 m/s, in the real
   15-25 band (corroborated by sister-craft GPS top speeds). Gate ≤25 KEPT (now justified). Surgical/per-craft:
   only cinelog35 mean_vz fingerprint moved (re-pinned 28.27→20.08); feel preserved (TWR/hover/RPM/current
   unchanged, drag ∝ v²). Full gate green, wasm rebuilt. 3 inconsistent climb figures reconciled to [3,25].
2. **BUG-1 — held feel-change branches (owner flight-test → keep or revert):** `auto/p3-gyro-noise`,
   `auto/p5-translational-lift`. Worktree `../oc_p5-translational-lift_wt` left on disk for inspection.
3. **`auto/test-cleanup`** — built green except BUG-0's red; lands gate-honesty + speed. **NOW UNBLOCKED** (BUG-0
   fixed) — re-gate against current dev `1d7aabd` and merge if green.
6. **Flyable real CineLog35 model (SHELVED by owner until a systemic solution):** `assets/GLBs/CineLog35.glb`
   (untracked, 40 MB, Tripo AI mesh, 1.44 M tris, props fused to body). To use needs ~100× decimation +
   rescale/reorient + prop separation. Do NOT pursue until owner has a systemic asset pipeline. Don't delete/commit it.
4. **Push** — `dev` is ~30+ commits ahead of `origin/dev`; owner pushes when ready.
5. Buildable FEAT/ASSET/BUG backlog is otherwise **exhausted**. A fresh run should top up the backlog (CPO/Product-Agent,
   features-first) before spinning feature waves.

## Standing constraints (always)
- NEVER touch the root checkout's working files except intentional `dev` merges; NEVER
  restart the owner's `:3000` dev server. All agent work in worktrees (sibling dirs).
- Agents: no server/port clashes, don't `git add node_modules`, commit with trailer
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`, do NOT push.
- Perf/map-doc tests are FLAKY under high parallelism — a red gate while many agents run
  is usually those; re-gate clean once the fleet drains. (memory: autoloop-wide-run-gotchas)
- node_modules in each worktree is a symlink to root's; strip it if an agent commits it.
  NEVER `git add -A` in a worktree — see memory [[worktree-node-modules-symlink-trap]].
- Worktree cleanup gotcha: builder `npm run build` leaves a `dist/` in the worktree, so
  `git worktree remove` fails "not empty" — `rm -rf` the dir then `git worktree prune`.
- Verify `git merge-base HEAD dev` before merging a worktree branch (memory: agent-worktree-base-verify).
  ⚠ Held "rework" branches can be cut from a STALE base and silently REVERT shipped work — rebuild fresh on
  current dev HEAD, read the old branch for logic only (this run's wave-5 caught exactly that).
- Gate before merge (corrected gate-check skill): full `npm test` + `npm run build` + `npm run e2e`
  (+ `cargo test` ALL targets — NOT `--lib`, which silently skips the integration goldens — & rebuilt
  `rust/pkg` if Rust touched). JS-only batches dodge the pre-existing red cinelog Rust gate. See `gate-check`.
- Independent verify-sim is non-negotiable; builder self-tests are UNTRUSTED (assert fake/partial contracts →
  false green). This run caught several: orphan-function "rework" branches, stale-base reverts, a stale-test
  PL14 false-green at the morning merge. (memory: [[orchestrator-liveness-probe]])
- ENFORCEMENT lives in CHARTER (post-retro): scoped-test/untrusted-builder-tests prompts, existence-check +
  de-dup gates, 3-team cap, CEO-turn janitor, model decision tree, merge node_modules guard.

## Drone selector order (owner refers to "drone num row N"; main.js spawn order)
1 micro_whoop · 2 cinelog35 · 3 mini_freestyle · 4 air65 · 5 chimera7_pro ·
6 cinelog35_v2 · 7 evoque_f6 · 8 ft5_mkii · 9 helion10 · (10 nazgul5_v3 · 11 toothpick_3in)

## When a run is in flight, track here:
(none — IDLE. The director-batch / worktree / wave tracking goes here when a run starts.)

## DECISION LOG (the "why" — carries intent across the relay chain)
Append 1-2 lines per non-obvious strategic call. Keep ~last 12 here; older → DECISIONS-ARCHIVE.md.
- 2026-06-20 ~09:20 — Owner reviewed the overnight run and chose to WIND DOWN (buildable backlog drained; only
  human-verdict items remain). CEO gated+merged the 2 in-flight polish branches (PL14 hover-box — fixed a stale-test
  false-green where the source doubled the box but the test still asserted old values; PL16 ribbon-chevrons), full
  gate green (4225 vitest+build+e2e), dev→7d83615. Pruned worktrees, deleted merged branches, deleted cron 67c99957,
  snapshotted the run. Did NOT push (owner pushes). Held p3/p5 feel branches + test-cleanup left for owner.
- 2026-06-20 overnight — 4 CTO instances relayed (0105→0207→1781917453→1781921474) via baton-pass + cron respawn,
  shipping ~9 gate-green waves. Full wave-by-wave detail in RUN-2026-06-20-overnight-feature-asset-waves.md.
