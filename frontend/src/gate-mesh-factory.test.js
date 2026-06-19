import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  createGateMesh, resolveGateAccent, gateOrderHue, isFinishGate,
} from './gate-mesh-factory.js';

// Collect every material in a gate subtree (de-duped), so a test can assert on
// the whole frame's look regardless of how many bars/children it has.
function materialsOf(mesh) {
  const out = new Set();
  mesh.traverse((o) => { if (o.material) out.add(o.material); });
  return [...out];
}

describe('gateOrderHue', () => {
  it('returns a 0xRRGGBB int in range', () => {
    const c = gateOrderHue(0, 5);
    expect(Number.isInteger(c)).toBe(true);
    expect(c).toBeGreaterThanOrEqual(0);
    expect(c).toBeLessThanOrEqual(0xffffff);
  });

  it('gives distinct colours to first and last gate (never wraps back)', () => {
    const first = gateOrderHue(0, 6);
    const last = gateOrderHue(5, 6);
    expect(first).not.toBe(last);
  });

  it('is deterministic', () => {
    expect(gateOrderHue(2, 7)).toBe(gateOrderHue(2, 7));
  });

  it('tolerates a zero/negative count without throwing', () => {
    expect(() => gateOrderHue(0, 0)).not.toThrow();
  });
});

describe('isFinishGate', () => {
  it('is true only for the finish type', () => {
    expect(isFinishGate({ type: 'finish' })).toBe(true);
    expect(isFinishGate({ type: 'square' })).toBe(false);
    expect(isFinishGate({ type: 'round' })).toBe(false);
    expect(isFinishGate(null)).toBe(false);
    expect(isFinishGate({})).toBe(false);
  });
});

describe('resolveGateAccent', () => {
  const base = { type: 'square' };

  it('uses an explicit gate.accent over everything else', () => {
    const c = resolveGateAccent({ ...base, accent: 0x123456 }, { themeColor: 0xffffff, index: 0, count: 4 });
    expect(c).toBe(0x123456);
  });

  it('uses gate.color as an alias for accent', () => {
    expect(resolveGateAccent({ ...base, color: 0xabcdef })).toBe(0xabcdef);
  });

  it('falls back to the course theme when the gate has no colour', () => {
    expect(resolveGateAccent(base, { themeColor: 0x00ff00, index: 1, count: 4 })).toBe(0x00ff00);
  });

  it('falls back to the order gradient when no colour and no theme', () => {
    expect(resolveGateAccent(base, { index: 2, count: 5 })).toBe(gateOrderHue(2, 5));
  });

  it('falls back to a sensible default with no opts at all (backward-compatible)', () => {
    const c = resolveGateAccent(base);
    expect(Number.isInteger(c)).toBe(true);
    expect(c).toBeGreaterThan(0); // a real bright colour, not black
  });

  it('always returns the white-hot hero colour for the finish gate', () => {
    const c = resolveGateAccent({ type: 'finish', accent: 0x123456 }, { themeColor: 0x00ff00, index: 0, count: 3 });
    expect(c).toBe(0xffffff);
  });

  it('accepts a THREE.Color-style hex string as an explicit colour', () => {
    expect(resolveGateAccent({ ...base, accent: '#ff0000' })).toBe(0xff0000);
  });
});

describe('createGateMesh — LED look', () => {
  const sq = { type: 'square', radius_m: 1, tube_radius_m: 0.08, yaw_rad: 0 };

  it('builds an emissive material for a fly-through gate', () => {
    const mesh = createGateMesh(sq, { themeColor: 0x00aaff });
    const mats = materialsOf(mesh);
    expect(mats.length).toBeGreaterThan(0);
    const m = mats[0];
    expect(m.emissive).toBeDefined();
    expect(m.emissiveIntensity).toBeGreaterThan(0);
    // The emissive colour matches the resolved accent (theme here).
    expect(m.emissive.getHex()).toBe(0x00aaff);
  });

  it('stashes the resolved accent on userData for the editor to restore', () => {
    const mesh = createGateMesh(sq, { themeColor: 0x00aaff });
    expect(mesh.userData.accentColor).toBe(0x00aaff);
  });

  it('keeps a tintable .material.color on the primary object (editor contract)', () => {
    const mesh = createGateMesh(sq, {});
    expect(mesh.material).toBeDefined();
    expect(mesh.material.color).toBeInstanceOf(THREE.Color);
  });

  it('renders the finish gate brighter than a normal gate (hero treatment)', () => {
    const normal = createGateMesh(sq, { themeColor: 0x00aaff });
    const finish = createGateMesh({ type: 'finish', radius_m: 1.83, tube_radius_m: 0.1, yaw_rad: 0 }, {});
    const ni = materialsOf(normal)[0].emissiveIntensity;
    const fi = materialsOf(finish).find(m => m.emissive.getHex() === 0xffffff).emissiveIntensity;
    expect(fi).toBeGreaterThan(ni);
  });

  it('gives the finish gate the white-hot hero accent regardless of theme', () => {
    const finish = createGateMesh({ type: 'finish', radius_m: 1.83, tube_radius_m: 0.1, yaw_rad: 0 }, { themeColor: 0xff0000 });
    expect(finish.userData.accentColor).toBe(0xffffff);
  });

  it('builds a glowing side-coloured panel for a flag turn marker', () => {
    const flag = createGateMesh({ type: 'flag', side: 'right', radius_m: 1, tube_radius_m: 0.06, yaw_rad: 0 }, {});
    const mats = materialsOf(flag);
    // One of the materials is the side-colour panel and it is emissive.
    const glowing = mats.find(m => m.emissive && m.emissive.getHex() === 0xffcc33);
    expect(glowing).toBeDefined();
    expect(glowing.emissiveIntensity).toBeGreaterThan(0);
    expect(flag.userData.accentColor).toBe(0xffcc33);
  });

  it('still builds round / shaped gates with emissive accents', () => {
    for (const type of ['round', 'tri', 'penta', 'hexa']) {
      const mesh = createGateMesh({ type, radius_m: 1, tube_radius_m: 0.08, yaw_rad: 0 }, { themeColor: 0x33ff88 });
      const m = materialsOf(mesh)[0];
      expect(m.emissive.getHex()).toBe(0x33ff88);
    }
  });
});
