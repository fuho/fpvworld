# adaptive-perf sprint changelog

Branch: `sprint/adaptive-perf`

## Feature #9 — cycleRenderPreset hotkey + TX role

**Hotkey:** Semicolon (`;`) cycles Low → Med → High → Low.  
**TX role:** `cycleRenderPreset` in `ROLE_ACTIONS` (controller-mapping.js).  
**Lock:** cycling via key or TX engages the auto-quality user lock so the FPS watcher doesn't fight the manual choice.

### Files changed
- `render-quality.js` — `cycleRenderPreset()` export + `PRESET_ORDER` constant
- `input.js` — `'Semicolon': 'cycleRenderPreset'` (was free)
- `controller-mapping.js` — `cycleRenderPreset: 'cycleRenderPreset'` in adaptive-perf block
- `flight-actions.js` — handler block after `toggleRenderQuality`; calls `lockAutoQuality(true)` and `flashBanner`

## Feature #4 — Auto-quality FPS watcher

Automatically steps the render preset down when sustained low FPS is detected,
and back up when FPS recovers. Engages only when the user opts in via
`fpvsim.autoQuality = 'true'`. A user-lock (`fpvsim.renderQualityLock = 'true'`)
disables auto-switching until explicitly cleared — set automatically when the
user cycles the preset manually.

### Thresholds
| Direction | Trigger FPS | Hold duration |
|-----------|------------|---------------|
| Drop      | < 45 fps   | 2 000 ms      |
| Raise     | > 55 fps   | 2 000 ms      |

### New exports from render-quality.js
- `LS_KEY_AUTO`, `LS_KEY_LOCKED` — localStorage key constants
- `loadAutoQualityPrefs(storage?)` — reads enabled + locked flags
- `setAutoQualityEnabled(on, storage?)` — toggle + persist
- `lockAutoQuality(on, storage?)` — engage/release user lock
- `getAutoQualityState()` — `{ enabled, locked }`
- `tickAutoQuality(fps, nowMs, storage?)` — main tick; returns next preset id or null
- `_resetAutoQualityTimers()` — test-only timer reset

### Files changed
- `render-quality.js` — full auto-quality block (see above)
- `flight-actions.js` — `tickAutoQuality(getPerf().renderFps, performance.now())` called after `updateFpsBadge()`; `getPerf` imported from perf-meter
- `settings-panel.js` — `autoQuality` + `renderQualityLock` schema entries

## Tests

15 new test cases in `render-quality.test.js`:
- `cycleRenderPreset` — order verification
- `auto-quality prefs` — load, setEnabled, lockAutoQuality (3 tests)
- `tickAutoQuality` — disabled/locked/zero-fps guards, drop hysteresis, raise hysteresis,
  floor (no drop below low), ceiling (no raise above high), timer reset on recovery (8 tests)

All 1045 tests pass; build clean (690 ms, 121 modules).
