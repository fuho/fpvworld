import { describe, it, expect } from 'vitest';
import { speedMag, radToDeg } from './flight-math.js';

describe('speedMag', () => {
  it('returns 0 for null input', () => {
    expect(speedMag(null)).toBe(0);
  });

  it('returns 0 for undefined input', () => {
    expect(speedMag(undefined)).toBe(0);
  });

  it('returns 0 for zero vector', () => {
    expect(speedMag({ x: 0, y: 0, z: 0 })).toBe(0);
  });

  it('computes magnitude of axis-aligned vector', () => {
    expect(speedMag({ x: 3, y: 0, z: 0 })).toBe(3);
    expect(speedMag({ x: 0, y: 4, z: 0 })).toBe(4);
    expect(speedMag({ x: 0, y: 0, z: 5 })).toBe(5);
  });

  it('computes magnitude of 3-4-5 right triangle in the xz plane', () => {
    expect(speedMag({ x: 3, y: 0, z: 4 })).toBe(5);
  });

  it('computes magnitude of full 3-D vector', () => {
    // 1^2 + 2^2 + 2^2 = 1 + 4 + 4 = 9 => sqrt(9) = 3
    expect(speedMag({ x: 1, y: 2, z: 2 })).toBeCloseTo(3);
  });

  it('treats missing components as 0', () => {
    expect(speedMag({ x: 5 })).toBe(5);
    expect(speedMag({ y: 5 })).toBe(5);
    expect(speedMag({ z: 5 })).toBe(5);
    expect(speedMag({})).toBe(0);
  });

  it('handles negative velocity components', () => {
    expect(speedMag({ x: -3, y: 0, z: -4 })).toBe(5);
  });
});

describe('radToDeg', () => {
  it('converts 0 rad to 0 degrees', () => {
    expect(radToDeg(0)).toBe(0);
  });

  it('converts PI rad to 180 degrees', () => {
    expect(radToDeg(Math.PI)).toBeCloseTo(180);
  });

  it('converts PI/2 rad to 90 degrees', () => {
    expect(radToDeg(Math.PI / 2)).toBeCloseTo(90);
  });

  it('converts 2*PI rad to 360 degrees', () => {
    expect(radToDeg(2 * Math.PI)).toBeCloseTo(360);
  });

  it('handles negative values (quarter turn left)', () => {
    expect(radToDeg(-Math.PI / 2)).toBeCloseTo(-90);
  });

  it('is the inverse of deg * PI / 180 round-trip', () => {
    const deg = 45;
    expect(radToDeg(deg * Math.PI / 180)).toBeCloseTo(deg);
  });
});
