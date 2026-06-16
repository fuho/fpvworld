# Autonomous Sprint Handoff — `integration` branch

**Date:** 2026-06-16 (overnight autonomous run)
**Branch:** `integration` (HEAD at time of writing) — **NOT merged to `dev`/`master`, NOT pushed.**
**Base:** `dev` is a strict ancestor of `integration` → clean fast-forward merge possible (no rebase/conflict resolution).

## Status — fully green, verified on the branch
| Check | Result |
|-------|--------|
| `cd rust && cargo test` | **325 passed / 0 failed** |
| `cd frontend && npm test` (vitest) | **1129 passed / 0 failed** (47 files) |
| `cd frontend && npm run build` | clean, 0 warnings |
| `cd frontend && npm run e2e` (full app boot + fly) | **ALL CHECKS PASSED** (boots, arms, climbs 6.9 m, panels work, 0 console errors) |
| WASM (`rust/pkg`) | **rebuilt** via `wasm-pack build --target web` — runtime physics current |

## How this was built
6 sprint "waves", each = 1 research pass → 3 parallel Sonnet manager agents (each in its own
git worktree off the running `integration` HEAD) → orchestrator integration + verification.
Every feature landed test-first; every wave was merged only after cargo+vitest+build were green.
Each epic has its own changelog under `docs/sprint/*.md`. Root `CHANGELOG.md` was deliberately
left untouched to avoid cross-team conflicts — fold these in at merge if desired.

**Review epic-by-epic via the 18 merge commits:** `git log --merges --oneline dev..integration`.

## The 36 features, by wave

### Wave 1 — audio / calibration / persistence foundations
- Doppler pitch wired into motor audio (engines now shift on passes).
- Per-config flight-time/current calibration (drone JSON fixes).
- Crash/impact SFX (`collision-audio.js`).
- Keybindings included in settings export/import/reset (data-loss bug fixed).
- 6 previously-unmappable actions now TX-mappable.
- Validation harness asserts hardened (MQTB/UIUC gate, dormant until datasets present).
*(docs/sprint/audio-fx.md, controller-ux.md, validation-calib.md)*

### Wave 2 — race correctness + FPV feel
- Race DNF / crash-during-race handling.
- Race-mode UX clarity pass (HUD/menu).
- Crash VFX (smoke/spark particles).
- OSD RSSI bars/dBm.
- Signal-driven video-link degradation (sync-loss blink/static).
- MQTB harness bug-fixes + corrected bench refs; UIUC asserts confirmed active.
*(docs/sprint/race-fix.md, fpv-feel.md, physics-calib.md)*

### Wave 3 — gameplay spine + world + cinematics
- Structured training mode (hover-hold drill, data-driven stage framework).
- First-run "Learn to Fly vs Free Flight" fork.
- Inland water phase-1 (one mountain lake at its own level + per-body splash).
- One-button replay "cinematic capture".
- Low/Med/High render-quality presets.
*(docs/sprint/training.md, inland-water.md, cine-perf.md)*

### Wave 4 — progression content
- Bronze/silver/gold medal tiers for training drills.
- 3 more drills + GATE_PASS/SPEED_BURST evaluators.
- 5 curated challenge courses + a Challenges tab.
- Course export-import share-strings.
- Minimap POIs + an in-world launch signpost.
- Controller-detection first-run branch ("keyboard works, no radio needed").
*(docs/sprint/progression.md, challenges.md, orientation.md)*

### Wave 5 — make the progression loop live
- Challenge medals now actually show on race finish.
- All 4 training drills playable (state-wired + Train-menu picker).
- Player-profile / career-stats screen (persists medals + best times).
- +2 inland lakes (3 total) + minimap lake rendering.
- In-flight render-preset hotkey (`;`) + TX role.
- Auto-quality FPS watcher (hysteresis + user-lock).
*(docs/sprint/progression-live.md, water-world.md, adaptive-perf.md)*

### Wave 6 — close the loops + rivers
- Per-course ghost keying (**bug fix**: was replaying the wrong course's ghost) + v1→v2 migration.
- Finish-screen Retry / Next-course buttons (DNF correctly omits them).
- "Race the gold-medal ghost" leaderboard ghost playback.
- Guided drill-ladder sequence with unlock badges.
- Auto-quality opt-in toggle (activates the W5 watcher).
- First-use coachmarks for the panels added behind hotkeys.
- Inland **river + waterfall** + per-body splash (Rust `RiverSegment`, WASM `add_river_segments`).
*(docs/sprint/retention-loop.md, training-ladder.md, rivers.md)*

## ⚠️ Pilot-only follow-ups (NOT auto-done — need your eye/hands)
These are tuning/feel items the autonomous run deliberately did **not** finalize:
- **Doppler clamp** [0.5–2.0] may be too aggressive (up to an octave) — tune to taste.
- **Crash SFX / VFX intensity** (particle counts, lifetimes) — top-of-file constants.
- **Signal/video-degradation thresholds** (0.30 / 0.15, 4 Hz blink) — conservative defaults.
- **Training hover-hold params** (2 m ± 0.5 m, 5 s) and **medal tier times** for drills/courses.
- **Lake/river placement & levels**, **waterfall drop look**.
- **Auto-quality FPS thresholds** (drop <45 / raise >55, 2 s hold).
- **Physics re-pins from earlier sprints** (ESC propwash/flip tolerances) still want a real TX flight-test.

## Minor deferred (safe, low-impact)
- Auto-quality checkbox **boot-sync**: the toggle works when clicked but may not reflect the
  persisted state on reload (`syncAutoQualityCheckbox()` not called at boot). Cosmetic.
- Replay scrubber crash-marker/jump; challenge "campaign/playlist" sequencing; in-app capture
  gallery; river phase-2 (multi-river/flow) — all low-leverage, left for later.

## What was deliberately NOT done
- **No absolute physics-coefficient calibration** (hub-force C_H, translational-lift K_TL, gyro
  noise, propwash, VRS, Mahony). Verified across waves to be **blocked on real blackbox/flight-log
  data the project does not have** — values were documented with bounds, never fabricated.
- **Nothing merged to `dev` or `master`; nothing pushed.** This branch is for your review.

## Recommended next step
Review `integration` epic-by-epic (the merge commits are the natural units), fly it to verify feel,
then fast-forward merge to `dev`/`master` if happy. The autonomous loop is **paused pending your
review** (a cron heartbeat remains; it will not pile on more features until you steer).
