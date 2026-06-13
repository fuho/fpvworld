// Schema / sanity guard for every drone JSON shipped in frontend/drones/.
//
// These files are loaded at runtime through add_drone_from_json (wasm), so a
// missing field or a typo must fail here in CI, not in the browser. The field
// list mirrors rust/tests/drone_json_schema.rs (DroneConfig); note the Rust
// integration test only covers 5 of these, while this test covers ALL of them.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const dronesDir = join(here, '..', 'drones');

const files = readdirSync(dronesDir).filter(f => f.endsWith('.json')).sort();

function load(name) {
  return JSON.parse(readFileSync(join(dronesDir, name), 'utf8'));
}

// Top-level DroneConfig fields that have no serde default (must be present).
const REQUIRED_TOP = [
  'name', 'frame', 'motors', 'props', 'battery', 'esc',
  'total_mass_g', 'drag_coefficient', 'cross_sectional_area',
];

describe('drone JSON library', () => {
  it('ships exactly the 11 expected drones', () => {
    expect(files).toEqual([
      'air65.json', 'chimera7_pro.json', 'cinelog35.json', 'cinelog35_v2.json',
      'evoque_f6.json', 'ft5_mkii.json', 'helion10.json', 'micro_whoop.json',
      'mini_freestyle.json', 'nazgul5_v3.json', 'toothpick_3in.json',
    ]);
  });

  it('every file is valid JSON', () => {
    for (const f of files) {
      expect(() => load(f), `${f} must parse`).not.toThrow();
    }
  });
});

describe.each(files)('%s', (file) => {
  const d = load(file);

  it('has all required top-level fields', () => {
    for (const key of REQUIRED_TOP) {
      expect(d, `${file} missing ${key}`).toHaveProperty(key);
    }
  });

  it('name is a non-empty string', () => {
    expect(typeof d.name).toBe('string');
    expect(d.name.length).toBeGreaterThan(0);
  });

  it('is a quad: 4 motors with directions [1, -1, 1, -1]', () => {
    expect(Array.isArray(d.motors)).toBe(true);
    expect(d.motors).toHaveLength(4);
    expect(d.motors.map(m => m.direction)).toEqual([1, -1, 1, -1]);
  });

  it('each motor has position / max_thrust / kv / direction', () => {
    for (const m of d.motors) {
      expect(Array.isArray(m.position)).toBe(true);
      expect(m.position).toHaveLength(3); // DVec3 serializes as [x, y, z]
      expect(typeof m.max_thrust).toBe('number');
      expect(m.max_thrust).toBeGreaterThan(0);
      expect(typeof m.kv).toBe('number');
      expect([1, -1]).toContain(m.direction);
    }
  });

  it('motor layout is the symmetric +-45 deg X (matches drone_json_schema.rs)', () => {
    const half = d.frame.wheelbase_m / 2;
    const expect45 = half * Math.cos(Math.PI / 4);
    let sx = 0, sy = 0, sz = 0;
    for (const m of d.motors) {
      const [x, y, z] = m.position;
      expect(Math.abs(Math.abs(x) - expect45)).toBeLessThan(1e-4);
      expect(Math.abs(Math.abs(y) - expect45)).toBeLessThan(1e-4);
      expect(z).toBe(0); // motors sit in the disc plane
      sx += x; sy += y; sz += z;
    }
    // Symmetric layout: positions sum to ~zero.
    expect(Math.hypot(sx, sy, sz)).toBeLessThan(1e-6);
  });

  it('frame has wheelbase / arm_length / weight', () => {
    expect(typeof d.frame.wheelbase_m).toBe('number');
    expect(d.frame.wheelbase_m).toBeGreaterThan(0);
    expect(typeof d.frame.arm_length_m).toBe('number');
    expect(typeof d.frame.weight_g).toBe('number');
  });

  it('battery has cell_count / capacity_mah / c_rating', () => {
    expect(Number.isInteger(d.battery.cell_count)).toBe(true);
    expect(d.battery.cell_count).toBeGreaterThan(0);
    expect(d.battery.capacity_mah).toBeGreaterThan(0);
    expect(d.battery.c_rating).toBeGreaterThan(0);
  });

  it('props have diameter / pitch / blade_count', () => {
    expect(d.props.diameter_m).toBeGreaterThan(0);
    expect(typeof d.props.pitch).toBe('number');
    expect(Number.isInteger(d.props.blade_count)).toBe(true);
    expect(d.props.blade_count).toBeGreaterThanOrEqual(2);
  });

  it('esc has the four throttle/curve fields', () => {
    for (const key of ['deadband', 'min_throttle', 'max_throttle', 'throttle_curve', 'response_time']) {
      expect(typeof d.esc[key], `${file} esc.${key}`).toBe('number');
    }
  });

  it('thrust-to-weight ratio clears the 1.5 hover-sanity bar', () => {
    const thrust = d.motors.reduce((s, m) => s + m.max_thrust, 0);
    const massKg = d.total_mass_g / 1000;
    const twr = thrust / (massKg * 9.81);
    expect(twr, `${file} TWR ${twr.toFixed(2)}`).toBeGreaterThan(1.5);
  });

  it('fc tune (rates + pid) is present and well-formed when given', () => {
    // fc has a serde default, but every shipped drone carries an explicit tune.
    expect(d.fc).toBeDefined();
    const CURVES = ['betaflight', 'raceflight', 'kiss', 'actual', 'quick'];
    for (const axis of ['roll', 'pitch', 'yaw']) {
      expect(d.fc.pid[axis], `${file} fc.pid.${axis}`).toBeDefined();
      expect(typeof d.fc.pid[axis].p).toBe('number');
      expect(typeof d.fc.pid[axis].ff).toBe('number');
      const r = d.fc.rates[axis];
      expect(r, `${file} fc.rates.${axis}`).toBeDefined();
      // Rates are the raw Betaflight integers (0-255); a fractional or
      // out-of-range value would be rejected by the wasm u8 deserialize.
      expect(CURVES, `${file} ${axis} curve`).toContain(r.curve);
      for (const key of ['rc_rate', 'rc_expo', 'super_rate']) {
        const v = r[key];
        expect(Number.isInteger(v), `${file} ${axis}.${key} integer`).toBe(true);
        expect(v >= 0 && v <= 255, `${file} ${axis}.${key} in 0..255`).toBe(true);
      }
      expect(r.rc_expo <= 100, `${file} ${axis}.rc_expo <= 100`).toBe(true);
    }
  });
});
