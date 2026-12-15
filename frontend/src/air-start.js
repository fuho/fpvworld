// Pick a throttle for releasing a stationary, level craft in mid-air. A
// thrust-to-weight estimate misses spool-up, motor curves and battery sag.
// Probe a fresh copy of the active tune, never the pilot's live simulation.
export function airStartThrottle(Simulation, config) {
  const probe = new Simulation();
  try {
    const id = probe.add_drone_from_json(JSON.stringify(config));
    const rc = probe.add_controller();
    probe.bind_controller(rc, id);
    // Find the lowest whole percent that arrests the initial descent in
    // half a second. Seven trials cover the full stick range.
    let low = 5, high = 95;
    while (high - low > 1) {
      const percent = Math.floor((high + low) / 2);
      probe.reset_drone(id);
      probe.set_drone_position(id, 0, 0, 60);
      probe.arm_drone(id);
      probe.set_controller_input(rc, percent / 100, 0, 0, 0, true, -1, 1);
      for (let i = 0; i < 500; i++) probe.step(0.001);
      if (probe.get_drone_state(id).linear_velocity.z >= 0) high = percent;
      else low = percent;
    }
    return high / 100;
  } finally {
    probe.free();
  }
}
