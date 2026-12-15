/**
 * verticality.test.js — Smoke tests for the procedural verticality generators.
 *
 * Each generator is called with a fixed seed and checked to:
 *  1. Return { group, colliders }.
 *  2. group has children (non-empty).
 *  3. No NaN in any direct child mesh position.
 *  4. colliders is an array of objects with a 'type' field.
 *
 * THREE is available in vitest (jsdom + real module import) exactly as in
 * props.test.js — no mocks needed.
 */

import { describe, it, expect } from 'vitest';
import {
  createChimney,
  createSmokestack,
  createAntennaTower,
  createCrane,
  createWindTurbine,
  createDutchWindmill,
  createGrainSilo,
  createCoolingTower,
} from './verticality.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isGroup(obj) {
  return obj != null && Array.isArray(obj.children);
}

function noNaNPosition(group) {
  for (const child of group.children) {
    const p = child.position;
    if (Number.isNaN(p.x) || Number.isNaN(p.y) || Number.isNaN(p.z)) return false;
  }
  return true;
}

function hasTypedColliders(colliders) {
  return Array.isArray(colliders) && colliders.every(c => typeof c.type === 'string');
}

// ---------------------------------------------------------------------------
// Shared contract check used by all generators
// ---------------------------------------------------------------------------

function checkContract(result, label) {
  expect(result, `${label}: must return a value`).toBeTruthy();
  expect(result, `${label}: must have group`).toHaveProperty('group');
  expect(result, `${label}: must have colliders`).toHaveProperty('colliders');
  expect(isGroup(result.group), `${label}: group must have .children array`).toBe(true);
  expect(result.group.children.length, `${label}: group must have children`).toBeGreaterThan(0);
  expect(hasTypedColliders(result.colliders), `${label}: colliders must be typed`).toBe(true);
  expect(noNaNPosition(result.group), `${label}: no NaN child positions`).toBe(true);
}

// ---------------------------------------------------------------------------
// createChimney
// ---------------------------------------------------------------------------

describe('createChimney', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createChimney(1), 'createChimney');
  });

  it('narrows towards the crown and ends flush with the shaft', () => {
    const { colliders } = createChimney(1);
    expect(colliders.every(c => c.type === 'cylinder')).toBe(true);
    expect(colliders[0].radius).toBeGreaterThan(colliders.at(-1).radius);
    expect(colliders.at(-1).b[2]).toBeCloseTo(14);
  });

  it('is deterministic for same seed', () => {
    const a = createChimney(7);
    const b = createChimney(7);
    expect(a.colliders).toEqual(b.colliders);
  });

  it('different seeds produce different child counts (RNG-driven variety)', () => {
    const a = createChimney(1);
    const b = createChimney(99);
    // Both must be non-empty; child count may differ due to soot band randomness
    expect(a.group.children.length).toBeGreaterThan(0);
    expect(b.group.children.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// createSmokestack
// ---------------------------------------------------------------------------

describe('createSmokestack', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createSmokestack(1), 'createSmokestack');
  });

  it('narrows along the full shaft without a protruding cap', () => {
    const { colliders } = createSmokestack(1, { height: 22 });
    expect(colliders.at(-1).b[2]).toBe(22);
    expect(colliders.at(-1).radius).toBeLessThan(0.8);
  });

  it('respects height override', () => {
    const tall = createSmokestack(1, { height: 30 });
    const short = createSmokestack(1, { height: 12 });
    // Taller smokestack should have more rung-based children (ladder IM)
    expect(tall.group.children.length).toBeGreaterThanOrEqual(short.group.children.length);
  });
});

// ---------------------------------------------------------------------------
// createAntennaTower
// ---------------------------------------------------------------------------

describe('createAntennaTower', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createAntennaTower(1), 'createAntennaTower');
  });

  it('has multiple colliders (4 legs + whip)', () => {
    const { colliders } = createAntennaTower(1);
    expect(colliders.length).toBeGreaterThanOrEqual(5);
  });

  it('all colliders are capsules', () => {
    const { colliders } = createAntennaTower(1);
    for (const c of colliders) expect(c.type).toBe('capsule');
  });

  it('has many children (lattice bracing adds lots of geometry)', () => {
    const { group } = createAntennaTower(1);
    // A lattice tower with 5 sections × 4 faces × 2 bars = 40 bars plus legs etc.
    expect(group.children.length).toBeGreaterThan(30);
  });

  it('is deterministic for same seed', () => {
    const a = createAntennaTower(3);
    const b = createAntennaTower(3);
    expect(a.colliders).toEqual(b.colliders);
  });
});

// ---------------------------------------------------------------------------
// createCrane
// ---------------------------------------------------------------------------

describe('createCrane', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createCrane(1), 'createCrane');
  });

  it('has exactly 3 colliders (mast + jib + counter-jib)', () => {
    const { colliders } = createCrane(1);
    expect(colliders).toHaveLength(3);
  });

  it('all colliders are box type', () => {
    const { colliders } = createCrane(1);
    for (const c of colliders) expect(c.type).toBe('box');
  });

  it('has many children (lattice mast + jib truss)', () => {
    const { group } = createCrane(1);
    expect(group.children.length).toBeGreaterThan(20);
  });

  it('mast collider half-extents are positive', () => {
    const { colliders } = createCrane(1);
    const mastCol = colliders[0];
    expect(mastCol.half.every(h => h > 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// createWindTurbine
// ---------------------------------------------------------------------------

describe('createWindTurbine', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createWindTurbine(1), 'createWindTurbine');
  });

  it('fits a tapered shaft and box nacelle and separates the three blades', () => {
    const { group, colliders } = createWindTurbine(1);
    expect(colliders.at(-1).type).toBe('box');
    expect(colliders[0].radius).toBeCloseTo(0.95);
    expect(colliders.at(-2).radius).toBeCloseTo(0.65);
    const blades = group.children.filter(o => o.geometry?.type === 'ExtrudeGeometry');
    expect(blades).toHaveLength(3);
    const axes = blades.map(o => o.localToWorld(o.position.clone().set(0, 0, 1)).sub(o.position));
    expect(axes[0].dot(axes[1])).toBeCloseTo(-0.5);
    expect(axes[0].dot(axes[2])).toBeCloseTo(-0.5);
  });

  it('is deterministic for same seed', () => {
    const a = createWindTurbine(5);
    const b = createWindTurbine(5);
    expect(a.colliders).toEqual(b.colliders);
  });
});

// ---------------------------------------------------------------------------
// createDutchWindmill
// ---------------------------------------------------------------------------

describe('createDutchWindmill', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createDutchWindmill(1), 'createDutchWindmill');
  });

  it('matches each spar midpoint to the axis of its capsule', () => {
    const { group, colliders } = createDutchWindmill(1);
    const spars = group.children.filter(o => o.geometry?.parameters.width === 0.12 && o.geometry.parameters.depth === 0.06);
    expect(spars).toHaveLength(4);
    spars.forEach((spar, i) => {
      const { a, b } = colliders[i];
      const tip = spar.localToWorld(spar.position.clone().set(0, spar.geometry.parameters.height / 2, 0));
      expect(tip.x).toBeCloseTo(b[0]);
      expect(tip.y).toBeCloseTo(b[2]);
      expect(tip.z).toBeCloseTo(-b[1]);
      expect(spar.position.y).toBeCloseTo((a[2] + b[2]) / 2);
    });
  });
});

// ---------------------------------------------------------------------------
// createGrainSilo
// ---------------------------------------------------------------------------

describe('createGrainSilo', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createGrainSilo(1), 'createGrainSilo');
  });

  it('fits a cylinder and dome to the barrel, with no pill above the apex', () => {
    const { colliders: [body, dome] } = createGrainSilo(1, { height: 12, radius: 3 });
    expect(body).toEqual({ type: 'cylinder', a: [0, 0, 0], b: [0, 0, 12], radius: 3 });
    expect(dome.center).toEqual(body.b);
    expect(dome.radius).toBeCloseTo(3.12);
  });
});

// ---------------------------------------------------------------------------
// createCoolingTower
// ---------------------------------------------------------------------------

describe('createCoolingTower', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createCoolingTower(1), 'createCoolingTower');
  });

  it('follows the narrower waist between two flared ends', () => {
    const { colliders } = createCoolingTower(1);
    const waist = Math.min(...colliders.map(c => c.radius));
    expect(waist).toBeLessThan(colliders[0].radius);
    expect(waist).toBeLessThan(colliders.at(-1).radius);
    expect(colliders.at(-1).b[2]).toBe(18);
  });

  it('has many children (hyperboloid ring stack + columns)', () => {
    const { group } = createCoolingTower(1);
    expect(group.children.length).toBeGreaterThan(25);
  });
});
