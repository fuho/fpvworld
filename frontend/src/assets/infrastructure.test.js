/**
 * infrastructure.test.js — Regression tests for the infrastructure procedural
 * asset generators.
 *
 * Key verifications:
 *  1. Every exported generator returns { group, colliders } with the correct
 *     shape and collider types / counts matching the original dev contract.
 *  2. createWireSpan catenary:
 *     - Points start at `from`, end at `to`, contain NO NaN.
 *     - The midpoint y is BELOW the straight-line chord midpoint (proves sag).
 *     - With sag=0 the curve degrades to a straight chord.
 *  3. Collider constants are numerically identical to dev (spot-checked).
 */

import { describe, it, expect } from 'vitest';
import {
  createPowerPole,
  createWireSpan,
  createFence,
  createWaterTower,
  createBridge,
  createPipeTunnel,
  createLaunchSignpost,
  createStreetlight,
} from './infrastructure.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isGroup(obj) {
  return obj != null && (Array.isArray(obj.children) || obj.isObject3D);
}

function noNaN(arr) {
  return arr.every((v) => typeof v === 'number' && Number.isFinite(v));
}

// ---------------------------------------------------------------------------
// createWireSpan — catenary regression tests
// ---------------------------------------------------------------------------

describe('createWireSpan — true catenary (cosh) sag', () => {
  const from = [0, 10, 0];
  const to   = [20, 10, 0];   // level span, 20 m horizontal
  const sag  = 1.5;
  const segs = 24;

  it('returns { group, colliders } with correct segment count', () => {
    const r = createWireSpan(from, to, { sag, segments: segs });
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
    // colliders: one capsule per segment (segs total)
    expect(r.colliders).toHaveLength(segs);
  });

  it('curve starts exactly at from and ends exactly at to (no floating/disconnected ends)', () => {
    const r = createWireSpan(from, to, { sag, segments: segs });
    // The Line geometry stores Points. Access via geometry attribute positions.
    const posAttr = r.group.geometry.getAttribute('position');
    const pointCount = posAttr.count;

    // First point
    const x0 = posAttr.getX(0), y0 = posAttr.getY(0), z0 = posAttr.getZ(0);
    expect(x0).toBeCloseTo(from[0], 8);
    expect(y0).toBeCloseTo(from[1], 8);
    expect(z0).toBeCloseTo(from[2], 8);

    // Last point
    const xN = posAttr.getX(pointCount - 1);
    const yN = posAttr.getY(pointCount - 1);
    const zN = posAttr.getZ(pointCount - 1);
    expect(xN).toBeCloseTo(to[0], 8);
    expect(yN).toBeCloseTo(to[1], 8);
    expect(zN).toBeCloseTo(to[2], 8);
  });

  it('curve contains NO NaN in any point coordinate', () => {
    const r = createWireSpan(from, to, { sag, segments: segs });
    const posAttr = r.group.geometry.getAttribute('position');
    for (let i = 0; i < posAttr.count; i++) {
      expect(Number.isFinite(posAttr.getX(i))).toBe(true);
      expect(Number.isFinite(posAttr.getY(i))).toBe(true);
      expect(Number.isFinite(posAttr.getZ(i))).toBe(true);
    }
  });

  it('midpoint y is BELOW the straight-line chord midpoint (proves sag droops)', () => {
    const r = createWireSpan(from, to, { sag, segments: segs });
    const posAttr = r.group.geometry.getAttribute('position');
    // The midpoint is at index segs/2 (segs+1 points total, 0-indexed at segs/2)
    const midIdx = Math.round(segs / 2);
    const yMid = posAttr.getY(midIdx);
    // Straight-line chord midpoint y
    const chordMidY = (from[1] + to[1]) / 2;
    expect(yMid).toBeLessThan(chordMidY);
    // Also verify it sags by approximately the requested sag (within 5% for cosh)
    const actualSag = chordMidY - yMid;
    expect(actualSag).toBeCloseTo(sag, 1);  // ±0.05 m tolerance
  });

  it('sag=0 gives a straight chord (no sag)', () => {
    const f = [0, 5, 0], t = [10, 8, 0];
    const r = createWireSpan(f, t, { sag: 0, segments: 10 });
    const posAttr = r.group.geometry.getAttribute('position');
    // All y-values should be on the linear interpolation.
    // THREE stores positions in Float32 buffers (precision ~1e-7), so we
    // tolerate that instead of 64-bit double precision.
    for (let i = 0; i <= 10; i++) {
      const tv = i / 10;
      const expectedY = f[1] + (t[1] - f[1]) * tv;
      expect(posAttr.getY(i)).toBeCloseTo(expectedY, 5);
    }
  });

  it('larger sag droops more at midpoint', () => {
    const f = [0, 10, 0], t = [20, 10, 0];
    const rSmall = createWireSpan(f, t, { sag: 0.5, segments: 20 });
    const rBig   = createWireSpan(f, t, { sag: 3.0, segments: 20 });
    const midIdx = 10;
    const posSmall = rSmall.group.geometry.getAttribute('position');
    const posBig   = rBig.group.geometry.getAttribute('position');
    expect(posBig.getY(midIdx)).toBeLessThan(posSmall.getY(midIdx));
  });

  it('works for unequal-height endpoints — starts and ends exactly', () => {
    const f2 = [0, 8, 5], t2 = [15, 12, 10];
    const r = createWireSpan(f2, t2, { sag: 1.0, segments: 16 });
    const posAttr = r.group.geometry.getAttribute('position');
    const last = posAttr.count - 1;
    expect(posAttr.getX(0)).toBeCloseTo(f2[0], 7);
    expect(posAttr.getY(0)).toBeCloseTo(f2[1], 7);
    expect(posAttr.getZ(0)).toBeCloseTo(f2[2], 7);
    expect(posAttr.getX(last)).toBeCloseTo(t2[0], 7);
    expect(posAttr.getY(last)).toBeCloseTo(t2[1], 7);
    expect(posAttr.getZ(last)).toBeCloseTo(t2[2], 7);
  });

  it('collider capsule endpoints contain no NaN', () => {
    const r = createWireSpan(from, to, { sag, segments: 12 });
    for (const col of r.colliders) {
      expect(col.type).toBe('capsule');
      expect(noNaN(col.a)).toBe(true);
      expect(noNaN(col.b)).toBe(true);
      expect(Number.isFinite(col.radius)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// createPowerPole — shape + collider contract
// ---------------------------------------------------------------------------

describe('createPowerPole', () => {
  it('returns { group, colliders, wireAnchors }', () => {
    const r = createPowerPole(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
    expect(r).toHaveProperty('wireAnchors');
  });

  it('group is a THREE.Group with children', () => {
    const { group } = createPowerPole(1);
    expect(isGroup(group)).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('has exactly 2 colliders (pole capsule + arm capsule)', () => {
    const { colliders } = createPowerPole(1);
    expect(colliders).toHaveLength(2);
  });

  it('pole collider runs from ground to height (physics z)', () => {
    const height = 9;
    const { colliders } = createPowerPole(1, { height });
    const pole = colliders[0];
    expect(pole.type).toBe('capsule');
    // In physics frame, z is up. Pole starts at z=0 and ends at z=height.
    expect(pole.a[2]).toBeCloseTo(0, 8);
    expect(pole.b[2]).toBeCloseTo(height, 8);
    expect(pole.radius).toBeCloseTo(0.12, 8);
  });

  it('wireAnchors is an array of 3 positions', () => {
    const { wireAnchors } = createPowerPole(1);
    expect(Array.isArray(wireAnchors)).toBe(true);
    expect(wireAnchors).toHaveLength(3);
    for (const anchor of wireAnchors) {
      expect(anchor).toHaveLength(3);
      expect(noNaN(anchor)).toBe(true);
    }
  });

  it('is deterministic (same seed → same collider values)', () => {
    const a = createPowerPole(42);
    const b = createPowerPole(42);
    expect(a.colliders[0].radius).toBe(b.colliders[0].radius);
    expect(a.wireAnchors[0][1]).toBeCloseTo(b.wireAnchors[0][1], 10);
  });
});

// ---------------------------------------------------------------------------
// createFence — shape + collider contract
// ---------------------------------------------------------------------------

describe('createFence', () => {
  it('returns { group, colliders }', () => {
    const r = createFence(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('group has children (posts + rails + details)', () => {
    const { group } = createFence(1, { length: 10, spacing: 2 });
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('has the right number of colliders for default params', () => {
    // length=12, spacing=2.0 → posts=7; rails: 2 rails × 6 spans = 12; total = 7+12=19
    const { colliders } = createFence(1, { length: 12, spacing: 2.0 });
    const posts = Math.max(2, Math.round(12 / 2.0) + 1); // 7
    const spans = posts - 1; // 6
    const expectedColliders = posts + 2 * spans; // 7 + 12 = 19
    expect(colliders).toHaveLength(expectedColliders);
  });

  it('all colliders are capsules', () => {
    const { colliders } = createFence(2, { length: 8, spacing: 2 });
    for (const col of colliders) {
      expect(col.type).toBe('capsule');
    }
  });

  it('post collider radii are 0.05', () => {
    const { colliders } = createFence(1, { length: 4, spacing: 2 });
    // First collider should be a post
    expect(colliders[0].radius).toBeCloseTo(0.05, 8);
  });
});

// ---------------------------------------------------------------------------
// createWaterTower — shape + collider contract
// ---------------------------------------------------------------------------

describe('createWaterTower', () => {
  it('returns { group, colliders }', () => {
    const r = createWaterTower(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('has exactly 5 colliders (4 leg capsules + 1 tank capsule)', () => {
    const { colliders } = createWaterTower(1);
    expect(colliders).toHaveLength(5);
  });

  it('tank collider has correct physics-frame z extents', () => {
    const height = 14, tankR = 3;
    const { colliders } = createWaterTower(1, { height, tankR });
    const tankCol = colliders[colliders.length - 1];
    const tankH = tankR * 1.1;
    expect(tankCol.type).toBe('capsule');
    expect(tankCol.a[2]).toBeCloseTo(height - tankH, 6);
    expect(tankCol.b[2]).toBeCloseTo(height, 6);
    expect(tankCol.radius).toBeCloseTo(tankR, 8);
  });

  it('leg collider radii match legR=0.1', () => {
    const { colliders } = createWaterTower(1);
    for (let i = 0; i < 4; i++) {
      expect(colliders[i].radius).toBeCloseTo(0.1, 8);
    }
  });
});

// ---------------------------------------------------------------------------
// createBridge — shape + collider contract
// ---------------------------------------------------------------------------

describe('createBridge', () => {
  it('returns { group, colliders }', () => {
    const r = createBridge(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('has exactly 5 colliders', () => {
    const { colliders } = createBridge(1);
    expect(colliders).toHaveLength(5);
  });

  it('all colliders are box type', () => {
    const { colliders } = createBridge(1);
    for (const col of colliders) {
      expect(col.type).toBe('box');
    }
  });

  it('deck collider half-extents match span/deckH', () => {
    const span = 14, deckH = 4, width = 4, deckT = 0.4;
    const { colliders } = createBridge(1, { span, deckH, width });
    const deck = colliders[0];
    // half[0] = span/2
    expect(deck.half[0]).toBeCloseTo(span / 2, 8);
    // half[2] = deckT/2  (z-up physics: half[2] is the y half-extent)
    expect(deck.half[2]).toBeCloseTo(deckT / 2, 8);
  });

  it('is deterministic across seeds', () => {
    const a = createBridge(7);
    const b = createBridge(7);
    expect(a.colliders[0].half[0]).toBe(b.colliders[0].half[0]);
  });
});

// ---------------------------------------------------------------------------
// createPipeTunnel — shape + collider contract
// ---------------------------------------------------------------------------

describe('createPipeTunnel', () => {
  it('returns { group, colliders, boreCenterHeight }', () => {
    const r = createPipeTunnel(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
    expect(r).toHaveProperty('boreCenterHeight');
  });

  it('has exactly 12 capsule colliders (ring of n=12)', () => {
    const { colliders } = createPipeTunnel(1);
    expect(colliders).toHaveLength(12);
    for (const col of colliders) {
      expect(col.type).toBe('capsule');
    }
  });

  it('boreCenterHeight equals radius + wallT', () => {
    const radius = 1.6, wallT = 0.12;
    const { boreCenterHeight } = createPipeTunnel(1, { radius });
    expect(boreCenterHeight).toBeCloseTo(radius + wallT, 8);
  });

  it('collider capsule radius = Math.PI * radius / n', () => {
    const radius = 1.6, n = 12;
    const { colliders } = createPipeTunnel(1, { radius });
    const expected = (Math.PI * radius) / n;
    for (const col of colliders) {
      expect(col.radius).toBeCloseTo(expected, 8);
    }
  });

  it('collider endpoints span the full length', () => {
    const length = 8;
    const { colliders } = createPipeTunnel(1, { length });
    // In physics frame: threeToPhys(x, y, z) = [x, -z, y]
    // pipe runs along three.js z → physics -y; check the spread
    // a[1] should be +length/2 (= -(-length/2)), b[1] = -length/2
    for (const col of colliders) {
      // a is at three.js z = -length/2 → physics y = length/2
      expect(Math.abs(col.a[1])).toBeCloseTo(length / 2, 6);
      expect(Math.abs(col.b[1])).toBeCloseTo(length / 2, 6);
    }
  });
});

// ---------------------------------------------------------------------------
// createLaunchSignpost — shape + collider
// ---------------------------------------------------------------------------

describe('createLaunchSignpost', () => {
  it('returns { group, colliders }', () => {
    const r = createLaunchSignpost(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('has exactly 1 capsule collider', () => {
    const { colliders } = createLaunchSignpost(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('capsule');
  });

  it('capsule runs from z=0 to z=postH (physics frame)', () => {
    const postH = 2.2;
    const { colliders } = createLaunchSignpost(1, { postH });
    const col = colliders[0];
    expect(col.a[2]).toBeCloseTo(0, 8);
    expect(col.b[2]).toBeCloseTo(postH, 8);
    expect(col.radius).toBeCloseTo(0.08, 8);
  });
});

// ---------------------------------------------------------------------------
// createStreetlight — shape + collider
// ---------------------------------------------------------------------------

describe('createStreetlight', () => {
  it('returns { group, colliders }', () => {
    const r = createStreetlight(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('has exactly 2 capsule colliders', () => {
    const { colliders } = createStreetlight(1);
    expect(colliders).toHaveLength(2);
    for (const col of colliders) expect(col.type).toBe('capsule');
  });

  it('pole collider radius is r=0.07', () => {
    const { colliders } = createStreetlight(1);
    expect(colliders[0].radius).toBeCloseTo(0.07, 8);
  });

  it('arm collider radius is 0.08', () => {
    const { colliders } = createStreetlight(1);
    expect(colliders[1].radius).toBeCloseTo(0.08, 8);
  });
});

// ---------------------------------------------------------------------------
// Regression guards: torus orientations & lower crossarm wire anchors
// ---------------------------------------------------------------------------

describe('torus orientation and pole wiring regressions', () => {
  it('createWaterTower handrail torus lies horizontally around the vertical tank', () => {
    const { group } = createWaterTower(9);
    const tori = group.children.filter((c) => c.geometry?.type === 'TorusGeometry');
    expect(tori.length).toBeGreaterThanOrEqual(1);
    for (const t of tori) {
      expect(Math.abs(t.rotation.x)).toBeCloseTo(Math.PI / 2, 5);
    }
  });

  it('createPipeTunnel reinforcing ribs wrap around the Z-axis pipe (rotation.x === 0)', () => {
    const { group } = createPipeTunnel(1);
    const tori = group.children.filter((c) => c.geometry?.type === 'TorusGeometry');
    expect(tori.length).toBeGreaterThanOrEqual(2);
    for (const t of tori) {
      expect(t.rotation.x).toBeCloseTo(0, 5);
    }
  });

  it('createPowerPole exposes 2 finite lowerWireAnchors below primary wireAnchors', () => {
    const { wireAnchors, lowerWireAnchors } = createPowerPole(700);
    expect(Array.isArray(lowerWireAnchors)).toBe(true);
    expect(lowerWireAnchors).toHaveLength(2);
    for (const a of lowerWireAnchors) {
      expect(a).toHaveLength(3);
      expect(noNaN(a)).toBe(true);
      expect(a[1]).toBeLessThan(wireAnchors[0][1]);
    }
  });
});
