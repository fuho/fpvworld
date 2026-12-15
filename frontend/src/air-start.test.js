import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { initSync, WasmSimulation } from '../../rust/pkg/fpv_physics.js';
import { getJsonDrone, listJsonDrones } from './drone-library.js';
import { airStartThrottle } from './air-start.js';

initSync({ module: readFileSync(new URL('../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

it.each(listJsonDrones())('releases %s within 35 cm of its air start for the first second', key => {
  const sim = new WasmSimulation();
  try {
    const drone = sim.add_drone_from_json(JSON.stringify(getJsonDrone(key)));
    const rc = sim.add_controller();
    sim.bind_controller(rc, drone);
    sim.set_drone_position(drone, 0, 0, 80);
    const before = sim.get_drone_state(drone);
    const throttle = airStartThrottle(WasmSimulation, sim.get_drone_config(drone));
    expect(sim.get_drone_state(drone)).toEqual(before);
    sim.arm_drone(drone);
    sim.set_controller_input(rc, throttle, 0, 0, 0, true, -1, 1);
    let drift = 0;
    for (let i = 1; i <= 1000; i++) {
      sim.step(0.001);
      if (i % 20 === 0) drift = Math.max(drift, Math.abs(sim.get_drone_state(drone).position.z - 80));
    }
    expect(drift, 'throttle ' + throttle).toBeLessThan(0.35);
  } finally {
    sim.free();
  }
});
