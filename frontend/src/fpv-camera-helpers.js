/**
 * FPV camera math helpers — pure/near-pure functions extracted from renderer.js.
 *
 * These are stateless utilities for camera config normalisation, PerspectiveCamera
 * construction and FOV projection. They have no DOM or WebGL renderer dependencies;
 * the only external dep is three.js (for PerspectiveCamera and MathUtils).
 */

import * as THREE from 'three';

/**
 * Tolerates undefined/partial camera config sections (older saves).
 * @param {object|undefined} camera - drone config camera section
 * @returns {{ fovDeg: number, format: string, angleDeg: number }}
 */
export function normalizeCameraConfig(camera) {
  return {
    fovDeg: Number.isFinite(camera?.fov_deg) ? camera.fov_deg : 120,
    format: camera?.format === '4:3' || camera?.format === '16:9'
      ? camera.format : 'screen',
    angleDeg: Number.isFinite(camera?.angle_deg) ? camera.angle_deg : 30,
  };
}

/**
 * Create a drone's own FPV PerspectiveCamera, lens/format from its config section.
 * Near plane is set to 0.003 m — a resting whoop's lens sits well under 1 cm off
 * the ground.
 * @param {object|undefined} camera - drone config camera section
 * @param {number} vw - viewport width in pixels
 * @param {number} vh - viewport height in pixels
 * @param {number} [clearance] - distance from the lens to the nearest contact face in metres
 * @returns {THREE.PerspectiveCamera}
 */
export function makeFpvCamera(camera, vw, vh, clearance) {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.003, 1200);
  const { fovDeg, format } = normalizeCameraConfig(camera);
  cam.userData.fovDeg = fovDeg;
  cam.userData.format = format;
  if (clearance > 0) cam.userData.lensClearance = clearance;
  applyFpvProjection(cam, vw, vh);
  return cam;
}

/**
 * Apply diagonal-FOV + format projection to a FPV PerspectiveCamera.
 *
 * config fov_deg is the DIAGONAL field of view, the way real FPV cameras are
 * specced (DJI O3 155°, analog nano cams ~160°). three.js wants the vertical FOV,
 * so we convert for the current aspect:
 *   tan(d/2)² = tan(h/2)² + tan(v/2)² with tan(h/2) = aspect·tan(v/2)
 *
 * @param {THREE.PerspectiveCamera} cam
 * @param {number} w - viewport width
 * @param {number} h - viewport height
 */
export function applyFpvProjection(cam, w, h) {
  const aspect = formatAspect(cam.userData.format) ?? w / h;
  const d = THREE.MathUtils.degToRad(Math.min(cam.userData.fovDeg, 178));
  const v = 2 * Math.atan(Math.tan(d / 2) / Math.sqrt(1 + aspect * aspect));
  // The distance from the eye to a corner is near / cos(diagonalFov/2).
  // Bound that distance, with slack for solver tolerances, on mounted cameras.
  // Re-evaluate on projection edits as pilots can change FOV in flight.
  const clearance = cam.userData.lensClearance;
  if (clearance) cam.near = Math.min(0.003, 0.8 * clearance * Math.cos(d / 2));
  cam.aspect = aspect;
  cam.fov = THREE.MathUtils.radToDeg(v);
  cam.updateProjectionMatrix();
}

/**
 * Numeric aspect ratio of a fixed FPV format, or null for screen-fill.
 * @param {string} format - '4:3', '16:9', or anything else (screen-fill)
 * @returns {number|null}
 */
export function formatAspect(format) {
  if (format === '4:3') return 4 / 3;
  if (format === '16:9') return 16 / 9;
  return null;
}
