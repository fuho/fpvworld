// Keymap view: a floating panel for viewing and rebinding keyboard controls.
//
// Searchable, grouped by action type (reuses help-overlay's buildHelpRows /
// matchesQuery). Rebinding persists to localStorage under 'fpvsim.keybindings'
// as a plain {code: action} object. A "Reset defaults" button clears the
// overrides. Conflict detection warns but allows the rebind.
//
// Pure functions (DOM-free, testable):
//   loadCustomBindings(storage?)   — reads 'fpvsim.keybindings'
//   saveCustomBindings(map, storage?) — writes it
//   mergeBindings(defaultMap, customMap) — custom overrides default
//   getActionForCode(code, defaultMap, customMap) — returns action or null
//   shouldToggleKeymap(event, searchEl?) — true when '?' should open/close
//   shouldCloseKeymap(event) — true when Escape should close
//
// DOM API:
//   initKeymapView(keyMap, getMappingFn)  — call once before first open
//   openKeymapView()
//   closeKeymapView()
//   toggleKeymapView()
//   isKeymapViewOpen() — boolean

import { buildHelpRows, matchesQuery } from './help-overlay.js';
import { ROLE_ACTIONS } from './controller-mapping.js';

const STORAGE_KEY = 'fpvsim.keybindings';

// ---- pure helpers -----------------------------------------------------------

export function loadCustomBindings(storage = globalThis.localStorage) {
  try {
    const raw = storage && storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function saveCustomBindings(bindings, storage = globalThis.localStorage) {
  try {
    if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    /* storage unavailable */
  }
}

// Custom bindings override defaults. Neither argument is mutated.
export function mergeBindings(defaultMap, customMap) {
  return { ...defaultMap, ...(customMap || {}) };
}

// Check custom first, then default.
export function getActionForCode(code, defaultMap, customMap) {
  if (customMap && customMap[code]) return customMap[code];
  if (defaultMap && defaultMap[code]) return defaultMap[code];
  return null;
}

// ---- module state -----------------------------------------------------------

let panelEl = null;
let searchEl = null;
let listEl = null;
let visible = false;
let listeningRow = null;   // action string currently awaiting a new key
let keyMapDefault = {};
let customBindings = {};
let getMappingFn = () => null;

// ---- styles -----------------------------------------------------------------

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const css = `
    #keymap-view {
      position: absolute; top: 70px; right: 12px;
      width: 364px; max-height: calc(100vh - 120px); overflow-y: auto;
      background: rgba(16, 20, 28, 0.95);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(148, 163, 184, 0.20); border-radius: 10px;
      box-shadow: 0 10px 32px rgba(0, 0, 0, 0.45);
      font: 12px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #e2e8f0;
      z-index: 33; pointer-events: auto;
    }
    #keymap-view .km-header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 10px 14px; border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    }
    #keymap-view .km-title { font-weight: 600; font-size: 13px; color: #5eead4; }
    #keymap-view .km-close {
      background: none; border: none; color: #94a3b8;
      font-size: 18px; line-height: 1; cursor: pointer; padding: 0 4px;
    }
    #keymap-view .km-close:hover { color: #e2e8f0; }
    #keymap-view .km-search {
      display: block; width: 100%; box-sizing: border-box;
      padding: 8px 12px; margin: 0;
      background: rgba(10, 14, 20, 0.65); border: none; border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      color: #e2e8f0; font: inherit; outline: none;
    }
    #keymap-view .km-search:focus { background: rgba(10, 14, 20, 0.85); }
    #keymap-view .km-group {
      padding: 6px 12px 3px;
      font-size: 10px; font-weight: 600; color: #94a3b8; letter-spacing: 0.08em; text-transform: uppercase;
      border-top: 1px solid rgba(148, 163, 184, 0.12);
    }
    #keymap-view .km-row {
      display: grid; grid-template-columns: 1fr auto auto;
      align-items: center; gap: 6px;
      padding: 5px 12px; border-top: 1px solid rgba(148, 163, 184, 0.08);
    }
    #keymap-view .km-row:hover { background: rgba(94, 234, 212, 0.06); }
    #keymap-view .km-row.listening { background: rgba(94, 234, 212, 0.14); }
    #keymap-view .km-label { font-size: 11.5px; color: #cbd5e1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #keymap-view .km-key {
      font-size: 11px; color: #5eead4; font-family: ui-monospace, Menlo, monospace;
      background: rgba(30, 41, 59, 0.9); border: 1px solid rgba(148, 163, 184, 0.25);
      border-bottom-width: 2px; border-radius: 4px;
      padding: 1px 7px; min-width: 28px; text-align: center; cursor: pointer;
      white-space: nowrap;
    }
    #keymap-view .km-key:hover { background: rgba(94, 234, 212, 0.16); border-color: rgba(94, 234, 212, 0.45); }
    #keymap-view .km-key.listening {
      background: rgba(94, 234, 212, 0.28); border-color: #5eead4; color: #fff;
    }
    #keymap-view .km-key.custom { border-color: #7dd3fc; color: #7dd3fc; background: rgba(125, 211, 252, 0.10); }
    #keymap-view .km-tx { font-size: 10px; color: #64748b; white-space: nowrap; min-width: 36px; text-align: right; }
    #keymap-view .km-empty { padding: 10px 12px; color: #64748b; font-style: italic; }
    #keymap-view .km-footer {
      display: flex; justify-content: flex-end; padding: 8px 12px;
      border-top: 1px solid rgba(148, 163, 184, 0.16);
    }
    #keymap-view .km-reset {
      background: #22224a; color: #99a; border: 1px solid #3a3a6a;
      border-radius: 4px; padding: 3px 10px; font: inherit; font-size: 11px; cursor: pointer;
    }
    #keymap-view .km-reset:hover { color: #ff8888; border-color: #6a3a3a; }
    #keymap-view .km-hint { padding: 4px 10px 6px; font-size: 10px; color: #445; font-style: italic; }
  `;
  const style = document.createElement('style');
  style.id = 'keymap-view-styles';
  style.textContent = css;
  document.head.appendChild(style);
}

// ---- rendering --------------------------------------------------------------

function prettyCode(code) {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'Space') return 'Space';
  return code;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Build inversion of merged key map: action -> {code, isCustom}
function buildActionMap() {
  const merged = mergeBindings(keyMapDefault, customBindings);
  const out = {};
  // Custom keys first so they win when the same action appears twice
  for (const [code, action] of Object.entries(customBindings)) {
    out[action] = { code, isCustom: true };
  }
  for (const [code, action] of Object.entries(keyMapDefault)) {
    if (!out[action]) out[action] = { code, isCustom: false };
  }
  return out;
}

function renderList(query) {
  if (!listEl) return;
  const mapping = getMappingFn();
  const rows = buildHelpRows(ROLE_ACTIONS, keyMapDefault, mapping)
    .filter(r => matchesQuery(r, query))
    // Skip synthetic flight-axis rows (they don't have rebindable codes)
    .filter(r => !['throttle', 'yaw', 'pitch', 'roll'].includes(r.action));

  const actionMap = buildActionMap();

  if (rows.length === 0) {
    listEl.innerHTML = '<div class="km-empty">No matching bindings</div>';
    return;
  }

  let html = '';
  let lastGroup = null;
  for (const r of rows) {
    if (r.group !== lastGroup) {
      lastGroup = r.group;
      html += `<div class="km-group">${escapeHtml(r.group)}</div>`;
    }
    const binding = actionMap[r.action];
    const code = binding ? binding.code : null;
    const keyLabel = code ? prettyCode(code) : '—';
    const isCustom = binding ? binding.isCustom : false;
    const isListening = listeningRow === r.action;
    const txLabel = r.tx || '';

    html += `<div class="km-row${isListening ? ' listening' : ''}" data-action="${escapeHtml(r.action)}">`;
    html += `<span class="km-label" title="${escapeHtml(r.label)}">${escapeHtml(r.label)}</span>`;
    html += `<span class="km-key${isCustom ? ' custom' : ''}${isListening ? ' listening' : ''}" data-action="${escapeHtml(r.action)}" tabindex="0" title="Click to rebind">${isListening ? 'press key…' : escapeHtml(keyLabel)}</span>`;
    html += `<span class="km-tx">${txLabel ? escapeHtml(txLabel) : ''}</span>`;
    html += '</div>';
  }
  listEl.innerHTML = html;

  // Attach rebind click handlers
  listEl.querySelectorAll('.km-key').forEach(el => {
    el.addEventListener('click', () => startListening(el.dataset.action));
  });
}

// ---- listening mode ---------------------------------------------------------

let keydownCapture = null;

function startListening(action) {
  if (listeningRow === action) { stopListening(); return; }
  if (listeningRow) stopListening();
  listeningRow = action;
  renderList(searchEl ? searchEl.value : '');

  keydownCapture = (e) => {
    e.stopPropagation();
    e.preventDefault();
    const code = e.code;
    if (code === 'Escape') { stopListening(); return; }

    // Check for conflict
    const existing = getActionForCode(code, keyMapDefault, customBindings);
    if (existing && existing !== action) {
      // Remove the old custom binding for this code to resolve conflict
      delete customBindings[code];
    }

    // Remove any existing custom binding for this action so it moves cleanly
    for (const [k, v] of Object.entries(customBindings)) {
      if (v === action) delete customBindings[k];
    }

    customBindings[code] = action;
    saveCustomBindings(customBindings);
    stopListening();
  };
  window.addEventListener('keydown', keydownCapture, { capture: true });
}

function stopListening() {
  listeningRow = null;
  if (keydownCapture) {
    window.removeEventListener('keydown', keydownCapture, { capture: true });
    keydownCapture = null;
  }
  renderList(searchEl ? searchEl.value : '');
}

// ---- DOM panel --------------------------------------------------------------

function ensurePanel() {
  if (panelEl) return;
  injectStyles();
  panelEl = document.createElement('div');
  panelEl.id = 'keymap-view';
  panelEl.innerHTML = `
    <div class="km-header">
      <span class="km-title">KEYBINDINGS</span>
      <button class="km-close" title="Close">×</button>
    </div>
    <input type="text" class="km-search" placeholder="Filter… (e.g. arm, camera, yaw)" autocomplete="off">
    <div class="km-list"></div>
    <div class="km-hint">Click a key chip to rebind · custom bindings shown in blue</div>
    <div class="km-footer">
      <button class="km-reset">Reset to defaults</button>
    </div>
  `;
  const host = document.getElementById('ui-overlay') || document.body;
  host.appendChild(panelEl);

  searchEl = panelEl.querySelector('.km-search');
  listEl = panelEl.querySelector('.km-list');

  panelEl.querySelector('.km-close').addEventListener('click', closeKeymapView);
  panelEl.querySelector('.km-reset').addEventListener('click', () => {
    const ok = typeof confirm === 'function'
      ? confirm('Reset all keybindings to defaults?')
      : true;
    if (!ok) return;
    customBindings = {};
    saveCustomBindings(customBindings);
    stopListening();
    renderList(searchEl.value);
  });
  searchEl.addEventListener('input', () => renderList(searchEl.value));
}

// ---- public API -------------------------------------------------------------

// Pure predicate: true when a keydown event should toggle the keymap panel.
// "?" is Shift+Slash on a US keyboard (key === '?'). We also accept the raw
// Slash (unshifted) so layouts where Shift is implicit still work.
// Not fired when the user is typing in a foreign input element (we allow our
// own search box so that Esc still closes from inside it).
export function shouldToggleKeymap(event, currentSearchEl = null) {
  const tag = event.target && event.target.tagName;
  const typingElsewhere = (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA')
    && event.target !== currentSearchEl;
  if (typingElsewhere) return false;
  return event.key === '?' || (event.key === '/' && event.code === 'Slash');
}

// Pure predicate: true when a keydown event should close the keymap panel.
export function shouldCloseKeymap(event) {
  return event.key === 'Escape';
}

// Call once before first open. keyMap = KEY_MAP from input.js.
export function initKeymapView(keyMap, getMappingFnArg) {
  keyMapDefault = keyMap || {};
  if (typeof getMappingFnArg === 'function') getMappingFn = getMappingFnArg;
  customBindings = loadCustomBindings();
  // Wire the global '?' shortcut so users can discover the keymap without
  // knowing the K hotkey. Mirrors the pattern used by initHelpOverlay for '?'.
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (shouldToggleKeymap(e, searchEl)) {
        e.preventDefault();
        toggleKeymapView();
      } else if (shouldCloseKeymap(e) && visible) {
        closeKeymapView();
      }
    });
  }
}

export function openKeymapView() {
  ensurePanel();
  visible = true;
  panelEl.style.display = 'block';
  searchEl.value = '';
  renderList('');
  setTimeout(() => searchEl && searchEl.focus(), 0);
}

export function closeKeymapView() {
  visible = false;
  stopListening();
  if (panelEl) panelEl.style.display = 'none';
}

export function toggleKeymapView() {
  if (visible) closeKeymapView();
  else openKeymapView();
}

export function isKeymapViewOpen() {
  return visible;
}

// Return the merged effective key map (defaults + custom overrides).
// main.js or input.js can call this after initKeymapView to get the active map.
export function getEffectiveKeyMap() {
  return mergeBindings(keyMapDefault, customBindings);
}
