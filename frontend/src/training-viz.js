/**
 * training-viz.js — Pure helper functions for training drill 3D visualization.
 *
 * All functions are pure (no DOM / renderer / Three.js imports) so they are
 * fully unit-testable in Vitest without WASM or a real renderer.  The actual
 * Three.js calls live in Renderer methods; these helpers compute the *data*
 * those methods need.
 */

// ---------------------------------------------------------------------------
// Waypoint helpers
// ---------------------------------------------------------------------------

/**
 * Return the array of waypoints from an active WAYPOINT_RUN session, or [] if
 * the session is not a waypoint drill.
 *
 * @param {object|null} session — result of getActiveTrainingSession()
 * @returns {{ x: number, y: number, z: number }[]}
 */
export function getWaypointPositions(session) {
  if (!session) return [];
  const { evalType, params } = session.stage;
  if (evalType !== 'waypoint_run') return [];
  return Array.isArray(params?.waypoints) ? params.waypoints : [];
}

/**
 * Return the index of the NEXT waypoint to capture from the session's live
 * progress, or 0 if progress is absent.
 *
 * @param {object|null} session
 * @returns {number}
 */
export function getActiveWaypointIndex(session) {
  if (!session) return 0;
  return session.progress?.waypointIndex ?? 0;
}

/**
 * Return the capture radius (metres) for a WAYPOINT_RUN session, or a
 * sensible fallback.
 *
 * @param {object|null} session
 * @returns {number}
 */
export function getWaypointCaptureRadius(session) {
  if (!session) return 3.0;
  return session.stage.params?.captureRadiusM ?? 3.0;
}

// ---------------------------------------------------------------------------
// Speed-burst helpers
// ---------------------------------------------------------------------------

/**
 * Return true when a SPEED_BURST drill session is currently in a burst (i.e.
 * the drone is above the minimum speed threshold).  Used by the renderer to
 * tint the speed indicator.
 *
 * @param {object|null} session
 * @param {number} airspeedMs — current drone airspeed in m/s
 * @returns {boolean}
 */
export function isInSpeedBurst(session, airspeedMs) {
  if (!session) return false;
  if (session.stage.evalType !== 'speed_burst') return false;
  const minSpeed = session.stage.params?.minSpeedMs ?? Infinity;
  return typeof airspeedMs === 'number' && airspeedMs >= minSpeed;
}

/**
 * Return the target airspeed (m/s) for a SPEED_BURST drill, or null for other
 * drill types.
 *
 * @param {object|null} session
 * @returns {number|null}
 */
export function getSpeedBurstTargetMs(session) {
  if (!session) return null;
  if (session.stage.evalType !== 'speed_burst') return null;
  return session.stage.params?.minSpeedMs ?? null;
}
