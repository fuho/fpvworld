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

  it('credits multiple gate planes crossed in ONE tick — no lap stall on lag/teleport [M1]', () => {
    // course gates at y = 0, 10, 20. Start the lap through gate 0.
    tracker.update([0, -0.1, 0], 1000);
    tracker.update([0, 0.1, 0], 1001);
    expect(tracker.snapshot(1001).nextGate).toBe(1);
    // A lag spike / fast pass: one segment sweeps from before gate 1 to past
    // gate 2, crossing BOTH planes. Pre-fix this credited only gate 1 and the
    // lap could never complete (prev was already past gate 2). Now both credit.
    const ev = tracker.update([0, 25, 0], 1100);
    expect(ev.lapCompleted).toBe(true);
    expect(tracker.lapCount).toBe(1);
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

  it('returns event structure for each update frame', () => {
    const t = new RaceTracker(course, null);
    const ev = t.update([0, 0, 0], 0);
    expect(ev).toHaveProperty('passedGate');
    expect(ev).toHaveProperty('lapCompleted');
    expect(ev).toHaveProperty('lapMs');
    expect(ev).toHaveProperty('isBest');
    // passedGate is null or a number (gate index)
    expect(typeof ev.passedGate === 'number' || ev.passedGate === null).toBe(true);
    expect(typeof ev.lapCompleted).toBe('boolean');
    // lapMs is null or a number
    expect(typeof ev.lapMs === 'number' || ev.lapMs === null).toBe(true);
    expect(typeof ev.isBest).toBe('boolean');
  });
});

describe('RaceTracker DNF (Did Not Finish)', () => {
  let course;
  let tracker;
  beforeEach(() => {
    course = straightCourse();
    tracker = new RaceTracker(course, null);
  });

  it('marks a run as invalid and stops lap timing', () => {
    flyThrough(tracker, course[0], 1000);
    expect(tracker.running).toBe(true);
    const result = tracker.dnf();
    expect(result.reason).toBe('DNF — crashed');
    expect(tracker.isDnf).toBe(true);
    expect(tracker.running).toBe(false);
  });

  it('prevents gate scoring after DNF', () => {
    flyThrough(tracker, course[0], 0);
    tracker.dnf();
    const ev = flyThrough(tracker, course[1], 3000);
    expect(ev.passedGate).toBe(null);
    expect(ev.lapCompleted).toBe(false);
  });

  it('preserves lap count, best, and last lap after DNF', () => {
    flyThrough(tracker, course[0], 0);
    flyThrough(tracker, course[1], 3000);
    flyThrough(tracker, course[2], 7000);
    expect(tracker.lapCount).toBe(1);
    expect(tracker.bestLapMs).toBe(7000);
    tracker.dnf();
    expect(tracker.lapCount).toBe(1);
    expect(tracker.bestLapMs).toBe(7000);
    expect(tracker.lastLapMs).toBe(7000);
  });

  it('reset() clears DNF flag', () => {
    tracker.dnf();
    expect(tracker.isDnf).toBe(true);
    tracker.reset();
    expect(tracker.isDnf).toBe(false);
    expect(tracker.running).toBe(false);
  });
});

describe('RaceTracker snapshot', () => {
  let course;
  let tracker;
  beforeEach(() => {
    course = straightCourse();
    tracker = new RaceTracker(course, null);
  });

  it('snapshot includes all required fields', () => {
    const snap = tracker.snapshot(0);
    expect(snap).toHaveProperty('gateCount');
    expect(snap).toHaveProperty('nextGate');
    expect(snap).toHaveProperty('running');
    expect(snap).toHaveProperty('currentMs');
    expect(snap).toHaveProperty('lastLapMs');
    expect(snap).toHaveProperty('bestLapMs');
    expect(snap).toHaveProperty('lapCount');
    expect(snap).toHaveProperty('splits');
    expect(snap).toHaveProperty('lastSplits');
    expect(snap).toHaveProperty('isDnf');
    expect(snap).toHaveProperty('dnfReason');
  });

  it('snapshot returns slices (copies) of splits arrays', () => {
    flyThrough(tracker, course[0], 0);
    flyThrough(tracker, course[1], 3000);
    const snap = tracker.snapshot(5000);
    snap.splits.push(999);
    // Original splits must not have the mutation.
    expect(tracker.splits).not.toContain(999);
  });

  it('snapshot currentMs reflects live lap time', () => {
    flyThrough(tracker, course[0], 1000);
    const snap = tracker.snapshot(3500);
    expect(snap.currentMs).toBe(2500);
    const snap2 = tracker.snapshot(5000);
    expect(snap2.currentMs).toBe(4000);
  });

  it('snapshot includes gate count and next gate to chase', () => {
    const snap = tracker.snapshot(0);
    expect(snap.gateCount).toBe(3);
    expect(snap.nextGate).toBe(0);
    flyThrough(tracker, course[0], 0);
    const snap2 = tracker.snapshot(0);
    expect(snap2.nextGate).toBe(1);
  });

  it('snapshot when not running shows currentMs as 0', () => {
    const snap = tracker.snapshot(5000);
    expect(snap.currentMs).toBe(0);
    expect(snap.running).toBe(false);
  });
});

describe('RaceTracker setGates', () => {
  it('replaces gates and resets state', () => {
    const t = new RaceTracker(straightCourse(), null);
    flyThrough(t, straightCourse()[0], 0);
    expect(t.running).toBe(true);
    expect(t.nextGate).toBe(1);

    // setGates resets the live run.
    const newCourse = [
      { center: [0, 0, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
      { center: [0, 5, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
    ];
    t.setGates(newCourse);
    expect(t.gateCount).toBe(2);
    expect(t.running).toBe(false);
    expect(t.nextGate).toBe(0);
  });

  it('handles empty gates array', () => {
    const t = new RaceTracker([{ center: [0, 0, 0], yaw_rad: 0, radius_m: 2 }], null);
    t.setGates([]);
    expect(t.gateCount).toBe(0);
    expect(t.gates).toEqual([]);
  });

  it('handles non-array gates input gracefully', () => {
    const t = new RaceTracker(straightCourse(), null);
    t.setGates(null);
    expect(t.gates).toEqual([]);
    t.setGates(undefined);
    expect(t.gates).toEqual([]);
  });
});

describe('RaceTracker constructor and bestLapMs', () => {
  it('seeded with invalid bestLapMs becomes null', () => {
    expect(new RaceTracker([], -100).bestLapMs).toBe(null);
    expect(new RaceTracker([], 0).bestLapMs).toBe(null);
    expect(new RaceTracker([], NaN).bestLapMs).toBe(null);
    expect(new RaceTracker([], null).bestLapMs).toBe(null);
  });

  it('seeded with valid bestLapMs is retained', () => {
    expect(new RaceTracker([], 5000).bestLapMs).toBe(5000);
    expect(new RaceTracker([], 0.001).bestLapMs).toBe(0.001);
  });
});

describe('RaceTracker gateAxis and planeSignedDistance', () => {
  it('computes gate axis from yaw in physics frame', () => {
    const gate0 = { center: [0, 0, 0], yaw_rad: 0, radius_m: 2 };
    const axis0 = _internal.gateAxis(gate0);
    // yaw=0: sin(0)=0, cos(0)=1 -> axis (0,1,0)
    expect(axis0[0]).toBeCloseTo(0, 6);
    expect(axis0[1]).toBeCloseTo(1, 6);
    expect(axis0[2]).toBe(0);

    const gate90 = { center: [0, 0, 0], yaw_rad: Math.PI / 2, radius_m: 2 };
    const axis90 = _internal.gateAxis(gate90);
    // yaw=π/2: sin(π/2)=1, cos(π/2)=0 -> axis (1,0,0)
    expect(axis90[0]).toBeCloseTo(1, 6);
    expect(axis90[1]).toBeCloseTo(0, 6);
    expect(axis90[2]).toBe(0);
  });

  it('planeSignedDistance gives signed distance from gate plane', () => {
    const gate = { center: [0, 0, 0], yaw_rad: 0, radius_m: 2 };
    const axis = _internal.gateAxis(gate);
    // On the -axis side: should be negative.
    expect(_internal.planeSignedDistance(gate, axis, [0, -1, 0])).toBeLessThan(0);
    // On the +axis side: should be positive.
    expect(_internal.planeSignedDistance(gate, axis, [0, 1, 0])).toBeGreaterThan(0);
    // On the plane: should be ~0.
    expect(_internal.planeSignedDistance(gate, axis, [0, 0, 0])).toBeCloseTo(0, 6);
  });

  it('scores clear square corners and rejects frame strikes and polygon shortcuts', () => {
    const gate = { center: [0, 10, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 };
    const axis = _internal.gateAxis(gate);
    const passes = (type, x, z, roll_rad = 0) => _internal.segmentCrossesGate(
      { ...gate, type, roll_rad }, axis, [x, 9, z], [x, 11, z]);
    expect(passes('square', 1.65, 1.65)).toBe(true);
    expect(passes('square', 1.65, 1.65, Math.PI / 4)).toBe(false);
    expect(passes('round', 1.65, 1.65)).toBe(false);
    expect(passes('square', 1.95, 0)).toBe(false);
    expect(passes('tri', -1.2, 0)).toBe(false);
    expect(passes('tri', 1.2, 0)).toBe(true);
  });
});

describe('RaceTracker edge cases', () => {
  let course;
  beforeEach(() => {
    course = straightCourse();
  });

  it('handles zero-length segment (same position two frames)', () => {
    const t = new RaceTracker(course, null);
    t.update([0, -0.1, 0], 0);
    t.update([0, -0.1, 0], 1); // no movement, _prevPos set to [0, -0.1, 0]
    // Now a crossing should work (from [0, -0.1, 0] to [0, 0.1, 0]).
    const ev = t.update([0, 0.1, 0], 2);
    expect(ev.passedGate).toBe(0);
  });

  it('handles diagonal approaches to gates', () => {
    const t = new RaceTracker(course, null);
    // Approach gate 0 diagonally from below-left.
    seed(t, [-1, -1, 0], 0);
    const ev = t.update([0, 1, 0], 1000);
    // This should cross gate 0 (center at [0, 0, 0]).
    expect(ev.passedGate).toBe(0);
  });

  it('currentLapMs returns 0 when not running', () => {
    const t = new RaceTracker(course, null);
    expect(t.currentLapMs(5000)).toBe(0);
  });

  it('handles very large lap times without overflow', () => {
    const t = new RaceTracker(course, null);
    flyThrough(t, course[0], 0);
    flyThrough(t, course[1], 600000); // 10 minutes
    const ev = flyThrough(t, course[2], 1200000); // 20 minutes
    expect(ev.lapMs).toBe(1200000);
    expect(t.lastLapMs).toBe(1200000);
  });

  it('split times are monotonically increasing', () => {
    const t = new RaceTracker(course, null);
    flyThrough(t, course[0], 0);
    flyThrough(t, course[1], 3000);
    flyThrough(t, course[2], 7000);
    const splits = t.lastSplits;
    for (let i = 1; i < splits.length; i++) {
      expect(splits[i]).toBeGreaterThanOrEqual(splits[i - 1]);
    }
  });
});

// ---------------------------------------------------------------------------
// Turn-marker (flag / pylon) scoring — pass on the CORRECT SIDE advances; the
// wrong side is a cut (no credit). The course below mixes a fly-through start
// gate, a flag turn marker, and a fly-through finish, all along +y.
// ---------------------------------------------------------------------------

// All gates face +y (yaw 0): forward = (0,1,0), pilot-left = (-1,0,0). So for a
// flag with side 'left' (marker on the pilot's left), the drone must pass on the
// RIGHT, i.e. at positive x.
function flagCourse(side = 'left') {
  return [
    { center: [0, 0, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1, type: 'square' },
    { center: [0, 10, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1, type: 'flag', side },
    { center: [0, 20, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1, type: 'square' },
  ];
}

// Cross a marker's plane forward at a given x offset (which side you pass on).
function passMarker(tracker, marker, nowMs, x) {
  const y = marker.center[1];
  tracker.update([x, y - 0.1, 0], nowMs - 1);
  return tracker.update([x, y + 0.1, 0], nowMs);
}

describe('RaceTracker — turn markers (flag/pylon)', () => {
  it('advances when the marker is rounded on the correct side', () => {
    const course = flagCourse('left'); // marker on pilot-left ⇒ pass on the RIGHT (+x)
    const t = new RaceTracker(course, null);
    flyThrough(t, course[0], 0);              // start lap; nextGate -> 1 (the flag)
    expect(t.nextGate).toBe(1);
    const ev = passMarker(t, course[1], 1000, +1.5); // pass on the right: correct
    expect(ev.passedGate).toBe(1);
    expect(ev.wrongSide).toBe(false);
    expect(t.nextGate).toBe(2);
  });

  it('does NOT advance when the marker is cut on the wrong side', () => {
    const course = flagCourse('left');
    const t = new RaceTracker(course, null);
    flyThrough(t, course[0], 0);
    const ev = passMarker(t, course[1], 1000, -1.5); // pass on the LEFT: wrong side
    expect(ev.passedGate).toBeNull();
    expect(ev.wrongSide).toBe(true);
    expect(t.nextGate).toBe(1); // still chasing the flag
  });

  it('side=right inverts which pass counts', () => {
    const course = flagCourse('right'); // marker on pilot-right ⇒ pass on the LEFT (-x)
    const t = new RaceTracker(course, null);
    flyThrough(t, course[0], 0);
    // Passing on the right (+x) is now wrong:
    let ev = passMarker(t, course[1], 1000, +1.5);
    expect(ev.wrongSide).toBe(true);
    expect(t.nextGate).toBe(1);
    // Passing on the left (-x) is correct:
    ev = passMarker(t, course[1], 2000, -1.5);
    expect(ev.passedGate).toBe(1);
    expect(t.nextGate).toBe(2);
  });

  it('ignores a pass that crosses the plane way too far from the marker', () => {
    const course = flagCourse('left');
    const t = new RaceTracker(course, null);
    flyThrough(t, course[0], 0);
    // Correct side, but 50 m off to the side — not rounding the marker at all.
    const ev = passMarker(t, course[1], 1000, +50);
    expect(ev.passedGate).toBeNull();
    expect(ev.wrongSide).toBe(false);
    expect(t.nextGate).toBe(1);
  });

  it('a wrong-side cut then a correct pass still completes the lap', () => {
    const course = flagCourse('left');
    const t = new RaceTracker(course, null);
    flyThrough(t, course[0], 0);
    passMarker(t, course[1], 1000, -1.5);     // cut — no credit
    passMarker(t, course[1], 2000, +1.5);     // correct
    expect(t.nextGate).toBe(2);
    const ev = flyThrough(t, course[2], 3000); // finish
    expect(ev.lapCompleted).toBe(true);
    expect(t.lapCount).toBe(1);
  });

  it('segmentRoundsMarker reports crossing + correctness directly', () => {
    const marker = { center: [0, 10, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1, type: 'flag', side: 'left' };
    const axis = _internal.gateAxis(marker);
    // No forward crossing:
    expect(_internal.segmentRoundsMarker(marker, axis, [0, 9, 0], [0, 9.5, 0]).crossed).toBe(false);
    // Forward crossing on the correct (right, +x) side:
    const good = _internal.segmentRoundsMarker(marker, axis, [1.5, 9.9, 0], [1.5, 10.1, 0]);
    expect(good.crossed).toBe(true);
    expect(good.correct).toBe(true);
    // Forward crossing on the wrong (left, -x) side:
    const bad = _internal.segmentRoundsMarker(marker, axis, [-1.5, 9.9, 0], [-1.5, 10.1, 0]);
    expect(bad.crossed).toBe(true);
    expect(bad.correct).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// FEAT-6: RaceTracker.rewindTarget() — rewind spawn pose for last-passed gate
// ---------------------------------------------------------------------------

describe('RaceTracker rewindTarget()', () => {
  // Straight 3-gate course along +y, gates at y = 0, 10, 20.
  // All gates face +y so their axis is (0, 1, 0). The "approach side" is the
  // -y half-space, so the rewind spawn should be 6 m BEHIND the gate on the
  // -y side, i.e. at (gate.center[1] - 6).
  let course;
  let tracker;
  beforeEach(() => {
    course = straightCourse(); // 3 gates at y=0, y=10, y=20
    tracker = new RaceTracker(course, null);
  });

  it('returns null when no gates are loaded', () => {
    const t = new RaceTracker([], null);
    expect(t.rewindTarget()).toBeNull();
  });

  it('returns null before any gate has been passed (nextGate===0, no lap running)', () => {
    // Nothing flown yet — no last gate to rewind to.
    expect(tracker.rewindTarget()).toBeNull();
  });

  it('returns a valid pose near gate 0 when gate 0 was just passed (nextGate===1)', () => {
    flyThrough(tracker, course[0], 1000); // passes gate 0, nextGate → 1
    expect(tracker.nextGate).toBe(1);

    const target = tracker.rewindTarget();
    expect(target).not.toBeNull();
    // Position array
    expect(Array.isArray(target.position)).toBe(true);
    expect(target.position).toHaveLength(3);
    // Spawned BEFORE gate 0 (which is at y=0): should be at roughly y = -6
    // (6 m behind the gate plane on the approach side).
    const [spawnX, spawnY, spawnZ] = target.position;
    expect(spawnX).toBeCloseTo(0, 1); // gate is centered on x=0
    expect(spawnY).toBeCloseTo(-6, 1); // 6 m behind the gate along -y
    expect(spawnZ).toBeCloseTo(0, 1); // gate center z = 0
    // yaw_rad must be a finite number
    expect(typeof target.yaw_rad).toBe('number');
    expect(Number.isFinite(target.yaw_rad)).toBe(true);
  });

  it('returns a pose near gate 2 and facing gate 3 after passing gate 2 (nextGate===2)', () => {
    flyThrough(tracker, course[0], 1000); // nextGate → 1
    flyThrough(tracker, course[1], 3000); // passes gate 1, nextGate → 2

    expect(tracker.nextGate).toBe(2);
    const target = tracker.rewindTarget();
    expect(target).not.toBeNull();

    const [, spawnY] = target.position;
    // Gate 1 is at y=10; spawn 6 m behind it along -y → y ≈ 4
    expect(spawnY).toBeCloseTo(4, 1);

    // yaw should face toward gate 2 (at y=20) from the spawn (y≈4) along +y:
    // dx = 0, dy = 20 - 4 = 16 → atan2(0, 16) ≈ 0
    expect(target.yaw_rad).toBeCloseTo(0, 2);
  });

  it('does NOT mutate nextGate, lapStartMs, or splits', () => {
    flyThrough(tracker, course[0], 1000); // nextGate=1, lapStartMs=1000
    flyThrough(tracker, course[1], 3000); // nextGate=2, splits=[2000]

    const nextBefore = tracker.nextGate;
    const lapStartBefore = tracker.lapStartMs;
    const splitsBefore = tracker.splits.slice();

    tracker.rewindTarget(); // must be read-only

    expect(tracker.nextGate).toBe(nextBefore);
    expect(tracker.lapStartMs).toBe(lapStartBefore);
    expect(tracker.splits).toEqual(splitsBefore);
  });

  it('yaw_rad points from the spawn toward the next gate (geometry)', () => {
    // Fly through gate 0 so nextGate = 1.
    flyThrough(tracker, course[0], 1000);
    const target = tracker.rewindTarget();
    expect(target).not.toBeNull();

    const [sx, sy] = target.position;
    // Next gate (idx 1) is at (0, 10, 0).
    const dx = course[1].center[0] - sx; // 0 - 0 = 0
    const dy = course[1].center[1] - sy; // 10 - (-6) = 16
    const expectedYaw = Math.atan2(dx, dy); // atan2(0, 16) ≈ 0
    expect(target.yaw_rad).toBeCloseTo(expectedYaw, 4);
  });

  it('accepts a custom BACK_M distance and adjusts spawn accordingly', () => {
    flyThrough(tracker, course[0], 1000); // last gate = gate 0 at y=0
    // Gate 0 axis is (0,1,0); BACK_M=3 → spawn at y = 0 - 3 = -3
    const target = tracker.rewindTarget(3);
    expect(target).not.toBeNull();
    expect(target.position[1]).toBeCloseTo(-3, 1);
  });
});
