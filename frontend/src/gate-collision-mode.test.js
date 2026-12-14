import { describe, it, expect } from 'vitest';
import {
  LS_KEY_GATE_COLLISION,
  normalizeGateCollisionMode,
  loadGateCollisionMode,
  saveGateCollisionMode,
  areGatesVirtual,
} from './gate-collision-mode.js';
import { GATE_TYPES, POLYGON_SIDES, gateShape, insideOpening } from './gate-types.js';
import { createGateMesh } from './gate-mesh-factory.js';
import { createGantryCrane } from './assets/verticality.js';

function makeStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

describe('gate-collision-mode', () => {
  it('defaults to auto and normalizes invalid inputs', () => {
    const store = makeStore();
    expect(loadGateCollisionMode(store)).toBe('auto');
    expect(normalizeGateCollisionMode('bogus')).toBe('auto');
    expect(normalizeGateCollisionMode('VIRTUAL')).toBe('virtual');
    expect(normalizeGateCollisionMode('physical')).toBe('physical');
  });

  it('persists saved mode to storage', () => {
    const store = makeStore();
    saveGateCollisionMode('virtual', store);
    expect(store.getItem(LS_KEY_GATE_COLLISION)).toBe('virtual');
    expect(loadGateCollisionMode(store)).toBe('virtual');
    saveGateCollisionMode('physical', store);
    expect(loadGateCollisionMode(store)).toBe('physical');
  });

  it('auto mode makes beginner and freefly virtual, intermediate/advanced/technical solid', () => {
    expect(areGatesVirtual('auto', 'beginner')).toBe(true);
    expect(areGatesVirtual('auto', 'freefly')).toBe(true);
    expect(areGatesVirtual('auto', 'intermediate')).toBe(false);
    expect(areGatesVirtual('auto', 'advanced')).toBe(false);
    expect(areGatesVirtual('auto', 'technical')).toBe(false);
  });

  it('virtual and physical modes override course category', () => {
    expect(areGatesVirtual('virtual', 'technical')).toBe(true);
    expect(areGatesVirtual('virtual', 'intermediate')).toBe(true);
    expect(areGatesVirtual('physical', 'beginner')).toBe(false);
    expect(areGatesVirtual('physical', 'freefly')).toBe(false);
  });
});

describe('octagonal gates and virtual mesh rendering', () => {
  it('registers octa as an 8-sided fly-through gate with accurate opening check', () => {
    expect(GATE_TYPES.octa.shape).toBe('octa');
    expect(POLYGON_SIDES.octa).toBe(8);
    const g = { type: 'octa', radius_m: 2.0, tube_radius_m: 0.1, yaw_rad: 0 };
    expect(gateShape(g)).toBe('octa');
    expect(insideOpening(g, [0, 0, 0])).toBe(true);
    expect(insideOpening(g, [1.5, 0, 0])).toBe(true);
    expect(insideOpening(g, [1.95, 0, 0])).toBe(false);
  });

  it('renders virtual gates as translucent holographic frames with an inner halo', () => {
    const g = { type: 'octa', radius_m: 1.8, tube_radius_m: 0.08, yaw_rad: 0 };
    const solid = createGateMesh(g, { virtual: false });
    const virt = createGateMesh(g, { virtual: true });
    expect(solid.material.transparent).toBe(false);
    expect(solid.userData.virtual).toBe(false);
    expect(virt.material.transparent).toBe(true);
    expect(virt.material.opacity).toBeLessThan(0.6);
    expect(virt.userData.virtual).toBe(true);
    expect(virt.children.length).toBeGreaterThanOrEqual(1);
  });
});

describe('createGantryCrane', () => {
  it('builds a port RTG gantry crane with hollow bay colliders', () => {
    const { group, colliders } = createGantryCrane(7);
    expect(group.children.length).toBeGreaterThan(20);
    expect(colliders.length).toBeGreaterThanOrEqual(8);
    // Verify no collider blocks the central ground container bay at (0, 0, 2)
    for (const c of colliders) {
      if (c.type === 'box') {
        const insideX = Math.abs(0 - c.center[0]) < c.half[0];
        const insideY = Math.abs(0 - c.center[1]) < c.half[1];
        const insideZ = Math.abs(2 - c.center[2]) < c.half[2];
        expect(insideX && insideY && insideZ).toBe(false);
      }
    }
  });
});
