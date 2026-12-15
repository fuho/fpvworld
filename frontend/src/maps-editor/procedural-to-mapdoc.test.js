/**
 * procedural-to-mapdoc.test.js
 *
 * Pure unit tests for the procedural-world → MapDoc converter.
 * No THREE, no WASM, no DOM needed — all functions are pure JS.
 */

import { describe, it, expect } from 'vitest';
import {
  convertWorld,
  convertBando,
  convertCanyon,
  loadBuiltInWorld,
  BUILT_IN_WORLDS,
} from './procedural-to-mapdoc.js';
import { BUNDLED_CHALLENGES } from '../bundled-challenges/index.js';
import { mapDocToGates } from './send-to-race.js';
import { venueTerrain } from '../venue.js';
import { toTerrainSpec, toJSON, fromJSON, ZONE } from './map-doc.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Make a minimal fake sim terrain for testing the world converter. */
function makeFakeSimTerrain(cols = 257, rows = 257, spacing_m = 2) {
  const heights = new Float32Array(cols * rows);
  // Fill with a simple gradient so we can verify sampling works.
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      heights[r * cols + c] = r * 0.01 + c * 0.005; // non-zero gradient
    }
  }
  return {
    heights,
    cols,
    rows,
    spacing_m,
    width_m: (cols - 1) * spacing_m,
    height_m: (rows - 1) * spacing_m,
    water_level_m: -1.0,
  };
}

/** Fake sim that returns a pre-built terrain snapshot. */
function fakeSim(terrain) {
  return { get_terrain: () => terrain };
}

// ---------------------------------------------------------------------------
// BUILT_IN_WORLDS metadata
// ---------------------------------------------------------------------------

describe('BUILT_IN_WORLDS', () => {
  it('has exactly 3 entries', () => {
    expect(BUILT_IN_WORLDS).toHaveLength(3);
  });

  it('each entry has id, label, description', () => {
    for (const w of BUILT_IN_WORLDS) {
      expect(typeof w.id).toBe('string');
      expect(typeof w.label).toBe('string');
      expect(typeof w.description).toBe('string');
    }
  });

  it('ids are world, bando, canyon', () => {
    const ids = BUILT_IN_WORLDS.map(w => w.id);
    expect(ids).toContain('world');
    expect(ids).toContain('bando');
    expect(ids).toContain('canyon');
  });
});

// ---------------------------------------------------------------------------
// loadBuiltInWorld dispatcher
// ---------------------------------------------------------------------------

describe('loadBuiltInWorld', () => {
  it('delegates world → convertWorld', () => {
    const doc = loadBuiltInWorld('world', null);
    expect(doc.name).toBe('Island World');
  });

  it('delegates bando → convertBando', () => {
    const doc = loadBuiltInWorld('bando');
    expect(doc.name).toBe('Bando');
  });

  it('delegates canyon → convertCanyon', () => {
    const doc = loadBuiltInWorld('canyon');
    expect(doc.name).toBe('Canyon');
  });

  it('throws on unknown id', () => {
    expect(() => loadBuiltInWorld('mars')).toThrow();
  });
});

// ---------------------------------------------------------------------------
// convertBando
// ---------------------------------------------------------------------------

describe('convertBando', () => {
  it('produces a MapDoc with correct grid dimensions (400×400, spacing 2)', () => {
    const doc = convertBando();
    expect(doc.width_m).toBe(400);
    expect(doc.height_m).toBe(400);
    expect(doc.spacing_m).toBe(2);
    // cols = round(400/2)+1 = 201
    expect(doc.cols).toBe(201);
    expect(doc.rows).toBe(201);
    expect(doc.heights.length).toBe(201 * 201);
    expect(doc.zones.length).toBe(201 * 201);
  });

  it('keeps the live terrain and scored gates through save and reload', () => {
    const doc = fromJSON(toJSON(convertBando()));
    expect(doc.water_level_m).toBe(-4);
    expect(doc.heights.some(h => h > 10)).toBe(true);
    const gates = mapDocToGates(doc);
    const expected = BUNDLED_CHALLENGES.find(c => c.scene === 'bando').course.gates;
    expect(gates).toHaveLength(11);
    for (const [i, g] of gates.entries()) {
      expect(g.center).toEqual(expected[i].center);
      expect(g.type).toBe(expected[i].type);
      expect(g.radius_m).toBe(expected[i].radius_m);
      expect(g.yaw_rad).toBeCloseTo(expected[i].yaw_rad);
      expect(g.roll_rad ?? 0).toBeCloseTo(expected[i].roll_rad ?? 0);
    }
  });

  it('has a non-empty objects array', () => {
    const doc = convertBando();
    expect(doc.objects.length).toBeGreaterThan(0);
  });

  it('contains the main warehouse shell', () => {
    const doc = convertBando();
    const shell = doc.objects.find(o => o.generator === 'warehouse_shell');
    expect(shell).toBeDefined();
    expect(shell.x).toBe(0);
    expect(shell.y).toBe(0);
  });

  it('contains containers (including one stacked at z≈2.59)', () => {
    const doc = convertBando();
    const containers = doc.objects.filter(o => o.generator === 'container');
    expect(containers.length).toBeGreaterThanOrEqual(3);
    const stacked = containers.find(c => c.z > 2);
    expect(stacked).toBeDefined();
    expect(stacked.z).toBeCloseTo(2.59, 2);
  });

  it('all objects have required fields', () => {
    const doc = convertBando();
    for (const obj of doc.objects) {
      expect(typeof obj.generator).toBe('string');
      expect(typeof obj.seed).toBe('number');
      expect(typeof obj.x).toBe('number');
      expect(typeof obj.y).toBe('number');
      expect(typeof obj.z).toBe('number');
      expect(typeof obj.yaw).toBe('number');
      expect(typeof obj.scale).toBe('number');
      expect(obj.params).toBeDefined();
    }
  });

  it('round-trips through toJSON/fromJSON without data loss', () => {
    const doc = convertBando();
    const json = toJSON(doc);
    const restored = fromJSON(json);
    expect(restored.name).toBe(doc.name);
    expect(restored.objects.length).toBe(doc.objects.length);
    expect(restored.heights.length).toBe(doc.heights.length);
    expect(restored.cols).toBe(doc.cols);
    expect(restored.rows).toBe(doc.rows);
  });
});

// ---------------------------------------------------------------------------
// convertCanyon
// ---------------------------------------------------------------------------

describe('convertCanyon', () => {
  it('produces a MapDoc with correct grid dimensions (300×300)', () => {
    const doc = convertCanyon();
    expect(doc.width_m).toBe(300);
    expect(doc.height_m).toBe(300);
    // cols = round(300/2)+1 = 151
    expect(doc.cols).toBe(151);
    expect(doc.rows).toBe(151);
  });

  it('keeps the live terrain and scored gates through save and reload', () => {
    const doc = fromJSON(toJSON(convertCanyon()));
    expect(doc.water_level_m).toBe(-4);
    expect(doc.heights.some(h => h > 10)).toBe(true);
    const gates = mapDocToGates(doc);
    const expected = BUNDLED_CHALLENGES.find(c => c.scene === 'canyon').course.gates;
    expect(gates).toHaveLength(11);
    for (const [i, g] of gates.entries()) {
      expect(g.center).toEqual(expected[i].center);
      expect(g.type).toBe(expected[i].type);
      expect(g.radius_m).toBe(expected[i].radius_m);
      expect(g.yaw_rad).toBeCloseTo(expected[i].yaw_rad);
      expect(g.roll_rad ?? 0).toBeCloseTo(expected[i].roll_rad ?? 0);
    }
  });

  it('keeps the canyon floor beneath the same world coordinates in Test Fly', () => {
    const doc = convertCanyon();
    const src = venueTerrain('canyon');
    const spec = toTerrainSpec(doc);
    expect(new Float32Array(spec.heights)).toEqual(new Float32Array(src.heights));
    const i = 25 * doc.cols + 80;
    expect(doc.heights[i]).toBeCloseTo(src.heights[(doc.rows - 26) * doc.cols + 80]);
  });

  it('has flag pylons marking corridor edges (12 per side = 24 total)', () => {
    const doc = convertCanyon();
    const pylons = doc.objects.filter(o => o.generator === 'flag_pylon');
    expect(pylons.length).toBe(24);
  });

  it('keeps the dive tube away from spawn', () => {
    const doc = convertCanyon();
    const tube = doc.objects.find(o => o.generator === 'dive_tube');
    expect(tube).toBeDefined();
    expect(tube.y).toBe(-35);
  });

  it('has trees (golden-ratio grove scatter)', () => {
    const doc = convertCanyon();
    const trees = doc.objects.filter(o => o.generator === 'tree');
    // 8 groves × their respective counts = 130 total
    expect(trees.length).toBeGreaterThan(100);
  });

  it('round-trips through toJSON/fromJSON', () => {
    const doc = convertCanyon();
    const restored = fromJSON(toJSON(doc));
    expect(restored.name).toBe('Canyon');
    expect(restored.objects.length).toBe(doc.objects.length);
  });
});

// ---------------------------------------------------------------------------
// convertWorld — structure (sim=null, heights stay zero)
// ---------------------------------------------------------------------------

describe('convertWorld (sim=null)', () => {
  it('produces a 512×512 MapDoc', () => {
    const doc = convertWorld(null);
    expect(doc.width_m).toBe(512);
    expect(doc.height_m).toBe(512);
    expect(doc.spacing_m).toBe(2);
    expect(doc.cols).toBe(257);
    expect(doc.rows).toBe(257);
  });

  it('sets water_level_m to -1', () => {
    const doc = convertWorld(null);
    expect(doc.water_level_m).toBe(-1.0);
  });

  it('has heights array of correct length (zeros when sim=null)', () => {
    const doc = convertWorld(null);
    expect(doc.heights.length).toBe(257 * 257);
    // Without sim, heights are zero
    expect(doc.heights.every(h => h === 0)).toBe(true);
  });

  it('marks inland lake zones as WATER', () => {
    const doc = convertWorld(null);
    // SW lake: physics (-96, -108) maps to a col/row in the 512×512 doc.
    // col = round((−96 + 256) / 2) = round(160/2) = 80; row = round((108+256)/2) = 182
    const centerCol = Math.round((-96 + 256) / 2);
    const centerRow = Math.round((108 + 256) / 2);
    // The exact centre point should be WATER
    expect(doc.zones[centerRow * doc.cols + centerCol]).toBe(ZONE.WATER);
  });

  it('has a non-empty objects array (buildings, gates, etc.)', () => {
    const doc = convertWorld(null);
    expect(doc.objects.length).toBeGreaterThan(10);
  });

  it('includes a launch signpost at (6, 8)', () => {
    const doc = convertWorld(null);
    const sign = doc.objects.find(o => o.generator === 'launch_signpost');
    expect(sign).toBeDefined();
    expect(sign.x).toBe(6);
    expect(sign.y).toBe(8);
  });

  it('includes race gates', () => {
    const doc = convertWorld(null);
    const gates = doc.objects.filter(o => o.generator === 'square_gate');
    expect(gates.length).toBeGreaterThanOrEqual(3);
  });

  it('round-trips through toJSON/fromJSON', () => {
    const doc = convertWorld(null);
    const restored = fromJSON(toJSON(doc));
    expect(restored.name).toBe('Island World');
    expect(restored.objects.length).toBe(doc.objects.length);
    expect(restored.water_level_m).toBe(-1.0);
  });
});

// ---------------------------------------------------------------------------
// convertWorld — height read-back from sim
// ---------------------------------------------------------------------------

describe('convertWorld (with fake sim)', () => {
  it('applies terrain heights from sim.get_terrain()', () => {
    const terrain = makeFakeSimTerrain(257, 257, 2);
    const doc = convertWorld(fakeSim(terrain));
    // Should have non-zero heights
    const allZero = doc.heights.every(h => h === 0);
    expect(allZero).toBe(false);
    expect(doc.heights[0]).toBeCloseTo(2.56, 3);
    expect(toTerrainSpec(doc).heights[0]).toBeCloseTo(0, 3);
    expect(doc.heights[doc.heights.length - 1]).toBeGreaterThan(0);
  });

  it('accepts a larger sim terrain and resamples', () => {
    // Sim may run at 600×600 / 301×301 grid
    const terrain = makeFakeSimTerrain(301, 301, 2);
    // width_m = 600, but doc is 512×512 — should resample without throwing
    const doc = convertWorld(fakeSim(terrain));
    expect(doc.heights.length).toBe(257 * 257);
    // Should not throw and should produce non-NaN values
    expect(doc.heights.every(h => !isNaN(h))).toBe(true);
  });

  it('applies water_level_m from sim terrain', () => {
    const terrain = makeFakeSimTerrain(257, 257, 2);
    terrain.water_level_m = -2.5;
    const doc = convertWorld(fakeSim(terrain));
    expect(doc.water_level_m).toBe(-2.5);
  });

  it('survives sim.get_terrain() throwing (falls back to zero heights)', () => {
    const brokenSim = { get_terrain: () => { throw new Error('wasm not ready'); } };
    expect(() => convertWorld(brokenSim)).not.toThrow();
    const doc = convertWorld(brokenSim);
    expect(doc.heights.every(h => h === 0)).toBe(true);
  });

  it('round-trips heights through toJSON/fromJSON without precision loss', () => {
    const terrain = makeFakeSimTerrain(257, 257, 2);
    const doc = convertWorld(fakeSim(terrain));
    const restored = fromJSON(toJSON(doc));
    // toJSON stores heights as regular Array (f32 precision), restored as Float32Array
    // Compare a spot check at a known index
    const i = 100;
    expect(restored.heights[i]).toBeCloseTo(doc.heights[i], 4);
  });
});

// ---------------------------------------------------------------------------
// Schema contract — all converters must produce valid MapDoc
// ---------------------------------------------------------------------------

describe('schema contract', () => {
  const converters = [
    ['world (null sim)', () => convertWorld(null)],
    ['bando',           () => convertBando()],
    ['canyon',          () => convertCanyon()],
  ];

  for (const [name, build] of converters) {
    describe(name, () => {
      it('has all required MapDoc fields', () => {
        const doc = build();
        expect(typeof doc.name).toBe('string');
        expect(typeof doc.width_m).toBe('number');
        expect(typeof doc.height_m).toBe('number');
        expect(typeof doc.spacing_m).toBe('number');
        expect(typeof doc.cols).toBe('number');
        expect(typeof doc.rows).toBe('number');
        expect(typeof doc.water_level_m).toBe('number');
        expect(doc.heights).toBeInstanceOf(Float32Array);
        expect(doc.zones).toBeInstanceOf(Uint8Array);
        expect(Array.isArray(doc.objects)).toBe(true);
      });

      it('heights.length === cols * rows', () => {
        const doc = build();
        expect(doc.heights.length).toBe(doc.cols * doc.rows);
      });

      it('zones.length === cols * rows', () => {
        const doc = build();
        expect(doc.zones.length).toBe(doc.cols * doc.rows);
      });

      it('zone values are valid ZONE enum values', () => {
        const doc = build();
        const validZones = new Set(Object.values(ZONE));
        expect(doc.zones.every(z => validZones.has(z))).toBe(true);
      });

      it('toJSON produces version:2', () => {
        const doc = build();
        const json = toJSON(doc);
        expect(json.version).toBe(2);
      });

      it('fromJSON(toJSON(doc)) restores identical object count', () => {
        const doc = build();
        const restored = fromJSON(toJSON(doc));
        expect(restored.objects.length).toBe(doc.objects.length);
      });

      it('each object has generator (string), seed (number), params (object)', () => {
        const doc = build();
        for (const obj of doc.objects) {
          expect(typeof obj.generator).toBe('string');
          expect(obj.generator.length).toBeGreaterThan(0);
          expect(typeof obj.seed).toBe('number');
          expect(typeof obj.params).toBe('object');
        }
      });
    });
  }
});
