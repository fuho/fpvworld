// UI Mode controller: Game Mode (DEFAULT — clean, welcoming, minimal HUD)
// vs. Advanced Mode (full menu bar, tuning, configurator, blackbox, labs).

export const UI_MODE_KEY = 'fpvsim_ui_mode';
export const UI_MODES = Object.freeze({ GAME: 'game', ADVANCED: 'advanced' });

let _mode = UI_MODES.GAME;
const _listeners = new Set();

export function normalizeUiMode(raw) {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'advanced' || s === 'adv' || s === 'pro') return UI_MODES.ADVANCED;
  if (s === 'game' || s === 'simple' || s === 'casual') return UI_MODES.GAME;
  return null;
}

/**
 * Pure mode resolver: URL `?mode=game|advanced` takes precedence over
 * persisted localStorage, defaulting to Game Mode (`'game'`).
 */
export function resolveUiMode(
  search = (typeof location !== 'undefined' ? location.search : ''),
  storage = (typeof localStorage !== 'undefined' ? localStorage : null),
) {
  if (search) {
    const params = new URLSearchParams(search);
    const qMode = normalizeUiMode(params.get('mode'));
    if (qMode) return qMode;
  }
  if (storage && typeof storage.getItem === 'function') {
    try {
      const saved = normalizeUiMode(storage.getItem(UI_MODE_KEY));
      if (saved) return saved;
    } catch { /* ignore */ }
  }
  return UI_MODES.GAME;
}

function applyBodyClasses(mode) {
  if (typeof document === 'undefined' || !document.body) return;
  document.body.classList.toggle('game-mode', mode === UI_MODES.GAME);
  document.body.classList.toggle('advanced-mode', mode === UI_MODES.ADVANCED);
  if (document.body.dataset) {
    document.body.dataset.uiMode = mode;
  }
}

export function getUiMode() {
  return _mode;
}

export function isGameMode() {
  return _mode === UI_MODES.GAME;
}

export function isAdvancedMode() {
  return _mode === UI_MODES.ADVANCED;
}

export function initUiMode() {
  _mode = resolveUiMode();
  applyBodyClasses(_mode);
  return _mode;
}

export function setUiMode(next, { persist = true, storage = (typeof localStorage !== 'undefined' ? localStorage : null) } = {}) {
  const mode = normalizeUiMode(next) || UI_MODES.GAME;
  const changed = mode !== _mode;
  _mode = mode;
  applyBodyClasses(mode);
  if (persist && storage && typeof storage.setItem === 'function') {
    try { storage.setItem(UI_MODE_KEY, mode); } catch { /* ignore */ }
  }
  if (changed) {
    for (const fn of _listeners) {
      try { fn(mode); } catch { /* ignore */ }
    }
  }
  return mode;
}

export function toggleUiMode(opts) {
  return setUiMode(_mode === UI_MODES.GAME ? UI_MODES.ADVANCED : UI_MODES.GAME, opts);
}

export function onUiModeChange(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}
