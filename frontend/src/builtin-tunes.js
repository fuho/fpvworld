// Built-in tune presets derived from a drone's shipped FC config.
//
// builtinTunes(fc) returns three named tunes: Default, Sport, and Cruise.
// These are computed from the drone's shipped (stock) fc rather than from the
// live/edited config, so they always represent the drone's known-good baseline
// and its sensible derivatives — not a user's accidental mid-session edits.
//
// The tunes have the same shape as tune-store's makeTune():
//   { name, rates, pid }
// so they drop in wherever a user tune is accepted.

// Betaflight-parity clamp ranges.
const P_MIN = 10, P_MAX = 150;
const I_MIN = 0,  I_MAX = 250;
const D_MIN = 0,  D_MAX = 80;
const FF_MIN = 0, FF_MAX = 1500;
const RC_RATE_MIN = 0, RC_RATE_MAX = 255;
const RC_EXPO_MIN = 0, RC_EXPO_MAX = 100;
const SUPER_RATE_MIN = 0, SUPER_RATE_MAX = 255;

const AXES = ['roll', 'pitch', 'yaw'];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// Round to one decimal place (matches BF configurator display precision).
function r1(v) {
  return Math.round(v * 10) / 10;
}

function derivePid(srcPid, pMul, iMul, dMul) {
  const out = {};
  for (const axis of AXES) {
    const s = srcPid[axis];
    out[axis] = {
      p:  r1(clamp(s.p  * pMul, P_MIN,  P_MAX)),
      i:  r1(clamp(s.i  * iMul, I_MIN,  I_MAX)),
      d:  r1(clamp(s.d  * dMul, D_MIN,  D_MAX)),
      ff: r1(clamp(s.ff,         FF_MIN, FF_MAX)),
    };
  }
  return out;
}

function deriveRates(srcRates, superRateDelta, rcExpoDelta) {
  const out = {};
  for (const axis of AXES) {
    const s = srcRates[axis];
    out[axis] = {
      curve:      s.curve,
      rc_rate:    Math.round(clamp(s.rc_rate, RC_RATE_MIN, RC_RATE_MAX)),
      rc_expo:    Math.round(clamp(s.rc_expo + rcExpoDelta, RC_EXPO_MIN, RC_EXPO_MAX)),
      super_rate: Math.round(clamp(s.super_rate + superRateDelta, SUPER_RATE_MIN, SUPER_RATE_MAX)),
    };
    // Preserve any extra rate fields (quick_rates_rc_expo, etc.) without changing them.
    for (const [k, v] of Object.entries(s)) {
      if (!(k in out[axis])) out[axis][k] = v;
    }
  }
  return out;
}

/**
 * Derive three built-in tunes from a drone's shipped FC config.
 *
 * @param {object} fc  The flight-controller config:
 *   { rates: {roll,pitch,yaw: {curve,rc_rate,rc_expo,super_rate}},
 *     pid:   {roll,pitch,yaw: {p,i,d,ff}} }
 * @returns {Array<{name:string, rates:object, pid:object}>}  Three tunes.
 */
export function builtinTunes(fc) {
  if (!fc || !fc.rates || !fc.pid) return [];

  // Default — exact clone of the shipped config.
  const defaultTune = {
    name: '★ Default',
    rates: structuredClone(fc.rates),
    pid:   structuredClone(fc.pid),
  };

  // Sport — sharper feel: higher PIDs, more stick rate, less expo.
  const sportTune = {
    name: '★ Sport',
    rates: deriveRates(fc.rates, +8, -5),
    pid:   derivePid(fc.pid, 1.15, 1.10, 1.05),
  };

  // Cruise — softer feel: lower PIDs, less stick rate, more expo.
  const cruiseTune = {
    name: '★ Cruise',
    rates: deriveRates(fc.rates, -10, +10),
    pid:   derivePid(fc.pid, 0.85, 0.95, 0.90),
  };

  return [defaultTune, sportTune, cruiseTune];
}

// Sentinel value that marks a built-in tune option in the dropdown.
// The dropdown stores value="builtin:0", "builtin:1", "builtin:2".
export const BUILTIN_PREFIX = 'builtin:';

export function isBuiltinValue(val) {
  return typeof val === 'string' && val.startsWith(BUILTIN_PREFIX);
}

export function builtinIndex(val) {
  return parseInt(val.slice(BUILTIN_PREFIX.length), 10);
}
