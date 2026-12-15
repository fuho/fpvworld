# Test Audit — Coverage Gaps Worth Filling

_Analyst: Claude Sonnet 4.6 — 2026-06-19_
_Scope: frontend vitest suite + Rust cargo tests. Only genuinely important untested logic listed._

---

## Findings (ranked by risk)

### 1. `RaceTracker.update()` `+5s` ruleset path — ZERO tests
- **File:** `frontend/src/race.js` lines 226–235
- **What:** When `ruleset === '+5s'` and the pilot crosses the finish gate while intermediate gates are outstanding, the tracker skips `nextGate` to the last gate and sets `event.missedGates`. This path executes in the live game loop (`main.js:988–993`) but no vitest exercise passes `ruleset='+5s'` to `update()`.
- **Also missing:** `RaceTracker.advanceToFinish()` (line 321) — used by the same feature — has zero test calls.
- **Risk:** A silent regression in the skip logic would let pilots finish laps with missed gates scored as clean; or skip the wrong number, producing wrong penalty arithmetic.

### 2. `RaceStart` constructor `ruleset` option + `RaceRuleset.PLUS_5S` — ZERO tests
- **File:** `frontend/src/race-start.js` lines 86, 260
- **What:** `RaceStart({ ruleset: RaceRuleset.PLUS_5S })` stores `.ruleset` and surfaces it in `snapshot()`. The test file (`race-start.test.js`) never constructs with `PLUS_5S`, never reads `snapshot().ruleset`, and never imports `RaceRuleset`. The entire multi-GP mode identity is untested at the unit level.
- **Risk:** If the stored ruleset is wrong, `main.js` won't activate `event.missedGates` processing at all (the guard is `modeConfig.ruleset === RaceRuleset.PLUS_5S`).

### 3. `RaceStart.pauseShift()` — ZERO tests
- **File:** `frontend/src/race-start.js` lines 161–167
- **What:** `pauseShift(dtMs)` advances `_armedAtMs` and `_toneAtMs` so paused wall-clock time is not charged against the random hold. No test in `race-start.test.js` calls it. The logic is non-trivial (only shifts during `ARMED` and `TONE` phases; negative / zero `dtMs` is silently ignored).
- **Risk:** A regression (e.g. shifting in the wrong phase, or doubling the shift) would cause the tone to fire during a pause/resume or to never fire.

### 4. `finish-screen.js` missed-gate penalty display path — ZERO tests
- **File:** `frontend/src/finish-screen.js` lines 265–269
- **What:** When `timePenaltyMs > 0`, the finish screen appends a penalty line (`+Ns missed-gate penalty`). `finish-screen.test.js` is 784 lines long but no test passes `timePenaltyMs > 0`. The entire penalty display branch is dead from a test perspective.
- **Risk:** The penalty div could silently render empty, show wrong seconds, or be appended in the wrong position (line 475 is a conditional `appendChild`) with no guard.

### 5. Cinewhoop gyro-delay regression — no dynamic hover-stability guard in Rust
- **File:** `rust/src/imu.rs` line 237 (`delay_samples: 1`)
- **What:** The fix changed `delay_samples` from 2 → 1 to break the limit-cycle on low-inertia cinewhoops. The existing `validation_fingerprint.rs` tests capture RPM/current/vz at *full throttle* — they would not detect a motor-railing limit-cycle at hover throttle. `find_hover_throttle()` in `validation_metrics.rs` is purely analytical (no dynamic simulation). The revert path (→ 2 samples) would likely pass all existing Rust tests.
- **Risk:** Expressly flagged in MEMORY.md as "GLOBAL FEEL CHANGE, UNVALIDATED". A dynamic hover-stability test for cinelog35 (run at hover throttle, assert motor RPM variance below a threshold) would catch a regression back to sustained oscillation.

### 6. `race-hud.js` time-penalty row — ZERO tests
- **File:** `frontend/src/race-hud.js` lines 185–191
- **What:** `updateRaceHud(snap, opts)` conditionally populates `hudRowPenalty` when `opts.timePenaltyMs > 0`. The 609-line `race-hud.test.js` never passes a non-zero `timePenaltyMs`. The penalty row stays invisible in tests even if its rendering logic were broken.
- **Risk:** Lower than #4 (pure display), but the penalty colour and format (`PEN : +Ns`) is pilot-facing and untested.

---

## Non-gaps (verified present)

- `segmentRoundsMarker` side logic — fully tested via `race.test.js` turn-marker suite.
- `applyMissedGatePenalty` math — tested in `race-start.test.js` (lines 155–161).
- `missedGateCount` — tested in `race-start.test.js` (lines 143–152).
- Gyro filter rejection of high-freq vibration — 2 tests in `rust/src/analysis.rs` (lines 533–578).
- Countdown state machine — well-covered by `race-modes.test.js`.

---

## Recommendations (priority order)

1. **`race.js`** — add `describe('RaceTracker +5s ruleset', ...)`: a 5-gate course where the pilot hits gate 0 and finish while skipping gates 1–3; assert `event.missedGates === 3`, `event.lapCompleted === true`, and `advanceToFinish()` return value.
2. **`race-start.js`** — add constructor test for `PLUS_5S`: `new RaceStart({ ruleset: RaceRuleset.PLUS_5S })`, assert `snapshot().ruleset === '+5s'`; also add `pauseShift` test (arm at t=0, shift +500 ms, assert tone delayed by 500 ms).
3. **`finish-screen.test.js`** — add one case passing `timePenaltyMs: 10000`; assert the penalty div text contains `"+10s"`.
4. **Rust** — add a dynamic hover-stability test in `validation_metrics.rs` for cinelog35 preset: hold at analytically-derived hover throttle for 3 s, record per-motor RPM variance, assert variance < 10% of mean RPM. This is the only guard that would fail if `delay_samples` reverted to 2.
5. **`race-hud.test.js`** — add one `updateRaceHud` call with `timePenaltyMs: 5000`; assert `hudRowPenalty.innerHTML` contains `"PEN"` and `"+5s"`.
