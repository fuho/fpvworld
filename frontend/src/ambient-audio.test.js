import { describe, it, expect } from 'vitest';
import {
  windLevel, altitudeGain, seaLevel, airspeedFromState, altitudeFromState,
} from './ambient-audio.js';

describe('altitudeGain', () => {
  it('is 0 at or below ground level', () => {
    expect(altitudeGain(0)).toBe(0);
    expect(altitudeGain(-5)).toBe(0);
  });

  it('ramps linearly and saturates at 1', () => {
    expect(altitudeGain(30)).toBeCloseTo(0.5, 5); // half of WIND_ALT_FULL_M (60)
    expect(altitudeGain(60)).toBe(1);
    expect(altitudeGain(1000)).toBe(1);
  });

  it('treats NaN as ground', () => {
    expect(altitudeGain(NaN)).toBe(0);
    expect(altitudeGain(undefined)).toBe(0);
  });
});

describe('windLevel', () => {
  it('is the floor at ground level', () => {
    expect(windLevel(0)).toBeCloseTo(0.12, 5);
  });

  it('rises monotonically with altitude', () => {
    const low = windLevel(10);
    const mid = windLevel(30);
    const high = windLevel(60);
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
  });

  it('is airspeed-independent (the rush belongs to wind-audio)', () => {
    // windLevel now takes only altitude; it must not vary with how fast we fly.
    // Same altitude → same breeze, whatever a stray second arg would have been.
    expect(windLevel(30)).toBe(windLevel(30));
    expect(windLevel(30, 0)).toBe(windLevel(30, 999));
  });

  it('saturates at the altitude ceiling and never below the floor', () => {
    // floor 0.12 + altitude boost 0.5 → 0.62 at/above WIND_ALT_FULL_M.
    expect(windLevel(60)).toBeCloseTo(0.62, 5);
    expect(windLevel(1000)).toBeCloseTo(0.62, 5);
    expect(windLevel(-5)).toBeCloseTo(0.12, 5);
    expect(windLevel(NaN)).toBeCloseTo(0.12, 5);
  });
});

describe('seaLevel', () => {
  it('has a steady base independent of speed', () => {
    expect(seaLevel(0)).toBeCloseTo(0.5, 5);
  });

  it('nudges up with airspeed but stays capped low', () => {
    expect(seaLevel(22)).toBeGreaterThan(seaLevel(0));
    expect(seaLevel(1000)).toBeLessThanOrEqual(0.8);
  });
});

describe('airspeedFromState', () => {
  it('is the magnitude of the velocity vector', () => {
    expect(airspeedFromState({ linear_velocity: { x: 3, y: 4, z: 0 } })).toBeCloseTo(5, 5);
  });

  it('is 0 for missing/malformed state', () => {
    expect(airspeedFromState(null)).toBe(0);
    expect(airspeedFromState({})).toBe(0);
    expect(airspeedFromState({ linear_velocity: {} })).toBe(0);
  });
});

describe('altitudeFromState', () => {
  it('reads position.z (physics frame z = up)', () => {
    expect(altitudeFromState({ position: { x: 1, y: 2, z: 7.5 } })).toBe(7.5);
  });

  it('is 0 for missing/malformed state', () => {
    expect(altitudeFromState(null)).toBe(0);
    expect(altitudeFromState({})).toBe(0);
    expect(altitudeFromState({ position: {} })).toBe(0);
  });
});
