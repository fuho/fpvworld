# Sprint: progression-live

Branch: `sprint/progression-live`

## What was built

### Feature 1 — Course tiers thread to finish medals
- `main.js`: Added `raceCourseTiers` module-level state var alongside other race state.
- `main.js`: `fpvOpenCoursePicker` callback now accepts `tiers` as 4th arg (already supplied by course-picker.js L164-172) and stores it in `raceCourseTiers`.
- `main.js`: `showFinishScreen` result object now includes `tiers: raceCourseTiers` so the finish-screen's medal row renders correctly on challenge course completions. DNF path unchanged (finish-screen.js guards `if (!dnf && result.tiers)`).

### Feature 2a — Drill state augmentation in the game loop
- `main.js`: Frame-local `_drillGatePassThisFrame` flag declared at the top of `runFrame()`, set to `1` when `race.update()` returns `passedGate !== null`.
- `main.js`: Training block now builds a `trainingState` spread from `activeState` with `gatesPassedThisFrame` and `airspeedMs` injected before calling `updateTraining()`. Unblocks `GATE_PASS` and `SPEED_BURST` drill evaluators.

### Feature 2b — Drill picker menu items
- `menu-bar.js`: Train menu expanded from 2 items to 5 — one labelled item per `DRILL_STAGES` entry (indices 0-3) plus Stop training.
- `controller-mapping.js`: `startTraining0`–`startTraining3` added to `ROLE_ACTIONS` so the menu-bar test (every MENU action must exist in ROLE_ACTIONS) continues to pass.
- `flight-actions.js`: Handlers for `startTraining0`–`startTraining3` route to `startTraining(n)` with a drill-specific flash banner.

### Feature 3 — Player Profile module
- NEW `frontend/src/player-profile.js`: Headless-safe career stats store. Persists best time + medal per drill id or challenge course id to localStorage under key `fpvsim_player_profile_v1`. Exports: `loadProfile`, `saveProfile`, `recordCompletion`, `getRecord`, `getAllRecords`, `showPlayerProfile`.
- NEW `frontend/src/player-profile.test.js`: 14 unit tests covering load/save roundtrip, best-time deduplication, medal assignment, input validation, and sort order.
- `main.js`: Imports `loadProfile`, `saveProfile`, `recordCompletion`; adds `playerProfile` module-level lazy-load state. Training `onPass` callback records drill completions. Race finish block records challenge course completions when `raceCourseTiers` is set.
- `menu-bar.js`: "Player profile" item added to View menu with live `active` check (`document.getElementById('player-profile-panel')`).
- `controller-mapping.js`: `playerProfile: 'togglePlayerProfile'` added to `ROLE_ACTIONS`.
- `flight-actions.js`: Imports `showPlayerProfile`; `togglePlayerProfile` handler calls it (toggle/open/close).
