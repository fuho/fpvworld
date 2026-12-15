// Race mode descriptors, countdown state machine, and HUD utilities. Pure
// logic: no DOM, no localStorage, no side effects. The game loop (ui.js /
// flight-actions.js) owns wiring to RaceTracker and course-store.
//
// Three modes:
//   TIME_TRIAL  — pilot flies as many laps as they like, ends manually.
//   N_LAPS      — ends once lapCount reaches the configured lap target.
//   GATE_RUSH   — single-pass: pilot clears every gate once; ends when the
//                 finish line is crossed (lapCount >= 1 && nextGate === 0).

/// Enum-style mode identifiers.
export const RaceMode = {
  TIME_TRIAL: 'time_trial',
  N_LAPS: 'n_laps',
  GATE_RUSH: 'gate_rush',
  ELIMINATION: 'elimination', // pace-pursuit: DNF if you fall behind the pace by ELIM_MARGIN_MS at any gate
};

// ---------------------------------------------------------------------------
// CountdownTimer
// ---------------------------------------------------------------------------

/// Countdown durations (ms).
const COUNTDOWN_DURATION_MS = 3000; // 3 → 1 display
const GO_DURATION_MS = 500;         // 'go' flash before 'racing'

/// Countdown state machine. Instantiate with the wall-clock ms at which the
/// countdown began, then call tick(nowMs) every frame before feeding the
/// RaceTracker. The game loop should block pilot input while phase !== 'racing'.
///
/// Phases:
///   'countdown' — 3..1 visible; remaining counts down from 3000 → 0.
///   'go'        — "GO!" flash; lasts GO_DURATION_MS.
///   'racing'    — open track; remaining is 0.
export class CountdownTimer {
  /// startMs: wall-clock milliseconds when the countdown began.
  constructor(startMs) {
    this.startMs = startMs;
    this._phase = 'countdown';
  }

  /// Advance the state machine. Returns { phase, remaining } where remaining
  /// is the countdown ms left in the 'countdown' phase (0 otherwise).
  tick(nowMs) {
    const elapsed = nowMs - this.startMs;
    if (elapsed < COUNTDOWN_DURATION_MS) {
      this._phase = 'countdown';
      return { phase: 'countdown', remaining: COUNTDOWN_DURATION_MS - elapsed };
    }
    if (elapsed < COUNTDOWN_DURATION_MS + GO_DURATION_MS) {
      this._phase = 'go';
      return { phase: 'go', remaining: 0 };
    }
    this._phase = 'racing';
    return { phase: 'racing', remaining: 0 };
  }

  get phase() { return this._phase; }
}

// ---------------------------------------------------------------------------
// createModeConfig
// ---------------------------------------------------------------------------

// Keep each race distance on its own leaderboard. Existing undifferentiated
// n_laps records hold a final lap time, so they cannot seed a full-heat PB.
export function leaderboardMode({ mode, laps }) {
  return mode === RaceMode.N_LAPS ? `${mode}-${laps}` : mode;
}

/// Build a mode config object. RaceTracker still owns all lap timing; this
/// config describes only the winning / stopping condition.
///
/// @param {string} mode  — one of RaceMode.*
/// @param {object} opts  — optional overrides:
///   opts.laps {number}  — lap target for N_LAPS (default 3)
/// @returns {{ mode, laps, gateRushTarget }}
export function createModeConfig(mode, opts = {}) {
  const laps = (mode === RaceMode.N_LAPS)
    ? (Number.isFinite(opts.laps) && opts.laps > 0 ? Math.round(opts.laps) : 3)
    : null;
  const gateRushTarget = mode === RaceMode.GATE_RUSH ? 1 : null;
  // ELIMINATION reuses single-pass semantics: one lap through all gates, finishes
  // when lapCount >= 1 (all gates cleared). The pace-based DNF check is separate,
  // handled in main.js via checkPursuitElimination (FEAT-5 pursuit elimination).
  const eliminationTarget = mode === RaceMode.ELIMINATION ? 1 : null;
  return { mode, laps, gateRushTarget, eliminationTarget };
}

// ---------------------------------------------------------------------------
// checkRaceFinish
// ---------------------------------------------------------------------------

/// Inspect a RaceTracker snapshot and decide whether the mode's finish
/// condition has been met.
///
/// @param {object} snap         — RaceTracker.snapshot(nowMs)
/// @param {object} modeConfig   — returned by createModeConfig()
/// @returns {null | { reason: string }}
///   null means still racing; an object means done (reason is a short label
///   suitable for a result banner).
export function checkRaceFinish(snap, modeConfig) {
  switch (modeConfig.mode) {
    case RaceMode.TIME_TRIAL:
      // Pilot decides when to stop; never auto-finishes.
      return null;

    case RaceMode.N_LAPS:
      if (snap.lapCount >= modeConfig.laps) {
        return { reason: `${modeConfig.laps} laps complete` };
      }
      return null;

    case RaceMode.GATE_RUSH:
      // One full pass through all gates = done. The tracker increments
      // `lapCount` the instant the final (finish) gate is crossed, so
      // `lapCount >= 1` is exactly "completed a full lap" and is the whole
      // condition. (The old extra `nextGate === 0` guard could never be true on
      // any multi-gate course: RaceTracker.update rolls `nextGate` to 1 — not
      // 0 — when it rearms after a finish, so GATE_RUSH never finished. The
      // unit test that "passed" used a hand-built snapshot {lapCount:1,
      // nextGate:0} the real tracker never produces — a false green.)
      if (snap.lapCount >= 1) {
        return { reason: 'gate rush complete' };
      }
      return null;

    case RaceMode.ELIMINATION:
      // Finish condition: pilot cleared all gates (lapCount >= 1) without being
      // eliminated. The pace-deficit DNF check fires separately in main.js via
      // checkPursuitElimination (FEAT-5 pursuit elimination hook) — it ends the
      // run before lapCount ever reaches 1 if the pilot falls behind pace.
      if (snap.lapCount >= 1) {
        return { reason: 'elimination complete — beat the pace!' };
      }
      return null;

    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// checkRaceDnf
// ---------------------------------------------------------------------------

/// Check whether a crash while the lap clock is live should result in a DNF.
///
/// @param {object}  snap     — RaceTracker.snapshot() (must have `running`)
/// @param {boolean} crashed  — true when the physics state reports a crash
/// @returns {null | { reason: string }}
///   null means no DNF; an object means the run is invalid.
export function checkRaceDnf(snap, crashed) {
  if (crashed && snap.running) {
    return { reason: 'DNF — crashed' };
  }
  return null;
}

// ---------------------------------------------------------------------------
// formatSplitDelta
// ---------------------------------------------------------------------------

/// Format a split delta (current lap split minus best lap split at the same
/// gate) for the HUD. Input is milliseconds; output is a signed string with
/// 3 decimal places.
///
/// Examples:  123  → '+0.123'
///           -456  → '-0.456'
///              0  → '±0.000'
export function formatSplitDelta(deltaMs) {
  if (!Number.isFinite(deltaMs)) return '±0.000';
  const s = deltaMs / 1000;
  const abs = Math.abs(s).toFixed(3);
  if (deltaMs === 0) return `±0.000`;
  return deltaMs > 0 ? `+${abs}` : `-${abs}`;
}

// ---------------------------------------------------------------------------
// computeSectors
// ---------------------------------------------------------------------------

/// Break a lap's cumulative split array into per-sector times and compare
/// each against the corresponding sector from bestSplits (or the previous
/// lap). Sector 0 is from the start line to gate 1 (currentSplits[0]);
/// sector i is currentSplits[i] − currentSplits[i-1].
///
/// @param {number[]} currentSplits  — cumulative ms at each gate this lap
/// @param {number[]|null} bestSplits — cumulative ms from the reference lap,
///                                    or null if no reference exists yet
/// @returns {{ sectorMs: number, deltaMs: number|null }[]}
export function computeSectors(currentSplits, bestSplits) {
  const hasBest = Array.isArray(bestSplits) && bestSplits.length > 0;
  return currentSplits.map((cumulMs, i) => {
    const sectorMs = i === 0 ? cumulMs : cumulMs - currentSplits[i - 1];
    let deltaMs = null;
    if (hasBest && i < bestSplits.length) {
      const bestSectorMs = i === 0 ? bestSplits[0] : bestSplits[i] - bestSplits[i - 1];
      deltaMs = sectorMs - bestSectorMs;
    }
    return { sectorMs, deltaMs };
  });
}
