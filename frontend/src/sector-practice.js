// A sector is one interval between successive gate crossings. Practice has
// its own tracker and session records. Nothing here writes a lap or medal.
import { gateNormal } from './gate-types.js';
import { appendSample, decimateRun, newBuffer, poseFromState, sampleAt } from './ghost.js';
import { RaceTracker } from './race.js';
import { computeSectors } from './race-modes.js';
import { computeRacingLine } from './racing-line.js';

function complete(run, count) {
  return run && !run.practiceReason && !run.missedGates && !run.timePenaltyMs &&
    Array.isArray(run.splits) && count > 0 && run.splits.length === count &&
    run.splits.every((ms, i, a) => Number.isFinite(ms) && ms > (i ? a[i - 1] : 0));
}

export function sectorPlan(gates, lap, previous) {
  const count = gates.length - 1;
  if (!complete(lap, count)) return null;
  const prior = complete(previous, count) ? previous : null;
  const sectors = computeSectors(lap.splits, prior?.splits).map(({ sectorMs, deltaMs }, index) => {
    const run = deltaMs > 0 ? prior : lap;
    const from = index ? run.splits[index - 1] : 0;
    const to = run.splits[index];
    return { index, sectorMs, deltaMs, targetMs: to - from, from, to, samples: run.ghost };
  });
  const loss = sectors.some(row => row.deltaMs > 0);
  const metric = loss ? 'deltaMs' : 'sectorMs';
  const suggested = sectors.reduce((best, row) => row[metric] > best[metric] ? row : best).index;
  return { gates, sectors, suggested, loss };
}

// A stored ghost is decimated. Split times generally land between samples.
// Interpolate both boundaries, including short sectors with no interior pose.
export function sectorGhost({ samples, from, to }) {
  const start = from / 1000, end = to / 1000;
  if (!Array.isArray(samples) || samples.length < 2 || !(end > start) ||
      !samples.every((s, i) => s?.position && s.orientation &&
        [s.t, s.position.x, s.position.y, s.position.z, s.orientation.x, s.orientation.y,
          s.orientation.z, s.orientation.w].every(Number.isFinite) && (!i || s.t > samples[i - 1].t)) ||
      samples[0].t > start + 1e-6 || samples.at(-1).t < end - 1e-6) return null;
  const poses = [{ ...sampleAt(samples, start), t: 0 }];
  for (const pose of samples) {
    if (pose.t > start && pose.t < end) poses.push({ ...pose, t: pose.t - start });
  }
  poses.push({ ...sampleAt(samples, end), t: (to - from) / 1000 });
  return poses;
}

// The original launch pad handles gate 1. For later gates back up along
// the inbound racing line (which also includes the correct side of flags).
// This keeps the approach inside the surveyed corridor through buildings.
export function sectorApproach(gates, index) {
  if (!index) return null;
  const steps = 16;
  const { positions } = computeRacingLine(gates, {}, { closed: false, samplesPerSegment: steps });
  const point = i => positions.slice(i * 3, i * 3 + 3);
  const normal = gateNormal(gates[index]);
  const end = index * steps;
  const target = point(end);
  let length = 0, best = null, error = Infinity;
  for (let i = end - 1; i > end - steps; i--) {
    const [x, y, z] = point(i);
    const [nx, ny, nz] = point(i + 1);
    length += Math.hypot(nx - x, ny - y, nz - z);
    const dx = target[0] - x, dy = target[1] - y, dz = target[2] - z;
    const behind = normal[0]*dx + normal[1]*dy + normal[2]*dz;
    if (behind <= 0.05 || Math.abs(length - 12) >= error) continue;
    const yaw_rad = Math.hypot(dx, dy) > 0.01 ? Math.atan2(dx, dy) : gates[index].yaw_rad;
    best = { x, y, z, yaw_rad };
    error = Math.abs(length - 12);
  }
  return best;
}

export class SectorPractice {
  constructor(plan, index, launchThrottle) {
    this.launchThrottle = launchThrottle;
    this.plan = plan;
    this.records = new Map();
    this.stage(index);
  }

  stage(index = this.index) {
    if (this.tracker?.running && !this.result) {
      this.record.streak = 0;
      this.record.attempts++;
    }
    this.index = index;
    const { gates, sectors } = this.plan;
    this.tracker = new RaceTracker(gates.slice(index, index + 2), null, { separateStart: true });
    this.tracker.markPractice('Sector');
    this.sector = sectors[index];
    this.approach = sectorApproach(gates, index);
    if (!this.records.has(index)) this.records.set(index, { attempts: 0, bestMs: null, streak: 0 });
    this.record = this.records.get(index);
    this.targetMs = this.record.bestMs !== null && this.record.bestMs < this.sector.targetMs
      ? this.record.bestMs : this.sector.targetMs;
    this.ghost = this.record.ghost ?? sectorGhost(this.sector);
    this.assisted = false;
    this.holding = true;
    this.buffer = this.result = null;
  }

  get nextGate() { return this.index + this.tracker.nextGate; }

  hold(armed, throttle) {
    if (this.holding && armed && (!this.approach || throttle >= this.launchThrottle)) this.holding = false;
    return this.holding;
  }

  update(state, now) {
    if (this.holding || this.result) return null;
    const { position: p } = state;
    if (state.god_mode) this.assisted = true;
    const failed = state.crashed || !state.armed;
    const event = failed ? {} : this.tracker.update([p.x, p.y, p.z], now);
    if (event.started) this.buffer = newBuffer(now / 1000);
    if (this.buffer) appendSample(this.buffer, poseFromState(state, now / 1000), event.lapCompleted ? 0 : undefined);
    if (failed || event.lapCompleted) {
      const ms = event.rawMs;
      const clean = ms > 0 && !this.assisted;
      const record = this.record;
      record.attempts++;
      record.streak = clean ? record.streak + 1 : 0;
      const improved = clean && (record.bestMs === null || ms < record.bestMs);
      if (improved) {
        record.bestMs = ms;
        if (ms < this.targetMs) record.ghost = decimateRun(this.buffer);
      }
      this.result = {
        ms, improved, deltaMs: clean ? ms - this.targetMs : null,
        reason: failed ? (state.crashed ? 'Crashed' : 'Disarmed') :
          this.assisted ? 'God mode' : clean ? null : 'No time recorded',
      };
    }
    return event;
  }
}
