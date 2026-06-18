/**
 * SPV (sub-pixel view / chase camera) helpers — pure/near-pure functions
 * extracted from renderer.js updateDrone.
 *
 * The SPV camera follows the active drone from behind: two drone-lengths back
 * and one drone-length above, horizon-aligned (yaw-only tracking). These
 * helpers are free of renderer instance state; the only three.js dependency
 * is for vector/quaternion math.
 */

import * as THREE from 'three';

// ─── Module-level scratch objects (eliminate per-frame heap allocations) ──────
//
// updateSpvForward allocated a new Quaternion + Vector3 every call (~60 Hz).
// computeSpvCameraPosition allocated a new Vector3 every call.
// updateSpvCamera allocated a new Vector3 for the camera target every call.
//
// These scratch objects are reused across calls. Each is used only within its
// own synchronous call path — no aliasing risk.
const _scratchQ = new THREE.Quaternion();
const _scratchFwd = new THREE.Vector3();
const _scratchCamPhys = new THREE.Vector3();
const _scratchCamThree = new THREE.Vector3();

/**
 * Minimum chase distance in Three.js world units so the camera never sits
 * inside the ground cover on very small (true-scale) drones.
 *
 * @param {number} wheelbase_m - drone wheelbase in metres (physics scale)
 * @param {number} renderScale - physics-to-render scale factor (normally 1.0)
 * @returns {number} chase distance floor
 */
export function computeSpvDroneSize(wheelbase_m, renderScale) {
  return Math.max(wheelbase_m * renderScale * 4, 0.6);
}

/**
 * Update a persistent yaw-only forward vector from the drone's orientation
 * quaternion.  Projects the physics-frame +Y (forward) axis onto the
 * horizontal plane, then normalises.  If the projected vector is too short
 * (drone near-vertical flip) the stored vector is left unchanged so the
 * camera does not snap.
 *
 * Mutates `spvForward` in place and returns it.
 *
 * @param {THREE.Vector3} spvForward - smoothed forward vector (mutated)
 * @param {{ x: number, y: number, z: number, w: number }} orientation - physics quaternion
 * @returns {THREE.Vector3} spvForward (same object)
 */
export function updateSpvForward(spvForward, orientation) {
  const { x, y, z, w } = orientation;
  _scratchQ.set(x, y, z, w);
  _scratchFwd.set(0, 1, 0).applyQuaternion(_scratchQ);
  _scratchFwd.z = 0; // project onto horizontal plane (physics z = up)
  if (_scratchFwd.lengthSq() > 1e-4) {
    spvForward.copy(_scratchFwd.normalize());
  }
  return spvForward;
}

/**
 * Compute the SPV camera position in physics coordinates.
 *
 * Two drone-lengths behind the drone along the yaw-forward axis, one
 * drone-length above in the physics +Z direction.
 *
 * @param {{ x: number, y: number, z: number }} position - drone physics position
 * @param {THREE.Vector3} forward - yaw-only forward unit vector
 * @param {number} droneSize - chase distance (from computeSpvDroneSize)
 * @returns {THREE.Vector3} camera position in physics coords (scratch — consume synchronously)
 */
export function computeSpvCameraPosition(position, forward, droneSize) {
  return _scratchCamPhys.set(
    position.x - forward.x * droneSize * 2,
    position.y - forward.y * droneSize * 2,
    position.z + droneSize,
  );
}

/**
 * Convert a physics-frame vector to Three.js world coordinates.
 * Physics: x=right/east, y=forward/north, z=up.
 * Three.js: x=right/east, y=up, z=toward-camera (south).
 *
 * @param {{ x: number, y: number, z: number }} v - physics vector
 * @param {THREE.Vector3} target - output vector (mutated and returned)
 * @returns {THREE.Vector3}
 */
export function physicsVecToThreeLocal(v, target) {
  return target.set(v.x, v.z, -v.y);
}

/**
 * Full SPV camera update — the function that updateDrone delegates to.
 *
 * Takes the camera, the persistent smoothed-forward state vector, and
 * the per-frame inputs.  Mutates `spvCam` and `spvForward` in place.
 *
 * @param {THREE.PerspectiveCamera} spvCam - the SPV camera to update
 * @param {THREE.Vector3} spvForward - smoothed yaw-forward (mutated)
 * @param {{ x: number, y: number, z: number }} dronePosition - physics position
 * @param {{ x: number, y: number, z: number, w: number }} orientation - physics quaternion
 * @param {number} wheelbase_m - drone frame wheelbase in metres
 * @param {number} renderScale - physics-to-render unit scale (normally 1.0)
 * @param {THREE.Vector3} meshPosition - drone mesh world position (for lookAt)
 */
export function updateSpvCamera(
  spvCam,
  spvForward,
  dronePosition,
  orientation,
  wheelbase_m,
  renderScale,
  meshPosition,
) {
  const droneSize = computeSpvDroneSize(wheelbase_m, renderScale);
  updateSpvForward(spvForward, orientation);
  const camPhys = computeSpvCameraPosition(dronePosition, spvForward, droneSize);
  physicsVecToThreeLocal(camPhys, _scratchCamThree);
  spvCam.position.lerp(_scratchCamThree, 0.15);
  spvCam.up.set(0, 1, 0);
  spvCam.lookAt(meshPosition);
}
