// Drone configurator panel (C key): edit the active drone's physical build —
// mass, frame, motors, props, battery — the way the tuning panel (T) edits
// the FC. Applies via set_drone_config, which preserves the drone state.
// Edits auto-apply on change; each row's R button (and Reset All) returns to
// the config the drone spawned with (its baseline in drone-state.js).

import { exportTunes, importTunes } from './tune-store.js';
import { refreshTuningPanel } from './tuning-panel.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

// [path within config, label, step, unit, options?]. Motor fields apply to
// all motors. Rows with an options array render as a <select> (string value)
// instead of a number input.
const SECTIONS = [
  ['FRAME', [
    [['total_mass_g'], 'Mass', 1, 'g'],
    [['frame', 'wheelbase_m'], 'Wheelbase', 0.005, 'm'],
    [['frame', 'arm_length_m'], 'Arm length', 0.005, 'm'],
  ]],
  ['AERO', [
    [['drag_coefficient'], 'Drag Cd', 0.05, ''],
    [['cross_sectional_area'], 'Area', 0.001, 'm²'],
  ]],
  ['MOTORS (all 4)', [
    [['motors', 0, 'kv'], 'KV', 100, 'rpm/V'],
    [['motors', 0, 'max_thrust'], 'Max thrust', 0.05, 'N'],
    [['motors', 0, 'weight_g'], 'Weight', 0.5, 'g'],
    [['motors', 0, 'resistance_ohm'], 'Resistance', 0.01, 'Ω'],
    [['motors', 0, 'rotor_inertia_kg_m2'], 'Rotor inertia', 1e-8, 'kg·m²'],
    [['motors', 0, 'idle_current_a'], 'Idle current', 0.05, 'A'],
  ]],
  ['PROPS', [
    [['props', 'diameter_m'], 'Diameter', 0.005, 'm'],
  ]],
  ['BATTERY', [
    [['battery', 'cell_count'], 'Cells (S)', 1, ''],
    [['battery', 'capacity_mah'], 'Capacity', 50, 'mAh'],
    [['battery', 'c_rating'], 'C rating', 5, 'C'],
  ]],
  ['CAMERA', [
    [['camera', 'fov_deg'], 'FOV (diagonal)', 1, '°'],
    [['camera', 'angle_deg'], 'Tilt angle', 1, '°'],
    [['camera', 'format'], 'Format', 0, '', ['screen', '4:3', '16:9']],
  ]],
  ['SYSTEM', [
    [['avionics_power_w'], 'Avionics', 0.5, 'W'],
    [['fc', 'motor_idle'], 'Motor idle', 0.01, ''],
  ]],
];

const INT_FIELDS = new Set(['cell_count']);

let panelEl = null;
let visible = false;
let lastGetConfig = null;
let lastApplyConfig = null;
let lastGetBaseline = null;

export function toggleConfiguratorPanel(getConfig, applyConfig, getBaseline) {
  visible = !visible;
  lastGetConfig = getConfig;
  lastApplyConfig = applyConfig;
  lastGetBaseline = getBaseline;
  if (!visible) {
    closeWindow('config-panel');
    return;
  }
  if (!panelEl) {
    panelEl = document.createElement('div');
    panelEl.id = 'config-panel';
    document.getElementById('right-stack').appendChild(panelEl);
    registerWindow(panelEl, {
      id: 'config-panel', title: 'Configurator', defaultSize: { width: 250 },
      persistOpen: true,
      onClose: () => { visible = false; },
    });
  }
  render(getConfig, applyConfig, getBaseline);
  openWindow('config-panel');
}

/// Re-render with current values (e.g. after switching the active drone).
export function refreshConfiguratorPanel() {
  if (visible && panelEl && lastGetConfig) {
    render(lastGetConfig, lastApplyConfig, lastGetBaseline);
  }
}

function getPath(obj, path) {
  return path.reduce((o, k) => o[k], obj);
}

function setPath(obj, path, value) {
  const parent = path.slice(0, -1).reduce((o, k) => o[k], obj);
  parent[path[path.length - 1]] = value;
}

function fieldId(path) {
  return `cfg-${path.join('-')}`;
}

function render(getConfig, applyConfig, getBaseline) {
  const config = getConfig();

  let html = `<div class="panel-header">Configurator — ${escapeHtml(config.name)} <span class="tuning-hint">(edits apply live)</span></div>`;

  for (const [title, fields] of SECTIONS) {
    html += `<div class="panel-section"><div class="panel-section-title">${title}</div>`;
    for (const [path, label, step, unit, options] of fields) {
      const val = getPath(config, path);
      html += `<div class="config-row"><span class="config-label">${label}</span>`;
      if (options) {
        html += `<select class="tuning-input" id="${fieldId(path)}">`;
        for (const opt of options) {
          const sel = opt === val ? ' selected' : '';
          html += `<option value="${escapeHtml(opt)}"${sel}>${escapeHtml(opt)}</option>`;
        }
        html += '</select>';
      } else {
        html += `<input type="number" class="tuning-input" id="${fieldId(path)}" value="${val}" step="${step}">`;
      }
      html += `<span class="config-unit">${unit}</span>`;
      html += `<button class="config-row-reset" data-field="${fieldId(path)}" title="Reset to the drone's spawn value">R</button>`;
      html += '</div>';
    }
    html += '</div>';
  }

  // Derived stats, recomputed live from the input fields so the impact of an
  // edit shows even while a half-typed value hasn't been applied yet.
  html += '<div class="panel-section"><div class="panel-section-title">DERIVED STATS</div>';
  html += '<div id="config-stats"></div></div>';

  html += '<div class="panel-section">';
  html += '<button id="config-reset-all" class="tuning-btn">Reset All</button>';
  html += '<span id="config-status" class="tuning-status"></span>';
  html += '</div>';

  // Import/export: full DroneConfig JSONs, same schema as frontend/drones/.
  html += '<div class="panel-section"><div class="panel-section-title">FILE</div>';
  html += '<button id="config-export" class="tuning-btn">Export JSON</button> ';
  html += '<button id="config-import" class="tuning-btn">Import JSON</button>';
  html += '<div id="config-file-status" class="tuning-hint"></div>';
  html += '</div>';

  panelEl.innerHTML = html;

  // Overlay the panel's current field values onto a fresh config copy.
  // Shared by Apply and the live stats.
  function collectPanelValues(fresh) {
    for (const [, fields] of SECTIONS) {
      for (const [path, , , , options] of fields) {
        const el = panelEl.querySelector(`#${CSS.escape(fieldId(path))}`);
        if (!el) continue;
        if (options) {
          // Select rows carry string values (e.g. camera format) verbatim.
          setPath(fresh, path, el.value);
          continue;
        }
        let v = parseFloat(el.value);
        if (!Number.isFinite(v)) continue;
        const key = path[path.length - 1];
        if (INT_FIELDS.has(key)) v = Math.max(0, Math.round(v));
        if (path[0] === 'motors') {
          for (const motor of fresh.motors) motor[key] = v;
        } else {
          setPath(fresh, path, v);
        }
      }
    }
    return fresh;
  }

  const updateStats = () => {
    const el = panelEl.querySelector('#config-stats');
    if (el) el.innerHTML = renderStats(collectPanelValues(getConfig()));
  };
  updateStats();

  const setStatus = (msg, ok) => {
    const status = panelEl.querySelector('#config-status');
    status.textContent = msg;
    status.style.color = ok ? '#00ff88' : '#ff4444';
  };

  // Auto-apply the panel's current values, rescaling motor positions when
  // the arm length changed so the motors keep their angles.
  const applyEdits = () => {
    const fresh = collectPanelValues(getConfig());
    const oldArm = getConfig().frame.arm_length_m;
    const newArm = fresh.frame.arm_length_m;
    if (oldArm > 0 && Math.abs(newArm - oldArm) > 1e-12) {
      const scale = newArm / oldArm;
      for (const motor of fresh.motors) {
        motor.position[0] *= scale;
        motor.position[1] *= scale;
      }
    }
    try {
      applyConfig(fresh);
      setStatus('applied', true);
    } catch (e) {
      console.error('Failed to apply config:', e);
      setStatus('failed (see console)', false);
    }
  };

  // 'input' (every keystroke/spinner click) only refreshes the stats preview;
  // 'change' (Enter, blur, spinner, select) applies — half-typed numbers like
  // "0." parse to 0 and must not hit the sim.
  for (const input of panelEl.querySelectorAll('.tuning-input')) {
    input.addEventListener('input', updateStats);
    input.addEventListener('change', () => {
      applyEdits();
      updateStats();
    });
  }

  // Per-row R: put the baseline (spawn-time) value back into the field, then
  // run the normal auto-apply path.
  for (const btn of panelEl.querySelectorAll('.config-row-reset')) {
    btn.addEventListener('click', () => {
      const baseline = getBaseline && getBaseline();
      if (!baseline) return;
      for (const [, fields] of SECTIONS) {
        for (const [path, , , , options] of fields) {
          if (fieldId(path) !== btn.dataset.field) continue;
          const el = panelEl.querySelector(`#${CSS.escape(fieldId(path))}`);
          if (el) el.value = options ? getPath(baseline, path) : String(getPath(baseline, path));
        }
      }
      applyEdits();
      updateStats();
    });
  }

  panelEl.querySelector('#config-reset-all').addEventListener('click', () => {
    const baseline = getBaseline && getBaseline();
    if (!baseline) return;
    try {
      applyConfig(baseline);
    } catch (e) {
      console.error('Failed to reset config:', e);
      setStatus('reset failed (see console)', false);
      return;
    }
    render(getConfig, applyConfig, getBaseline); // reflect baseline in the fields
    setStatus('reset to spawn config', true);
  });

  const fileStatus = (msg, ok) => {
    const el = panelEl.querySelector('#config-file-status');
    el.textContent = msg;
    el.style.color = ok ? '#00ff88' : '#ff4444';
  };

  // Export the active drone's live config (as the sim sees it, not the
  // possibly-edited input fields) under a filename from the drone name.
  panelEl.querySelector('#config-export').addEventListener('click', () => {
    const cfg = getConfig();
    // Bundle the drone's saved tunes so they travel with the file. The Rust
    // parser ignores unknown fields, so re-importing this into the sim is safe.
    const tunes = exportTunes(cfg.name);
    if (tunes.tunes.length) cfg._tunes = tunes;
    const name = (cfg.name || 'drone').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }),
    );
    a.download = `${name || 'drone'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    fileStatus(`exported ${a.download}`, true);
  });

  panelEl.querySelector('#config-import').addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      let cfg;
      try {
        cfg = JSON.parse(await file.text());
      } catch (e) {
        fileStatus(`${file.name}: not valid JSON (${e.message})`, false);
        return;
      }
      const shapeError = validateDroneConfigShape(cfg);
      if (shapeError) {
        fileStatus(`${file.name}: ${shapeError}`, false);
        return;
      }
      // Pull any bundled tunes out before applying (the sim ignores _tunes,
      // but we want them in the tune store, keyed by the imported drone name).
      const bundledTunes = cfg._tunes;
      try {
        // applyConfig round-trips through the Rust DroneConfig parser, the
        // authoritative validation; serde errors surface here.
        applyConfig(cfg);
      } catch (e) {
        fileStatus(`${file.name}: rejected by sim — ${e.message || e}`, false);
        return;
      }
      if (bundledTunes) {
        importTunes(getConfig().name, bundledTunes);
        refreshTuningPanel();
      }
      fileStatus(`imported ${file.name}`, true);
      render(getConfig, applyConfig, getBaseline); // reflect the new values in the fields
    });
    input.click();
  });
}

// Derived performance stats from a config snapshot, mirroring the motor
// model in rust/src/motor.rs at its calibration point: duty -> omega ->
// thrust is quadratic, so hover duty = sqrt(1/TWR), and the steady hover
// current per motor follows omega = 0.85*duty*kv_rad*V, phase I =
// (duty*V - omega/kv_rad)/R = 0.15*duty*V/R, battery I = duty * phase I.
const GRAVITY = 9.81;
const CELL_NOMINAL_V = 3.7; // config::BATTERY_NOMINAL_VOLTAGE_PER_CELL

function computeStats(cfg) {
  const massKg = cfg.total_mass_g / 1000;
  const v = cfg.battery.cell_count * CELL_NOMINAL_V;
  const totalThrust = cfg.motors.reduce((s, m) => s + m.max_thrust, 0);
  const twr = totalThrust / (GRAVITY * massKg);
  const hoverDuty = twr > 1 ? Math.sqrt(1 / twr) : NaN;

  let hoverCurrent = NaN;
  if (Number.isFinite(hoverDuty) && v > 0) {
    hoverCurrent = cfg.avionics_power_w / v;
    for (const m of cfg.motors) {
      const phase = (0.15 * hoverDuty * v) / Math.max(m.resistance_ohm, 1e-6);
      hoverCurrent += hoverDuty * phase;
    }
  }
  const flightMin = hoverCurrent > 0
    ? (cfg.battery.capacity_mah / 1000 / hoverCurrent) * 60
    : NaN;
  const discArea = cfg.motors.length * Math.PI * (cfg.props.diameter_m / 2) ** 2;
  const discLoading = discArea > 0 ? massKg / discArea : NaN; // kg/m^2
  const packMaxA = (cfg.battery.c_rating * cfg.battery.capacity_mah) / 1000;
  return { twr, hoverDuty, hoverCurrent, flightMin, discLoading, packMaxA };
}

function renderStats(cfg) {
  const s = computeStats(cfg);
  const fmt = (x, digits, suffix) =>
    Number.isFinite(x) ? `${x.toFixed(digits)}${suffix}` : '—';
  const rows = [
    ['TWR', fmt(s.twr, 2, ' : 1'), s.twr < 1.5 ? 'TWR < 1.5 — barely hovers' : null],
    ['Hover throttle', fmt(s.hoverDuty * 100, 0, ' %'),
      !Number.isFinite(s.hoverDuty) ? 'cannot hover (TWR ≤ 1)'
        : s.hoverDuty > 0.6 ? 'hover above 60% throttle' : null],
    ['Hover current', fmt(s.hoverCurrent, 1, ' A'),
      s.packMaxA < 3 * s.hoverCurrent ? 'pack C·capacity < 3× hover draw' : null],
    ['Flight time', fmt(s.flightMin, 1, ' min'),
      s.flightMin < 2 ? 'under 2 min' : s.flightMin > 30 ? 'over 30 min — check params' : null],
    ['Disc loading', fmt(s.discLoading, 1, ' kg/m²'), null],
    ['Pack max draw', fmt(s.packMaxA, 0, ' A'), null],
  ];
  let html = '';
  for (const [label, value, warning] of rows) {
    const warn = warning ? ' style="color:#ff4444"' : '';
    html += `<div class="config-row"${warn}><span class="config-label">${label}</span>`
      + `<span class="config-unit">${value}${warning ? ` ⚠ ${escapeHtml(warning)}` : ''}</span></div>`;
  }
  return html;
}

// Cheap structural pre-check so obviously-wrong files get a pointed message
// before the Rust serde error (which can be terse). Returns null when OK.
function validateDroneConfigShape(cfg) {
  if (typeof cfg !== 'object' || cfg === null || Array.isArray(cfg)) {
    return 'expected a DroneConfig object';
  }
  for (const key of ['name', 'frame', 'motors', 'props', 'battery', 'esc',
    'total_mass_g', 'drag_coefficient', 'cross_sectional_area']) {
    if (!(key in cfg)) return `missing required field "${key}"`;
  }
  if (!Array.isArray(cfg.motors) || cfg.motors.length === 0) {
    return '"motors" must be a non-empty array';
  }
  for (const m of cfg.motors) {
    if (!Array.isArray(m.position) || m.position.length !== 3) {
      return 'motor "position" must be an [x, y, z] array';
    }
  }
  return null;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
