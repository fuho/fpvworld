import { copyRange, readAxis, SINGLE_AXES } from './radio-calibration.js';
import { flashBanner } from './status-banner.js';
import { registerWindow } from './window-chrome.js';
import {
  BUILTIN_CONTROLLER_PRESETS,
  THROTTLE_MODES,
  normalizeThrottleMode,
  defaultPresetForController,
  listPresets,
  getPreset,
  createCustomPreset,
  updateCustomPreset,
  renameCustomPreset,
  deleteCustomPreset,
} from './controller-presets.js';

export {
  BUILTIN_CONTROLLER_PRESETS,
  defaultPresetForController,
  listPresets,
  getPreset,
  createCustomPreset,
  updateCustomPreset,
  renameCustomPreset,
  deleteCustomPreset,
};

// Wrap #controller-panel in window chrome once it exists (idempotent).
function chromeControllerPanel(panel) {
  registerWindow(panel, {
    id: 'controller-panel', title: 'Controller', persistOpen: true, startOpen: false,
    defaultPos: { left: 10, bottom: 10 }, defaultSize: { width: 320, height: 420 },
  });
}

// Maps a button/axis role string to the action flag it sets in the actions
// object. Every discrete action the keyboard can fire (input.js KEY_MAP) is
// listed here, so any control can live on the radio instead.
export const ROLE_ACTIONS = {
  arm: 'toggleArm',
  reset: 'reset',
  fix: 'fix',
  turtleMode: 'toggleTurtleMode',
  switchCamera: 'switchCamera',
  pause: 'togglePause',
  flightMode: 'cycleFlightMode',
  airmode: 'toggleAirmode',
  godMode: 'toggleGodMode',
  masterMute: 'toggleMasterMute',
  audio: 'toggleAudio',
  blackbox: 'downloadBlackbox',
  prediction: 'cyclePrediction',
  hud: 'toggleHud',
  fpvFilter: 'cycleFpvFilter',
  tune: 'cycleTune',
  tuningPanel: 'toggleTuning',
  autotune: 'toggleAutotune',
  configurator: 'toggleConfigurator',
  droneManager: 'toggleDroneManager',
  sunPanel: 'toggleSunPanel',
  controllerPanel: 'toggleControllerPanel',
  fullscreen: 'toggleFullscreen',
  horizon: 'toggleHorizon',
  crosshair: 'toggleCrosshair',
  telemetryWindow: 'toggleTelemetry',
  flightDataWindow: 'toggleFlightData',
  debugViewWindow: 'toggleDebugView',
  statusWindow: 'toggleStatusWindow',
  powerGraph: 'togglePowerGraph',
  raceHud: 'toggleRaceHud',
  sticksWindow: 'toggleSticks',
  // --- Sprint features. Each is a mappable TX role; keyboard defaults live in
  // input.js KEY_MAP. weather (cycle), tutorial and help have no default key
  // (help opens on '?'); they're reachable via TX, the help overlay, or auto. ---
  osd: 'toggleOsd',
  minimap: 'toggleMinimap',
  courseViz: 'toggleCourseViz',
  ambientAudio: 'toggleAmbientAudio',
  windAudio: 'toggleWindAudio',
  audioMixer: 'toggleAudioMixer',
  cineCam: 'cycleCinePreset',
  screenshot: 'screenshot',
  recordClip: 'toggleClipRecording',
  ghostRecord: 'toggleGhostRecord',
  ghostPlay: 'toggleGhostPlay',
  raceReset: 'raceReset',
  quickRestartRace: 'quickRestartRace',
  rewindToGate: 'rewindToGate',
  weatherPanel: 'toggleWeatherPanel',
  weather: 'cycleWeather',
  blackboxViewer: 'toggleBlackboxViewer',
  settings: 'toggleSettings',
  gateEditor: 'toggleGateEditor',
  help: 'toggleHelp',
  tutorial: 'toggleTutorial',
  keymapView: 'toggleKeymapView',
  // --- Cinematic director + render quality -----------------------------------
  cineCapture: 'cineCapture',
  // --- View panels & modes ---------------------------------------------------
  photoMode: 'togglePhotoMode',
  renderQuality: 'toggleRenderQuality',
  cycleRenderPreset: 'cycleRenderPreset', // --- adaptive-perf: cycle Low→Med→High→Low
  stepResponseView: 'toggleStepResponseView',
  spectralView: 'toggleSpectralView',
  coursePicker: 'openCoursePicker',
  racingLine: 'toggleRacingLine',
  replayPanel: 'toggleReplayPanel',
  // --- Training mode ----------------------------------------------------------
  training: 'startTraining',
  stopTraining: 'stopTraining',
  startTraining0: 'startTraining0',
  startTraining1: 'startTraining1',
  startTraining2: 'startTraining2',
  startTraining3: 'startTraining3',
  startTraining4: 'startTraining4',
  startTraining5: 'startTraining5',
  startTraining6: 'startTraining6',
  playerProfile: 'togglePlayerProfile',
  campaign: 'toggleCampaign',
  selectDrone1: 'selectDrone0',
  selectDrone2: 'selectDrone1',
  selectDrone3: 'selectDrone2',
  selectDrone4: 'selectDrone3',
  selectDrone5: 'selectDrone4',
  selectDrone6: 'selectDrone5',
  selectDrone7: 'selectDrone6',
  selectDrone8: 'selectDrone7',
  selectDrone9: 'selectDrone8',
  cameraAnglePresetUp: 'cameraAnglePresetUp',
  cameraAnglePresetDown: 'cameraAnglePresetDown',
  featureFlags: 'toggleFeatureFlags',
};

// Axes additionally carry the analog flight/aux channels; every action role
// also works on an axis (2/3-position switches discretize to edges below).
export const AXIS_ROLES = ['none', 'throttle', 'yaw', 'pitch', 'roll', 'aux1', 'aux2', 'cameraAngle', ...Object.keys(ROLE_ACTIONS)];
export const BUTTON_ROLES = ['none', ...Object.keys(ROLE_ACTIONS)];
export const CAMERA_ANGLE_PRESETS = [-10, 0, 10, 20, 30, 40, 50];
const AXIS_BUTTON_THRESHOLD = 0.5;
// An aux axis counts as "live" once it reports any reading past this. The
// stale post-reload value is exactly 0, so any real deflection clears it; a
// genuinely centered switch sitting at 0 stays "unknown" (held at default)
// until it's moved, which is the accepted trade for never auto-forcing the
// wrong mode. See axisLive below.
const AXIS_LIVE_EPS = 1e-4;
const STORAGE_KEY_PREFIX = 'controller_mapping_';
const STICK_DEADZONE = 0.05;

// Deadzone with rescale so output still spans the full [-1, 1] range.
// Applied to rotation axes only -- never throttle.
export function applyDeadzone(v) {
  const a = Math.abs(v);
  if (a < STICK_DEADZONE) return 0;
  return Math.sign(v) * (a - STICK_DEADZONE) / (1 - STICK_DEADZONE);
}

export class ControllerMapping {
  constructor(controllerId, axisCount, buttonCount) {
    this.controllerId = controllerId;
    this.axisCount = axisCount;
    this.buttonCount = buttonCount;
    this.axes = Array.from({ length: axisCount }, () => ({ role: 'none', inverted: false }));
    this.buttons = Array.from({ length: buttonCount }, () => ({ role: 'none' }));
    this.previousButtons = Array.from({ length: buttonCount }, () => false);
    // Discretized switch positions (-1 / 0 / +1) from the previous poll.
    this.previousAxisButtons = Array.from({ length: axisCount }, () => 0);
    // Per-axis "liveness". After an AFK reload, Chrome's Gamepad API keeps
    // reporting 0 for any control the pilot hasn't physically moved yet (only
    // axes that change get refreshed), so a mode switch resting at Acro reads
    // as a stale 0 → Horizon until it's flipped. We treat an aux axis as
    // unknown until it deflects once, and hold the safe default meanwhile (see
    // getMappedInput + auxNeedsSync). Reset per ControllerMapping instance,
    // which is exactly the reload scope (a fresh bind builds a new instance).
    this.axisLive = Array.from({ length: axisCount }, () => false);
    // First getButtonActions poll only records switch positions (see below).
    this.axisButtonsPrimed = false;
    this.cameraAngle = 30;
    this.throttleMode = THROTTLE_MODES.FULL;
    this.activePresetId = null;
    this.load();
  }

  _applyData(data) {
    this.axes = Array.from({ length: this.axisCount }, () => ({ role: 'none', inverted: false }));
    this.buttons = Array.from({ length: this.buttonCount }, () => ({ role: 'none' }));
    if (data.axes && Array.isArray(data.axes)) {
      for (let i = 0; i < Math.min(data.axes.length, this.axisCount); i++) {
        this.axes[i] = {
          role: AXIS_ROLES.includes(data.axes[i]?.role) ? data.axes[i].role : 'none',
          inverted: !!data.axes[i]?.inverted,
          ...copyRange(data.axes[i]),
        };
      }
    }
    // Retain the former last-axis-wins behaviour when importing a legacy
    // file, but present a single unambiguous owner of each analogue role.
    const seen = new Set();
    for (let i = this.axes.length - 1; i >= 0; i--) {
      const { role } = this.axes[i];
      if (!SINGLE_AXES.includes(role)) continue;
      if (seen.has(role)) this.axes[i].role = 'none';
      seen.add(role);
    }
    if (data.buttons && Array.isArray(data.buttons)) {
      for (let i = 0; i < Math.min(data.buttons.length, this.buttonCount); i++) {
        this.buttons[i] = {
          role: BUTTON_ROLES.includes(data.buttons[i]?.role) ? data.buttons[i].role : 'none',
        };
      }
    }
    if (typeof data.cameraAngle === 'number' && Number.isFinite(data.cameraAngle)) {
      this.cameraAngle = Math.max(-10, Math.min(50, data.cameraAngle));
    }
    this.throttleMode = normalizeThrottleMode(data.throttleMode);
    // Reset liveness / edge priming so switching presets never fires stale
    // switches or forces Horizon/tilt from unmoved channels.
    this.axisLive = Array.from({ length: this.axisCount }, () => false);
    this.previousButtons = Array.from({ length: this.buttonCount }, () => false);
    this.previousAxisButtons = Array.from({ length: this.axisCount }, () => 0);
    this.axisButtonsPrimed = false;
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PREFIX + this.controllerId);
      if (!raw) {
        const def = defaultPresetForController(this.controllerId);
        if (def) {
          this._applyData(def);
          this.activePresetId = def.id;
        }
        return;
      }
      const data = JSON.parse(raw);
      this._applyData(data);
      this.activePresetId = typeof data.activePresetId === 'string' ? data.activePresetId : null;
    } catch (e) {
      console.warn('Failed to load controller mapping:', e);
    }
  }

  exportData() {
    return {
      axes: this.axes.map(a => ({ role: a.role, inverted: a.inverted, ...copyRange(a) })),
      buttons: this.buttons.map(b => ({ role: b.role })),
      cameraAngle: this.cameraAngle,
      throttleMode: this.throttleMode,
    };
  }

  setThrottleMode(mode) {
    this.throttleMode = normalizeThrottleMode(mode);
    this.onRemap?.();
    this.save();
  }

  getThrottleMode() {
    return this.throttleMode;
  }

  applyPreset(preset) {
    if (!preset) return false;
    this._applyData(preset);
    this.activePresetId = typeof preset.id === 'string' ? preset.id : null;
    this.onRemap?.();
    this.save();
    return true;
  }

  resetToDefault() {
    const def = defaultPresetForController(this.controllerId);
    if (def) {
      this._applyData(def);
      this.activePresetId = def.id;
    } else {
      this._applyData({ axes: [], buttons: [], cameraAngle: 30 });
      this.activePresetId = null;
    }
    this.save();
    return def;
  }

  clearAll() {
    this._applyData({ axes: [], buttons: [], cameraAngle: this.cameraAngle });
    this.activePresetId = null;
    this.save();
  }

  save() {
    try {
      const data = {
        ...this.exportData(),
        activePresetId: this.activePresetId,
      };
      localStorage.setItem(STORAGE_KEY_PREFIX + this.controllerId, JSON.stringify(data));
    } catch (e) {
      console.warn('Failed to save controller mapping:', e);
      // Otherwise the loss of mappings is silent. Same id => repeated failures
      // refresh one toast instead of stacking.
      flashBanner('mapping-save-failed', 'Controller mapping not saved (storage unavailable)');
    }
  }

  hasAxisRole(role) {
    return this.axes.some(a => a.role === role);
  }

  /// True when a mapped aux1/aux2 axis hasn't gone live yet — i.e. the
  /// stale-axis quirk may still be masking its real position, so the flight
  /// mode / airmode are being held at their defaults. The UI uses this to nudge
  /// the pilot to flip the switch once (see the arm handler).
  auxNeedsSync() {
    for (let i = 0; i < this.axisCount; i++) {
      const role = this.axes[i].role;
      if ((role === 'aux1' || role === 'aux2') && !this.axisLive[i]) return true;
    }
    return false;
  }

  setAxisRole(idx, role) {
    if (idx >= 0 && idx < this.axisCount) {
      if (SINGLE_AXES.includes(role)) {
        for (const axis of this.axes) if (axis.role === role) axis.role = 'none';
      }
      this.axes[idx].role = role;
      this.axisLive[idx] = false;
      this.axisButtonsPrimed = false;
      this.onRemap?.();
      this.save();
    }
  }

  setAxisInverted(idx, inverted) {
    if (idx >= 0 && idx < this.axisCount) {
      this.axes[idx].inverted = inverted;
      this.axisButtonsPrimed = false;
      this.save();
    }
  }

  setButtonRole(idx, role) {
    if (idx >= 0 && idx < this.buttonCount) {
      this.buttons[idx].role = role;
      this.axisButtonsPrimed = false;
      this.save();
    }
  }

  setCameraAngle(deg) {
    this.cameraAngle = Math.max(-10, Math.min(50, deg));
    this.save();
  }

  getCameraAngle() {
    return this.cameraAngle;
  }

  cameraAnglePresetUp() {
    const idx = CAMERA_ANGLE_PRESETS.indexOf(this.cameraAngle);
    if (idx === -1) {
      const next = CAMERA_ANGLE_PRESETS.find(a => a > this.cameraAngle);
      if (next !== undefined) this.setCameraAngle(next);
    } else if (idx < CAMERA_ANGLE_PRESETS.length - 1) {
      this.setCameraAngle(CAMERA_ANGLE_PRESETS[idx + 1]);
    }
  }

  cameraAnglePresetDown() {
    const idx = CAMERA_ANGLE_PRESETS.indexOf(this.cameraAngle);
    if (idx > 0) {
      this.setCameraAngle(CAMERA_ANGLE_PRESETS[idx - 1]);
    } else if (idx === -1) {
      const prev = [...CAMERA_ANGLE_PRESETS].reverse().find(a => a < this.cameraAngle);
      if (prev !== undefined) this.setCameraAngle(prev);
    }
  }

  getMappedInput(gamepad) {
    const input = {
      throttle: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
      aux1: 0,
      aux2: 0,
      cameraAngle: this.cameraAngle,
    };

    if (!gamepad) return input;

    for (let i = 0; i < this.axisCount; i++) {
      const { role } = this.axes[i];
      if (role === 'none') continue;
      const raw = gamepad.axes[i];
      const val = readAxis(this.axes[i], raw);
      // First non-zero reading means the pilot has moved this control, so the
      // API value is now real rather than a stale post-reload 0.
      if (!this.axisLive[i] && Math.abs(raw) > AXIS_LIVE_EPS) this.axisLive[i] = true;

      switch (role) {
        case 'throttle':
          if (this.throttleMode === THROTTLE_MODES.CENTERED) {
            // Spring-centered gaming stick: center (<=0.04) = 0% idle throttle,
            // pushing up (0.04..1) maps smoothly to 0..100%.
            input.throttle = val <= 0.04 ? 0 : Math.min(1, (val - 0.04) / 0.96);
          } else {
            input.throttle = (val + 1) / 2;
          }
          break;
        case 'yaw':
          input.yaw = applyDeadzone(val);
          break;
        case 'pitch':
          input.pitch = applyDeadzone(val);
          break;
        case 'roll':
          input.roll = applyDeadzone(val);
          break;
        case 'aux1':
          // Hold Acro (1.0, the unmapped default) until the switch is known
          // live, so a stale 0 can't silently force Horizon on first arm.
          input.aux1 = this.axisLive[i] ? val : 1.0;
          break;
        case 'aux2':
          input.aux2 = this.axisLive[i] ? val : 1.0; // airmode on until known
          break;
        case 'cameraAngle':
          // Wait until the dial reports a real reading so an unmixed channel
          // resting at 0 on a fresh EdgeTX model never overrides the default tilt.
          if (this.axisLive[i]) {
            this.cameraAngle = Math.round(-10 + ((val + 1) / 2) * 60);
          }
          input.cameraAngle = this.cameraAngle;
          break;
      }
    }

    return input;
  }

  getStickPositions(gamepad) {
    if (!gamepad) {
      return { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } };
    }

    let yawVal = 0, throttleVal = 0, rollVal = 0, pitchVal = 0;

    for (let i = 0; i < this.axisCount; i++) {
      const { role } = this.axes[i];
      const val = readAxis(this.axes[i], gamepad.axes[i]);

      switch (role) {
        case 'yaw': yawVal = val; break;
        case 'throttle': throttleVal = val; break;
        case 'roll': rollVal = val; break;
        case 'pitch': pitchVal = val; break;
      }
    }

    return {
      left: { x: yawVal, y: throttleVal },
      right: { x: rollVal, y: pitchVal },
    };
  }

  getButtonActions(gamepad) {
    const actions = {};
    if (!gamepad) return actions;

    for (let i = 0; i < this.buttonCount; i++) {
      const current = gamepad.buttons[i] ? gamepad.buttons[i].pressed : false;
      const previous = this.previousButtons[i];
      this.previousButtons[i] = current;

      if (current && !previous && this.axisButtonsPrimed) {
        const role = this.buttons[i].role;
        const action = ROLE_ACTIONS[role];
        if (action) actions[action] = true;
      }
    }

    for (let i = 0; i < this.axisCount; i++) {
      const role = this.axes[i].role;
      if (!BUTTON_ROLES.includes(role) || role === 'none') continue;

      const val = readAxis(this.axes[i], gamepad.axes[i]);

      // Discretize so a 2-position switch flipping -1 <-> +1 still edges:
      // abs() alone never crosses the threshold on such a switch.
      const current = val > AXIS_BUTTON_THRESHOLD ? 1 : (val < -AXIS_BUTTON_THRESHOLD ? -1 : 0);
      const previous = this.previousAxisButtons[i];
      this.previousAxisButtons[i] = current;

      // A switch resting deflected on the very first poll is its position,
      // not a flip: don't fire (a pause switch left high would otherwise
      // freeze the sim the moment the radio connects). Returning to center
      // (current === 0) is a release, not a press.
      if (current !== 0 && current !== previous && this.axisButtonsPrimed) {
        const action = ROLE_ACTIONS[role];
        if (action) actions[action] = true;
      }
    }
    this.axisButtonsPrimed = true;

    return actions;
  }
}

let panelEl = null;

export function createControllerPanel(controllerId, axisCount, buttonCount, mapping) {
  let panel = document.getElementById('controller-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'controller-panel';
    document.getElementById('ui-overlay').appendChild(panel);
  }
  panelEl = panel;
  chromeControllerPanel(panel);

  let html = `<div class="panel-header">Controller: ${escapeHtml(controllerId)}</div>`;

  // Presets section: built-in defaults + full CRUD for user custom presets.
  html += '<div class="panel-section" id="ctrl-presets-section">';
  html += '<div class="panel-section-title">PRESETS</div>';
  html += '<div class="preset-row">';
  html += '<select class="mapping-select" id="ctrl-preset-select" aria-label="Controller mapping preset"></select>';
  html += '</div>';
  html += '<div class="preset-actions">';
  html += '<button type="button" class="preset-btn" id="ctrl-preset-new" title="Save current mapping as a new preset">New…</button>';
  html += '<button type="button" class="preset-btn" id="ctrl-preset-update" title="Overwrite selected custom preset with current mapping">Save</button>';
  html += '<button type="button" class="preset-btn" id="ctrl-preset-rename" title="Rename selected custom preset">Rename</button>';
  html += '<button type="button" class="preset-btn preset-btn-danger" id="ctrl-preset-delete" title="Delete selected custom preset">Delete</button>';
  html += '<button type="button" class="preset-btn" id="ctrl-preset-reset" title="Reset to controller default (or clear)">Reset</button>';
  html += '</div>';
  html += '<div class="preset-editor" id="ctrl-preset-editor" style="display:none;">';
  html += '<input type="text" class="preset-input" id="ctrl-preset-name" maxlength="48" placeholder="Preset name…">';
  html += '<button type="button" class="preset-btn preset-btn-primary" id="ctrl-preset-confirm">OK</button>';
  html += '<button type="button" class="preset-btn" id="ctrl-preset-cancel">Cancel</button>';
  html += '</div>';
  html += '<div class="preset-status" id="ctrl-preset-status"></div>';
  html += '</div>';

  html += '<div class="panel-section"><div class="panel-section-title">AXES</div>';
  for (let i = 0; i < axisCount; i++) {
    const axis = mapping.axes[i];
    html += `<div class="mapping-row">`;
    html += `<span class="mapping-label">Axis ${i}</span>`;
    html += `<div class="value-bar-container"><div class="value-bar" id="axis-bar-${i}"></div></div>`;
    html += `<span class="value-text" id="axis-val-${i}">0.00</span>`;
    html += `<label class="invert-label"><input type="checkbox" class="axis-invert" data-axis="${i}" ${axis.inverted ? 'checked' : ''}>Inv</label>`;
    html += `<select class="mapping-select axis-role" data-axis="${i}">`;
    for (const role of AXIS_ROLES) {
      html += `<option value="${role}" ${axis.role === role ? 'selected' : ''}>${role}</option>`;
    }
    html += `</select>`;
    html += `</div>`;
  }
  html += '</div>';

  html += '<div class="panel-section"><div class="panel-section-title">BUTTONS</div>';
  for (let i = 0; i < buttonCount; i++) {
    const btn = mapping.buttons[i];
    html += `<div class="mapping-row">`;
    html += `<span class="mapping-label">Btn ${i}</span>`;
    html += `<span class="btn-indicator" id="btn-ind-${i}">○</span>`;
    html += `<select class="mapping-select btn-role" data-button="${i}">`;
    for (const role of BUTTON_ROLES) {
      html += `<option value="${role}" ${btn.role === role ? 'selected' : ''}>${role}</option>`;
    }
    html += `</select>`;
    html += `</div>`;
  }
  html += '</div>';

  html += '<div class="panel-section">';
  html += `<label class="camera-angle-label">Camera Angle: <select class="mapping-select" id="camera-angle-select">`;
  for (const angle of CAMERA_ANGLE_PRESETS) {
    html += `<option value="${angle}" ${mapping.cameraAngle === angle ? 'selected' : ''}>${angle}°</option>`;
  }
  html += `</select></label>`;
  html += '</div>';

  // Calibration wizard + Visual 5-controller diagram launchers
  html += '<div class="panel-section" style="display:flex;gap:6px;flex-wrap:wrap;">'
    + '<button id="ctrl-diagram-btn" class="preset-btn preset-btn-primary" style="padding:5px 12px;font-size:11px;">Visual controller diagram…</button>'
    + '<button id="ctrl-calibrate-btn" class="preset-btn" style="padding:5px 12px;font-size:11px;">Calibration wizard…</button>'
    + '</div>';

  panel.innerHTML = html;

  const roleGuards = { validAxisRoles: AXIS_ROLES, validButtonRoles: BUTTON_ROLES };
  const presetSelect = panel.querySelector('#ctrl-preset-select');
  const btnNew = panel.querySelector('#ctrl-preset-new');
  const btnUpdate = panel.querySelector('#ctrl-preset-update');
  const btnRename = panel.querySelector('#ctrl-preset-rename');
  const btnDelete = panel.querySelector('#ctrl-preset-delete');
  const btnReset = panel.querySelector('#ctrl-preset-reset');
  const editorRow = panel.querySelector('#ctrl-preset-editor');
  const nameInput = panel.querySelector('#ctrl-preset-name');
  const btnConfirm = panel.querySelector('#ctrl-preset-confirm');
  const btnCancel = panel.querySelector('#ctrl-preset-cancel');
  const statusEl = panel.querySelector('#ctrl-preset-status');

  let editorMode = null; // 'create' | 'rename' | null

  function setStatus(msg, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.style.color = isError ? '#f07178' : '#5eead4';
  }

  function syncMappingControls() {
    panel.querySelectorAll('.axis-role').forEach((sel) => {
      const idx = parseInt(sel.dataset.axis);
      if (mapping.axes[idx]) sel.value = mapping.axes[idx].role;
    });
    panel.querySelectorAll('.axis-invert').forEach((cb) => {
      const idx = parseInt(cb.dataset.axis);
      if (mapping.axes[idx]) cb.checked = !!mapping.axes[idx].inverted;
    });
    panel.querySelectorAll('.btn-role').forEach((sel) => {
      const idx = parseInt(sel.dataset.button);
      if (mapping.buttons[idx]) sel.value = mapping.buttons[idx].role;
    });
    const camSel = panel.querySelector('#camera-angle-select');
    if (camSel) camSel.value = String(mapping.cameraAngle);
  }

  function updatePresetButtons() {
    const selId = String(presetSelect?.value ?? '');
    const isCustom = selId.startsWith('custom:');
    if (btnUpdate) btnUpdate.disabled = !isCustom;
    if (btnRename) btnRename.disabled = !isCustom;
    if (btnDelete) btnDelete.disabled = !isCustom;
  }

  function renderPresetOptions(selectedId = mapping.activePresetId) {
    if (!presetSelect) return;
    const all = listPresets(undefined, roleGuards);
    const builtins = all.filter((p) => p.builtin);
    const customs = all.filter((p) => !p.builtin);
    const validSelected = all.some((p) => p.id === selectedId) ? selectedId : '';

    let opts = `<option value="" ${validSelected === '' ? 'selected' : ''}>— Custom / Unsaved —</option>`;
    if (builtins.length) {
      opts += '<optgroup label="Built-in">';
      for (const p of builtins) {
        opts += `<option value="${escapeHtml(p.id)}" ${p.id === validSelected ? 'selected' : ''}>${escapeHtml(p.name)}</option>`;
      }
      opts += '</optgroup>';
    }
    if (customs.length) {
      opts += '<optgroup label="Custom">';
      for (const p of customs) {
        opts += `<option value="${escapeHtml(p.id)}" ${p.id === validSelected ? 'selected' : ''}>${escapeHtml(p.name)}</option>`;
      }
      opts += '</optgroup>';
    }
    presetSelect.innerHTML = opts;
    presetSelect.value = validSelected;
    updatePresetButtons();
  }

  function openEditor(mode, initialName = '') {
    editorMode = mode;
    if (editorRow) editorRow.style.display = 'flex';
    if (nameInput) {
      nameInput.value = initialName;
      if (typeof nameInput.focus === 'function') nameInput.focus();
      if (typeof nameInput.select === 'function') nameInput.select();
    }
    setStatus('');
  }

  function closeEditor() {
    editorMode = null;
    if (editorRow) editorRow.style.display = 'none';
    if (nameInput) nameInput.value = '';
  }

  function commitEditor() {
    if (!editorMode || !nameInput) return;
    const rawName = nameInput.value;
    if (editorMode === 'create') {
      const res = createCustomPreset(rawName, mapping.exportData(), undefined, roleGuards);
      if (!res.ok) {
        setStatus(res.error, true);
        return;
      }
      mapping.activePresetId = res.preset.id;
      mapping.save();
      closeEditor();
      renderPresetOptions(res.preset.id);
      setStatus(`Saved preset "${res.preset.name}"`);
    } else if (editorMode === 'rename') {
      const selId = String(presetSelect?.value ?? '');
      const res = renameCustomPreset(selId, rawName, undefined, roleGuards);
      if (!res.ok) {
        setStatus(res.error, true);
        return;
      }
      closeEditor();
      renderPresetOptions(res.preset.id);
      setStatus(`Renamed to "${res.preset.name}"`);
    }
  }

  if (presetSelect) {
    presetSelect.addEventListener('change', (e) => {
      closeEditor();
      const id = e.target.value;
      if (!id) {
        mapping.activePresetId = null;
        mapping.save();
        updatePresetButtons();
        setStatus('');
        return;
      }
      const preset = getPreset(id, undefined, roleGuards);
      if (!preset) return;
      mapping.applyPreset(preset);
      syncMappingControls();
      updatePresetButtons();
      setStatus(`Applied "${preset.name}"`);
    });
  }

  if (btnNew) {
    btnNew.addEventListener('click', () => openEditor('create', ''));
  }

  if (btnUpdate) {
    btnUpdate.addEventListener('click', () => {
      const selId = String(presetSelect?.value ?? '');
      const res = updateCustomPreset(selId, mapping.exportData(), undefined, roleGuards);
      if (!res.ok) {
        setStatus(res.error, true);
        return;
      }
      mapping.activePresetId = res.preset.id;
      mapping.save();
      setStatus(`Updated "${res.preset.name}"`);
    });
  }

  if (btnRename) {
    btnRename.addEventListener('click', () => {
      const selId = String(presetSelect?.value ?? '');
      const current = getPreset(selId, undefined, roleGuards);
      if (!current || current.builtin) return;
      openEditor('rename', current.name);
    });
  }

  if (btnDelete) {
    btnDelete.addEventListener('click', () => {
      const selId = String(presetSelect?.value ?? '');
      const current = getPreset(selId, undefined, roleGuards);
      const res = deleteCustomPreset(selId, undefined, roleGuards);
      if (!res.ok) {
        setStatus(res.error, true);
        return;
      }
      if (mapping.activePresetId === selId) {
        mapping.activePresetId = null;
        mapping.save();
      }
      closeEditor();
      renderPresetOptions('');
      setStatus(current ? `Deleted "${current.name}"` : 'Deleted preset');
    });
  }

  if (btnReset) {
    btnReset.addEventListener('click', () => {
      closeEditor();
      const def = mapping.resetToDefault();
      syncMappingControls();
      renderPresetOptions(mapping.activePresetId);
      setStatus(def ? `Reset to "${def.name}"` : 'Cleared all mappings');
    });
  }

  if (btnConfirm) btnConfirm.addEventListener('click', commitEditor);
  if (btnCancel) btnCancel.addEventListener('click', () => { closeEditor(); setStatus(''); });
  if (nameInput) {
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitEditor(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeEditor(); setStatus(''); }
    });
  }

  mapping.onRemap = () => {
    syncMappingControls();
    renderPresetOptions(mapping.activePresetId);
  };
  renderPresetOptions(mapping.activePresetId);

  panel.querySelectorAll('.axis-role').forEach(sel => {
    sel.addEventListener('change', (e) => {
      mapping.setAxisRole(parseInt(e.target.dataset.axis), e.target.value);
    });
  });

  panel.querySelectorAll('.axis-invert').forEach(cb => {
    cb.addEventListener('change', (e) => {
      mapping.setAxisInverted(parseInt(e.target.dataset.axis), e.target.checked);
    });
  });

  panel.querySelectorAll('.btn-role').forEach(sel => {
    sel.addEventListener('change', (e) => {
      mapping.setButtonRole(parseInt(e.target.dataset.button), e.target.value);
    });
  });

  const cameraSelect = panel.querySelector('#camera-angle-select');
  if (cameraSelect) {
    cameraSelect.addEventListener('change', (e) => {
      mapping.setCameraAngle(parseInt(e.target.value));
    });
  }

  // Lazy-import the calibration wizard and visual controller diagram so
  // controller-mapping stays self-contained for tests.
  const diagramBtn = panel.querySelector('#ctrl-diagram-btn');
  if (diagramBtn) {
    diagramBtn.addEventListener('click', () => {
      import('./controller-diagram.js').then(({ openControllerDiagramModal }) => {
        openControllerDiagramModal();
      });
    });
  }
  const calibBtn = panel.querySelector('#ctrl-calibrate-btn');
  if (calibBtn) {
    calibBtn.addEventListener('click', () => {
      import('./calibration-wizard.js').then(({ openCalibrationWizard }) => {
        openCalibrationWizard(mapping);
      });
    });
  }

  return panel;
}

// The live bars/indicators are a monitoring aid, not flight UI: ~15 Hz reads
// fine and saves a few dozen querySelector + style writes per rendered frame.
let lastPanelUpdateMs = 0;

// Switch-aware live readout for non-stick axis roles (returns { text, color } or null).
export function formatAxisLiveState(role, val) {
  switch (role) {
    case 'arm':
      return val > 0.25
        ? { text: 'ARMED', color: '#5eead4' }
        : { text: 'SAFE', color: '#94a3b8' };
    case 'aux1':
      if (val > 0.35) return { text: 'ACRO', color: '#5eead4' };
      if (val < -0.35) return { text: 'ANGLE', color: '#7dd3fc' };
      return { text: 'HORIZ', color: '#e6b566' };
    case 'aux2':
      return val > 0
        ? { text: 'AIR+', color: '#5eead4' }
        : { text: 'AIR-', color: '#94a3b8' };
    case 'turtleMode':
      return val > 0.25
        ? { text: 'FLIP', color: '#e6b566' }
        : { text: 'OFF', color: '#94a3b8' };
    case 'cameraAngle':
      return { text: `${Math.round(-10 + ((val + 1) / 2) * 60)}°`, color: '#7dd3fc' };
    default:
      if (BUTTON_ROLES.includes(role) && role !== 'none') {
        return Math.abs(val) > AXIS_BUTTON_THRESHOLD
          ? { text: 'HIGH', color: '#5eead4' }
          : { text: 'LOW', color: '#94a3b8' };
      }
      return null;
  }
}

export function updateControllerPanel(gamepad, mapping) {
  if (!panelEl || !gamepad) return;
  const now = performance.now();
  if (now - lastPanelUpdateMs < 66) return;
  lastPanelUpdateMs = now;

  for (let i = 0; i < mapping.axisCount; i++) {
    const bar = panelEl.querySelector(`#axis-bar-${i}`);
    const valEl = panelEl.querySelector(`#axis-val-${i}`);
    if (!bar || !valEl) continue;

    const raw = readAxis(mapping.axes[i], gamepad.axes[i]);
    const pct = ((raw + 1) / 2) * 100;
    bar.style.width = `${pct}%`;
    bar.style.background = valueToColor(raw);
    const badge = formatAxisLiveState(mapping.axes[i]?.role, raw);
    if (badge) {
      valEl.textContent = badge.text;
      valEl.style.color = badge.color;
    } else {
      valEl.textContent = raw >= 0 ? `+${raw.toFixed(2)}` : raw.toFixed(2);
      valEl.style.color = '';
    }
  }

  for (let i = 0; i < mapping.buttonCount; i++) {
    const ind = panelEl.querySelector(`#btn-ind-${i}`);
    if (!ind) continue;
    const pressed = gamepad.buttons[i] ? gamepad.buttons[i].pressed : false;
    ind.textContent = pressed ? '●' : '○';
    ind.style.color = pressed ? '#5eead4' : '#64748b';
  }
}

export function valueToColor(val) {
  const t = (val + 1) / 2;
  let r, g, b;
  if (t < 0.5) {
    const u = t / 0.5;
    r = 0;
    g = Math.round(255 * u);
    b = Math.round(255 * (1 - u));
  } else {
    const u = (t - 0.5) / 0.5;
    r = Math.round(255 * u);
    g = Math.round(255 * (1 - u));
    b = 0;
  }
  return `rgb(${r},${g},${b})`;
}

export function showNoController() {
  let panel = document.getElementById('controller-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'controller-panel';
    document.getElementById('ui-overlay').appendChild(panel);
  }
  panel.innerHTML = '<div class="panel-header">No controller detected</div>'
    + '<div class="panel-section">Connect a gamepad and press any button.</div>'
    + '<div class="panel-section" style="color:#94a3b8;font-size:11px;">'
    + 'Flying without a radio? The keyboard works — '
    + '<kbd style="background:rgba(30,41,59,.9);border:1px solid rgba(148,163,184,.3);border-bottom-width:2px;border-radius:4px;padding:1px 5px;font-size:10px;color:#5eead4;">W/S</kbd> throttle, '
    + '<kbd style="background:rgba(30,41,59,.9);border:1px solid rgba(148,163,184,.3);border-bottom-width:2px;border-radius:4px;padding:1px 5px;font-size:10px;color:#5eead4;">Arrows</kbd> pitch/roll, '
    + '<kbd style="background:rgba(30,41,59,.9);border:1px solid rgba(148,163,184,.3);border-bottom-width:2px;border-radius:4px;padding:1px 5px;font-size:10px;color:#5eead4;">Space</kbd> arm.</div>';
  panelEl = panel;
  chromeControllerPanel(panel);
}

export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
