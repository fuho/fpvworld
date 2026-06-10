import { initWasm, getSim } from './wasm-bridge.js';
import { initInput, readInput, consumeJustPressed, getControllerMapping, setAxisMultiplier } from './input.js';
import { updateControllerPanel } from './controller-mapping.js';
import { Renderer } from './renderer.js';
import { updateUI } from './ui.js';
import { toggleTuningPanel } from './tuning-panel.js';

const PHYSICS_DT = 1.0 / 1000.0;
const MAX_FRAME_DT = 0.05;

let sim = null;
let renderer = null;
let activeDroneId = 0;
let controllerId = 0;
let armed = false;
let accumulator = 0;
let lastTime = 0;
let droneConfigs = [];
let droneNames = [];

// Spread the drones out at spawn so they don't overlap at the origin.
function spawnX(droneId) {
  return (droneId - 1) * 1.5;
}

async function main() {
  sim = await initWasm();
  initInput();

  const canvas = document.getElementById('canvas');
  renderer = new Renderer(canvas);

  const presets = ['micro_whoop', 'cinelog35', 'mini_freestyle'];
  for (let i = 0; i < presets.length; i++) {
    const droneId = sim.add_drone(presets[i]);
    const config = sim.get_drone_config(droneId);
    droneConfigs.push(config);
    droneNames.push(config.name);
    renderer.addDrone(droneId, config);
    sim.set_drone_position(droneId, spawnX(i), 0, 0);
  }

  controllerId = sim.add_controller();
  sim.bind_controller(controllerId, 0);

  document.getElementById('pitch-multiplier').addEventListener('change', (e) => {
    setAxisMultiplier('pitch', parseFloat(e.target.value));
  });
  document.getElementById('roll-multiplier').addEventListener('change', (e) => {
    setAxisMultiplier('roll', parseFloat(e.target.value));
  });
  document.getElementById('yaw-multiplier').addEventListener('change', (e) => {
    setAxisMultiplier('yaw', parseFloat(e.target.value));
  });

  document.getElementById('loading').style.display = 'none';

  lastTime = performance.now() / 1000;
  requestAnimationFrame(gameLoop);
}

function gameLoop(now) {
  const currentTime = now / 1000;
  let frameDt = currentTime - lastTime;
  lastTime = currentTime;

  if (frameDt > MAX_FRAME_DT) frameDt = MAX_FRAME_DT;
  accumulator += frameDt;

  const gamepad = navigator.getGamepads ? navigator.getGamepads()[0] : null;
  const mapping = getControllerMapping();

  if (mapping) {
    updateControllerPanel(gamepad, mapping);
  }

  const input = readInput();
  const actions = consumeJustPressed();

  let gamepadActions = {};
  if (gamepad && mapping) {
    gamepadActions = mapping.getButtonActions(gamepad);
  }

  const mergedActions = { ...gamepadActions, ...actions };

  if (mergedActions.toggleArm) {
    armed = !armed;
    if (armed) {
      sim.arm_drone(activeDroneId);
    } else {
      sim.disarm_drone(activeDroneId);
    }
  }

  if (mergedActions.reset) {
    sim.reset_drone(activeDroneId);
    sim.set_drone_position(activeDroneId, spawnX(activeDroneId), 0, 0);
    armed = false;
  }

  if (mergedActions.switchCamera) {
    renderer.switchCamera();
  }

  if (mergedActions.toggleEngine) {
    const current = sim.get_drone_engine(activeDroneId);
    sim.set_drone_engine(activeDroneId, current === 'simple' ? 'realistic' : 'simple');
  }

  if (mergedActions.toggleTuning) {
    toggleTuningPanel(
      () => sim.get_drone_config(activeDroneId),
      (cfg) => {
        sim.set_drone_config(activeDroneId, JSON.stringify(cfg));
        droneConfigs[activeDroneId] = sim.get_drone_config(activeDroneId);
      },
    );
  }

  if (mergedActions.cameraAnglePresetUp && mapping) {
    mapping.cameraAnglePresetUp();
  }

  if (mergedActions.cameraAnglePresetDown && mapping) {
    mapping.cameraAnglePresetDown();
  }

  for (let i = 0; i < 3; i++) {
    const actionKey = `selectDrone${i}`;
    if (mergedActions[actionKey] && i < droneConfigs.length) {
      sim.disarm_drone(activeDroneId); // leave the previous drone disarmed
      activeDroneId = i;
      armed = false;
      sim.disarm_drone(activeDroneId);
      // Steer the controller at the newly selected drone.
      sim.bind_controller(controllerId, activeDroneId);
    }
  }

  input.armed = armed;
  sim.set_controller_input(
    controllerId,
    input.throttle,
    input.yaw,
    input.pitch,
    input.roll,
    input.armed,
    input.aux1,
    input.aux2,
  );

  while (accumulator >= PHYSICS_DT) {
    sim.step(PHYSICS_DT);
    accumulator -= PHYSICS_DT;
  }

  renderer.setActiveDrone(activeDroneId);

  const droneIds = sim.list_drones();
  for (const id of droneIds) {
    const state = sim.get_drone_state(id);
    const config = droneConfigs[id];
    renderer.updateDrone(id, state, config);
  }

  if (mapping) {
    renderer.setCameraAngle(mapping.getCameraAngle());
  }

  const activeState = sim.get_drone_state(activeDroneId);
  const activeConfig = droneConfigs[activeDroneId];
  if (activeState && activeConfig) {
    renderer.updateDebugView(activeState, activeConfig);
  }

  updateUI(
    activeState,
    droneNames[activeDroneId] || 'Unknown',
    renderer.getCameraMode(),
    armed,
    mapping ? mapping.getCameraAngle() : 30,
    sim.get_drone_engine(activeDroneId),
  );

  renderer.render();
  renderer.renderDebug();

  requestAnimationFrame(gameLoop);
}

main().catch(console.error);
