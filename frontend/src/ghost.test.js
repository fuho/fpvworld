import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  poseFromState, appendSample, newBuffer, runDuration, runDistance,
  slerp, findSampleIndex, sampleAt, isBetterRun,
  serializeRun, deserializeRun, loadRuns, saveRuns, decimateRun,
  LEADERBOARD_GHOST_MAX_SAMPLES, GhostController,
} from './ghost.js';

// Identity quaternion helper.
const Q0 = { x: 0, y: 0, z: 0, w: 1 };
// Sanity sentinel for the max-samples constant.
const MAX_SAMPLES_SENTINEL = 30000;

function state(x, y, z, q = Q0) {
  return { position: { x, y, z }, orientation: q };
}

// Build a simple straight-line run: one sample every `dt` seconds moving +x.
function lineRun(n, dt = 0.02, speed = 1) {
  const buf = newBuffer(0);
  for (let k = 0; k < n; k++) {
    const t = k * dt;
    appendSample(buf, poseFromState(state(speed * t, 0, 0), t), dt - 1e-9);
  }
  return buf;
}

describe('poseFromState', () => {
  it('extracts a plain pose with timestamp', () => {
    const p = poseFromState(state(1, 2, 3, { x: 0.1, y: 0.2, z: 0.3, w: 0.9 }), 1.5);
    expect(p).toEqual({
      t: 1.5,
      position: { x: 1, y: 2, z: 3 },
      orientation: { x: 0.1, y: 0.2, z: 0.3, w: 0.9 },
    });
  });

  it('returns null for incomplete state', () => {
    expect(poseFromState(null, 0)).toBeNull();
    expect(poseFromState({ position: { x: 0, y: 0, z: 0 } }, 0)).toBeNull();
    expect(poseFromState({ orientation: Q0 }, 0)).toBeNull();
  });
});

describe('appendSample', () => {
  it('rebases the first sample to t = 0', () => {
    const buf = newBuffer(10);
    appendSample(buf, poseFromState(state(0, 0, 0), 10));
    expect(buf).toHaveLength(1);
    expect(buf[0].t).toBe(0);
  });

  it('rebases later samples against the run start', () => {
    const buf = newBuffer(10);
    appendSample(buf, poseFromState(state(0, 0, 0), 10));
    appendSample(buf, poseFromState(state(1, 0, 0), 10.5), 0.02);
    expect(buf).toHaveLength(2);
    expect(buf[1].t).toBeCloseTo(0.5, 6);
  });

  it('rate-limits with minDt', () => {
    const buf = newBuffer(0);
    appendSample(buf, poseFromState(state(0, 0, 0), 0), 0.02);
    // Too soon: dropped.
    const stored = appendSample(buf, poseFromState(state(1, 0, 0), 0.01), 0.02);
    expect(stored).toBe(false);
    expect(buf).toHaveLength(1);
    // Far enough: kept.
    expect(appendSample(buf, poseFromState(state(1, 0, 0), 0.03), 0.02)).toBe(true);
    expect(buf).toHaveLength(2);
  });

  it('honours the maxSamples cap', () => {
    const buf = newBuffer(0);
    appendSample(buf, poseFromState(state(0, 0, 0), 0), 0, 2);
    appendSample(buf, poseFromState(state(1, 0, 0), 0.1), 0, 2);
    const stored = appendSample(buf, poseFromState(state(2, 0, 0), 0.2), 0, 2);
    expect(stored).toBe(false);
    expect(buf).toHaveLength(2);
  });

  it('ignores null poses', () => {
    const buf = newBuffer(0);
    expect(appendSample(buf, null)).toBe(false);
    expect(buf).toHaveLength(0);
  });

  it('rate-limits correctly when _t0 is absent (plain array, sliced, deserialized ghost)', () => {
    // Simulate a buffer without _t0 — e.g. a sliced or JSON-deserialized ghost.
    // Without the guard, samples._t0 is undefined, pose.t - undefined = NaN,
    // and (NaN < minDt) is always false, so the rate-limiter is silently bypassed
    // and EVERY sample gets appended.
    const buf = [{ t: 0, position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }];
    // Confirm there is no _t0 on this buffer.
    expect(buf._t0).toBeUndefined();

    const minDt = 0.02;
    // Fire samples 1 ms apart — all should be dropped by the rate-limiter.
    const pose1 = poseFromState(state(1, 0, 0), 0.001);
    const pose2 = poseFromState(state(2, 0, 0), 0.002);
    const pose3 = poseFromState(state(3, 0, 0), 0.003);
    const r1 = appendSample(buf, pose1, minDt);
    const r2 = appendSample(buf, pose2, minDt);
    const r3 = appendSample(buf, pose3, minDt);

    // All three are below minDt threshold — rate-limiter must suppress them.
    expect(r1).toBe(false);
    expect(r2).toBe(false);
    expect(r3).toBe(false);
    // Buffer must still hold only the original seed sample.
    expect(buf).toHaveLength(1);

    // A sample far enough past minDt MUST be accepted.
    const poseFar = poseFromState(state(4, 0, 0), 0.05);
    expect(appendSample(buf, poseFar, minDt)).toBe(true);
    expect(buf).toHaveLength(2);
  });
});

describe('runDuration / runDistance', () => {
  it('duration is the last timestamp', () => {
    const buf = lineRun(5, 0.02);
    expect(runDuration(buf)).toBeCloseTo(0.08, 6);
    expect(runDuration([])).toBe(0);
  });

  it('distance sums the path segments', () => {
    const buf = lineRun(5, 0.02, 10); // 10 m/s along +x, 4 segments * 0.2 m
    expect(runDistance(buf)).toBeCloseTo(0.8, 6);
    expect(runDistance([])).toBe(0);
    expect(runDistance([{ position: { x: 0, y: 0, z: 0 } }])).toBe(0);
  });
});

describe('slerp', () => {
  it('returns the endpoints at t=0 and t=1', () => {
    const a = Q0;
    const b = { x: 0, y: 0, z: Math.sin(Math.PI / 4), w: Math.cos(Math.PI / 4) }; // 90° about z
    expect(slerp(a, b, 0)).toMatchObject({ w: 1 });
    const end = slerp(a, b, 1);
    expect(end.z).toBeCloseTo(b.z, 6);
    expect(end.w).toBeCloseTo(b.w, 6);
  });

  it('produces a unit quaternion halfway (45° about z)', () => {
    const a = Q0;
    const b = { x: 0, y: 0, z: Math.sin(Math.PI / 4), w: Math.cos(Math.PI / 4) };
    const mid = slerp(a, b, 0.5);
    const len = Math.hypot(mid.x, mid.y, mid.z, mid.w);
    expect(len).toBeCloseTo(1, 6);
    // Halfway between 0° and 90° is 45° about z.
    expect(mid.z).toBeCloseTo(Math.sin(Math.PI / 8), 4);
    expect(mid.w).toBeCloseTo(Math.cos(Math.PI / 8), 4);
  });

  it('takes the short way around the double cover', () => {
    const a = Q0;
    const b = { x: 0, y: 0, z: 0, w: -1 }; // same rotation as a, opposite sign
    const mid = slerp(a, b, 0.5);
    // Should stay near identity, not swing to a 360° detour.
    expect(Math.abs(mid.w)).toBeCloseTo(1, 6);
  });

  it('falls back to NLERP for near-parallel inputs', () => {
    const a = Q0;
    const b = { x: 1e-5, y: 0, z: 0, w: 1 };
    const mid = slerp(a, b, 0.5);
    const len = Math.hypot(mid.x, mid.y, mid.z, mid.w);
    expect(len).toBeCloseTo(1, 6);
  });
});

describe('findSampleIndex', () => {
  it('binary-searches the last index at or before t', () => {
    const buf = lineRun(5, 0.02); // t = 0, .02, .04, .06, .08
    expect(findSampleIndex(buf, -1)).toBe(-1);
    expect(findSampleIndex(buf, 0)).toBe(0);
    expect(findSampleIndex(buf, 0.03)).toBe(1);
    expect(findSampleIndex(buf, 0.08)).toBe(4);
    expect(findSampleIndex(buf, 5)).toBe(4);
  });
});

describe('sampleAt', () => {
  it('clamps to the endpoints outside the recorded span', () => {
    const buf = lineRun(5, 0.02, 10);
    expect(sampleAt(buf, -1).position.x).toBeCloseTo(0, 6);
    expect(sampleAt(buf, 100).position.x).toBeCloseTo(buf[buf.length - 1].position.x, 6);
  });

  it('linearly interpolates position by timestamp', () => {
    const buf = lineRun(5, 0.02, 10); // x = 10 * t
    // Halfway between t=0.02 (x=0.2) and t=0.04 (x=0.4) -> x = 0.3.
    expect(sampleAt(buf, 0.03).position.x).toBeCloseTo(0.3, 6);
  });

  it('slerps orientation between samples', () => {
    const buf = newBuffer(0);
    appendSample(buf, poseFromState(state(0, 0, 0, Q0), 0), 0);
    const q90 = { x: 0, y: 0, z: Math.sin(Math.PI / 4), w: Math.cos(Math.PI / 4) };
    appendSample(buf, poseFromState(state(0, 0, 0, q90), 1), 0);
    const mid = sampleAt(buf, 0.5).orientation;
    expect(mid.z).toBeCloseTo(Math.sin(Math.PI / 8), 4);
    expect(mid.w).toBeCloseTo(Math.cos(Math.PI / 8), 4);
  });

  it('returns null for an empty run', () => {
    expect(sampleAt([], 0)).toBeNull();
  });
});

describe('isBetterRun', () => {
  it('any valid run beats no incumbent', () => {
    expect(isBetterRun(lineRun(3, 0.02, 10), null)).toBe(true);
  });

  it('rejects runs shorter than two samples', () => {
    expect(isBetterRun(lineRun(1), null)).toBe(false);
    expect(isBetterRun([], lineRun(3, 0.02, 10))).toBe(false);
  });

  it('a longer-travelled run wins', () => {
    const far = lineRun(10, 0.02, 10); // travels further
    const near = lineRun(3, 0.02, 10);
    expect(isBetterRun(far, near)).toBe(true);
    expect(isBetterRun(near, far)).toBe(false);
  });

  it('breaks distance ties on duration', () => {
    // Same path/distance but one sampled over a longer time span.
    const a = newBuffer(0);
    appendSample(a, poseFromState(state(0, 0, 0), 0), 0);
    appendSample(a, poseFromState(state(1, 0, 0), 1), 0);
    const b = newBuffer(0);
    appendSample(b, poseFromState(state(0, 0, 0), 0), 0);
    appendSample(b, poseFromState(state(1, 0, 0), 2), 0);
    expect(isBetterRun(b, a)).toBe(true); // b lasts longer, same distance
  });
});

describe('serialize / deserialize', () => {
  it('round-trips a run with its header', () => {
    const buf = lineRun(4, 0.02, 10);
    const raw = serializeRun(buf, 'cinelog35');
    const back = deserializeRun(raw);
    expect(back.droneName).toBe('cinelog35');
    expect(back.samples).toHaveLength(4);
    expect(back.distance).toBeCloseTo(runDistance(buf), 6);
    expect(back.duration).toBeCloseTo(runDuration(buf), 6);
  });

  it('deserialize returns null on garbage', () => {
    expect(deserializeRun('not json')).toBeNull();
    expect(deserializeRun('{"nope":1}')).toBeNull();
  });
});

describe('loadRuns / saveRuns', () => {
  function memStore(initial = {}) {
    const m = { ...initial };
    return {
      getItem: (k) => (k in m ? m[k] : null),
      setItem: (k, v) => { m[k] = String(v); },
      removeItem: (k) => { delete m[k]; },
    };
  }

  it('persists and reloads last + best for a named course', () => {
    const store = memStore();
    const run = { droneName: 'x', samples: lineRun(3, 0.02, 10) };
    expect(saveRuns('Azores Loop', { last: run, best: run }, store)).toBe(true);
    const loaded = loadRuns('Azores Loop', store);
    expect(loaded.last.samples).toHaveLength(3);
    expect(loaded.best.samples).toHaveLength(3);
  });

  it('keeps different courses isolated (per-course keying)', () => {
    const store = memStore();
    const run = { droneName: 'x', samples: lineRun(3, 0.02, 10) };
    saveRuns('Course A', { last: run, best: null }, store);
    saveRuns('Course B', { last: null, best: run }, store);
    const a = loadRuns('Course A', store);
    const b = loadRuns('Course B', store);
    expect(a.last).not.toBeNull();
    expect(a.best).toBeNull();
    expect(b.last).toBeNull();
    expect(b.best).not.toBeNull();
  });

  it('returns nulls when nothing stored', () => {
    expect(loadRuns('any', memStore())).toEqual({ last: null, best: null });
  });

  it('survives a corrupt store entry', () => {
    const store = memStore({ 'ghost_runs_v2:MyTrack': '{{bad' });
    expect(loadRuns('MyTrack', store)).toEqual({ last: null, best: null });
  });

  it('saveRuns reports failure when storage throws', () => {
    const throwing = {
      getItem: () => null,
      setItem: () => { throw new Error('quota'); },
      removeItem: () => {},
    };
    expect(saveRuns('x', { last: null, best: null }, throwing)).toBe(false);
  });

  it('migrates v1 data to v2 under the "default" key on first load', () => {
    const store = memStore();
    // Simulate a v1 entry.
    const run = { droneName: 'x', samples: lineRun(3, 0.02, 10) };
    store.setItem('ghost_runs_v1', JSON.stringify({ last: run, best: run }));

    // loadRuns for any course triggers migration.
    const loaded = loadRuns('default', store);
    expect(loaded.last).not.toBeNull(); // migrated v1 data available under "default"
    expect(store.getItem('ghost_runs_v1')).toBeNull(); // v1 key removed after migration
  });
});

describe('decimateRun', () => {
  it('returns the same array (copy) when already below the cap', () => {
    const buf = lineRun(10, 0.02, 1);
    const out = decimateRun(buf, 20);
    expect(out).toHaveLength(10);
    expect(out).not.toBe(buf); // new array
  });

  it('returns empty array for null/empty input', () => {
    expect(decimateRun(null, 10)).toEqual([]);
    expect(decimateRun([], 10)).toEqual([]);
  });

  it('reduces a large run to at most maxSamples', () => {
    const buf = lineRun(1000, 0.02, 1);
    const out = decimateRun(buf, 100);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.length).toBe(100);
  });

  it('always keeps first and last samples', () => {
    const buf = lineRun(500, 0.02, 1);
    const out = decimateRun(buf, 50);
    expect(out[0]).toEqual(buf[0]);
    expect(out[out.length - 1]).toEqual(buf[buf.length - 1]);
  });

  it('LEADERBOARD_GHOST_MAX_SAMPLES is exported and reasonable', () => {
    expect(typeof LEADERBOARD_GHOST_MAX_SAMPLES).toBe('number');
    expect(LEADERBOARD_GHOST_MAX_SAMPLES).toBeGreaterThan(0);
    expect(LEADERBOARD_GHOST_MAX_SAMPLES).toBeLessThanOrEqual(MAX_SAMPLES_SENTINEL);
  });
});

describe('newBuffer and buffer state', () => {
  it('creates a fresh buffer with _t0 set', () => {
    const buf = newBuffer(123.456);
    expect(buf).toBeInstanceOf(Array);
    expect(buf).toHaveLength(0);
    expect(buf._t0).toBe(123.456);
  });

  it('buffer with _t0 can rebase samples correctly', () => {
    const buf = newBuffer(100);
    appendSample(buf, poseFromState(state(0, 0, 0), 100), 0);
    appendSample(buf, poseFromState(state(1, 0, 0), 150), 0);
    // First sample rebased to t=0, second to t=50.
    expect(buf[0].t).toBe(0);
    expect(buf[1].t).toBeCloseTo(50, 6);
  });
});

describe('sampleAt edge cases', () => {
  it('handles null input', () => {
    expect(sampleAt(null, 0)).toBeNull();
    expect(sampleAt(undefined, 0)).toBeNull();
  });

  it('returns same pose when querying at exact sample timestamp', () => {
    const buf = lineRun(3, 0.02);
    const pose = sampleAt(buf, 0.04);
    expect(pose.position.x).toBeCloseTo(buf[2].position.x, 6);
    expect(pose.orientation).toEqual(buf[2].orientation);
  });

  it('interpolates correctly between two samples', () => {
    const buf = newBuffer(0);
    appendSample(buf, poseFromState(state(0, 0, 0, Q0), 0), 0);
    appendSample(buf, poseFromState(state(10, 0, 0, Q0), 1), 0);
    // At t=0.5 (halfway), should be at x=5.
    const mid = sampleAt(buf, 0.5);
    expect(mid.position.x).toBeCloseTo(5, 6);
  });

  it('single-sample buffer returns cloned pose at its timestamp', () => {
    const buf = newBuffer(0);
    appendSample(buf, poseFromState(state(7, 8, 9), 0), 0);
    const pose = sampleAt(buf, 0);
    expect(pose.position).toEqual({ x: 7, y: 8, z: 9 });
    expect(pose).not.toBe(buf[0]); // must be a clone, not the same object
  });

  it('clamps t before the first sample', () => {
    const buf = lineRun(3, 0.02);
    const pose = sampleAt(buf, -1);
    expect(pose.position.x).toBeCloseTo(buf[0].position.x, 6);
  });

  it('clamps t after the last sample', () => {
    const buf = lineRun(3, 0.02);
    const pose = sampleAt(buf, 1000);
    expect(pose.position.x).toBeCloseTo(buf[buf.length - 1].position.x, 6);
  });
});

describe('runDistance with various paths', () => {
  it('zero-distance run (all at one position)', () => {
    const buf = newBuffer(0);
    appendSample(buf, poseFromState(state(5, 5, 5), 0), 0);
    appendSample(buf, poseFromState(state(5, 5, 5), 0.1), 0);
    expect(runDistance(buf)).toBeCloseTo(0, 6);
  });

  it('3D path distance (pythagorean sum)', () => {
    const buf = newBuffer(0);
    appendSample(buf, poseFromState(state(0, 0, 0), 0), 0);
    appendSample(buf, poseFromState(state(1, 0, 0), 0.1), 0); // 1 meter
    appendSample(buf, poseFromState(state(1, 1, 0), 0.2), 0); // +1 meter
    appendSample(buf, poseFromState(state(1, 1, 1), 0.3), 0); // +1 meter
    expect(runDistance(buf)).toBeCloseTo(3, 6);
  });

  it('large number of samples without overflow', () => {
    const buf = newBuffer(0);
    for (let i = 0; i < 1000; i++) {
      appendSample(buf, poseFromState(state(i, 0, 0), i * 0.01), 0);
    }
    // 999 segments of 1 meter each = 999 meters.
    expect(runDistance(buf)).toBeCloseTo(999, 6);
  });
});

describe('slerp advanced cases', () => {
  it('slerp with identical quaternions', () => {
    const q = { x: 0.1, y: 0.2, z: 0.3, w: Math.sqrt(1 - 0.01 - 0.04 - 0.09) };
    const result = slerp(q, q, 0.5);
    expect(result.x).toBeCloseTo(q.x, 4);
    expect(result.y).toBeCloseTo(q.y, 4);
    expect(result.z).toBeCloseTo(q.z, 4);
    expect(result.w).toBeCloseTo(q.w, 4);
  });

  it('slerp normalizes the result quaternion', () => {
    const a = { x: 1, y: 0, z: 0, w: 0 }; // normalized
    const b = { x: 0, y: 1, z: 0, w: 0 }; // normalized
    const mid = slerp(a, b, 0.5);
    const len = Math.hypot(mid.x, mid.y, mid.z, mid.w);
    expect(len).toBeCloseTo(1, 6);
  });

  it('slerp at t=0 returns a copy', () => {
    const a = { x: 1, y: 0, z: 0, w: 0 };
    const result = slerp(a, Q0, 0);
    expect(result.x).toBeCloseTo(a.x, 6);
    // Result should not be the same object.
    expect(result).not.toBe(a);
  });

  it('slerp at t=1 returns a copy of b', () => {
    const b = { x: 0, y: 1, z: 0, w: 0 };
    const result = slerp(Q0, b, 1);
    expect(result.y).toBeCloseTo(b.y, 6);
    expect(result).not.toBe(b);
  });

  it('handles near-parallel quats (NLERP fallback)', () => {
    const a = { x: 0, y: 0, z: 0, w: 1 };
    const b = { x: 1e-6, y: 0, z: 0, w: 1 };
    const result = slerp(a, b, 0.5);
    const len = Math.hypot(result.x, result.y, result.z, result.w);
    expect(len).toBeCloseTo(1, 5); // Normalized
  });

  it('takes short path on double cover (negated quat)', () => {
    const a = Q0;
    const b = { x: 0, y: 0, z: 0, w: -1 };
    const result = slerp(a, b, 0.5);
    // Should NOT swing 180° — should stay near identity.
    expect(Math.abs(result.w)).toBeGreaterThan(0.9);
  });
});

describe('findSampleIndex edge cases', () => {
  it('empty buffer returns -1', () => {
    expect(findSampleIndex([], 0)).toBe(-1);
  });

  it('single sample buffer', () => {
    const buf = lineRun(1, 0.02);
    expect(findSampleIndex(buf, -1)).toBe(-1);
    expect(findSampleIndex(buf, 0)).toBe(0);
    expect(findSampleIndex(buf, 100)).toBe(0);
  });

  it('exact match on sample timestamps', () => {
    const buf = lineRun(5, 0.02); // t = 0, .02, .04, .06, .08
    expect(findSampleIndex(buf, 0.02)).toBe(1);
    expect(findSampleIndex(buf, 0.06)).toBe(3);
  });

  it('between-sample interpolation points', () => {
    const buf = lineRun(5, 0.02);
    expect(findSampleIndex(buf, 0.01)).toBe(0); // before second sample
    expect(findSampleIndex(buf, 0.05)).toBe(2); // before fourth sample
  });
});

describe('GhostController state and course isolation', () => {
  let deps;

  beforeEach(() => {
    deps = {
      renderer: {
        addGhostDrone: vi.fn(() => true),
        updateGhostPose: vi.fn(),
        removeGhostDrone: vi.fn(),
      },
      getActiveDroneId: vi.fn(() => 'drone1'),
      getDroneName: vi.fn(() => 'MyDrone'),
    };
  });

  it('initializes with default course', () => {
    const ctrl = new GhostController(deps);
    expect(ctrl.courseName).toBe('default');
    expect(ctrl.recording).toBe(false);
    expect(ctrl.playing).toBe(false);
  });

  it('setCourseName switches course context', () => {
    const ctrl = new GhostController(deps);
    ctrl.setCourseName('Track A');
    expect(ctrl.courseName).toBe('Track A');
    ctrl.setCourseName('Track B');
    expect(ctrl.courseName).toBe('Track B');
  });

  it('setCourseName to null defaults to "default"', () => {
    const ctrl = new GhostController(deps);
    ctrl.setCourseName('Track A');
    ctrl.setCourseName(null);
    expect(ctrl.courseName).toBe('default');
  });

  it('setCourseName with same name is no-op', () => {
    const ctrl = new GhostController(deps);
    const runs1 = ctrl.lastSavedRuns;
    ctrl.setCourseName('default');
    expect(ctrl.lastSavedRuns).toBe(runs1); // same object reference
  });

  it('bestRun / lastRun return samples arrays or null', () => {
    const ctrl = new GhostController(deps);
    expect(ctrl.bestRun()).toBeNull();
    expect(ctrl.lastRun()).toBeNull();
  });

  it('setCourseName reloads runs from storage', () => {
    const ctrl = new GhostController(deps);
    const initialRuns = ctrl.lastSavedRuns;
    // Switching to a new course should call loadRuns internally.
    ctrl.setCourseName('NewCourse');
    // lastSavedRuns should be different (new course).
    // Note: without injected storage, the default storage returns empty.
    expect(ctrl.lastSavedRuns).not.toBe(initialRuns);
  });
});

describe('GhostController recording buffer logic', () => {
  let deps;

  beforeEach(() => {
    deps = {
      renderer: {
        addGhostDrone: vi.fn(() => true),
        updateGhostPose: vi.fn(),
        removeGhostDrone: vi.fn(),
      },
      getActiveDroneId: vi.fn(() => 'drone1'),
      getDroneName: vi.fn(() => 'Cinelog'),
    };
  });

  it('buffer state toggling (pure)', () => {
    const ctrl = new GhostController(deps);
    expect(ctrl.recording).toBe(false);
    expect(ctrl.buffer).toBeNull();
    // Start recording (simulate).
    ctrl.buffer = newBuffer(performance.now() / 1000);
    ctrl.recording = true;
    expect(ctrl.recording).toBe(true);
    expect(ctrl.buffer).not.toBeNull();
    // Stop recording.
    ctrl.recording = false;
    ctrl.buffer = null;
    expect(ctrl.recording).toBe(false);
    expect(ctrl.buffer).toBeNull();
  });

  it('onActiveState feeds samples to buffer when recording', () => {
    const ctrl = new GhostController(deps);
    ctrl.buffer = newBuffer(0);
    ctrl.recording = true;
    const state = { position: { x: 1, y: 2, z: 3 }, orientation: Q0 };
    const beforeCount = ctrl.buffer.length;
    ctrl.onActiveState(state, 0);
    // Sample should be appended.
    expect(ctrl.buffer.length).toBeGreaterThan(beforeCount);
  });

  it('onActiveState ignores state when not recording', () => {
    const ctrl = new GhostController(deps);
    ctrl.recording = false;
    const state = { position: { x: 1, y: 2, z: 3 }, orientation: Q0 };
    // Should not crash or throw.
    ctrl.onActiveState(state, 0);
  });
});

describe('GhostController playback buffer logic', () => {
  let deps;

  beforeEach(() => {
    deps = {
      renderer: {
        addGhostDrone: vi.fn(() => true),
        updateGhostPose: vi.fn(),
        removeGhostDrone: vi.fn(),
      },
      getActiveDroneId: vi.fn(() => 'drone1'),
      getDroneName: vi.fn(() => 'Test'),
    };
  });

  it('playback state toggling (pure)', () => {
    const ctrl = new GhostController(deps);
    expect(ctrl.playing).toBe(false);
    expect(ctrl.playRun).toBeUndefined();
    // Simulate playback start.
    ctrl.playRun = lineRun(3, 0.02);
    ctrl.playing = true;
    expect(ctrl.playing).toBe(true);
    expect(ctrl.playRun).not.toBeNull();
    // Stop playback.
    ctrl.playing = false;
    ctrl.playRun = null;
    expect(ctrl.playing).toBe(false);
    expect(ctrl.playRun).toBeNull();
  });

  it('onActiveState advances playback pose when playing', () => {
    const ctrl = new GhostController(deps);
    const validRun = lineRun(3, 0.02);
    ctrl.playRun = validRun;
    ctrl.playing = true;
    ctrl.playStartMs = 0;
    const state = { position: { x: 0, y: 0, z: 0 }, orientation: Q0 };
    ctrl.onActiveState(state, 100); // 100 ms into playback
    expect(deps.renderer.updateGhostPose).toHaveBeenCalled();
  });

  it('onActiveState loops playback when duration expires', () => {
    const ctrl = new GhostController(deps);
    const shortRun = lineRun(2, 0.02); // ~0.02 seconds
    ctrl.playRun = shortRun;
    ctrl.playing = true;
    ctrl.playStartMs = 0;
    const dur = runDuration(shortRun);
    const state = { position: { x: 0, y: 0, z: 0 }, orientation: Q0 };
    // Query well past the run duration; should loop.
    ctrl.onActiveState(state, dur * 5000); // much past the duration
    expect(deps.renderer.updateGhostPose).toHaveBeenCalled();
  });

  it('onActiveState ignores state when not playing', () => {
    const ctrl = new GhostController(deps);
    ctrl.playing = false;
    const state = { position: { x: 0, y: 0, z: 0 }, orientation: Q0 };
    // Should not crash.
    ctrl.onActiveState(state, 0);
    expect(deps.renderer.updateGhostPose).not.toHaveBeenCalled();
  });
});

describe('GhostController playback selection logic', () => {
  let deps;

  beforeEach(() => {
    deps = {
      renderer: {
        addGhostDrone: vi.fn(() => true),
        updateGhostPose: vi.fn(),
        removeGhostDrone: vi.fn(),
      },
      getActiveDroneId: vi.fn(() => 'drone1'),
      getDroneName: vi.fn(() => 'TestDrone'),
    };
  });

  it('bestRun returns samples from best run object', () => {
    const ctrl = new GhostController(deps);
    const validRun = lineRun(3, 0.02);
    ctrl.lastSavedRuns.best = { samples: validRun, droneName: 'Best' };
    expect(ctrl.bestRun()).toBe(validRun);
  });

  it('lastRun returns samples from last run object', () => {
    const ctrl = new GhostController(deps);
    const validRun = lineRun(3, 0.02);
    ctrl.lastSavedRuns.last = { samples: validRun, droneName: 'Last' };
    expect(ctrl.lastRun()).toBe(validRun);
  });

  it('bestRun returns null when none saved', () => {
    const ctrl = new GhostController(deps);
    expect(ctrl.bestRun()).toBeNull();
  });

  it('lastRun returns null when none saved', () => {
    const ctrl = new GhostController(deps);
    expect(ctrl.lastRun()).toBeNull();
  });

  it('selects best run when both available', () => {
    const ctrl = new GhostController(deps);
    const bestRun = lineRun(5, 0.02);
    const lastRun = lineRun(3, 0.02);
    ctrl.lastSavedRuns.best = { samples: bestRun };
    ctrl.lastSavedRuns.last = { samples: lastRun };
    const selected = ctrl.bestRun() || ctrl.lastRun();
    expect(selected).toBe(bestRun);
  });

  it('falls back to last run when best not available', () => {
    const ctrl = new GhostController(deps);
    const lastRun = lineRun(3, 0.02);
    ctrl.lastSavedRuns.best = null;
    ctrl.lastSavedRuns.last = { samples: lastRun };
    const selected = ctrl.bestRun() || ctrl.lastRun();
    expect(selected).toBe(lastRun);
  });
});

describe('appendSample with varying maxSamples', () => {
  it('stops appending once maxSamples reached', () => {
    const buf = newBuffer(0);
    const ok1 = appendSample(buf, poseFromState(state(0, 0, 0), 0), 0, 5);
    const ok2 = appendSample(buf, poseFromState(state(1, 0, 0), 0.1), 0, 5);
    const ok3 = appendSample(buf, poseFromState(state(2, 0, 0), 0.2), 0, 5);
    const ok4 = appendSample(buf, poseFromState(state(3, 0, 0), 0.3), 0, 5);
    const ok5 = appendSample(buf, poseFromState(state(4, 0, 0), 0.4), 0, 5);
    const ok6 = appendSample(buf, poseFromState(state(5, 0, 0), 0.5), 0, 5);
    expect(ok1).toBe(true);
    expect(ok2).toBe(true);
    expect(ok3).toBe(true);
    expect(ok4).toBe(true);
    expect(ok5).toBe(true);
    expect(ok6).toBe(false); // hit the cap
    expect(buf).toHaveLength(5);
  });
});

describe('decimateRun edge cases', () => {
  it('preserves run exactly when under cap', () => {
    const buf = lineRun(10, 0.02);
    const decimated = decimateRun(buf, 100);
    expect(decimated).toHaveLength(10);
    expect(decimated[0]).toEqual(buf[0]);
    expect(decimated[decimated.length - 1]).toEqual(buf[buf.length - 1]);
  });

  it('maintains first/last exact even with rounding', () => {
    const buf = lineRun(1000, 0.01);
    const decimated = decimateRun(buf, 101);
    expect(decimated[0]).toEqual(buf[0]);
    expect(decimated[decimated.length - 1]).toEqual(buf[buf.length - 1]);
  });

  it('decimates to exactly maxSamples', () => {
    const buf = lineRun(1000, 0.01);
    for (const maxSamples of [10, 50, 100, 500]) {
      const decimated = decimateRun(buf, maxSamples);
      expect(decimated).toHaveLength(maxSamples);
    }
  });

  it('handles maxSamples=2 (first and last)', () => {
    const buf = lineRun(100, 0.02);
    const decimated = decimateRun(buf, 2);
    expect(decimated).toHaveLength(2);
    expect(decimated[0]).toEqual(buf[0]);
    expect(decimated[1]).toEqual(buf[buf.length - 1]);
  });
});

describe('serialize/deserialize round-trip integrity', () => {
  it('preserves all metadata', () => {
    const buf = lineRun(5, 0.02, 10);
    const serialized = serializeRun(buf, 'TestDrone');
    const data = JSON.parse(serialized);
    expect(data.v).toBe(1);
    expect(data.droneName).toBe('TestDrone');
    expect(data.duration).toBeCloseTo(runDuration(buf), 6);
    expect(data.distance).toBeCloseTo(runDistance(buf), 6);
  });

  it('deserialize with missing droneName defaults gracefully', () => {
    const buf = lineRun(3, 0.02);
    const data = {
      v: 1,
      droneName: '',
      samples: buf,
    };
    const serialized = JSON.stringify(data);
    const back = deserializeRun(serialized);
    expect(back).not.toBeNull();
    expect(back.droneName).toBe('');
  });

  it('deserialize corrupt JSON returns null', () => {
    expect(deserializeRun('')).toBeNull();
    expect(deserializeRun('{')).toBeNull();
    expect(deserializeRun('null')).toBeNull();
  });

  it('deserialize missing samples field returns null', () => {
    const data = { v: 1, droneName: 'test' }; // no samples
    expect(deserializeRun(JSON.stringify(data))).toBeNull();
  });

  it('deserialize non-array samples returns null', () => {
    const data = { v: 1, droneName: 'test', samples: 'not an array' };
    expect(deserializeRun(JSON.stringify(data))).toBeNull();
  });
});

describe('loadRuns/saveRuns with mock storage', () => {
  function memStore(initial = {}) {
    const m = { ...initial };
    return {
      getItem: (k) => (k in m ? m[k] : null),
      setItem: (k, v) => { m[k] = String(v); },
      removeItem: (k) => { delete m[k]; },
    };
  }

  it('saves and loads with different course names', () => {
    const store = memStore();
    const run = { samples: lineRun(3, 0.02, 10), droneName: 'x' };
    saveRuns('Course1', { last: run, best: null }, store);
    saveRuns('Course2', { last: null, best: run }, store);
    const c1 = loadRuns('Course1', store);
    const c2 = loadRuns('Course2', store);
    expect(c1.last).not.toBeNull();
    expect(c1.best).toBeNull();
    expect(c2.last).toBeNull();
    expect(c2.best).not.toBeNull();
  });

  it('migration from v1 only happens once', () => {
    const store = memStore();
    const run = { samples: lineRun(3, 0.02, 10) };
    store.setItem('ghost_runs_v1', JSON.stringify({ last: run, best: null }));
    // First load migrates v1 → v2.
    loadRuns('default', store);
    expect(store.getItem('ghost_runs_v1')).toBeNull();
    // Second load should not crash.
    loadRuns('default', store);
  });

  it('saveRuns fails gracefully when storage is full', () => {
    const throwing = {
      getItem: () => null,
      setItem: () => { throw new Error('quota'); },
      removeItem: () => {},
    };
    const run = { samples: lineRun(3, 0.02, 10) };
    const result = saveRuns('x', { last: run }, throwing);
    expect(result).toBe(false);
  });

  it('loadRuns with null storage', () => {
    const result = loadRuns('x', null);
    expect(result).toEqual({ last: null, best: null });
  });
});

describe('isBetterRun with edge cases', () => {
  it('null candidate and null best both handled', () => {
    expect(isBetterRun(null, null)).toBe(false);
    expect(isBetterRun([], null)).toBe(false);
  });

  it('short candidate runs are never better', () => {
    const shortRun = lineRun(1, 0.02);
    const okRun = lineRun(3, 0.02);
    expect(isBetterRun(shortRun, okRun)).toBe(false);
  });

  it('distance comparison tolerance (within 1e-6)', () => {
    const buf1 = newBuffer(0);
    const buf2 = newBuffer(0);
    // Make two runs with near-identical distance.
    appendSample(buf1, poseFromState(state(0, 0, 0), 0), 0);
    appendSample(buf1, poseFromState(state(1, 0, 0), 1), 0);
    appendSample(buf2, poseFromState(state(0, 0, 0), 0), 0);
    appendSample(buf2, poseFromState(state(1 + 1e-8, 0, 0), 1), 0);
    // Distances differ by ~1e-8, which is within tolerance, so ties on duration.
    const result = isBetterRun(buf2, buf1);
    // buf2 is not better (same distance, same duration).
    expect(result).toBe(false);
  });
});
