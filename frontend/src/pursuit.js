// pursuit.js — Elimination / pace-pursuit race mode logic.
// Pure logic: no DOM, no localStorage, no side effects.
//
// An elimination run ends as soon as the pilot falls behind the reference pace
// by more than ELIM_MARGIN_MS at any gate. The pace is sourced from the course
// PB's per-gate cumulative splits; when no PB exists, derivePace() synthesises
// an evenly-spaced target from the gate count so the mode is always playable.

/// Maximum allowed deficit (ms) behind the pace at any gate before elimination.
export const ELIM_MARGIN_MS = 2000;

// ---------------------------------------------------------------------------
// derivePace
// ---------------------------------------------------------------------------

/// Build a pace split array from an existing PB leaderboard entry, or synthesise
/// a flat-spread fallback target when no PB is available.
///
/// @param {object|null} pbEntry   — a leaderboard entry with `.splits` and `.lapMs`,
///                                  or null / an entry without splits.
/// @param {number}      gateCount — number of gates on the course (used for the
///                                  synthetic fallback when pbEntry has no splits).
/// @param {number}      [fallbackLapMs=60000] — target lap time (ms) for the
///                                  synthetic fallback pace.
/// @returns {number[]} — cumulative ms at each gate index (same structure as
///                       RaceTracker.snapshot().splits / lastSplits).
export function derivePace(pbEntry, gateCount, fallbackLapMs = 60000) {
  // Use PB splits if they exist and cover at least one gate.
  if (
    pbEntry &&
    Array.isArray(pbEntry.splits) &&
    pbEntry.splits.length > 0 &&
    pbEntry.splits.every(v => Number.isFinite(v) && v > 0)
  ) {
    return pbEntry.splits.slice();
  }

  // Fallback: spread the target lap time evenly across gates.
  const n = Number.isFinite(gateCount) && gateCount > 0 ? gateCount : 1;
  const interval = fallbackLapMs / n;
  return Array.from({ length: n }, (_, i) => Math.round(interval * (i + 1)));
}

// ---------------------------------------------------------------------------
// checkPursuitElimination
// ---------------------------------------------------------------------------

/// Check whether the pilot has fallen behind pace by more than ELIM_MARGIN_MS
/// at any gate they have already passed this lap.
///
/// Called once per gate-crossing event (after snap.splits grows by one element)
/// and also as a frame-level check if desired.
///
/// @param {object}   snap — RaceTracker.snapshot(nowMs):
///                          { splits: number[], nextGate: number,
///                            lapCount: number, running: boolean, isDnf: boolean }
/// @param {number[]} pace — cumulative ms reference, same indexing as snap.splits.
///                          Produced by derivePace(). Must be non-empty.
/// @param {object}   [opts]
/// @param {number}   [opts.marginMs=ELIM_MARGIN_MS] — override the default margin.
/// @returns {null | { reason: string }}
///   null  — pilot is within pace; still alive.
///   object — pilot eliminated; `reason` is a short banner string.
export function checkPursuitElimination(snap, pace, opts = {}) {
  // Only active while the lap clock is live and no prior DNF.
  if (!snap || !snap.running || snap.isDnf) return null;
  if (!Array.isArray(snap.splits) || snap.splits.length === 0) return null;
  if (!Array.isArray(pace) || pace.length === 0) return null;

  const margin = Number.isFinite(opts.marginMs) ? opts.marginMs : ELIM_MARGIN_MS;

  // Walk every gate the pilot has passed this lap and check against the pace.
  for (let i = 0; i < snap.splits.length; i++) {
    const pilotMs = snap.splits[i];
    const paceMs  = pace[i];

    // If the pace array is shorter than the current splits, no reference to
    // compare against — treat remaining gates as passing (safe).
    if (!Number.isFinite(paceMs)) continue;
    if (!Number.isFinite(pilotMs)) continue;

    const deficit = pilotMs - paceMs;
    if (deficit > margin) {
      return {
        reason: `Eliminated — fell behind pace at gate ${i + 1}`,
      };
    }
  }

  return null;
}
