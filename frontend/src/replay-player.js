// Replay player — scrubs, plays back, and interpolates a recorded flight.
//
// The player sits between a ReplayRecorder (the compact sample buffer) and the
// live renderer. When active it pauses the physics loop and drives the drone
// visual purely from recorded data, interpolated to the current playhead
// position. The live sim resumes the moment the player is deactivated.
//
// All interpolation helpers (lerpVec3, slerpQuat, interpolateSamples,
// findBracket) are pure with no side-effects so they unit-test cleanly.
// createPlayer() is the stateful shell the game loop drives via update().

// ---------------------------------------------------------------------------
// Pure interpolation helpers
// ---------------------------------------------------------------------------

/**
 * Component-wise linear interpolation between two vec3 objects.
 * @param {{x:number,y:number,z:number}} a
 * @param {{x:number,y:number,z:number}} b
 * @param {number} t  fraction in [0, 1]
 * @returns {{x:number,y:number,z:number}}
 */
export function lerpVec3(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/**
 * Spherical-linear interpolation between two unit quaternions.
 * Handles the double-cover (picks the shortest arc), falls back to
 * normalized-linear blend when the quats are nearly identical.
 * @param {{x:number,y:number,z:number,w:number}} a
 * @param {{x:number,y:number,z:number,w:number}} b
 * @param {number} t  fraction in [0, 1]
 * @returns {{x:number,y:number,z:number,w:number}}
 */
export function slerpQuat(a, b, t) {
  if (t === 0) return { x: a.x, y: a.y, z: a.z, w: a.w };
  if (t === 1) return { x: b.x, y: b.y, z: b.z, w: b.w };

  let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  // Clamp to [-1, 1] to guard acos domain.
  dot = Math.max(-1, Math.min(1, dot));

  // Shortest arc: flip b if the angle is obtuse.
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  if (dot < 0) {
    dot = -dot;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }

  // Near-parallel quats: fall back to NLERP to avoid divide-by-~0.
  if (dot > 0.9995) {
    const rx = a.x + (bx - a.x) * t;
    const ry = a.y + (by - a.y) * t;
    const rz = a.z + (bz - a.z) * t;
    const rw = a.w + (bw - a.w) * t;
    const len = Math.hypot(rx, ry, rz, rw) || 1;
    return { x: rx / len, y: ry / len, z: rz / len, w: rw / len };
  }

  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);

  // sinOmega ≈ 0 already handled by the dot > 0.9995 branch above, but guard
  // defensively in case of denormal edge cases.
  if (sinOmega < 1e-10) {
    return { x: a.x, y: a.y, z: a.z, w: a.w };
  }

  const s0 = Math.sin((1 - t) * omega) / sinOmega;
  const s1 = Math.sin(t * omega) / sinOmega;
  return {
    x: a.x * s0 + bx * s1,
    y: a.y * s0 + by * s1,
    z: a.z * s0 + bz * s1,
    w: a.w * s0 + bw * s1,
  };
}

/**
 * Interpolate between two compact recorder samples, returning a synthetic
 * sim-state object suitable for renderer.updateDrone().
 *
 * Compact samples (from ReplayRecorder) are expected to carry:
 *   { t, px,py,pz, ox,oy,oz,ow, vx,vy,vz, motorRpm:Float32Array,
 *     armed, flightMode, crashed }
 *
 * Discrete fields (armed, flightMode, crashed) are taken from sA (floor).
 * motorRpm is expanded to the motors:[{target_rpm},...] shape the renderer
 * expects; values are linearly interpolated.
 *
 * @param {object} sA  floor sample
 * @param {object} sB  ceiling sample
 * @param {number} t   fraction in [0, 1]
 * @returns {object}   state object matching the sim's output shape
 */
export function interpolateSamples(sA, sB, t) {
  const position = lerpVec3(
    { x: sA.px, y: sA.py, z: sA.pz },
    { x: sB.px, y: sB.py, z: sB.pz },
    t,
  );

  const orientation = slerpQuat(
    { x: sA.ox, y: sA.oy, z: sA.oz, w: sA.ow },
    { x: sB.ox, y: sB.oy, z: sB.oz, w: sB.ow },
    t,
  );

  const velocity = lerpVec3(
    { x: sA.vx, y: sA.vy, z: sA.vz },
    { x: sB.vx, y: sB.vy, z: sB.vz },
    t,
  );

  // Expand motorRpm Float32Arrays into the motors:[{target_rpm},...] shape.
  // Both samples must have the same motor count; use sA's length as canonical.
  const motors = [];
  const rpmA = sA.motorRpm;
  const rpmB = sB.motorRpm;
  const motorCount = rpmA ? rpmA.length : 0;
  for (let i = 0; i < motorCount; i++) {
    const rpmAi = rpmA[i] ?? 0;
    const rpmBi = rpmB && rpmB[i] != null ? rpmB[i] : rpmAi;
    motors.push({ target_rpm: rpmAi + (rpmBi - rpmAi) * t });
  }

  return {
    position,
    orientation,
    linear_velocity: velocity,
    motors,
    armed: sA.armed,
    flight_mode: sA.flightMode,
    crashed: sA.crashed,
  };
}

// ---------------------------------------------------------------------------
// Bracket finder (pure, exported for testing)
// ---------------------------------------------------------------------------

/**
 * Binary-search the recorder's sample list to find the two indices that
 * bracket `timeS`. Returns { iA, iB, frac } where iA is the floor index,
 * iB is the ceiling (clamped to count-1), and frac is the interpolation
 * fraction [0, 1]. Returns null when there are fewer than 2 samples.
 *
 * NOTE: Sample `.t` values are absolute milliseconds (as stored by the
 * recorder). `timeS` is the playhead in seconds relative to the first sample,
 * so it is converted to ms internally.
 *
 * @param {object} recorder  ReplayRecorder instance
 * @param {number} timeS     playhead position in seconds (from session start)
 * @returns {{ iA:number, iB:number, frac:number }|null}
 */
export function findBracket(recorder, timeS) {
  const count = recorder.getSampleCount();
  if (count < 2) return null;

  const tOriginMs = recorder.getSampleAt(0).t;
  const tLastMs   = recorder.getSampleAt(count - 1).t;
  // Convert playhead seconds → absolute ms.
  const targetMs  = tOriginMs + timeS * 1000;

  if (targetMs <= tOriginMs) return { iA: 0, iB: 1, frac: 0 };
  if (targetMs >= tLastMs)   return { iA: count - 2, iB: count - 1, frac: 1 };

  // Binary search for the largest index whose .t <= targetMs.
  let lo = 0, hi = count - 1, floor = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (recorder.getSampleAt(mid).t <= targetMs) {
      floor = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const iA = floor;
  const iB = Math.min(floor + 1, count - 1);
  const sA = recorder.getSampleAt(iA);
  const sB = recorder.getSampleAt(iB);
  const span = sB.t - sA.t;
  const frac = span > 0 ? (targetMs - sA.t) / span : 0;

  return { iA, iB, frac };
}

// ---------------------------------------------------------------------------
// Player factory
// ---------------------------------------------------------------------------

// One sample interval in seconds — used by stepFrame. Matches the recorder's
// SAMPLE_RATE_HZ (50 Hz). Callers may override via setSpeed; this is only
// for the discrete step direction.
const DEFAULT_SAMPLE_INTERVAL_S = 1 / 50;

/**
 * Create a replay player for the given recorder.
 *
 * Usage:
 *   const player = createPlayer(recorder);
 *   player.init({ renderer, loopState });
 *   player.setTarget(droneId, droneConfig);
 *   player.activate();   // enters replay mode
 *   // game loop calls player.update(nowMs, dtS) every frame
 *   player.deactivate(); // returns to live sim
 *
 * @param {object} recorder  ReplayRecorder instance
 * @returns {object}  player API
 */
export function createPlayer(recorder) {
  // Internal state.
  let _active        = false;
  let _playing       = false;
  let _currentTimeS  = 0;
  let _speed         = 1;
  let _droneId       = null;
  let _droneConfig   = null;
  let _renderer      = null;
  let _loopState     = null;

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  // Resolve the interpolated state at _currentTimeS and push it to the
  // renderer. No-ops when the recorder is empty or refs are missing.
  function _pushFrame() {
    if (!_renderer || _droneId == null) return;
    const count = recorder.getSampleCount();
    if (count === 0) return;

    if (count === 1) {
      // Only one sample — just show it directly, no interpolation needed.
      const s = recorder.getSampleAt(0);
      const state = interpolateSamples(s, s, 0);
      _renderer.updateDrone(_droneId, state, _droneConfig);
      return;
    }

    const bracket = findBracket(recorder, _currentTimeS);
    if (!bracket) return;

    const sA = recorder.getSampleAt(bracket.iA);
    const sB = recorder.getSampleAt(bracket.iB);
    const state = interpolateSamples(sA, sB, bracket.frac);
    _renderer.updateDrone(_droneId, state, _droneConfig);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /** Store renderer and loopState refs (called once at boot). */
  function init({ renderer, loopState }) {
    _renderer  = renderer;
    _loopState = loopState;
  }

  /** Tell the player which drone slot and config to replay onto. */
  function setTarget(droneId, droneConfig) {
    _droneId     = droneId;
    _droneConfig = droneConfig;
  }

  /**
   * Enter replay mode. The physics sim is paused and the playhead is set to
   * the end of the recording ("show present"), so activating without seeking
   * shows the final recorded frame.
   */
  function activate() {
    _active       = true;
    _playing      = false;
    _currentTimeS = recorder.getDuration();
    if (_loopState) _loopState.paused = true;
    _pushFrame();
  }

  /** Exit replay mode and restore the live sim. */
  function deactivate() {
    _active  = false;
    _playing = false;
    if (_loopState) _loopState.paused = false;
  }

  /** @returns {boolean} */
  function isActive()  { return _active; }

  /** @returns {boolean} */
  function isPlaying() { return _playing; }

  /** Start automatic time-advance. No-op when not active. */
  function play() {
    if (!_active) return;
    _playing = true;
  }

  /** Stop automatic time-advance. */
  function pause() {
    _playing = false;
  }

  /** Toggle between play and pause. */
  function togglePlay() {
    if (_playing) pause();
    else play();
  }

  /**
   * Move the playhead to `timeS`, clamped to [0, duration].
   * Immediately pushes the interpolated frame to the renderer.
   * @param {number} timeS
   */
  function seek(timeS) {
    const duration = recorder.getDuration();
    _currentTimeS = Math.max(0, Math.min(timeS, duration));
    _pushFrame();
  }

  /**
   * Advance or rewind by exactly one sample interval.
   * @param {number} dir  +1 to step forward, -1 to step back
   */
  function stepFrame(dir) {
    seek(_currentTimeS + dir * DEFAULT_SAMPLE_INTERVAL_S);
  }

  /**
   * Set the playback speed multiplier.
   * Typical values: 0.25 | 0.5 | 1 | 2 | 4.
   * @param {number} s
   */
  function setSpeed(s) {
    _speed = s;
  }

  /** @returns {number} current playhead position in seconds */
  function getCurrentTime() { return _currentTimeS; }

  /** @returns {number} current playback speed multiplier */
  function getSpeed() { return _speed; }

  /**
   * Called every render frame by the game loop.
   * When active and playing, advances the playhead by dtS * _speed, stops
   * at the end of the recording, then pushes the interpolated frame.
   *
   * @param {number} nowMs  wall-clock milliseconds (unused; for signature compat)
   * @param {number} dtS    elapsed seconds since last frame
   */
  function update(nowMs, dtS) {
    if (!_active) return;

    if (_playing) {
      const duration = recorder.getDuration();
      _currentTimeS += dtS * _speed;
      if (_currentTimeS >= duration) {
        _currentTimeS = duration;
        _playing = false;   // reached the end — stop auto-advance
      }
    }

    _pushFrame();
  }

  return {
    init,
    setTarget,
    activate,
    deactivate,
    isActive,
    isPlaying,
    play,
    pause,
    togglePlay,
    seek,
    stepFrame,
    setSpeed,
    getCurrentTime,
    getSpeed,
    update,
  };
}
