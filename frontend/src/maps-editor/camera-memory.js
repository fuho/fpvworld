/**
 * camera-memory.js — Per-view camera state memory for the Map Editor.
 *
 * Remembers where each camera was when you left a view so toggling 2D↔3D
 * returns you to the same position/zoom instead of resetting.
 *
 * For the 2D orthographic view we save { left, right, top, bottom, x, y, z }
 * (the frustum bounds and camera position, which together fully describe the
 * current pan + zoom).
 *
 * For the 3D perspective view we save { px, py, pz, tx, ty, tz }
 * (camera world position + orbit target).
 *
 * Usage:
 *   import { save2d, restore2d, save3d, restore3d } from './camera-memory.js';
 *
 *   // Before unmounting 2D:
 *   save2d(orthoCam);
 *
 *   // After mounting 2D and creating a fresh camera:
 *   const restored = restore2d();
 *   if (restored) {
 *     orthoCam.left = restored.left; ... orthoCam.updateProjectionMatrix();
 *   }
 */

// ---------------------------------------------------------------------------
// Memory slots
// ---------------------------------------------------------------------------

let _mem2d = null;  // { left, right, top, bottom, px, py, pz }
let _mem3d = null;  // { px, py, pz, tx, ty, tz }

// ---------------------------------------------------------------------------
// 2D orthographic camera
// ---------------------------------------------------------------------------

/**
 * Save the current state of an OrthographicCamera.
 * @param {import('three').OrthographicCamera} cam
 */
export function save2d(cam) {
  if (!cam) return;
  _mem2d = {
    left:   cam.left,
    right:  cam.right,
    top:    cam.top,
    bottom: cam.bottom,
    px: cam.position.x,
    py: cam.position.y,
    pz: cam.position.z,
  };
}

/**
 * Return the saved 2D camera state, or null if nothing was saved.
 * @returns {{ left, right, top, bottom, px, py, pz } | null}
 */
export function restore2d() {
  return _mem2d ? { ..._mem2d } : null;
}

/**
 * Apply a saved 2D state to an OrthographicCamera.
 * No-op if nothing was saved.
 * @param {import('three').OrthographicCamera} cam
 */
export function apply2d(cam) {
  if (!_mem2d || !cam) return;
  cam.left   = _mem2d.left;
  cam.right  = _mem2d.right;
  cam.top    = _mem2d.top;
  cam.bottom = _mem2d.bottom;
  cam.position.set(_mem2d.px, _mem2d.py, _mem2d.pz);
  cam.updateProjectionMatrix();
}

// ---------------------------------------------------------------------------
// 3D perspective camera + orbit target
// ---------------------------------------------------------------------------

/**
 * Save the current state of a PerspectiveCamera + its orbit target.
 * @param {import('three').PerspectiveCamera} cam
 * @param {import('three').Vector3} target  — the orbit target (controls.target)
 */
export function save3d(cam, target) {
  if (!cam) return;
  _mem3d = {
    px: cam.position.x,
    py: cam.position.y,
    pz: cam.position.z,
    tx: target?.x ?? 0,
    ty: target?.y ?? 0,
    tz: target?.z ?? 0,
  };
}

/**
 * Return the saved 3D camera state, or null if nothing was saved.
 * @returns {{ px, py, pz, tx, ty, tz } | null}
 */
export function restore3d() {
  return _mem3d ? { ..._mem3d } : null;
}

/**
 * Apply a saved 3D state to a PerspectiveCamera + orbit target Vector3.
 * No-op if nothing was saved.
 * @param {import('three').PerspectiveCamera} cam
 * @param {import('three').Vector3} target
 */
export function apply3d(cam, target) {
  if (!_mem3d || !cam) return;
  cam.position.set(_mem3d.px, _mem3d.py, _mem3d.pz);
  if (target) target.set(_mem3d.tx, _mem3d.ty, _mem3d.tz);
  cam.updateProjectionMatrix?.();
}

// ---------------------------------------------------------------------------
// Reset (useful for New Map)
// ---------------------------------------------------------------------------

/** Clear all saved camera states. */
export function resetMemory() {
  _mem2d = null;
  _mem3d = null;
}
