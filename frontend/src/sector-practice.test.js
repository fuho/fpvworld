import { describe, expect, it } from 'vitest';
import { sectorGhost, sectorPlan, SectorPractice } from './sector-practice.js';

const gates = [0, 20, 40, 60].map(y => ({ center: [0, y, 4], yaw_rad: 0, radius_m: 2 }));
const state = y => ({
  position: { x: 0, y, z: 4 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, armed: true,
});
const lap = {
  splits: [2000, 5400, 9000],
  ghost: [0, 2, 4, 6, 8, 9].map(t => ({ ...state(t * 3), t })),
};

describe('practice suggestions', () => {
  it('finds the biggest individual loss, not the longest leg or cumulative loss', () => {
    const prior = { splits: [1500, 3800, 7000], ghost: lap.ghost };
    const plan = sectorPlan(gates, lap, prior);
    expect(plan.suggested).toBe(1);
    expect(plan.loss).toBe(true);
    expect(plan.sectors.map(s => s.deltaMs)).toEqual([500, 1100, 400]);
    expect(plan.sectors[1]).toMatchObject({ targetMs: 2300, from: 1500, to: 3800 });
    expect(plan.sectors[1].samples).toBe(prior.ghost);
  });

  it('uses the longest flown leg if there is no prior clean run or every leg improved', () => {
    for (const prior of [null, { splits: [5] }, { splits: [1000, 2000, 5000], missedGates: 1 },
      { splits: [2300, 6300, 9999] }]) {
      const plan = sectorPlan(gates, lap, prior);
      expect(plan.loss).toBe(false);
      expect(plan.suggested).toBe(2);
      expect(plan.sectors[2].targetMs).toBe(3600);
    }
  });

  it('never promotes assisted, cut, mismatched or invalid splits', () => {
    for (const bad of [{ practiceReason: 'Rewind' }, { missedGates: 1 }, { timePenaltyMs: 5 },
      { splits: [] }, { splits: [1, NaN, 5] }, { splits: [0, 1, 2] }, { splits: [1, 1, 2] }]) {
      expect(sectorPlan(gates, { ...lap, ...bad })).toBeNull();
    }
  });
});

describe('practice ghosts', () => {
  it('interpolates and rebases boundaries without changing stored poses', () => {
    const before = JSON.stringify(lap);
    const ghost = sectorGhost({ samples: lap.ghost, from: 1500, to: 4500 });
    expect(ghost.map(p => p.t)).toEqual([0, 0.5, 2.5, 3]);
    expect(ghost.map(p => p.position.y)).toEqual([4.5, 6, 12, 13.5]);
    expect(sectorGhost({ samples: lap.ghost, from: 2500, to: 2600 }).map(p => p.t)).toEqual([0, 0.1]);
    expect(JSON.stringify(lap)).toBe(before);
  });

  it('degrades to time only when a stored ghost is incomplete or invalid', () => {
    for (const samples of [null, [], [null, {}], lap.ghost.slice(0, 2), [...lap.ghost].reverse()]) {
      expect(sectorGhost({ samples, from: 1500, to: 4500 })).toBeNull();
    }
  });
});

describe('two-gate practice loop', () => {
  it('holds a lead-in, times only the selected sector and remembers its best over retries', () => {
    const session = new SectorPractice(sectorPlan(gates, lap), 1, 0.40);
    expect(session.nextGate).toBe(1);
    expect(session.approach.y).toBeCloseTo(7.5);
    expect(session.hold(false, 1)).toBe(true);
    expect(session.hold(true, 0.1)).toBe(true);
    expect(session.update(state(18), 1)).toBeNull();
    expect(session.hold(true, 0.4)).toBe(false);
    expect(session.hold(true, 0)).toBe(false);
    session.update(state(19), 500);
    expect(session.update(state(21), 550).started).toBe(true);
    expect(session.nextGate).toBe(2);
    session.update(state(39), 3400);
    expect(session.update(state(41), 3550).lapCompleted).toBe(true);
    expect(session.result).toMatchObject({ ms: 2950, deltaMs: -450, improved: true });
    expect(session.tracker.bestLapMs).toBeNull();
    expect(session.update(state(39), 3580)).toBeNull();
    session.stage();
    expect(session.ghost.map(p => Math.round(p.t * 1000))).toEqual([0, 25, 2875, 2950]);
    expect(session.targetMs).toBe(2950);
    session.hold(true, 0.4);
    session.update({ ...state(14), armed: false }, 7000);
    expect(session.result.reason).toBe('Disarmed');
    expect(session.record).toMatchObject({ attempts: 2, streak: 0, bestMs: 2950 });
    session.stage(0);
    expect(session.approach).toBeNull();
    expect(session.record.attempts).toBe(0);
    session.stage(1);
    expect(session.record.attempts).toBe(2);
  });
});
