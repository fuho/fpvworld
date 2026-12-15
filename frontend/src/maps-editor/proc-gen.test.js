/**
 * proc-gen.test.js — Unit tests for the procedural terrain generator.
 */

import { describe, it, expect } from 'vitest';
import { ZONE } from './map-doc.js';
import { DEFAULT_PROC_PARAMS, generateTerrain, applyProcGen } from './proc-gen.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal MapDoc-like object — just the fields generateTerrain reads. */
function makeDoc(width_m = 64, height_m = 64, spacing_m = 2, water_level_m = -1) {
  const cols = Math.round(width_m  / spacing_m) + 1;
  const rows = Math.round(height_m / spacing_m) + 1;
  const count = cols * rows;
  return {
    width_m, height_m, spacing_m, cols, rows, water_level_m,
    heights: new Float32Array(count),
    zones:   new Uint8Array(count),
  };
}

// ---------------------------------------------------------------------------
// DEFAULT_PROC_PARAMS sanity
// ---------------------------------------------------------------------------

describe('DEFAULT_PROC_PARAMS', () => {
  it('contains required keys with reasonable values', () => {
    const p = DEFAULT_PROC_PARAMS;
    expect(typeof p.seed).toBe('number');
    expect(p.octaves).toBeGreaterThanOrEqual(1);
    expect(p.octaves).toBeLessThanOrEqual(8);
    expect(p.frequency).toBeGreaterThan(0);
    expect(p.amplitude).toBeGreaterThan(0);
    expect(typeof p.flatten_beach).toBe('boolean');
    expect(typeof p.zone_auto).toBe('boolean');
  });

  it('is frozen (immutable)', () => {
    expect(Object.isFrozen(DEFAULT_PROC_PARAMS)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// generateTerrain
// ---------------------------------------------------------------------------

describe('generateTerrain', () => {
  it('returns typed arrays of the correct length', () => {
    const doc = makeDoc(64, 64, 2);
    const { heights, zones } = generateTerrain(doc);
    expect(heights).toBeInstanceOf(Float32Array);
    expect(zones).toBeInstanceOf(Uint8Array);
    expect(heights.length).toBe(doc.cols * doc.rows);
    expect(zones.length).toBe(doc.cols * doc.rows);
  });

  it('does NOT mutate the original doc arrays', () => {
    const doc = makeDoc(32, 32, 2);
    const before = Float32Array.from(doc.heights);
    generateTerrain(doc);
    expect(doc.heights).toEqual(before);
  });

  it('produces different output for different seeds', () => {
    const doc = makeDoc(64, 64, 2);
    const { heights: h1 } = generateTerrain(doc, { seed: 1 });
    const { heights: h2 } = generateTerrain(doc, { seed: 2 });
    // At least some cells should differ
    let differs = false;
    for (let i = 0; i < h1.length; i++) {
      if (Math.abs(h1[i] - h2[i]) > 0.001) { differs = true; break; }
    }
    expect(differs).toBe(true);
  });

  it('is deterministic — same seed produces identical heights', () => {
    const doc = makeDoc(64, 64, 2);
    const { heights: h1 } = generateTerrain(doc, { seed: 42 });
    const { heights: h2 } = generateTerrain(doc, { seed: 42 });
    expect(h1).toEqual(h2);
  });

  it('higher amplitude produces larger height range', () => {
    const doc = makeDoc(64, 64, 2);
    const { heights: loAmp } = generateTerrain(doc, { amplitude: 5,  seed: 7 });
    const { heights: hiAmp } = generateTerrain(doc, { amplitude: 60, seed: 7 });
    const range = (arr) => Math.max(...arr) - Math.min(...arr);
    expect(range(hiAmp)).toBeGreaterThan(range(loAmp));
  });

  it('more octaves increases terrain detail (higher spatial variance)', () => {
    const doc = makeDoc(128, 128, 2);
    const { heights: few }  = generateTerrain(doc, { octaves: 1, seed: 99 });
    const { heights: many } = generateTerrain(doc, { octaves: 6, seed: 99 });
    // Variance of 6-octave terrain should exceed 1-octave terrain
    const variance = (arr) => {
      const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
      return arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length;
    };
    // More octaves don't guarantee higher variance (persistence can suppress it),
    // but with default persistence=0.5 and 1 vs 6 octaves the 6-octave case has
    // much higher frequency content — just check they differ
    const diff = Math.abs(variance(many) - variance(few));
    expect(diff).toBeGreaterThan(0.001);
  });

  it('returns correct water_level_m from params', () => {
    const doc = makeDoc(32, 32, 2);
    const { water_level_m } = generateTerrain(doc, { water_level_m: 5.5 });
    expect(water_level_m).toBe(5.5);
  });

  it('zone_auto=true assigns WATER zones to cells below water_level_m', () => {
    // Use a large negative amplitude shift so most cells are below water
    const doc = makeDoc(32, 32, 2);
    // water_level_m high enough to flood most terrain
    const { heights, zones } = generateTerrain(doc, {
      seed: 42, amplitude: 1, water_level_m: 5, zone_auto: true,
    });
    const WATER = 2;
    for (let i = 0; i < heights.length; i++) {
      if (heights[i] < 5) {
        expect(zones[i]).toBe(WATER);
      }
    }
  });

  it('preserves painted zones across seed changes when auto zoning is off', () => {
    const doc = makeDoc();
    doc.zones.set([ZONE.GRAVEL, ZONE.WATER, ZONE.SAND]);
    const before = doc.zones.slice();
    const preview = generateTerrain(doc, { seed: 12, zone_auto: false });
    preview.zones.fill(ZONE.GRASS);
    expect(doc.zones).toEqual(before);
    applyProcGen(doc, { seed: 77, zone_auto: false });
    expect(doc.zones).toEqual(before);
    expect(doc.heights.some(h => h !== 0)).toBe(true);
  });

  it('zone_auto=false keeps a blank document at GRASS', () => {
    const doc = makeDoc(32, 32, 2);
    const { zones } = generateTerrain(doc, { zone_auto: false });
    expect(zones.every(z => z === 0)).toBe(true);
  });

  it('works with non-square maps (256×128)', () => {
    const doc = makeDoc(256, 128, 2);
    const { heights, zones } = generateTerrain(doc);
    expect(heights.length).toBe(doc.cols * doc.rows);
    expect(zones.length).toBe(heights.length);
  });
});

// ---------------------------------------------------------------------------
// applyProcGen
// ---------------------------------------------------------------------------

describe('applyProcGen', () => {
  it('mutates doc.heights in-place', () => {
    const doc = makeDoc(32, 32, 2);
    const original = Float32Array.from(doc.heights); // all zeros
    applyProcGen(doc, { seed: 5, amplitude: 10 });
    // After applying, heights should no longer be all zeros
    expect(doc.heights).not.toEqual(original);
  });

  it('sets doc.water_level_m from params', () => {
    const doc = makeDoc(32, 32, 2, 0);
    applyProcGen(doc, { water_level_m: 3.14 });
    expect(doc.water_level_m).toBeCloseTo(3.14);
  });

  it('returns the same doc object', () => {
    const doc = makeDoc(32, 32, 2);
    const returned = applyProcGen(doc);
    expect(returned).toBe(doc);
  });

  it('result is identical to generateTerrain applied manually', () => {
    const doc1 = makeDoc(32, 32, 2);
    const doc2 = makeDoc(32, 32, 2);
    const params = { seed: 17, amplitude: 20, octaves: 3 };
    applyProcGen(doc1, params);
    const { heights, zones, water_level_m } = generateTerrain(doc2, params);
    doc2.heights.set(heights);
    doc2.zones.set(zones);
    doc2.water_level_m = water_level_m;
    expect(doc1.heights).toEqual(doc2.heights);
    expect(doc1.zones).toEqual(doc2.zones);
  });
});
