/**
 * send-to-race.test.js — unit tests for the "Send to Race" feature.
 *
 * Covers:
 *   (a) A valid MapDoc round-trips through buildRaceCourse → deserializeCourse
 *   (b) Empty/degenerate maps are rejected by validateMapForRace
 *   (c) sendToRace persists to an injectable store and can be read back
 *
 * All tests are pure (no DOM, no WASM, no real localStorage).
 */

import { describe, it, expect } from 'vitest';
import { createMap, addObject } from './map-doc.js';
import { createHoopGate } from '../assets/race.js';
import { deserializeCourse } from '../gate-editor.js';
import {
  validateMapForRace,
  mapDocToGates,
  buildRaceCourse,
  sendToRace,
  MIN_GATE_COUNT,
} from './send-to-race.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a minimal MapDoc with `n` square_gate objects. */
function makeDocWithGates(n = 2, generator = 'square_gate') {
  const doc = createMap({ name: 'Test Map', width_m: 100, height_m: 100, spacing_m: 2 });
  for (let i = 0; i < n; i++) {
    addObject(doc, {
      generator,
      seed: i,
      params: {},
      x: i * 10,
      y: 0,
      z: 3,
      yaw: 0,
      scale: 1,
    });
  }
  return doc;
}

/** Minimal in-memory localStorage stub. */
function makeStore() {
  const _data = {};
  return {
    getItem: (k) => _data[k] ?? null,
    setItem: (k, v) => { _data[k] = v; },
    removeItem: (k) => { delete _data[k]; },
    _data,
  };
}

// ---------------------------------------------------------------------------
// validateMapForRace
// ---------------------------------------------------------------------------

describe('validateMapForRace', () => {
  it('rejects null doc', () => {
    const r = validateMapForRace(null);
    expect(r.ok).toBe(false);
    expect(r.reason).toBeTruthy();
  });

  it('rejects doc with no objects array', () => {
    const r = validateMapForRace({ objects: undefined });
    expect(r.ok).toBe(false);
  });

  it('rejects doc with zero objects', () => {
    const doc = createMap({ name: 'Empty' });
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/no gate objects/i);
  });

  it('rejects doc with only non-gate objects', () => {
    const doc = createMap({ name: 'Trees Only' });
    addObject(doc, { generator: 'tree', seed: 1, params: {}, x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/no gate objects/i);
  });

  it(`rejects doc with fewer than ${MIN_GATE_COUNT} fly-through gates`, () => {
    const doc = makeDocWithGates(MIN_GATE_COUNT - 1);
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/at least/i);
  });

  it('rejects doc with only flag_pylons (turn markers only, zero fly-through)', () => {
    const doc = makeDocWithGates(4, 'flag_pylon');
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/fly-through/i);
  });

  it('rejects gate object with NaN position', () => {
    const doc = createMap({ name: 'Bad Gate' });
    addObject(doc, { generator: 'square_gate', seed: 1, params: {}, x: NaN, y: 0, z: 3, yaw: 0, scale: 1 });
    addObject(doc, { generator: 'square_gate', seed: 2, params: {}, x: 10, y: 0, z: 3, yaw: 0, scale: 1 });
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/non-finite/i);
  });

  it('rejects gate object with Infinity position', () => {
    const doc = createMap({ name: 'Inf Gate' });
    addObject(doc, { generator: 'hoop_gate', seed: 1, params: {}, x: Infinity, y: 0, z: 3, yaw: 0, scale: 1 });
    addObject(doc, { generator: 'hoop_gate', seed: 2, params: {}, x: 10, y: 0, z: 3, yaw: 0, scale: 1 });
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/non-finite/i);
  });

  it('accepts a doc with exactly MIN_GATE_COUNT fly-through gates', () => {
    const doc = makeDocWithGates(MIN_GATE_COUNT);
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(true);
  });

  it('accepts a mix of fly-through + turn markers as long as fly-through count >= MIN', () => {
    const doc = makeDocWithGates(MIN_GATE_COUNT, 'square_gate');
    // Add some pylons on top — should not block validation
    addObject(doc, { generator: 'flag_pylon', seed: 99, params: {}, x: 5, y: 5, z: 0, yaw: 0, scale: 1 });
    const r = validateMapForRace(doc);
    expect(r.ok).toBe(true);
  });

  it('accepts a valid doc with hoop gates', () => {
    const doc = makeDocWithGates(3, 'hoop_gate');
    expect(validateMapForRace(doc).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// mapDocToGates
// ---------------------------------------------------------------------------

describe('mapDocToGates', () => {
  it('returns empty array for null doc', () => {
    expect(mapDocToGates(null)).toEqual([]);
  });

  it('converts square_gate objects to gates with correct shape', () => {
    const doc = makeDocWithGates(2);
    const gates = mapDocToGates(doc);
    expect(gates).toHaveLength(2);
    for (const g of gates) {
      expect(Array.isArray(g.center)).toBe(true);
      expect(g.center).toHaveLength(3);
      expect(g.center.every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(g.yaw_rad)).toBe(true);
      expect(Number.isFinite(g.radius_m)).toBe(true);
      expect(Number.isFinite(g.tube_radius_m)).toBe(true);
      expect(typeof g.type).toBe('string');
    }
  });

  it('converts the base position and rotation to an opening and heading', () => {
    const doc = createMap({ name: 'Pos Test', width_m: 100, height_m: 100, spacing_m: 2 });
    addObject(doc, { generator: 'square_gate', seed: 1, params: {}, x: 7, y: 13, z: 4.5, yaw: 0.5, scale: 1 });
    const [g] = mapDocToGates(doc);
    expect(g.center).toEqual([7, 13, 6.59]);
    expect(g.yaw_rad).toBeCloseTo(-0.5);
  });

  it('skips non-gate objects', () => {
    const doc = createMap({ name: 'Mixed' });
    addObject(doc, { generator: 'tree', seed: 1, params: {}, x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
    addObject(doc, { generator: 'square_gate', seed: 2, params: {}, x: 5, y: 5, z: 3, yaw: 0, scale: 1 });
    addObject(doc, { generator: 'building', seed: 3, params: {}, x: 10, y: 10, z: 0, yaw: 0, scale: 1 });
    const gates = mapDocToGates(doc);
    expect(gates).toHaveLength(1);
    expect(gates[0].center).toEqual([5, 5, 5.09]);
  });

  it('flag_pylon produces a turn marker gate with a side field', () => {
    const doc = createMap({ name: 'Pylon' });
    addObject(doc, { generator: 'flag_pylon', seed: 1, params: {}, x: 3, y: 3, z: 0, yaw: 0, scale: 1 });
    const [g] = mapDocToGates(doc);
    expect(g).toBeDefined();
    expect(g.type).toBe('flag');
    expect(g.side).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// buildRaceCourse — round-trip through deserializeCourse
// ---------------------------------------------------------------------------

describe('buildRaceCourse', () => {
  it('produces a course envelope that round-trips through deserializeCourse', () => {
    const doc = makeDocWithGates(3);
    const envelope = buildRaceCourse(doc);

    // Must be parseable by deserializeCourse (the course-picker uses this path)
    let result;
    expect(() => { result = deserializeCourse(envelope); }).not.toThrow();
    expect(result.gates).toHaveLength(3);
    // Each gate must have a valid center
    for (const g of result.gates) {
      expect(Array.isArray(g.center)).toBe(true);
      expect(g.center).toHaveLength(3);
      expect(g.center.every(Number.isFinite)).toBe(true);
    }
  });

  it('uses doc.name as the course name by default', () => {
    const doc = makeDocWithGates(2);
    doc.name = 'My Epic Map';
    const envelope = buildRaceCourse(doc);
    expect(envelope.name).toBe('My Epic Map');
  });

  it('accepts an explicit courseName override', () => {
    const doc = makeDocWithGates(2);
    const envelope = buildRaceCourse(doc, 'Override Name');
    expect(envelope.name).toBe('Override Name');
  });

  it('falls back to "Untitled" when name is empty', () => {
    const doc = makeDocWithGates(2);
    doc.name = '';
    const envelope = buildRaceCourse(doc);
    expect(envelope.name).toBe('Untitled');
  });

  it('gate positions survive the round-trip (center must match)', () => {
    const doc = createMap({ name: 'Roundtrip', width_m: 100, height_m: 100, spacing_m: 2 });
    addObject(doc, { generator: 'square_gate', seed: 1, params: {}, x: 12.5, y: -4.0, z: 3.2, yaw: 1.1, scale: 1 });
    addObject(doc, { generator: 'hoop_gate',   seed: 2, params: { radius: 1, tube: 0.1 }, x: 25.0, y:  8.0, z: 2.0, yaw: 0.0, scale: 1.5 });
    const envelope = buildRaceCourse(doc);
    const { gates } = deserializeCourse(envelope);
    expect(gates[0].center).toEqual([12.5, -4.0, 3.2 + 2.09]);
    const { centerHeight } = createHoopGate(2, { radius: 1, tube: 0.1 });
    expect(gates[1].center).toEqual([25, 8, 2 + 1.5 * centerHeight]);
    expect(gates[1].type).toBe('round');
    expect(gates[1].radius_m).toBe(1.5);
    expect(gates[1].tube_radius_m).toBeCloseTo(0.15);
  });
});

// ---------------------------------------------------------------------------
// sendToRace — storage integration
// ---------------------------------------------------------------------------

describe('sendToRace', () => {
  it('rejects an invalid doc without touching the store', () => {
    const store = makeStore();
    const doc = createMap({ name: 'Empty' }); // no gates
    const result = sendToRace(doc, store);
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
    // Nothing was written to the store
    expect(store.getItem('fpvsim_courses')).toBeNull();
  });

  it('saves a valid doc to the store and returns ok + courseName', () => {
    const store = makeStore();
    const doc = makeDocWithGates(3);
    doc.name = 'My Race Map';
    const result = sendToRace(doc, store);
    expect(result.ok).toBe(true);
    expect(result.courseName).toBe('My Race Map');

    // The stored JSON must be loadable by gate-editor's loadCourses path
    const raw = store.getItem('fpvsim_courses');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw);
    expect(parsed['My Race Map']).toBeDefined();
  });

  it('saved course round-trips through deserializeCourse', () => {
    const store = makeStore();
    const doc = makeDocWithGates(2);
    doc.name = 'Roundtrip Test';
    sendToRace(doc, store);

    const parsed = JSON.parse(store.getItem('fpvsim_courses'));
    const envelope = parsed['Roundtrip Test'];
    let result;
    expect(() => { result = deserializeCourse(envelope); }).not.toThrow();
    expect(result.gates).toHaveLength(2);
  });

  it('overwrites an existing course with the same name', () => {
    const store = makeStore();
    const doc2gates = makeDocWithGates(2);
    doc2gates.name = 'Overwrite Me';
    sendToRace(doc2gates, store);

    const doc3gates = makeDocWithGates(3);
    doc3gates.name = 'Overwrite Me';
    sendToRace(doc3gates, store);

    const parsed = JSON.parse(store.getItem('fpvsim_courses'));
    const { gates } = deserializeCourse(parsed['Overwrite Me']);
    expect(gates).toHaveLength(3);
  });

  it('preserves existing courses in the store when adding a new one', () => {
    const store = makeStore();
    // Pre-populate with an existing course
    store.setItem('fpvsim_courses', JSON.stringify({
      'Existing Course': { schema: 1, name: 'Existing Course', gates: [
        { center: [0, 0, 3], yaw_rad: 0, radius_m: 1.5, tube_radius_m: 0.08, type: 'square' },
        { center: [10, 0, 3], yaw_rad: 0, radius_m: 1.5, tube_radius_m: 0.08, type: 'square' },
      ]},
    }));

    const doc = makeDocWithGates(2);
    doc.name = 'New Course';
    sendToRace(doc, store);

    const parsed = JSON.parse(store.getItem('fpvsim_courses'));
    expect(parsed['Existing Course']).toBeDefined(); // must survive
    expect(parsed['New Course']).toBeDefined();       // must be added
  });

  it('returns error if localStorage is not available (null store)', () => {
    // Pass null as store to simulate unavailable storage (no window.localStorage).
    // We pass null explicitly; sendToRace treats null store + no window as error.
    const doc = makeDocWithGates(2);
    // Simulate unavailable store: pass undefined so sendToRace tries window.localStorage
    // In this Node test environment window is undefined so it should fail gracefully.
    // We test the explicit null path here.
    const result = sendToRace(doc, null);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/localStorage/i);
  });

  it('carries custom terrain and placed solid objects through buildRaceCourse -> deserializeCourse -> buildCustomWorldLayout', async () => {
    const { buildCustomWorldLayout } = await import('../custom-world.js');
    const doc = makeDocWithGates(2);
    doc.name = 'Custom Quarry';
    // Sculpt a hill at row 0 (north edge in editor -> last row in physics after row reversal)
    doc.heights[0] = 6.25;
    doc.objects.push(
      { generator: 'tractor', seed: 1, params: {}, x: 12, y: 8, z: 0, yaw: 0.4, scale: 1 },
      { generator: 'excavator', seed: 2, params: {}, x: -10, y: 14, z: 0, yaw: 1.2, scale: 1 },
      { generator: 'bus', seed: 3, params: {}, x: 0, y: -15, z: 0, yaw: 0, scale: 1 },
    );

    const store = makeStore();
    const res = sendToRace(doc, store);
    expect(res.ok).toBe(true);

    const raw = JSON.parse(store.getItem('fpvsim_courses'))['Custom Quarry'];
    const parsed = deserializeCourse(raw);
    expect(parsed.gates).toHaveLength(2);
    expect(parsed.world).toBeDefined();
    expect(parsed.world.terrain.cols).toBe(doc.cols);
    // Editor row 0 (north) must reverse to physics last row (rows - 1)
    expect(parsed.world.terrain.heights[(doc.rows - 1) * doc.cols]).toBeCloseTo(6.25, 2);
    expect(parsed.world.objects).toHaveLength(3);

    const built = buildCustomWorldLayout(parsed.world, parsed.world.terrain);
    expect(built.placedCount).toBe(3);
    expect(built.colliders.length).toBeGreaterThanOrEqual(6);
  });
});
