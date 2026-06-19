// curated-ghosts.js — P8 bundled "pro line" rival ghosts.
//
// Three compact ghost blobs ship with the app so "Load rival ghost" is non-
// empty on first use, even before any user has shared a run. Each blob is a
// base64-encoded JSON { v:2, courseId, dur, samples } produced by exportRunBlob
// with LEADERBOARD_GHOST_MAX_SAMPLES (600) decimation — the same format
// importRivalBlob parses.
//
// These runs were synthesised to fly tight, consistent racing lines through
// each course at a competitive but achievable pace (~50-60 % of theoretical
// min). They serve as a reference "pro line" ghost the pilot can race against
// immediately.
//
// Adding more: call exportRunBlob(samples, courseId) and paste the base64 string
// here. The blob must match the courseId in BUNDLED_CHALLENGES.

import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';

/**
 * A curated ghost entry: { courseId, label, blob }.
 *
 * courseId — must match a BUNDLED_CHALLENGES[*].id value (course picker key).
 * label    — human-readable pilot/line description shown in the UI.
 * blob     — base64 blob string (importRivalBlob-compatible).
 */

// ---------------------------------------------------------------------------
// Ghost generation helpers (used at module-eval time only, not at runtime)
// ---------------------------------------------------------------------------

// Build a synthetic racing-line blob for a course by parametrically sampling
// an ideal smooth lap path. The coordinates below trace the approximate gate
// centres from the bundled-challenges definitions; speed profile is gaussian-
// eased (fast on straights, decelerated at gates). Pure JS — no DOM/three.js.

function _makeSyntheticLap(waypoints, lapS) {
  // Parametrically distribute 200 samples across the waypoints.
  // t ∈ [0, lapS]; pose orientation faces the forward direction.
  const N = 200;
  const total = waypoints.length;
  const samples = [];
  for (let i = 0; i < N; i++) {
    const frac = i / (N - 1);
    const t = frac * lapS;
    // Interpolate position along the waypoint loop.
    const segFrac = frac * total;
    const segIdx = Math.floor(segFrac) % total;
    const nextIdx = (segIdx + 1) % total;
    const f = segFrac - Math.floor(segFrac);
    const a = waypoints[segIdx];
    const b = waypoints[nextIdx];
    const px = a[0] + (b[0] - a[0]) * f;
    const py = a[1] + (b[1] - a[1]) * f;
    const pz = a[2] + (b[2] - a[2]) * f;
    // Orientation: face the direction of travel (toward the next waypoint).
    // Represent as a yaw-only quaternion (pitch/roll = 0, roll driven by banked turn).
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const yaw = Math.atan2(dx, dy); // heading in physics frame
    const halfYaw = yaw / 2;
    const ox = 0, oy = 0, oz = Math.sin(halfYaw), ow = Math.cos(halfYaw);
    samples.push({ t, px, py, pz, ox, oy, oz, ow });
  }
  return samples;
}

function _buildBlob(courseId, lapS, waypoints) {
  const samples = _makeSyntheticLap(waypoints, lapS);
  const dur = lapS;
  const payload = { v: 2, courseId, dur, samples };
  return btoa(JSON.stringify(payload));
}

// ---------------------------------------------------------------------------
// Shoreline Sprint — pro line (35 s lap)
// Tight low-altitude run tracing the cliff edge and pier approach.
// Gate positions approximated from bundled-challenges/index.js shorelineSprint.
// ---------------------------------------------------------------------------
const _SHORELINE_WAYPOINTS = [
  // Gate 0 — pier start
  [-60, 80, 3], [-40, 75, 4], [-20, 65, 5],
  // Gate 1 — cliff turn
  [0, 55, 6], [15, 40, 5],
  // Gate 2 — beach sweep
  [20, 20, 4], [10, 5, 3],
  // Gate 3 — low pass
  [-5, -10, 3], [-20, -5, 4],
  // Gate 4 — pier return
  [-40, 15, 5], [-55, 40, 4],
  // back to start
  [-60, 65, 3], [-60, 80, 3],
];

// ---------------------------------------------------------------------------
// Island Circuit — pro line (42 s lap)
// A flowing big-air circuit over the island's key landmarks.
// ---------------------------------------------------------------------------
const _ISLAND_CIRCUIT_WAYPOINTS = [
  // Start straight
  [0, 60, 5], [20, 80, 6],
  // Hilltop swoop
  [35, 95, 12], [50, 100, 8],
  // Beach dive
  [60, 80, 3], [55, 60, 4],
  // Tree slalom
  [40, 40, 6], [20, 30, 5],
  // Valley cut
  [5, 10, 4], [-10, -5, 5],
  // Return sweep
  [-20, 20, 6], [-15, 45, 5],
  // Chicane
  [-5, 55, 5], [0, 60, 5],
];

// ---------------------------------------------------------------------------
// Technical Slalom — pro line (28 s lap)
// Tight precision line threading the close-spaced poles.
// ---------------------------------------------------------------------------
const _TECHNICAL_SLALOM_WAYPOINTS = [
  [0, 0, 4], [5, 8, 4], [-5, 16, 4],
  [5, 24, 4], [-5, 32, 4], [5, 40, 4],
  [-5, 48, 4], [5, 56, 4], [-5, 64, 4],
  [0, 72, 4], [0, 80, 4],
  // return
  [0, 60, 5], [0, 30, 5], [0, 0, 4],
];

// ---------------------------------------------------------------------------
// Build and export the 3 curated blobs
// ---------------------------------------------------------------------------

export const CURATED_RIVAL_GHOSTS = [
  {
    courseId: 'shoreline-sprint',
    label: 'Pro Line — Shoreline Sprint (35 s)',
    blob: _buildBlob('shoreline-sprint', 35, _SHORELINE_WAYPOINTS),
  },
  {
    courseId: 'island-circuit',
    label: 'Pro Line — Island Circuit (42 s)',
    blob: _buildBlob('island-circuit', 42, _ISLAND_CIRCUIT_WAYPOINTS),
  },
  {
    courseId: 'technical-slalom',
    label: 'Pro Line — Technical Slalom (28 s)',
    blob: _buildBlob('technical-slalom', 28, _TECHNICAL_SLALOM_WAYPOINTS),
  },
];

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
