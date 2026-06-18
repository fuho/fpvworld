import { describe, it, expect } from 'vitest';
import { HOME, sunPosition } from './sun-position.js';

// Helpers
const isFiniteNumber = (v) => typeof v === 'number' && isFinite(v) && !isNaN(v);

// Summer solstice solar noon at Azores (lon=-25.67):
// Solar noon UTC ≈ 12:00 + 25.67/15 h ≈ 13:41 UTC = 13*60+41 = 821 min
// Use June 21 2023 13:41:00 UTC
const SOLSTICE_NOON = new Date('2023-06-21T13:41:00.000Z');
// June 21 midnight UTC is actually pre-noon in Azores (lon=-25.67 means -1h41 behind UTC)
// For "midnight at the Azores" use 02:00 UTC next day (i.e. local midnight = UTC+(-25.67/15)*60 offset)
// Azores offset ~= -1h44m, so local midnight = 01:44 UTC; use 02:00 UTC to be safely "night"
const SOLSTICE_MIDNIGHT = new Date('2023-06-21T02:00:00.000Z');

describe('HOME constant', () => {
  it('has required properties', () => {
    expect(HOME).toHaveProperty('latDeg');
    expect(HOME).toHaveProperty('lonDeg');
    expect(HOME).toHaveProperty('name');
  });

  it('has plausible Azores latitude (30–42 °N)', () => {
    expect(HOME.latDeg).toBeGreaterThan(30);
    expect(HOME.latDeg).toBeLessThan(42);
  });

  it('has plausible Azores longitude (west-Atlantic: -32 to -20)', () => {
    expect(HOME.lonDeg).toBeGreaterThan(-32);
    expect(HOME.lonDeg).toBeLessThan(-20);
  });

  it('name includes Azores or São Miguel', () => {
    expect(HOME.name).toMatch(/Azores|São Miguel/);
  });
});

describe('sunPosition return shape', () => {
  it('returns an object with azimuthDeg and elevationDeg', () => {
    const result = sunPosition(SOLSTICE_NOON);
    expect(result).toHaveProperty('azimuthDeg');
    expect(result).toHaveProperty('elevationDeg');
  });

  it('both values are finite numbers', () => {
    const result = sunPosition(SOLSTICE_NOON);
    expect(isFiniteNumber(result.azimuthDeg)).toBe(true);
    expect(isFiniteNumber(result.elevationDeg)).toBe(true);
  });
});

describe('summer solstice noon at Azores', () => {
  it('elevation is above 60° (sun high in summer)', () => {
    // NOAA algorithm: at lat 37.74, Jun 21, solar noon, max elevation ≈ 90 - (37.74 - 23.44) ≈ 75.7°
    const { elevationDeg } = sunPosition(SOLSTICE_NOON);
    expect(elevationDeg).toBeGreaterThan(60);
  });

  it('elevation is below 90° (not beyond zenith)', () => {
    const { elevationDeg } = sunPosition(SOLSTICE_NOON);
    expect(elevationDeg).toBeLessThan(90);
  });

  it('azimuth is approximately south (150–210°)', () => {
    // At solar noon in northern hemisphere, sun is due south
    const { azimuthDeg } = sunPosition(SOLSTICE_NOON);
    expect(azimuthDeg).toBeGreaterThan(150);
    expect(azimuthDeg).toBeLessThan(210);
  });
});

describe('midnight (sun well below horizon)', () => {
  it('elevation is well below horizon (negative) at local midnight', () => {
    const { elevationDeg } = sunPosition(SOLSTICE_MIDNIGHT);
    expect(elevationDeg).toBeLessThan(-10);
  });
});

describe('default lat/lon uses HOME', () => {
  it('sunPosition() with no lat/lon matches sunPosition(date, HOME.latDeg, HOME.lonDeg)', () => {
    const withDefaults = sunPosition(SOLSTICE_NOON);
    const withExplicit = sunPosition(SOLSTICE_NOON, HOME.latDeg, HOME.lonDeg);
    expect(withDefaults.azimuthDeg).toBeCloseTo(withExplicit.azimuthDeg, 10);
    expect(withDefaults.elevationDeg).toBeCloseTo(withExplicit.elevationDeg, 10);
  });
});

describe('far-past date still returns finite numbers', () => {
  it('year 1800 returns finite azimuth and elevation', () => {
    const pastDate = new Date('1800-07-01T12:00:00.000Z');
    const result = sunPosition(pastDate);
    expect(isFiniteNumber(result.azimuthDeg)).toBe(true);
    expect(isFiniteNumber(result.elevationDeg)).toBe(true);
  });

  it('year 1 CE returns finite azimuth and elevation', () => {
    // Date constructor with very old dates uses proleptic Gregorian
    const ancientDate = new Date('0001-06-21T12:00:00.000Z');
    const result = sunPosition(ancientDate);
    expect(isFiniteNumber(result.azimuthDeg)).toBe(true);
    expect(isFiniteNumber(result.elevationDeg)).toBe(true);
  });
});

describe('east/west symmetry: same altitude at mirrored hour angles', () => {
  it('equal positive and negative hour angles from solar noon give same elevation', () => {
    // Symmetry: elevation depends on |hour angle|, not sign of hour angle.
    // For lon=+L, solar noon UTC is at 12:00 - L/15 hrs.
    // For lon=-L, solar noon UTC is at 12:00 + L/15 hrs.
    // Offset each by the same 2-hour delta => hour angle = ±30°
    // Use equinox so declination is close to 0, making the symmetry exact.
    const lat = 37.74;
    const absLon = 30; // 30° offset => solar noon offset = 2 h

    // For lon=+30: solar noon ≈ 12:00 - 2h = 10:00 UTC; offset +2h => 12:00 UTC
    const eastDate = new Date('2023-09-23T12:00:00.000Z');
    // For lon=-30: solar noon ≈ 12:00 + 2h = 14:00 UTC; offset +2h => 16:00 UTC
    const westDate = new Date('2023-09-23T16:00:00.000Z');

    const east = sunPosition(eastDate, lat, +absLon);
    const west = sunPosition(westDate, lat, -absLon);
    // Both are 2 hours (30°) past solar noon; elevation should be equal within 0.5°
    expect(east.elevationDeg).toBeCloseTo(west.elevationDeg, 0);
  });
});
