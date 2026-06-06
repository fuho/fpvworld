import { initWasm, getSim } from './wasm-bridge.js';
import { initInput, readInput, consumeJustPressed } from './input.js';
import { Renderer } from './renderer.js';
import { updateUI } from './ui.js';

const PHYSICS_DT = 1.0 / 1000.0;
const MAX_FRAME_DT = 0.05;

let sim = null;
let renderer = null;
let activeDroneId = 0;
let armed = false;
let accumulator = 0;
let lastTime = 0;
let droneConfigs = [];
let droneNames = [];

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
  }

  sim.bind_controller(0, 0);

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

  const input = readInput();
  const actions = consumeJustPressed();

  if (actions.toggleArm) {
    armed = !armed;
    if (armed) {
      sim.arm_drone(activeDroneId);
    } else {
      sim.disarm_drone(activeDroneId);
    }
  }

  if (actions.reset) {
    sim.reset_drone(activeDroneId);
    armed = false;
  }

  if (actions.switchCamera) {
    renderer.switchCamera();
  }

  for (let i = 0; i < 3; i++) {
    const actionKey = `selectDrone${i}`;
    if (actions[actionKey] && i < droneConfigs.length) {
      activeDroneId = i;
      armed = false;
      sim.disarm_drone(activeDroneId);
    }
  }

  input.armed = armed;
  sim.set_controller_input(
    0,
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

  const droneIds = sim.list_drones();
  for (const id of droneIds) {
    const state = sim.get_drone_state(id);
    if (id === 0) {
      console.log('Drone state sample:', state);
    }
    renderer.updateDrone(id, state);
  }

  const activeState = sim.get_drone_state(activeDroneId);
  updateUI(
    activeState,
    droneNames[activeDroneId] || 'Unknown',
    renderer.getCameraMode(),
    armed,
  );

  renderer.render();

  requestAnimationFrame(gameLoop);
}

main().catch(console.error);
