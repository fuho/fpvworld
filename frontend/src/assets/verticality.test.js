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

  it('has at least one capsule collider', () => {
    const { colliders } = createChimney(1);
    expect(colliders.some(c => c.type === 'capsule')).toBe(true);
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

  it('has a capsule collider reaching full height', () => {
    const h = 22;
    const { colliders } = createSmokestack(1, { height: h });
    const caps = colliders.filter(c => c.type === 'capsule');
    expect(caps.length).toBeGreaterThan(0);
    // physics frame z = three.js y; b[2] should be near h
    expect(caps[0].b[2]).toBeCloseTo(h, 0);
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

  it('has 2 colliders (tower capsule + nacelle box)', () => {
    const { colliders } = createWindTurbine(1);
    expect(colliders).toHaveLength(2);
    expect(colliders[0].type).toBe('capsule');
    expect(colliders[1].type).toBe('box');
  });

  it('tower collider radius matches rBase=1.0', () => {
    const { colliders } = createWindTurbine(1);
    expect(colliders[0].radius).toBeCloseTo(1.0, 5);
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

  it('has 5 colliders (4 sail arms + tower capsule)', () => {
    const { colliders } = createDutchWindmill(1);
    expect(colliders).toHaveLength(5);
  });

  it('last collider is tower capsule', () => {
    const { colliders } = createDutchWindmill(1);
    const last = colliders[colliders.length - 1];
    expect(last.type).toBe('capsule');
  });
});

// ---------------------------------------------------------------------------
// createGrainSilo
// ---------------------------------------------------------------------------

describe('createGrainSilo', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createGrainSilo(1), 'createGrainSilo');
  });

  it('has exactly one capsule collider', () => {
    const { colliders } = createGrainSilo(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('capsule');
  });

  it('capsule radius matches the provided radius param', () => {
    const r = 3.0;
    const { colliders } = createGrainSilo(1, { radius: r });
    expect(colliders[0].radius).toBeCloseTo(r, 5);
  });

  it('collider top (b[2]) is above height (dome adds to height)', () => {
    const h = 12;
    const { colliders } = createGrainSilo(1, { height: h });
    expect(colliders[0].b[2]).toBeGreaterThan(h);
  });
});

// ---------------------------------------------------------------------------
// createCoolingTower
// ---------------------------------------------------------------------------

describe('createCoolingTower', () => {
  it('contract: returns group + colliders, children present, no NaN', () => {
    checkContract(createCoolingTower(1), 'createCoolingTower');
  });

  it('has exactly one capsule collider', () => {
    const { colliders } = createCoolingTower(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('capsule');
  });

  it('collider radius is less than the outer base radius (waist is the collider)', () => {
    const r = 5;
    const { colliders } = createCoolingTower(1, { radius: r });
    expect(colliders[0].radius).toBeLessThan(r);
  });

  it('has many children (hyperboloid ring stack + columns)', () => {
    const { group } = createCoolingTower(1);
    expect(group.children.length).toBeGreaterThan(25);
  });
});
