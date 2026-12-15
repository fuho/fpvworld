// Race / lap-timing engine. Pure logic: no DOM, no wasm — fed gate transforms
// once and the drone's world position each frame, it derives sequential gate
// passes (no gate-pass event exists on the Rust side) and keeps current / last
// / best lap times with per-gate splits. The HUD (race-hud.js) and best-lap
// persistence (course-store.js) wrap this; the unit tests drive it directly.
//
// Frame: physics frame — x east, y north, z up (matches rust/src/world.rs).
// Test forward crossings of the actual aperture, or the required side of a flag.
import { MISSED_GATE_PENALTY_MS } from './race-start.js';
import { isTurnMarker, normalizeSide, leftVector, gateNormal, insideOpening } from './gate-types.js';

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
// Guide vertices are Float32. Allow rounding at a final vertex on the plane.
const PLANE_EPS = 1e-5;

/// Did the segment prev->cur cross gate's plane in the FORWARD direction (from
/// the -axis side to the +axis side, i.e. flying the way the gate opening
/// faces), and land in the clear opening?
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
  if (!(dPrev < -PLANE_EPS && dCur >= -PLANE_EPS)) return false;

  // Parametric crossing point on the segment.
  const t = Math.min(1, dPrev / (dPrev - dCur));
  if (t < 0 || t > 1) return false;
  const hit = [
    prev[0] + (cur[0] - prev[0]) * t,
    prev[1] + (cur[1] - prev[1]) * t,
    prev[2] + (cur[2] - prev[2]) * t,
  ];

  return insideOpening(gate, hit.map((v, i) => v - gate.center[i]));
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
  if (!(dPrev < -PLANE_EPS && dCur >= -PLANE_EPS)) return { crossed: false };

  const t = Math.min(1, dPrev / (dPrev - dCur));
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
/// current / last / best lap. The caller supplies monotonic flight time in milliseconds.
export class RaceTracker {
  /// gates: array of { center:[x,y,z], yaw_rad, radius_m, tube_radius_m }.
  /// bestLapMs: previously-persisted best (ms) or null.
  constructor(gates = [], bestLapMs = null, options = {}) {
    this.setGates(gates, options);
    this.bestLapMs = (typeof bestLapMs === 'number' && bestLapMs > 0) ? bestLapMs : null;
  }

  setGates(gates, { separateStart = false } = {}) {
    this.separateStart = separateStart;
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
    this.lapCount = 0;
    this.rawTotalMs = 0;
    this.missedGates = 0;
    this.timePenaltyMs = 0;
    this.practiceReason = null; // a rewind or assist invalidates the run until restart
    this._prevPos = null;         // last frame's position (for segment test)
    this.dnfReason = null;        // non-null string when the run is invalid
  }

  get gateCount() {
    return this.gates.length;
  }

  markPractice(reason) {
    this.practiceReason ||= reason;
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
  /// finish line with intermediate gates outstanding. lapMs always includes
  /// that lap's penalty. rawMs remains the physical gate-to-gate time.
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

      const marker = isTurnMarker(gate) ? segmentRoundsMarker(gate, axis, prev, pos) : null;
      const hit = marker ? marker.correct : segmentCrossesGate(gate, axis, prev, pos);
      if (!hit) {
        if (marker?.crossed) event.wrongSide = true;
        // Credit every on-course crossing first. Checking the finish before
        // the next gate used to penalize a single segment through both.
        const last = this.gateCount - 1;
        if (ruleset !== '+5s' || !this.running || this.nextGate >= last) break;
        const finish = this.gates[last], normal = this._axes[last];
        const finished = isTurnMarker(finish)
          ? segmentRoundsMarker(finish, normal, prev, pos).correct
          : segmentCrossesGate(finish, normal, prev, pos);
        if (!finished) break;
        event.missedGates = this.advanceToFinish();
        continue;
      }

      // Hit (or correctly rounded) the gate we were chasing.
      const passed = this.nextGate;
      event.passedGate = passed;
      credits += 1;

      if (passed === 0 && this.lapStartMs === null) {
        // First gate of a fresh lap starts the clock; no split recorded for the
        // start line itself.
        event.started = true;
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
        event.rawMs = nowMs - this.lapStartMs;
        event.timePenaltyMs = event.missedGates * MISSED_GATE_PENALTY_MS;
        const lapMs = event.rawMs + event.timePenaltyMs;
        this.rawTotalMs += event.rawMs;
        this.missedGates += event.missedGates;
        this.timePenaltyMs += event.timePenaltyMs;
        this.lastLapMs = lapMs;
        // A missing gate shifts all later sector indices. Never use such
        // splits as references for live delta or elimination pace.
        this.lastSplits = event.missedGates ? [] : this.splits.slice();
        this.lapCount += 1;
        event.lapCompleted = true;
        event.lapMs = lapMs;

        if (!this.practiceReason && lapMs > 0 && (this.bestLapMs === null || lapMs < this.bestLapMs)) {
          this.bestLapMs = lapMs;
          event.isBest = true;
        }

        if (this.separateStart) {
          // A point-to-point run restarts only on crossing its first gate.
          this.lapStartMs = null;
          this.splits = [];
          this.nextGate = 0;
          break;
        }
        // Immediately roll into the next lap: crossing the finish is also
        // crossing the start (gate 0 is implicitly the same line on a closed
        // course). Restart the clock and chase gate 1.
        this.lapStartMs = nowMs;
        this.splits = [];
        this.nextGate = this.gateCount > 1 ? 1 : 0;
        // This segment belongs to the completed lap. Reusing its start
        // point can credit the same finish twice on a compact track.
        break;
      } else {
        this.nextGate = passed + 1;
      }
    }
    event.gateCredits = credits;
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
  MARKER_PASS_RADIUS_M,
};
