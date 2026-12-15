// Generated practice references. Follow the same path as the guide,
// including a short run-in and run-out to register the first and last gates.
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import { computeRacingLine } from './racing-line.js';
import { gateNormal } from './gate-types.js';

function reference(courseId, seconds) {
  const { course } = BUNDLED_CHALLENGES.find(c => c.id === courseId);
  const gates = course.gates;
  const line = computeRacingLine(gates, {}, { closed: false, samplesPerSegment: 32 });
  const points = Array.from({ length: line.count }, (_, i) =>
    Array.from(line.positions.slice(i * 3, i * 3 + 3)));
  const beyond = (g, d) => gateNormal(g).map((x, i) => g.center[i] + x * d);
  points.unshift(beyond(gates[0], -0.5));
  points.push(beyond(gates.at(-1), 0.5));
  const times = [0];
  let yaw = 0;
  const samples = points.map(([px, py, pz], i) => {
    const next = points[i + 1];
    if (next) {
      const [dx, dy, dz] = [next[0] - px, next[1] - py, next[2] - pz];
      times.push(times[i] + Math.hypot(dx, dy, dz) / Math.max(1, line.speed[Math.max(0, i - 1)]));
      yaw = -Math.atan2(dx, dy);
    }
    return { t: times[i], px, py, pz, ox: 0, oy: 0, oz: Math.sin(yaw / 2), ow: Math.cos(yaw / 2) };
  });
  for (const sample of samples) sample.t *= seconds / times.at(-1);
  return {
    courseId,
    label: `Practice line — ${course.name} (${seconds} s)`,
    blob: btoa(JSON.stringify({ v: 2, courseId, dur: seconds, samples })),
  };
}

// Built lazily on first read so WASM initializes before computeRacingLine() runs.
let _curatedCache = null;
function ensureCuratedGhosts() {
  if (!_curatedCache) {
    _curatedCache = [
      reference('shoreline-sprint', 18),
      reference('island-circuit', 42),
      reference('technical-slalom', 12),
    ];
  }
  return _curatedCache;
}

export const CURATED_RIVAL_GHOSTS = new Proxy([], {
  get(_target, prop) {
    const arr = ensureCuratedGhosts();
    const val = Reflect.get(arr, prop, arr);
    return typeof val === 'function' ? val.bind(arr) : val;
  },
  has(_target, prop) {
    return prop in ensureCuratedGhosts();
  },
  ownKeys() {
    return Reflect.ownKeys(ensureCuratedGhosts());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Object.getOwnPropertyDescriptor(ensureCuratedGhosts(), prop);
  },
});

/**
 * Resolve a course identifier to a BUNDLED_CHALLENGES id (slug).
 *
 * At runtime `ghost.courseName` is set to the bundled course's display NAME
 * (e.g. 'Shoreline Sprint') by _armRace, which receives `challenge.course.name`
 * from the picker.  The curated-ghost table is keyed by id/slug ('shoreline-
 * sprint').  This resolver bridges that gap: it first tries a direct slug match
 * (test/manual path), then falls back to looking up the matching BUNDLED_CHALLENGES
 * entry by display name and returning its id.
 *
 * Returns the resolved slug, or the original value if no match is found.
 */
function _resolveToId(courseIdentifier) {
  if (!courseIdentifier) return courseIdentifier;
  // Fast path: direct slug/id match (existing tests + manual imports).
  const direct = BUNDLED_CHALLENGES.find((c) => c.id === courseIdentifier);
  if (direct) return courseIdentifier;
  // Runtime path: match by display name (what _armRace sets ghost.courseName to).
  const byName = BUNDLED_CHALLENGES.find((c) => c.course && c.course.name === courseIdentifier);
  if (byName) return byName.id;
  // Unknown identifier — return as-is so callers get a graceful null from the lookup.
  return courseIdentifier;
}

/**
 * Get the curated ghost for the active course, or null if none exists.
 *
 * Accepts EITHER a BUNDLED_CHALLENGES id/slug (e.g. 'shoreline-sprint') OR the
 * bundled course's display name (e.g. 'Shoreline Sprint') — the latter is what
 * `ghost.courseName` carries at runtime (set by _armRace via challenge.course.name).
 */
export function getCuratedGhostForCourse(courseIdentifier) {
  const id = _resolveToId(courseIdentifier);
  return CURATED_RIVAL_GHOSTS.find((g) => g.courseId === id) || null;
}
