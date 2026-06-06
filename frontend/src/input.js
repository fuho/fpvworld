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
  'Digit1': 'selectDrone0',
  'Digit2': 'selectDrone1',
  'Digit3': 'selectDrone2',
};

export function initInput() {
  window.addEventListener('keydown', (e) => {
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
  });

  window.addEventListener('gamepaddisconnected', (e) => {
    console.log('Gamepad disconnected:', e.gamepad.id);
  });

  // Check for already connected gamepads
  const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of gamepads) {
    if (gp) {
      console.log('Gamepad already connected:', gp.id, 'with', gp.buttons.length, 'buttons and', gp.axes.length, 'axes');
    }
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

  if (gamepad) {
    input.throttle = (gamepad.axes[3] + 1) / 2;
    input.yaw = gamepad.axes[2];
    input.pitch = -gamepad.axes[1];
    input.roll = gamepad.axes[0];

    const armButton = gamepad.buttons[0] || gamepad.buttons[1];
    input.armed = armButton ? armButton.pressed : false;
  }

  if (keyboardState['ShiftLeft'] || keyboardState['ShiftRight']) {
    input.throttle = Math.min(1, input.throttle + 0.02);
  }
  if (keyboardState['ControlLeft'] || keyboardState['ControlRight']) {
    input.throttle = Math.max(0, input.throttle - 0.02);
  }
  if (keyboardState['KeyQ']) input.yaw = -1;
  if (keyboardState['KeyE']) input.yaw = 1;
  if (keyboardState['KeyW']) input.pitch = 1;
  if (keyboardState['KeyS']) input.pitch = -1;
  if (keyboardState['KeyA']) input.roll = -1;
  if (keyboardState['KeyD']) input.roll = 1;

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

  if (gamepad) {
    return {
      left: {
        x: gamepad.axes[2],
        y: -gamepad.axes[3],
      },
      right: {
        x: gamepad.axes[0],
        y: -gamepad.axes[1],
      },
    };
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
