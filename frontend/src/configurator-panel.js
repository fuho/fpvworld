// Drone configurator panel (C key): edit the active drone's physical build —
// mass, frame, motors, props, battery — the way the tuning panel (T) edits
// the FC. Applies via set_drone_config, which preserves the drone state.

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

export function toggleConfiguratorPanel(getConfig, applyConfig) {
  visible = !visible;
  lastGetConfig = getConfig;
  lastApplyConfig = applyConfig;
  if (!visible) {
    if (panelEl) panelEl.style.display = 'none';
    return;
  }
  if (!panelEl) {
    panelEl = document.createElement('div');
    panelEl.id = 'config-panel';
    document.getElementById('right-stack').appendChild(panelEl);
  }
  render(getConfig, applyConfig);
  panelEl.style.display = 'block';
}

/// Re-render with current values (e.g. after switching the active drone).
export function refreshConfiguratorPanel() {
  if (visible && panelEl && lastGetConfig) {
    render(lastGetConfig, lastApplyConfig);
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

function render(getConfig, applyConfig) {
  const config = getConfig();

  let html = `<div class="panel-header">Configurator — ${escapeHtml(config.name)} <span class="tuning-hint">(C to close)</span></div>`;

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
      html += `<span class="config-unit">${unit}</span></div>`;
    }
    html += '</div>';
  }

  html += '<div class="panel-section">';
  html += '<button id="config-apply" class="tuning-btn">Apply</button> ';
  html += '<button id="config-revert" class="tuning-btn">Reload</button>';
  html += '<span id="config-status" class="tuning-status"></span>';
  html += '</div>';

  // Import/export: full DroneConfig JSONs, same schema as frontend/drones/.
  html += '<div class="panel-section"><div class="panel-section-title">FILE</div>';
  html += '<button id="config-export" class="tuning-btn">Export JSON</button> ';
  html += '<button id="config-import" class="tuning-btn">Import JSON</button>';
  html += '<div id="config-file-status" class="tuning-hint"></div>';
  html += '</div>';

  panelEl.innerHTML = html;

  panelEl.querySelector('#config-apply').addEventListener('click', () => {
    const fresh = getConfig();
    const oldArm = fresh.frame.arm_length_m;

    for (const [, fields] of SECTIONS) {
      for (const [path, , , , options] of fields) {
        const el = panelEl.querySelector(`#${CSS.escape(fieldId(path))}`);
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

    // Motor positions were derived from the arm length; keep them on the
    // same angles when the arm is resized.
    const newArm = fresh.frame.arm_length_m;
    if (oldArm > 0 && Math.abs(newArm - oldArm) > 1e-12) {
      const scale = newArm / oldArm;
      for (const motor of fresh.motors) {
        motor.position[0] *= scale;
        motor.position[1] *= scale;
      }
    }

    const status = panelEl.querySelector('#config-status');
    try {
      applyConfig(fresh);
      status.textContent = 'applied';
      status.style.color = '#00ff88';
    } catch (e) {
      console.error('Failed to apply config:', e);
      status.textContent = 'failed (see console)';
      status.style.color = '#ff4444';
    }
  });

  panelEl.querySelector('#config-revert').addEventListener('click', () => {
    render(getConfig, applyConfig);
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
      try {
        // applyConfig round-trips through the Rust DroneConfig parser, the
        // authoritative validation; serde errors surface here.
        applyConfig(cfg);
      } catch (e) {
        fileStatus(`${file.name}: rejected by sim — ${e.message || e}`, false);
        return;
      }
      fileStatus(`imported ${file.name}`, true);
      render(getConfig, applyConfig); // reflect the new values in the fields
    });
    input.click();
  });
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
