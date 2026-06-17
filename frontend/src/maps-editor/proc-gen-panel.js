/**
 * proc-gen-panel.js — Procedural Generation panel for the Map Editor sidebar.
 *
 * Exposes all knobs of proc-gen.js as editable controls and provides a
 * "Regenerate" button that runs applyProcGen and calls onDocChanged so the
 * terrain mesh and interaction layer both update live.
 *
 * Usage:
 *   mountProcGenPanel(container, getDoc, onDocChanged)
 *   refreshProcGenPanel()   — resets UI to defaults (call after New/Load)
 */

import { DEFAULT_PROC_PARAMS, applyProcGen } from './proc-gen.js';

// ---------------------------------------------------------------------------
// Inline styles — dark theme matching map-properties.js
// ---------------------------------------------------------------------------

const S = {
  section: 'margin-bottom:10px',
  sectionTitle: [
    'font-size:11px', 'color:#6e7681', 'text-transform:uppercase',
    'letter-spacing:1.5px', 'margin-bottom:6px', 'display:block',
  ].join(';'),
  label: 'font-size:10px;color:#6e7681;display:block;margin-bottom:2px',
  row: 'display:flex;align-items:center;gap:6px;margin-bottom:5px',
  // Number input — takes up remaining space
  numInput: [
    'flex:1', 'background:#1a1e25', 'color:#c9d1d9',
    'border:1px solid #2a2f38', 'border-radius:3px',
    'padding:3px 6px', 'font-size:12px', 'font-family:inherit',
    'box-sizing:border-box',
  ].join(';'),
  // Range slider fills the row
  range: 'flex:1;accent-color:#19f0a5;cursor:pointer',
  // Small value readout next to the slider
  readout: 'font-size:11px;color:#c9d1d9;width:36px;text-align:right',
  checkbox: 'accent-color:#19f0a5;cursor:pointer',
  checkLabel: 'font-size:12px;color:#c9d1d9;cursor:pointer',
  btn: [
    'width:100%', 'background:#1a1e25', 'color:#19f0a5',
    'border:1px solid #19f0a5', 'border-radius:3px',
    'padding:5px 8px', 'font-size:12px', 'font-family:inherit',
    'cursor:pointer', 'margin-top:6px', 'letter-spacing:0.5px',
  ].join(';'),
  btnHover: 'background:#19f0a5;color:#07140f',
};

// ---------------------------------------------------------------------------
// Module-level state
// ---------------------------------------------------------------------------

/** Live parameter values — kept in sync with the UI. */
let _params = { ...DEFAULT_PROC_PARAMS };

/** DOM input refs, keyed by param name. */
const _inputs = {};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Create a labeled slider row with a numeric readout.
 * Updates _params[key] and the readout on input.
 */
function makeSlider(labelText, key, min, max, step) {
  const wrapper = document.createElement('div');
  wrapper.style.cssText = S.section;

  const lbl = document.createElement('span');
  lbl.style.cssText = S.label;
  lbl.textContent = labelText;
  wrapper.appendChild(lbl);

  const row = document.createElement('div');
  row.style.cssText = S.row;

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min  = String(min);
  slider.max  = String(max);
  slider.step = String(step);
  slider.value = String(_params[key]);
  slider.style.cssText = S.range;

  const readout = document.createElement('span');
  readout.style.cssText = S.readout;
  readout.textContent = _params[key];

  slider.addEventListener('input', () => {
    const v = parseFloat(slider.value);
    _params[key] = v;
    readout.textContent = v % 1 === 0 ? String(v) : v.toFixed(3);
  });

  row.appendChild(slider);
  row.appendChild(readout);
  wrapper.appendChild(row);

  _inputs[key] = { slider, readout };
  return wrapper;
}

/**
 * Create a labeled number input row (used for seed — free text, wide range).
 */
function makeNumberInput(labelText, key, min, max, step) {
  const wrapper = document.createElement('div');
  wrapper.style.cssText = S.section;

  const lbl = document.createElement('label');
  lbl.style.cssText = S.label;
  lbl.textContent = labelText;

  const inp = document.createElement('input');
  inp.type  = 'number';
  inp.min   = String(min);
  inp.max   = String(max);
  inp.step  = String(step);
  inp.value = String(_params[key]);
  inp.style.cssText = S.numInput;
  inp.addEventListener('change', () => {
    const v = parseInt(inp.value, 10);
    if (!isNaN(v)) _params[key] = Math.max(min, Math.min(max, v));
    inp.value = String(_params[key]);
  });

  lbl.appendChild(inp);
  wrapper.appendChild(lbl);

  _inputs[key] = { inp };
  return wrapper;
}

/**
 * Create a labeled checkbox row.
 */
function makeCheckbox(labelText, key) {
  const wrapper = document.createElement('div');
  wrapper.style.cssText = S.row + ';margin-bottom:5px';

  const cb = document.createElement('input');
  cb.type    = 'checkbox';
  cb.checked = !!_params[key];
  cb.style.cssText = S.checkbox;
  cb.addEventListener('change', () => { _params[key] = cb.checked; });

  const lbl = document.createElement('label');
  lbl.style.cssText = S.checkLabel;
  lbl.textContent = labelText;
  lbl.prepend(cb);

  wrapper.appendChild(lbl);
  _inputs[key] = { cb };
  return wrapper;
}

// ---------------------------------------------------------------------------
// mountProcGenPanel
// ---------------------------------------------------------------------------

/**
 * Mount the Procedural Generation panel into `container`.
 *
 * @param {HTMLElement}  container      the #proc-gen div
 * @param {() => import('./map-doc.js').MapDoc} getDoc
 * @param {(doc: import('./map-doc.js').MapDoc, needsFullRebuild: boolean) => void} onDocChanged
 */
export function mountProcGenPanel(container, getDoc, onDocChanged) {
  if (!container) return;
  container.innerHTML = '';
  _params = { ...DEFAULT_PROC_PARAMS };

  // ── Seed ──────────────────────────────────────────────────────────────────
  container.appendChild(makeNumberInput('Seed', 'seed', 0, 65535, 1));

  // ── Frequency ─────────────────────────────────────────────────────────────
  container.appendChild(makeSlider('Frequency', 'frequency', 0.001, 0.02, 0.001));

  // ── Octaves ───────────────────────────────────────────────────────────────
  container.appendChild(makeSlider('Octaves', 'octaves', 1, 8, 1));

  // ── Persistence ───────────────────────────────────────────────────────────
  container.appendChild(makeSlider('Persistence', 'persistence', 0.1, 0.9, 0.05));

  // ── Lacunarity ────────────────────────────────────────────────────────────
  container.appendChild(makeSlider('Lacunarity', 'lacunarity', 1.5, 4.0, 0.1));

  // ── Amplitude ─────────────────────────────────────────────────────────────
  container.appendChild(makeSlider('Amplitude (m)', 'amplitude', 1, 80, 1));

  // ── Water Level ───────────────────────────────────────────────────────────
  container.appendChild(makeSlider('Water Level (m)', 'water_level_m', -5, 20, 0.5));

  // ── Checkboxes ────────────────────────────────────────────────────────────
  container.appendChild(makeCheckbox('Flatten beach', 'flatten_beach'));
  container.appendChild(makeCheckbox('Auto zones', 'zone_auto'));

  // ── Regenerate button ─────────────────────────────────────────────────────
  const btn = document.createElement('button');
  btn.style.cssText = S.btn;
  btn.textContent = '⟳ Regenerate';
  btn.addEventListener('mouseenter', () => { btn.style.cssText = S.btn + ';' + S.btnHover; });
  btn.addEventListener('mouseleave', () => { btn.style.cssText = S.btn; });
  btn.addEventListener('click', () => {
    const doc = getDoc();
    if (!doc) return;
    applyProcGen(doc, _params);
    onDocChanged(doc, true);
  });
  container.appendChild(btn);

  // ── Random Seed shortcut ──────────────────────────────────────────────────
  const randBtn = document.createElement('button');
  randBtn.style.cssText = S.btn + ';margin-top:3px;border-color:#f0a519;color:#f0a519';
  randBtn.textContent = '⚄ Random Seed';
  randBtn.addEventListener('mouseenter', () => {
    randBtn.style.cssText = S.btn + ';margin-top:3px;background:#f0a519;color:#07140f';
  });
  randBtn.addEventListener('mouseleave', () => {
    randBtn.style.cssText = S.btn + ';margin-top:3px;border-color:#f0a519;color:#f0a519';
  });
  randBtn.addEventListener('click', () => {
    const newSeed = Math.floor(Math.random() * 65536);
    _params.seed = newSeed;
    // Update seed input
    const seedRef = _inputs['seed'];
    if (seedRef?.inp) seedRef.inp.value = String(newSeed);
    // Immediately regenerate
    const doc = getDoc();
    if (!doc) return;
    applyProcGen(doc, _params);
    onDocChanged(doc, true);
  });
  container.appendChild(randBtn);
}

// ---------------------------------------------------------------------------
// refreshProcGenPanel — reset to defaults (call after New / Load)
// ---------------------------------------------------------------------------

/**
 * Reset all panel controls to DEFAULT_PROC_PARAMS values.
 * Call after New map or Load to ensure controls reflect a fresh state.
 */
export function refreshProcGenPanel() {
  _params = { ...DEFAULT_PROC_PARAMS };
  _syncUI();
}

// ---------------------------------------------------------------------------
// Internal: sync all input DOM elements to _params
// ---------------------------------------------------------------------------

function _syncUI() {
  for (const [key, val] of Object.entries(_params)) {
    const ref = _inputs[key];
    if (!ref) continue;
    if (ref.slider) {
      ref.slider.value = String(val);
      ref.readout.textContent = typeof val === 'number' && val % 1 !== 0
        ? val.toFixed(3)
        : String(val);
    }
    if (ref.inp) {
      ref.inp.value = String(val);
    }
    if (ref.cb) {
      ref.cb.checked = !!val;
    }
  }
}
