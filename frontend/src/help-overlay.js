// Controls & keybindings help overlay (? key, or a mappable 'help' role).
//
// Lists every action with BOTH its keyboard key AND its current TX axis/button
// mapping, derived live from ROLE_ACTIONS + KEY_MAP + the connected
// controller's stored mapping — so it always reflects the user's remaps.
// Searchable by a text box. Augments the small #controls-help hint strip
// (the strip stays; this is the full reference). Toggle/close on ?/Esc.
//
// The list-building logic (buildHelpRows / matchesQuery) is pure and
// DOM-free so it can be unit-tested without a browser (see
// help-overlay.test.js). Only the show/hide/render half touches the DOM.

import { ROLE_ACTIONS } from './controller-mapping.js';
import { KEY_MAP } from './input.js';

// Human-readable group + label for each action flag, plus the order they
// appear in the overlay. Anything in ROLE_ACTIONS or KEY_MAP that isn't listed
// here still shows up (under "Other") so a new action is never silently
// dropped from the reference.
const ACTION_META = {
  toggleArm: { group: 'Flight', label: 'Arm / Disarm' },
  reset: { group: 'Flight', label: 'Reset drone' },
  fix: { group: 'Flight', label: 'Fix drone (recharge + fresh props, stay put)' },
  cycleFlightMode: { group: 'Flight', label: 'Flight mode (Acro/Angle/Horizon)' },
  toggleAirmode: { group: 'Flight', label: 'Airmode' },
  toggleGodMode: { group: 'Flight', label: 'God mode' },
  toggleTurtleMode: { group: 'Flight', label: 'Turtle mode' },
  togglePause: { group: 'Flight', label: 'Pause' },

  switchCamera: { group: 'View', label: 'Switch camera' },
  toggleHud: { group: 'View', label: 'Toggle HUD' },
  cycleFpvFilter: { group: 'View', label: 'FPV filter' },
  cyclePrediction: { group: 'View', label: 'Trajectory prediction' },
  toggleRacingLine: { group: 'View', label: 'Optimal racing line (race course)' },
  cameraAnglePresetUp: { group: 'View', label: 'Camera angle +' },
  cameraAnglePresetDown: { group: 'View', label: 'Camera angle −' },

  toggleTuning: { group: 'Panels', label: 'Tuning panel' },
  toggleAutotune: { group: 'Panels', label: 'Autotune panel' },
  toggleConfigurator: { group: 'Panels', label: 'Configurator' },
  toggleDroneManager: { group: 'Panels', label: 'Drone manager' },
  toggleSunPanel: { group: 'Panels', label: 'Sun / time-of-day' },
  toggleHelp: { group: 'Panels', label: 'This help overlay' },
  toggleKeymapView: { group: 'Panels', label: 'Keymap / rebind keys' },
  cycleTune: { group: 'Panels', label: 'Cycle saved tune' },

  toggleMasterMute: { group: 'Misc', label: 'Mute / unmute all audio' },
  toggleAudio: { group: 'Misc', label: 'Motor sound (mixer / TX)' },
  toggleAmbientAudio: { group: 'Misc', label: 'Environment audio (mixer / TX)' },
  toggleWindAudio: { group: 'Misc', label: 'Wind whoosh (mixer / TX)' },
  downloadBlackbox: { group: 'Misc', label: 'Download blackbox' },

  selectDrone0: { group: 'Drones', label: 'Select drone 1' },
  selectDrone1: { group: 'Drones', label: 'Select drone 2' },
  selectDrone2: { group: 'Drones', label: 'Select drone 3' },
  selectDrone3: { group: 'Drones', label: 'Select drone 4' },
  selectDrone4: { group: 'Drones', label: 'Select drone 5' },
  selectDrone5: { group: 'Drones', label: 'Select drone 6' },
  selectDrone6: { group: 'Drones', label: 'Select drone 7' },
  selectDrone7: { group: 'Drones', label: 'Select drone 8' },
  selectDrone8: { group: 'Drones', label: 'Select drone 9' },
};

// Order the groups render in. Unknown groups (shouldn't happen) trail after.
const GROUP_ORDER = ['Flight', 'View', 'Panels', 'Drones', 'Misc', 'Other'];

// Continuous keyboard-only flight controls. These aren't discrete actions, so
// they don't appear in KEY_MAP / ROLE_ACTIONS — but pilots expect to see them
// in the reference, so list them explicitly with their (fixed) keys. Their TX
// mapping is the corresponding flight axis role.
const FLIGHT_AXES = [
  { group: 'Flight', label: 'Throttle (up / down)', key: 'W / S', axisRole: 'throttle' },
  { group: 'Flight', label: 'Yaw (left / right)', key: 'A / D', axisRole: 'yaw' },
  { group: 'Flight', label: 'Pitch (forward / back)', key: '↑ / ↓', axisRole: 'pitch' },
  { group: 'Flight', label: 'Roll (left / right)', key: '← / →', axisRole: 'roll' },
];

// Pretty-print a KeyboardEvent.code the way a pilot reads it: 'KeyW' -> 'W',
// 'Digit1' -> '1', 'ShiftLeft' -> 'Shift', 'Space' -> 'Space'.
export function prettyKey(code) {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'Minus') return '-';
  if (code === 'Equal') return '=';
  return code;
}

// Invert KEY_MAP into action -> [pretty keys]. Several codes can map to one
// action (Shift/Ctrl left+right), so collapse duplicates while preserving
// first-seen order.
function keysByAction(keyMap) {
  const out = {};
  for (const [code, action] of Object.entries(keyMap)) {
    const k = prettyKey(code);
    if (!out[action]) out[action] = [];
    if (!out[action].includes(k)) out[action].push(k);
  }
  return out;
}

// Invert the connected controller's mapping into action -> ['Axis N', 'Btn N']
// labels. A null mapping (no controller) means no action has a TX binding.
// `roleActions` maps a role name to its action flag, exactly like
// ControllerMapping uses to fire actions, so this stays in lockstep with it.
function txByAction(mapping, roleActions) {
  const out = {};
  if (!mapping) return out;
  const push = (action, label) => {
    if (!out[action]) out[action] = [];
    if (!out[action].includes(label)) out[action].push(label);
  };
  mapping.axes.forEach((a, i) => {
    const action = roleActions[a.role];
    if (action) push(action, `Axis ${i}`);
  });
  mapping.buttons.forEach((b, i) => {
    const action = roleActions[b.role];
    if (action) push(action, `Btn ${i}`);
  });
  return out;
}

// The 'Axis N' label for a flight axis role (throttle/yaw/etc.), used for the
// synthetic FLIGHT_AXES rows. Returns '' if that role isn't mapped.
function flightAxisTx(mapping, axisRole) {
  if (!mapping) return '';
  const idx = mapping.axes.findIndex(a => a.role === axisRole);
  return idx >= 0 ? `Axis ${idx}` : '';
}

// Build the structured reference: a { group, action, label, key, tx }[] list,
// grouped and ordered. Pure — pass in the maps/mapping so it's testable.
//   roleActions: ROLE_ACTIONS (role -> action flag)
//   keyMap:      KEY_MAP (KeyboardEvent.code -> action flag)
//   mapping:     ControllerMapping | null (the connected radio's bindings)
export function buildHelpRows(roleActions, keyMap, mapping) {
  const keys = keysByAction(keyMap);
  const tx = txByAction(mapping, roleActions);

  // Every action flag we know about, from both the role table and the key map,
  // so an action bound on only one of the two still appears.
  const actions = new Set([...Object.values(roleActions), ...Object.values(keyMap)]);

  const rows = [];

  // Continuous flight axes first (they head the Flight group).
  for (const f of FLIGHT_AXES) {
    rows.push({
      group: f.group,
      action: f.axisRole,
      label: f.label,
      key: f.key,
      tx: flightAxisTx(mapping, f.axisRole),
    });
  }

  for (const action of actions) {
    const meta = ACTION_META[action];
    rows.push({
      group: meta ? meta.group : 'Other',
      action,
      label: meta ? meta.label : action,
      key: (keys[action] || []).join(' / '),
      tx: (tx[action] || []).join(', '),
    });
  }

  // Stable group order, then preserve insertion order within a group (flight
  // axes lead Flight; the rest follow ACTION_META/Set order). Array.sort is
  // stable, so the in-group order survives.
  rows.sort((a, b) => {
    const ga = GROUP_ORDER.indexOf(a.group);
    const gb = GROUP_ORDER.indexOf(b.group);
    return (ga < 0 ? GROUP_ORDER.length : ga) - (gb < 0 ? GROUP_ORDER.length : gb);
  });
  return rows;
}

// True if a row matches the (lower-cased, trimmed) search query. Matches the
// label, key, TX binding, group, or raw action — so "axis 4", "drone", "yaw"
// or "arm" all narrow as expected. Empty query matches everything.
export function matchesQuery(row, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [row.label, row.key, row.tx, row.group, row.action]
    .some(s => s && s.toLowerCase().includes(q));
}

// --- DOM half --------------------------------------------------------------

let overlayEl = null;
let searchEl = null;
let listEl = null;
let visible = false;
// Re-read live each render: ROLE_ACTIONS/KEY_MAP are static, but the mapping
// getter returns the currently-connected radio (or null).
let getMappingFn = () => null;

// Group the rows and render them as section blocks; honor the search filter.
function renderList(query) {
  if (!listEl) return;
  const rows = buildHelpRows(ROLE_ACTIONS, KEY_MAP, getMappingFn())
    .filter(r => matchesQuery(r, query));

  if (rows.length === 0) {
    listEl.innerHTML = '<div class="help-empty">No matching controls</div>';
    return;
  }

  let html = '';
  let lastGroup = null;
  for (const r of rows) {
    if (r.group !== lastGroup) {
      lastGroup = r.group;
      html += `<div class="help-group">${escapeHtml(r.group)}</div>`;
    }
    html += '<div class="help-row">';
    html += `<span class="help-action">${escapeHtml(r.label)}</span>`;
    html += `<span class="help-key">${r.key ? escapeHtml(r.key) : '—'}</span>`;
    html += `<span class="help-tx">${r.tx ? escapeHtml(r.tx) : '—'}</span>`;
    html += '</div>';
  }
  listEl.innerHTML = html;
}

function ensureOverlay() {
  if (overlayEl) return;
  overlayEl = document.createElement('div');
  overlayEl.id = 'help-overlay';
  overlayEl.innerHTML = `
    <div class="help-box">
      <div class="help-header">
        <span class="help-title">CONTROLS &amp; KEYBINDINGS</span>
        <button class="help-close" title="Close (? or Esc)">×</button>
      </div>
      <input type="text" class="help-search" placeholder="Filter… (e.g. yaw, drone, axis 4)" autocomplete="off">
      <div class="help-cols"><span>Action</span><span>Key</span><span>Radio</span></div>
      <div class="help-list"></div>
      <div class="help-foot">Key = keyboard · Radio = current TX axis/button mapping (live)</div>
    </div>
  `;
  // Live in the ui-overlay like the other panels so HUD-hide scoping applies.
  const host = document.getElementById('ui-overlay') || document.body;
  host.appendChild(overlayEl);

  searchEl = overlayEl.querySelector('.help-search');
  listEl = overlayEl.querySelector('.help-list');

  searchEl.addEventListener('input', () => renderList(searchEl.value));
  overlayEl.querySelector('.help-close').addEventListener('click', hideHelp);
  // Clicking the dim backdrop (outside the box) closes; clicks inside don't.
  overlayEl.addEventListener('click', (e) => {
    if (e.target === overlayEl) hideHelp();
  });
}

export function hideHelp() {
  visible = false;
  if (overlayEl) overlayEl.style.display = 'none';
}

export function showHelp() {
  ensureOverlay();
  visible = true;
  overlayEl.style.display = 'flex';
  searchEl.value = '';
  renderList('');
  // Defer focus so the keydown that opened us doesn't land in the box.
  setTimeout(() => searchEl && searchEl.focus(), 0);
}

export function toggleHelp() {
  if (visible) hideHelp();
  else showHelp();
}

export function isHelpVisible() {
  return visible;
}

// Wire the '?' (Shift+/) global shortcut and Esc-to-close. `getMapping` is the
// live controller-mapping getter (input.js getControllerMapping) so the Radio
// column reflects the connected radio's current bindings. Call once at init.
export function initHelpOverlay(getMapping) {
  if (typeof getMapping === 'function') getMappingFn = getMapping;
  window.addEventListener('keydown', (e) => {
    // Don't steal '?' while the pilot is typing in a form field, except our
    // own search box (where Esc should still close the overlay).
    const tag = e.target && e.target.tagName;
    const typingElsewhere = (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA')
      && e.target !== searchEl;

    if (e.key === '?' && !typingElsewhere) {
      e.preventDefault();
      toggleHelp();
    } else if (e.key === 'Escape' && visible) {
      hideHelp();
    }
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
