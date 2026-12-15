import { describe, expect, it } from 'vitest';
import { sampleAt } from './ghost.js';
import { RaceTracker } from './race.js';
import { RaceTrace } from './race-trace.js';

const gate = y => ({ center: [0, y, 5], radius_m: 2, yaw_rad: 0 });
const create = (...ys) => new RaceTracker(ys.map(gate), null, { separateStart: true });
function sample(tracker, trace, y, ms, rule = 'strict') {
  const event = tracker.update([0, y, 5], ms, rule);
  const position = { x: 0, y, z: 5 };
  const orientation = { x: 0, y: 0, z: Math.sin(ms / 1000), w: Math.cos(ms / 1000) };
  trace.update({ position, orientation }, ms, event);
  return event;
}

describe('gate crossing order and time', () => {
  it.each([20, 30, 50, 60, 90, 120, 144, 240])('times a 23 m/s pass at %i Hz', hz => {
    const race = create(0, 5, 11), trace = new RaceTrace();
    for (let frame = 0; frame < hz; frame++) {
      const ms = Math.round(frame * 1000 / hz);
      if (sample(race, trace, 0.023 * ms - 0.7, ms).lapCompleted) break;
    }
    // Absolute crossings at 30.435, 247.826 and 508.696 ms.
    expect(trace.originMs).toBe(30);
    expect(race.lastSplits).toEqual([218, 479]);
    const ghost = trace.compact(10);
    expect(ghost.length).toBeLessThanOrEqual(10);
    for (const [t, y] of [[0, 0], [0.218, 5], [0.479, 11]]) {
      const pose = ghost.find(p => p.t === t);
      expect(pose.position.y).toBeCloseTo(y, 8);
      expect(Math.hypot(pose.orientation.z, pose.orientation.w)).toBeCloseTo(1, 5);
    }
    expect(ghost.every((p, i) => !i || p.t > ghost[i - 1].t)).toBe(true);
  });

  it('pins all three intersections in one long frame, including both ghost endpoints', () => {
    const race = create(0, 5, 11), trace = new RaceTrace();
    sample(race, trace, -1, 200);
    const event = sample(race, trace, 12, 850);
    expect(event).toMatchObject({ gateCredits: 3, started: true, lapCompleted: true, rawMs: 550 });
    expect(race.lastSplits).toEqual([250, 550]);
    expect(trace.compact().map(p => p.t)).toEqual([0, 0.25, 0.55]);
  });

  it('rejects reverse-order gates even within one frame and applies +5s at the real finish', () => {
    for (const rule of ['strict', '+5s']) {
      const race = create(0, 11, 5), trace = new RaceTrace();
      sample(race, trace, -1, 0, rule);
      sample(race, trace, 1, 100, rule);
      const event = sample(race, trace, 12, 650, rule);
      if (rule === 'strict') {
        expect(event.lapCompleted).toBe(false);
        expect(race.nextGate).toBe(2);
      } else {
        expect(event).toMatchObject({ lapCompleted: true, missedGates: 1, lapMs: 5250 });
      }
    }
  });

  it('never draws a timed path through a break in telemetry', () => {
    const race = create(0, 5), trace = new RaceTrace();
    sample(race, trace, -1, 0);
    sample(race, trace, 1, 100);
    race.breakSegment();
    expect(sample(race, trace, 7, 300).lapCompleted).toBe(false);
    sample(race, trace, 4, 500);
    expect(sample(race, trace, 6, 700).rawMs).toBe(550);
  });

  it('cuts the transit between timed point-to-point laps without flying a phantom return', () => {
    const race = create(0, 5), trace = new RaceTrace();
    for (const [y, ms] of [[-1, 0], [1, 200], [6, 700], [-1, 4900], [1, 5100], [6, 5600]]) {
      const event = sample(race, trace, y, ms);
      if (event.lapCompleted) trace.pauseBetweenLaps();
    }
    const ghost = trace.compact();
    expect(race.rawTotalMs).toBe(1000);
    expect(ghost.at(-1).t).toBe(1);
    expect(trace.originMs).toBe(4500);
    expect(sampleAt(ghost, 0.499).position.y).toBeCloseTo(4.99);
    expect(sampleAt(ghost, 0.500).position.y).toBeCloseTo(0);
    expect(sampleAt(ghost, 0.501).position.y).toBeCloseTo(0.01);
  });

  it('rolls a closed loop onto its exact finish pose', () => {
    const race = new RaceTracker([gate(0), gate(5)]), trace = new RaceTrace();
    sample(race, trace, -1, 0);
    sample(race, trace, 6, 700);
    trace.rollover(race.lapStartMs);
    sample(race, trace, 4, 900);
    sample(race, trace, 6, 1300);
    const ghost = trace.compact();
    expect(ghost[0]).toMatchObject({ t: 0, position: { y: 5 } });
    expect(ghost.at(-1)).toMatchObject({ t: 0.5, position: { y: 5 } });
  });
});
