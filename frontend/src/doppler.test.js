import { describe, it, expect } from 'vitest';
import {
  dopplerFactor,
  radialVelocity,
  computeDopplerFactors,
  setDopplerFactor,
  getDopplerFactor,
  clearDopplerRegistry,
} from './doppler.js';

describe('dopplerFactor', () => {
  const listener = { x: 0, y: 0, z: 0 };

  it('returns 1 when source is stationary', () => {
    expect(dopplerFactor(listener, { x: 10, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }))
      .toBeCloseTo(1, 5);
  });

  it('returns > 1 when source approaches listener', () => {
    // Source at x=10, moving toward listener at x=0 (vx < 0).
    const f = dopplerFactor(listener, { x: 10, y: 0, z: 0 }, { x: -50, y: 0, z: 0 });
    expect(f).toBeGreaterThan(1);
  });

  it('returns < 1 when source recedes from listener', () => {
    // Source at x=10, moving away (vx > 0).
    const f = dopplerFactor(listener, { x: 10, y: 0, z: 0 }, { x: 50, y: 0, z: 0 });
    expect(f).toBeLessThan(1);
  });

  it('applies the classical formula at moderate approach speed', () => {
    // Source 100 m away on x axis, approaching at 34.3 m/s (10% of sound).
    // Expected factor: 343 / (343 - 34.3) ≈ 1.111.
    const f = dopplerFactor(listener, { x: 100, y: 0, z: 0 }, { x: -34.3, y: 0, z: 0 });
    expect(f).toBeCloseTo(343 / (343 - 34.3), 2);
  });

  it('is symmetric: same magnitude approach vs. recede', () => {
    const app = dopplerFactor(listener, { x: 10, y: 0, z: 0 }, { x: -30, y: 0, z: 0 });
    const rec = dopplerFactor(listener, { x: 10, y: 0, z: 0 }, { x: 30, y: 0, z: 0 });
    // Both should shift by the same ratio from 1 (not exactly equal, but f_app * f_rec ≈ 1 is not true for Doppler; just check both are sensible)
    expect(app).toBeGreaterThan(1);
    expect(rec).toBeLessThan(1);
  });

  it('matched chase (listener tracks source at same velocity) → no shift', () => {
    // Both flying +x at 30 m/s: the gap is constant, so the pitch must not shift.
    const f = dopplerFactor(
      listener, { x: 10, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }, { x: 30, y: 0, z: 0 },
    );
    expect(f).toBeCloseTo(1, 6);
  });

  it('listener closing on a stationary source → pitch up', () => {
    // Source still, listener flying toward it at +x: gap closes → factor > 1.
    const f = dopplerFactor(
      listener, { x: 10, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 50, y: 0, z: 0 },
    );
    expect(f).toBeGreaterThan(1);
    expect(f).toBeCloseTo(343 / (343 - 50), 5);
  });

  it('clamps extreme approach to 2.0', () => {
    // At very high approach speed (e.g. -300 m/s) the formula gives
    // 343 / (343 - 300) = 343/43 ≈ 7.97, which we clamp to 2.0.
    const f = dopplerFactor(listener, { x: 10, y: 0, z: 0 }, { x: -300, y: 0, z: 0 });
    expect(f).toBe(2.0);
  });

  it('clamps extreme recession to 0.5', () => {
    const f = dopplerFactor(listener, { x: 10, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 });
    expect(f).toBe(0.5);
  });

  it('returns 1 for same position (no division by zero)', () => {
    expect(dopplerFactor(listener, { x: 0, y: 0, z: 0 }, { x: 50, y: 0, z: 0 })).toBe(1);
  });

  it('returns 1 for missing inputs', () => {
    expect(dopplerFactor(null, { x: 10, y: 0, z: 0 }, { x: 5, y: 0, z: 0 })).toBe(1);
    expect(dopplerFactor(listener, null, { x: 5, y: 0, z: 0 })).toBe(1);
    expect(dopplerFactor(listener, { x: 10, y: 0, z: 0 }, null)).toBe(1);
  });

  it('works in 3D (diagonal approach)', () => {
    // Source at (10, 10, 0), moving toward (0,0,0) at 20 m/s each axis.
    // radial component = speed projected onto the listener→source unit vector.
    const src = { x: 10, y: 10, z: 0 };
    const vel = { x: -20, y: -20, z: 0 };
    const f = dopplerFactor(listener, src, vel);
    // Approaching → factor > 1.
    expect(f).toBeGreaterThan(1);
  });
});

describe('radialVelocity', () => {
  it('is the dot product of velocity and listener→source unit vector', () => {
    // Source directly along +x at distance 10; velocity +x at 20.
    // Radial = 20 (receding).
    expect(radialVelocity({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }))
      .toBeCloseTo(20, 5);
  });

  it('is negative when approaching', () => {
    expect(radialVelocity({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: -20, y: 0, z: 0 }))
      .toBeCloseTo(-20, 5);
  });

  it('is 0 for tangential motion', () => {
    // Source along +x, velocity along +z — perpendicular.
    expect(radialVelocity({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: 0, y: 0, z: 20 }))
      .toBeCloseTo(0, 5);
  });
});

describe('computeDopplerFactors', () => {
  it('returns a Map with one entry per other drone', () => {
    const active = { position: { x: 0, y: 0, z: 0 }, linear_velocity: { x: 0, y: 0, z: 0 } };
    const others = [
      { id: 'a', state: { position: { x: 20, y: 0, z: 0 }, linear_velocity: { x: -30, y: 0, z: 0 } } },
      { id: 'b', state: { position: { x: -20, y: 0, z: 0 }, linear_velocity: { x: 30, y: 0, z: 0 } } },
    ];
    const m = computeDopplerFactors(active, others);
    expect(m.size).toBe(2);
    expect(m.get('a')).toBeGreaterThan(1); // approaching
    expect(m.get('b')).toBeGreaterThan(1); // also approaching from the other side
  });

  it('returns empty Map for null inputs', () => {
    expect(computeDopplerFactors(null, []).size).toBe(0);
    expect(computeDopplerFactors({}, null).size).toBe(0);
  });
});

describe('doppler registry', () => {
  it('stores and retrieves a factor', () => {
    clearDopplerRegistry();
    setDopplerFactor('drone1', 1.15);
    expect(getDopplerFactor('drone1')).toBeCloseTo(1.15, 5);
  });

  it('returns 1 for unregistered drone', () => {
    clearDopplerRegistry();
    expect(getDopplerFactor('unknown')).toBe(1);
  });

  it('clamps stored factors', () => {
    clearDopplerRegistry();
    setDopplerFactor('d', 99);
    expect(getDopplerFactor('d')).toBe(2.0);
    setDopplerFactor('d', 0.01);
    expect(getDopplerFactor('d')).toBe(0.5);
  });
});
