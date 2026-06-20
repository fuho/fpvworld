// Race / lap-timing engine. Pure logic: no DOM, no wasm — fed gate transforms
// once and the drone's world position each frame, it derives sequential gate
// passes (no gate-pass event exists on the Rust side) and keeps current / last
// / best lap times with per-gate splits. The HUD (race-hud.js) and best-lap
// persistence (course-store.js) wrap this; the unit tests drive it directly.
//
// Frame: physics frame — x east, y north, z up (matches rust/src/world.rs).
// A gate is a torus; with yaw_rad = 0 its opening faces +y, so the gate's
// axis (the direction you fly through) is the unit vector
//   n = (sin(yaw), cos(yaw), 0)
// and the gate plane is the disk of radius `radius_m` about `center` with
// normal n. A pass = the segment between last frame's position and this
// frame's crosses that plane while landing inside the ring.
//
// GATE TYPES (see gate-types.js + docs/research/race-design.md §3): a gate is
// one of two scoring archetypes. FLY-THROUGH gates (square/round/shaped/finish)
// score by the plane-crossing-inside-the-ring test above. TURN MARKERS (flag /
// pylon, gate.type 'flag'|'pylon') have NO opening: they score by passing on the
// CORRECT SIDE — the same forward plane crossing, but instead of an in-ring
// radial test we check the drone passed on the marker's required `side`
// (left|right). Wrong side = no credit (the gate isn't advanced).

import { isTurnMarker, normalizeSide, leftVector, gateNormal } from './gate-types.js';

/// How far past the major radius still counts as flying "through" the ring,
/// as a fraction of radius_m. Real gates have a tube; clipping the edge is a
/// pass, not a miss.
const RING_SLACK = 0.15;

/// How close to the marker (in the marker plane, metres) the drone must pass
/// for a turn-marker crossing to count as "rounding" it. A flag defines a turn,
/// so a pass on the correct side anywhere within this lateral distance scores;
/// passing miles away on the right side is not rounding the marker. Generous by
/// design (a turn marker is a soft constraint, not a tight ring).
const MARKER_PASS_RADIUS_M = 12;

/// Build the per-gate axis (flight-through direction) once from the gate's FULL
/// orientation — yaw and pitch (a banked / dive / launch gate tilts its plane).
/// Roll about the forward axis leaves the normal unchanged, so it isn't a factor
/// here (see gateNormal). A yaw-only legacy gate yields the old (sin,cos,0) axis.
function gateAxis(gate) {
  return gateNormal(gate);
}

/// Signed distance of a point from a gate's plane (positive on the +axis side).
function planeSignedDistance(gate, axis, p) {
  const c = gate.center;
  return (p[0] - c[0]) * axis[0] + (p[1] - c[1]) * axis[1] + (p[2] - c[2]) * axis[2];
}

/// A segment whose endpoints both sit within this distance (m) of the plane is
/// treated as gliding along it, not crossing — guards against float dust in the
/// yaw sin/cos and against a frame that merely grazes the plane.
const PLANE_EPS = 1e-6;

/// Did the segment prev->cur cross gate's plane in the FORWARD direction (from
/// the -axis side to the +axis side, i.e. flying the way the gate opening
/// faces), and land inside the ring (radius_m * (1 + RING_SLACK))?
///
/// Forward-only on purpose: on a closed course you fly the loop back to the
/// start, which re-crosses gate planes from behind — those must NOT count, or a
/// single-gate "finish line" (and any tight course) would double-trigger. The
/// gate's +axis is its opening direction (rust/src/world.rs), so "forward" is
/// the natural racing line.
function segmentCrossesGate(gate, axis, prev, cur) {
  const dPrev = planeSignedDistance(gate, axis, prev);
  const dCur = planeSignedDistance(gate, axis, cur);
  // Forward crossing: started behind the plane, ended in front of it.
  if (!(dPrev < -PLANE_EPS && dCur >= 0)) return false;

  // Parametric crossing point on the segment.
  const t = dPrev / (dPrev - dCur);
  if (t < 0 || t > 1) return false;
  const hit = [
    prev[0] + (cur[0] - prev[0]) * t,
    prev[1] + (cur[1] - prev[1]) * t,
    prev[2] + (cur[2] - prev[2]) * t,
  ];

  // Radial distance of the hit from the gate center, measured in the plane
  // (subtract the axial component so it's the in-disk radius).
  const rx = hit[0] - gate.center[0];
  const ry = hit[1] - gate.center[1];
  const rz = hit[2] - gate.center[2];
  const axial = rx * axis[0] + ry * axis[1] + rz * axis[2];
  const radialSq =
    rx * rx + ry * ry + rz * rz - axial * axial;
  const limit = gate.radius_m * (1 + RING_SLACK);
  return radialSq <= limit * limit;
}

/// Turn-marker scoring (flag / pylon). The marker has no opening; the pilot
/// must round it on the required `side` (left|right). We reuse the SAME forward
/// plane crossing as a fly-through gate (the plane perpendicular to the travel
/// heading at the marker), but instead of an in-ring radial test we check the
/// crossing point is (a) within MARKER_PASS_RADIUS_M of the marker in the plane
/// (the drone actually rounded it, not flew past in the next county) and
/// (b) on the correct side.
///
/// Returns one of:
///   { crossed:false }                     — segment didn't cross the plane forward
///   { crossed:true, correct:true  }       — rounded the marker on the right side
///   { crossed:true, correct:false }       — crossed on the WRONG side (a cut)
///
/// "Left" is the pilot's left for the travel heading: leftVector(yaw). A
/// gate.side of 'left' means the marker must be on the pilot's RIGHT, i.e. the
/// drone passes to the marker's LEFT → positive projection on leftVector.
function segmentRoundsMarker(gate, axis, prev, cur) {
  const dPrev = planeSignedDistance(gate, axis, prev);
  const dCur = planeSignedDistance(gate, axis, cur);
  if (!(dPrev < -PLANE_EPS && dCur >= 0)) return { crossed: false };

  const t = dPrev / (dPrev - dCur);
  if (t < 0 || t > 1) return { crossed: false };
  const hit = [
    prev[0] + (cur[0] - prev[0]) * t,
    prev[1] + (cur[1] - prev[1]) * t,
    prev[2] + (cur[2] - prev[2]) * t,
  ];

  // Lateral (in-plane) offset of the hit from the marker center.
  const rx = hit[0] - gate.center[0];
  const ry = hit[1] - gate.center[1];
  const rz = hit[2] - gate.center[2];
  const axial = rx * axis[0] + ry * axis[1] + rz * axis[2];
  const lateralSq = rx * rx + ry * ry + rz * rz - axial * axial;
  if (lateralSq > MARKER_PASS_RADIUS_M * MARKER_PASS_RADIUS_M) {
    return { crossed: false }; // flew past way too far away to count as rounding it
  }

  // Which side did the drone pass on? Project the offset onto the pilot's left.
  const left = leftVector(gate.yaw_rad);
  const lateral = rx * left[0] + ry * left[1] + rz * left[2];
  // side 'left'  ⇒ marker must be to the pilot's left  ⇒ drone passes RIGHT ⇒ lateral < 0
  // side 'right' ⇒ marker must be to the pilot's right ⇒ drone passes LEFT  ⇒ lateral > 0
  const side = normalizeSide(gate.side);
  const correct = side === 'left' ? lateral < 0 : lateral > 0;
  return { crossed: true, correct };
}

/// Tracks a course run: gates in sequence, lap timer, per-gate splits, and
/// current / last / best lap. Time is supplied by the caller (seconds) so the
/// engine stays pure and testable; in the app it's performance.now()/1000.
export class RaceTracker {
  /// gates: array of { center:[x,y,z], yaw_rad, radius_m, tube_radius_m }.
  /// bestLapMs: previously-persisted best (ms) or null.
  constructor(gates = [], bestLapMs = null) {
    this.setGates(gates);
    this.bestLapMs = (typeof bestLapMs === 'number' && bestLapMs > 0) ? bestLapMs : null;
  }

  setGates(gates) {
    this.gates = Array.isArray(gates) ? gates : [];
    this._axes = this.gates.map(gateAxis);
    this.reset();
  }

  /// Wipe the live run (best lap is kept — it's the standing record). Call on
  /// the raceReset key or whenever the drone respawns.
  reset() {
    this.nextGate = 0;            // index of the gate we're chasing
    this.lapStartMs = null;       // ms timestamp the current lap began
    this.splits = [];             // per-gate cumulative ms for the current lap
    this.lastLapMs = null;        // total ms of the most recent completed lap
    this.lastSplits = [];         // per-gate splits of that lap
    this.lapCount = 0;            // completed laps this session
    this._prevPos = null;         // last frame's position (for segment test)
    this.dnfReason = null;        // non-null string when the run is invalid
  }

  get gateCount() {
    return this.gates.length;
  }

  /// True once the first gate is hit and the lap clock is running.
  get running() {
    return this.lapStartMs !== null;
  }

  /// True when the run has been marked invalid by a DNF event.
  get isDnf() {
    return this.dnfReason !== null;
  }

  /// Mark the current run as a DNF (e.g. crash while a lap is live).
  /// Stops the lap clock; preserves lapCount / bestLapMs / lastLapMs.
  /// Returns { reason }.
  dnf() {
    this.dnfReason = 'DNF — crashed';
    this.lapStartMs = null;
    return { reason: this.dnfReason };
  }

  /// Live elapsed time of the in-progress lap in ms (0 if not running).
  currentLapMs(nowMs) {
    return this.running ? Math.max(0, nowMs - this.lapStartMs) : 0;
  }

  /// Feed one frame. pos is [x,y,z] in the physics frame, nowMs a monotonic
  /// millisecond clock. Returns an event describing what happened this frame:
  ///   { passedGate: index|null, lapCompleted: bool, lapMs: number|null,
  ///     isBest: bool, wrongSide: bool, missedGates: number }
  /// `wrongSide` is true only when the chased gate is a TURN MARKER and the
  /// drone crossed it on the wrong side (a cut) — no progress is made, but the
  /// caller can flash a "wrong side!" cue. A fly-through gate never sets it.
  /// `missedGates` is nonzero only in '+5s' mode when the pilot crosses the
  /// finish line while intermediate gates are still outstanding; the caller
  /// should apply MISSED_GATE_PENALTY_MS × missedGates.
  ///
  /// @param {string} [ruleset] — 'strict' (default) or '+5s'. When '+5s', a
  ///   finish-gate crossing while gates are outstanding auto-advances the lap
  ///   and sets `event.missedGates` with the skipped count.
  update(pos, nowMs, ruleset) {
    const event = { passedGate: null, lapCompleted: false, lapMs: null, isBest: false, wrongSide: false, missedGates: 0 };
    if (this.isDnf) return event; // no gate scoring after DNF
    if (this.gateCount === 0) return event;

    const prev = this._prevPos;
    this._prevPos = pos;
    if (!prev) return event; // need two frames to form a segment

    // +5s ruleset: if the pilot is mid-lap with outstanding gates and crosses
    // the finish gate, advance nextGate to the finish so the standard crossing
    // loop credits the lap. The skipped gate count is returned in event.missedGates
    // so main.js can call applyMissedGatePenalty.
    if (ruleset === '+5s' && this.lapStartMs !== null) {
      const lastGate = this.gateCount - 1;
      if (this.nextGate < lastGate) {
        const finishAxis = this._axes[lastGate];
        const finishGate = this.gates[lastGate];
        if (segmentCrossesGate(finishGate, finishAxis, prev, pos)) {
          event.missedGates = lastGate - this.nextGate;
          this.nextGate = lastGate;
        }
      }
    }

    // One tick's segment can cross several gate planes in sequence — a lag
    // spike, a fast pass through closely-spaced gates, or a respawn/teleport.
    // Credit every gate the segment crosses, in order, otherwise the lap
    // silently stalls forever (only `nextGate` was ever re-tested, and once
    // `_prevPos` is past gate N+1 its forward-crossing test can never fire
    // again). Bound the work to one lap (`gateCount` credits) so a single-gate
    // course or a course-spanning teleport can't double-credit / loop.
    let credits = 0;
    while (credits < this.gateCount) {
      const gate = this.gates[this.nextGate];
      const axis = this._axes[this.nextGate];

      if (isTurnMarker(gate)) {
        // Turn marker: round it on the correct side to advance. Wrong side =
        // a cut: surface it but make no progress (the marker stays chased).
        const r = segmentRoundsMarker(gate, axis, prev, pos);
        if (!r.crossed) break;
        if (!r.correct) { event.wrongSide = true; break; }
      } else if (!segmentCrossesGate(gate, axis, prev, pos)) {
        break;
      }

      // Hit (or correctly rounded) the gate we were chasing.
      const passed = this.nextGate;
      event.passedGate = passed;
      credits += 1;

      if (passed === 0 && this.lapStartMs === null) {
        // First gate of a fresh lap starts the clock; no split recorded for the
        // start line itself.
        this.lapStartMs = nowMs;
        this.splits = [];
        this.nextGate = this.gateCount > 1 ? 1 : 0;
        // Single-gate course: gate 0 is also the finish line — one plane
        // crossing is one lap-start, never re-credit it within this tick.
        if (this.gateCount === 1) break;
        continue;
      }

      if (this.lapStartMs === null) {
        // Crossed a non-start gate before ever starting a lap (e.g. drifting
        // backwards through gate 0's plane). Ignore until gate 0 starts a lap.
        break;
      }

      // Record the cumulative split at this gate.
      this.splits.push(nowMs - this.lapStartMs);

      const lastGate = this.gateCount - 1;
      if (passed === lastGate) {
        // Lap complete — last gate is the finish line.
        const lapMs = nowMs - this.lapStartMs;
        this.lastLapMs = lapMs;
        this.lastSplits = this.splits.slice();
        this.lapCount += 1;
        event.lapCompleted = true;
        event.lapMs = lapMs;

        if (this.bestLapMs === null || lapMs < this.bestLapMs) {
          this.bestLapMs = lapMs;
          event.isBest = true;
        }

        // Immediately roll into the next lap: crossing the finish is also
        // crossing the start (gate 0 is implicitly the same line on a closed
        // course). Restart the clock and chase gate 1.
        this.lapStartMs = nowMs;
        this.splits = [];
        this.nextGate = this.gateCount > 1 ? 1 : 0;
        // A finish back to gate 1 won't re-cross the same planes legitimately;
        // the `credits < gateCount` bound still caps a teleport spanning a lap.
      } else {
        this.nextGate = passed + 1;
      }
    }
    return event;
  }

  /// Return the spawn pose for a "rewind to last gate" respawn WITHOUT mutating
  /// any tracker state (nextGate, lapStartMs, splits, etc. are all preserved).
  ///
  /// The pose positions the drone just BEFORE the last passed gate (BACK_M metres
  /// behind its plane on the approach side) with a yaw angle that faces the center
  /// of the NEXT gate to chase.  Returns null when:
  ///   - no gates are loaded, OR
  ///   - the lap hasn't started yet (no gate has been passed, nextGate === 0 and
  ///     lapStartMs is null), meaning there is no "last passed gate" to rewind to.
  ///
  /// When on the very first gate of a running lap (nextGate === 1), the last
  /// passed gate is gate 0 (the start line); the method returns a pose behind it
  /// facing gate 1, giving the pilot the chance to re-run the opening section.
  ///
  /// Return shape: { position: [x, y, z], yaw_rad: number }
  /// The caller (main.js) is responsible for Z-clamping to the terrain/water
  /// surface and for zeroing the drone's velocity.
  rewindTarget(BACK_M = 6) {
    if (this.gateCount === 0) return null;
    // No gate has been passed yet — nothing to rewind to.
    if (this.nextGate === 0 && this.lapStartMs === null) return null;
    // Determine which gate was last passed.  nextGate advances AFTER a pass, so
    // "last passed" is nextGate − 1 (wrapping for safety, but normal play should
    // never underflow past 0 when lapStartMs is non-null).
    const lastPassedIdx = Math.max(0, this.nextGate - 1);
    const lastGate = this.gates[lastPassedIdx];
    if (!lastGate || !lastGate.center) return null;

    // Approach axis for the last passed gate: the direction you fly THROUGH it.
    const axis = this._axes[lastPassedIdx];
    // Spawn BACK_M behind the gate plane on the approach side (−axis direction).
    const cx = lastGate.center[0];
    const cy = lastGate.center[1];
    const cz = lastGate.center[2];
    const spawnX = cx - axis[0] * BACK_M;
    const spawnY = cy - axis[1] * BACK_M;
    // Z: use the gate's center height so the drone spawns at gate altitude;
    // the caller (main.js) clamps this to max(terrain, water) + margin.
    const spawnZ = cz;

    // Compute yaw toward the NEXT gate center.  nextGate is already the gate
    // being chased; if we're on the last gate of the course (e.g. the finish
    // was just crossed and nextGate rolled back to 1) point toward gate 0/1.
    const nextIdx = this.nextGate % this.gateCount;
    const nextGate = this.gates[nextIdx];
    let yaw_rad = lastGate.yaw_rad || 0; // fallback: face the same way the gate does
    if (nextGate && nextGate.center) {
      const dx = nextGate.center[0] - spawnX;
      const dy = nextGate.center[1] - spawnY;
      // In the physics frame, body +Y is "forward" with yaw = 0.
      // yaw_rad = atan2(dx, dy) gives the bearing so that (sin(yaw), cos(yaw)) = (dx, dy).
      yaw_rad = Math.atan2(dx, dy);
    }

    return { position: [spawnX, spawnY, spawnZ], yaw_rad };
  }

  /// Advance nextGate to the last gate, returning the number of skipped gates.
  /// Used by the +5s ruleset: when the pilot crosses the finish plane while
  /// intermediate gates are outstanding, call this first so the tracker credits
  /// the finish crossing normally. Returns 0 when the tracker is not mid-lap,
  /// the next gate IS already the last gate, or there are no gates.
  advanceToFinish() {
    const lastGate = this.gateCount - 1;
    if (this.gateCount === 0) return 0;
    if (this.lapStartMs === null) return 0; // lap hasn't started
    if (this.nextGate >= lastGate) return 0; // already at or past the finish
    const skipped = lastGate - this.nextGate;
    this.nextGate = lastGate;
    return skipped;
  }

  /// Snapshot for the HUD. nowMs drives the live lap clock.
  snapshot(nowMs) {
    return {
      gateCount: this.gateCount,
      nextGate: this.nextGate,
      running: this.running,
      currentMs: this.currentLapMs(nowMs),
      lastLapMs: this.lastLapMs,
      bestLapMs: this.bestLapMs,
      lapCount: this.lapCount,
      splits: this.splits.slice(),
      lastSplits: this.lastSplits.slice(),
      isDnf: this.isDnf,
      dnfReason: this.dnfReason,
    };
  }
}

/// Format milliseconds as M:SS.mmm (or SS.mmm under a minute). Pure helper,
/// shared by the HUD and exercised by tests.
export function formatLapTime(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--:--';
  const totalMs = Math.max(0, Math.round(ms));
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  const ss = String(seconds).padStart(2, '0');
  const mmm = String(millis).padStart(3, '0');
  return minutes > 0 ? `${minutes}:${ss}.${mmm}` : `${seconds}.${mmm}`;
}

// Exposed for unit tests; not part of the app-facing surface.
export const _internal = {
  gateAxis, planeSignedDistance, segmentCrossesGate, segmentRoundsMarker,
  RING_SLACK, MARKER_PASS_RADIUS_M,
};
