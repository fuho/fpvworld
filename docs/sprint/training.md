# Sprint: Structured Training Mode

Branch: `sprint/training`  
Manager: MANAGER G (Wave 3)  
Base: `325fe0e` (integration HEAD — Waves 1+2)

---

## What shipped

### Feature 1 — Structured Training Mode (thin vertical slice: hover-hold)

**`frontend/src/training.js`** (new, ~370 lines)

Data-driven skill-ladder framework. The entire stage list is a plain JS array
`DRILL_STAGES` — adding a new drill of an existing type requires only one
object added to that array, no code changes anywhere else.

**Stage framework:**
- `DRILL_STAGES` — ordered array of drill descriptors (id, title, brief,
  evalType, params, tips). Currently one live stage (`hover_hold_1`) plus
  commented placeholder examples showing how later stages drop in.
- `EvalType` — enum of objective types. `HOVER_HOLD` is the only live type.
- `evaluateHoverHold(state, params, progress, dtMs)` — pure function, no side
  effects. Checks altitude band membership, accumulates `holdMs`, returns
  `{ status, holdMs, elapsedMs, inBand, fraction }`.
- `evaluateDrillObjective(evalType, ...)` — top-level dispatcher; one `switch`
  branch per EvalType, safe default for unknown types.
- `TrainingSession` — thin state machine wrapping one drill attempt. Holds
  mutable `progress`, freezes `result` on first terminal frame.
- `loadDrillBest / saveDrillBest` — localStorage persistence parallel to
  `course-store.js`. Key: `fpvsim_training_<drillId>`.
- DOM overlay with live target-box indicator, progress meter, and
  pass/fail result card (Try again / Exit).

**Hover-hold drill (stage 0, `hover_hold_1`):**
- Target altitude: 2.0 m, band: ±0.5 m, hold: 5 s, time limit: 60 s.
- Drone must stay inside the altitude band for a cumulative 5 seconds.
- Crash or time-limit expiry → immediate fail.
- Pass screen shows elapsed time; new record persisted.

**`frontend/src/training.test.js`** (new, 24 tests)

Covers: stage list contract (required fields, unique IDs, type check, param
sanity), `evaluateHoverHold` edge cases (in-band accumulation, out-of-band
non-accumulation, exact band edge inclusivity, crash/timeout fail, pass at
threshold, fraction clamping), `evaluateDrillObjective` dispatch + unknown
type safety, `TrainingSession` lifecycle (start → tick → pass/fail → frozen
result), persistence round-trips (null on miss, save/load, no-overwrite on
slower time, overwrite on faster, invalid-input rejection).

### Feature 2 — First-run onboarding fork

**`frontend/src/tutorial.js`** (modified)

`maybeShowFirstRun()` now shows a landing card instead of the tutorial
slide-show. The card offers two buttons:
- **Learn to Fly** → `startTraining(0)` (hover drill)
- **Free Flight** → dismiss + `markTutorialSeen()`

The tutorial slide-show is unchanged and still reachable from Help › Tutorial.
The landing card uses its own CSS block (injected once, idempotent).

### Wiring

**`frontend/src/menu-bar.js`** — new `Train` menu group with `startTraining`
and `stopTraining` items. Passes `menu-bar.test.js` (every action must be in
ROLE_ACTIONS or KEY_MAP).

**`frontend/src/controller-mapping.js`** — `training: 'startTraining'` and
`stopTraining: 'stopTraining'` added to `ROLE_ACTIONS`, making both actions
TX-reachable.

**`frontend/src/flight-actions.js`** — static import of `startTraining` and
`stopTraining`; action handlers for `mergedActions.startTraining` and
`mergedActions.stopTraining` added at the bottom of `handleActions()`.

**`frontend/src/main.js`** — training update hook added just before
`updateUI()` call (additive, ~20 lines). Calls `updateTraining(activeState,
frameDtMs, onPass, onFail)`; `onPass` saves drill best time and flashes a
banner; `onFail` flashes a banner. The hook is a no-op when no session is
active.

---

## Quality gates

| Gate | Result |
|------|--------|
| `npm test` | 41 test files, **896 tests, all pass** |
| `npm run build` | Clean, no errors, no new warnings |

Test count before this wave: 872 (per integration base). Delta: +24 tests
(all in `training.test.js`).

---

## Data-driven vs hardcoded

- **Data-driven:** entire stage list, drill parameters, titles, briefs, tips
- **Code-driven:** `evaluateHoverHold()` function body (one function per
  `EvalType`), the `switch` dispatcher, the DOM overlay shape, the persistence
  key prefix. A new `EvalType` needs a new evaluator function + one `switch`
  case — nothing else.

---

## main.js region touched

Region: just before `updateUI()` call in `runFrame()`, approximately line 614
(post-patch). Additive block: imports at top of file + ~20-line hook. No
existing code was modified or removed.

---

## Stubbed for later drills

- Additional stages in `DRILL_STAGES` are commented-out placeholders showing
  the data shape (hover-hold with tighter band, longer hold).
- `EvalType.GATE_PASS` and `SPEED_BURST` exist as comments in the enum;
  adding them needs one evaluator function + one `switch` branch.
- Tips rotation (cycling through `stage.tips[]` over time) is stubbed: only
  `tips[0]` is shown. A `setInterval` rotation could be added in `_buildOverlay`.
- The drill select screen (stage picker for the full ladder) is not yet
  implemented; `startTraining(0)` always starts stage 0.
