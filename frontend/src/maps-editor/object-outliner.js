/**
 * object-outliner.js — Object navigator/outliner panel for the Map Editor.
 *
 * Lists every object placed in the MapDoc and lets you:
 *   - click a row to SELECT it (attaches the 3D gizmo) and FOCUS the camera on it
 *   - double-click the name to RENAME it (persisted as obj.name)
 *   - click × to DELETE it
 *
 * The panel re-renders from the doc on demand (refreshOutliner) and reflects
 * external selection (e.g. a 3D canvas click) via setSelectedRow. It owns no
 * selection state of its own — that lives in objects-3d.js.
 *
 * Usage:
 *   mountOutliner(container, () => activeDoc, {
 *     onSelect: (i) => {...}, onFocus: (i) => {...},
 *     onRename: (i, name) => {...}, onDelete: (i) => {...},
 *   });
 *   refreshOutliner();          // after add/delete/load/new
 *   setSelectedRow(index);      // after selection changes
 *   unmountOutliner();
 */

import { generatorLabel } from './palette.js';

// ---------------------------------------------------------------------------
// Pure helpers (no DOM — unit-testable)
// ---------------------------------------------------------------------------

/**
 * Display name for an object row: the explicit name if set, else a label
 * derived from its generator plus a 1-based ordinal.
 * @param {{ generator?: string, name?: string }} obj
 * @param {number} index  0-based doc index
 * @returns {string}
 */
export function objectDisplayName(obj, index) {
  if (obj && typeof obj.name === 'string' && obj.name.trim() !== '') {
    return obj.name;
  }
  return `${generatorLabel(obj?.generator)} ${index + 1}`;
}

// ---------------------------------------------------------------------------
// Module DOM state
// ---------------------------------------------------------------------------

let _root = null;        // the outliner container we render rows into
let _list = null;        // the <div> holding rows
let _getDoc = null;      // () => MapDoc
let _cbs = {};           // { onSelect, onFocus, onRename, onDelete }
let _selected = -1;      // currently-highlighted row index

const ACCENT = '#19f0a5';
const BORDER = '#2a2f38';

// ---------------------------------------------------------------------------
// Public: mount / unmount
// ---------------------------------------------------------------------------

/**
 * @param {HTMLElement} container  e.g. the #object-outliner sidebar div
 * @param {() => object} getDoc    accessor for the live MapDoc
 * @param {{ onSelect?:Function, onFocus?:Function, onRename?:Function, onDelete?:Function }} callbacks
 */
export function mountOutliner(container, getDoc, callbacks = {}) {
  if (_root) unmountOutliner();
  _getDoc = getDoc;
  _cbs = callbacks;

  _root = container;
  _list = document.createElement('div');
  _list.dataset.editorUi = '1';
  _list.style.cssText = 'display:flex;flex-direction:column;gap:2px;';
  _root.appendChild(_list);

  refreshOutliner();
}

export function unmountOutliner() {
  if (_list && _list.parentNode) _list.parentNode.removeChild(_list);
  _root = null;
  _list = null;
  _getDoc = null;
  _cbs = {};
  _selected = -1;
}

// ---------------------------------------------------------------------------
// Public: refresh / selection
// ---------------------------------------------------------------------------

/** Rebuild the row list from the current doc. Call after add/delete/load/new. */
export function refreshOutliner() {
  if (!_list || !_getDoc) return;
  const doc = _getDoc();
  const objects = doc?.objects ?? [];
  _list.textContent = '';

  if (objects.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'color:#6e7681;font-size:11px;padding:4px 2px;';
    empty.textContent = 'No objects yet — pick a type and click the terrain.';
    _list.appendChild(empty);
    return;
  }

  objects.forEach((obj, i) => _list.appendChild(_makeRow(obj, i)));
  _applyHighlight();
}

/** Highlight the row for `index` (or clear with -1) without re-rendering. */
export function setSelectedRow(index) {
  _selected = index;
  _applyHighlight();
}

// ---------------------------------------------------------------------------
// Private
// ---------------------------------------------------------------------------

function _makeRow(obj, index) {
  const row = document.createElement('div');
  row.dataset.editorUi = '1';
  row.dataset.objIndex = String(index);
  row.style.cssText = [
    'display:flex', 'align-items:center', 'gap:4px',
    'padding:3px 6px', 'border:1px solid transparent', 'border-radius:4px',
    'cursor:pointer', 'font-size:12px', 'color:#c9d1d9',
  ].join(';');

  const name = document.createElement('span');
  name.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  name.textContent = objectDisplayName(obj, index);
  name.title = 'Click to select & focus · double-click to rename';

  // Select + focus on single click (ignore clicks that originate on the × button)
  row.addEventListener('click', (e) => {
    if (e.target.dataset?.role === 'del') return;
    _cbs.onSelect?.(index);
    _cbs.onFocus?.(index);
  });

  // Inline rename on double-click
  name.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    _beginRename(row, name, index);
  });

  const del = document.createElement('button');
  del.dataset.editorUi = '1';
  del.dataset.role = 'del';
  del.textContent = '×';
  del.title = 'Delete object';
  del.style.cssText = [
    'background:transparent', 'border:none', 'color:#6e7681',
    'cursor:pointer', 'font-size:14px', 'line-height:1', 'padding:0 2px',
  ].join(';');
  del.addEventListener('click', (e) => {
    e.stopPropagation();
    _cbs.onDelete?.(index);
  });
  del.addEventListener('mouseenter', () => { del.style.color = '#f04a4a'; });
  del.addEventListener('mouseleave', () => { del.style.color = '#6e7681'; });

  row.appendChild(name);
  row.appendChild(del);
  return row;
}

function _beginRename(row, nameSpan, index) {
  const input = document.createElement('input');
  input.dataset.editorUi = '1';
  input.type = 'text';
  input.value = nameSpan.textContent;
  input.style.cssText = [
    'flex:1', 'background:#14171c', 'color:#c9d1d9',
    'border:1px solid ' + ACCENT, 'border-radius:3px',
    'font-size:12px', 'padding:1px 4px', 'min-width:0',
  ].join(';');
  row.replaceChild(input, nameSpan);
  input.focus();
  input.select();

  let done = false;
  const commit = (keep) => {
    if (done) return;
    done = true;
    if (keep) {
      const v = input.value.trim();
      _cbs.onRename?.(index, v);
    }
    refreshOutliner();  // re-render row (and re-apply highlight)
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter')  { e.preventDefault(); commit(true); }
    if (e.key === 'Escape') { e.preventDefault(); commit(false); }
    e.stopPropagation();  // don't trigger tool-rail/menu shortcuts while typing
  });
  input.addEventListener('blur', () => commit(true));
}

function _applyHighlight() {
  if (!_list) return;
  for (const row of _list.querySelectorAll('[data-obj-index]')) {
    const i = Number(row.dataset.objIndex);
    if (i === _selected) {
      row.style.background = 'rgba(25,240,165,0.14)';
      row.style.borderColor = ACCENT;
    } else {
      row.style.background = 'transparent';
      row.style.borderColor = 'transparent';
    }
  }
}
