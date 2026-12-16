/**
 * camera-transition.js — Reusable temporary blend camera for smooth transitions
 * between ANY two cameras (FPV ↔ Chase ↔ Orbit ↔ Cine, Truck Chase ↔ Hood ↔ Orbit,
 * and Drone ↔ Pickup Truck).
 *
 * Existing cameras remain 100% untouched. When a switch happens, we snapshot the
 * outgoing camera's live world position, world quaternion, and vertical FOV,
 * animate this dedicated PerspectiveCamera toward the destination camera's LIVE
 * world pose & FOV using a zero-jerk quintic ease-in-out curve, and hand control
 * cleanly to the destination camera once the blend completes.
 */

import * as THREE from 'three';

const STORAGE_KEY = 'fpvsim.smoothCameraTransitions';
export const DEFAULT_TRANSITION_DURATION_S = 0.45;

export function loadSmoothCameraPref() {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true; // ON by default so transitions feel silky immediately
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function saveSmoothCameraPref(enabled) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch { /* ignore */ }
}

/** Quintic smoothstep: zero velocity AND zero acceleration at both endpoints. */
export function quinticEase(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export class CameraTransition {
  constructor({ enabled = loadSmoothCameraPref(), defaultDurationS = DEFAULT_TRANSITION_DURATION_S } = {}) {
    this.enabled = Boolean(enabled);
    this.defaultDurationS = defaultDurationS;
    this.active = false;
    this.elapsedS = 0;
    this.durationS = defaultDurationS;

    // Single reusable blend camera (never added to scene graph — lives in world space).
    this.camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 3000);

    // Preallocated state & scratch objects (zero per-frame allocations).
    this._fromPos = new THREE.Vector3();
    this._fromQuat = new THREE.Quaternion();
    this._fromFov = 64;

    this._toPos = new THREE.Vector3();
    this._toQuat = new THREE.Quaternion();
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    saveSmoothCameraPref(this.enabled);
    if (!this.enabled) this.cancel();
    return this.enabled;
  }

  isEnabled() {
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  cancel() {
    this.active = false;
    this.elapsedS = 0;
  }

  /**
   * Snapshot the currently displayed camera right before switching to a new one.
   * If a transition is already mid-flight, chains smoothly from the blend camera's
   * current live pose so rapid camera switches never pop!
   */
  begin(fromCam, { durationS = this.defaultDurationS } = {}) {
    if (!this.enabled) {
      this.cancel();
      return false;
    }
    const src = this.active ? this.camera : fromCam;
    if (!src || typeof src.getWorldPosition !== 'function') {
      this.cancel();
      return false;
    }

    src.updateMatrixWorld?.(true);
    src.getWorldPosition(this._fromPos);
    src.getWorldQuaternion(this._fromQuat);
    this._fromFov = Number.isFinite(src.fov) ? src.fov : 64;

    this.camera.position.copy(this._fromPos);
    this.camera.quaternion.copy(this._fromQuat);
    this.camera.fov = this._fromFov;
    if (Number.isFinite(src.aspect) && src.aspect > 0) this.camera.aspect = src.aspect;
    this.camera.updateProjectionMatrix?.();

    this.elapsedS = 0;
    this.durationS = Math.max(0.05, durationS || this.defaultDurationS);
    this.active = true;
    return true;
  }

  /**
   * Advance the blend toward `targetCam`'s LIVE world pose & FOV.
   * Returns `this.camera` while blending, or `null` once finished (handing back to `targetCam`).
   */
  step(dt, targetCam) {
    if (!this.active || !this.enabled || !targetCam) {
      this.active = false;
      return null;
    }
    if (typeof targetCam.getWorldPosition !== 'function') {
      this.active = false;
      return null;
    }

    const clampedDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    this.elapsedS += clampedDt;
    const rawT = this.elapsedS / this.durationS;
    if (rawT >= 1.0 - 1e-6) {
      this.active = false;
      return null;
    }

    const u = quinticEase(rawT);
    targetCam.updateMatrixWorld?.(true);
    targetCam.getWorldPosition(this._toPos);
    targetCam.getWorldQuaternion(this._toQuat);

    const toFov = Number.isFinite(targetCam.fov) ? targetCam.fov : this._fromFov;
    const toAspect = Number.isFinite(targetCam.aspect) && targetCam.aspect > 0
      ? targetCam.aspect
      : this.camera.aspect;

    this.camera.position.lerpVectors(this._fromPos, this._toPos, u);
    this.camera.quaternion.slerpQuaternions(this._fromQuat, this._toQuat, u);
    this.camera.fov = this._fromFov + (toFov - this._fromFov) * u;
    this.camera.aspect = toAspect;
    if (Number.isFinite(targetCam.near) && targetCam.near > 0) this.camera.near = targetCam.near;
    if (Number.isFinite(targetCam.far) && targetCam.far > this.camera.near) this.camera.far = targetCam.far;
    this.camera.updateProjectionMatrix?.();

    return this.camera;
  }
}
