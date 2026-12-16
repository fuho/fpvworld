/**
 * drone-mesh-factory.test.js
 *
 * Phase A: characterization tests for bodyBoxHeight (pure math, no THREE) and
 * smoke tests for buildDroneMesh (THREE-bound, tested via geometry/structure
 * assertions — no WebGL renderer required since THREE geometry creation is pure JS).
 */

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { bodyBoxHeight, buildDroneMesh } from './drone-mesh-factory.js';
import { bodyBoxLength } from './drone-mesh-helpers.js';
import { applyFpvProjection } from './fpv-camera-helpers.js';

// ---------------------------------------------------------------------------
// Minimal drone config fixture (mirrors nazgul5_v3.json structure)
// ---------------------------------------------------------------------------
const NAZGUL5_CONFIG = {
  name: 'iFlight Nazgul5 V3',
  frame: { wheelbase_m: 0.245, arm_length_m: 0.1225, weight_g: 180.0 },
  motors: [
    { kv: 1800, position: [0.086621, 0.086621, 0.0], direction: 1, max_thrust: 15.72, weight_g: 33.8, resistance_ohm: 0.1423, rotor_inertia_kg_m2: 6.5e-6, idle_current_a: 0.0 },
    { kv: 1800, position: [-0.086621, 0.086621, 0.0], direction: -1, max_thrust: 15.72, weight_g: 33.8, resistance_ohm: 0.1423, rotor_inertia_kg_m2: 6.5e-6, idle_current_a: 0.0 },
    { kv: 1800, position: [-0.086621, -0.086621, 0.0], direction: 1, max_thrust: 15.72, weight_g: 33.8, resistance_ohm: 0.1423, rotor_inertia_kg_m2: 6.5e-6, idle_current_a: 0.0 },
    { kv: 1800, position: [0.086621, -0.086621, 0.0], direction: -1, max_thrust: 15.72, weight_g: 33.8, resistance_ohm: 0.1423, rotor_inertia_kg_m2: 6.5e-6, idle_current_a: 0.0 },
  ],
  props: { diameter_m: 0.1295, pitch: 3.5, blade_count: 3 },
  battery: { cell_count: 6, capacity_mah: 1400, c_rating: 150 },
  esc: { deadband: 0.03, min_throttle: 0.05, max_throttle: 1.0, throttle_curve: 1.0, response_time: 0.003, braking: 0.0 },
  total_mass_g: 652.0,
  drag_coefficient: 1.2,
  cross_sectional_area: 0.01,
  drag_areas_m2: [0.005, 0.005, 0.013],
  camera: { fov_deg: 171.0, format: '4:3' },
};

// A minimal config with no drag_areas_m2 (fallback path).
const MINIMAL_CONFIG = {
  frame: { wheelbase_m: 0.2 },
  motors: [
    { kv: 2300, position: [0.07, 0.07, 0.0], direction: 1 },
    { kv: 2300, position: [-0.07, 0.07, 0.0], direction: -1 },
    { kv: 2300, position: [-0.07, -0.07, 0.0], direction: 1 },
    { kv: 2300, position: [0.07, -0.07, 0.0], direction: -1 },
  ],
  props: { diameter_m: 0.10, pitch: 3.0, blade_count: 3 },
  battery: { cell_count: 4, capacity_mah: 1300, c_rating: 100 },
  camera: undefined,
};

// ---------------------------------------------------------------------------
// bodyBoxHeight — pure math, no THREE dependency
// ---------------------------------------------------------------------------

describe('bodyBoxHeight', () => {
  it('returns a number', () => {
    expect(typeof bodyBoxHeight(NAZGUL5_CONFIG)).toBe('number');
  });

  it('is positive for a valid config', () => {
    expect(bodyBoxHeight(NAZGUL5_CONFIG)).toBeGreaterThan(0);
  });

  it('falls back to wheelbase * 0.12 when drag_areas_m2 is absent', () => {
    const cfg = { frame: { wheelbase_m: 0.2 } };
    // No drag_areas_m2 → h = wb * 0.12, then clamped to [wb*0.08, wb*0.6].
    // 0.2 * 0.12 = 0.024, within [0.016, 0.12] → 0.024.
    expect(bodyBoxHeight(cfg)).toBeCloseTo(0.024, 8);
  });

  it('computes sqrt formula from drag_areas_m2 when all three are > 0', () => {
    const cfg = { frame: { wheelbase_m: 0.245 }, drag_areas_m2: [0.005, 0.005, 0.013] };
    // h = sqrt((0.005 * 0.005) / 0.013)
    const expected = Math.sqrt((0.005 * 0.005) / 0.013);
    expect(bodyBoxHeight(cfg)).toBeCloseTo(expected, 8);
  });

  it('clamps to wb * 0.08 minimum', () => {
    // Give tiny drag areas so h would be < wb * 0.08.
    const cfg = { frame: { wheelbase_m: 1.0 }, drag_areas_m2: [0.0001, 0.0001, 0.1] };
    const unclamped = Math.sqrt((0.0001 * 0.0001) / 0.1); // ~0.000316
    expect(unclamped).toBeLessThan(1.0 * 0.08);
    expect(bodyBoxHeight(cfg)).toBeCloseTo(1.0 * 0.08, 8);
  });

  it('clamps to wb * 0.6 maximum', () => {
    // Give drag areas so h would be > wb * 0.6.
    const cfg = { frame: { wheelbase_m: 0.1 }, drag_areas_m2: [0.1, 0.1, 0.001] };
    const unclamped = Math.sqrt((0.1 * 0.1) / 0.001); // ~3.16
    expect(unclamped).toBeGreaterThan(0.1 * 0.6);
    expect(bodyBoxHeight(cfg)).toBeCloseTo(0.1 * 0.6, 8);
  });

  it('falls back when only some drag_areas_m2 entries are zero', () => {
    // If any of [0] [1] [2] is zero, the sqrt path is skipped.
    const cfg = { frame: { wheelbase_m: 0.2 }, drag_areas_m2: [0.005, 0, 0.013] };
    // Falls back to wb * 0.12
    expect(bodyBoxHeight(cfg)).toBeCloseTo(0.2 * 0.12, 8);
  });

  it('is scale-invariant with wheelbase (proportional output)', () => {
    const a = bodyBoxHeight({ frame: { wheelbase_m: 0.2 } });
    const b = bodyBoxHeight({ frame: { wheelbase_m: 0.4 } });
    expect(b / a).toBeCloseTo(2.0, 6);
  });
});

// ---------------------------------------------------------------------------
// buildDroneMesh — THREE-bound smoke + characterization tests
// ---------------------------------------------------------------------------

describe('buildDroneMesh', () => {
  it('is exported as a function', () => {
    expect(typeof buildDroneMesh).toBe('function');
  });

  it('returns a THREE.Group', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    expect(group).toBeInstanceOf(THREE.Group);
  });

  it('group has children (arms, motors, discs, body, gimbal)', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    // 4 motors × 3 pieces (arm, motor, disc) + body + gimbal = 14 children
    expect(group.children.length).toBeGreaterThanOrEqual(5);
  });

  it('populates userData.motorVisuals with one entry per motor', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    expect(Array.isArray(group.userData.motorVisuals)).toBe(true);
    expect(group.userData.motorVisuals).toHaveLength(NAZGUL5_CONFIG.motors.length);
  });

  it('each motorVisual has required fields', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    for (const mv of group.userData.motorVisuals) {
      expect(mv).toHaveProperty('disc');
      expect(mv).toHaveProperty('bladeMesh', null); // blade not yet attached
      expect(mv).toHaveProperty('direction');
      expect(mv).toHaveProperty('maxRpm');
      expect(mv).toHaveProperty('spinAngle', 0);
      expect(mv).toHaveProperty('baseColor');
      expect(mv).toHaveProperty('propScale');
      expect(mv.disc).toBeInstanceOf(THREE.Mesh);
    }
  });

  it('motorVisual.maxRpm is >= 1 (floored to guard divide)', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    for (const mv of group.userData.motorVisuals) {
      expect(mv.maxRpm).toBeGreaterThanOrEqual(1);
    }
  });

  it('motorVisual.direction mirrors motor.direction sign', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    const dirs = NAZGUL5_CONFIG.motors.map(m => Math.sign(m.direction) || 1);
    for (let i = 0; i < dirs.length; i++) {
      expect(group.userData.motorVisuals[i].direction).toBe(dirs[i]);
    }
  });

  it('motorVisual.propScale equals diameter_m * renderScale', () => {
    const RS = 1.5;
    const group = buildDroneMesh(NAZGUL5_CONFIG, RS, 1280, 720);
    for (const mv of group.userData.motorVisuals) {
      expect(mv.propScale).toBeCloseTo(NAZGUL5_CONFIG.props.diameter_m * RS, 8);
    }
  });

  it('populates userData.gimbal as a THREE.Group', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    expect(group.userData.gimbal).toBeInstanceOf(THREE.Group);
  });

  it('populates userData.fpvCamera as a THREE.PerspectiveCamera', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    expect(group.userData.fpvCamera).toBeInstanceOf(THREE.PerspectiveCamera);
  });

  it('populates userData.coneMesh as a THREE.Mesh', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    expect(group.userData.coneMesh).toBeInstanceOf(THREE.Mesh);
  });

  it('the lens sits inside the top contact surface without an extra resting lift', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    const { fpvCamera } = group.userData;
    const lens = fpvCamera.getWorldPosition(new THREE.Vector3());
    expect(lens.z).toBeGreaterThan(0);
    expect(lens.z + fpvCamera.userData.lensClearance).toBeCloseTo(bodyBoxHeight(NAZGUL5_CONFIG) / 2, 8);
    expect(group.userData).not.toHaveProperty('groundOffset');
  });

  it('userData.targetCameraAngle equals currentCameraAngle at build time', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    expect(group.userData.targetCameraAngle).toBe(group.userData.currentCameraAngle);
  });

  it('spin discs start with opacity 0 (invisible at rest)', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    for (const mv of group.userData.motorVisuals) {
      expect(mv.disc.material.opacity).toBe(0);
    }
  });

  it('spin discs have depthWrite false (translucent blend)', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    for (const mv of group.userData.motorVisuals) {
      expect(mv.disc.material.depthWrite).toBe(false);
    }
  });

  it('discs have renderOrder 2', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    for (const mv of group.userData.motorVisuals) {
      expect(mv.disc.renderOrder).toBe(2);
    }
  });

  it('keeps every clip corner clear of walls and ceilings across tilt and in-flight FOV edits', () => {
    const short = { ...NAZGUL5_CONFIG, drag_areas_m2: [0.002, 0.02, 0.01] };
    for (const cfg of [NAZGUL5_CONFIG, MINIMAL_CONFIG, short]) {
      const { gimbal, fpvCamera: cam } = buildDroneMesh(cfg, 1, 1280, 720).userData;
      for (const fov of [70, 120, 171, 178]) {
        cam.userData.fovDeg = fov;
        applyFpvProjection(cam, 1280, 720);
        expect(cam.near).toBeGreaterThan(0);
        for (const tilt of [-10, 0, 30, 50]) {
          gimbal.rotation.x = THREE.MathUtils.degToRad(tilt);
          gimbal.updateMatrixWorld(true);
          for (const x of [-1, 1]) for (const y of [-1, 1]) {
            const p = new THREE.Vector3(x, y, -1).unproject(cam);
            expect(Math.abs(p.x)).toBeLessThan(cfg.frame.wheelbase_m * 0.15);
            expect(Math.abs(p.y)).toBeLessThan(bodyBoxLength(cfg) / 2);
            expect(Math.abs(p.z)).toBeLessThan(bodyBoxHeight(cfg) / 2);
          }
        }
      }
    }
  });

  it('scales the camera mount and its clearance with renderScale', () => {
    const g1 = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    const g2 = buildDroneMesh(NAZGUL5_CONFIG, 2.0, 1280, 720);
    expect(g2.userData.gimbal.position.z).toBeCloseTo(g1.userData.gimbal.position.z * 2, 6);
    expect(g2.userData.fpvCamera.userData.lensClearance)
      .toBeCloseTo(g1.userData.fpvCamera.userData.lensClearance * 2, 6);
  });

  it('works with a minimal config (no camera, no drag_areas_m2)', () => {
    expect(() => buildDroneMesh(MINIMAL_CONFIG, 1.0, 1280, 720)).not.toThrow();
  });

  it('minimal config returns a valid group with motor visuals', () => {
    const group = buildDroneMesh(MINIMAL_CONFIG, 1.0, 1280, 720);
    expect(group).toBeInstanceOf(THREE.Group);
    expect(group.userData.motorVisuals).toHaveLength(MINIMAL_CONFIG.motors.length);
  });

  it('camera angle defaults to 30 deg when camera config is absent', () => {
    const group = buildDroneMesh(MINIMAL_CONFIG, 1.0, 1280, 720);
    // normalizeCameraConfig(undefined) returns angleDeg:30
    expect(group.userData.targetCameraAngle).toBe(30);
  });

  it('returns independent groups on multiple calls (no shared mutable state)', () => {
    const g1 = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    const g2 = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    expect(g1).not.toBe(g2);
    expect(g1.userData.motorVisuals).not.toBe(g2.userData.motorVisuals);
    expect(g1.userData.fpvCamera).not.toBe(g2.userData.fpvCamera);
  });

  it('orients DetailedDroneChassis upright (+Z up) and forward (+Y nose) in physics frame', () => {
    const group = buildDroneMesh(NAZGUL5_CONFIG, 1.0, 1280, 720);
    const chassis = group.getObjectByName('DetailedDroneChassis');
    expect(chassis).toBeTruthy();
    chassis.updateMatrixWorld(true);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(chassis.quaternion);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(chassis.quaternion);
    expect(up.z).toBeCloseTo(1, 5);
    expect(fwd.y).toBeCloseTo(1, 5);
  });
});
