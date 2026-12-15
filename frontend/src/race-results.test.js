import { describe, expect, it, vi } from 'vitest';
import { RaceTracker } from './race.js';
import { leaderboardMode, RaceMode } from './race-modes.js';
import { getPersonalBest, loadLeaderboard, saveLeaderboard } from './leaderboard.js';
import { scoreRace, recordRace } from './race-results.js';
import { GhostController } from './ghost.js';
import { medalFor } from './training-medals.js';

const gate = (x, y) => ({ center: [x, y, 3], radius_m: 2, tube_radius_m: 0.1, yaw_rad: 0 });
const gates = [gate(0, 0), gate(8, 3), gate(0, 6)];
const trial = { mode: RaceMode.TIME_TRIAL };
const pilot = { droneName: 'Whoop', courseName: 'Check', samples: [{ t: 0 }, { t: 1 }] };

function begin(race) {
  // Cross the start plane at 750 ms. A pass from y=1 at 1000 ms
  // to y=7 at 2167 ms crosses y=6 at 1972.5 ms, rounded to 1973.
  race.update([0, -1, 3], 500);
  expect(race.update([0, 1, 3], 1000).started).toBe(true);
}

describe('official race results', () => {
  it('uses the penalized time throughout, including after reload', () => {
    const race = new RaceTracker(gates, 7000);
    begin(race);
    const event = race.update([0, 7, 3], 2167, '+5s');
    expect(event).toMatchObject({ missedGates: 1, rawMs: 1223, timePenaltyMs: 5000, lapMs: 6223, isBest: true });
    expect(race.bestLapMs).toBe(6223);
    expect(race.lastLapMs).toBe(6223);
    const score = scoreRace(race, event, trial);
    expect(medalFor(score.lapMs, { gold: 3000, silver: 9000, bronze: 15000 })).toBe('silver');
    const board = loadLeaderboard(null);
    const record = recordRace(board, score, trial, pilot);
    expect(record.ghost).toBeUndefined();
    const store = { setItem(_, value) { this.value = value; }, getItem() { return this.value; } };
    expect(saveLeaderboard(board, store)).toBe(true);
    const persisted = getPersonalBest(loadLeaderboard(store), 'Check', trial.mode, 'Whoop');
    expect(persisted).toMatchObject({ lapMs: 6223, rawMs: 1223, timePenaltyMs: 5000, missedGates: 1, splits: [] });
  });

  it('does not replace a faster clean time, and strict still requires the skipped gate', () => {
    const race = new RaceTracker(gates, 4000);
    begin(race);
    expect(race.update([0, 7, 3], 2167, 'strict').lapCompleted).toBe(false);
    expect(race.nextGate).toBe(1);
    race.update([0, 5, 3], 2267, '+5s');
    expect(race.update([0, 7, 3], 2367, '+5s').isBest).toBe(false);
    expect(race.bestLapMs).toBe(4000);
  });

  it('credits a segment through the penultimate and final gates before checking for shortcuts', () => {
    const race = new RaceTracker([gate(0, 0), gate(0, 3), gate(0, 6)]);
    begin(race);
    const event = race.update([0, 7, 3], 2167, '+5s');
    expect(event).toMatchObject({ gateCredits: 2, missedGates: 0, timePenaltyMs: 0, lapMs: 1223 });
  });

  it('sums laps and their penalties, isolates race distances and clears totals on reset', () => {
    const race = new RaceTracker(gates);
    const config = { mode: RaceMode.N_LAPS, laps: 3 };
    begin(race);
    race.update([0, 7, 3], 2000, '+5s');
    race.update([8, 2, 3], 2900);
    race.update([8, 4, 3], 3000);
    race.update([0, 5, 3], 3100);
    race.update([0, 7, 3], 4000);
    race.update([0, 2, 3], 4300);
    const event = race.update([0, 7, 3], 5500, '+5s');
    // Crossings at 750, 1833, 3550 and 5260 ms. Only laps 1 and 3
    // skip a gate, so the clean middle lap sets the individual record.
    expect(event.lapMs).toBe(6710);
    expect(race.bestLapMs).toBe(1717);
    const total = scoreRace(race, event, config);
    expect(total).toMatchObject({ lapMs: 14510, rawMs: 4510, timePenaltyMs: 10000, missedGates: 2, lapCount: 3 });
    const board = loadLeaderboard(null);
    recordRace(board, total, config, pilot);
    expect(getPersonalBest(board, 'Check', leaderboardMode(config), 'Whoop').lapMs).toBe(14510);
    expect(getPersonalBest(board, 'Check', leaderboardMode({ ...config, laps: 5 }), 'Whoop')).toBeNull();
    race.reset();
    expect(race).toMatchObject({ timePenaltyMs: 0, rawTotalMs: 0, missedGates: 0 });
  });

  it('keeps practice out of both personal bests and leaderboards', () => {
    const race = new RaceTracker(gates);
    begin(race);
    race.markPractice('Rewind');
    const event = race.update([0, 7, 3], 2167, '+5s');
    expect(race.bestLapMs).toBeNull();
    const board = loadLeaderboard(null);
    const record = recordRace(board, scoreRace(race, event, trial), trial, pilot);
    expect(record.added).toBe(false);
    expect(board.entries).toEqual({});
    race.reset();
    expect(race.practiceReason).toBeNull();
  });
});

it('synchronizes and stops a racing ghost without looping at the finish', () => {
  const renderer = { addGhostDrone: () => true, updateGhostPose: vi.fn(), removeGhostDrone: vi.fn() };
  const ghost = new GhostController({ renderer, getActiveDroneId: () => 0 });
  const samples = [0, 1].map(t => ({ t, position: { x: t, y: 1, z: 2 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }));
  expect(ghost.startRace([{ t: 0 }, { t: 1 }], 100)).toBe(false);
  expect(ghost.startRace(samples, 5000)).toBe(true);
  expect(renderer.updateGhostPose).toHaveBeenLastCalledWith(samples[0]);
  ghost.onActiveState(null, 5500);
  expect(renderer.updateGhostPose.mock.lastCall[0].position.x).toBeCloseTo(0.5);
  ghost.onActiveState(null, 6000);
  expect(ghost.playing).toBe(false);
  expect(renderer.removeGhostDrone).toHaveBeenCalledOnce();
  ghost.startRace(samples, 9000);
  expect(ghost.playStartMs).toBe(9000);
  ghost.stopRace();
  expect(ghost.playing).toBe(false);
});
