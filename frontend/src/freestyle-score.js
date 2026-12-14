// freestyle-score.js — trick detector + combo scoring for Freestyle Trickline mode.
//
// The genre is half racing, half freestyle and the sim had no freestyle objective.
// This module turns the live flight state stream (attitude rates + altitude +
// airspeed) into recognised tricks, a combo multiplier, and a run score — the
// freestyle analogue of a lap time.
//
// DETECTION STRATEGY — gyro integration, not quaternion decomposition.
// Real FPV trick recognition (and this sim's own drill detectors) integrate the
// body angular RATES over time rather than reading absolute Euler angles, which
// avoids gimbal/wrap ambiguity. Body-frame angular_velocity axis mapping in this
// sim (confirmed from mixer.rs + the yaw_spin drill):
//   x = pitch rate (nose up/down)  → a full loop / flip is ±2π about x
//   y = roll rate  (roll left/right) → a full roll is ±2π about y
//   z = yaw rate   (vertical axis)
// Integrating the *signed* accumulated angle and requiring it to reach a full
// turn IN ONE DIRECTION (sign-consistent) is what separates an intentional roll
// from a chaotic tumble after a clip: a tumble reverses sign and never banks a
// clean ±360°.
//
// Tricks detected (>= 4 required by the backlog):
//   - roll       full 360° about the roll axis
//   - flip       full 360° about the pitch axis (power-loop / flip)
//   - dive       a steep, fast descent recovered to controlled flight (dive recovery)
//   - lowpass    sustained fast flight at low altitude (proximity / bando low pass)
//
// Pure logic, no DOM / Three.js. Feed it state each frame via update(); read
// landed tricks off the returned events and the running score off the instance.

// Trick catalogue — base points + display label. Tuning is iterative; these are
// drama-leaning per the "drama over subtlety" feel note.
export const TRICK_DEFS = {
  roll:      { label: 'ROLL',       points: 100 },
  flip:      { label: 'FLIP',       points: 150 },
  powerloop: { label: 'POWER LOOP', points: 200 },
  dive:      { label: 'DIVE',       points: 120 },
  lowpass:   { label: 'LOW PASS',   points: 80  },
};

// --- detector thresholds (tuned for "intentional, not a tumble") --------------

const FULL_TURN = 2 * Math.PI;            // one complete rotation (rad)
// Require the off-axis rotation to stay below this fraction of a turn while a
// roll/flip banks, so a flat spin or chaotic tumble doesn't read as a clean trick.
const CROSS_AXIS_LIMIT = 0.6 * FULL_TURN; // ~216° of the other axis = reject
// A reversal larger than this (rad) resets the accumulator — an intentional roll
// is monotonic; a bounce-back means the pilot wasn't completing the rotation.
const REVERSAL_RESET = 0.5 * FULL_TURN;

// Dive recovery: must descend fast, then level out without crashing.
const DIVE_ENTER_VZ = -8;   // m/s downward to start arming a dive (z up)
const DIVE_MIN_DROP = 6;    // metres lost during the dive to count
const DIVE_RECOVER_VZ = -2; // descent rate back above this = "recovered"

// Low pass: sustained fast flight close to the ground.
const LOWPASS_MAX_ALT = 3;    // metres AGL (position.z is altitude here)
const LOWPASS_MIN_SPEED = 8;  // m/s horizontal — a fly-by, not a hover
const LOWPASS_MIN_TIME = 0.8; // seconds sustained before it scores

// Combo: each trick within this window of the last extends the chain and bumps
// the multiplier. Let the chain breathe so a deliberate trickline links up.
const COMBO_WINDOW_S = 3.0;
const COMBO_MAX_MULT = 5;

const RAD = Math.PI / 180;

function speedXY(v) {
  return Math.hypot(v.x || 0, v.y || 0);
}

/**
 * Create a freestyle trick scorer.
 *
 * @param {object} [opts]
 *   @param {(angleRad:number)=>number} [opts.groundAlt] — optional override that
 *     maps a sample to altitude-above-ground; defaults to position.z (the sim's
 *     vertical axis), which is correct over the flat island spawn plane.
 * @returns scorer with { update, reset, getScore, getCombo, getMultiplier,
 *   getTrickCounts, getRunSummary }
 */
export function createFreestyleScorer(opts = {}) {
  const groundAlt = opts.groundAlt || ((s) => (s.position ? s.position.z : 0));

  // accumulated signed body-frame rotation since the last completed turn (rad)
  let rollAccum = 0;
  let pitchAccum = 0;
  // cross-axis travel banked while the current roll/flip is in progress
  let rollCrossAxis = 0;
  let pitchCrossAxis = 0;
  let lastRollRate = 0;
  let lastPitchRate = 0;

  // dive state machine
  let diving = false;
  let diveStartAlt = 0;

  // low-pass dwell timer
  let lowpassTime = 0;

  // scoring
  let score = 0;
  let combo = 0;            // current chain length
  let lastTrickT = -Infinity;
  const counts = { roll: 0, flip: 0, powerloop: 0, dive: 0, lowpass: 0 };

  function multiplierFor(chain) {
    // 1×, 2×, 3× … capped. chain=0/1 → 1×, chain=2 → 2×, etc.
    return Math.min(Math.max(1, chain), COMBO_MAX_MULT);
  }

  function getMultiplier() {
    return multiplierFor(combo);
  }

  // Register a landed trick: bumps combo if within the window, scores it with
  // the (post-bump) multiplier, returns the event for the caller to call out.
  function land(type, tSec) {
    const inWindow = tSec - lastTrickT <= COMBO_WINDOW_S;
    combo = inWindow ? combo + 1 : 1;
    lastTrickT = tSec;
    const mult = getMultiplier();
    const base = TRICK_DEFS[type].points;
    const points = base * mult;
    score += points;
    counts[type] += 1;
    return {
      type,
      label: TRICK_DEFS[type].label,
      points,
      multiplier: mult,
      combo,
      t: tSec,
    };
  }

  // Accumulate signed rotation about one axis; emit true when a full sign-
  // consistent turn completes (and the off-axis stayed bounded). Mutates via the
  // returned new state object to keep the two axes symmetric.
  function stepAxis(accum, cross, lastRate, rate, otherRate, dt) {
    // A hard reversal means the pilot bailed the rotation — reset the chain so a
    // bounce-back tumble can't accumulate to a full turn over time.
    if (Math.sign(rate) !== Math.sign(lastRate) && Math.abs(accum) > REVERSAL_RESET) {
      accum = 0;
      cross = 0;
    }
    accum += rate * dt;
    cross += Math.abs(otherRate) * dt;
    let completed = false;
    if (Math.abs(accum) >= FULL_TURN && cross <= CROSS_AXIS_LIMIT) {
      completed = true;
      // carry the remainder so a continuous multi-rotation banks each turn
      accum -= Math.sign(accum) * FULL_TURN;
      cross = 0;
    }
    return { accum, cross, completed };
  }

  /**
   * Feed one live frame.
   *
   * @param {object} state  drone state (position, orientation, linear/angular velocity, crashed)
   * @param {number} dt     seconds since last update
   * @param {number} nowMs  wall clock ms (for combo timing)
   * @returns {Array<object>} trick events that landed THIS frame (usually 0 or 1)
   */
  function update(state, dt, nowMs) {
    const events = [];
    if (!state || !state.angular_velocity || !state.position || dt <= 0) return events;
    // A crash voids any in-flight rotation and breaks the combo — you can't link
    // a trick through the dirt.
    if (state.crashed) {
      rollAccum = pitchAccum = rollCrossAxis = pitchCrossAxis = 0;
      diving = false;
      lowpassTime = 0;
      combo = 0;
      return events;
    }
    const tSec = nowMs / 1000;
    const av = state.angular_velocity;
    const vel = state.linear_velocity || { x: 0, y: 0, z: 0 };
    const rollRate = av.y;   // roll axis
    const pitchRate = av.x;  // pitch axis
    const alt = groundAlt(state);

    // --- rolls ---------------------------------------------------------------
    const r = stepAxis(rollAccum, rollCrossAxis, lastRollRate, rollRate, pitchRate, dt);
    rollAccum = r.accum; rollCrossAxis = r.cross;
    if (r.completed) events.push(land('roll', tSec));
    lastRollRate = rollRate;

    // --- flips / power loops -------------------------------------------------
    const p = stepAxis(pitchAccum, pitchCrossAxis, lastPitchRate, pitchRate, rollRate, dt);
    pitchAccum = p.accum; pitchCrossAxis = p.cross;
    if (p.completed) {
      // Forward-moving pitch loop = POWER LOOP; stationary pitch rotation = FLIP.
      events.push(land(speedXY(vel) >= 7.0 ? 'powerloop' : 'flip', tSec));
    }
    lastPitchRate = pitchRate;

    // --- dive recovery -------------------------------------------------------
    if (!diving && vel.z <= DIVE_ENTER_VZ) {
      diving = true;
      diveStartAlt = alt;
    } else if (diving) {
      const dropped = diveStartAlt - alt;
      if (vel.z >= DIVE_RECOVER_VZ) {
        // levelled out — score only if it was a committed dive (real drop)
        if (dropped >= DIVE_MIN_DROP) events.push(land('dive', tSec));
        diving = false;
      } else if (alt < 0.4) {
        // hit the ground before recovering — no trick, drop the dive.
        diving = false;
      }
    }

    // --- sustained low pass (proximity) --------------------------------------
    if (alt <= LOWPASS_MAX_ALT && alt > 0.4 && speedXY(vel) >= LOWPASS_MIN_SPEED) {
      lowpassTime += dt;
      if (lowpassTime >= LOWPASS_MIN_TIME) {
        events.push(land('lowpass', tSec));
        lowpassTime = 0; // re-arm; a long pass scores repeatedly
      }
    } else {
      lowpassTime = 0;
    }

    return events;
  }

  function reset() {
    rollAccum = pitchAccum = rollCrossAxis = pitchCrossAxis = 0;
    lastRollRate = lastPitchRate = 0;
    diving = false;
    diveStartAlt = 0;
    lowpassTime = 0;
    score = 0;
    combo = 0;
    lastTrickT = -Infinity;
    counts.roll = counts.flip = counts.powerloop = counts.dive = counts.lowpass = 0;
  }

  function getRunSummary() {
    return {
      score: Math.round(score),
      counts: { ...counts },
      totalTricks: counts.roll + counts.flip + counts.powerloop + counts.dive + counts.lowpass,
    };
  }

  return {
    update,
    reset,
    getScore: () => Math.round(score),
    getCombo: () => combo,
    getMultiplier,
    getProximityProgress: () => Math.min(1, lowpassTime / LOWPASS_MIN_TIME),
    getTrickCounts: () => ({ ...counts }),
    getRunSummary,
    // exposed for tests / tuning of detector thresholds without re-importing
    _consts: { FULL_TURN, COMBO_WINDOW_S, COMBO_MAX_MULT, RAD },
  };
}
