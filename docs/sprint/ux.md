# EPIC-UX Sprint Changelog
Branch: sprint/ux (worktree /Users/fuho/Repos/oc_sprint_wt/ux)

---

## 2026-06-14 01:29 — Initial epic implementation

### Features shipped

**First-run onboarding flow (tutorial.js)**
- Already fully implemented on dev HEAD (7-step wizard, localStorage seen-flag,
  `maybeShowFirstRun()`, `openTutorial()`, `closeTutorial()`, `toggleTutorial()`).
- No changes needed; accepted as complete.

**Controller calibration wizard (calibration-wizard.js — NEW)**
- Stepped DOM overlay (z-index 210, same dark/green visual style as tutorial).
- 5-step flow: throttle → yaw → pitch → roll → arm button.
- Auto-detects axis via variance-based peak detection over a 2-second window
  (`detectPeakAxis(samples)` — pure, testable, exported).
- Button step waits for press edge (debounced via prevButtonStates[]).
- Each assignment immediately calls `ControllerMapping.setAxisRole` /
  `setButtonRole` (persisted to localStorage).
- Launched via "Calibration wizard…" button injected into the controller panel
  (lazy import — no circular deps).
- Escape / backdrop click closes.
- API: `openCalibrationWizard(mapping, getGamepad)`, `closeCalibrationWizard()`,
  `isCalibrationWizardOpen()`.

**Keymap view with rebinding (keymap-view.js — NEW)**
- Floating panel (z-index 33, right-anchored like settings-panel).
- Full searchable keymap table grouped by action type (reuses `buildHelpRows` /
  `matchesQuery` from help-overlay.js).
- Click any key chip to enter listening mode → press the new key → saved.
- Custom overrides persist to `localStorage['fpvsim.keybindings']`.
- Conflict resolution: old custom binding for the same code is removed silently.
- "Reset to defaults" clears all custom bindings (with confirm dialog).
- Reopens with K key (`KeyK` added to KEY_MAP) or `keymapView` TX role.
- `getEffectiveKeyMap()` returns merged map for callers.
- Pure API: `loadCustomBindings()`, `saveCustomBindings()`, `mergeBindings()`,
  `getActionForCode()`.

**In-app tips system (tips.js — NEW)**
- Contextual flight tips as toasts (via existing `flashBanner`).
- 5 tips covering: first arm, first crash, Acro mode, throttle physics, help key.
- `selectTip()` enforces a 15 s global cooldown between tips + session-seen-set
  to prevent repeats.
- `triggerTipsEvent(event)` called from main.js on `first_arm` and `first_crash`
  transitions. `idle` and `low_throttle` available for future wiring.
- Pure API: `buildTips()`, `selectTip()`, `markTipSeen()`.
- `initTips(showFn?)` accepts a custom display function for testing/alternate UI.

**Help overlay (help-overlay.js)**
- Added `toggleKeymapView` action to `ACTION_META` (group: Panels) so it shows
  in the `?` keybinding reference.

**controller-mapping.js**
- Added `keymapView: 'toggleKeymapView'` to `ROLE_ACTIONS` (TX-mappable).
- Added calibration wizard launch button to `createControllerPanel`.
- Existing API/tests unchanged.

**input.js**
- Added `'KeyK': 'toggleKeymapView'` to `KEY_MAP`.

**flight-actions.js**
- Imported `toggleKeymapView` and wired `mergedActions.toggleKeymapView`.

**main.js touch-points** (additive only)
- Added imports: `KEY_MAP` (from input.js), `initTips`, `triggerTipsEvent`
  (from tips.js), `initKeymapView` (from keymap-view.js).
- init: `initTips()`, `initKeymapView(KEY_MAP, getControllerMapping)`.
- runFrame: `triggerTipsEvent('first_arm')` on arm transition,
  `triggerTipsEvent('first_crash')` on crash transition.

### Test coverage
- `calibration-wizard.test.js` — 5 tests for `detectPeakAxis`.
- `keymap-view.test.js` — 16 tests covering all 4 pure functions.
- `tips.test.js` — 12 tests covering `buildTips`, `selectTip`, `markTipSeen`.
- Total: 541 tests, all passing (was 504 before this sprint).
- No existing tests broken.

### What remains / future work
- `idle` and `low_throttle` tip triggers: could be wired to a periodic idle
  checker or throttle reading in main.js runFrame.
- Accessibility options (UI scale, colorblind HUD): deferred; would need
  renderer + CSS variable integration.
- Calibration wizard could add a "skip step" for axes already mapped.
- Keymap panel could show the effective merged key for partially-overlapping
  custom bindings.
