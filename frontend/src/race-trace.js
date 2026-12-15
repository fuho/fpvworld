import { appendSample, decimateRun, LEADERBOARD_GHOST_MAX_SAMPLES, poseFromState, sampleAt } from './ghost.js';

// Record on the same timeline as RaceTracker. Keep the two adjacent poses
// even when the ordinary 50 Hz ghost sampler would drop one of them.
export class RaceTrace {
  constructor() { this.reset(); }

  reset() {
    this.previous = this.originMs = this.lastPose = null;
    this.samples = [];
    this.pinned = new Set();
    this.waiting = false;
  }

  // Point-to-point heats have untimed travel between the finish and the
  // next start. Keep seeing poses for interpolation but do not append it.
  pauseBetweenLaps() { this.waiting = true; }

  update(state, now, event) {
    const current = poseFromState(state, now / 1000);
    const previous = this.previous;
    this.previous = current;
    if (!current || (this.waiting && !event.started)) return;
    if (event.started) {
      this.originMs = event.crossings[0].ms - Math.round((this.lastPose?.t ?? 0) * 1000);
      this.waiting = false;
    }
    if (this.originMs === null) return;
    for (const hit of event.crossings ?? []) {
      const t = (hit.ms - this.originMs) / 1000;
      const at = previous ? previous.t + hit.fraction * (current.t - previous.t) : current.t;
      const pose = previous ? sampleAt([previous, current], at) : current;
      this.lastPose = { ...pose, t };
      // A point-to-point finish and the following start share an instant.
      // Keep both poses so playback jumps instead of interpolating the return.
      if (this.samples.at(-1)?.t === t && hit.index !== 0) this.samples.pop();
      if (appendSample(this.samples, this.lastPose, 0)) this.pinned.add(this.samples.length - 1);
    }
    if (!event.lapCompleted) appendSample(this.samples, { ...current, t: (now - this.originMs) / 1000 });
  }

  // On a loop the finish pose doubles as the following lap's start.
  rollover(ms) {
    const { lastPose, previous } = this;
    this.reset();
    this.previous = previous;
    this.originMs = ms;
    if (lastPose && appendSample(this.samples, lastPose)) this.pinned.add(0);
  }

  // Preserve split poses for sector practice even on a long lap. Fill the
  // remaining budget with uniformly spaced samples in chronological order.
  compact(limit = LEADERBOARD_GHOST_MAX_SAMPLES) {
    const { samples, pinned } = this;
    if (samples.length < 2 || !this.lastPose || samples.at(-1).t !== this.lastPose.t) return [];
    if (samples.length <= limit || pinned.size + 2 >= limit) return decimateRun(samples, limit);
    const keep = new Set(pinned);
    const step = (samples.length - 1) / (limit - pinned.size + 1);
    for (let i = 1; i <= limit - pinned.size; i++) keep.add(Math.round(i * step));
    return samples.filter((_, i) => keep.has(i));
  }
}
