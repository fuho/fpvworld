// Live FC tuning panel (T key): edit the active drone's rates and PID gains
// mid-flight. Applies via set_drone_config, which preserves the drone state.

import {
  getTunes, getActiveIndex, saveNewTune, updateTune, renameTune, deleteTune,
  setActiveIndex, applyTuneToConfig,
} from './tune-store.js';
import { flashBanner } from './status-banner.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

const AXES = ['roll', 'pitch', 'yaw'];
const RATE_CURVES = ['betaflight', 'raceflight', 'kiss', 'actual', 'quick'];
const CURVE_LABELS = {
  betaflight: 'Betaflight', raceflight: 'Raceflight', kiss: 'KISS',
  actual: 'Actual', quick: 'QuickRates',
};
// Rates are the raw Betaflight integers (rcRates/rcExpo/rates, 0-255), same
// three fields for every curve type — the curve only changes how they're
// interpreted. Edited as integers (step 1) so values transfer 1:1 with a BF
// CLI diff / blackbox header. (Per-type display scaling is a future nicety.)
const RATE_FIELDS = [
  ['rc_rate', 'RC Rate', 1],
  ['rc_expo', 'Expo', 1],
  ['super_rate', 'Rate', 1],
];
// Betaflight-configurator units (P=45-style numbers).
const PID_FIELDS = [
  ['p', 'P', 1],
  ['i', 'I', 1],
  ['d', 'D', 1],
  ['ff', 'FF', 5],
];

// FC link / level-mode scalar knobs: [fc key, label, step, unit, min, max, default]
const FC_LINK_FIELDS = [
  ['rc_link_hz',     'RC link rate',    5,    'Hz',  20,  500, 150],
  ['level_strength', 'Angle P (level)', 0.5,  '',     0,   20,   5],
  ['angle_limit_deg','Angle limit',     1,    '°',   10,   80,  60],
];

// BF-parity feature knobs: TPA, anti-gravity, D-min.
// [fc key, label, step, unit, min, max, default]
const BF_FEATURE_FIELDS = [
  // TPA
  ['tpa_rate',        'TPA rate',        0.05, '',    0,    1,    0],
  ['tpa_breakpoint',  'TPA breakpoint',  0.05, '',    0,  0.99,  0.25],
  // Anti-gravity
  ['anti_gravity_gain','AG gain',         5,   '',    0,  250,   0],
  // D-min (expressed as fraction of configured D)
  ['d_min_roll',      'D-min roll',       0.05,'',    0,    1,   0],
  ['d_min_pitch',     'D-min pitch',      0.05,'',    0,    1,   0],
  ['d_min_gyro_gain', 'D-min gyro gain', 1,    '',    0,  200,  37],
  ['d_min_advance',   'D-min advance',   1,    '',    0,  200,  20],
];

// ESC knobs: throttle_curve (expo map) and braking (active braking strength).
// These live on config.esc, not config.fc.
// [esc key, label, step, unit, min, max, default, description]
const ESC_FIELDS = [
  // throttle_curve: exponent for collective throttle expo map.
  // 1.0 = linear (no curve), >1 = gentler low-end (more resolution at hover),
  // <1 = aggressive (more top-end punch). Applies before the mixer.
  ['throttle_curve', 'Thr curve', 0.05, '', 0.5, 3.0, 1.0],
  // braking: 0 = coast (motor spins down via inertia only),
  // 1 = hard brake (ESC actively pulls duty below slewed trajectory on chop).
  ['braking',        'Braking',   0.1,  '', 0.0, 1.0, 0.0],
];

let panelEl = null;
let visible = false;
let lastGetConfig = null;
let lastApplyConfig = null;

export function toggleTuningPanel(getConfig, applyConfig) {
  visible = !visible;
  lastGetConfig = getConfig;
  lastApplyConfig = applyConfig;
  if (!visible) {
    closeWindow('tuning-panel');
    return;
  }
  if (!panelEl) {
    panelEl = document.createElement('div');
    panelEl.id = 'tuning-panel';
    document.getElementById('right-stack').appendChild(panelEl);
    registerWindow(panelEl, {
      id: 'tuning-panel', title: 'Tuning', defaultSize: { width: 340 },
      persistOpen: true,
      onClose: () => { visible = false; },
    });
  }
  render(getConfig, applyConfig);
  openWindow('tuning-panel');
}

/// Re-render with current values (e.g. after switching the active drone).
export function refreshTuningPanel() {
  if (visible && panelEl && lastGetConfig) {
    render(lastGetConfig, lastApplyConfig);
  }
}

export function isTuningPanelVisible() {
  return visible;
}

function fieldId(group, axis, key) {
  return `tune-${group}-${axis}-${key}`;
}

function render(getConfig, applyConfig) {
  const config = getConfig();
  const fc = config.fc;

  let html = `<div class="panel-header">FC Tuning — ${escapeHtml(config.name)}</div>`;

  // TUNES section: named PID+rates snapshots, swappable in flight. The store
  // is keyed by drone name; tunes persist and travel with the config export.
  const droneName = config.name;
  const tunes = getTunes(droneName);
  const activeIdx = getActiveIndex(droneName);
  html += '<div class="panel-section"><div class="panel-section-title">TUNES <span class="tuning-hint">(J to cycle)</span></div>';
  html += '<div class="config-row">';
  html += '<select id="tune-select" class="tuning-input" style="flex:1">';
  html += `<option value="-1"${activeIdx === -1 ? ' selected' : ''}>— unsaved / live —</option>`;
  tunes.forEach((t, i) => {
    html += `<option value="${i}"${i === activeIdx ? ' selected' : ''}>${escapeHtml(t.name)}</option>`;
  });
  html += '</select></div>';
  html += '<div class="config-row">';
  html += '<button id="tune-saveas" class="tuning-btn">Save as…</button> ';
  html += '<button id="tune-update" class="tuning-btn"' + (activeIdx === -1 ? ' disabled' : '') + '>Update</button> ';
  html += '<button id="tune-rename" class="tuning-btn"' + (activeIdx === -1 ? ' disabled' : '') + '>Rename</button> ';
  html += '<button id="tune-delete" class="tuning-btn"' + (activeIdx === -1 ? ' disabled' : '') + '>Delete</button>';
  html += '</div></div>';

  // BF rates_type applies to all axes; read it off roll.
  const curve = RATE_CURVES.includes(fc.rates.roll.curve) ? fc.rates.roll.curve : 'actual';

  for (const [group, fields, source] of [
    ['rates', RATE_FIELDS, fc.rates],
    ['pid', PID_FIELDS, fc.pid],
  ]) {
    html += `<div class="panel-section"><div class="panel-section-title">${group.toUpperCase()}`;
    if (group === 'rates') {
      const options = RATE_CURVES.map(c =>
        `<option value="${c}"${c === curve ? ' selected' : ''}>${CURVE_LABELS[c]}</option>`).join('');
      html += ` <select id="tuning-rate-curve" class="tuning-input">${options}</select>`;
    }
    html += '</div>';
    html += '<table class="tuning-table"><tr><th></th>';
    for (const [, label] of fields) html += `<th>${label}</th>`;
    html += '</tr>';
    for (const axis of AXES) {
      html += `<tr><td class="tuning-axis">${axis}</td>`;
      for (const [key, , step] of fields) {
        const val = source[axis][key];
        html += `<td><input type="number" class="tuning-input" id="${fieldId(group, axis, key)}" value="${val}" step="${step}"></td>`;
      }
      html += '</tr>';
    }
    html += '</table></div>';
  }

  // FC LINK / LEVEL-MODE section: scalar knobs on fc.* fields.
  html += '<div class="panel-section"><div class="panel-section-title">FC LINK &amp; LEVEL</div>';
  for (const [key, label, step, unit, min, max, dflt] of FC_LINK_FIELDS) {
    // Read the value defensively: if the loaded wasm config predates the
    // field, fall back to the spec default so the row still renders.
    const val = (fc[key] !== undefined && fc[key] !== null) ? fc[key] : dflt;
    html += `<div class="config-row">`;
    html += `<span class="config-label">${label}</span>`;
    html += `<input type="number" class="tuning-input" id="tune-fc-${key}" value="${val}" step="${step}" min="${min}" max="${max}">`;
    html += `<span class="config-unit">${unit}</span>`;
    html += `</div>`;
  }
  html += '</div>';

  // BF FEATURES section: TPA, anti-gravity, D-min.
  html += '<div class="panel-section"><div class="panel-section-title">BF FEATURES</div>';
  for (const [key, label, step, unit, min, max, dflt] of BF_FEATURE_FIELDS) {
    const val = (fc[key] !== undefined && fc[key] !== null) ? fc[key] : dflt;
    html += `<div class="config-row">`;
    html += `<span class="config-label">${label}</span>`;
    html += `<input type="number" class="tuning-input" id="tune-fc-${key}" value="${val}" step="${step}" min="${min}" max="${max}">`;
    html += `<span class="config-unit">${unit}</span>`;
    html += `</div>`;
  }
  html += '</div>';

  // ESC section: throttle_curve and braking. Lives on config.esc.
  // throttle_curve: collective expo map applied before the mixer
  //   (ESC-side; see BETAFLIGHT_ALIGNMENT.md C3 note — differs from BF thr_mid/thr_expo).
  // braking: 0 = coast, 1 = hard brake on throttle chop.
  const esc = config.esc || {};
  html += '<div class="panel-section"><div class="panel-section-title">ESC</div>';
  for (const [key, label, step, unit, min, max, dflt] of ESC_FIELDS) {
    const val = (esc[key] !== undefined && esc[key] !== null) ? esc[key] : dflt;
    html += `<div class="config-row">`;
    html += `<span class="config-label">${label}</span>`;
    html += `<input type="number" class="tuning-input" id="tune-esc-${key}" value="${val}" step="${step}" min="${min}" max="${max}">`;
    html += `<span class="config-unit">${unit}</span>`;
    html += `</div>`;
  }
  html += '</div>';

  html += '<div class="panel-section">';
  html += '<button id="tuning-apply" class="tuning-btn">Apply</button> ';
  html += '<button id="tuning-revert" class="tuning-btn">Reload</button>';
  html += '<span id="tuning-status" class="tuning-status"></span>';
  html += '</div>';

  panelEl.innerHTML = html;

  // --- TUNES handlers ---
  // Selecting a saved tune applies its rates+pid to the live config (the wasm
  // round-trip preserves in-flight state), then re-renders so the grids match.
  panelEl.querySelector('#tune-select').addEventListener('change', (e) => {
    const idx = parseInt(e.target.value, 10);
    if (idx === -1) { setActiveIndex(droneName, -1); render(getConfig, applyConfig); return; }
    const tune = getTunes(droneName)[idx];
    if (!tune) { render(getConfig, applyConfig); return; }
    try {
      applyConfig(applyTuneToConfig(getConfig(), tune));
      setActiveIndex(droneName, idx);
      flashBanner('tune', `Tune: ${tune.name}`);
    } catch (err) {
      console.error('Failed to apply tune:', err);
    }
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tune-saveas').addEventListener('click', () => {
    const name = window.prompt('Name this tune:', `Tune ${getTunes(droneName).length + 1}`);
    if (name === null) return; // cancelled
    saveNewTune(droneName, name, getConfig().fc);
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tune-update').addEventListener('click', () => {
    const idx = getActiveIndex(droneName);
    if (idx === -1) return;
    if (updateTune(droneName, idx, getConfig().fc)) {
      flashBanner('tune', `Updated: ${getTunes(droneName)[idx].name}`);
    }
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tune-rename').addEventListener('click', () => {
    const idx = getActiveIndex(droneName);
    if (idx === -1) return;
    const name = window.prompt('Rename tune:', getTunes(droneName)[idx].name);
    if (name === null) return;
    renameTune(droneName, idx, name);
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tune-delete').addEventListener('click', () => {
    const idx = getActiveIndex(droneName);
    if (idx === -1) return;
    deleteTune(droneName, idx);
    render(getConfig, applyConfig);
  });

  // Switching the curve applies immediately so the field set re-renders.
  panelEl.querySelector('#tuning-rate-curve').addEventListener('change', (e) => {
    const fresh = getConfig();
    for (const axis of AXES) fresh.fc.rates[axis].curve = e.target.value;
    try {
      applyConfig(fresh);
    } catch (err) {
      console.error('Failed to switch rate curve:', err);
    }
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tuning-apply').addEventListener('click', () => {
    const fresh = getConfig();
    for (const [group, fields] of [['rates', RATE_FIELDS], ['pid', PID_FIELDS]]) {
      const target = group === 'rates' ? fresh.fc.rates : fresh.fc.pid;
      for (const axis of AXES) {
        for (const [key] of fields) {
          const el = panelEl.querySelector(`#${CSS.escape(fieldId(group, axis, key))}`);
          let v = parseFloat(el.value);
          if (!Number.isFinite(v)) continue;
          // Rates are raw BF integers (u8); round + clamp so the wasm
          // deserialize can't reject a fractional or out-of-range value.
          if (group === 'rates') v = Math.max(0, Math.min(255, Math.round(v)));
          target[axis][key] = v;
        }
      }
    }
    // Collect FC link / level-mode scalar knobs.
    for (const [key, , , , min, max] of FC_LINK_FIELDS) {
      const el = panelEl.querySelector(`#tune-fc-${key}`);
      if (!el) continue;
      let v = parseFloat(el.value);
      if (!Number.isFinite(v)) continue;
      v = Math.max(min, Math.min(max, v));
      fresh.fc[key] = v;
    }
    // Collect BF feature knobs.
    for (const [key, , , , min, max] of BF_FEATURE_FIELDS) {
      const el = panelEl.querySelector(`#tune-fc-${key}`);
      if (!el) continue;
      let v = parseFloat(el.value);
      if (!Number.isFinite(v)) continue;
      v = Math.max(min, Math.min(max, v));
      fresh.fc[key] = v;
    }
    // Collect ESC knobs (live on config.esc, not config.fc).
    if (!fresh.esc) fresh.esc = {};
    for (const [key, , , , min, max] of ESC_FIELDS) {
      const el = panelEl.querySelector(`#tune-esc-${key}`);
      if (!el) continue;
      let v = parseFloat(el.value);
      if (!Number.isFinite(v)) continue;
      v = Math.max(min, Math.min(max, v));
      fresh.esc[key] = v;
    }
    const status = panelEl.querySelector('#tuning-status');
    try {
      applyConfig(fresh);
      status.textContent = 'applied';
      status.style.color = '#00ff88';
    } catch (e) {
      console.error('Failed to apply tuning:', e);
      status.textContent = 'failed (see console)';
      status.style.color = '#ff4444';
    }
  });

  panelEl.querySelector('#tuning-revert').addEventListener('click', () => {
    render(getConfig, applyConfig);
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
