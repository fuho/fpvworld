/**
 * tool-rail.js — Unified left-side tool-selector rail for the Map Editor.
 *
 * Replaces:
 *   - topdown.js's injected floating toolbar (Height/Water/Zone buttons)
 *   - main.js's dead [data-tool] CSS-only wiring
 *
 * All buttons read/write editor-state.js exclusively.
 * The rail also exposes sliders for brushRadius, brushStrength, and the zone
 * selector — all synced to editor-state.
 *
 * Usage:
 *   import { mountRail, unmountRail } from './tool-rail.js';
 *   mountRail(container);
 *   unmountRail(container);
 */

import { getState, setState, subscribe } from './editor-state.js';

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

const TOOLS = [
  { id: 'select',  label: 'Select',     key: 'V', icon: '↖' },
  { id: 'raise',   label: 'Raise',      key: 'H', icon: '▲' },
  { id: 'lower',   label: 'Lower',      key: 'L', icon: '▼' },
  { id: 'flatten', label: 'Flatten',    key: 'F', icon: '▬' },
  { id: 'smooth',  label: 'Smooth',     key: 'S', icon: '≋' },
  { id: 'plateau', label: 'Plateau',    key: 'P', icon: '◳' },
  { id: 'zone',    label: 'Zone Paint', key: 'Z', icon: '▣' },
  { id: 'object',  label: 'Objects',    key: 'O', icon: '+' },
];

const ZONE_NAMES = ['Grass', 'Sand', 'Water', 'Gravel', 'Rocks'];

// ---------------------------------------------------------------------------
// Module-scope DOM refs
// ---------------------------------------------------------------------------

let _rail = null;
let _unsub = null;
let _keyHandler = null;

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

/**
 * Build and inject the tool rail into `container`.
 * Safe to call multiple times — cleans up first.
 *
 * @param {HTMLElement} container
 */
export function mountRail(container) {
  if (_rail) unmountRail(container);

  _rail = document.createElement('div');
  _rail.id = 'tool-rail';
  // Mark as UI panel so the interaction layer ignores clicks on it
  _rail.dataset.editorUi = '1';
  _rail.style.cssText = [
    'position:absolute',
    'left:8px',
    'top:50%',
    'transform:translateY(-50%)',
    'z-index:20',
    'display:flex',
    'flex-direction:column',
    'gap:4px',
    'background:rgba(14,17,22,0.94)',
    'border:1px solid #2a2f38',
    'border-radius:8px',
    'padding:8px 6px',
    'pointer-events:auto',
    'user-select:none',
    'min-width:64px',
  ].join(';');

  // ── Tool buttons ──────────────────────────────────────────────────────────
  const btnMap = {};
  for (const tool of TOOLS) {
    const btn = document.createElement('button');
    btn.dataset.editorUi = '1';
    btn.dataset.toolId = tool.id;
    btn.title = `${tool.label}  [${tool.key}]`;
    btn.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:2px',
      'background:transparent',
      'border:1px solid #2a2f38',
      'border-radius:5px',
      'color:#c9d1d9',
      'padding:6px 4px',
      'cursor:pointer',
      'font-size:18px',
      'line-height:1',
      'transition:background 0.1s, border-color 0.1s',
      'width:48px',
    ].join(';');

    const icon = document.createElement('span');
    icon.textContent = tool.icon;
    const label = document.createElement('span');
    label.style.cssText = 'font-size:9px;letter-spacing:0.5px;color:#6e7681;margin-top:1px;';
    label.textContent = tool.label.split(' ')[0].toUpperCase();

    btn.appendChild(icon);
    btn.appendChild(label);
    btn.addEventListener('click', () => {
      setState({ tool: tool.id });
    });
    btnMap[tool.id] = btn;
    _rail.appendChild(btn);
  }

  // ── Separator ─────────────────────────────────────────────────────────────
  const sep = document.createElement('hr');
  sep.style.cssText = 'border:none;border-top:1px solid #2a2f38;margin:4px 0;';
  _rail.appendChild(sep);

  // ── Brush radius slider ───────────────────────────────────────────────────
  const rGroup = _makeSliderGroup('RADIUS', 1, 20, 1, getState().brushRadius, v => {
    setState({ brushRadius: v });
  });
  rGroup.dataset.editorUi = '1';
  _rail.appendChild(rGroup);

  // ── Brush strength slider ─────────────────────────────────────────────────
  const sGroup = _makeSliderGroup('STRENGTH', 0.05, 1.0, 0.05, getState().brushStrength, v => {
    setState({ brushStrength: v });
  });
  sGroup.dataset.editorUi = '1';
  _rail.appendChild(sGroup);

  // ── Brush falloff slider (exponent: 1=cone, 2=dome, 4=hard stamp) ─────────
  const fGroup = _makeSliderGroup('FALLOFF', 0.5, 4.0, 0.1, getState().brushFalloff, v => {
    setState({ brushFalloff: v });
  });
  fGroup.dataset.editorUi = '1';
  _rail.appendChild(fGroup);

  // ── Plateau target height (metres) — Ctrl-click terrain to eyedrop ─────────
  const tWrap = document.createElement('div');
  tWrap.dataset.editorUi = '1';
  tWrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;margin-top:2px;';
  const tLabel = document.createElement('span');
  tLabel.style.cssText = 'font-size:9px;color:#6e7681;letter-spacing:0.5px;text-align:center;';
  tLabel.textContent = 'TGT H';
  tLabel.title = 'Plateau target height (m) — Ctrl-click the terrain to sample';
  const tInput = document.createElement('input');
  tInput.dataset.editorUi = '1';
  tInput.type = 'number';
  tInput.step = '0.5';
  tInput.value = String(getState().brushTargetHeight);
  tInput.style.cssText = [
    'background:#14171c',
    'color:#c9d1d9',
    'border:1px solid #2a2f38',
    'border-radius:4px',
    'font-size:10px',
    'padding:2px 2px',
    'width:100%',
    'text-align:center',
  ].join(';');
  tInput.addEventListener('input', () => {
    const v = Number(tInput.value);
    if (Number.isFinite(v)) setState({ brushTargetHeight: v });
  });
  tWrap.appendChild(tLabel);
  tWrap.appendChild(tInput);
  _rail.appendChild(tWrap);

  // ── Zone selector ─────────────────────────────────────────────────────────
  const zWrap = document.createElement('div');
  zWrap.dataset.editorUi = '1';
  zWrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;margin-top:2px;';
  const zLabel = document.createElement('span');
  zLabel.style.cssText = 'font-size:9px;color:#6e7681;letter-spacing:0.5px;text-align:center;';
  zLabel.textContent = 'ZONE';
  const zSel = document.createElement('select');
  zSel.dataset.editorUi = '1';
  zSel.style.cssText = [
    'background:#14171c',
    'color:#c9d1d9',
    'border:1px solid #2a2f38',
    'border-radius:4px',
    'font-size:10px',
    'padding:2px 2px',
    'width:100%',
  ].join(';');
  ZONE_NAMES.forEach((name, i) => {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = name;
    zSel.appendChild(opt);
  });
  zSel.value = String(getState().zone);
  zSel.addEventListener('change', () => {
    setState({ zone: Number(zSel.value) });
  });
  zWrap.appendChild(zLabel);
  zWrap.appendChild(zSel);
  _rail.appendChild(zWrap);

  // ── Snap toggle ────────────────────────────────────────────────────────────
  const snapSep = document.createElement('hr');
  snapSep.style.cssText = 'border:none;border-top:1px solid #2a2f38;margin:4px 0;';
  _rail.appendChild(snapSep);

  const snapBtn = document.createElement('button');
  snapBtn.dataset.editorUi = '1';
  snapBtn.title = 'Snap to grid  [G]';
  snapBtn.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'justify-content:center',
    'gap:2px',
    'background:transparent',
    'border:1px solid #2a2f38',
    'border-radius:5px',
    'color:#c9d1d9',
    'padding:6px 4px',
    'cursor:pointer',
    'font-size:14px',
    'line-height:1',
    'transition:background 0.1s, border-color 0.1s',
    'width:48px',
  ].join(';');

  const snapIcon = document.createElement('span');
  snapIcon.textContent = '⊞';
  const snapLabel = document.createElement('span');
  snapLabel.style.cssText = 'font-size:9px;letter-spacing:0.5px;color:#6e7681;margin-top:1px;';
  snapLabel.textContent = 'SNAP';
  snapBtn.appendChild(snapIcon);
  snapBtn.appendChild(snapLabel);
  snapBtn.addEventListener('click', () => {
    setState({ snap: !getState().snap });
  });
  _rail.appendChild(snapBtn);

  // ── Sync rail to state changes ────────────────────────────────────────────
  _unsub = subscribe(state => {
    // Update tool button active styles
    for (const [id, btn] of Object.entries(btnMap)) {
      if (id === state.tool) {
        btn.style.background = '#19f0a5';
        btn.style.borderColor = '#19f0a5';
        btn.style.color = '#07140f';
        btn.querySelector('span:last-child').style.color = '#07140f';
      } else {
        btn.style.background = 'transparent';
        btn.style.borderColor = '#2a2f38';
        btn.style.color = '#c9d1d9';
        btn.querySelector('span:last-child').style.color = '#6e7681';
      }
    }
    // Update zone selector if changed externally
    if (String(state.zone) !== zSel.value) {
      zSel.value = String(state.zone);
    }
    // Reflect eyedropper-set target height (skip while the user is editing it)
    if (document.activeElement !== tInput && Number(tInput.value) !== state.brushTargetHeight) {
      tInput.value = String(state.brushTargetHeight);
    }
    // Reflect snap toggle state
    if (state.snap) {
      snapBtn.style.background = '#19f0a5';
      snapBtn.style.borderColor = '#19f0a5';
      snapBtn.style.color = '#07140f';
      snapLabel.style.color = '#07140f';
    } else {
      snapBtn.style.background = 'transparent';
      snapBtn.style.borderColor = '#2a2f38';
      snapBtn.style.color = '#c9d1d9';
      snapLabel.style.color = '#6e7681';
    }
  });

  // Trigger initial render
  const initState = getState();
  for (const [id, btn] of Object.entries(btnMap)) {
    if (id === initState.tool) {
      btn.style.background = '#19f0a5';
      btn.style.borderColor = '#19f0a5';
      btn.style.color = '#07140f';
      btn.querySelector('span:last-child').style.color = '#07140f';
    }
  }

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  _keyHandler = (e) => {
    // Skip if user is typing in an input/select/textarea
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    // Don't hijack browser/editor shortcuts (Ctrl+S save, etc.)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toUpperCase();
    // G toggles snap
    if (key === 'G') {
      setState({ snap: !getState().snap });
      e.stopPropagation();
      return;
    }
    const tool = TOOLS.find(t => t.key === key);
    if (tool) {
      setState({ tool: tool.id });
      e.stopPropagation();
    }
  };
  window.addEventListener('keydown', _keyHandler);

  container.appendChild(_rail);
}

/**
 * Remove the tool rail from `container`.
 * @param {HTMLElement} container
 */
export function unmountRail(container) {
  if (_unsub) { _unsub(); _unsub = null; }
  if (_keyHandler) { window.removeEventListener('keydown', _keyHandler); _keyHandler = null; }
  if (_rail && _rail.parentNode === container) {
    container.removeChild(_rail);
  }
  _rail = null;
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

function _makeSliderGroup(labelText, min, max, step, initial, onChange) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;';
  const lbl = document.createElement('span');
  lbl.style.cssText = 'font-size:9px;color:#6e7681;letter-spacing:0.5px;text-align:center;';
  lbl.textContent = labelText;
  const slider = document.createElement('input');
  slider.dataset.editorUi = '1';
  slider.type = 'range';
  slider.min = min;
  slider.max = max;
  slider.step = step;
  slider.value = initial;
  slider.style.cssText = 'width:100%;cursor:pointer;';
  slider.addEventListener('input', () => onChange(Number(slider.value)));
  wrap.appendChild(lbl);
  wrap.appendChild(slider);
  return wrap;
}
