import { describe, it, expect, beforeEach } from 'vitest';
import { RaceTracker, formatLapTime, _internal } from './race.js';

// A simple 3-gate course laid along +y (north), all openings facing +y so the
// flight-through axis is (0,1,0). Gates at y = 0, 10, 20; centered on x=0,z=0.
function straightCourse() {
  return [
    { center: [0, 0, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
    { center: [0, 10, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
    { center: [0, 20, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
  ];
}

// Seed _prevPos to a known point without it counting as a crossing of the
// chased gate. Used so the next flyThrough() forms a short local segment rather
// than a teleport sweep from wherever the drone last was.
function seed(tracker, pos, nowMs) {
  tracker.update(pos, nowMs);
}

// Drive the tracker through a gate by feeding a before/after position straddling
// its plane, near the center so the radial check passes. Frames are 0.1 m apart
// — like real flight — so a single flyThrough only crosses the one plane.
function flyThrough(tracker, gate, nowMs, { x = 0, z = 0 } = {}) {
  const y = gate.center[1];
  tracker.update([x, y - 0.1, z], nowMs - 1);
  return tracker.update([x, y + 0.1, z], nowMs);
}

describe('formatLapTime', () => {
  it('formats sub-minute times as SS.mmm', () => {
    expect(formatLapTime(12345)).toBe('12.345');
    expect(formatLapTime(999)).toBe('0.999');
  });
  it('formats over-minute times as M:SS.mmm', () => {
    expect(formatLapTime(83456)).toBe('1:23.456');
  });
  it('handles null / non-finite gracefully', () => {
    expect(formatLapTime(null)).toBe('--:--');
    expect(formatLapTime(undefined)).toBe('--:--');
    expect(formatLapTime(NaN)).toBe('--:--');
  });
});

describe('segmentCrossesGate geometry', () => {
  const gate = { center: [0, 10, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 };
  const axis = _internal.gateAxis(gate);

  it('detects a centered forward pass (-axis -> +axis side)', () => {
    expect(_internal.segmentCrossesGate(gate, axis, [0, 9, 0], [0, 11, 0])).toBe(true);
  });
  it('does NOT count a reverse crossing (looping back through the gate)', () => {
    expect(_internal.segmentCrossesGate(gate, axis, [0, 11, 0], [0, 9, 0])).toBe(false);
  });
  it('rejects a segment that stays on one side', () => {
    expect(_internal.segmentCrossesGate(gate, axis, [0, 8, 0], [0, 9, 0])).toBe(false);
  });
  it('rejects a forward crossing outside the ring radius', () => {
    expect(_internal.segmentCrossesGate(gate, axis, [5, 9, 0], [5, 11, 0])).toBe(false);
  });
  it('respects yaw: a gate facing +x has axis (1,0,0)', () => {
    const g = { center: [0, 0, 0], yaw_rad: Math.PI / 2, radius_m: 2, tube_radius_m: 0.1 };
    const a = _internal.gateAxis(g);
    expect(a[0]).toBeCloseTo(1);
    expect(a[1]).toBeCloseTo(0);
    // forward crossing along +x passes; along +y (parallel to the plane) does not
    expect(_internal.segmentCrossesGate(g, a, [-1, 0, 0], [1, 0, 0])).toBe(true);
    expect(_internal.segmentCrossesGate(g, a, [0, -1, 0], [0, 1, 0])).toBe(false);
  });
});

describe('RaceTracker sequencing', () => {
  let course;
  let tracker;
  beforeEach(() => {
    course = straightCourse();
    tracker = new RaceTracker(course, null);
  });

  it('needs two frames before it can detect a pass', () => {
    const ev = tracker.update([0, 0, 0], 0);
    expect(ev.passedGate).toBe(null);
    expect(tracker.running).toBe(false);
  });

  it('starts the lap clock on gate 1 and chases gate 2 next', () => {
    const ev = flyThrough(tracker, course[0], 1000);
    expect(ev.passedGate).toBe(0);
    expect(tracker.running).toBe(true);
    expect(tracker.nextGate).toBe(1);
  });

  it('ignores out-of-order gates (must hit them in sequence)', () => {
    flyThrough(tracker, course[0], 1000); // start lap, chasing gate 2 (idx 1)
    // Detour wide around gate 2 (cross its plane at x=50, outside its ring, so
    // it isn't a pass), arriving past y=10 ready to dive gate 3.
    seed(tracker, [50, 11, 0], 1400);
    seed(tracker, [0, 19.9, 0], 1500);
    const ev = tracker.update([0, 20.1, 0], 2000); // forward-cross gate 3 (idx 2)
    expect(ev.passedGate).toBe(null); // out of sequence — chasing gate 2 still
    expect(tracker.nextGate).toBe(1);
  });

  it('records per-gate splits and completes a lap on the last gate', () => {
    flyThrough(tracker, course[0], 0);     // start at t=0
    flyThrough(tracker, course[1], 3000);  // split at gate 2
    const ev = flyThrough(tracker, course[2], 7000); // finish
    expect(ev.lapCompleted).toBe(true);
    expect(ev.lapMs).toBe(7000);
    expect(tracker.lastLapMs).toBe(7000);
    // splits: gate2 cumulative 3000ms, gate3 cumulative 7000ms
    expect(tracker.lastSplits).toEqual([3000, 7000]);
    expect(tracker.lapCount).toBe(1);
  });

  it('flags a new best lap and keeps the faster of two', () => {
    flyThrough(tracker, course[0], 0);
    flyThrough(tracker, course[1], 2000);
    let ev = flyThrough(tracker, course[2], 6000); // 6.0s lap
    expect(ev.isBest).toBe(true);
    expect(tracker.bestLapMs).toBe(6000);

    // Finish line rolled into a new lap start at t=6000; chase gate 2 again.
    flyThrough(tracker, course[1], 9000);
    ev = flyThrough(tracker, course[2], 11000); // 5.0s lap — faster
    expect(ev.lapMs).toBe(5000);
    expect(ev.isBest).toBe(true);
    expect(tracker.bestLapMs).toBe(5000);

    // A slower third lap must not lower the best.
    flyThrough(tracker, course[1], 20000);
    ev = flyThrough(tracker, course[2], 30000); // 19s lap — slower
    expect(ev.isBest).toBe(false);
    expect(tracker.bestLapMs).toBe(5000);
  });

  it('seeds best lap from persisted value and only beats it', () => {
    const t = new RaceTracker(straightCourse(), 4000);
    flyThrough(t, course[0], 0);
    flyThrough(t, course[1], 2000);
    const ev = flyThrough(t, course[2], 6000); // 6s — does not beat 4s
    expect(ev.isBest).toBe(false);
    expect(t.bestLapMs).toBe(4000);
  });

  it('reset() clears the live run but keeps the best lap', () => {
    flyThrough(tracker, course[0], 0);
    flyThrough(tracker, course[1], 2000);
    flyThrough(tracker, course[2], 6000);
    expect(tracker.bestLapMs).toBe(6000);
    tracker.reset();
    expect(tracker.running).toBe(false);
    expect(tracker.nextGate).toBe(0);
    expect(tracker.lastLapMs).toBe(null);
    expect(tracker.bestLapMs).toBe(6000); // record survives reset
  });

  it('currentLapMs tracks elapsed time while running', () => {
    flyThrough(tracker, course[0], 1000);
    expect(tracker.currentLapMs(3500)).toBe(2500);
  });

  it('handles a single-gate course as a repeating start/finish line', () => {
    const t = new RaceTracker([course[0]], null);
    // Cross once flying +y to start the lap, then loop back around (seed prev on
    // the +y side so the return approach doesn't itself re-cross), then cross
    // +y again to complete the lap.
    t.update([0, -0.1, 0], 0);
    t.update([0, 0.1, 0], 0); // crosses gate 0 → lap starts at t=0
    expect(t.running).toBe(true);
    seed(t, [0, -0.1, 0], 4999); // teleport back to the start side (no re-cross
                                 // counted: chasing gate 0, prev now on -y side)
    const ev = t.update([0, 0.1, 0], 5000); // cross +y again = lap complete
    expect(ev.lapCompleted).toBe(true);
    expect(ev.lapMs).toBe(5000);
  });

  it('does nothing with no gates', () => {
    const t = new RaceTracker([], null);
    const ev = t.update([0, 0, 0], 0);
    expect(ev.passedGate).toBe(null);
    expect(t.snapshot(0).gateCount).toBe(0);
  });
});
