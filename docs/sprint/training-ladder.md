# Sprint: Training Ladder + Quick Wins (Wave 6)

Branch: `sprint/training-ladder`  
Manager: Q  
Date: 2026-06-16

## Features shipped

### #4 — Guided drill ladder / progression (primary)

**Files:** `frontend/src/training.js`, `frontend/src/training.test.js`, `frontend/src/menu-bar.js`

Added `getDrillSequenceStatus(profile)` — a pure, headless-testable function that
returns per-stage status (`completed` / `next` / `locked`) for every entry in
`DRILL_STAGES`, using the player-profile career records as the completion source.

Rules:
- Stage 0 is always the entry point (`next` when not yet done).
- Stage N unlocks (`next`) only after stage N-1 has at least one record.
- All earlier incomplete stages keep later ones `locked`.

`isDrillAvailable(index, profile)` is the convenience predicate (not-locked = true).

The Train menu in `menu-bar.js` now shows a live badge in the `info` column of
each drill item: `✓` (completed), `NEXT` (next in sequence), `🔒` (locked).
Badge is recomputed on every dropdown open by calling `loadProfile` + `getDrillSequenceStatus`,
so it always reflects current career state without a manual refresh.
Guard handles headless/SSR (no localStorage) gracefully.

**Tests added:** 18 new cases covering empty profile, partial completion, full completion,
out-of-range indices, null/undefined profile guards, and correct id/title/index mapping.

**main.js touched:** No.

### #1 — Auto-Quality opt-in toggle (quick win)

**Files:** `frontend/src/render-quality.js`, `frontend/src/render-quality.test.js`

The FPS auto-quality watcher (`tickAutoQuality` / `setAutoQualityEnabled`) shipped
in an earlier wave but had no UI, making the subsystem fully dormant for users.

An "Auto-adjust quality to FPS" checkbox was added directly inside the render-quality
preset panel (below the FPS badge row). Behaviour:
- Checking the box calls `setAutoQualityEnabled(true)` and `lockAutoQuality(false)`,
  allowing the watcher to act on the next FPS tick.
- Unchecking calls `setAutoQualityEnabled(false)` — the pilot retains full manual
  preset control; existing lock semantics for manual cycling are unchanged.
- `syncAutoQualityCheckbox()` is exported so callers can sync the checkbox after
  `loadAutoQualityPrefs()` at boot.

**Tests added:** 3 new cases — headless no-op guard, enable/disable state round-trip,
and lock-clears-on-enable semantics.

### #10 — First-use coachmarks for unadvertised panels

**Files:** `frontend/src/tips.js`, `frontend/src/tips.test.js`

Four one-time contextual tips added to `buildTips()` to surface panels that pilots
only discover via the `?` help overlay:

| Tip ID                | Trigger        | Panel advertised                        |
|-----------------------|----------------|-----------------------------------------|
| `tip_gate_editor`     | `first_flight` | Gate / Course Editor (key I)            |
| `tip_render_panel`    | `first_flight` | Render Quality panel (key ;)            |
| `tip_player_profile`  | `first_pass`   | Player Profile (View menu)              |
| `tip_course_picker`   | `first_pass`   | Course Picker (Race menu)               |

All have `cooldownMs: 0` (one-time only). Triggers are distinct from `tip_arm`'s
`first_arm` trigger to avoid breaking existing test expectations. The help overlay
remains the authoritative reference; these are discovery nudges only.

**Tests added:** 7 new cases — ID existence, cooldown value, trigger routing for
`first_flight` and `first_pass`, `tip_render_panel` trigger exclusion from `first_arm`,
and global uniqueness of all tip IDs.

## Quality gates

| Gate              | Result                          |
|-------------------|---------------------------------|
| `npm test`        | 1085 passed / 46 files (was 1062 / 46) |
| `npm run build`   | Clean — 684 ms, no warnings    |

## Commits

| Hash      | Summary                                              |
|-----------|------------------------------------------------------|
| `509dab7` | feat(training): add drill ladder sequence            |
| `2b54cc0` | feat(menu-bar): show drill progression badge         |
| `31dacc2` | feat(render-quality): activate auto-quality checkbox |
| `da1ffbe` | feat(tips): add first-use coachmarks                 |

## Flags / handoff notes

- `main.js` was NOT touched. The `_drillBadge` helper in `menu-bar.js` loads the profile
  directly from `localStorage` at dropdown-open time, avoiding any main.js hook.
- The drill badges are display-only. The action wiring (`startTraining0..3`) is
  unchanged — a locked drill can still be launched if the pilot uses the keyboard
  shortcut; the badge is informational, not a hard gate (consistent with the ISSUES
  ask of "locked/next treatment in the Train menu picker").
- `syncAutoQualityCheckbox()` should be called by main.js after `loadAutoQualityPrefs()`
  at boot so the checkbox reflects persisted state on first panel open.
- Coachmark triggers `first_flight` and `first_pass` must be fired from the game
  loop / training onPass callback for the tips to appear in-sim. These are
  new trigger names — main.js or training's onPass path should call
  `triggerTipsEvent('first_flight')` on first takeoff and
  `triggerTipsEvent('first_pass')` on first drill pass.
