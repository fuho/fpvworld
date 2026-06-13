import { describe, it, expect } from 'vitest';
import {
  computeSignal, boundingSphere, SignalSmoother, DEFAULT_SIGNAL_PARAMS,
} from './fpv-signal.js';

// Identity quaternion (antenna points up, broadside to a level station).
const Q0 = { x: 0, y: 0, z: 0, w: 1 };
const STATION = { x: 0, y: 0, z: 0.35 };

function sig(craft, quat = Q0, colliders = []) {
  return computeSignal(craft, STATION, quat, colliders, DEFAULT_SIGNAL_PARAMS);
}

describe('boundingSphere', () => {
  it('derives a sphere from each primitive type', () => {
    expect(boundingSphere({ type: 'sphere', center: [1, 2, 3], radius: 2 }))
      .toEqual({ x: 1, y: 2, z: 3, r: 2 });

    const box = boundingSphere({ type: 'box', center: [0, 0, 0], half: [3, 4, 0] });
    expect(box.r).toBeCloseTo(5, 6); // 3-4-5

    const cap = boundingSphere({ type: 'capsule', a: [0, 0, 0], b: [0, 0, 4], radius: 1 });
    expect(cap).toEqual({ x: 0, y: 0, z: 2, r: 3 }); // half-length 2 + radius 1
  });

  it('returns null for unknown primitives', () => {
    expect(boundingSphere({ type: 'mesh' })).toBeNull();
    expect(boundingSphere(null)).toBeNull();
  });
});

describe('computeSignal — range', () => {
  it('is near perfect broadside at close range', () => {
    // Off to the side and level: the up-pointing antenna is broadside to the
    // line of sight, so only range matters and it's tiny here.
    expect(sig({ x: 3, y: 0, z: 0.35 })).toBeGreaterThan(0.95);
  });

  it('has only a gentle null directly overhead (vertical antenna)', () => {
    // Straight up, the whip is end-on to the LOS — a real but mild cone of
    // silence, not a dropout.
    expect(sig({ x: 0, y: 0, z: 1 })).toBeGreaterThan(0.75);
  });

  it('decreases monotonically with distance', () => {
    const near = sig({ x: 0, y: 0, z: 20 });
    const mid = sig({ x: 0, y: 0, z: 140 });
    const far = sig({ x: 0, y: 0, z: 600 });
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0); // never fully dead from range alone
  });

  it('is ~0.5 of the headroom at range0 broadside', () => {
    // Off to the side at range0: cosA ≈ 0 (no null), no occlusion, so range
    // alone halves the signal margin.
    const s = sig({ x: DEFAULT_SIGNAL_PARAMS.range0, y: 0, z: 0.35 });
    expect(s).toBeGreaterThan(0.5);
    expect(s).toBeLessThan(0.56);
  });
});

describe('computeSignal — antenna null', () => {
  it('drops when the antenna axis points at the station', () => {
    const craft = { x: 60, y: 0, z: 0.35 }; // level, off to the side
    // Rotate -90° about y so the body-z antenna points along -x — straight at
    // the station — instead of straight up.
    const HALF = Math.SQRT1_2;
    const yaw90 = { x: 0, y: -HALF, z: 0, w: HALF };
    const broadside = sig(craft, Q0);
    const endOn = sig(craft, yaw90);
    expect(endOn).toBeLessThan(broadside);
  });
});

describe('computeSignal — occlusion', () => {
  it('a collider on the line of sight reduces signal', () => {
    const craft = { x: 0, y: 0, z: 100 };
    const clear = sig(craft);
    // Box straddling the midpoint of the vertical LOS segment.
    const blocked = sig(craft, Q0, [
      { type: 'box', center: [0, 0, 50], half: [5, 5, 5] },
    ]);
    expect(blocked).toBeLessThan(clear);
  });

  it('a collider off to the side does not', () => {
    const craft = { x: 0, y: 0, z: 100 };
    const clear = sig(craft);
    const aside = sig(craft, Q0, [
      { type: 'box', center: [80, 80, 50], half: [2, 2, 2] },
    ]);
    expect(aside).toBeCloseTo(clear, 6);
  });

  it('caps how many occluders it applies', () => {
    const craft = { x: 0, y: 0, z: 100 };
    const many = [];
    for (let i = 0; i < 200; i++) many.push({ type: 'box', center: [0, 0, 50], half: [5, 5, 5] });
    // With the cap, signal can't be driven below the compounded floor of
    // maxColliders applications — but it must stay a valid scalar.
    const s = sig(craft, Q0, many);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThanOrEqual(1);
  });
});

describe('SignalSmoother', () => {
  it('attacks (toward worse) faster than it releases (toward better)', () => {
    const down = new SignalSmoother(1);
    down.update(0, 0.1); // one 100ms step from 1 toward 0
    const dropped = 1 - down.value;

    const up = new SignalSmoother(0);
    up.update(1, 0.1); // one 100ms step from 0 toward 1
    const risen = up.value;

    expect(dropped).toBeGreaterThan(risen);
  });

  it('keeps the display value within [0, 1]', () => {
    const sm = new SignalSmoother(0.5, { shimmer: 0.05 });
    for (let i = 0; i < 50; i++) {
      const v = sm.update(0.5, 0.02);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('reset restores a clean value', () => {
    const sm = new SignalSmoother(1);
    sm.update(0, 0.5);
    sm.reset(1);
    expect(sm.value).toBe(1);
  });

  it('a strong link barely shimmers; a weak one wavers', () => {
    const strong = new SignalSmoother(1);
    const weak = new SignalSmoother(0.2);
    let strongSpread = 0, weakSpread = 0;
    for (let i = 0; i < 100; i++) {
      strongSpread = Math.max(strongSpread, Math.abs(strong.update(1, 0.02) - 1));
      weakSpread = Math.max(weakSpread, Math.abs(weak.update(0.2, 0.02) - 0.2));
    }
    expect(strongSpread).toBeLessThan(weakSpread);
  });
});
