// Live FC tuning panel (T key): edit the active drone's rates and PID gains
// mid-flight. Applies via set_drone_config, which preserves the drone state.

import {
  getTunes, getActiveIndex, saveNewTune, updateTune, renameTune, deleteTune,
  setActiveIndex, applyTuneToConfig,
} from './tune-store.js';
import { flashBanner } from './status-banner.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';
import { RATE_CURVES as CURVE_KEYS, sampleCurve, maxRateDegS, targetRateDegS } from './rate-curve.js';
import { listJsonDrones, getJsonDrone, getJsonDroneName } from './drone-library.js';
import {
  computeFcDiff, renderDiffTable,
  RATE_FIELDS_DIFF, PID_FIELDS_DIFF,
} from './tuning-diff.js';
import { builtinTunes, BUILTIN_PREFIX, isBuiltinValue, builtinIndex } from './builtin-tunes.js';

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
// Q6 rate-curve graph: per-axis trace colours + canvas dimensions (CSS px;
// the canvas backing store is DPR-scaled in drawRateGraph).
const AXIS_COLORS = { roll: '#ff5252', pitch: '#4caf50', yaw: '#42a5f5' };
const RATE_GRAPH_W = 300;
const RATE_GRAPH_H = 140;

// Quick 1-click rate presets (Actual & Classic Betaflight raw integers).
export const RATE_PRESETS = Object.freeze([
  Object.freeze({
    id: 'freestyle',
    label: 'Freestyle',
    curve: 'actual',
    roll:  { rc_rate: 7, rc_expo: 55, super_rate: 72 },
    pitch: { rc_rate: 7, rc_expo: 55, super_rate: 72 },
    yaw:   { rc_rate: 7, rc_expo: 45, super_rate: 60 },
  }),
  Object.freeze({
    id: 'race',
    label: 'Race',
    curve: 'actual',
    roll:  { rc_rate: 12, rc_expo: 25, super_rate: 56 },
    pitch: { rc_rate: 12, rc_expo: 25, super_rate: 56 },
    yaw:   { rc_rate: 10, rc_expo: 20, super_rate: 48 },
  }),
  Object.freeze({
    id: 'cine',
    label: 'Cine / Whoop',
    curve: 'actual',
    roll:  { rc_rate: 5, rc_expo: 60, super_rate: 38 },
    pitch: { rc_rate: 5, rc_expo: 60, super_rate: 38 },
    yaw:   { rc_rate: 5, rc_expo: 55, super_rate: 34 },
  }),
  Object.freeze({
    id: 'bf-classic',
    label: 'BF Classic',
    curve: 'betaflight',
    roll:  { rc_rate: 100, rc_expo: 20, super_rate: 70 },
    pitch: { rc_rate: 100, rc_expo: 20, super_rate: 70 },
    yaw:   { rc_rate: 100, rc_expo: 15, super_rate: 65 },
  }),
]);

let _lastLiveCrosshairMs = 0;
let _lastStickSample = null;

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
// Active built-in tune index (0/1/2), or -1 when none.  Cleared when a user
// tune or "unsaved/live" is selected.  Distinct from tune-store's activeIndex
// because built-ins are ephemeral (not persisted to localStorage).
let activeBuiltinIndex = -1;

export function toggleTuningPanel(getConfig, applyConfig) {
  visible = !visible;
  lastGetConfig = getConfig;
  lastApplyConfig = applyConfig;
  if (!visible) {
    closeWindow('tuning-panel');
    activeBuiltinIndex = -1;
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

  // Built-in tunes are derived from the SHIPPED (stock) config so they always
  // reflect the drone's known-good baseline, not any in-progress edits.
  const stockFcForBuiltins = _getStockFc(droneName);
  const builtins = stockFcForBuiltins ? builtinTunes(stockFcForBuiltins) : [];

  // Determine which option is currently "selected" in the dropdown.
  // activeBuiltinIndex takes precedence when a built-in is selected; otherwise
  // defer to the tune-store's activeIndex.
  const isBuiltinSelected = activeBuiltinIndex >= 0 && activeBuiltinIndex < builtins.length;
  const isUserSelected    = !isBuiltinSelected && activeIdx !== -1;

  // Mutation buttons are disabled when no user tune is active OR a built-in is
  // selected (built-ins are read-only).
  const mutDisabled = isBuiltinSelected || activeIdx === -1;

  html += '<div class="panel-section"><div class="panel-section-title">TUNES <span class="tuning-hint">(J to cycle)</span></div>';
  html += '<div class="config-row">';
  html += '<select id="tune-select" class="tuning-input" style="flex:1">';
  // "— unsaved / live —" is selected when neither a builtin nor a user tune is active.
  html += `<option value="-1"${!isBuiltinSelected && !isUserSelected ? ' selected' : ''}>— unsaved / live —</option>`;
  // Built-in tunes (read-only, prefixed with ★) come first.
  builtins.forEach((t, i) => {
    const val = `${BUILTIN_PREFIX}${i}`;
    const sel = isBuiltinSelected && activeBuiltinIndex === i ? ' selected' : '';
    html += `<option value="${val}"${sel}>${escapeHtml(t.name)}</option>`;
  });
  // User-saved tunes follow.
  tunes.forEach((t, i) => {
    html += `<option value="${i}"${isUserSelected && i === activeIdx ? ' selected' : ''}>${escapeHtml(t.name)}</option>`;
  });
  html += '</select></div>';
  html += '<div class="config-row">';
  html += '<button id="tune-saveas" class="tuning-btn">Save as…</button> ';
  html += '<button id="tune-update" class="tuning-btn"' + (mutDisabled ? ' disabled' : '') + '>Update</button> ';
  html += '<button id="tune-rename" class="tuning-btn"' + (mutDisabled ? ' disabled' : '') + '>Rename</button> ';
  html += '<button id="tune-delete" class="tuning-btn"' + (mutDisabled ? ' disabled' : '') + '>Delete</button>';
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
    // Q5: the dropdown selects the curve TYPE; the table below shows the raw
    // Betaflight integers (rcRate/expo/rate), whose *meaning* changes per curve.
    // Switching curves doesn't move the numbers — it re-interprets them, which
    // the graph below visualises. Note this so it doesn't read as "broken".
    if (group === 'rates') {
      html += '<div class="preset-actions" style="margin:4px 0 6px;">';
      for (const rp of RATE_PRESETS) {
        html += `<button type="button" class="preset-btn tune-rate-preset" data-rate-preset="${rp.id}">${rp.label}</button>`;
      }
      html += '</div>';
      html += '<div class="tuning-hint" style="margin:2px 0 4px;font-size:10.5px;opacity:0.75;">'
        + 'Raw Betaflight integers — reinterpreted per curve. Switching the curve '
        + 'reshapes the graph below, not these numbers.</div>';
    }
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

  // Q6: rate-curve graph — stick deflection x∈[-1,1] vs target rate (deg/s) for
  // roll/pitch/yaw. Drawn to a raw DPR-scaled canvas (no charting lib). It
  // re-renders on every render() pass, so editing a rate field or switching the
  // curve dropdown (both of which re-render) updates it live.
  html += '<div class="panel-section"><div class="panel-section-title">RATE CURVE</div>';
  html += '<div class="config-row" style="gap:10px;font-size:11px;justify-content:space-between;">';
  html += '<div>'
    + '<span style="color:' + AXIS_COLORS.roll + '">— roll</span> '
    + '<span style="color:' + AXIS_COLORS.pitch + '">— pitch</span> '
    + '<span style="color:' + AXIS_COLORS.yaw + '">— yaw</span>'
    + '</div>';
  html += '<span id="tuning-rate-live" style="font-family:var(--ui-font-mono,monospace);font-size:10px;color:#94a3b8;"></span>';
  html += '</div>';
  html += `<canvas id="tuning-rate-graph" width="${RATE_GRAPH_W}" height="${RATE_GRAPH_H}" `
    + `style="width:${RATE_GRAPH_W}px;height:${RATE_GRAPH_H}px;display:block;"></canvas>`;
  html += '</div>';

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
  //   (ESC-side; see docs/dev/betaflight-alignment.md C3 note — differs from BF thr_mid/thr_expo).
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
  html += '<button id="tuning-revert" class="tuning-btn">Reload</button> ';
  html += '<button id="tuning-reset-stock" class="tuning-btn">Reset to stock</button>';
  html += '<span id="tuning-status" class="tuning-status"></span>';
  html += '</div>';

  // CURRENT vs STOCK diff readout: shows per-axis rate and PID deltas so the
  // pilot can see at a glance how far their tune has drifted from stock.
  // Stock is obtained from the bundled drone-library JSON matched by drone name.
  // Limitation: custom / imported drones that don't appear in the library will
  // show "No stock config found for this drone." instead of a diff table.
  const stockFc = _getStockFc(config.name);
  html += '<div class="panel-section"><div class="panel-section-title">CURRENT vs STOCK</div>';
  if (!stockFc) {
    html += '<div class="tuning-hint" style="font-size:11px;opacity:0.7;">No stock config found for this drone.</div>';
  } else {
    const diffResult = computeFcDiff(fc, stockFc);
    if (!diffResult.anyDiff) {
      html += '<div class="tuning-hint" style="font-size:11px;color:#00ff88;">All values match stock.</div>';
    } else {
      html += '<div class="tuning-hint" style="font-size:11px;opacity:0.7;margin-bottom:4px;">Showing applied values. Hit Apply first to update.</div>';
      html += '<div style="font-size:11px;font-weight:bold;margin:3px 0 1px;">Rates</div>';
      html += renderDiffTable('rates', diffResult.rates, RATE_FIELDS_DIFF, ['RC Rate', 'Expo', 'Rate']);
      html += '<div style="font-size:11px;font-weight:bold;margin:5px 0 1px;">PIDs</div>';
      html += renderDiffTable('pid', diffResult.pid, PID_FIELDS_DIFF, ['P', 'I', 'D', 'FF']);
    }
  }
  html += '</div>';

  panelEl.innerHTML = html;

  // Q6: draw the rate-curve graph from the freshly-read config (post-innerHTML
  // so the canvas exists). Reads the live rate fields so it always matches what
  // the table shows / what was just applied.
  drawRateGraph(fc);

  // --- TUNES handlers ---
  // Selecting a tune (built-in or user) applies its rates+pid to the live
  // config (the wasm round-trip preserves in-flight state), then re-renders.
  panelEl.querySelector('#tune-select').addEventListener('change', (e) => {
    const val = e.target.value;

    if (val === '-1') {
      // "— unsaved / live —": clear both active selections.
      activeBuiltinIndex = -1;
      setActiveIndex(droneName, -1);
      render(getConfig, applyConfig);
      return;
    }

    if (isBuiltinValue(val)) {
      // Built-in tune selected (read-only apply; do not touch tune-store).
      const bi = builtinIndex(val);
      const stockFc = _getStockFc(droneName);
      const tunes = stockFc ? builtinTunes(stockFc) : [];
      const tune = tunes[bi];
      if (!tune) { render(getConfig, applyConfig); return; }
      try {
        applyConfig(applyTuneToConfig(getConfig(), tune));
        activeBuiltinIndex = bi;
        setActiveIndex(droneName, -1); // deactivate any user tune
        flashBanner('tune', `Tune: ${tune.name}`);
      } catch (err) {
        console.error('Failed to apply built-in tune:', err);
      }
      render(getConfig, applyConfig);
      return;
    }

    // User tune selected.
    const idx = parseInt(val, 10);
    if (Number.isNaN(idx)) { render(getConfig, applyConfig); return; }
    const tune = getTunes(droneName)[idx];
    if (!tune) { render(getConfig, applyConfig); return; }
    try {
      applyConfig(applyTuneToConfig(getConfig(), tune));
      activeBuiltinIndex = -1; // deactivate any built-in selection
      setActiveIndex(droneName, idx);
      flashBanner('tune', `Tune: ${tune.name}`);
    } catch (err) {
      console.error('Failed to apply tune:', err);
    }
    render(getConfig, applyConfig);
  });

  // Quick 1-click Rate Presets (Freestyle / Race / Cine / BF Classic)
  const presetBtns = panelEl.querySelectorAll ? panelEl.querySelectorAll('.tune-rate-preset') : [];
  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const rp = RATE_PRESETS.find((p) => p.id === btn.dataset.ratePreset);
      if (!rp) return;
      const next = structuredClone(getConfig());
      for (const axis of AXES) {
        next.fc.rates[axis].curve = rp.curve;
        next.fc.rates[axis].rc_rate = rp[axis].rc_rate;
        next.fc.rates[axis].rc_expo = rp[axis].rc_expo;
        next.fc.rates[axis].super_rate = rp[axis].super_rate;
      }
      try {
        applyConfig(next);
        flashBanner('tune', `Rates: ${rp.label}`);
      } catch (err) {
        console.error('Failed to apply rate preset:', err);
      }
      render(getConfig, applyConfig);
    });
  });

  panelEl.querySelector('#tune-saveas').addEventListener('click', () => {
    const name = window.prompt('Name this tune:', `Tune ${getTunes(droneName).length + 1}`);
    if (name === null) return; // cancelled
    saveNewTune(droneName, name, getConfig().fc);
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tune-update').addEventListener('click', () => {
    // Guard: built-ins are read-only.
    if (activeBuiltinIndex >= 0) return;
    const idx = getActiveIndex(droneName);
    if (idx === -1) return;
    if (updateTune(droneName, idx, getConfig().fc)) {
      flashBanner('tune', `Updated: ${getTunes(droneName)[idx].name}`);
    }
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tune-rename').addEventListener('click', () => {
    // Guard: built-ins are read-only.
    if (activeBuiltinIndex >= 0) return;
    const idx = getActiveIndex(droneName);
    if (idx === -1) return;
    const name = window.prompt('Rename tune:', getTunes(droneName)[idx].name);
    if (name === null) return;
    renameTune(droneName, idx, name);
    render(getConfig, applyConfig);
  });

  panelEl.querySelector('#tune-delete').addEventListener('click', () => {
    // Guard: built-ins are read-only.
    if (activeBuiltinIndex >= 0) return;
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

  // Q6: live graph update while editing rate fields. Redraw (not re-render) so
  // the input keeps focus. The curve dropdown's own change handler re-renders.
  for (const axis of AXES) {
    for (const [key] of RATE_FIELDS) {
      const el = panelEl.querySelector(`#${CSS.escape(fieldId('rates', axis, key))}`);
      if (el) el.addEventListener('input', () => drawRateGraph(getConfig().fc));
    }
  }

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

  panelEl.querySelector('#tuning-reset-stock').addEventListener('click', () => {
    const cfg = getConfig();
    const stockFc = _getStockFc(cfg.name);
    const status = panelEl.querySelector('#tuning-status');
    if (!stockFc) {
      if (status) {
        status.textContent = 'no stock config';
        status.style.color = '#ff4444';
      }
      return;
    }
    // Deep-clone the live config, then overwrite rates and pid with stock values.
    // Preserves all other config fields (frame, motors, esc, fc scalars, etc.).
    const next = structuredClone(cfg);
    if (stockFc.rates) next.fc.rates = structuredClone(stockFc.rates);
    if (stockFc.pid)   next.fc.pid   = structuredClone(stockFc.pid);
    try {
      applyConfig(next);
      if (status) {
        status.textContent = 'reset to stock';
        status.style.color = '#00ff88';
      }
      flashBanner('tune', 'Reset to stock rates+PIDs');
    } catch (err) {
      console.error('Failed to reset to stock:', err);
      if (status) {
        status.textContent = 'reset failed (see console)';
        status.style.color = '#ff4444';
      }
    }
    render(getConfig, applyConfig);
  });
}

// Look up the stock fc object for a drone by matching its name against the
// bundled drone-library JSONs. Returns the fc sub-object, or null when the
// drone name is not found (custom / imported drones won't have an entry).
function _getStockFc(droneName) {
  if (!droneName) return null;
  for (const key of listJsonDrones()) {
    if (getJsonDroneName(key) === droneName) {
      return getJsonDrone(key)?.fc || null;
    }
  }
  return null;
}

// Read the live rate fields straight off the DOM inputs so the graph can update
// as the user types, before Apply writes them back to the config. Falls back to
// the config value when an input is missing/blank. Returns a per-axis cfg shaped
// for rate-curve.js: { curve, rc_rate, rc_expo, super_rate, quick_rates_rc_expo }.
function readRateCfgFromInputs(fc) {
  const curveEl = panelEl && panelEl.querySelector('#tuning-rate-curve');
  const curve = curveEl && CURVE_KEYS.includes(curveEl.value)
    ? curveEl.value
    : (fc.rates && fc.rates.roll ? fc.rates.roll.curve : 'actual');
  const out = {};
  for (const axis of AXES) {
    const src = (fc.rates && fc.rates[axis]) || {};
    const read = (key) => {
      const el = panelEl && panelEl.querySelector(`#${CSS.escape(fieldId('rates', axis, key))}`);
      const v = el ? parseFloat(el.value) : NaN;
      return Number.isFinite(v) ? v : src[key];
    };
    out[axis] = {
      curve,
      rc_rate: read('rc_rate'),
      rc_expo: read('rc_expo'),
      super_rate: read('super_rate'),
      quick_rates_rc_expo: src.quick_rates_rc_expo,
    };
  }
  return out;
}

// Live radio stick crosshair on the rate-curve graph (~20 Hz when Tuning is open).
export function updateTuningRateLive(sticks) {
  if (!visible || !panelEl || !lastGetConfig || !sticks) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - _lastLiveCrosshairMs < 50) return;
  _lastLiveCrosshairMs = now;
  _lastStickSample = {
    roll: Number(sticks.roll) || 0,
    pitch: Number(sticks.pitch) || 0,
    yaw: Number(sticks.yaw) || 0,
  };
  const cfg = lastGetConfig();
  if (cfg?.fc) drawRateGraph(cfg.fc, _lastStickSample);
}

// Q6: render the three rate curves to the DPR-scaled canvas. Pattern copied from
// telemetry-chart.js (DPR scale on a fresh context). No charting library.
function drawRateGraph(fc, liveSticks = _lastStickSample) {
  const canvas = panelEl && panelEl.querySelector('#tuning-rate-graph');
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const g = canvas.getContext('2d');
  if (!g) return;

  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== RATE_GRAPH_W * dpr) {
    canvas.width = RATE_GRAPH_W * dpr;
    canvas.height = RATE_GRAPH_H * dpr;
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, RATE_GRAPH_W, RATE_GRAPH_H);

  const cfgs = readRateCfgFromInputs(fc);

  // Y range = max |rate| across all axes (min 100 so a zeroed curve still
  // shows a sane scale). Symmetric about 0 since the curves are odd.
  let maxY = 100;
  for (const axis of AXES) maxY = Math.max(maxY, maxRateDegS(cfgs[axis]));

  const padL = 6;
  const padR = 6;
  const padT = 6;
  const padB = 14;
  const plotW = RATE_GRAPH_W - padL - padR;
  const plotH = RATE_GRAPH_H - padT - padB;
  const xToPx = (x) => padL + ((x + 1) / 2) * plotW;
  const yToPx = (y) => padT + (1 - (y + maxY) / (2 * maxY)) * plotH;

  // Axes / grid: zero lines for stick-center and rate-zero.
  g.strokeStyle = 'rgba(148,163,184,0.22)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(xToPx(0), padT);
  g.lineTo(xToPx(0), padT + plotH);
  g.moveTo(padL, yToPx(0));
  g.lineTo(padL + plotW, yToPx(0));
  g.stroke();

  // Labels: peak deg/s (top) and stick extents.
  g.fillStyle = 'rgba(148,163,184,0.75)';
  g.font = '10px monospace';
  g.fillText(`${Math.round(maxY)}°/s`, padL + 2, padT + 9);
  g.fillText('-1', padL, RATE_GRAPH_H - 3);
  g.fillText('+1', padL + plotW - 12, RATE_GRAPH_H - 3);

  for (const axis of AXES) {
    const pts = sampleCurve(cfgs[axis], 81);
    g.strokeStyle = AXIS_COLORS[axis];
    g.lineWidth = 1.6;
    g.beginPath();
    pts.forEach((p, i) => {
      const px = xToPx(p.x);
      const py = yToPx(p.y);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.stroke();
  }

  // Live stick crosshair markers + deg/s readout when radio/keyboard input is active
  if (liveSticks) {
    const readouts = [];
    for (const axis of AXES) {
      const x = Math.max(-1, Math.min(1, liveSticks[axis] || 0));
      const degS = targetRateDegS(cfgs[axis], x);
      const px = xToPx(x);
      const py = yToPx(degS);
      g.fillStyle = AXIS_COLORS[axis];
      g.beginPath();
      g.arc(px, py, 3.4, 0, Math.PI * 2);
      g.fill();
      readouts.push(`${axis[0].toUpperCase()}:${Math.round(degS)}`);
    }
    const liveEl = panelEl && panelEl.querySelector('#tuning-rate-live');
    if (liveEl) liveEl.textContent = `${readouts.join(' ')} °/s`;
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
