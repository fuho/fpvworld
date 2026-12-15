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

// The same plane intersection determines direction, aperture, passage
// order and time. Only allocate a hit for an actual gate/flag crossing.
function crossing(gate, axis, prev, cur) {
  const dPrev = planeSignedDistance(gate, axis, prev);
  const dCur = planeSignedDistance(gate, axis, cur);
  if (!(dPrev < -PLANE_EPS && dCur >= -PLANE_EPS)) return null;
  const fraction = Math.min(1, dPrev / (dPrev - dCur));
  const offset = [
    prev[0] + (cur[0] - prev[0]) * fraction - gate.center[0],
    prev[1] + (cur[1] - prev[1]) * fraction - gate.center[1],
    prev[2] + (cur[2] - prev[2]) * fraction - gate.center[2],
  ];
  if (!isTurnMarker(gate)) return insideOpening(gate, offset) ? { fraction, correct: true } : null;

  // A turn leaves the marker to the specified side of the pilot. Passing
  // on the correct side at a great distance is not rounding the marker.
  const [x, y, z] = offset;
  const axial = x * axis[0] + y * axis[1] + z * axis[2];
  if (x*x + y*y + z*z - axial*axial > MARKER_PASS_RADIUS_M ** 2) return null;
  const left = leftVector(gate.yaw_rad);
  const lateral = x * left[0] + y * left[1] + z * left[2];
  const correct = normalizeSide(gate.side) === 'left' ? lateral < 0 : lateral > 0;
  return { fraction, correct };
}

function segmentCrossesGate(gate, axis, prev, cur) {
  return !!crossing(gate, axis, prev, cur)?.correct;
}

function segmentRoundsMarker(gate, axis, prev, cur) {
  const hit = crossing(gate, axis, prev, cur);
  return hit ? { crossed: true, correct: hit.correct } : { crossed: false };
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
    this.breakSegment();
    this.dnfReason = null;        // non-null string when the run is invalid
  }

  // A disarm, rewind or teleport is not part of the flown path.
  breakSegment() {
    this._prevPos = null;
    this._prevMs = null;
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

    const prev = this._prevPos, prevMs = this._prevMs;
    this._prevPos = pos;
    this._prevMs = nowMs;
    if (!prev) return event; // need two frames to form a segment

    // A long frame can contain several crossings. Test them in the order
    // they happened, so a gate already behind us cannot be credited later.
    let credits = 0, after = -1;
    const last = this.gateCount - 1;
    const finish = ruleset === '+5s' ? crossing(this.gates[last], this._axes[last], prev, pos) : null;
    while (credits < this.gateCount) {
      let hit = crossing(this.gates[this.nextGate], this._axes[this.nextGate], prev, pos);
      if (hit && hit.fraction <= after) hit = null;
      if (hit && !hit.correct) event.wrongSide = true;
      if (this.running && this.nextGate < last && finish?.correct && finish.fraction > after &&
          (!hit?.correct || finish.fraction < hit.fraction)) {
        event.missedGates = this.advanceToFinish();
        hit = finish;
      }
      if (!hit?.correct) break;

      const passed = this.nextGate;
      after = hit.fraction;
      // The physics clock has 1 ms resolution. Round the absolute crossing
      // once, so splits, the lap, the HUD and the ghost agree exactly.
      const at = Math.round(prevMs + (nowMs - prevMs) * after);
      (event.crossings ??= []).push({ index: passed, fraction: after, ms: at });
      event.passedGate = passed;
      credits++;

      if (passed === 0 && this.lapStartMs === null) {
        // First gate of a fresh lap starts the clock; no split recorded for the
        // start line itself.
        event.started = true;
        this.lapStartMs = at;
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
      this.splits.push(at - this.lapStartMs);

      const lastGate = this.gateCount - 1;
      if (passed === lastGate) {
        // Lap complete — last gate is the finish line.
        event.rawMs = at - this.lapStartMs;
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
        this.lapStartMs = at;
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
