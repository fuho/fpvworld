# Sprint: EPIC-REPLAY changelog

Branch: `sprint/replay` (off dev HEAD `04886c8`)

---

## 2026-06-14 01:54 — Initial implementation

### Files added (NEW, no existing files modified except minimal wiring)

| File | Purpose |
|------|---------|
| `frontend/src/replay-recorder.js` | Ring-buffer flight recorder |
| `frontend/src/replay-player.js` | Replay player with interpolation |
| `frontend/src/replay-panel.js` | Timeline/scrubber UI panel |
| `frontend/src/replay.test.js` | Vitest tests (57 tests, 561 total passing) |
| `docs/sprint/replay.md` | This file |

### Files edited (additive only)

| File | Touch-point |
|------|------------|
| `frontend/src/main.js` | Import `createRecorder`, `createPlayer`, `initReplayPanel`, `updateReplayPanel`. Two module-level vars (`replayRecorder`, `replayPlayer`). Init block after ghost init. `replayRecorder.sample()` + `replayPlayer.update()` calls in `runFrame`. `updateReplayPanel()` before `renderer.render()`. `window.fpvReplay` debug handle. |
| `frontend/src/input.js` | One additive line: `'KeyT': 'toggleReplayPanel'` |
| `frontend/src/flight-actions.js` | Import `toggleReplayPanel`; one `if (mergedActions.toggleReplayPanel)` block |

### Key binding

**`KeyT`** → `toggleReplayPanel` — opens/closes the Replay panel.

Verified free: `KeyT` does not appear in KEY_MAP (input.js) or anywhere else in the frontend source.

### Architecture

**replay-recorder.js**
- Pre-allocates a 30 000-slot ring buffer (`new Array(30000).fill(null)`) — allocation happens once at startup, zero GC during flight.
- 50 Hz sample rate (20 ms min interval). Stores: position, orientation quat, velocity, motorRpm (Float32Array), throttle (normalized), armed, flightMode, crashed.
- `peakRpm` tracked live; throttle = mean(RPM)/peakRpm.
- `exportSession()` / `importSession()` for JSON round-trip. motorRpm stored as Float32Array, expanded to plain Array on export.

**replay-player.js**
- Pure interpolation helpers exported for testing: `lerpVec3`, `slerpQuat` (shortest-arc, NLERP fallback), `interpolateSamples`, `findBracket`.
- `findBracket` takes `timeS` in seconds relative to session start; converts to absolute ms internally (samples store absolute `performance.now()` ms timestamps).
- `createPlayer(recorder)` factory: activate/deactivate (pauses/unpauses `loopState`), play/pause/togglePlay, seek, stepFrame (±1/50 s), setSpeed (0.25/0.5/1/2/4), update(nowMs, dtS).
- When active, `update()` drives the playhead and calls `renderer.updateDrone()` with interpolated state each frame.

**replay-panel.js**
- Window chrome (id: `replay-panel`, title: `Replay`, defaultBg: `dim`, centered 60px from bottom, `startOpen:false`, `persistOpen:true`).
- Controls: scrubber (range 0–10000 mapped to duration), step-back/step-fwd, play/pause, speed buttons (0.25x/0.5x/1x/2x/4x), Export JSON, Import JSON.
- Drag flag (`_scrubberDragging`) prevents frame-sync from overwriting the scrubber while the user drags it.
- Export: `fpvsim_replay_<ISO>.json` download.
- Import: file picker → JSON.parse → `recorder.importSession()` → `player.activate()`.

### What remains / future work
- Jump-to-crash event marker (per-sample `crashed` flag already captured; UI marker pending).
- Replay activation from `handleActions` context (currently toggled by key T which opens the panel; pressing Play in the panel activates the player).
- Multi-session storage / session browser UI.
