// Render-quality presets — Low / Med / High — plus a live FPS badge.
//
// Each preset is a named bundle of render flags that map 1-to-1 onto the
// renderer.setRenderQuality() API (shadows, pixelRatio, post-fx toggles) and
// weather's rain-density (setRainScale). Choosing a preset writes the flags
// immediately, persists the choice via localStorage, and the settings-panel
// schema picks it up through the `renderQualityPreset` key.
//
// Design: pure logic (PRESETS, applyPreset, load/save) is separated from the
// DOM panel (buildRqPresetPanel) so unit tests never touch the DOM.

import { getPerf } from './perf-meter.js';
import { registerWindow, openWindow, closeWindow, isWindowOpen } from './window-chrome.js';

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

export const LS_KEY_PRESET = 'fpvsim.renderQualityPreset';
export const PRESET_DEFAULT = 'med';

// Each preset maps to the setRenderQuality() opts object (renderer) plus
// `rainScale` (0..1) which is passed separately to weather.
export const PRESETS = {
  low: {
    label: 'Low',
    opts: {
      pixelRatio: 0.75,
      shadows: 0,          // off
      exposure: 1.0,
      cineDoF: false,
      cineBlur: false,
      cineBloom: false,
    },
    rainScale: 0.3,
    fogFar: 500,
  },
  med: {
    label: 'Medium',
    opts: {
      pixelRatio: 1.0,
      shadows: 2048,
      exposure: 1.0,
      cineDoF: false,
      cineBlur: false,
      cineBloom: false,
    },
    rainScale: 0.7,
    fogFar: null, // use weather default
  },
  high: {
    label: 'High',
    opts: {
      pixelRatio: typeof window !== 'undefined' ? (window.devicePixelRatio ?? 1) : 1,
      shadows: 4096,
      exposure: 1.0,
      cineDoF: true,
      cineBlur: true,
      cineBloom: true,
    },
    rainScale: 1.0,
    fogFar: null,
  },
};

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function loadPresetId(storage) {
  const s = resolveStorage(storage);
  if (!s) return PRESET_DEFAULT;
  const raw = s.getItem(LS_KEY_PRESET);
  return raw && PRESETS[raw] ? raw : PRESET_DEFAULT;
}

export function savePresetId(id, storage) {
  const s = resolveStorage(storage);
  if (!s) return;
  s.setItem(LS_KEY_PRESET, id);
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------

// Apply the named preset to the renderer and (optionally) the weather module.
// `renderer` must expose `setRenderQuality(opts)`.
// `weatherApply` is optional: ({ rainScale, fogFar }) => void — weather.js
// does not expose these setters directly, so the caller can bridge them.
export function applyPreset(id, renderer, weatherApply) {
  const preset = PRESETS[id];
  if (!preset || !renderer) return;
  renderer.setRenderQuality(preset.opts);
  if (typeof weatherApply === 'function') {
    weatherApply({ rainScale: preset.rainScale, fogFar: preset.fogFar });
  }
}

// Apply hook — the single bridge from a preset id to the renderer/weather.
// Boot registers it (`setPresetApplyHook((id) => applyPreset(id, renderer))`)
// and EVERY path that changes the active preset — manual cycling, the
// auto-quality watcher, and panel-button clicks — funnels through it so the
// chosen preset actually reaches the renderer. Without this, switching presets
// only updated internal state + the button highlight and never re-rendered.
let _applyHook = null;
export function setPresetApplyHook(fn) { _applyHook = fn; }
function _runApplyHook(id) {
  if (typeof _applyHook === 'function') _applyHook(id);
}

// ---------------------------------------------------------------------------
// Panel DOM
// ---------------------------------------------------------------------------

const PANEL_ID = 'rq-preset-panel';
const WINDOW_ID = 'rq-preset-panel';

let _panelEl = null;
let _activeId = PRESET_DEFAULT;

// Build the panel element. Called once; subsequent toggle() calls open/close it.
// `onPresetChange(id)` is called when the user picks a preset.
function _buildPanel(onPresetChange) {
  if (_panelEl) return _panelEl;

  const el = document.createElement('div');
  el.id = PANEL_ID;
  Object.assign(el.style, {
    padding: '10px 12px',
    background: 'rgba(16,16,24,0.92)',
    color: '#dde',
    font: '12px/1.5 monospace',
    userSelect: 'none',
    minWidth: '220px',
  });

  // Title
  const title = document.createElement('div');
  title.textContent = 'RENDER QUALITY PRESETS';
  title.style.cssText = 'font-weight:bold;letter-spacing:.05em;color:#aef;margin-bottom:10px;';
  el.appendChild(title);

  // Preset buttons row
  const btns = document.createElement('div');
  btns.style.cssText = 'display:flex;gap:6px;margin-bottom:10px;';

  const buttonEls = {};
  for (const [id, preset] of Object.entries(PRESETS)) {
    const b = document.createElement('button');
    b.textContent = preset.label;
    b.dataset.presetId = id;
    Object.assign(b.style, {
      flex: '1',
      padding: '5px 0',
      background: '#22224a',
      color: '#cfe3ff',
      border: '1px solid #3a3a6a',
      borderRadius: '4px',
      cursor: 'pointer',
      font: 'inherit',
    });
    b.addEventListener('click', () => {
      _activeId = id;
      _refreshButtons();
      if (typeof onPresetChange === 'function') onPresetChange(id);
    });
    btns.appendChild(b);
    buttonEls[id] = b;
  }
  el.appendChild(btns);

  // FPS badge
  const fpsRow = document.createElement('div');
  fpsRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;border-top:1px solid #334;padding-top:8px;margin-top:2px;';
  const fpsLabel = document.createElement('span');
  fpsLabel.textContent = 'Render FPS';
  fpsLabel.style.color = '#8899aa';
  const fpsVal = document.createElement('span');
  fpsVal.id = 'rq-fps-badge';
  fpsVal.textContent = '—';
  fpsVal.style.cssText = 'font-weight:bold;color:#4af;min-width:40px;text-align:right;';
  fpsRow.appendChild(fpsLabel);
  fpsRow.appendChild(fpsVal);
  el.appendChild(fpsRow);

  // Auto-quality toggle checkbox — activates the FPS watcher (dormant subsystem).
  // Checking this enables the watcher; unchecking disables it and the pilot
  // retains full manual preset control. Manual cycling always re-engages the
  // user lock (existing lockAutoQuality semantics are unchanged).
  const aqRow = document.createElement('label');
  aqRow.id = 'rq-auto-quality-row';
  aqRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:8px;padding-top:6px;border-top:1px solid #334;cursor:pointer;user-select:none;';
  const aqCheckbox = document.createElement('input');
  aqCheckbox.type = 'checkbox';
  aqCheckbox.id = 'rq-auto-quality-checkbox';
  aqCheckbox.checked = _autoEnabled;
  aqCheckbox.style.cssText = 'accent-color:#4af;width:14px;height:14px;cursor:pointer;';
  aqCheckbox.addEventListener('change', () => {
    setAutoQualityEnabled(aqCheckbox.checked);
    // Changing the toggle clears the user lock so auto can act immediately.
    lockAutoQuality(false);
  });
  const aqLabel = document.createElement('span');
  aqLabel.textContent = 'Auto-adjust quality to FPS';
  aqLabel.style.color = '#8899aa';
  aqRow.appendChild(aqCheckbox);
  aqRow.appendChild(aqLabel);
  el.appendChild(aqRow);

  function _refreshButtons() {
    for (const [id, btn] of Object.entries(buttonEls)) {
      const active = id === _activeId;
      btn.style.background = active ? '#1a3a6a' : '#22224a';
      btn.style.borderColor = active ? '#4af' : '#3a3a6a';
      btn.style.color = active ? '#80d0ff' : '#cfe3ff';
    }
  }

  _refreshButtons();
  _panelEl = el;
  return el;
}

// Update the FPS badge from perf-meter. Called from the game loop or from a
// rAF ticker inside the panel — called externally so this module stays free of
// any tick import.
let _fpsBadgeEl = null;
let _lastFpsShown = -1;
export function updateFpsBadge() {
  if (typeof document === 'undefined') return;
  // Cache the element ref instead of getElementById every frame; re-resolve only
  // if the cached node is gone (panel rebuilt/closed). Skip the DOM write when the
  // rounded FPS hasn't changed — the readout only moves ≈ once/second.
  if (!_fpsBadgeEl || !_fpsBadgeEl.isConnected) {
    _fpsBadgeEl = document.getElementById('rq-fps-badge');
    _lastFpsShown = -1; // force a write into the (re)found element
  }
  if (!_fpsBadgeEl) return;
  const fps = getPerf().renderFps;
  const v = fps > 0 ? Math.round(fps) : -1;
  if (v === _lastFpsShown) return;
  _lastFpsShown = v;
  _fpsBadgeEl.textContent = v > 0 ? `${v}` : '—';
}

// Sync the auto-quality checkbox to reflect the current _autoEnabled state.
// Call after loadAutoQualityPrefs() so the UI stays in step with persisted prefs.
export function syncAutoQualityCheckbox() {
  const cb = typeof document !== 'undefined' && document.getElementById('rq-auto-quality-checkbox');
  if (cb) cb.checked = _autoEnabled;
}

// ---------------------------------------------------------------------------
// Public panel API
// ---------------------------------------------------------------------------

let _onPresetChange = null;

// Initialise the panel once and return it (idempotent). `onPresetChange(id)` is
// called each time the user picks a preset.
export function initRqPresetPanel(onPresetChange) {
  _onPresetChange = onPresetChange;
  const el = _buildPanel((id) => {
    savePresetId(id);
    _runApplyHook(id);  // apply the clicked preset to the renderer
    if (typeof _onPresetChange === 'function') _onPresetChange(id);
  });

  const wrapper = document.createElement('div');
  wrapper.id = WINDOW_ID;
  wrapper.appendChild(el);
  registerWindow(wrapper, {
    id: WINDOW_ID,
    title: 'Render Quality',
    defaultBg: 'solid',
    defaultPos: { right: 8, top: 60 },
    defaultSize: { width: 240 },
    persistOpen: true, startOpen: false, // eager-registered at boot; stay closed unless saved open
  });

  return wrapper;
}

export function toggleRqPresetPanel() {
  if (isWindowOpen(WINDOW_ID)) {
    closeWindow(WINDOW_ID);
  } else {
    openWindow(WINDOW_ID);
  }
}

const PRESET_ORDER = ['low', 'med', 'high'];

export function cycleRenderPreset() {
  const current = loadPresetId();
  const idx = PRESET_ORDER.indexOf(current);
  const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
  savePresetId(next);
  setActivePresetId(next);
  _runApplyHook(next);  // actually apply the new preset to the renderer
  return next;
}

// ---------------------------------------------------------------------------
// Auto-quality (FPS watcher)
// ---------------------------------------------------------------------------

export const LS_KEY_AUTO     = 'fpvsim.autoQuality';      // 'true'/'false'
export const LS_KEY_LOCKED   = 'fpvsim.renderQualityLock'; // 'true'/'false'

// Thresholds with hysteresis: drop below DROP_FPS for DROP_HOLD_MS → step down.
// Rise above RAISE_FPS for RAISE_HOLD_MS → step up.
const PRESET_ORDER_AQ  = ['low', 'med', 'high'];
const DROP_FPS         = 45;
const RAISE_FPS        = 55;
const DROP_HOLD_MS     = 2000;
const RAISE_HOLD_MS    = 2000;

let _autoEnabled   = false;  // user opted in
let _locked        = false;  // manual override in effect
let _dropSince     = 0;      // timestamp when FPS first dipped below DROP_FPS
let _raiseSince    = 0;      // timestamp when FPS first rose above RAISE_FPS

export function loadAutoQualityPrefs(storage) {
  const s = resolveStorage(storage);
  if (!s) return;
  _autoEnabled = s.getItem(LS_KEY_AUTO)   === 'true';
  _locked      = s.getItem(LS_KEY_LOCKED) === 'true';
}

export function setAutoQualityEnabled(on, storage) {
  _autoEnabled = !!on;
  const s = resolveStorage(storage);
  if (s) s.setItem(LS_KEY_AUTO, String(_autoEnabled));
}

// Engage or disengage the user lock (manual preset override).
export function lockAutoQuality(on, storage) {
  _locked = !!on;
  const s = resolveStorage(storage);
  if (s) s.setItem(LS_KEY_LOCKED, String(_locked));
}

export function getAutoQualityState() {
  return { enabled: _autoEnabled, locked: _locked };
}

// Call from the game loop (or from recordFrame tick) each time perf-meter
// updates (≈ once/second). `fps` is perf.renderFps; `nowMs` is Date.now() or
// performance.now() — just needs to be monotonic ms.
// `storage` is optional; omit (or pass undefined) in production — tests pass
// a stub so loadPresetId/savePresetId use the same injected map.
// Returns the new preset id if a switch happened, else null.
export function tickAutoQuality(fps, nowMs, storage) {
  if (!_autoEnabled || _locked || fps <= 0) return null;

  // In production (no injected storage) read the in-memory active preset rather
  // than hitting localStorage every frame — `_activeId` is kept authoritative by
  // setActivePresetId (boot, cycle, panel, and this watcher all go through it).
  // Tests inject a storage stub and rely on it as the source of truth.
  const current = storage !== undefined ? loadPresetId(storage) : _activeId;
  const idx = PRESET_ORDER_AQ.indexOf(current);

  // Check for drop
  if (fps < DROP_FPS) {
    if (_dropSince === 0) _dropSince = nowMs;
    if (idx > 0 && nowMs - _dropSince >= DROP_HOLD_MS) {
      const next = PRESET_ORDER_AQ[idx - 1];
      savePresetId(next, storage);
      setActivePresetId(next);
      _runApplyHook(next);  // apply the downgraded preset to the renderer
      _dropSince = 0;
      _raiseSince = 0;
      return next;
    }
  } else {
    _dropSince = 0;
  }

  // Check for raise
  if (fps > RAISE_FPS) {
    if (_raiseSince === 0) _raiseSince = nowMs;
    if (idx < PRESET_ORDER_AQ.length - 1 && nowMs - _raiseSince >= RAISE_HOLD_MS) {
      const next = PRESET_ORDER_AQ[idx + 1];
      savePresetId(next, storage);
      setActivePresetId(next);
      _runApplyHook(next);  // apply the upgraded preset to the renderer
      _raiseSince = 0;
      _dropSince = 0;
      return next;
    }
  } else {
    _raiseSince = 0;
  }

  return null;
}

// Test-only escape hatch — reset internal timer state between test runs.
export function _resetAutoQualityTimers() {
  _dropSince = 0;
  _raiseSince = 0;
}

// ---------------------------------------------------------------------------
// Panel DOM
// ---------------------------------------------------------------------------

// Set which preset button appears active (call after loadPresetId at boot).
export function setActivePresetId(id) {
  _activeId = id;
  // Refresh button highlight if panel is already built.
  if (!_panelEl) return;
  for (const btn of _panelEl.querySelectorAll('button[data-preset-id]')) {
    const active = btn.dataset.presetId === id;
    btn.style.background = active ? '#1a3a6a' : '#22224a';
    btn.style.borderColor = active ? '#4af' : '#3a3a6a';
    btn.style.color = active ? '#80d0ff' : '#cfe3ff';
  }
}
