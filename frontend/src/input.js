import { ControllerMapping, createControllerPanel, showNoController } from './controller-mapping.js';

const keyboardState = {};
const keyJustPressed = {};

const KEY_MAP = {
  'KeyW': 'pitchForward',
  'KeyS': 'pitchBackward',
  'KeyA': 'rollLeft',
  'KeyD': 'rollRight',
  'KeyQ': 'yawLeft',
  'KeyE': 'yawRight',
  'ShiftLeft': 'throttleUp',
  'ControlLeft': 'throttleDown',
  'ShiftRight': 'throttleUp',
  'ControlRight': 'throttleDown',
  'Space': 'toggleArm',
  'KeyR': 'reset',
  'KeyV': 'switchCamera',
  'KeyP': 'toggleEngine',
  'KeyT': 'toggleTuning',
  'Digit1': 'selectDrone0',
  'Digit2': 'selectDrone1',
  'Digit3': 'selectDrone2',
};

let controllerMapping = null;
let keyboardThrottle = 0;

const axisMultipliers = {
  pitch: 1.0,
  roll: 1.0,
  yaw: 1.0,
};

export function getAxisMultipliers() {
  return axisMultipliers;
}

export function setAxisMultiplier(axis, value) {
  if (axis in axisMultipliers) {
    axisMultipliers[axis] = value;
  }
}

// Don't fly the drone while the user is typing in a form field.
function isTyping(e) {
  const tag = e.target && e.target.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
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

  window.addEventListener('gamepadconnected', (e) => {
    console.log('Gamepad connected:', e.gamepad.id, 'with', e.gamepad.buttons.length, 'buttons and', e.gamepad.axes.length, 'axes');
    controllerMapping = new ControllerMapping(e.gamepad.id, e.gamepad.axes.length, e.gamepad.buttons.length);
    createControllerPanel(e.gamepad.id, e.gamepad.axes.length, e.gamepad.buttons.length, controllerMapping);
  });

  window.addEventListener('gamepaddisconnected', (e) => {
    console.log('Gamepad disconnected:', e.gamepad.id);
    controllerMapping = null;
    showNoController();
  });

  const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of gamepads) {
    if (gp) {
      console.log('Gamepad already connected:', gp.id, 'with', gp.buttons.length, 'buttons and', gp.axes.length, 'axes');
      controllerMapping = new ControllerMapping(gp.id, gp.axes.length, gp.buttons.length);
      createControllerPanel(gp.id, gp.axes.length, gp.buttons.length, controllerMapping);
    }
  }

  if (!controllerMapping) {
    showNoController();
  }
}

export function readInput() {
  const input = {
    throttle: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    armed: false,
    aux1: 0,
    aux2: 0,
  };

  const gamepad = navigator.getGamepads ? navigator.getGamepads()[0] : null;

  if (gamepad && controllerMapping) {
    const mapped = controllerMapping.getMappedInput(gamepad);
    input.throttle = mapped.throttle;
    input.yaw = mapped.yaw;
    input.pitch = mapped.pitch;
    input.roll = mapped.roll;
    input.aux1 = mapped.aux1;
    input.aux2 = mapped.aux2;
  }

  if (keyboardState['ShiftLeft'] || keyboardState['ShiftRight']) {
    keyboardThrottle = Math.min(1, keyboardThrottle + 0.02);
  }
  if (keyboardState['ControlLeft'] || keyboardState['ControlRight']) {
    keyboardThrottle = Math.max(0, keyboardThrottle - 0.02);
  }
  // Keyboard throttle is a persistent ramp; the gamepad stick wins when present.
  input.throttle = Math.max(input.throttle, keyboardThrottle);
  if (keyboardState['KeyQ']) input.yaw = -1;
  if (keyboardState['KeyE']) input.yaw = 1;
  if (keyboardState['KeyW']) input.pitch = 1;
  if (keyboardState['KeyS']) input.pitch = -1;
  if (keyboardState['KeyA']) input.roll = -1;
  if (keyboardState['KeyD']) input.roll = 1;

  input.pitch *= axisMultipliers.pitch;
  input.roll *= axisMultipliers.roll;
  input.yaw *= axisMultipliers.yaw;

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
  return actions;
}

export function getStickPositions() {
  const gamepad = navigator.getGamepads ? navigator.getGamepads()[0] : null;

  if (gamepad && controllerMapping) {
    return controllerMapping.getStickPositions(gamepad);
  }

  let lx = 0, ly = 0, rx = 0, ry = 0;
  if (keyboardState['KeyQ']) lx = -1;
  if (keyboardState['KeyE']) lx = 1;
  if (keyboardState['ShiftLeft'] || keyboardState['ShiftRight']) ly = 1;
  if (keyboardState['ControlLeft'] || keyboardState['ControlRight']) ly = -1;
  if (keyboardState['KeyA']) rx = -1;
  if (keyboardState['KeyD']) rx = 1;
  if (keyboardState['KeyW']) ry = 1;
  if (keyboardState['KeyS']) ry = -1;

  return {
    left: { x: lx, y: ly },
    right: { x: rx, y: ry },
  };
}

export function getControllerMapping() {
  return controllerMapping;
}
