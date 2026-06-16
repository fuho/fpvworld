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

/// How far past the major radius still counts as flying "through" the ring,
/// as a fraction of radius_m. Real gates have a tube; clipping the edge is a
/// pass, not a miss.
const RING_SLACK = 0.15;

/// Build the per-gate axis (flight-through direction) once from yaw.
function gateAxis(gate) {
  return [Math.sin(gate.yaw_rad), Math.cos(gate.yaw_rad), 0];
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
  ///     isBest: bool }
  update(pos, nowMs) {
    const event = { passedGate: null, lapCompleted: false, lapMs: null, isBest: false };
    if (this.isDnf) return event; // no gate scoring after DNF
    if (this.gateCount === 0) return event;

    const prev = this._prevPos;
    this._prevPos = pos;
    if (!prev) return event; // need two frames to form a segment

    const gate = this.gates[this.nextGate];
    const axis = this._axes[this.nextGate];
    if (!segmentCrossesGate(gate, axis, prev, pos)) return event;

    // Hit the gate we were chasing.
    const passed = this.nextGate;
    event.passedGate = passed;

    if (passed === 0 && this.lapStartMs === null) {
      // First gate of a fresh lap starts the clock; no split recorded for the
      // start line itself.
      this.lapStartMs = nowMs;
      this.splits = [];
      this.nextGate = this.gateCount > 1 ? 1 : 0;
      return event;
    }

    if (this.lapStartMs === null) {
      // We crossed a non-start gate before ever starting a lap (e.g. drifting
      // backwards through gate 0's plane). Ignore until gate 0 starts a lap.
      return event;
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
    } else {
      this.nextGate = passed + 1;
    }
    return event;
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
export const _internal = { gateAxis, planeSignedDistance, segmentCrossesGate, RING_SLACK };
