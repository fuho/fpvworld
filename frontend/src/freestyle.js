// freestyle.js — Telemetry-driven FPV Freestyle Flow & Trick Detector for Free Flight.
//
// Pure maneuver & proximity detection engine + unobtrusive toggleable HUD pill.
// Stays quiet during active races, training drills, and timed Trickline runs so
// the race HUD remains completely uncluttered.
//
// Recognised maneuvers (all detected from real physics telemetry — body angular
// rates, orientation quaternion, velocity, altitude AGL, and world colliders):
//   - power_loop     360° pitch loop while carrying forward airspeed
//   - roll           360° roll rotation
//   - flip           360° pitch rotation at low forward speed
//   - split_s        ~180° roll to inverted + ~180° pitch pull-through with drop
//   - dive_drop      steep high-speed descent cleanly recovered to level flight
//   - inverted_hang  sustained inverted flight (body-up Z < -0.5) while airborne
//   - proximity_skim sustained fast skim within close range of ground/obstacles

export const FLOW_TRICKS = {
  power_loop:     { label: 'POWER LOOP',     points: 220, accent: '#5eead4' },
  roll:           { label: 'ROLL',           points: 120, accent: '#7dd3fc' },
  flip:           { label: 'FLIP',           points: 150, accent: '#a78bfa' },
  split_s:        { label: 'SPLIT-S',        points: 260, accent: '#fbbf24' },
  dive_drop:      { label: 'DIVE DROP',      points: 160, accent: '#fb923c' },
  inverted_hang:  { label: 'INVERTED HANG',  points: 180, accent: '#f472b6' },
  proximity_skim: { label: 'PROXIMITY SKIM', points: 140, accent: '#34d399' },
};

const FULL_TURN = Math.PI * 2;
const HALF_TURN = Math.PI * 0.78;        // ~140° threshold for Split-S half-roll / half-pitch
const CROSS_AXIS_LIMIT = 0.62 * FULL_TURN;
const REVERSAL_RESET = 0.45 * FULL_TURN;
const POWER_LOOP_MIN_SPEED = 6.5;        // m/s horizontal speed to qualify as Power Loop vs Flip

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
const PROX_MIN_TIME_S = 0.85;            // seconds sustained proximity

const COMBO_WINDOW_S = 4.0;
const COMBO_MAX_MULT = 8;
const CALLOUT_DURATION_S = 2.6;

export const LS_KEY_FREESTYLE_FLOW = 'fpvsim.freestyleFlowEnabled';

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

/**
 * Compute approximate minimum clearance (in metres) from a physics-frame
 * point { x, y, z } to an array of world collider primitives (box, sphere,
 * cylinder, capsule). Returns Infinity when colliders are empty or beyond
 * maxSearchM. Pure & allocation-free in the hot loop.
 */
export function minDistanceToColliders(pos, colliders, maxSearchM = 10) {
  if (!pos || !Array.isArray(colliders) || colliders.length === 0) return Infinity;
  const px = pos.x ?? pos[0] ?? 0;
  const py = pos.y ?? pos[1] ?? 0;
  const pz = pos.z ?? pos[2] ?? 0;
  let best = maxSearchM;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c) continue;
    let d = Infinity;

    if (c.type === 'sphere' && c.center) {
      const dx = px - c.center[0];
      const dy = py - c.center[1];
      const dz = pz - c.center[2];
      const maxR = (c.radius || 0) + best;
      if (Math.abs(dx) > maxR || Math.abs(dy) > maxR || Math.abs(dz) > maxR) continue;
      d = Math.hypot(dx, dy, dz) - (c.radius || 0);
    } else if (c.type === 'box' && c.center && c.half) {
      const dx = px - c.center[0];
      const dy = py - c.center[1];
      const dz = pz - c.center[2];
      const hx = c.half[0] || 0, hy = c.half[1] || 0, hz = c.half[2] || 0;
      const bound = Math.max(hx, hy) * 1.42 + best;
      if (Math.abs(dx) > bound || Math.abs(dy) > bound || Math.abs(dz) > hz + best) continue;
      const yaw = c.yaw || 0;
      let lx = dx, ly = dy;
      if (yaw !== 0) {
        const cos = Math.cos(-yaw), sin = Math.sin(-yaw);
        lx = dx * cos - dy * sin;
        ly = dx * sin + dy * cos;
      }
      const qx = Math.max(Math.abs(lx) - hx, 0);
      const qy = Math.max(Math.abs(ly) - hy, 0);
      const qz = Math.max(Math.abs(dz) - hz, 0);
      d = Math.hypot(qx, qy, qz);
    } else if ((c.type === 'capsule' || c.type === 'cylinder') && c.a && c.b) {
      const ax = c.a[0], ay = c.a[1], az = c.a[2];
      const bx = c.b[0], by = c.b[1], bz = c.b[2];
      const r = c.radius || 0;
      const margin = r + best;
      if (px < Math.min(ax, bx) - margin || px > Math.max(ax, bx) + margin) continue;
      if (py < Math.min(ay, by) - margin || py > Math.max(ay, by) + margin) continue;
      if (pz < Math.min(az, bz) - margin || pz > Math.max(az, bz) + margin) continue;
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const abLen2 = abx * abx + aby * aby + abz * abz;
      let t = 0;
      if (abLen2 > 1e-8) {
        t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLen2;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t;
      d = Math.hypot(px - cx, py - cy, pz - cz) - r;
    }

    if (d < best) best = Math.max(0, d);
  }
  return best < maxSearchM ? best : Infinity;
}

/**
 * Pure gating helper: Freestyle Flow HUD is shown only when enabled and
 * NOT in a race, training drill, or timed Freestyle Trickline run.
 */
export function shouldShowFreestyleFlow({
  enabled = true,
  raceActive = false,
  trainingActive = false,
  tricklineActive = false,
} = {}) {
  return !!enabled && !raceActive && !trainingActive && !tricklineActive;
}

/**
 * Create a pure telemetry-driven FPV Freestyle Flow & Trick Detector.
 *
 * @param {object} [opts]
 *   @param {(x:number, y:number)=>number} [opts.groundHeightAt]
 *   @param {(pos:{x:number,y:number,z:number})=>number} [opts.nearestObstacleDist]
 */
export function createFreestyleFlowDetector(opts = {}) {
  const groundHeightAt = typeof opts.groundHeightAt === 'function' ? opts.groundHeightAt : (() => 0);
  const nearestObstacleDist = typeof opts.nearestObstacleDist === 'function' ? opts.nearestObstacleDist : (() => Infinity);

  let rollAccum = 0;
  let pitchAccum = 0;
  let rollCross = 0;
  let pitchCross = 0;
  let lastRollRate = 0;
  let lastPitchRate = 0;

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
  let invertedCooldown = 0;

  // Proximity Skim tracker
  let proximityTime = 0;

  // Flow & combo state
  let score = 0;
  let combo = 0;
  let bestCombo = 0;
  let lastTrickT = -Infinity;
  let lastTrick = null;
  const counts = {};
  for (const key of Object.keys(FLOW_TRICKS)) counts[key] = 0;

  function multiplierFor(chain) {
    return Math.min(Math.max(1, chain), COMBO_MAX_MULT);
  }

  function land(type, tSec) {
    const def = FLOW_TRICKS[type];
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
    lastRollRate = 0;
    lastPitchRate = 0;
    splitSArmed = false;
    splitSTimeS = 0;
    splitSPitchAccum = 0;
    diving = false;
    invertedTime = 0;
    invertedCooldown = 0;
    proximityTime = 0;
  }

  function stepFullTurn(accum, cross, lastRate, rate, otherRate, dt) {
    if (Math.sign(rate) !== 0 && Math.sign(lastRate) !== 0 &&
        Math.sign(rate) !== Math.sign(lastRate) && Math.abs(accum) > REVERSAL_RESET) {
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
    if (Math.abs(accum) >= FULL_TURN && cross <= CROSS_AXIS_LIMIT) {
      completed = true;
      accum -= Math.sign(accum) * FULL_TURN;
      cross = 0;
    }
    return { accum, cross, completed };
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

    if (state.crashed || state.armed === false) {
      clearMotionState();
      if (state.crashed) combo = 0;
      return events;
    }

    const pos = state.position;
    const vel = state.linear_velocity || { x: 0, y: 0, z: 0 };
    const av = state.angular_velocity;
    const pitchRate = av.x || 0;
    const rollRate = av.y || 0;
    const speedXY = Math.hypot(vel.x || 0, vel.y || 0);
    const speed3D = Math.hypot(vel.x || 0, vel.y || 0, vel.z || 0);
    const groundZ = groundHeightAt(pos.x || 0, pos.y || 0);
    const agl = (pos.z || 0) - groundZ;
    const upZ = computeBodyUpZ(state.orientation);

    // --- 1. Split-S detection (half-roll to inverted → half-pitch pull-through with drop) ---
    if (!splitSArmed) {
      if (upZ < -0.45 && Math.abs(rollAccum) >= HALF_TURN && Math.abs(rollAccum) < FULL_TURN * 0.85 && agl >= 3.0) {
        splitSArmed = true;
        splitSTimeS = 0;
        splitSStartAlt = agl;
        splitSPitchAccum = 0;
      }
    } else {
      splitSTimeS += dt;
      splitSPitchAccum += pitchRate * dt;
      if (splitSTimeS > SPLIT_S_WINDOW_S || agl < 0.4) {
        splitSArmed = false;
        splitSPitchAccum = 0;
      } else if (upZ > 0.45 && Math.abs(splitSPitchAccum) >= HALF_TURN && (splitSStartAlt - agl) >= SPLIT_S_MIN_DROP_M) {
        events.push(land('split_s', tSec));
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
    const r = stepFullTurn(rollAccum, rollCross, lastRollRate, rollRate, pitchRate, dt);
    rollAccum = r.accum;
    rollCross = r.cross;
    if (r.completed) {
      splitSArmed = false;
      pitchCross = 0;
      events.push(land('roll', tSec));
    }
    lastRollRate = rollRate;

    // --- 3. Full 360° Power Loop vs Flip ---
    const p = stepFullTurn(pitchAccum, pitchCross, lastPitchRate, pitchRate, rollRate, dt);
    pitchAccum = p.accum;
    pitchCross = p.cross;
    if (p.completed) {
      rollCross = 0;
      events.push(land(speedXY >= POWER_LOOP_MIN_SPEED ? 'power_loop' : 'flip', tSec));
    }
    lastPitchRate = pitchRate;

    // --- 4. Dive Drop (steep fast descent + clean pull-out) ---
    if (!diving && (vel.z || 0) <= DIVE_ENTER_VZ) {
      diving = true;
      diveStartAlt = agl;
    } else if (diving) {
      const dropped = diveStartAlt - agl;
      if ((vel.z || 0) >= DIVE_RECOVER_VZ) {
        if (dropped >= DIVE_MIN_DROP_M) events.push(land('dive_drop', tSec));
        diving = false;
      } else if (agl < 0.4) {
        diving = false;
      }
    }

    // --- 5. Inverted Hang (sustained upside-down hangtime while airborne) ---
    if (invertedCooldown > 0) invertedCooldown = Math.max(0, invertedCooldown - dt);
    if (upZ <= INVERTED_UP_Z && agl >= INVERTED_MIN_ALT_M && invertedCooldown <= 0) {
      invertedTime += dt;
      if (invertedTime >= INVERTED_MIN_TIME_S) {
        events.push(land('inverted_hang', tSec));
        invertedTime = 0;
        invertedCooldown = 0.6;
      }
    } else if (upZ > -0.25) {
      invertedTime = 0;
    }

    // --- 6. Obstacle / Ground Proximity Skim ---
    const obsDist = speed3D >= PROX_MIN_SPEED ? nearestObstacleDist(pos) : Infinity;
    const nearGround = agl >= PROX_MIN_ALT_M && agl <= PROX_MAX_GROUND_M;
    const nearObstacle = obsDist <= PROX_MAX_OBSTACLE_M && agl >= PROX_MIN_ALT_M;
    if (speed3D >= PROX_MIN_SPEED && (nearGround || nearObstacle)) {
      proximityTime += dt;
      if (proximityTime >= PROX_MIN_TIME_S) {
        events.push(land('proximity_skim', tSec));
        proximityTime = 0;
      }
    } else {
      proximityTime = Math.max(0, proximityTime - dt * 1.5);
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
      counts: { ...counts },
      lastTrick: activeCallout,
      proximityProgress: Math.min(1, proximityTime / PROX_MIN_TIME_S),
    };
  }

  return { update, reset, getState };
}

// ---------------------------------------------------------------------------
// Unobtrusive toggleable HUD pill (Free Flight only; hidden during races)
// ---------------------------------------------------------------------------

let _pillEl = null;
let _stylesInjected = false;
let _enabled = true;

function loadEnabledPref(storage) {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return true;
  try {
    const v = s.getItem(LS_KEY_FREESTYLE_FLOW);
    return v === null ? true : v !== '0';
  } catch {
    return true;
  }
}

function saveEnabledPref(val, storage) {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return;
  try { s.setItem(LS_KEY_FREESTYLE_FLOW, val ? '1' : '0'); } catch { /* quota */ }
}

export function isFreestyleFlowEnabled() {
  return _enabled;
}

export function setFreestyleFlowEnabled(val) {
  _enabled = !!val;
  saveEnabledPref(_enabled);
  if (!_enabled && _pillEl) _pillEl.style.display = 'none';
  return _enabled;
}

export function toggleFreestyleFlow() {
  return setFreestyleFlowEnabled(!_enabled);
}

function _injectFlowStyles() {
  if (_stylesInjected || typeof document === 'undefined') return;
  _stylesInjected = true;
  const style = document.createElement('style');
  style.id = 'freestyle-flow-styles';
  style.textContent = `
    #freestyle-flow-pill {
      position: fixed;
      top: 38px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 40;
      display: none;
      align-items: center;
      gap: 10px;
      padding: 5px 12px;
      background: rgba(15, 19, 26, 0.80);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(94, 234, 212, 0.28);
      border-radius: 999px;
      font-family: var(--ui-font-sans, system-ui, sans-serif);
      font-size: 11.5px;
      color: #e2e8f0;
      pointer-events: none;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      transition: opacity 0.18s ease, border-color 0.18s ease;
    }
    #freestyle-flow-pill .ff-trick {
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #5eead4;
    }
    #freestyle-flow-pill .ff-mult {
      font-family: var(--ui-font-mono, monospace);
      font-weight: 700;
      font-size: 11px;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(94, 234, 212, 0.16);
      color: #5eead4;
    }
    #freestyle-flow-pill .ff-score {
      font-family: var(--ui-font-mono, monospace);
      color: #cbd5e1;
      font-size: 11px;
    }
    #freestyle-flow-pill .ff-prox-track {
      width: 34px;
      height: 4px;
      border-radius: 2px;
      background: rgba(148, 163, 184, 0.22);
      overflow: hidden;
    }
    #freestyle-flow-pill .ff-prox-fill {
      height: 100%;
      width: 0%;
      background: #34d399;
      transition: width 0.08s linear;
    }
    body.hud-hidden #freestyle-flow-pill { display: none !important; }
  `;
  document.head.appendChild(style);
}

export function initFreestyleFlowHud() {
  _enabled = loadEnabledPref();
  if (typeof document === 'undefined' || _pillEl) return _pillEl;
  _injectFlowStyles();
  const el = document.createElement('div');
  el.id = 'freestyle-flow-pill';
  el.innerHTML = `
    <span class="ff-trick">FLOW</span>
    <span class="ff-mult">1×</span>
    <span class="ff-score">0 pts</span>
    <span class="ff-prox-track" title="Proximity flow"><span class="ff-prox-fill"></span></span>
  `;
  const container = document.getElementById('ui-overlay') || document.body;
  container.appendChild(el);
  _pillEl = el;
  return _pillEl;
}

export function updateFreestyleFlowHud(flowState, { visible = false } = {}) {
  if (!_pillEl) return;
  if (!visible || !_enabled || !flowState) {
    _pillEl.style.display = 'none';
    return;
  }
  const hasActivity = flowState.score > 0 || flowState.lastTrick || flowState.proximityProgress > 0.18;
  if (!hasActivity) {
    _pillEl.style.display = 'none';
    return;
  }
  _pillEl.style.display = 'flex';
  const trickEl = _pillEl.querySelector('.ff-trick');
  const multEl = _pillEl.querySelector('.ff-mult');
  const scoreEl = _pillEl.querySelector('.ff-score');
  const proxEl = _pillEl.querySelector('.ff-prox-fill');

  if (flowState.lastTrick) {
    trickEl.textContent = `${flowState.lastTrick.label} +${flowState.lastTrick.points}`;
    trickEl.style.color = flowState.lastTrick.accent || '#5eead4';
    _pillEl.style.borderColor = `${flowState.lastTrick.accent || '#5eead4'}66`;
  } else if (flowState.proximityProgress > 0.18) {
    trickEl.textContent = 'PROXIMITY';
    trickEl.style.color = '#34d399';
    _pillEl.style.borderColor = 'rgba(52, 211, 153, 0.45)';
  } else {
    trickEl.textContent = 'FLOW';
    trickEl.style.color = '#94a3b8';
    _pillEl.style.borderColor = 'rgba(148, 163, 184, 0.24)';
  }
  multEl.textContent = `${flowState.multiplier}×`;
  multEl.style.display = flowState.combo > 1 ? '' : 'none';
  scoreEl.textContent = `${flowState.score} pts`;
  proxEl.style.width = `${Math.round(flowState.proximityProgress * 100)}%`;
}
