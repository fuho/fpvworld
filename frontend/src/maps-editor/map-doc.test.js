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
// createMap
// ---------------------------------------------------------------------------
describe('createMap', () => {
  it('creates a map with default values', () => {
    const doc = createMap();
    expect(doc.name).toBe('Untitled');
    expect(doc.size_m).toBe(512);
    expect(doc.spacing_m).toBe(2);
    expect(doc.water_level_m).toBe(0);
    // samples = round(512/2) + 1 = 257
    expect(doc.samples).toBe(257);
    expect(doc.heights).toBeInstanceOf(Float32Array);
    expect(doc.zones).toBeInstanceOf(Uint8Array);
    expect(doc.objects).toEqual([]);
  });

  it('creates a map with custom options', () => {
    const doc = createMap({ name: 'Island', size_m: 256, spacing_m: 4, water_level_m: 1.5 });
    expect(doc.name).toBe('Island');
    expect(doc.size_m).toBe(256);
    expect(doc.spacing_m).toBe(4);
    expect(doc.water_level_m).toBe(1.5);
    // samples = round(256/4) + 1 = 65
    expect(doc.samples).toBe(65);
  });

  it('initialises heights and zones to zero', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples = 6
    expect(doc.heights.every(v => v === 0)).toBe(true);
    expect(doc.zones.every(v => v === 0)).toBe(true);
  });

  it('heights and zones have correct length (samples²)', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples = 6
    expect(doc.heights.length).toBe(6 * 6);
    expect(doc.zones.length).toBe(6 * 6);
  });
});

// ---------------------------------------------------------------------------
// idx
// ---------------------------------------------------------------------------
describe('idx', () => {
  it('maps (0,0) to index 0', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    expect(idx(doc, 0, 0)).toBe(0);
  });

  it('maps (col,0) to col', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples=6
    expect(idx(doc, 3, 0)).toBe(3);
  });

  it('maps (0, row) to row * samples', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples=6
    expect(idx(doc, 0, 2)).toBe(12);
  });

  it('maps (col, row) = col + row*samples', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples=6
    expect(idx(doc, 3, 4)).toBe(3 + 4 * 6);
  });

  it('last cell = samples²-1', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples=6
    expect(idx(doc, 5, 5)).toBe(35);
  });
});

// ---------------------------------------------------------------------------
// Height accessors
// ---------------------------------------------------------------------------
describe('height accessors', () => {
  it('getHeight returns 0 for a fresh map', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    expect(getHeight(doc, 2, 3)).toBe(0);
  });

  it('setHeight / getHeight round-trips', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    setHeight(doc, 2, 3, 42.5);
    expect(getHeight(doc, 2, 3)).toBeCloseTo(42.5);
  });

  it('setHeight does not affect other cells', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    setHeight(doc, 1, 1, 99);
    expect(getHeight(doc, 0, 0)).toBe(0);
    expect(getHeight(doc, 2, 1)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Zone accessors
// ---------------------------------------------------------------------------
describe('zone accessors', () => {
  it('getZone returns GRASS (0) for a fresh map', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    expect(getZone(doc, 0, 0)).toBe(ZONE.GRASS);
  });

  it('setZone / getZone round-trips all ZONE values', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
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
// toJSON / fromJSON round-trip
// ---------------------------------------------------------------------------
describe('toJSON / fromJSON', () => {
  it('round-trips an empty map', () => {
    const doc = createMap({ name: 'Test', size_m: 128, spacing_m: 4, water_level_m: 2 });
    const doc2 = fromJSON(toJSON(doc));
    expect(doc2.name).toBe('Test');
    expect(doc2.size_m).toBe(128);
    expect(doc2.spacing_m).toBe(4);
    expect(doc2.water_level_m).toBe(2);
    expect(doc2.samples).toBe(doc.samples);
    expect(doc2.heights).toBeInstanceOf(Float32Array);
    expect(doc2.zones).toBeInstanceOf(Uint8Array);
    expect(doc2.heights.length).toBe(doc.heights.length);
  });

  it('round-trips height values', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // 6×6
    setHeight(doc, 1, 2, 7.5);
    setHeight(doc, 5, 5, -3.0);
    const doc2 = fromJSON(toJSON(doc));
    expect(getHeight(doc2, 1, 2)).toBeCloseTo(7.5);
    expect(getHeight(doc2, 5, 5)).toBeCloseTo(-3.0);
  });

  it('round-trips zone values', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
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
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    const raw = toJSON(doc);
    expect(Array.isArray(raw.heights)).toBe(true);
    expect(Array.isArray(raw.zones)).toBe(true);
  });

  it('fromJSON throws on wrong version', () => {
    expect(() => fromJSON({ version: 99, name: 'x', size_m: 10, spacing_m: 2 })).toThrow();
  });

  it('fromJSON throws on mismatched heights length', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples=6, count=36
    const raw = toJSON(doc);
    raw.heights = [1, 2, 3]; // wrong length
    expect(() => fromJSON(raw)).toThrow(/heights length/);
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
    const doc = createMap({ name: 'MyMap', size_m: 64, spacing_m: 2, water_level_m: 1 });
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
});

// ---------------------------------------------------------------------------
// toTerrainSpec
// ---------------------------------------------------------------------------
describe('toTerrainSpec', () => {
  it('has required top-level keys', () => {
    const doc = createMap({ size_m: 128, spacing_m: 4 });
    const spec = toTerrainSpec(doc);
    expect(spec).toHaveProperty('size_m', 128);
    expect(spec).toHaveProperty('spacing_m', 4);
    expect(spec).toHaveProperty('samples', doc.samples);
    expect(spec).toHaveProperty('heights');
    expect(spec).toHaveProperty('water_level_m', 0);
    expect(spec).toHaveProperty('lakes');
    expect(spec).toHaveProperty('rivers');
  });

  it('heights is a plain Array', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    const spec = toTerrainSpec(doc);
    expect(Array.isArray(spec.heights)).toBe(true);
  });

  it('heights has correct length', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 }); // samples=6, count=36
    const spec = toTerrainSpec(doc);
    expect(spec.heights.length).toBe(36);
  });

  it('lakes and rivers are empty arrays', () => {
    const doc = createMap();
    const spec = toTerrainSpec(doc);
    expect(spec.lakes).toEqual([]);
    expect(spec.rivers).toEqual([]);
  });

  it('carries through height values', () => {
    const doc = createMap({ size_m: 10, spacing_m: 2 });
    setHeight(doc, 2, 1, 7.0);
    const spec = toTerrainSpec(doc);
    expect(spec.heights[idx(doc, 2, 1)]).toBeCloseTo(7.0);
  });

  it('does not include zone data (zones are map-editor-only)', () => {
    const doc = createMap();
    const spec = toTerrainSpec(doc);
    expect(spec).not.toHaveProperty('zones');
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
