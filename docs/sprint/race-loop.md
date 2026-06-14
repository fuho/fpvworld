# Sprint: race-loop changelog

Branch: `sprint/race-loop` off `dev` HEAD

---

## 2026-06-14 01:27 — Epic complete (initial pass)

### New files

| File | Purpose |
|------|---------|
| `src/race-modes.js` | Pure: `RaceMode` enum, `CountdownTimer`, `createModeConfig`, `checkRaceFinish`, `formatSplitDelta`, `computeSectors` |
| `src/race-modes.test.js` | 41 vitest tests for race-modes.js |
| `src/leaderboard.js` | Pure (injectable storage): `loadLeaderboard`, `saveLeaderboard`, `addLeaderboardEntry`, `getTopEntries`, `getPersonalBest`, `formatLeaderboardRow` — top-10 per `courseName::mode::droneName` key |
| `src/leaderboard.test.js` | 28 vitest tests for leaderboard.js |
| `src/finish-screen.js` | DOM: full-viewport overlay on race finish. Shows time, delta-to-PB, top-3 leaderboard rows, auto-dismisses after 8 s. |
| `src/course-picker.js` | DOM: modal to pick a saved course + race mode (Time Trial / 3-Lap / 5-Lap / Gate Rush), calls `onStart(courseName, gates, modeConfig)`. |

### Modified files

| File | What changed |
|------|-------------|
| `src/race-hud.js` | +3 exports: `updateCountdownHud` (centered fixed overlay, 80 px digits), `setRaceModeLabel`, `updateSectorHud` (last-3 sectors with delta coloring). Existing `updateRaceHud(snap, nowMs)` signature unchanged. |
| `src/main.js` | Additive import block (lines ~32–50) + 6 race-loop state vars + `window.fpvOpenCoursePicker` hook in `main()` + enhanced race section in `runFrame()` (countdown gating, ghost-lap-buffer auto-saved to ghost PB on new record, mode finish detection, leaderboard recording, sector HUD). |

### main.js touch-points (exact)

1. **Import block** (~line 32): added `updateCountdownHud`, `setRaceModeLabel`, `updateSectorHud` from race-hud; new imports for race-modes, leaderboard, finish-screen, course-picker, ghost primitives.
2. **State vars** (~line 68): `raceModeConfig`, `raceCourseName`, `raceCountdown`, `raceFinished`, `raceGhostBuffer`, `leaderboard`.
3. **`main()` body** (~line 218): `window.fpvOpenCoursePicker` wiring after `initRaceHud()`.
4. **`runFrame()` race block** (~line 396–472): replaced the original 14-line race block with the full mode-aware loop.

### Test status
- 573 tests, 24 files — all green before and after.

### Acceptance checklist
- [x] Lap timing with splits (existing race.js) — wired
- [x] Persistent PB per course (course-store.js) — existing, kept
- [x] Countdown before race start
- [x] Race modes: Time Trial, N-Laps, Gate Rush — selectable in course picker
- [x] Ghost wired to race PB (on new record, lap ghost auto-saved to `ghost.lastSavedRuns.best`)
- [x] Leaderboard: per (course × mode × drone), top 10, stored in `fpvsim_leaderboard_v1`
- [x] Finish screen: time, delta to PB, new-record celebration, top-3 leaderboard
- [x] Course save/load/share JSON — existing gate-editor.js, no change needed
- [x] Course picker — `showCoursePicker()` / `window.fpvOpenCoursePicker()`
- [x] Sector HUD with split deltas
- [x] Mode label in race HUD header
