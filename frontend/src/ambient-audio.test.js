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
  it('is the floor at rest on the ground', () => {
    expect(windLevel(0, 0)).toBeCloseTo(0.12, 5);
  });

  it('rises monotonically with airspeed', () => {
    const slow = windLevel(2, 0);
    const mid = windLevel(10, 0);
    const fast = windLevel(20, 0);
    expect(slow).toBeLessThan(mid);
    expect(mid).toBeLessThan(fast);
  });

  it('reaches near full at the speed ceiling, more with altitude', () => {
    // At WIND_SPEED_FULL_MS the speed term alone hits 1.0; floor folds in.
    expect(windLevel(22, 0)).toBeCloseTo(1, 5);
    // Altitude only adds headroom below the cap; high + fast is clamped to 1.
    expect(windLevel(22, 60)).toBe(1);
  });

  it('altitude adds loudness at a fixed airspeed', () => {
    expect(windLevel(5, 60)).toBeGreaterThan(windLevel(5, 0));
  });

  it('never exceeds 1 or drops below the floor', () => {
    expect(windLevel(1000, 1000)).toBe(1);
    expect(windLevel(-5, -5)).toBeCloseTo(0.12, 5);
    expect(windLevel(NaN, NaN)).toBeCloseTo(0.12, 5);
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
