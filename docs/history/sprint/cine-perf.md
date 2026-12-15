# Sprint: Cinematic & Performance (cine-perf)

Branch: `sprint/cine-perf`  
Wave 3 epic owned by MANAGER H.

## Features Shipped

### #5 — Replay "Director": one-button cinematic capture

**New file:** `frontend/src/cine-director.js`

Combines the four pre-built pieces into a single orchestrated shot:

1. Switch to cine camera (if not already active).
2. Enable bloom + tone-map post-FX via `renderer.setRenderQuality()`.
3. Activate replay (`replayPlayer.activate()`) and seek to the hero moment (10 % into the recording — clear air ahead of the craft).
4. Hide the HUD (`body.classList.add('hud-hidden')`).
5. Force a render and fire `captureScreenshot()` in the same synchronous task so the WebGL buffer is live.
6. Restore HUD; leave post-FX enabled for the user to appreciate.
7. Deactivate replay (live sim resumes).

Action flag: `cineCapture` — wired to `ROLE_ACTIONS` (TX-reachable), menu item under Race > "Cinematic capture (last flight)", and handled in `flight-actions.js`.

Guard: no-ops with a banner if the recorder has fewer than 0.2 s of data or fewer than 2 samples.

**Test file:** `frontend/src/cine-director.test.js` (8 tests)  
DOM-touching imports (`status-banner`, `capture`) are vi.mock'd so the pure behaviour is tested cleanly in Node.

---

### #10 — Render quality presets (Low / Med / High)

**New file:** `frontend/src/render-quality.js`

A named-preset system over the existing `renderer.setRenderQuality()` API:

| Preset | Shadows | Pixel Ratio | Post-FX | Rain scale |
|--------|---------|-------------|---------|-----------|
| Low    | Off     | 0.75×       | None    | 30 %      |
| Med    | 2048    | 1.0×        | None    | 70 %      |
| High   | 4096    | native      | Bloom+ToneMap | 100 % |

- Persisted via `localStorage` key `fpvsim.renderQualityPreset` — survives reload and exports via the settings schema (new `renderQualityPreset` entry added to `SETTINGS_SCHEMA` in `settings-panel.js`).
- Panel (`initRqPresetPanel`) registers via `window-chrome.js` with window ID `rq-preset-panel`; toggled by the existing `toggleRenderQuality` action (Q key, `renderQuality` TX role, View menu).
- Live FPS badge (`updateFpsBadge`) reads `perf-meter.getPerf().renderFps` and is called each time a UI action fires (per-event cost, not per-frame).
- `weatherApply` callback bridge accepts `{ rainScale, fogFar }` so the caller (main.js / flight-actions) can pass them to `weather.js` without this module importing weather directly.

Action flag reuse: `toggleRenderQuality` (already in `ROLE_ACTIONS`) — no new key needed; `cineCapture` is the only new role.

**Test file:** `frontend/src/render-quality.test.js` (16 tests)  
Covers PRESETS shape, persistence round-trips, and applyPreset routing — all pure, no DOM.

---

## Files touched

| File | Change |
|------|--------|
| `frontend/src/cine-director.js` | **NEW** — Director orchestration logic |
| `frontend/src/cine-director.test.js` | **NEW** — 8 tests |
| `frontend/src/render-quality.js` | **NEW** — Presets, persistence, panel, FPS badge |
| `frontend/src/render-quality.test.js` | **NEW** — 16 tests |
| `frontend/src/flight-actions.js` | Wire `cineCapture` + `toggleRqPresetPanel` + `updateFpsBadge` |
| `frontend/src/controller-mapping.js` | Add `cineCapture` to `ROLE_ACTIONS` |
| `frontend/src/menu-bar.js` | Add "Render quality presets" (View) + "Cinematic capture" (Race) |
| `frontend/src/settings-panel.js` | Add `renderQualityPreset` to `SETTINGS_SCHEMA` |

**main.js touched: NO.**  All wiring goes through `flight-actions.js`.

---

## Quality gate results

- `npm test`: **42 files / 896 tests / 0 failures** (baseline was 40/872)
- `npm run build`: **clean — 119 modules, 0 errors, 0 warnings**
