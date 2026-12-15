# Sprint: controller-ux

Branch: `sprint/controller-ux`  
Date: 2026-06-16  
Owner: Manager B (Controller & Persistence epic)

## Features shipped

### #4 — Keybindings included in settings export / import / reset

**Problem:** `fpvsim.keybindings` (custom key remaps from `keymap-view.js`) was not in
`SETTINGS_SCHEMA`, so "Export setup", "Import setup", and "Reset all" silently dropped
every custom keybinding — a data-loss bug contradicting the standing
"settings must persist across reload / export" requirement.

**Fix:** Added one `exact`-kind entry to `SETTINGS_SCHEMA` in `settings-panel.js`:
```js
{ id: 'keybindings', kind: 'exact', key: 'fpvsim.keybindings', label: 'Custom key bindings', owner: 'keymap-view.js', safe: true },
```
No logic changes required — the schema-driven `collectSafeKeys`, `buildExport`,
`validateImport`, and `resetAllSettings` loops pick it up automatically.

**Test coverage:** `settings-panel.test.js` — new `keybindings round-trip` describe block
covering export capture, import restore into fresh storage, reset removal, and
`collectSettings` group presence.

**Files changed:** `frontend/src/settings-panel.js`, `frontend/src/settings-panel.test.js`

---

### #5 — Six actions made TX-mappable via controller button roles

**Problem:** Six actions present in `flight-actions.js` and `input.js KEY_MAP` had no
`ROLE_ACTIONS` entry in `controller-mapping.js`, so a TX switch could never fire them.
Missing: `togglePhotoMode`, `toggleRenderQuality`, `toggleStepResponseView`,
`toggleSpectralView`, `openCoursePicker`, `toggleReplayPanel`.

**Fix:** Added six entries to `ROLE_ACTIONS` under a `// --- View panels & modes ---`
comment (after `keymapView`):
```js
photoMode: 'togglePhotoMode',
renderQuality: 'toggleRenderQuality',
stepResponseView: 'toggleStepResponseView',
spectralView: 'toggleSpectralView',
coursePicker: 'openCoursePicker',
replayPanel: 'toggleReplayPanel',
```
`BUTTON_ROLES` and `AXIS_ROLES` derive from `Object.keys(ROLE_ACTIONS)` so they
update automatically — no further changes required.

**Test coverage:** `controller-mapping.test.js` — new `ROLE_ACTIONS completeness —
view panels & modes` describe block with 18 tests (3 per role: correct action string,
present in BUTTON_ROLES, present in AXIS_ROLES).

**Files changed:** `frontend/src/controller-mapping.js`, `frontend/src/controller-mapping.test.js`

---

## Quality gates

- Full vitest suite: PASSED (see exact counts in step 2 above)
- Build: PASSED
- No root CHANGELOG.md edited (this file is the sprint record)
- Branch left open for orchestrator review; not merged

## Integration notes

- No menu-bar wiring added for the 6 new roles — these are TX-only roles
  (same pattern as `keymapView`). If any are surfaced in menus later, the
  caller must add a `ROLE_ACTIONS`-mirroring menu entry.
- No conflicts foreseen at integration: files touched are exclusive to this epic.
  The only shared file is `settings-panel.js` — the keybindings entry is a pure
  additive append to an array; no line conflicts expected against other sprint branches.
