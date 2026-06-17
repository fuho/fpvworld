# Auto-Loop Ledger

> Single source of truth for the autonomous code-health loop. READ FIRST on every wake.
> Operating rules: `/AUTONOMOUS_LOOP_PROMPT.md`. Keep this terse (bullets, not prose).

## Window status
- captured at: 2026-06-17T23:44Z · window_end: 2026-06-18T02:24Z (≈ capture + "resets in 2h40m") · % used: 13
- window_start (= end − 5h): 2026-06-17T21:24Z
- derived: mins to reset = window_end − now · source: owner-reported snapshot (refresh via §7 heartbeat)

## Baselines (frontend/)
- vitest: 1512/1512 pass · 66 files · build: not yet run · captured 2026-06-17T23:44Z
- branch base: dev @ 0.8.0 release tip (run `git rev-parse dev` to pin exact SHA)
- integration branch: auto/integration — NOT YET CREATED (first merge creates it off dev)
- note: master = last tagged release (v0.8.0); dev = live mainline the loop builds on
- node: v25.8.1 · test cmd: `npm test` (= vitest run) from frontend/
- NOTE: this checkout's frontend/node_modules had a broken vitest symlink; fixed via `npm install`
  2026-06-17T23:43Z. Fresh worktrees off dev will need their own `npm install`.

## In-flight (the concurrent pool — one row per active unit)
- (none yet)

## Queue (prioritized — populate from first discovery pass)
- [ ] (run discovery: bugs, complexity hotspots, duplication, dead code, coverage gaps)
- [ ] add-eslint-prettier — no linter/formatter exists; config + script, no mass reformat in same commit — S
- [ ] (candidate hotspots to scope: renderer.js 1883, world-layout.js 1161, training.js 1075, main.js 997)

## Done (newest first)
- (none yet)

## Flags for human (e.g. needed Rust change, risky finding)
- (none yet — bulk JS→Rust migration candidates go to docs/auto-loop/RUST-CANDIDATES.md and get a pointer here)
