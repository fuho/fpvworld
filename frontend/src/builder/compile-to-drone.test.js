/**
 * compile-to-drone.test.js — unit tests for compileToDrone and validateCompiledDrone.
 *
 * Keeps tests self-contained: uses a local createPart stub if part-schema.js
 * is not yet available (parallel-agent scenario).
 */
import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Local createPart stub — mirrors the contract part-schema.js will export.
// massG is derived from params.weight_g so tests can assert on total_mass_g.
// ---------------------------------------------------------------------------
function createPart(type, params) {
  return {
    type,
    params: { ...params },
    massG: params.weight_g ?? 0,
    mountPoints: [],
    meshFactory: null,
    colliders: [],
  };
}

// ---------------------------------------------------------------------------
// Subject under test
// ---------------------------------------------------------------------------
import { compileToDrone, validateCompiledDrone } from './compile-to-drone.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a minimal mock assembly without importing assembly.js.
 * compileToDrone expects assembly.parts as a Map<id, { part }>.
 */
function makeAssembly(partsObj) {
  return {
    parts: new Map(
      Object.entries(partsObj).map(([id, part]) => [id, { part }])
    ),
  };
}

const FRAME_PARAMS = { wheelbase_m: 0.232, arm_length_m: 0.116, weight_g: 126.6 };
const BAT_PARAMS   = { cell_count: 6, capacity_mah: 1300, c_rating: 120, weight_g: 200 };

function minimalAssembly() {
  return makeAssembly({
    frame1: createPart('frame', FRAME_PARAMS),
    bat1:   createPart('battery', BAT_PARAMS),
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('compileToDrone', () => {
  it('produces a valid drone config from a minimal assembly', () => {
    const drone = compileToDrone(minimalAssembly());
    expect(drone).toBeDefined();
    expect(drone.name).toBe('Custom Builder Drone');
    expect(drone.frame).toBeDefined();
    expect(drone.motors).toHaveLength(4);
    expect(drone.props).toBeDefined();
    expect(drone.battery).toBeDefined();
    expect(drone.esc).toBeDefined();
    expect(typeof drone.total_mass_g).toBe('number');
    expect(typeof drone.drag_coefficient).toBe('number');
    expect(typeof drone.cross_sectional_area).toBe('number');
  });

  it('validateCompiledDrone returns { valid: true } for minimal assembly output', () => {
    const drone = compileToDrone(minimalAssembly());
    const result = validateCompiledDrone(drone);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('motor positions derive correctly from wheelbase_m = 0.232', () => {
    const drone = compileToDrone(minimalAssembly());
    const half = 0.232 / 2;
    const e45 = half * Math.cos(Math.PI / 4); // ≈ 0.082024

    // Verify e45 itself (so the test fails loudly if our arithmetic is wrong)
    expect(e45).toBeCloseTo(0.082024, 4);

    for (const m of drone.motors) {
      const [x, y, z] = m.position;
      expect(Math.abs(Math.abs(x) - e45)).toBeLessThan(1e-4);
      expect(Math.abs(Math.abs(y) - e45)).toBeLessThan(1e-4);
      expect(z).toBe(0.0);
    }
  });

  it('motor directions are exactly [1, -1, 1, -1]', () => {
    const drone = compileToDrone(minimalAssembly());
    const dirs = drone.motors.map(m => m.direction);
    expect(dirs).toEqual([1, -1, 1, -1]);
  });

  it('motor positions sum to < 1e-6 in magnitude', () => {
    const drone = compileToDrone(minimalAssembly());
    let sx = 0, sy = 0, sz = 0;
    for (const m of drone.motors) {
      sx += m.position[0];
      sy += m.position[1];
      sz += m.position[2];
    }
    expect(Math.hypot(sx, sy, sz)).toBeLessThan(1e-6);
  });

  it('total_mass_g is sum of all part massG (frame + battery)', () => {
    const drone = compileToDrone(minimalAssembly());
    const expected = FRAME_PARAMS.weight_g + BAT_PARAMS.weight_g; // 126.6 + 200 = 326.6
    expect(drone.total_mass_g).toBeCloseTo(expected, 5);
  });

  it('total_mass_g includes arm massG when arms are present', () => {
    const assembly = makeAssembly({
      frame1: createPart('frame',   { ...FRAME_PARAMS }),
      bat1:   createPart('battery', { ...BAT_PARAMS }),
      arm1:   createPart('arm',     { length_m: 0.116, weight_g: 15 }),
    });
    const drone = compileToDrone(assembly);
    const expected = FRAME_PARAMS.weight_g + BAT_PARAMS.weight_g + 15;
    expect(drone.total_mass_g).toBeCloseTo(expected, 5);
  });

  it('inherits props from BASE (diameter_m check)', () => {
    const drone = compileToDrone(minimalAssembly());
    // ft5_mkii props: diameter_m: 0.1245
    expect(drone.props.diameter_m).toBeCloseTo(0.1245, 4);
    expect(drone.props.blade_count).toBe(3);
  });

  it('inherits esc from BASE (deadband check)', () => {
    const drone = compileToDrone(minimalAssembly());
    // ft5_mkii esc: deadband: 0.03
    expect(drone.esc.deadband).toBeCloseTo(0.03, 5);
    expect(drone.esc.min_throttle).toBeCloseTo(0.05, 5);
  });

  it('cross-check: ft5_mkii frame params produce motor positions matching ft5_mkii', () => {
    // ft5_mkii wheelbase_m = 0.232, so e45 should be ~0.082024
    const drone = compileToDrone(minimalAssembly()); // uses wheelbase_m: 0.232
    const ft5Positions = [
      [ 0.082024,  0.082024, 0.0],
      [-0.082024,  0.082024, 0.0],
      [-0.082024, -0.082024, 0.0],
      [ 0.082024, -0.082024, 0.0],
    ];
    for (let i = 0; i < 4; i++) {
      const [cx, cy, cz] = drone.motors[i].position;
      const [fx, fy, fz] = ft5Positions[i];
      expect(Math.abs(cx - fx)).toBeLessThan(1e-4);
      expect(Math.abs(cy - fy)).toBeLessThan(1e-4);
      expect(cz).toBe(fz);
    }
  });

  it('accepts opts.name override', () => {
    const drone = compileToDrone(minimalAssembly(), { name: 'My Racing Quad' });
    expect(drone.name).toBe('My Racing Quad');
  });

  it('uses BASE battery when no battery part is in assembly', () => {
    const assembly = makeAssembly({
      frame1: createPart('frame', FRAME_PARAMS),
    });
    const drone = compileToDrone(assembly);
    // Should inherit ft5_mkii battery
    expect(drone.battery.cell_count).toBe(6);
    expect(drone.battery.capacity_mah).toBeCloseTo(1300, 1);
    expect(drone.battery.c_rating).toBeCloseTo(120, 1);
  });

  it('throws when assembly has no frame', () => {
    const assembly = makeAssembly({
      bat1: createPart('battery', BAT_PARAMS),
    });
    expect(() => compileToDrone(assembly)).toThrow(/frame/i);
  });
});

describe('validateCompiledDrone', () => {
  it('returns errors for missing required keys', () => {
    const { errors } = validateCompiledDrone({});
    expect(errors.some(e => e.includes('missing: name'))).toBe(true);
    expect(errors.some(e => e.includes('missing: frame'))).toBe(true);
    expect(errors.some(e => e.includes('missing: motors'))).toBe(true);
  });

  it('flags wrong motor count', () => {
    const drone = compileToDrone(minimalAssembly());
    drone.motors = drone.motors.slice(0, 3); // remove one motor
    const { valid, errors } = validateCompiledDrone(drone);
    expect(valid).toBe(false);
    expect(errors.some(e => e.includes('4 motors'))).toBe(true);
  });

  it('flags bad motor directions', () => {
    const drone = compileToDrone(minimalAssembly());
    drone.motors[0].direction = -1; // should be 1
    const { valid, errors } = validateCompiledDrone(drone);
    expect(valid).toBe(false);
    expect(errors.some(e => e.includes('direction'))).toBe(true);
  });
});
