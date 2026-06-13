import * as THREE from 'three';

// Cinematic / spectator camera presets — non-FPV "beauty" cameras that live
// alongside the existing fpv / spv (chase) / global (orbit) modes in the
// renderer. Each preset is a recipe that, given the active drone's world pose
// (Three.js frame) and a wall-clock delta, produces a desired camera eye + the
// point it should look at. CineCam owns one PerspectiveCamera and every frame
// damps it toward that desired state, so cuts between presets glide rather than
// snap and the picture floats even when the drone darts.
//
// Frame note: this module works entirely in Three.js world coordinates
// (x = east, y = up, z = south). The renderer hands us the active drone mesh's
// world position/quaternion, already converted from the physics frame, so no
// change-of-basis happens here.

// --- Pure damping/interpolation math (unit-tested in cine-cam.test.js) ---

// Frame-rate-independent exponential smoothing factor. `rate` is the decay
// constant in 1/s (bigger = snappier); the result is the lerp alpha to use this
// frame so that, integrated over time, the approach matches `rate` regardless
// of the actual frame delta. dt is clamped so a long stall (background tab)
// can't produce an alpha > 1 that overshoots.
export function dampingAlpha(rate, dt) {
  const t = Math.max(0, Math.min(dt, 0.1));
  return 1 - Math.exp(-rate * t);
}

// Scalar damped approach toward `target`, framerate-independent.
export function dampScalar(current, target, rate, dt) {
  return current + (target - current) * dampingAlpha(rate, dt);
}

// In-place damped approach of a Vector3 toward `target`. Returns `current` so
// callers can chain. Equivalent to current.lerp(target, alpha) but with the
// framerate-independent alpha so feel doesn't change with monitor refresh.
export function dampVec3(current, target, rate, dt) {
  return current.lerp(target, dampingAlpha(rate, dt));
}

// --- Presets ---
//
// Each preset is a function (ctx, state) -> { eye, look } in Three.js world
// space. ctx carries:
//   pos    THREE.Vector3  active drone world position
//   yaw    THREE.Vector3  drone forward projected onto the horizontal plane,
//                         normalized (heading); falls back to +Z (south).
//   vel    number         horizontal speed estimate in m/s (for fly-by re-arm)
//   t      number         seconds since this preset became active
//   scratch              reusable Vector3s {a,b} so presets allocate nothing
// state is the CineCam's persistent per-preset store (orbit phase, fly-by
// stake), reset on every cut.
//
// Distances are in metres (RENDER_SCALE is 1.0 in the renderer, so world units
// are metres). Values are tuned for true-size freestyle/whoop drones.

// A camera planted ahead of the drone's path that it dollies past — the classic
// FPV "speed run" beauty shot. The eye is staked to the ground a few metres to
// the side of where the drone is heading and only re-stakes when the drone has
// flown well past it, so the drone genuinely sweeps across frame.
function flyBy(ctx, state) {
  const { pos, yaw } = ctx;
  // Re-arm the stake when the drone gets within / passes the planted point, so
  // each pass is a fresh dolly rather than the camera chasing forever.
  const stake = state.flyByStake;
  const need = !stake.set
    || pos.distanceTo(stake.eye) < 6
    || ctx.t < 0.05; // fresh activation
  if (need) {
    // Plant ~14 m ahead along the heading and ~7 m to the right, near ground.
    const ahead = ctx.scratch.a.copy(yaw).multiplyScalar(14);
    const side = ctx.scratch.b.set(-yaw.z, 0, yaw.x).multiplyScalar(7); // right of heading
    stake.eye.copy(pos).add(ahead).add(side);
    stake.eye.y = Math.max(1.5, pos.y * 0.4 + 1.5); // hover just off the deck
    stake.set = true;
  }
  return { eye: stake.eye, look: pos };
}

// A slow, steady orbit around the drone at a fixed radius and height — the
// turntable shot. Angle advances on wall-clock time (CineCam.update owns the
// phase) so the sweep is smooth regardless of where the drone goes; the centre
// tracks the drone.
function slowOrbit(ctx, state) {
  const { pos } = ctx;
  const radius = 8;
  const angle = state.orbitPhase;
  const eye = ctx.scratch.a.set(
    pos.x + Math.cos(angle) * radius,
    pos.y + 3.5,
    pos.z + Math.sin(angle) * radius,
  );
  return { eye, look: pos };
}

// A high "crane" that floats above and behind the drone, looking down the
// heading — sweeping, drone-following establishing shot. Stays high so the
// landscape reads underneath the craft.
function crane(ctx) {
  const { pos, yaw } = ctx;
  const behind = ctx.scratch.a.copy(yaw).multiplyScalar(-10);
  const eye = ctx.scratch.b.copy(pos).add(behind);
  eye.y = pos.y + 12; // ride well above the craft
  return { eye, look: pos };
}

// A ground-level tracking shot: camera sits low, off to the side, and slides to
// stay broadside to the drone — grass-skimming "follow the action" feel. The
// low eye and large lateral offset put the horizon high in frame for drama.
function groundTrack(ctx) {
  const { pos, yaw } = ctx;
  // To the left of the heading and slightly behind, hugging the ground.
  const side = ctx.scratch.a.set(yaw.z, 0, -yaw.x).multiplyScalar(9); // left of heading
  const behind = ctx.scratch.b.copy(yaw).multiplyScalar(-3);
  const eye = side.add(behind).add(pos);
  eye.y = 1.2; // knee-height, regardless of drone altitude
  return { eye, look: pos };
}

// Order + display names of the presets the cycle key steps through.
export const CINE_PRESETS = [
  { id: 'flyby', name: 'Fly-by', fn: flyBy },
  { id: 'orbit', name: 'Slow Orbit', fn: slowOrbit },
  { id: 'crane', name: 'Crane', fn: crane },
  { id: 'ground', name: 'Ground Track', fn: groundTrack },
];

export class CineCam {
  constructor(aspect = 1) {
    // A roomy lens: cinematic shots want a flatter, less fish-eye look than the
    // FPV camera, with a long far plane so distant scenery stays in frame.
    this.camera = new THREE.PerspectiveCamera(50, aspect, 0.05, 1400);
    this.presetIndex = 0;
    // Smoothed look-at target, so the camera doesn't snap its aim when the
    // drone jukes — the eye AND the aim are damped each frame.
    this._lookAt = new THREE.Vector3();
    // Per-preset persistent state (orbit phase, fly-by stake) survives across
    // frames but resets on a cut so each preset starts clean.
    this._state = this._freshState();
    this._lastDronePos = new THREE.Vector3();
    this._hasPose = false;
    this._presetElapsed = 0;
    // Scratch vectors so update() allocates nothing on the hot path.
    this._scratch = { a: new THREE.Vector3(), b: new THREE.Vector3() };
    this._presetScratch = { a: new THREE.Vector3(), b: new THREE.Vector3() };
    this._primed = false; // first frame jumps; later frames damp
  }

  _freshState() {
    return {
      orbitPhase: 0,
      flyByStake: { set: false, eye: new THREE.Vector3() },
    };
  }

  currentPreset() {
    return CINE_PRESETS[this.presetIndex];
  }

  // Step to the next preset, resetting its per-preset state so the new shot
  // composes from scratch (but the camera still glides there, not cuts).
  // Returns the new preset's display name for the UI banner.
  cyclePreset() {
    this.presetIndex = (this.presetIndex + 1) % CINE_PRESETS.length;
    this._state = this._freshState();
    this._presetElapsed = 0;
    return this.currentPreset().name;
  }

  // Reset to the first preset and drop the primed flag, so re-entering cine
  // mode snaps onto the active drone instead of gliding from a stale vantage.
  reset() {
    this.presetIndex = 0;
    this._state = this._freshState();
    this._presetElapsed = 0;
    this._primed = false;
    this._hasPose = false;
  }

  setAspect(aspect) {
    if (Number.isFinite(aspect) && aspect > 0 && aspect !== this.camera.aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }

  // Advance the active preset and damp the camera toward it. `dronePos` is the
  // active drone's world position (Three.js frame); `droneQuat` its world
  // orientation. `dt` is the wall-clock frame delta in seconds.
  update(dronePos, droneQuat, dt) {
    this._presetElapsed += Math.max(0, dt);

    // Heading: drone forward (+Y body) rotated into world, flattened to the
    // horizontal plane so beauty shots stay level even as the craft rolls.
    const fwd = this._scratch.a.set(0, 1, 0).applyQuaternion(droneQuat);
    const yaw = this._scratch.b.set(fwd.x, 0, fwd.z);
    if (yaw.lengthSq() < 1e-6) yaw.set(0, 0, 1); // degenerate (pure vertical)
    yaw.normalize();

    // Horizontal speed estimate from frame-to-frame travel (for fly-by re-arm).
    let vel = 0;
    if (this._hasPose && dt > 1e-4) {
      vel = this._lastDronePos.distanceTo(dronePos) / dt;
    }

    // Advance the orbit phase here (time-based, not in the preset fn) so the
    // sweep keeps a constant angular rate independent of how a preset re-stakes.
    this._state.orbitPhase += 0.35 * Math.max(0, Math.min(dt, 0.1));

    const ctx = {
      pos: dronePos,
      yaw,
      vel,
      t: this._presetElapsed,
      scratch: this._presetScratch,
    };

    const { eye, look } = this.currentPreset().fn(ctx, this._state);

    if (!this._primed) {
      // First frame in this preset: jump onto the shot so we don't sail in from
      // the previous camera's stale position.
      this.camera.position.copy(eye);
      this._lookAt.copy(look);
      this._primed = true;
    } else {
      // Eye eases slower than the aim, so the framing leads the move and the
      // camera feels mounted, not glued.
      dampVec3(this.camera.position, eye, 2.2, dt);
      dampVec3(this._lookAt, look, 4.0, dt);
    }

    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this._lookAt);

    this._lastDronePos.copy(dronePos);
    this._hasPose = true;
  }
}
