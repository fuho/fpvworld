/**
 * compile-to-drone.js — compile a builder Assembly into a valid drone JSON.
 *
 * Base craft: ft5_mkii.json (5" freestyle).
 * Only frame, battery, total_mass_g, motor positions are overridden from the
 * assembly. All other fields (props, esc, fc, drag, camera) are inherited.
 */

// Inline base values from ft5_mkii.json to avoid JSON import assertion issues
// (works in both Vite bundler and Node/vitest environments).
const BASE = {
  name: 'T-Motor FT5 MKII V2 HD',
  frame: { wheelbase_m: 0.232, arm_length_m: 0.116, weight_g: 126.6 },
  motors: [
    { kv: 1950.0, position: [0.082024, 0.082024, 0.0],  direction:  1, max_thrust: 14.57, weight_g: 32.0, resistance_ohm: 0.1119, rotor_inertia_kg_m2: 5.5e-6, idle_current_a: 0.0 },
    { kv: 1950.0, position: [-0.082024, 0.082024, 0.0], direction: -1, max_thrust: 14.57, weight_g: 32.0, resistance_ohm: 0.1119, rotor_inertia_kg_m2: 5.5e-6, idle_current_a: 0.0 },
    { kv: 1950.0, position: [-0.082024, -0.082024, 0.0],direction:  1, max_thrust: 14.57, weight_g: 32.0, resistance_ohm: 0.1119, rotor_inertia_kg_m2: 5.5e-6, idle_current_a: 0.0 },
    { kv: 1950.0, position: [0.082024, -0.082024, 0.0], direction: -1, max_thrust: 14.57, weight_g: 32.0, resistance_ohm: 0.1119, rotor_inertia_kg_m2: 5.5e-6, idle_current_a: 0.0 },
  ],
  props: { diameter_m: 0.1245, pitch: 4.3, blade_count: 3 },
  battery: { cell_count: 6, capacity_mah: 1300.0, c_rating: 120.0 },
  esc: { deadband: 0.03, min_throttle: 0.05, max_throttle: 1.0, throttle_curve: 1.0, response_time: 0.003, braking: 0.0 },
  total_mass_g: 720.0,
  drag_coefficient: 1.2,
  cross_sectional_area: 0.01,
  drag_areas_m2: [0.005, 0.005, 0.012],
  avionics_power_w: 10.0,
  fc: {
    rates: {
      roll:  { curve: 'actual', rc_rate: 8, rc_expo: 30, super_rate: 80 },
      pitch: { curve: 'actual', rc_rate: 8, rc_expo: 30, super_rate: 80 },
      yaw:   { curve: 'actual', rc_rate: 7, rc_expo: 25, super_rate: 50 },
    },
    pid: {
      roll:  { p: 37.0,  i: 73.0,  d: 6.0, ff: 408.0 },
      pitch: { p: 37.0,  i: 73.0,  d: 6.0, ff: 408.0 },
      yaw:   { p: 186.0, i: 283.0, d: 0.0, ff: 720.0 },
    },
    airmode: true,
    motor_idle: 0.05,
    rc_link_hz: 150.0,
  },
  camera: { fov_deg: 150.0, format: '4:3' },
};

// Per-motor template (everything except position and direction)
const MOTOR_TEMPLATE = {
  kv: 1950,
  max_thrust: 14.57,
  weight_g: 32,
  resistance_ohm: 0.1119,
  rotor_inertia_kg_m2: 5.5e-6,
  idle_current_a: 0,
};

// Motor direction pattern: FR=CW, FL=CCW, RL=CW, RR=CCW
const MOTOR_DIRECTIONS = [1, -1, 1, -1];

/**
 * Derive 4-motor positions from a wheelbase (X-config, motors at 45° from arms).
 *
 * half = wheelbase_m / 2
 * e45  = half * cos(π/4)   // = half / √2
 * Quadrant order: FR=[+,+,0], FL=[-,+,0], RL=[-,-,0], RR=[+,-,0]
 */
function deriveMotorPositions(wheelbase_m) {
  const half = wheelbase_m / 2;
  const e45 = half * Math.cos(Math.PI / 4);
  return [
    [ e45,  e45, 0.0],  // FR
    [-e45,  e45, 0.0],  // FL
    [-e45, -e45, 0.0],  // RL
    [ e45, -e45, 0.0],  // RR
  ];
}

/**
 * compileToDrone(assembly, opts) — compile a builder Assembly into a drone config.
 *
 * @param {object} assembly  - has .parts: Map<id, { part, ... }>
 *                             part has { type, params, massG, ... }
 * @param {object} opts      - optional overrides: { name }
 * @returns {object}         - complete drone config object
 */
export function compileToDrone(assembly, opts = {}) {
  // 1. Extract parts list
  const parts = [...assembly.parts.values()].map(entry => entry.part);

  // 2. Find frame part (required)
  const framePart = parts.find(p => p.type === 'frame');
  if (!framePart) {
    throw new Error('compileToDrone: assembly must contain a frame part');
  }
  const frameParams = framePart.params;

  // 3. Find battery part (optional — fall back to BASE battery)
  const batteryPart = parts.find(p => p.type === 'battery');
  const battery = batteryPart
    ? {
        cell_count:    batteryPart.params.cell_count,
        capacity_mah:  batteryPart.params.capacity_mah,
        c_rating:      batteryPart.params.c_rating,
      }
    : { ...BASE.battery };

  // 4. Derive motor positions from wheelbase
  const positions = deriveMotorPositions(frameParams.wheelbase_m);
  const motors = positions.map((position, i) => ({
    ...MOTOR_TEMPLATE,
    position,
    direction: MOTOR_DIRECTIONS[i],
  }));

  // 5. Sum all part massG for total_mass_g
  const total_mass_g = parts.reduce((sum, p) => sum + (p.massG ?? 0), 0);

  // 6. Assemble drone config
  return {
    name: opts.name ?? 'Custom Builder Drone',
    frame: {
      wheelbase_m:  frameParams.wheelbase_m,
      arm_length_m: frameParams.arm_length_m,
      weight_g:     frameParams.weight_g,
    },
    motors,
    props:                  { ...BASE.props },
    battery,
    esc:                    { ...BASE.esc },
    total_mass_g,
    drag_coefficient:       BASE.drag_coefficient,
    cross_sectional_area:   BASE.cross_sectional_area,
    drag_areas_m2:          [...BASE.drag_areas_m2],
    avionics_power_w:       BASE.avionics_power_w,
    fc:                     structuredClone ? structuredClone(BASE.fc) : JSON.parse(JSON.stringify(BASE.fc)),
    camera:                 { ...BASE.camera },
  };
}

/**
 * validateCompiledDrone(drone) — check structural/geometric constraints.
 * Returns { valid: boolean, errors: string[] }.
 */
export function validateCompiledDrone(drone) {
  const errors = [];
  const REQUIRED = ['name', 'frame', 'motors', 'props', 'battery', 'esc', 'total_mass_g', 'drag_coefficient', 'cross_sectional_area'];
  for (const k of REQUIRED) if (!(k in drone)) errors.push(`missing: ${k}`);

  if (drone.motors?.length !== 4) errors.push('must have 4 motors');

  if (drone.motors) {
    const dirs = drone.motors.map(m => m.direction);
    if (!dirs.every((d, i) => d === [1, -1, 1, -1][i])) errors.push('bad motor directions');

    const half = drone.frame?.wheelbase_m / 2;
    const e45 = half * Math.cos(Math.PI / 4);
    for (const m of drone.motors) {
      const [x, y, z] = m.position;
      if (Math.abs(Math.abs(x) - e45) > 1e-4) errors.push(`motor x ${x} vs expected ±${e45}`);
      if (Math.abs(Math.abs(y) - e45) > 1e-4) errors.push(`motor y ${y} vs expected ±${e45}`);
      if (z !== 0) errors.push(`motor z must be 0, got ${z}`);
    }

    let sx = 0, sy = 0, sz = 0;
    for (const m of drone.motors) { sx += m.position[0]; sy += m.position[1]; sz += m.position[2]; }
    if (Math.hypot(sx, sy, sz) > 1e-6) errors.push('motor positions not symmetric');
  }

  if (drone.battery) {
    if (!Number.isInteger(drone.battery.cell_count)) errors.push('battery.cell_count must be integer');
    if (drone.battery.capacity_mah <= 0) errors.push('battery.capacity_mah must be > 0');
    if (drone.battery.c_rating <= 0) errors.push('battery.c_rating must be > 0');
  }

  return { valid: errors.length === 0, errors };
}
