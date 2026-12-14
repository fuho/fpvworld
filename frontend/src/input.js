import { ControllerMapping, createControllerPanel, showNoController } from './controller-mapping.js';

const keyboardState = {};
const keyJustPressed = {};

// Exported so the help overlay can list every keybinding live (it inverts this
// same map). Two things are deliberately NOT here:
//   - Flight axes. The continuous sticks are read inline in readInput from
//     keyboardState — left hand on WASD (W/S throttle, A/D yaw), right hand on
//     the arrow keys (↑/↓ pitch, ←/→ roll). They're not discrete actions, so
//     they never flow through consumeJustPressed.
//   - Panels. Tuning/Configurator/Autotune/Drone-manager/Sun/Weather/Blackbox-
//     viewer/Settings/Gate-editor are menu-only (top menu bar). They keep their
//     TX roles in ROLE_ACTIONS but no longer own a hotkey.
// What's left is the small set of in-flight discrete toggles + drone select.
export const KEY_MAP = {
  'Space': 'toggleArm',
  'KeyR': 'reset',
  'KeyC': 'fix',                       // recharge LiPo + fit fresh props, stay put

  'KeyV': 'switchCamera',
  'KeyM': 'toggleMasterMute',           // complete mute/unmute of ALL audio
  'KeyF': 'toggleFullscreen',
  'KeyN': 'cycleFlightMode',
  'KeyB': 'toggleAirmode',
  'KeyG': 'toggleGodMode',
  'KeyU': 'toggleTurtleMode',
  'KeyL': 'downloadBlackbox',
  'KeyP': 'togglePause',
  'KeyY': 'cyclePrediction',
  'KeyH': 'toggleHud',
  'KeyX': 'cycleFpvFilter',
  'KeyJ': 'cycleTune',
  'KeyT': 'toggleStepResponseView',  // step-response / tracking analysis (telem)
  'Slash': 'toggleSpectralView',     // FFT / PSD spectral analysis (telem; was K — deconflicted)
  // --- Sprint features. In-flight toggles stay on keys (panels went menu-only);
  // all are also TX-mappable via ROLE_ACTIONS. ---
  'KeyZ': 'toggleOsd',                // FPV goggles OSD overlay
  'KeyI': 'toggleMinimap',            // corner radar / minimap
  'Minus': 'toggleCourseViz',         // race-course guide (gate numbers / next-gate / arrow)
  // Per-bus audio (motor / environment / wind) is set in the Audio Mixer now;
  // the keyboard keeps only the master "mute all" on M. ";" is free again.
  'Quote': 'cycleCinePreset',         // cinematic spectator cameras
  'KeyQ': 'toggleRenderQuality',      // render-quality / post-FX panel
  'Semicolon': 'cycleRenderPreset',   // cycle render preset Low→Med→High (adaptive-perf)
  'KeyO': 'togglePhotoMode',          // photo mode (pause + free camera + screenshot)
  'Comma': 'screenshot',              // PNG screenshot
  'Period': 'toggleClipRecording',    // webm clip record
  'BracketLeft': 'toggleGhostRecord', // record a ghost run
  'BracketRight': 'toggleGhostPlay',  // race your ghost
  'Backslash': 'raceReset',           // restart the lap timer
  'KeyE': 'openCoursePicker',          // open race course picker (race-loop)
  'Equal': 'toggleRacingLine',         // optimal racing-line overlay (race-racingline; '=' — deconflicted from '-' course guide)
  'KeyK': 'toggleKeymapView',         // keymap view + rebinding panel (ux)
  'Backquote': 'toggleReplayPanel',   // session replay scrubber (was T — deconflicted; T taken by telem)
  'Digit1': 'selectDrone0',
  'Digit2': 'selectDrone1',
  'Digit3': 'selectDrone2',
  'Digit4': 'selectDrone3',
  'Digit5': 'selectDrone4',
  'Digit6': 'selectDrone5',
  'Digit7': 'selectDrone6',
  'Digit8': 'selectDrone7',
  'Digit9': 'selectDrone8',
};

/**
 * Return the first genuinely connected gamepad (non-empty id, connected === true,
 * and at least 2 axes when axes metadata is present), or null if none.
 */
function findConnectedGamepad() {
  try {
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const gpads = navigator.getGamepads();
      for (const gp of gpads) {
        if (!gp || gp.connected !== true) continue;
        const id = typeof gp.id === 'string' ? gp.id.trim() : '';
        if (!id) continue;
        // Ignore phantom/non-controller HID stubs with < 2 axes when axes is exposed.
        if (gp.axes !== undefined && gp.axes.length < 2) continue;
        return gp;
      }
    }
  } catch (_) { /* API unavailable */ }
  return null;
}

/**
 * Detect the current input mode. Returns 'gamepad' if a real gamepad/radio is
 * currently connected and reporting, 'keyboard' otherwise.
 * Safe to call from any context — falls back gracefully if the Gamepad API
 * is unavailable (test environment, older browser).
 * Not in the hot readInput path.
 */
export function detectInputMode() {
  return findConnectedGamepad() ? 'gamepad' : 'keyboard';
}

/**
 * Return a short human-readable name for the connected radio/gamepad, or null.
 */
export function getDetectedGamepadName() {
  const gp = findConnectedGamepad();
  if (!gp) return null;
  return gp.id.replace(/\s*\(Vendor:.*$/i, '').trim() || gp.id.trim();
}

// Actions injected by the menu bar / UI (not the keyboard). Merged into the
// next consumeJustPressed() so they flow through the same handleActions path
// with full ctx — no duplicate wiring.
const pendingActions = {};
export function triggerAction(action) { pendingActions[action] = true; }

let controllerMapping = null;
let gamepadIndex = -1;
let keyboardThrottle = 0;
let lastReadMs = 0;
// Keyboard throttle ramp in units/sec (was 0.02/frame at 60 fps).
const KEYBOARD_THROTTLE_RAMP = 1.2;

// Measured device update rate: Gamepad.timestamp only advances when the
// browser sees fresh HID data, so counting changes while polling fast gives
// the real controller report rate (while sticks are moving).
let rcTsLast = -1;
let rcTsCount = 0;
let rcHz = 0;
let rcWindowStartMs = 0;

export function sampleRcTimestamp() {
  const gp = getActiveGamepad();
  const now = performance.now();
  if (rcWindowStartMs === 0) rcWindowStartMs = now;
  if (gp && gp.timestamp !== rcTsLast) {
    rcTsLast = gp.timestamp;
    rcTsCount++;
  }
  if (now - rcWindowStartMs >= 1000) {
    rcHz = (rcTsCount * 1000) / (now - rcWindowStartMs);
    rcTsCount = 0;
    rcWindowStartMs = now;
  }
}

export function getRcUpdateHz() {
  return rcHz;
}

// Keyboard fallbacks for the aux channels when no gamepad axis is mapped:
// aux1 picks the flight mode (-1 Angle, 0 Horizon, +1 Acro), aux2 toggles
// airmode. Defaults fly like before the switches existed.
let keyboardAux1 = 1; // acro
let keyboardAirmode = true;

export function cycleKeyboardFlightMode() {
  // Acro -> Angle -> Horizon -> Acro
  keyboardAux1 = keyboardAux1 > 0.5 ? -1 : keyboardAux1 < -0.5 ? 0 : 1;
}

export function toggleKeyboardAirmode() {
  keyboardAirmode = !keyboardAirmode;
}

function bindGamepad(gp) {
  console.log('Gamepad bound:', gp.id, 'at index', gp.index, 'with', gp.buttons.length, 'buttons and', gp.axes.length, 'axes');
  gamepadIndex = gp.index;
  controllerMapping = new ControllerMapping(gp.id, gp.axes.length, gp.buttons.length);
  createControllerPanel(gp.id, gp.axes.length, gp.buttons.length, controllerMapping);
}

export function getActiveGamepad() {
  if (!navigator.getGamepads) return null;
  const gpads = navigator.getGamepads();
  if (gamepadIndex < 0) {
    // Fallback poll: browsers can expose an already-connected gamepad only
    // after user interaction/focus without re-firing `gamepadconnected`.
    for (const gp of gpads) {
      if (gp && gp.connected !== false) {
        bindGamepad(gp);
        return gp;
      }
    }
    return null;
  }
  return gpads[gamepadIndex] || null;
}

// Don't fly the drone while the user is typing in a form field.
function isTyping(e) {
  const tag = e.target && e.target.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
}

// Drop every held key. Called on focus loss / tab-hide because the browser
// stops delivering keyup once the window is in the background: a key held at
// the moment focus is lost would otherwise stay "down" forever, so the drone
// keeps pitching/rolling/yawing (and the throttle keeps ramping) with no key
// physically held. This is the keyboard analogue of the stale-gamepad-axis
// startup bug. We clear only the transient held-key state and the just-pressed
// buffer — keyboardThrottle is a deliberately sticky spring-less ramp and is
// left untouched (W/S still resume from where they were).
export function clearKeyboardState() {
  for (const code of Object.keys(keyboardState)) keyboardState[code] = false;
  for (const code of Object.keys(keyJustPressed)) delete keyJustPressed[code];
}

export function initInput() {
  window.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    if (!keyboardState[e.code]) {
      keyJustPressed[e.code] = true;
    }
    keyboardState[e.code] = true;
  });

  window.addEventListener('keyup', (e) => {
    keyboardState[e.code] = false;
  });

  // Release stuck keys whenever the window loses focus or is hidden — keyup is
  // not guaranteed to fire while backgrounded (alt-tab, OS switch, minimize).
  window.addEventListener('blur', clearKeyboardState);
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') clearKeyboardState();
    });
  }

  window.addEventListener('gamepadconnected', (e) => {
    bindGamepad(e.gamepad);
  });

  window.addEventListener('gamepaddisconnected', (e) => {
    if (e.gamepad.index !== gamepadIndex) return;
    console.log('Gamepad disconnected:', e.gamepad.id);
    controllerMapping = null;
    gamepadIndex = -1;
    const remaining = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).find(g => g);
    if (remaining) {
      bindGamepad(remaining);
    } else {
      showNoController();
    }
  });

  const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of gamepads) {
    if (gp) {
      bindGamepad(gp);
      break;
    }
  }

  if (!controllerMapping) {
    showNoController();
  }
}

// When set, readInput() returns this function's output verbatim instead of
// reading the gamepad/keyboard. The autotune active-test runner uses it to
// script stick steps; cleared (null) the moment the test ends.
let inputOverride = null;
export function setInputOverride(fn) { inputOverride = fn; }

export function readInput() {
  if (inputOverride) return inputOverride();
  const input = {
    throttle: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    armed: false,
    aux1: 0,
    aux2: 0,
  };

  const gamepad = getActiveGamepad();

  if (gamepad && controllerMapping) {
    const mapped = controllerMapping.getMappedInput(gamepad);
    input.throttle = mapped.throttle;
    input.yaw = mapped.yaw;
    input.pitch = mapped.pitch;
    input.roll = mapped.roll;
    input.aux1 = mapped.aux1;
    input.aux2 = mapped.aux2;
  }

  // Unmapped aux channels fall back to the keyboard-controlled values.
  const hasAux1 = gamepad && controllerMapping && controllerMapping.hasAxisRole('aux1');
  const hasAux2 = gamepad && controllerMapping && controllerMapping.hasAxisRole('aux2');
  if (!hasAux1) input.aux1 = keyboardAux1;
  if (!hasAux2) input.aux2 = keyboardAirmode ? 1 : -1;

  // Time-based ramp: readInput is called from a fast poll timer now, so a
  // per-call increment would scale with the poll rate.
  const nowMs = performance.now();
  const rampDt = lastReadMs ? Math.min((nowMs - lastReadMs) / 1000, 0.1) : 0;
  lastReadMs = nowMs;
  // Left hand on WASD: W/S ramp the throttle (sticky, like a spring-less stick),
  // A/D are yaw.
  if (keyboardState['KeyW']) {
    keyboardThrottle = Math.min(1, keyboardThrottle + KEYBOARD_THROTTLE_RAMP * rampDt);
  }
  if (keyboardState['KeyS']) {
    keyboardThrottle = Math.max(0, keyboardThrottle - KEYBOARD_THROTTLE_RAMP * rampDt);
  }
  // Keyboard throttle is a persistent ramp; the gamepad stick wins when present.
  input.throttle = Math.max(input.throttle, keyboardThrottle);
  if (keyboardState['KeyA']) input.yaw = -1;
  if (keyboardState['KeyD']) input.yaw = 1;
  // Right hand on the arrow keys: pitch (↑/↓), roll (←/→).
  if (keyboardState['ArrowUp']) input.pitch = 1;
  if (keyboardState['ArrowDown']) input.pitch = -1;
  if (keyboardState['ArrowLeft']) input.roll = -1;
  if (keyboardState['ArrowRight']) input.roll = 1;

  return input;
}

export function consumeJustPressed() {
  const actions = {};
  for (const [code, action] of Object.entries(KEY_MAP)) {
    if (keyJustPressed[code]) {
      actions[action] = true;
    }
  }
  for (const key of Object.keys(keyJustPressed)) {
    delete keyJustPressed[key];
  }
  // Menu/UI-injected actions flow through the same path as keys.
  for (const action of Object.keys(pendingActions)) {
    actions[action] = true;
    delete pendingActions[action];
  }
  return actions;
}

export function getStickPositions() {
  const gamepad = getActiveGamepad();

  if (gamepad && controllerMapping) {
    return controllerMapping.getStickPositions(gamepad);
  }

  let lx = 0, ly = 0, rx = 0, ry = 0;
  // Left stick = left hand (WASD): x yaw, y throttle. Right stick = arrow keys.
  if (keyboardState['KeyA']) lx = -1;
  if (keyboardState['KeyD']) lx = 1;
  if (keyboardState['KeyW']) ly = 1;
  if (keyboardState['KeyS']) ly = -1;
  if (keyboardState['ArrowLeft']) rx = -1;
  if (keyboardState['ArrowRight']) rx = 1;
  if (keyboardState['ArrowUp']) ry = 1;
  if (keyboardState['ArrowDown']) ry = -1;

  return {
    left: { x: lx, y: ly },
    right: { x: rx, y: ry },
  };
}

export function getControllerMapping() {
  return controllerMapping;
}
