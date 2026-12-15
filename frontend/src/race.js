// Race / lap-timing engine. Core sub-frame ordered gate crossing, aperture
// math, turn-marker checks, and lap/split state run in Rust/WASM (`WasmRaceTracker`).
//
// Frame: physics frame — x east, y north, z up (matches rust/src/world.rs).
import { WasmRaceTracker } from '@wasm/fpv_physics.js';
import { isTurnMarker, normalizeSide, leftVector, gateNormal, insideOpening } from './gate-types.js';

const MARKER_PASS_RADIUS_M = 12;
const PLANE_EPS = 1e-5;

function gateAxis(gate) {
  return gateNormal(gate);
}

function planeSignedDistance(gate, axis, p) {
  const c = gate.center;
  return (p[0] - c[0]) * axis[0] + (p[1] - c[1]) * axis[1] + (p[2] - c[2]) * axis[2];
}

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

  const [x, y, z] = offset;
  const axial = x * axis[0] + y * axis[1] + z * axis[2];
  if (x * x + y * y + z * z - axial * axial > MARKER_PASS_RADIUS_M ** 2) return null;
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

function serializeGates(gates) {
  const list = Array.isArray(gates) ? gates : [];
  return JSON.stringify(list.map((g) => ({
    center: g?.center || [0, 0, 0],
    yaw_rad: Number.isFinite(g?.yaw_rad) ? g.yaw_rad : 0,
    pitch_rad: Number.isFinite(g?.pitch_rad) ? g.pitch_rad : 0,
    roll_rad: Number.isFinite(g?.roll_rad) ? g.roll_rad : 0,
    radius_m: Number.isFinite(g?.radius_m) ? g.radius_m : 1.5,
    tube_radius_m: Number.isFinite(g?.tube_radius_m) ? g.tube_radius_m : 0,
    type: g?.type ?? null,
    side: g?.side ?? null,
  })));
}

/// Tracks a course run: gates in sequence, lap timer, per-gate splits, and
/// current / last / best lap. Backed by compiled Rust/WASM `WasmRaceTracker`.
export class RaceTracker {
  constructor(gates = [], bestLapMs = null, options = {}) {
    const separateStart = !!options?.separateStart;
    this.separateStart = separateStart;
    this.gates = Array.isArray(gates) ? gates : [];
    this._axes = this.gates.map(gateAxis);
    const validBest = (typeof bestLapMs === 'number' && bestLapMs > 0) ? bestLapMs : undefined;
    this._wasm = new WasmRaceTracker(serializeGates(this.gates), validBest, separateStart);
    this._bestLapMs = validBest ?? null;
    this._sync();
  }

  _sync() {
    const s = this._wasm.state();
    this.nextGate = s.nextGate;
    this.lapStartMs = s.lapStartMs ?? null;
    this.splits = Array.isArray(s.splits) ? s.splits : [];
    this.lastLapMs = s.lastLapMs ?? null;
    this.lastSplits = Array.isArray(s.lastSplits) ? s.lastSplits : [];
    this._bestLapMs = s.bestLapMs ?? null;
    this.lapCount = s.lapCount;
    this.rawTotalMs = s.rawTotalMs;
    this.missedGates = s.missedGates;
    this.timePenaltyMs = s.timePenaltyMs;
    this.practiceReason = s.practiceReason ?? null;
    this.dnfReason = s.dnfReason ?? null;
  }

  get bestLapMs() {
    return this._bestLapMs;
  }

  set bestLapMs(val) {
    const v = (typeof val === 'number' && val > 0) ? val : null;
    this._bestLapMs = v;
    if (this._wasm) this._wasm.set_best_lap_ms(v ?? undefined);
  }

  setGates(gates, { separateStart = false } = {}) {
    this.separateStart = !!separateStart;
    this.gates = Array.isArray(gates) ? gates : [];
    this._axes = this.gates.map(gateAxis);
    this._wasm.set_gates(serializeGates(this.gates), this.separateStart);
    this._sync();
  }

  reset() {
    this._wasm.reset();
    this._sync();
  }

  breakSegment() {
    this._wasm.break_segment();
  }

  get gateCount() {
    return this.gates.length;
  }

  markPractice(reason) {
    if (reason) this._wasm.mark_practice(String(reason));
    this._sync();
  }

  get running() {
    return this.lapStartMs !== null;
  }

  get isDnf() {
    return this.dnfReason !== null;
  }

  dnf() {
    const reason = this._wasm.dnf();
    this._sync();
    return { reason };
  }

  currentLapMs(nowMs) {
    return this.running ? Math.max(0, nowMs - this.lapStartMs) : 0;
  }

  update(pos, nowMs, ruleset) {
    const ev = this._wasm.update(pos[0], pos[1], pos[2], nowMs, ruleset === '+5s');
    this._sync();
    return ev;
  }

  rewindTarget(BACK_M = 6) {
    if (this.gateCount === 0) return null;
    if (this.nextGate === 0 && this.lapStartMs === null) return null;
    const lastPassedIdx = Math.max(0, this.nextGate - 1);
    const lastGate = this.gates[lastPassedIdx];
    if (!lastGate || !lastGate.center) return null;

    const axis = this._axes[lastPassedIdx];
    const cx = lastGate.center[0];
    const cy = lastGate.center[1];
    const cz = lastGate.center[2];
    const spawnX = cx - axis[0] * BACK_M;
    const spawnY = cy - axis[1] * BACK_M;
    const spawnZ = cz;

    const nextIdx = this.nextGate % this.gateCount;
    const nextGate = this.gates[nextIdx];
    let yaw_rad = lastGate.yaw_rad || 0;
    if (nextGate && nextGate.center) {
      const dx = nextGate.center[0] - spawnX;
      const dy = nextGate.center[1] - spawnY;
      yaw_rad = Math.atan2(dx, dy);
    }

    return { position: [spawnX, spawnY, spawnZ], yaw_rad };
  }

  advanceToFinish() {
    const skipped = this._wasm.advance_to_finish();
    this._sync();
    return skipped;
  }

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

export const _internal = {
  gateAxis, planeSignedDistance, segmentCrossesGate, segmentRoundsMarker,
  MARKER_PASS_RADIUS_M,
};
