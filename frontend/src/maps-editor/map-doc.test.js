/**
 * map-doc.test.js — unit tests for the MapDoc model.
 *
 * All pure-logic tests: no THREE, no DOM (except localStorage stub in test-setup.js).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ZONE,
  createMap,
  idx,
  getHeight, setHeight,
  getZone, setZone,
  addObject, removeObject, updateObject,
  toJSON, fromJSON,
  saveLocal, loadLocal,
  toTerrainSpec,
} from './map-doc.js';

// ---------------------------------------------------------------------------
// createMap — square (backward-compat defaults)
// ---------------------------------------------------------------------------
describe('createMap — square defaults', () => {
  it('creates a map with default values (512×512, 2 m spacing)', () => {
    const doc = createMap();
    expect(doc.name).toBe('Untitled');
    expect(doc.width_m).toBe(512);
    expect(doc.height_m).toBe(512);
    expect(doc.spacing_m).toBe(2);
    expect(doc.water_level_m).toBe(0);
    // cols = rows = round(512/2) + 1 = 257
    expect(doc.cols).toBe(257);
    expect(doc.rows).toBe(257);
    expect(doc.heights).toBeInstanceOf(Float32Array);
    expect(doc.zones).toBeInstanceOf(Uint8Array);
    expect(doc.objects).toEqual([]);
  });

  it('creates a map with custom square options', () => {
    const doc = createMap({ name: 'Island', width_m: 256, height_m: 256, spacing_m: 4, water_level_m: 1.5 });
    expect(doc.name).toBe('Island');
    expect(doc.width_m).toBe(256);
    expect(doc.height_m).toBe(256);
    expect(doc.spacing_m).toBe(4);
    expect(doc.water_level_m).toBe(1.5);
    // cols = rows = round(256/4) + 1 = 65
    expect(doc.cols).toBe(65);
    expect(doc.rows).toBe(65);
  });

  it('initialises heights and zones to zero', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    expect(doc.heights.every(v => v === 0)).toBe(true);
    expect(doc.zones.every(v => v === 0)).toBe(true);
  });

  it('heights and zones have correct length (cols*rows)', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    expect(doc.heights.length).toBe(6 * 6);
    expect(doc.zones.length).toBe(6 * 6);
  });
});

// ---------------------------------------------------------------------------
// createMap — non-square
// ---------------------------------------------------------------------------
describe('createMap — non-square', () => {
  it('supports width_m ≠ height_m', () => {
    // width=20, height=10, spacing=2 → cols=11, rows=6
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 });
    expect(doc.width_m).toBe(20);
    expect(doc.height_m).toBe(10);
    expect(doc.cols).toBe(11);
    expect(doc.rows).toBe(6);
    expect(doc.heights.length).toBe(11 * 6);
    expect(doc.zones.length).toBe(11 * 6);
  });

  it('cols and rows are independent', () => {
    const doc = createMap({ width_m: 100, height_m: 50, spacing_m: 5 });
    // cols = round(100/5)+1 = 21, rows = round(50/5)+1 = 11
    expect(doc.cols).toBe(21);
    expect(doc.rows).toBe(11);
  });
});

// ---------------------------------------------------------------------------
// createMap — origin
// ---------------------------------------------------------------------------
describe('createMap — origin', () => {
  it('default origin is all-zero/null', () => {
    const doc = createMap();
    expect(doc.origin.lat).toBeNull();
    expect(doc.origin.lon).toBeNull();
    expect(doc.origin.alt_m).toBe(0);
    expect(doc.origin.x_m).toBe(0);
    expect(doc.origin.y_m).toBe(0);
  });

  it('accepts custom origin', () => {
    const doc = createMap({ origin: { lat: 37.7, lon: -122.4, alt_m: 50, x_m: 100, y_m: -200 } });
    expect(doc.origin.lat).toBeCloseTo(37.7);
    expect(doc.origin.lon).toBeCloseTo(-122.4);
    expect(doc.origin.alt_m).toBe(50);
    expect(doc.origin.x_m).toBe(100);
    expect(doc.origin.y_m).toBe(-200);
  });

  it('partial origin fills missing fields with defaults', () => {
    const doc = createMap({ origin: { lat: 48.8, lon: 2.3 } });
    expect(doc.origin.lat).toBeCloseTo(48.8);
    expect(doc.origin.lon).toBeCloseTo(2.3);
    expect(doc.origin.alt_m).toBe(0);
    expect(doc.origin.x_m).toBe(0);
    expect(doc.origin.y_m).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// idx — square
// ---------------------------------------------------------------------------
describe('idx — square grid', () => {
  it('maps (0,0) to index 0', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    expect(idx(doc, 0, 0)).toBe(0);
  });

  it('maps (col,0) to col', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    expect(idx(doc, 3, 0)).toBe(3);
  });

  it('maps (0, row) to row * cols', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    expect(idx(doc, 0, 2)).toBe(12);
  });

  it('maps (col, row) = col + row*cols', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    expect(idx(doc, 3, 4)).toBe(3 + 4 * 6);
  });

  it('last cell = cols*rows-1', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    expect(idx(doc, 5, 5)).toBe(35);
  });
});

// ---------------------------------------------------------------------------
// idx — non-square (cols ≠ rows)
// ---------------------------------------------------------------------------
describe('idx — non-square grid (cols ≠ rows)', () => {
  // width=20, height=10, spacing=2 → cols=11, rows=6
  it('(0,0) → 0', () => {
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 });
    expect(idx(doc, 0, 0)).toBe(0);
  });

  it('(col=10, row=0) → 10 (last col in first row)', () => {
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 }); // cols=11
    expect(idx(doc, 10, 0)).toBe(10);
  });

  it('(col=0, row=1) → 11 (first col of second row)', () => {
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 }); // cols=11
    expect(idx(doc, 0, 1)).toBe(11);
  });

  it('(col=5, row=3) → 5 + 3*11 = 38', () => {
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 }); // cols=11
    expect(idx(doc, 5, 3)).toBe(5 + 3 * 11);
  });

  it('last cell = cols*rows-1', () => {
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 }); // cols=11, rows=6
    expect(idx(doc, 10, 5)).toBe(11 * 6 - 1);
  });
});

// ---------------------------------------------------------------------------
// Height accessors
// ---------------------------------------------------------------------------
describe('height accessors', () => {
  it('getHeight returns 0 for a fresh map', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    expect(getHeight(doc, 2, 3)).toBe(0);
  });

  it('setHeight / getHeight round-trips', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    setHeight(doc, 2, 3, 42.5);
    expect(getHeight(doc, 2, 3)).toBeCloseTo(42.5);
  });

  it('setHeight does not affect other cells', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    setHeight(doc, 1, 1, 99);
    expect(getHeight(doc, 0, 0)).toBe(0);
    expect(getHeight(doc, 2, 1)).toBe(0);
  });

  it('setHeight/getHeight on non-square doc', () => {
    // cols=11, rows=6
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 });
    setHeight(doc, 10, 5, 7.0);
    expect(getHeight(doc, 10, 5)).toBeCloseTo(7.0);
    // verify raw index
    expect(doc.heights[5 * 11 + 10]).toBeCloseTo(7.0);
  });
});

// ---------------------------------------------------------------------------
// Zone accessors
// ---------------------------------------------------------------------------
describe('zone accessors', () => {
  it('getZone returns GRASS (0) for a fresh map', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    expect(getZone(doc, 0, 0)).toBe(ZONE.GRASS);
  });

  it('setZone / getZone round-trips all ZONE values', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    for (const [name, val] of Object.entries(ZONE)) {
      setZone(doc, 0, 0, val);
      expect(getZone(doc, 0, 0)).toBe(val);
    }
  });
});

// ---------------------------------------------------------------------------
// Object CRUD
// ---------------------------------------------------------------------------
describe('object CRUD', () => {
  const sampleObj = () => ({
    generator: 'tree', seed: 42, params: { density: 0.8 },
    x: 10, y: 0, z: 20, yaw: 0.5, scale: 1,
  });

  it('addObject appends and returns index', () => {
    const doc = createMap();
    const i = addObject(doc, sampleObj());
    expect(i).toBe(0);
    expect(doc.objects.length).toBe(1);
  });

  it('addObject makes a shallow copy (does not share reference)', () => {
    const doc = createMap();
    const o = sampleObj();
    addObject(doc, o);
    o.x = 999;
    expect(doc.objects[0].x).toBe(10);
  });

  it('removeObject removes by index', () => {
    const doc = createMap();
    addObject(doc, { ...sampleObj(), x: 1 });
    addObject(doc, { ...sampleObj(), x: 2 });
    addObject(doc, { ...sampleObj(), x: 3 });
    removeObject(doc, 1);
    expect(doc.objects.length).toBe(2);
    expect(doc.objects[0].x).toBe(1);
    expect(doc.objects[1].x).toBe(3);
  });

  it('updateObject merges patch', () => {
    const doc = createMap();
    addObject(doc, sampleObj());
    updateObject(doc, 0, { x: 55, yaw: 1.2 });
    expect(doc.objects[0].x).toBe(55);
    expect(doc.objects[0].yaw).toBeCloseTo(1.2);
    expect(doc.objects[0].generator).toBe('tree'); // unchanged
  });
});

// ---------------------------------------------------------------------------
// toJSON / fromJSON — v2 round-trip (square)
// ---------------------------------------------------------------------------
describe('toJSON / fromJSON — v2 square round-trip', () => {
  it('round-trips an empty square map', () => {
    const doc = createMap({ name: 'Test', width_m: 128, height_m: 128, spacing_m: 4, water_level_m: 2 });
    const doc2 = fromJSON(toJSON(doc));
    expect(doc2.name).toBe('Test');
    expect(doc2.width_m).toBe(128);
    expect(doc2.height_m).toBe(128);
    expect(doc2.spacing_m).toBe(4);
    expect(doc2.water_level_m).toBe(2);
    expect(doc2.cols).toBe(doc.cols);
    expect(doc2.rows).toBe(doc.rows);
    expect(doc2.heights).toBeInstanceOf(Float32Array);
    expect(doc2.zones).toBeInstanceOf(Uint8Array);
    expect(doc2.heights.length).toBe(doc.heights.length);
  });

  it('round-trips height values', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // 6×6
    setHeight(doc, 1, 2, 7.5);
    setHeight(doc, 5, 5, -3.0);
    const doc2 = fromJSON(toJSON(doc));
    expect(getHeight(doc2, 1, 2)).toBeCloseTo(7.5);
    expect(getHeight(doc2, 5, 5)).toBeCloseTo(-3.0);
  });

  it('round-trips zone values', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    setZone(doc, 0, 0, ZONE.WATER);
    setZone(doc, 3, 2, ZONE.ROCKS);
    const doc2 = fromJSON(toJSON(doc));
    expect(getZone(doc2, 0, 0)).toBe(ZONE.WATER);
    expect(getZone(doc2, 3, 2)).toBe(ZONE.ROCKS);
  });

  it('round-trips objects', () => {
    const doc = createMap();
    addObject(doc, { generator: 'rock', seed: 7, params: {}, x: 1, y: 0, z: 2, yaw: 0, scale: 1.5 });
    const doc2 = fromJSON(toJSON(doc));
    expect(doc2.objects.length).toBe(1);
    expect(doc2.objects[0].generator).toBe('rock');
    expect(doc2.objects[0].scale).toBeCloseTo(1.5);
  });

  it('toJSON stores heights as a plain Array', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    const raw = toJSON(doc);
    expect(Array.isArray(raw.heights)).toBe(true);
    expect(Array.isArray(raw.zones)).toBe(true);
  });

  it('toJSON emits version 2', () => {
    expect(toJSON(createMap()).version).toBe(2);
  });

  it('fromJSON throws on unknown version', () => {
    expect(() => fromJSON({ version: 99, name: 'x', width_m: 10, height_m: 10, spacing_m: 2 })).toThrow();
  });

  it('fromJSON throws on mismatched heights length', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6, count=36
    const raw = toJSON(doc);
    raw.heights = [1, 2, 3]; // wrong length
    expect(() => fromJSON(raw)).toThrow(/heights length/);
  });
});

// ---------------------------------------------------------------------------
// toJSON / fromJSON — rectangular round-trip
// ---------------------------------------------------------------------------
describe('toJSON / fromJSON — rectangular (non-square) round-trip', () => {
  it('round-trips a non-square map', () => {
    // cols=11, rows=6
    const doc = createMap({ name: 'Rect', width_m: 20, height_m: 10, spacing_m: 2 });
    setHeight(doc, 10, 5, 3.14);
    const doc2 = fromJSON(toJSON(doc));
    expect(doc2.width_m).toBe(20);
    expect(doc2.height_m).toBe(10);
    expect(doc2.cols).toBe(11);
    expect(doc2.rows).toBe(6);
    expect(doc2.heights.length).toBe(11 * 6);
    expect(getHeight(doc2, 10, 5)).toBeCloseTo(3.14);
  });

  it('idx math is correct for cols ≠ rows', () => {
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 }); // cols=11
    // (col=5, row=3) should map to 5 + 3*11 = 38
    setHeight(doc, 5, 3, 9.9);
    expect(doc.heights[38]).toBeCloseTo(9.9);
  });
});

// ---------------------------------------------------------------------------
// toJSON / fromJSON — origin round-trip
// ---------------------------------------------------------------------------
describe('toJSON / fromJSON — origin round-trip', () => {
  it('round-trips non-null origin', () => {
    const doc = createMap({ origin: { lat: 37.7, lon: -122.4, alt_m: 50, x_m: 100, y_m: -200 } });
    const doc2 = fromJSON(toJSON(doc));
    expect(doc2.origin.lat).toBeCloseTo(37.7);
    expect(doc2.origin.lon).toBeCloseTo(-122.4);
    expect(doc2.origin.alt_m).toBe(50);
    expect(doc2.origin.x_m).toBe(100);
    expect(doc2.origin.y_m).toBe(-200);
  });

  it('round-trips null lat/lon', () => {
    const doc = createMap(); // default origin: lat=null, lon=null
    const doc2 = fromJSON(toJSON(doc));
    expect(doc2.origin.lat).toBeNull();
    expect(doc2.origin.lon).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// fromJSON — v1 → v2 backward-compat migration
// ---------------------------------------------------------------------------
describe('fromJSON — v1 backward-compat migration', () => {
  it('migrates a v1 square doc to v2 schema', () => {
    const v1Doc = {
      version: 1,
      name: 'OldMap',
      size_m: 256,
      spacing_m: 4,
      samples: 65,
      water_level_m: 1.5,
      heights: new Array(65 * 65).fill(0),
      zones:   new Array(65 * 65).fill(0),
      objects: [],
    };
    const doc = fromJSON(v1Doc);
    expect(doc.width_m).toBe(256);
    expect(doc.height_m).toBe(256);
    expect(doc.cols).toBe(65);
    expect(doc.rows).toBe(65);
    expect(doc.spacing_m).toBe(4);
    expect(doc.water_level_m).toBeCloseTo(1.5);
    expect(doc.heights.length).toBe(65 * 65);
  });

  it('migrated v1 doc has default origin', () => {
    const v1Doc = {
      version: 1,
      name: 'OldMap',
      size_m: 64,
      spacing_m: 2,
      samples: 33,
      water_level_m: 0,
      heights: new Array(33 * 33).fill(0),
      zones:   new Array(33 * 33).fill(0),
      objects: [],
    };
    const doc = fromJSON(v1Doc);
    expect(doc.origin.lat).toBeNull();
    expect(doc.origin.lon).toBeNull();
    expect(doc.origin.alt_m).toBe(0);
  });

  it('migrated v1 doc preserves height values', () => {
    const samples = 33;
    const heights = new Array(samples * samples).fill(0);
    heights[2 * samples + 3] = 7.5; // col=3, row=2
    const v1Doc = {
      version: 1,
      name: 'OldMap',
      size_m: 64,
      spacing_m: 2,
      samples,
      water_level_m: 0,
      heights,
      zones: new Array(samples * samples).fill(0),
      objects: [],
    };
    const doc = fromJSON(v1Doc);
    expect(getHeight(doc, 3, 2)).toBeCloseTo(7.5);
  });
});

// ---------------------------------------------------------------------------
// localStorage round-trip
// ---------------------------------------------------------------------------
describe('saveLocal / loadLocal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saveLocal + loadLocal round-trips the map', () => {
    const doc = createMap({ name: 'MyMap', width_m: 64, height_m: 64, spacing_m: 2, water_level_m: 1 });
    setHeight(doc, 0, 0, 3.14);
    saveLocal(doc);
    const doc2 = loadLocal('MyMap');
    expect(doc2).not.toBeNull();
    expect(doc2.name).toBe('MyMap');
    expect(getHeight(doc2, 0, 0)).toBeCloseTo(3.14);
  });

  it('loadLocal returns null for unknown key', () => {
    expect(loadLocal('nonexistent')).toBeNull();
  });

  it('saveLocal accepts a custom key', () => {
    const doc = createMap({ name: 'MyMap' });
    saveLocal(doc, 'custom-slot');
    expect(loadLocal('custom-slot')).not.toBeNull();
    expect(loadLocal('MyMap')).toBeNull();
  });

  // Bug #1 guard: loadLocal with corrupt JSON returns null, does not throw
  it('loadLocal returns null for corrupt JSON (does not throw)', () => {
    localStorage.setItem('fpvsim.mapdoc.corrupt', '{not valid json');
    expect(() => loadLocal('corrupt')).not.toThrow();
    expect(loadLocal('corrupt')).toBeNull();
  });

  // Bug #1 guard: loadLocal with unsupported version returns null, does not throw
  it('loadLocal returns null for unsupported map version (does not throw)', () => {
    localStorage.setItem('fpvsim.mapdoc.badver', JSON.stringify({ version: 999 }));
    expect(() => loadLocal('badver')).not.toThrow();
    expect(loadLocal('badver')).toBeNull();
  });

  // Bug #4 guard: saveLocal returns false when setItem throws (quota / blocked)
  it('saveLocal returns false when storage throws (does not throw)', () => {
    const origSetItem = localStorage.setItem;
    localStorage.setItem = vi.fn(() => { throw new DOMException('QuotaExceededError'); });
    const doc = createMap({ name: 'QuotaTest' });
    let result;
    expect(() => { result = saveLocal(doc); }).not.toThrow();
    expect(result).toBe(false);
    localStorage.setItem = origSetItem;
  });

  // Bug #4 guard: saveLocal returns true on success (happy path)
  it('saveLocal returns true on success', () => {
    const doc = createMap({ name: 'SuccessTest' });
    expect(saveLocal(doc)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// toTerrainSpec
// ---------------------------------------------------------------------------
describe('toTerrainSpec', () => {
  it('has required top-level keys (locked schema)', () => {
    const doc = createMap({ width_m: 128, height_m: 128, spacing_m: 4 });
    const spec = toTerrainSpec(doc);
    expect(spec).toHaveProperty('width_m', 128);
    expect(spec).toHaveProperty('height_m', 128);
    expect(spec).toHaveProperty('spacing_m', 4);
    expect(spec).toHaveProperty('cols', doc.cols);
    expect(spec).toHaveProperty('rows', doc.rows);
    expect(spec).toHaveProperty('heights');
    expect(spec).toHaveProperty('water_level_m', 0);
    expect(spec).toHaveProperty('origin');
    expect(spec).toHaveProperty('lakes');
    expect(spec).toHaveProperty('rivers');
  });

  it('heights is a plain Array', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    const spec = toTerrainSpec(doc);
    expect(Array.isArray(spec.heights)).toBe(true);
  });

  it('heights has correct length (cols*rows)', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 }); // cols=rows=6
    const spec = toTerrainSpec(doc);
    expect(spec.heights.length).toBe(36);
  });

  it('non-square: height count = cols*rows', () => {
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 }); // cols=11, rows=6
    const spec = toTerrainSpec(doc);
    expect(spec.cols).toBe(11);
    expect(spec.rows).toBe(6);
    expect(spec.heights.length).toBe(11 * 6);
  });

  it('lakes and rivers are empty arrays', () => {
    const doc = createMap();
    const spec = toTerrainSpec(doc);
    expect(spec.lakes).toEqual([]);
    expect(spec.rivers).toEqual([]);
  });

  it('converts north-first editor rows to south-first physics rows', () => {
    const doc = createMap({ width_m: 10, height_m: 10, spacing_m: 2 });
    setHeight(doc, 2, 1, 7.0);
    const spec = toTerrainSpec(doc);
    expect(spec.heights[idx(doc, 2, doc.rows - 2)]).toBeCloseTo(7.0);
  });

  it('does not include zone data (zones are map-editor-only)', () => {
    const doc = createMap();
    const spec = toTerrainSpec(doc);
    expect(spec).not.toHaveProperty('zones');
  });

  it('origin is included in TerrainSpec', () => {
    const doc = createMap({ origin: { lat: 48.8, lon: 2.3, alt_m: 35, x_m: 0, y_m: 0 } });
    const spec = toTerrainSpec(doc);
    expect(spec.origin.lat).toBeCloseTo(48.8);
    expect(spec.origin.lon).toBeCloseTo(2.3);
    expect(spec.origin.alt_m).toBe(35);
  });
});

// ---------------------------------------------------------------------------
// ZONE enum
// ---------------------------------------------------------------------------
describe('ZONE enum', () => {
  it('has all expected keys', () => {
    expect(ZONE).toHaveProperty('GRASS', 0);
    expect(ZONE).toHaveProperty('SAND', 1);
    expect(ZONE).toHaveProperty('WATER', 2);
    expect(ZONE).toHaveProperty('GRAVEL', 3);
    expect(ZONE).toHaveProperty('ROCKS', 4);
  });

  it('is frozen (immutable)', () => {
    expect(Object.isFrozen(ZONE)).toBe(true);
  });
});
