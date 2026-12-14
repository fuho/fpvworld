import { gradedMap } from './road-terrain.js';
/**
 * send-to-race.js — "Send to Race" / "Race this map" action for the Map Editor.
 *
 * Converts a MapDoc's gate-typed objects into a named course entry that
 * the course-picker finds under "My Courses" (same localStorage store that
 * gate-editor.js saveCourse writes). The launched race can then push the
 * course's gate colliders into the Rust sim via sim.set_gates so gate frames
 * are solid and scoreable.
 *
 * Pure helpers (validateMapForRace, mapDocToGates, buildRaceCourse) have no
 * DOM/WASM/window dependencies and are unit-tested in send-to-race.test.js.
 */

import { serializeCourse, STORAGE_KEY } from '../gate-editor.js';
import { squareDimensions, hoopDimensions } from '../assets/race.js';
import { toTerrainSpec } from './map-doc.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Minimum number of fly-through gates required for a valid race course. */
export const MIN_GATE_COUNT = 2;

const GATE_GENERATORS = new Set(['square_gate', 'hoop_gate', 'race_frame', 'flag_pylon']);
const isGate = obj => obj && GATE_GENERATORS.has(obj.generator) && !obj.params?.scenery;

// ---------------------------------------------------------------------------
// Pure: validation
// ---------------------------------------------------------------------------

/**
 * Validate a MapDoc for use as a race course.
 *
 * PURE — no DOM / no side effects. Returns { ok: true } on success or
 * { ok: false, reason: string } on failure. All callers must check `ok`
 * before proceeding.
 *
 * Rejection rules:
 *   1. No gate-type objects at all.
 *   2. Fewer than MIN_GATE_COUNT fly-through gates (after filtering turn markers).
 *   3. Any gate object has a NaN / non-finite position.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validateMapForRace(doc) {
  if (!doc || !Array.isArray(doc.objects)) {
    return { ok: false, reason: 'Map has no objects.' };
  }

  // Collect gate-generator objects only.
  const gateObjects = doc.objects.filter(
    isGate,
  );

  if (gateObjects.length === 0) {
    return {
      ok: false,
      reason: 'Map has no gate objects. Add square gates or hoop gates before sending to race.',
    };
  }

  // Any object with a NaN/non-finite position is degenerate.
  for (const obj of gateObjects) {
    if (!Number.isFinite(obj.x) || !Number.isFinite(obj.y) || !Number.isFinite(obj.z)) {
      return {
        ok: false,
        reason: `Gate "${obj.generator}" at a non-finite position (x=${obj.x}, y=${obj.y}, z=${obj.z}). Fix or remove it before sending to race.`,
      };
    }
  }

  // Count fly-through gates only (turn markers don't count toward the minimum).
  const flyThroughCount = gateObjects.filter(
    (obj) => obj.generator !== 'flag_pylon',
  ).length;

  if (flyThroughCount < MIN_GATE_COUNT) {
    return {
      ok: false,
      reason: `Course needs at least ${MIN_GATE_COUNT} fly-through gates (square or hoop). Found ${flyThroughCount}.`,
    };
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Pure: MapDoc → gate list
// ---------------------------------------------------------------------------

/**
 * Convert a MapDoc's gate-type objects to a course gate list in the format
 * that gate-editor.js serializeCourse / deserializeCourse and the Rust sim
 * set_gates expect:
 *
 *   { center: [x, y, z], yaw_rad, radius_m, tube_radius_m, type }
 *
 * Objects are ordered by their position in doc.objects (map-editor insertion
 * order). Callers that want a smarter ordering (e.g. by distance, or a
 * manual reorder) can use gate-editor.js reorderGate / recomputeYaws on the
 * result.
 *
 * PURE — no DOM / no WASM / no window.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @returns {Array<{center: number[], yaw_rad: number, radius_m: number, tube_radius_m: number, type: string}>}
 */
export function mapDocToGates(doc) {
  if (!doc || !Array.isArray(doc.objects)) return [];

  const gates = [];
  for (const obj of doc.objects) {
    if (!isGate(obj)) continue;
    const { generator, params = {}, seed, scale = 1 } = obj;
    const hoop = generator === 'hoop_gate';
    const marker = generator === 'flag_pylon';
    const frame = generator === 'race_frame';
    const dims = frame ? { radius: params.radius_m, tube: params.tube_radius_m, centerHeight: 0 }
      : marker ? { radius: (params.height ?? 4) / 2, tube: 0.05, centerHeight: 0 }
      : hoop ? hoopDimensions(seed, params) : squareDimensions(params);
    // Three.js placement rotates around +Y, whereas course heading is
    // clockwise from north. The two yaw angles have opposite signs.
    const gate = {
      center: [obj.x, obj.y, obj.z + dims.centerHeight * scale],
      yaw_rad: obj.yaw ? -obj.yaw : 0,
      radius_m: dims.radius * scale,
      tube_radius_m: (dims.tube ?? dims.bar / 2) * scale,
      type: frame ? params.type : marker ? 'flag' : hoop ? 'round' : 'square',
    };
    if (marker) gate.side = params.side ?? 'right';
    if (frame && params.roll_rad) gate.roll_rad = params.roll_rad;
    if (frame && params.pitch_rad) gate.pitch_rad = params.pitch_rad;
    gates.push(gate);
  }
  return gates;
}

// ---------------------------------------------------------------------------
// Pure: build the serializeCourse-compatible envelope
// ---------------------------------------------------------------------------

/**
 * Extract custom terrain heightfield (with editor-to-physics row reversal via
 * toTerrainSpec) and all non-gate solid objects from a MapDoc so custom maps
 * carry their terrain and scenery into racing.
 *
 * PURE — no DOM / no WASM / no window.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @returns {{ terrain: object | null, objects: Array<object> } | null}
 */
export function mapDocToWorldPayload(doc) {
  if (!doc || typeof doc !== 'object') return null;

  let terrain = null;
  if (doc.heights && doc.heights.length > 0 && Number.isFinite(doc.cols) && Number.isFinite(doc.rows)) {
    const spec = toTerrainSpec(gradedMap(doc));
    // Compact rounded heights (mm precision) keep localStorage payloads lean.
    terrain = {
      ...spec,
      heights: spec.heights.map((h) => Math.round((Number.isFinite(h) ? h : 0) * 1000) / 1000),
    };
  }

  const objects = Array.isArray(doc.objects)
    ? doc.objects
      .filter((obj) => obj && !isGate(obj) && typeof obj.generator === 'string')
      .filter((obj) => Number.isFinite(obj.x) && Number.isFinite(obj.y) && Number.isFinite(obj.z))
      .map((obj) => ({
        generator: obj.generator,
        seed: Number.isFinite(obj.seed) ? obj.seed : 1,
        params: obj.params && typeof obj.params === 'object' ? { ...obj.params } : {},
        x: obj.x,
        y: obj.y,
        z: obj.z,
        yaw: Number.isFinite(obj.yaw) ? obj.yaw : 0,
        scale: Number.isFinite(obj.scale) && obj.scale > 0 ? obj.scale : 1,
      }))
    : [];

  if (!terrain && objects.length === 0) return null;
  return {
    terrain, objects,
    ...(doc.infrastructure && { infrastructure: doc.infrastructure, roadBed: true }),
    // Surface cells retain editor order. One character per cell keeps saved courses small.
    ...(doc.zones?.some(Boolean) && { surfaces: doc.zones.join('') }),
  };
}

/**
 * Convert a MapDoc to a course envelope ready to pass to saveCourse / store
 * directly in the gate-editor's localStorage map. Uses serializeCourse from
 * gate-editor.js so the format is guaranteed to round-trip through
 * deserializeCourse.
 *
 * PURE — no DOM / no WASM / no window.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {string} [courseName]  Defaults to doc.name.
 * @returns {{ schema: number, name: string, gates: Array, world?: object }}
 */
export function buildRaceCourse(doc, courseName) {
  const name = (courseName ?? doc?.name ?? 'Untitled').trim() || 'Untitled';
  const gates = mapDocToGates(doc);
  const envelope = serializeCourse(name, gates);
  const world = mapDocToWorldPayload(doc);
  if (world) envelope.world = world;
  return envelope;
}

// ---------------------------------------------------------------------------
// Side-effecting: save to localStorage (browser-only)
// ---------------------------------------------------------------------------

/**
 * Serialize the current MapDoc as a "My Courses" entry and persist it to the
 * gate-editor's localStorage store (STORAGE_KEY). The course-picker will find
 * it immediately on the next open/re-render.
 *
 * Returns { ok: true, courseName } on success, or
 *         { ok: false, reason: string } on validation failure or storage error.
 *
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {Storage} [store]  injectable for tests; defaults to window.localStorage
 * @returns {{ ok: boolean, courseName?: string, reason?: string }}
 */
export function sendToRace(doc, store) {
  // 1. Validate.
  const vr = validateMapForRace(doc);
  if (!vr.ok) return vr;

  // 2. Build the course envelope.
  const envelope = buildRaceCourse(doc);
  const courseName = envelope.name;

  // 3. Persist using the same store gate-editor.js saveCourse writes.
  const _store = store ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!_store) {
    return { ok: false, reason: 'localStorage not available.' };
  }

  try {
    // Load the existing courses map and upsert ours.
    let coursesMap = {};
    try {
      const raw = _store.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          coursesMap = parsed;
        }
      }
    } catch {
      // Corrupt store — start fresh.
    }

    coursesMap[courseName] = envelope;
    _store.setItem(STORAGE_KEY, JSON.stringify(coursesMap));
  } catch (e) {
    return { ok: false, reason: `Failed to save course: ${e.message}` };
  }

  return { ok: true, courseName };
}
