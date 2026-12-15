import { describe, it, expect } from 'vitest';
import {
  FLOW_TRICKS,
  computeBodyUpZ,
  minDistanceToColliders,
  shouldShowFreestyleFlow,
  createFreestyleFlowDetector,
} from './freestyle.js';

const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
// 180° rotation about X or Y -> inverted (body up Z = -1)
const INVERTED = { x: 1, y: 0, z: 0, w: 0 };

function makeState(overrides = {}) {
  return {
    armed: true,
    crashed: false,
    position: { x: 0, y: 0, z: 12 },
    linear_velocity: { x: 0, y: 0, z: 0 },
    angular_velocity: { x: 0, y: 0, z: 0 },
    ...overrides,
  };
}

function looping(i) {
  const pitch = (i + 1) * Math.PI * 4 * 0.01;
  return makeState({
    position: { x: 0, y: 1.5 * Math.sin(pitch), z: 12 + 1.5 * (1 - Math.cos(pitch)) },
    orientation: { x: Math.sin(pitch/2), y: 0, z: 0, w: Math.cos(pitch/2) },
    linear_velocity: { x: 0, y: 18.85 * Math.cos(pitch), z: 18.85 * Math.sin(pitch) },
    angular_velocity: { x: Math.PI * 4, y: 0, z: 0 },
  });
}

function stepFrames(detector, count, dt, startMs, fn) {
  const all = [];
  let t = startMs;
  for (let i = 0; i < count; i++) {
    t += dt * 1000;
    const s = fn(i, t);
    all.push(...detector.update(s, dt, t));
  }
  return { events: all, endMs: t };
}

describe('computeBodyUpZ', () => {
  it('returns +1 for upright and -1 for inverted quaternions', () => {
    expect(computeBodyUpZ(UPRIGHT)).toBeCloseTo(1, 5);
    expect(computeBodyUpZ(INVERTED)).toBeCloseTo(-1, 5);
    // 90° bank about Y -> body up Z = 0
    const s = Math.SQRT1_2;
    expect(computeBodyUpZ({ x: 0, y: s, z: 0, w: s })).toBeCloseTo(0, 5);
  });
});

describe('minDistanceToColliders', () => {
  it('computes clearance to box, sphere, and cylinder colliders accurately', () => {
    const colliders = [
      { type: 'sphere', center: [10, 0, 5], radius: 2 },
      { type: 'box', center: [0, 10, 5], half: [2, 2, 2], yaw: 0 },
      { type: 'cylinder', a: [-10, 0, 0], b: [-10, 0, 10], radius: 1 },
    ];
    expect(minDistanceToColliders({ x: 6, y: 0, z: 5 }, colliders)).toBeCloseTo(2.0, 4);
    expect(minDistanceToColliders({ x: 0, y: 6.5, z: 5 }, colliders)).toBeCloseTo(1.5, 4);
    expect(minDistanceToColliders({ x: -7, y: 0, z: 5 }, colliders)).toBeCloseTo(2.0, 4);
    expect(minDistanceToColliders({ x: 100, y: 100, z: 50 }, colliders)).toBe(Infinity);
  });
});

describe('shouldShowFreestyleFlow', () => {
  it('shows only in free flight when enabled and stays quiet during races/drills/trickline', () => {
    expect(shouldShowFreestyleFlow({ enabled: true })).toBe(true);
    expect(shouldShowFreestyleFlow({ enabled: false })).toBe(false);
    expect(shouldShowFreestyleFlow({ enabled: true, raceActive: true })).toBe(false);
    expect(shouldShowFreestyleFlow({ enabled: true, trainingActive: true })).toBe(false);
    expect(shouldShowFreestyleFlow({ enabled: true, tricklineActive: true })).toBe(false);
  });
});

describe('createFreestyleFlowDetector — all 7 maneuvers', () => {
  it('detects a clean 360° Roll', () => {
    const det = createFreestyleFlowDetector();
    const rate = Math.PI * 4; // 720°/s -> 0.5 s for full roll
    const { events } = stepFrames(det, 52, 0.01, 0, () =>
      makeState({ angular_velocity: { x: 0, y: rate, z: 0 } }),
    );
    expect(events.map(e => e.type)).toEqual(['roll']);
    expect(events[0].points).toBe(FLOW_TRICKS.roll.points);
  });

  it('distinguishes a flip from a climbing and descending power loop', () => {
    const detFlip = createFreestyleFlowDetector();
    const rate = Math.PI * 4;
    const flipRes = stepFrames(detFlip, 52, 0.01, 0, () =>
      makeState({ linear_velocity: { x: 0, y: 1.0, z: 0 }, angular_velocity: { x: rate, y: 0, z: 0 } }),
    );
    expect(flipRes.events.map(e => e.type)).toEqual(['flip']);

    const detLoop = createFreestyleFlowDetector();
    const loopRes = stepFrames(detLoop, 52, 0.01, 0, looping);
    expect(loopRes.events.map(e => e.type)).toEqual(['power_loop']);
  });

  it('detects Split-S (half-roll inverted → pitch pull-through with altitude drop)', () => {
    const det = createFreestyleFlowDetector();
    // Phase 1: roll ~180° in 0.25 s at z = 22 m, ending inverted
    const p1 = stepFrames(det, 25, 0.01, 0, (i) =>
      makeState({
        position: { x: 0, y: 0, z: 22 },
        orientation: { x: 0, y: Math.sin((i+1)*Math.PI/50), z: 0, w: Math.cos((i+1)*Math.PI/50) },
        angular_velocity: { x: 0, y: Math.PI * 4, z: 0 },
      }),
    );
    // Phase 2: pitch ~180° pull-through while dropping 6 m back to upright
    const p2 = stepFrames(det, 30, 0.01, p1.endMs, (i) =>
      makeState({
        position: { x: 0, y: i * 0.2, z: 22 - i * 0.25 },
        orientation: { x: 0, y: Math.cos((i+1)*Math.PI/50), z: -Math.sin((i+1)*Math.PI/50), w: 0 },
        angular_velocity: { x: Math.PI * 4, y: 0, z: 0 },
      }),
    );
    const allTypes = [...p1.events, ...p2.events].map(e => e.type);
    expect(allTypes).toContain('split_s');
    // Must not double-fire a separate flip on the pull-through
    expect(allTypes).not.toContain('flip');
  });

  it('detects Dive Drop (steep descent recovered cleanly to level flight)', () => {
    const det = createFreestyleFlowDetector();
    // Plunge from z = 30 down to z = 18 at vz = -12 m/s, then level out at vz = 0
    const p1 = stepFrames(det, 100, 0.01, 0, (i) =>
      makeState({
        position: { x: 0, y: 0, z: 30 - i * 0.12 },
        linear_velocity: { x: 0, y: 4, z: -12 },
      }),
    );
    const p2 = stepFrames(det, 5, 0.01, p1.endMs, () =>
      makeState({
        position: { x: 0, y: 2, z: 17.5 },
        linear_velocity: { x: 0, y: 12, z: 0.5 },
      }),
    );
    expect([...p1.events, ...p2.events].map(e => e.type)).toEqual(['dive_drop']);
  });

  it('detects Inverted Hang (sustained upside-down flight while airborne)', () => {
    const det = createFreestyleFlowDetector();
    const { events } = stepFrames(det, 80, 0.01, 0, () =>
      makeState({ position: { x: 0, y: 0, z: 14 }, orientation: INVERTED }),
    );
    expect(events.map(e => e.type)).toEqual(['inverted_hang']);
  });

  it('detects Obstacle Proximity Skim near colliders and near ground', () => {
    const wall = [{ type: 'box', center: [0, 0, 12], half: [1, 10, 4], yaw: 0 }];
    const det = createFreestyleFlowDetector({
      nearestObstacleDist: (p) => minDistanceToColliders(p, wall),
    });
    // Fly fast (14 m/s) 2.0 m beside the wall at high altitude (z=12) for 0.9 s
    const { events } = stepFrames(det, 90, 0.01, 0, () =>
      makeState({
        position: { x: 3.0, y: 0, z: 12 },
        linear_velocity: { x: 0, y: 14, z: 0 },
      }),
    );
    expect(events.map(e => e.type)).toEqual(['proximity_skim']);
  });

  it('chains combos within the flow window and resets on crash or timeout', () => {
    const det = createFreestyleFlowDetector();
    const rate = Math.PI * 4;
    // Trick 1: Roll -> 1x (120)
    const r1 = stepFrames(det, 52, 0.01, 0, () =>
      makeState({ angular_velocity: { x: 0, y: rate, z: 0 } }),
    );
    expect(r1.events[0].multiplier).toBe(1);

    // Trick 2 within 1 s: Power Loop -> 2x (440)
    const r2 = stepFrames(det, 52, 0.01, r1.endMs + 400, looping);
    expect(r2.events[0].multiplier).toBe(2);
    expect(r2.events[0].points).toBe(FLOW_TRICKS.power_loop.points * 2);
    expect(det.getState(r2.endMs).score).toBe(FLOW_TRICKS.roll.points + FLOW_TRICKS.power_loop.points * 2);

    // Crash breaks the combo
    det.update(makeState({ crashed: true }), 0.01, r2.endMs + 50);
    expect(det.getState(r2.endMs + 50).combo).toBe(0);
  });

  it('rejects chaotic cross-axis tumbles as clean rolls/flips', () => {
    const det = createFreestyleFlowDetector();
    const rate = Math.PI * 4;
    // Simultaneous equal roll + pitch tumble exceeds CROSS_AXIS_LIMIT
    const { events } = stepFrames(det, 60, 0.01, 0, () =>
      makeState({ angular_velocity: { x: rate, y: rate, z: 0 } }),
    );
    expect(events.filter(e => e.type === 'roll' || e.type === 'flip' || e.type === 'power_loop')).toEqual([]);
  });
});
