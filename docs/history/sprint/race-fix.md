# Sprint: race-fix — Race correctness + clarity (Wave 2, Manager E)

Branch: `sprint/race-fix`
Base: `71bb138` (integration HEAD after Wave 1)

---

## #2 — Race DNF / crash-during-race handling

**Problem:** `RaceTracker` kept scoring gates after a crash. `state.crashed` existed in main.js but was never wired to cancel the live run.

**Changes:**

- `frontend/src/race-modes.js` — Added `checkRaceDnf(snap, crashed)`: pure function that returns `{ reason: 'DNF — crashed' }` when crashed and `snap.running`, else `null`.
- `frontend/src/race.js` — Added to `RaceTracker`:
  - `dnfReason` field (null; cleared in `reset()`).
  - `get isDnf` getter.
  - `dnf()` method: sets reason, nulls `lapStartMs` (stops clock), preserves record.
  - `update()` guard: returns no-op event immediately when `isDnf` (no gate scoring).
  - `snapshot()` includes `isDnf` + `dnfReason`.
- `frontend/src/main.js` — In the race loop block (~L496), detects `activeState.crashed && race.running && !race.isDnf && !raceFinished`: fires `race.dnf()`, `flashBanner('race-dnf', 'DNF — crashed')`, and `showFinishScreen` with `dnf: true`. `flashBanner` import added.
- `frontend/src/finish-screen.js` — `_buildOverlay` accepts `dnf`/`dnfReason` in result: time div shows reason in red (`#ff4455`) instead of lap time; delta div shows "Race invalidated" in muted color.
- `frontend/src/race-modes.test.js` — 5 new tests in `describe('checkRaceDnf')` covering: null when not crashed, null when crashed but not running, object returned when crashed+running, reason contains 'DNF', reason contains 'crashed'.

Commit: `19ced6c`

---

## #8 — Race-mode UX clarity pass

**Problem:** ISSUES.md #13: "the race mode is not clear." Pilots couldn't tell which mode was active, how to start, or what gate to aim for.

**Changes:**

- `frontend/src/race-hud.js` — `updateRaceHud` rewritten:
  - Mode name rendered as a dedicated first row (bold white, letter-spaced) separate from the RACE line.
  - Not-running hint: `fly through gate 1 to start` in yellow (`#ffcc00`) — replaces cryptic `(cross gate 1 to start)`.
  - Running state: `RACE — next gate: N of M` with gate number in cyan (`#00e0ff`) — replaces `gate N/M`.
  - `updateCountdownHud` GO! branch: switched to `innerHTML` to append mode name subtitle below GO! when `raceModeLabel` is set.
- `frontend/src/menu-bar.js` — label-only changes (no new actions):
  - `'Select course'` → `'Select course & mode…'` (makes it clear mode is chosen here).
  - `'Race info'` → `'Race HUD'` (descriptive, not abstract).

No new actions or roles added; all existing `ROLE_ACTIONS` unchanged.

Commit: `b74f5ac`

---

## Quality gates

- Tests: 836 → 841 (38 files, all passing).
- Build: clean (`✓ built in 677ms`), no warnings.
- main.js edits: additive block only within the race loop region (~L496-512). No restructuring outside that block.
- No new menu `action` values added; no `ROLE_ACTIONS`/`KEY_MAP` changes required.
