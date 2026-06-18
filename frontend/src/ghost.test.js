import { describe, it, expect } from 'vitest';
import {
  poseFromState, appendSample, newBuffer, runDuration, runDistance,
  slerp, findSampleIndex, sampleAt, isBetterRun,
  serializeRun, deserializeRun, loadRuns, saveRuns, decimateRun,
  LEADERBOARD_GHOST_MAX_SAMPLES,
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
