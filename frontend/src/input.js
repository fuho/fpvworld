import { ROLE_ACTIONS, ControllerMapping, createControllerPanel, showNoController } from './controller-mapping.js';

import { KEY_MAP, actionForEvent, loadBindings } from './keyboard-bindings.js';
import { toggleFullscreen } from './fullscreen.js';
export { KEY_MAP };

const keyboardState = {};
const keyJustPressed = {};
const dialogs = new Set();

// Modal windows own keystrokes until dismissed. Keep the stick throttle in
// flight, but never let a held key keep changing it behind a dialog.
export function setFlightDialog(element, open) {
  if (!element) return;
  if (open) {
    clearKeyboardState();
    dialogs.add(element);
  } else {
    dialogs.delete(element);
  }
}

export function flightDialogOpen() {
  for (const el of dialogs) {
    if (el.isConnected !== false) return true;
    dialogs.delete(el);
  }
  return false;
}

export function resetKeyboardFlight() {
  clearKeyboardState();
  keyboardThrottle = 0;
  keyboardThrottleActive = false;
  keyboardLaunchTarget = null;
  lastReadMs = 0;
}

// Poll as well as listening for connection events. The Gamepad API may
// be unavailable until the pilot interacts with the page or controller.
function gamepads() {
  try {
    return globalThis.navigator?.getGamepads?.() ?? [];
  } catch {
    // A Permissions Policy can disable Gamepad API access. Keep keyboard play.
    return [];
  }
}

function connected(gp) {
  return gp?.connected === true && typeof gp.id === 'string' && gp.id.trim() &&
    (gp.axes === undefined || gp.axes.length >= 2);
}

const DEVICE_KEY = 'fpv_input_device';
let preferred = 'auto';
let setupRadio = null;
const shortName = id => id.replace(/\s*\(Vendor:.*$/i, '').trim() || id.trim();

function findConnectedGamepad(pads = gamepads()) {
  if (preferred === 'keyboard') return null;
  const match = setupRadio || (preferred !== 'auto' ? preferred : null);
  const current = pads[gamepadIndex];
  if (connected(current) && (!match || current.id === match)) return current;
  for (const gp of pads) if (connected(gp) && (!match || gp.id === match)) return gp;
  return null;
}

export function getInputDevices() {
  const devices = new Map([['auto', 'Automatic'], ['keyboard', 'Keyboard only']]);
  for (const pad of gamepads()) if (connected(pad)) devices.set(pad.id, shortName(pad.id));
  if (!devices.has(preferred)) devices.set(preferred, shortName(preferred) + ' · Offline');
  return { devices, preferred };
}

export function selectInputDevice(id) {
  if (!getInputDevices().devices.has(id)) return;
  preferred = id;
  try { localStorage.setItem(DEVICE_KEY, preferred); } catch { /* use for this session */ }
  getActiveGamepad();
}

// Keep another connected device from inheriting the controls while the
// pilot unplugs and reconnects the radio they are calibrating.
export function setSetupRadio(id) { setupRadio = id; }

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
  return shortName(gp.id);
}

// Actions injected by the menu bar / UI (not the keyboard). Merged into the
// next consumeJustPressed() so they flow through the same handleActions path
// with full ctx — no duplicate wiring.
const pendingActions = {};
export function triggerAction(action) { pendingActions[action] = true; }

let controllerMapping = null;
let gamepadIndex = -1;
let onRadioChange;
let keyboardThrottle = 0;
let keyboardThrottleActive = false;
let prevGamepadThrottle = null;
let keyboardLaunchTarget = null;
// For a held mid-air start only. End the first W press at launch power.
// Further presses have the usual full range. The radio is always untouched.
export function setKeyboardLaunchTarget(throttle) { keyboardLaunchTarget = throttle; }
let keyboardPaused = false;
export function setKeyboardPaused(paused) {
  if (paused !== keyboardPaused) clearKeyboardState();
  keyboardPaused = paused;
}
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
let lessonMode = null;

// The first-run keyboard guide is temporary. Keep the pilot's free-flight
// mode and radio mappings intact when entering and leaving a lesson.
export function setKeyboardLesson(enabled) {
  lessonMode = enabled ? -1 : null;
}

export function cycleKeyboardFlightMode() {
  // Acro -> Angle -> Horizon -> Acro
  const current = lessonMode ?? keyboardAux1;
  const next = current > 0.5 ? -1 : current < -0.5 ? 0 : 1;
  if (lessonMode !== null) lessonMode = next;
  else keyboardAux1 = next;
}

export function toggleKeyboardAirmode() {
  keyboardAirmode = !keyboardAirmode;
}

function bindGamepad(gp) {
  console.log('Gamepad bound:', gp.id, 'at index', gp.index, 'with', gp.buttons.length, 'buttons and', gp.axes.length, 'axes');
  resetKeyboardFlight();
  gamepadIndex = gp.index;
  controllerMapping = new ControllerMapping(gp.id, gp.axes.length, gp.buttons.length);
  createControllerPanel(gp.id, gp.axes.length, gp.buttons.length, controllerMapping);
  onRadioChange?.(controllerMapping, true);
}

function releaseGamepad() {
  resetKeyboardFlight();
  prevGamepadThrottle = null;
  onRadioChange?.(controllerMapping, false);
  controllerMapping = null;
  gamepadIndex = -1;
}

export function getActiveGamepad() {
  const pads = gamepads();
  const gp = findConnectedGamepad(pads);
  if (controllerMapping) {
    if (gp && gp.index === gamepadIndex && gp.id === controllerMapping.controllerId &&
        gp.axes.length === controllerMapping.axisCount && gp.buttons.length === controllerMapping.buttonCount) {
      return gp;
    }
    releaseGamepad();
    if (!gp) showNoController();
  }
  // Poll as well as listening for events. The first interaction can expose
  // a device without a connection event, and a slot can be reused on unplug.
  if (gp) bindGamepad(gp);
  return gp;
}

// Don't fly the drone while the user is typing in a form field.
function isTyping(e) {
  const tag = e.target && e.target.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA'
    || e.target?.isContentEditable
    || ((e.code === 'Space' || e.code === 'Enter') && e.target?.closest?.('button, a[href], [role="button"]'));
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

export function initInput(onChange = null) {
  onRadioChange = onChange;
  try { preferred = localStorage.getItem(DEVICE_KEY) || 'auto'; } catch { preferred = 'auto'; }
  loadBindings(ROLE_ACTIONS);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && flightDialogOpen()) {
      const dialog = Array.from(dialogs).at(-1);
      const items = Array.from(dialog.querySelectorAll('button, a[href], input, select, textarea, [tabindex]'))
        .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
      const index = items.indexOf(e.target);
      if (items.length && (index < 0 || (e.shiftKey ? index === 0 : index === items.length - 1))) {
        e.preventDefault();
        (e.shiftKey ? items.at(-1) : items[0]).focus();
      }
      return;
    }
    if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
        flightDialogOpen() || isTyping(e)) return;
    const action = actionForEvent(e);
    if (keyboardPaused && !action) return;
    if (action || e.code.startsWith('Arrow')) e.preventDefault?.();
    // Fullscreen requires transient user activation in this event handler.
    if (action === 'toggleFullscreen') {
      toggleFullscreen();
      return;
    }
    if (!keyboardState[e.code] && action) keyJustPressed[action] = true;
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
    // A second device should not take over a live flight or a calibration.
    if (!controllerMapping && connected(e.gamepad)) getActiveGamepad();
  });
  window.addEventListener('gamepaddisconnected', (e) => {
    if (e.gamepad.index !== gamepadIndex || e.gamepad.id !== controllerMapping?.controllerId) return;
    releaseGamepad();
    if (!getActiveGamepad()) showNoController();
  });
  if (!getActiveGamepad()) showNoController();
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
    if (controllerMapping.hasAxisRole('throttle')) {
      if (prevGamepadThrottle !== null && Math.abs(mapped.throttle - prevGamepadThrottle) > 0.025) {
        keyboardThrottleActive = false;
        keyboardThrottle = 0;
      }
      prevGamepadThrottle = mapped.throttle;
    }
  } else {
    prevGamepadThrottle = null;
  }

  // Unmapped aux channels fall back to the keyboard-controlled values.
  const hasAux1 = gamepad && controllerMapping && controllerMapping.hasAxisRole('aux1');
  const hasAux2 = gamepad && controllerMapping && controllerMapping.hasAxisRole('aux2');
  if (!hasAux1) input.aux1 = lessonMode ?? keyboardAux1;
  if (!hasAux2) input.aux2 = keyboardAirmode ? 1 : -1;

  // Time-based ramp: readInput is called from a fast poll timer now, so a
  // per-call increment would scale with the poll rate.
  const nowMs = performance.now();
  const rampDt = lastReadMs ? Math.min((nowMs - lastReadMs) / 1000, 0.1) : 0;
  lastReadMs = nowMs;
  // Left hand on WASD: W/S ramp the throttle (sticky, like a spring-less stick),
  // A/D are yaw.
  const gentle = lessonMode !== null && !gamepad;
  const step = rampDt * (keyboardState.ShiftLeft || keyboardState.ShiftRight
    ? 0.08 : gentle ? 0.42 : KEYBOARD_THROTTLE_RAMP);
  if (keyboardState['KeyW']) {
    keyboardThrottleActive = true;
    keyboardThrottle = Math.min(1, keyboardThrottle + step);
    if (keyboardLaunchTarget !== null && keyboardThrottle >= keyboardLaunchTarget) {
      keyboardThrottle = keyboardLaunchTarget;
      keyboardState.KeyW = false;
      keyboardLaunchTarget = null;
    }
  }
  if (keyboardState['KeyS']) {
    keyboardThrottleActive = true;
    keyboardThrottle = Math.max(0, keyboardThrottle - step);
  }
  // A stale keyboard value must never keep a radio's throttle raised, but an
  // explicit W/S press still lets a pilot fly throttle on keyboard even if a
  // controller is sitting idle on the desk (moving the radio stick takes back over).
  if (!gamepad || !controllerMapping?.hasAxisRole('throttle') || keyboardThrottleActive) {
    input.throttle = keyboardThrottle;
  }
  const stick = gentle ? 0.38 : 1;
  if (keyboardState['KeyA']) input.yaw = -stick;
  if (keyboardState['KeyD']) input.yaw = stick;
  // Right hand on the arrow keys: pitch (↑/↓), roll (←/→).
  if (keyboardState['ArrowUp']) input.pitch = stick;
  if (keyboardState['ArrowDown']) input.pitch = -stick;
  if (keyboardState['ArrowLeft']) input.roll = -stick;
  if (keyboardState['ArrowRight']) input.roll = stick;

  return input;
}

export function consumeJustPressed() {
  const actions = { ...keyJustPressed };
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
  ly = keyboardThrottle * 2 - 1;
  if (keyboardState['ArrowLeft']) rx = -1;
  if (keyboardState['ArrowRight']) rx = 1;
  if (keyboardState['ArrowUp']) ry = 1;
  if (keyboardState['ArrowDown']) ry = -1;

  const stick = lessonMode !== null ? 0.38 : 1;
  return {
    left: { x: lx * stick, y: ly },
    right: { x: rx * stick, y: ry * stick },
  };
}

export function getControllerMapping() {
  return controllerMapping;
}
