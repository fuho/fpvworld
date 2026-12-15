// Keymap view: a floating panel for viewing and rebinding keyboard controls.
//
// Searchable, grouped by action type (reuses help-overlay's buildHelpRows /
// matchesQuery). Rebinding persists to localStorage under 'fpvsim.keybindings'
// as a plain {code: action} object. A "Reset defaults" button clears the
// overrides. Conflict detection warns but allows the rebind.
//
import { buildHelpRows, matchesQuery, actionLabel } from './help-overlay.js';
import { ROLE_ACTIONS } from './controller-mapping.js';
import { setFlightDialog } from './input.js';
import {
  actionForEvent, bindingCode, canAssign, changeBinding, getCustomBindings,
  getEffectiveKeyMap, prettyKey, resetBindings,
} from './keyboard-bindings.js';

let panelEl = null;
let searchEl = null;
let listEl = null;
let visible = false;
let listeningRow = null;   // action string currently awaiting a new key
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
    #keymap-view .km-hint { padding: 4px 10px 6px; font-size: 10px; color: #a4b8ce; font-style: italic; }
  `;
  const style = document.createElement('style');
  style.id = 'keymap-view-styles';
  style.textContent = css;
  document.head.appendChild(style);
}

// ---- rendering --------------------------------------------------------------

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function renderList(query) {
  if (!listEl) return;
  const mapping = getMappingFn();
  const bindings = getEffectiveKeyMap();
  const rows = buildHelpRows(ROLE_ACTIONS, bindings, mapping)
    .filter(r => matchesQuery(r, query))
    // Skip synthetic flight-axis rows (they don't have rebindable codes)
    .filter(r => !['throttle', 'yaw', 'pitch', 'roll'].includes(r.action));

  const custom = getCustomBindings();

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
    const code = Object.keys(bindings).find(key => bindings[key] === r.action);
    const keyLabel = prettyKey(code) || '—';
    const isCustom = !!custom[code];
    const isListening = listeningRow === r.action;
    const txLabel = escapeHtml(r.tx || '');

    html += `<div class="km-row${isListening ? ' listening' : ''}" data-action="${escapeHtml(r.action)}">`;
    html += `<span class="km-label" title="${escapeHtml(r.label)}">${escapeHtml(r.label)}</span>`;
    html += `<button type="button" class="km-key${isCustom ? ' custom' : ''}${isListening ? ' listening' : ''}" data-action="${escapeHtml(r.action)}" tabindex="0" title="Click to rebind">${isListening ? 'press key…' : escapeHtml(keyLabel)}</button>`;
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
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === 'Escape') { stopListening(); return; }
    const code = bindingCode(e);
    const hint = panelEl.querySelector('.km-hint');
    if (!canAssign(code) || e.ctrlKey || e.altKey || e.metaKey || (e.shiftKey && e.key !== '?')) {
      hint.textContent = 'Reserved key. Choose a single key or press Esc to cancel.';
      return;
    }
    const existing = actionForEvent(e);
    if (existing && existing !== action &&
        !confirm(`Move ${prettyKey(code)} from ${actionLabel(existing)} to ${actionLabel(action)}?`)) {
      stopListening();
      return;
    }
    changeBinding(action, code);
    stopListening();
  };
  window.addEventListener('keydown', keydownCapture, { capture: true });
}

function stopListening() {
  listeningRow = null;
  if (panelEl) panelEl.querySelector('.km-hint').textContent = 'Select a key to rebind · Esc to close';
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
    resetBindings();
    stopListening();
  });
  searchEl.addEventListener('input', () => renderList(searchEl.value));
}

// ---- public API -------------------------------------------------------------

export function initKeymapView(getMapping) {
  if (typeof getMapping === 'function') getMappingFn = getMapping;
  window.addEventListener('keydown', (event) => {
    if (!visible || event.defaultPrevented || event.repeat) return;
    if (event.key === 'Escape' ||
        (event.target !== searchEl && actionForEvent(event) === 'toggleKeymapView')) {
      event.preventDefault();
      closeKeymapView();
    }
  });
}

export function openKeymapView() {
  ensurePanel();
  visible = true;
  setFlightDialog(panelEl, true);
  panelEl.style.display = 'block';
  searchEl.value = '';
  renderList('');
  setTimeout(() => searchEl && searchEl.focus(), 0);
}

export function closeKeymapView() {
  visible = false;
  setFlightDialog(panelEl, false);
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
