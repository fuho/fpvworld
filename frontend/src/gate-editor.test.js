/**
 * Tests for the pure course-data model in gate-editor.js. These cover only the
 * DOM-free helpers (gate edits, yaw recompute, course (de)serialization, and
 * storage against an injectable store) — the panel UI and key/role wiring are
 * browser-only and exercised by hand.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  GATE_SIZES, SCHEMA_VERSION, STORAGE_KEY,
  makeGate, cloneGates, addGate, deleteGate, updateGate, moveGate,
  reorderGate, recomputeYaws,
  serializeCourse, deserializeCourse, loadCourses, saveCourse, deleteCourse,
  courseToShareString, courseFromShareString,
} from './gate-editor.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// A simple Map-backed store with the localStorage methods the module uses.
function makeStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

function g(center, yaw = 0, radius = 1.5, tube = 0.08) {
  return { center, yaw_rad: yaw, radius_m: radius, tube_radius_m: tube };
}

// ---------------------------------------------------------------------------
// makeGate / cloneGates
// ---------------------------------------------------------------------------

describe('makeGate', () => {
  it('uses the medium preset by default', () => {
    const gate = makeGate([1, 2, 3]);
    expect(gate.center).toEqual([1, 2, 3]);
    expect(gate.radius_m).toBe(GATE_SIZES.medium.radius_m);
    expect(gate.tube_radius_m).toBe(GATE_SIZES.medium.tube_radius_m);
    expect(gate.yaw_rad).toBe(0);
  });

  it('applies a named size preset', () => {
    expect(makeGate([0, 0, 0], 'small').radius_m).toBe(GATE_SIZES.small.radius_m);
    expect(makeGate([0, 0, 0], 'large').radius_m).toBe(GATE_SIZES.large.radius_m);
  });

  it('falls back to medium for an unknown size', () => {
    expect(makeGate([0, 0, 0], 'huge').radius_m).toBe(GATE_SIZES.medium.radius_m);
  });

  it('copies the center array (no aliasing)', () => {
    const c = [1, 2, 3];
    const gate = makeGate(c);
    c[0] = 99;
    expect(gate.center[0]).toBe(1);
  });
});

describe('cloneGates', () => {
  it('deep-copies centers so edits do not leak back', () => {
    const src = [g([1, 2, 3])];
    const copy = cloneGates(src);
    copy[0].center[0] = 99;
    copy[0].yaw_rad = 5;
    expect(src[0].center[0]).toBe(1);
    expect(src[0].yaw_rad).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// add / delete / update / move (immutable)
// ---------------------------------------------------------------------------

describe('addGate', () => {
  it('appends without mutating the input', () => {
    const gates = [g([0, 0, 0])];
    const next = addGate(gates, g([1, 1, 1]));
    expect(next).toHaveLength(2);
    expect(gates).toHaveLength(1);
  });
});

describe('deleteGate', () => {
  it('removes the gate at index', () => {
    const gates = [g([0, 0, 0]), g([1, 1, 1]), g([2, 2, 2])];
    const next = deleteGate(gates, 1);
    expect(next.map((x) => x.center[0])).toEqual([0, 2]);
  });

  it('returns the list unchanged for an out-of-range index', () => {
    const gates = [g([0, 0, 0])];
    expect(deleteGate(gates, 5)).toBe(gates);
    expect(deleteGate(gates, -1)).toBe(gates);
  });
});

describe('updateGate', () => {
  it('merges a patch into the gate at index', () => {
    const gates = [g([0, 0, 0]), g([1, 1, 1])];
    const next = updateGate(gates, 1, { yaw_rad: 2 });
    expect(next[1].yaw_rad).toBe(2);
    expect(next[1].center).toEqual([1, 1, 1]);
    expect(gates[1].yaw_rad).toBe(0); // input untouched
  });

  it('ignores an out-of-range index', () => {
    const gates = [g([0, 0, 0])];
    expect(updateGate(gates, 9, { yaw_rad: 1 })).toBe(gates);
  });
});

describe('moveGate', () => {
  it('translates the center by the delta', () => {
    const gates = [g([1, 2, 3])];
    const next = moveGate(gates, 0, [10, -1, 0.5]);
    expect(next[0].center).toEqual([11, 1, 3.5]);
    expect(gates[0].center).toEqual([1, 2, 3]); // input untouched
  });

  it('ignores an out-of-range index', () => {
    const gates = [g([0, 0, 0])];
    expect(moveGate(gates, 3, [1, 1, 1])).toBe(gates);
  });
});

// ---------------------------------------------------------------------------
// reorderGate
// ---------------------------------------------------------------------------

describe('reorderGate', () => {
  const gates = [g([0, 0, 0]), g([1, 0, 0]), g([2, 0, 0]), g([3, 0, 0])];

  it('moves a gate earlier', () => {
    const next = reorderGate(gates, 2, 0);
    expect(next.map((x) => x.center[0])).toEqual([2, 0, 1, 3]);
  });

  it('moves a gate later', () => {
    const next = reorderGate(gates, 0, 2);
    expect(next.map((x) => x.center[0])).toEqual([1, 2, 0, 3]);
  });

  it('clamps the target index to the ends', () => {
    expect(reorderGate(gates, 3, 99).map((x) => x.center[0])).toEqual([0, 1, 2, 3]);
    expect(reorderGate(gates, 0, -5).map((x) => x.center[0])).toEqual([0, 1, 2, 3]);
  });

  it('is a no-op when from === clamped to', () => {
    expect(reorderGate(gates, 1, 1)).toBe(gates);
  });

  it('ignores an out-of-range from', () => {
    expect(reorderGate(gates, 9, 0)).toBe(gates);
  });
});

// ---------------------------------------------------------------------------
// recomputeYaws — atan2(east, north): +x faces +pi/2, +y faces 0
// ---------------------------------------------------------------------------

describe('recomputeYaws', () => {
  it('points each gate at the next (east → +pi/2)', () => {
    const gates = [g([0, 0, 0]), g([5, 0, 0])];
    const next = recomputeYaws(gates);
    expect(next[0].yaw_rad).toBeCloseTo(Math.PI / 2, 6);
  });

  it('points north as yaw 0', () => {
    const gates = [g([0, 0, 0]), g([0, 5, 0]), g([0, 10, 0])];
    const next = recomputeYaws(gates);
    expect(next[0].yaw_rad).toBeCloseTo(0, 6);
    expect(next[1].yaw_rad).toBeCloseTo(0, 6);
  });

  it('gives the last gate the previous heading', () => {
    const gates = [g([0, 0, 0]), g([5, 0, 0]), g([10, 0, 0])];
    const next = recomputeYaws(gates);
    expect(next[2].yaw_rad).toBeCloseTo(next[1].yaw_rad, 6);
  });

  it('leaves a single gate (or empty) untouched but cloned', () => {
    const one = [g([1, 2, 3], 0.7)];
    const next = recomputeYaws(one);
    expect(next[0].yaw_rad).toBe(0.7);
    expect(next).not.toBe(one);
    expect(recomputeYaws([])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// serialize / deserialize
// ---------------------------------------------------------------------------

describe('serializeCourse', () => {
  it('wraps gates with schema + trimmed name', () => {
    const env = serializeCourse('  My Track  ', [g([1, 2, 3])]);
    expect(env.schema).toBe(SCHEMA_VERSION);
    expect(env.name).toBe('My Track');
    expect(env.gates).toHaveLength(1);
  });

  it('clones gates so later edits do not mutate the envelope', () => {
    const gates = [g([1, 2, 3])];
    const env = serializeCourse('t', gates);
    gates[0].center[0] = 99;
    expect(env.gates[0].center[0]).toBe(1);
  });
});

describe('deserializeCourse', () => {
  it('round-trips a serialized course', () => {
    const env = serializeCourse('Loop', [g([1, 2, 3], 0.5, 2.5, 0.12)]);
    const { name, gates } = deserializeCourse(env);
    expect(name).toBe('Loop');
    // Deserialization now stamps the default fly-through type on a legacy gate.
    expect(gates[0]).toEqual({ center: [1, 2, 3], yaw_rad: 0.5, radius_m: 2.5, tube_radius_m: 0.12, type: 'square' });
  });

  it('fills sane defaults for missing optional fields', () => {
    const { gates } = deserializeCourse({ schema: SCHEMA_VERSION, name: 'x', gates: [{ center: [0, 0, 0] }] });
    expect(gates[0].yaw_rad).toBe(0);
    expect(gates[0].radius_m).toBe(GATE_SIZES.medium.radius_m);
    expect(gates[0].tube_radius_m).toBe(GATE_SIZES.medium.tube_radius_m);
  });

  it('throws on the wrong schema', () => {
    expect(() => deserializeCourse({ schema: 999, gates: [] })).toThrow(/schema/);
  });

  it('throws when gates is not an array', () => {
    expect(() => deserializeCourse({ schema: SCHEMA_VERSION, gates: 'nope' })).toThrow(/gates array/);
  });

  it('throws on a non-object', () => {
    expect(() => deserializeCourse(null)).toThrow(/not an object/);
  });

  it('throws on an invalid center', () => {
    const bad = { schema: SCHEMA_VERSION, gates: [{ center: [0, 0] }] };
    expect(() => deserializeCourse(bad)).toThrow(/invalid center/);
    const nan = { schema: SCHEMA_VERSION, gates: [{ center: [0, NaN, 0] }] };
    expect(() => deserializeCourse(nan)).toThrow(/invalid center/);
  });
});

// ---------------------------------------------------------------------------
// storage: loadCourses / saveCourse / deleteCourse (injectable store)
// ---------------------------------------------------------------------------

describe('course storage', () => {
  let store;
  beforeEach(() => { store = makeStore(); });

  it('returns an empty map when nothing is stored', () => {
    expect(loadCourses(store)).toEqual({});
  });

  it('saves and reloads a named course', () => {
    saveCourse(store, 'Track A', [g([1, 2, 3])]);
    const courses = loadCourses(store);
    expect(Object.keys(courses)).toEqual(['Track A']);
    const { gates } = deserializeCourse(courses['Track A']);
    expect(gates[0].center).toEqual([1, 2, 3]);
  });

  it('writes under the shared STORAGE_KEY', () => {
    saveCourse(store, 'X', [g([0, 0, 0])]);
    expect(store._map.has(STORAGE_KEY)).toBe(true);
  });

  it('trims the name and rejects an empty one', () => {
    saveCourse(store, '  Spaced  ', [g([0, 0, 0])]);
    expect(Object.keys(loadCourses(store))).toEqual(['Spaced']);
    expect(() => saveCourse(store, '   ', [])).toThrow(/name is required/);
  });

  it('overwrites an existing course of the same name', () => {
    saveCourse(store, 'Dup', [g([1, 1, 1])]);
    saveCourse(store, 'Dup', [g([2, 2, 2]), g([3, 3, 3])]);
    const { gates } = deserializeCourse(loadCourses(store)['Dup']);
    expect(gates).toHaveLength(2);
    expect(gates[0].center).toEqual([2, 2, 2]);
  });

  it('deletes a named course', () => {
    saveCourse(store, 'A', [g([0, 0, 0])]);
    saveCourse(store, 'B', [g([1, 1, 1])]);
    deleteCourse(store, 'A');
    expect(Object.keys(loadCourses(store))).toEqual(['B']);
  });

  it('tolerates corrupt stored JSON (returns empty map)', () => {
    store.setItem(STORAGE_KEY, '{not valid json');
    expect(loadCourses(store)).toEqual({});
  });

  // A JSON array passes `typeof === 'object'`, so a blob like `[...]` (or any
  // other non-plain value smuggled in by a third party / older build) used to
  // leak straight back out as an array. render() then does Object.keys().sort()
  // and offers the array indices ('0', '1', …) as course names in the load
  // dropdown, and saveCourse() into such a store silently loses the course on
  // JSON.stringify (named props on an array don't serialize). loadCourses must
  // only ever hand back a plain { name -> course } map.
  it('returns an empty map (not the array) when the stored blob is a JSON array', () => {
    store.setItem(STORAGE_KEY, JSON.stringify([{ a: 1 }, { b: 2 }]));
    const courses = loadCourses(store);
    expect(Array.isArray(courses)).toBe(false);
    expect(courses).toEqual({});
  });

  it('returns an empty map when the stored blob is a JSON primitive', () => {
    store.setItem(STORAGE_KEY, '42');
    expect(loadCourses(store)).toEqual({});
    store.setItem(STORAGE_KEY, '"a string"');
    expect(loadCourses(store)).toEqual({});
  });

  it('saved courses survive even if a corrupt array blob was present first', () => {
    store.setItem(STORAGE_KEY, JSON.stringify([{ a: 1 }]));
    saveCourse(store, 'Recovered', [g([1, 2, 3])]);
    expect(Object.keys(loadCourses(store))).toEqual(['Recovered']);
  });
});

// ---------------------------------------------------------------------------
// courseToShareString / courseFromShareString (base64 copy-paste sharing)
// ---------------------------------------------------------------------------

describe('courseToShareString', () => {
  it('returns a non-empty string', () => {
    const gates = [g([1, 2, 3], 0.5, 1.5, 0.08)];
    const str = courseToShareString('Test', gates);
    expect(typeof str).toBe('string');
    expect(str.length).toBeGreaterThan(0);
  });

  it('produces a valid base64 string (no whitespace, valid charset)', () => {
    const gates = [g([0, 0, 0])];
    const str = courseToShareString('x', gates);
    // Base64 chars: A-Z a-z 0-9 + / =
    expect(str).toMatch(/^[A-Za-z0-9+/=]+$/);
  });

  it('encodes the course name and gate data', () => {
    const gates = [g([7, 8, 9], 1.1, 2.5, 0.12)];
    const str = courseToShareString('LoopTrack', gates);
    // Decode and verify the envelope is present
    const json = Buffer.from(str, 'base64').toString('utf8');
    const obj = JSON.parse(json);
    expect(obj.name).toBe('LoopTrack');
    expect(obj.schema).toBe(SCHEMA_VERSION);
    expect(obj.gates).toHaveLength(1);
  });
});

describe('courseFromShareString', () => {
  it('round-trips a single gate perfectly', () => {
    const gates = [g([1, 2, 3], 0.5, 2.5, 0.12)];
    const str = courseToShareString('RoundTrip', gates);
    const { name, gates: decoded } = courseFromShareString(str);
    expect(name).toBe('RoundTrip');
    expect(decoded).toHaveLength(1);
    // Deserialization now stamps the default fly-through type on a legacy gate.
    expect(decoded[0]).toEqual({ center: [1, 2, 3], yaw_rad: 0.5, radius_m: 2.5, tube_radius_m: 0.12, type: 'square' });
  });

  it('round-trips a multi-gate course without loss', () => {
    const gates = [
      g([0, 0, 5], 0, 1.5, 0.08),
      g([10, 0, 5], Math.PI / 2, 0.9, 0.06),
      g([10, 10, 3], Math.PI, 2.5, 0.12),
    ];
    const str = courseToShareString('Multi', gates);
    const { name, gates: decoded } = courseFromShareString(str);
    expect(name).toBe('Multi');
    expect(decoded).toHaveLength(3);
    expect(decoded[1].center).toEqual([10, 0, 5]);
    expect(decoded[1].radius_m).toBeCloseTo(0.9);
  });

  it('trims leading/trailing whitespace from the share string', () => {
    const str = courseToShareString('Trimmed', [g([0, 0, 0])]);
    const { name } = courseFromShareString(`  ${str}  \n`);
    expect(name).toBe('Trimmed');
  });

  it('throws a descriptive error on completely invalid input', () => {
    expect(() => courseFromShareString('!!!notbase64!!!'))
      .toThrow(/invalid share string/i);
  });

  it('throws on valid base64 that decodes to invalid JSON', () => {
    const notJson = Buffer.from('this is not json', 'utf8').toString('base64');
    expect(() => courseFromShareString(notJson)).toThrow(/invalid share string/i);
  });

  it('throws on valid JSON that fails schema validation (wrong schema)', () => {
    const badSchema = JSON.stringify({ schema: 999, name: 'x', gates: [] });
    const encoded = Buffer.from(badSchema, 'utf8').toString('base64');
    expect(() => courseFromShareString(encoded)).toThrow(/schema/i);
  });

  it('throws on valid JSON that fails gate validation (bad center)', () => {
    const badGate = JSON.stringify({
      schema: SCHEMA_VERSION, name: 'x',
      gates: [{ center: [0, 'oops', 0] }],
    });
    const encoded = Buffer.from(badGate, 'utf8').toString('base64');
    expect(() => courseFromShareString(encoded)).toThrow(/invalid center/i);
  });
});

describe('courseToShareString / courseFromShareString cross-compatibility', () => {
  it('a share string encoded from serializeCourse is also decodable', () => {
    // Verify that the share string is just a base64 of the exact serializeCourse envelope
    const gates = [g([5, 5, 5], 0.3)];
    const envelope = serializeCourse('Manual', gates);
    const json = JSON.stringify(envelope);
    const manualEncoded = Buffer.from(json, 'utf8').toString('base64');
    const { name, gates: decoded } = courseFromShareString(manualEncoded);
    expect(name).toBe('Manual');
    expect(decoded[0].center).toEqual([5, 5, 5]);
  });
});

// ---------------------------------------------------------------------------
// Additional edge-case coverage (supplementary tests)
// ---------------------------------------------------------------------------

describe('makeGate — additional', () => {
  it('accepts an explicit non-zero yaw_rad', () => {
    const g = makeGate([0, 0, 0], 'medium', Math.PI);
    expect(g.yaw_rad).toBeCloseTo(Math.PI);
  });

  it('returns an object with all four required fields', () => {
    const g = makeGate([1, 2, 3]);
    expect(g).toHaveProperty('center');
    expect(g).toHaveProperty('yaw_rad');
    expect(g).toHaveProperty('radius_m');
    expect(g).toHaveProperty('tube_radius_m');
  });
});

describe('cloneGates — additional', () => {
  it('returns an empty array for an empty input', () => {
    expect(cloneGates([])).toEqual([]);
  });

  it('produces the same length as the source', () => {
    const src = [g([0, 0, 0]), g([1, 0, 0]), g([2, 0, 0])];
    expect(cloneGates(src)).toHaveLength(3);
  });
});

describe('addGate — additional', () => {
  it('works on an empty list', () => {
    const gate = g([0, 0, 0]);
    expect(addGate([], gate)).toEqual([gate]);
  });

  it('the appended gate is the last element', () => {
    const gate = g([9, 9, 9]);
    const next = addGate([g([0, 0, 0])], gate);
    expect(next[next.length - 1]).toBe(gate);
  });
});

describe('deleteGate — additional', () => {
  it('deletes the first element', () => {
    const gates = [g([0, 0, 0]), g([1, 1, 1])];
    const next = deleteGate(gates, 0);
    expect(next).toHaveLength(1);
    expect(next[0].center).toEqual([1, 1, 1]);
  });

  it('deletes the last element', () => {
    const gates = [g([0, 0, 0]), g([1, 1, 1])];
    const next = deleteGate(gates, 1);
    expect(next).toHaveLength(1);
    expect(next[0].center).toEqual([0, 0, 0]);
  });
});

describe('updateGate — additional', () => {
  it('does not mutate the original gate object', () => {
    const gate = g([0, 0, 0], 0);
    const gates = [gate];
    updateGate(gates, 0, { yaw_rad: 9 });
    expect(gate.yaw_rad).toBe(0);
  });

  it('can patch the center field', () => {
    const gates = [g([1, 2, 3])];
    const next = updateGate(gates, 0, { center: [10, 20, 30] });
    expect(next[0].center).toEqual([10, 20, 30]);
  });
});

describe('moveGate — additional', () => {
  it('handles a zero delta without changing center', () => {
    const gates = [g([5, 6, 7])];
    const next = moveGate(gates, 0, [0, 0, 0]);
    expect(next[0].center).toEqual([5, 6, 7]);
  });

  it('handles negative deltas', () => {
    const gates = [g([5, 5, 5])];
    const next = moveGate(gates, 0, [-5, -5, -5]);
    expect(next[0].center).toEqual([0, 0, 0]);
  });
});

describe('reorderGate — additional', () => {
  it('works correctly on a 2-element list (move 0→1)', () => {
    const a = g([0, 0, 0]);
    const b = g([1, 0, 0]);
    const next = reorderGate([a, b], 0, 1);
    expect(next).toEqual([b, a]);
  });

  it('does not mutate the input list', () => {
    const gates = [g([0, 0, 0]), g([1, 0, 0])];
    reorderGate(gates, 0, 1);
    expect(gates[0].center).toEqual([0, 0, 0]);
  });
});

describe('recomputeYaws — additional', () => {
  it('computes south heading correctly (atan2(0,-1) = -π)', () => {
    // Gate 0 at [0,0,0], gate 1 at [0,-1,0] — south
    const gates = [g([0, 0, 0]), g([0, -1, 0])];
    const next = recomputeYaws(gates);
    expect(next[0].yaw_rad).toBeCloseTo(Math.PI);
  });

  it('computes west heading correctly (atan2(-1,0) = -π/2)', () => {
    // Gate 0 at [0,0,0], gate 1 at [-1,0,0] — west
    const gates = [g([0, 0, 0]), g([-1, 0, 0])];
    const next = recomputeYaws(gates);
    expect(next[0].yaw_rad).toBeCloseTo(-Math.PI / 2);
  });
});

describe('deserializeCourse — additional', () => {
  it('throws when a gate center contains Infinity', () => {
    const obj = { schema: SCHEMA_VERSION, gates: [{ center: [0, Infinity, 0] }] };
    expect(() => deserializeCourse(obj)).toThrow(/invalid center/i);
  });

  it('trims whitespace from the name', () => {
    const obj = { schema: SCHEMA_VERSION, name: '  Padded  ', gates: [] };
    const { name } = deserializeCourse(obj);
    expect(name).toBe('Padded');
  });

  it('handles an empty gates array', () => {
    const obj = { schema: SCHEMA_VERSION, name: 'Empty', gates: [] };
    const { gates } = deserializeCourse(obj);
    expect(gates).toHaveLength(0);
  });
});

describe('serializeCourse — additional', () => {
  it('converts a non-string name to string', () => {
    const env = serializeCourse(42, []);
    expect(typeof env.name).toBe('string');
  });

  it('uses SCHEMA_VERSION constant', () => {
    const env = serializeCourse('x', []);
    expect(env.schema).toBe(SCHEMA_VERSION);
  });
});

describe('courseFromShareString — additional', () => {
  it('round-trips an empty gate list', () => {
    const str = courseToShareString('NoGates', []);
    const { gates } = courseFromShareString(str);
    expect(gates).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Gate TYPE / SIDE preservation (gate-shapes feature). A pre-feature course has
// no `type`; loaders must default it to fly-through square and round-trip a
// flag turn marker's type + side.
// ---------------------------------------------------------------------------

describe('gate type / turn-marker fields', () => {
  it('makeGate defaults to a fly-through square with no side', () => {
    const g = makeGate([1, 2, 3]);
    expect(g.type).toBe('square');
    expect('side' in g).toBe(false);
  });

  it('makeGate builds a flag turn marker with a normalized side', () => {
    const g = makeGate([0, 0, 0], 'medium', 0, 'flag', 'RIGHT');
    expect(g.type).toBe('flag');
    expect(g.side).toBe('right');
  });

  it('makeGate falls back unknown types to square', () => {
    const g = makeGate([0, 0, 0], 'medium', 0, 'bogus');
    expect(g.type).toBe('square');
  });

  it('cloneGates preserves type, side and tag', () => {
    const src = [
      { center: [0, 0, 0], yaw_rad: 0, radius_m: 1.5, tube_radius_m: 0.08, type: 'round' },
      { center: [0, 10, 0], yaw_rad: 0, radius_m: 1.5, tube_radius_m: 0.08, type: 'flag', side: 'right' },
      { center: [0, 20, 0], yaw_rad: 0, radius_m: 1.5, tube_radius_m: 0.08, type: 'square', tag: 'dive' },
    ];
    const out = cloneGates(src);
    expect(out[0].type).toBe('round');
    expect(out[1].type).toBe('flag');
    expect(out[1].side).toBe('right');
    expect(out[2].tag).toBe('dive');
    out[1].side = 'left';
    expect(src[1].side).toBe('right'); // deep copy, no aliasing
  });

  it('deserializeCourse defaults a missing type to square (legacy course)', () => {
    const legacy = {
      schema: SCHEMA_VERSION,
      name: 'legacy',
      gates: [{ center: [0, 0, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 }],
    };
    const { gates } = deserializeCourse(legacy);
    expect(gates[0].type).toBe('square');
    expect('side' in gates[0]).toBe(false);
  });

  it('deserializeCourse round-trips a flag turn marker through serialize', () => {
    const gates = [
      makeGate([0, 0, 0]),
      makeGate([0, 10, 0], 'medium', 0, 'flag', 'left'),
      makeGate([0, 20, 0]),
    ];
    const env = serializeCourse('flags', gates);
    const back = deserializeCourse(env).gates;
    expect(back[1].type).toBe('flag');
    expect(back[1].side).toBe('left');
  });
});
