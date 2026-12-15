// Shared, telemetry-only scoring for Free Flight, timed Trickline and line practice.
// Distances use the physics frame (metres, +Z up). Body x is pitch, y is roll.
// Keep the explanations with the rules so all mode guides use the same values.
export const TRICK_DEFS = {
  power_loop:     { label: 'POWER LOOP',     points: 220, accent: '#5eead4',
    hint: 'Pitch through a full loop. Carry speed, climb at least 2 m and pull out below the crest.' },
  roll:           { label: 'ROLL',           points: 120, accent: '#7dd3fc',
    hint: 'Rotate a full turn around the forward axis.' },
  flip:           { label: 'FLIP',           points: 150, accent: '#a78bfa',
    hint: 'Pitch forward or back through a full turn.' },
  split_s:        { label: 'SPLIT-S',        points: 260, accent: '#fbbf24',
    hint: 'Roll inverted, then pull through a descending half loop. Lose at least 2.8 m.' },
  dive_drop:      { label: 'DIVE DROP',      points: 160, accent: '#fb923c',
    hint: 'Descend faster than 7.5 m/s, drop at least 6 m and recover clear of the ground.' },
  inverted_hang:  { label: 'INVERTED HANG',  points: 180, accent: '#f472b6',
    hint: 'Stay upside down for 0.75 s with at least 1.5 m of ground clearance.' },
  proximity_skim: { label: 'PROXIMITY SKIM', points: 140, accent: '#34d399',
    hint: 'Fly a low pass under 3.2 m or within 3.5 m of a solid object for 0.8 s at 7.5 m/s or more.' },
};

const FULL_TURN = Math.PI * 2;
const HALF_TURN = Math.PI * 0.78;        // ~140° threshold for Split-S half-roll / half-pitch
const CROSS_AXIS_LIMIT = 0.62 * FULL_TURN;
const REVERSAL_RATE = 1.2; // ignore small rate-controller corrections at the top of a loop
const POWER_LOOP_MIN_SPEED = 6.5;
const LOOP_RISE_M = 2;
const LOOP_RETURN_M = 1.5;

const SPLIT_S_WINDOW_S = 2.6;            // max seconds between roll-invert and pitch pull-out
const SPLIT_S_MIN_DROP_M = 2.8;          // minimum altitude lost during the Split-S pull-through

const DIVE_ENTER_VZ = -7.5;              // m/s downward
const DIVE_MIN_DROP_M = 6.0;             // m lost during dive
const DIVE_RECOVER_VZ = -2.0;            // m/s upward recovery threshold

const INVERTED_UP_Z = -0.50;             // cos(120°): clearly upside down
const INVERTED_MIN_ALT_M = 1.5;          // must be airborne
const INVERTED_MIN_TIME_S = 0.75;        // sustained hang time

const PROX_MAX_OBSTACLE_M = 3.5;         // m to nearest collider surface
const PROX_MAX_GROUND_M = 3.2;           // m AGL for low ground skim
const PROX_MIN_ALT_M = 0.35;             // must be off the ground
const PROX_MIN_SPEED = 7.5;              // m/s total speed
const PROX_MIN_TIME_S = 0.8;            // seconds sustained proximity

export const COMBO_WINDOW_S = 4.0;
export const COMBO_MAX_MULT = 8;
const CALLOUT_DURATION_S = 2.6;

/**
 * Compute world-Z component of the drone's local +Z (up) axis from its
 * physics orientation quaternion { x, y, z, w }. Returns +1 upright, -1 inverted.
 */
export function computeBodyUpZ(orientation) {
  if (!orientation) return 1;
  const { x = 0, y = 0, z = 0, w = 1 } = orientation;
  const len2 = x * x + y * y + z * z + w * w;
  if (len2 < 1e-8) return 1;
  return 1 - (2 * (x * x + y * y)) / len2;
}

// The relative orientation q0^-1 * q1 gives the actual turn in body
// axes between telemetry frames. q and -q represent the same attitude.
// Rate-only traces and rotations beyond a half turn in one tick fall
// back to the gyro, which also supplies the very first frame.
function frameRates(previous, q, gyro, dt) {
  if (!previous || !q || Math.hypot(gyro.x, gyro.y, gyro.z) * dt > Math.PI) return gyro;
  const a = previous;
  const w = a.w*q.w + a.x*q.x + a.y*q.y + a.z*q.z;
  const x = a.w*q.x - a.x*q.w - a.y*q.z + a.z*q.y;
  const y = a.w*q.y - a.y*q.w - a.z*q.x + a.x*q.z;
  const z = a.w*q.z - a.z*q.w - a.x*q.y + a.y*q.x;
  const n = Math.hypot(x, y, z);
  if (!Number.isFinite(n + w)) return gyro;
  const scale = n < 1e-10 ? 0 : (w < 0 ? -2 : 2) * Math.atan2(n, Math.abs(w)) / (n * dt);
  return { x: x * scale, y: y * scale };
}

/**
 * Create a pure telemetry-driven FPV Freestyle Flow & Trick Detector.
 *
 * @param {object} [opts]
 *   @param {(x:number, y:number)=>number} [opts.groundHeightAt]
 *   @param {(pos:{x:number,y:number,z:number})=>number} [opts.nearestObstacleDist]
 */
export function createFreestyleScorer(opts = {}) {
  const groundHeightAt = typeof opts.groundHeightAt === 'function' ? opts.groundHeightAt : (() => 0);
  const nearestObstacleDist = typeof opts.nearestObstacleDist === 'function' ? opts.nearestObstacleDist : (() => Infinity);

  let rollAccum = 0;
  let pitchAccum = 0;
  let rollCross = 0;
  let pitchCross = 0;
  let arc = null;
  let previousOrientation = null;

  // Split-S phase tracker: roll ~180° inverted → pitch ~180° pull-out with drop
  let splitSArmed = false;
  let splitSTimeS = 0;
  let splitSStartAlt = 0;
  let splitSPitchAccum = 0;

  // Dive Drop tracker
  let diving = false;
  let diveStartAlt = 0;

  // Inverted Hang tracker
  let invertedTime = 0;
  let invertedScored = false;

  // Proximity Skim tracker
  let proximityTime = 0;
  let skimScored = false;
  let clearTime = 0;

  // Flow & combo state
  let score = 0;
  let combo = 0;
  let bestCombo = 0;
  let lastTrickT = -Infinity;
  let lastTrick = null;
  const counts = {};
  for (const key of Object.keys(TRICK_DEFS)) counts[key] = 0;

  function multiplierFor(chain) {
    return Math.min(Math.max(1, chain), COMBO_MAX_MULT);
  }

  function land(type, tSec) {
    const def = TRICK_DEFS[type];
    const inWindow = (tSec - lastTrickT) <= COMBO_WINDOW_S;
    combo = inWindow ? combo + 1 : 1;
    if (combo > bestCombo) bestCombo = combo;
    lastTrickT = tSec;
    const multiplier = multiplierFor(combo);
    const points = def.points * multiplier;
    score += points;
    counts[type] += 1;
    const ev = { type, label: def.label, accent: def.accent, points, multiplier, combo, t: tSec };
    lastTrick = ev;
    return ev;
  }

  function clearMotionState() {
    rollAccum = 0;
    pitchAccum = 0;
    rollCross = 0;
    pitchCross = 0;
    previousOrientation = null;
    arc = null;
    splitSArmed = false;
    splitSTimeS = 0;
    splitSPitchAccum = 0;
    diving = false;
    invertedTime = 0;
    invertedScored = false;
    proximityTime = clearTime = 0;
    skimScored = false;
  }

  function stepFullTurn(accum, cross, rate, otherRate, dt) {
    // Drop the shallow approach tilt before a loop, and discard abandoned
    // turns. A brief rate correction while inverted must not lose the arc.
    const reversed = Math.abs(rate) > REVERSAL_RATE && rate * accum < 0 && Math.abs(accum) > 0.15;
    const settled = Math.abs(accum) < 1.3 && Math.abs(rate) < 0.25;
    if (reversed || settled) {
      accum = 0;
      cross = 0;
    }
    accum += rate * dt;
    // Only accrue cross-axis penalty while actively rotating on this axis
    if (Math.abs(accum) > 0.15) {
      cross += Math.abs(otherRate) * dt;
    } else {
      cross = 0;
    }
    let completed = false;
    // About 6° of tolerance lets a pilot settle just short of level.
    // Carry the remainder so repeated turns still require 360° apiece.
    if (Math.abs(accum) >= FULL_TURN - 0.10) {
      completed = cross <= CROSS_AXIS_LIMIT;
      accum -= Math.sign(accum) * FULL_TURN;
      cross = 0;
    }
    return { accum, cross, completed, restarted: reversed || settled };
  }

  function update(state, dt, nowMs) {
    const events = [];
    if (!state || !state.position || !state.angular_velocity || !Number.isFinite(dt) || dt <= 0) {
      return events;
    }
    const tSec = (nowMs ?? 0) / 1000;

    // Expire combo chain after quiet window
    if (combo > 0 && (tSec - lastTrickT) > COMBO_WINDOW_S) {
      combo = 0;
    }

    if (state.crashed || state.armed === false || state.on_ground) {
      clearMotionState();
      combo = 0;
      lastTrick = null;
      lastTrickT = -Infinity;
      return events;
    }

    const pos = state.position;
    const vel = state.linear_velocity || { x: 0, y: 0, z: 0 };
    const av = frameRates(previousOrientation, state.orientation, state.angular_velocity, dt);
    previousOrientation = state.orientation;
    const pitchRate = av.x || 0;
    const rollRate = av.y || 0;
    const speedXY = Math.hypot(vel.x || 0, vel.y || 0);
    const agl = opts.groundAlt ? opts.groundAlt(state) :
      pos.z - groundHeightAt(pos.x, pos.y);
    const upZ = computeBodyUpZ(state.orientation);

    // --- 1. Split-S detection (half-roll to inverted → half-pitch pull-through with drop) ---
    if (!splitSArmed) {
      if (upZ < -0.45 && Math.abs(rollAccum) >= HALF_TURN && Math.abs(rollAccum) < FULL_TURN * 0.85 && agl >= 3.0) {
        splitSArmed = true;
        splitSTimeS = 0;
        splitSStartAlt = pos.z;
        splitSPitchAccum = 0;
      }
    } else {
      splitSTimeS += dt;
      splitSPitchAccum += pitchRate * dt;
      if (splitSTimeS > SPLIT_S_WINDOW_S || agl < 0.4) {
        splitSArmed = false;
        splitSPitchAccum = 0;
      } else if (upZ > 0.45 && Math.abs(splitSPitchAccum) >= HALF_TURN && (splitSStartAlt - pos.z) >= SPLIT_S_MIN_DROP_M) {
        events.push(land('split_s', tSec));
        arc = null;
        diving = false;
        splitSArmed = false;
        splitSPitchAccum = 0;
        // Consume the half-roll + half-pitch so Split-S doesn't double-count as Roll/Flip.
        rollAccum = 0;
        pitchAccum = 0;
        rollCross = 0;
        pitchCross = 0;
      }
    }

    // --- 2. Full 360° Roll ---
    const r = stepFullTurn(rollAccum, rollCross, rollRate, pitchRate, dt);
    rollAccum = r.accum;
    rollCross = r.cross;
    if (r.completed) {
      splitSArmed = false;
      pitchCross = 0;
      events.push(land('roll', tSec));
    }

    // --- 3. Full 360° Power Loop vs Flip ---
    // A flat flip at speed is still a flip. Look for an ascending arc,
    // inversion and descent within this turn, even if exit speed is low.
    const p = stepFullTurn(pitchAccum, pitchCross, pitchRate, rollRate, dt);
    if (p.restarted) arc = null;
    if (!arc && Math.abs(pitchRate) >= 0.6) {
      arc = { start: pos.z, peak: pos.z, speed: 0, inverted: false };
    }
    if (arc) {
      arc.peak = Math.max(arc.peak, pos.z);
      arc.speed = Math.max(arc.speed, speedXY);
      arc.inverted ||= upZ < -0.5;
    }
    pitchAccum = p.accum;
    pitchCross = p.cross;
    if (p.completed) {
      rollCross = 0;
      const loop = arc?.inverted && arc.speed >= POWER_LOOP_MIN_SPEED &&
        arc.peak - arc.start >= LOOP_RISE_M && arc.peak - pos.z >= LOOP_RETURN_M;
      events.push(land(loop ? 'power_loop' : 'flip', tSec));
      arc = null;
    } else if (Math.abs(pitchAccum) < 0.1 && Math.abs(pitchRate) < 0.6) {
      arc = null;
    }

    // --- 4. Dive Drop (steep fast descent + clean pull-out) ---
    if (!diving && (vel.z || 0) <= DIVE_ENTER_VZ) {
      diving = true;
      diveStartAlt = pos.z;
    } else if (diving) {
      const dropped = diveStartAlt - pos.z;
      if (agl < 0.4) {
        diving = false;
      } else if ((vel.z || 0) >= DIVE_RECOVER_VZ) {
        if (dropped >= DIVE_MIN_DROP_M) events.push(land('dive_drop', tSec));
        diving = false;
      }
    }

    // --- 5. Inverted Hang (sustained upside-down hangtime while airborne) ---
    if (upZ <= INVERTED_UP_Z && agl >= INVERTED_MIN_ALT_M) {
      invertedTime += dt;
      if (invertedTime >= INVERTED_MIN_TIME_S && !invertedScored) {
        events.push(land('inverted_hang', tSec));
        invertedScored = true;
      }
    } else {
      invertedTime = 0;
      if (upZ > -0.25) invertedScored = false;
    }

    // One score per sustained pass. Clear the surface briefly to rearm.
    // Vertical freefall alone is not a low pass.
    const moving = speedXY >= PROX_MIN_SPEED && agl >= PROX_MIN_ALT_M;
    const near = moving && (agl <= PROX_MAX_GROUND_M || nearestObstacleDist(pos) <= PROX_MAX_OBSTACLE_M);
    if (near) {
      clearTime = 0;
      proximityTime += dt;
      if (proximityTime >= PROX_MIN_TIME_S && !skimScored) {
        events.push(land('proximity_skim', tSec));
        skimScored = true;
      }
    } else {
      clearTime += dt;
      proximityTime = 0;
      if (clearTime >= 0.3) skimScored = false;
    }

    return events;
  }

  function reset() {
    clearMotionState();
    score = 0;
    combo = 0;
    bestCombo = 0;
    lastTrickT = -Infinity;
    lastTrick = null;
    for (const key of Object.keys(counts)) counts[key] = 0;
  }

  function getState(nowMs = 0) {
    const tSec = nowMs / 1000;
    const activeCombo = (combo > 0 && (tSec - lastTrickT) <= COMBO_WINDOW_S) ? combo : 0;
    const activeCallout = (lastTrick && (tSec - lastTrick.t) <= CALLOUT_DURATION_S) ? lastTrick : null;
    return {
      score: Math.round(score),
      combo: activeCombo,
      multiplier: multiplierFor(activeCombo),
      bestCombo,
      comboRemaining: activeCombo ? Math.max(0, 1 - (tSec - lastTrickT) / COMBO_WINDOW_S) : 0,
      counts: { ...counts },
      lastTrick: activeCallout,
      proximityProgress: Math.min(1, proximityTime / PROX_MIN_TIME_S),
    };
  }

  function getRunSummary() {
    return { score, counts: { ...counts }, bestCombo, totalTricks: Object.values(counts).reduce((a, b) => a + b, 0) };
  }

  return {
    update, reset, getState, getRunSummary,
    getScore: () => score,
    getCombo: () => combo,
    getMultiplier: () => multiplierFor(combo),
    getProximityProgress: () => Math.min(1, proximityTime / PROX_MIN_TIME_S),
    getTrickCounts: () => ({ ...counts }),
  };
}
