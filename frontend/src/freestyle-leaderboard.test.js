import { describe, it, expect } from 'vitest';
import {
  loadFreestyleBoard, saveFreestyleBoard, addFreestyleEntry,
  getFreestyleTop, getFreestyleBestForScene,
} from './freestyle-leaderboard.js';

function memStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    _map: m,
  };
}

const run = (over = {}) => ({
  score: 500, counts: { roll: 2, flip: 1, dive: 0, lowpass: 1 },
  droneName: 'Squirt', scene: 'island', timestamp: 1, ...over,
});

describe('freestyle leaderboard', () => {
  it('ranks descending by score (higher is better)', () => {
    const board = { entries: {} };
    addFreestyleEntry(board, run({ score: 300 }));
    const r = addFreestyleEntry(board, run({ score: 900 }));
    expect(r.rank).toBe(1);
    expect(r.isNewRecord).toBe(true);
    const top = getFreestyleTop(board, 'island', 'Squirt');
    expect(top.map((e) => e.score)).toEqual([900, 300]);
  });

  it('rejects invalid entries', () => {
    const board = { entries: {} };
    expect(addFreestyleEntry(board, { score: -1, droneName: 'x', scene: 'y' }).added).toBe(false);
    expect(addFreestyleEntry(board, { score: 1, scene: 'y' }).added).toBe(false);
    expect(addFreestyleEntry(board, null).added).toBe(false);
  });

  it('caps to 10 entries, dropping the lowest', () => {
    const board = { entries: {} };
    for (let i = 1; i <= 12; i++) addFreestyleEntry(board, run({ score: i * 100 }));
    const top = getFreestyleTop(board, 'island', 'Squirt');
    expect(top.length).toBe(10);
    expect(top[0].score).toBe(1200);
    expect(top[9].score).toBe(300); // 100 and 200 dropped
  });

  it('round-trips through storage and survives corruption', () => {
    const store = memStore();
    const board = loadFreestyleBoard(store);
    addFreestyleEntry(board, run({ score: 700 }));
    saveFreestyleBoard(board, store);
    expect(getFreestyleTop(loadFreestyleBoard(store), 'island', 'Squirt')[0].score).toBe(700);

    store.setItem('fpvsim_freestyle_leaderboard_v1', '{bad json');
    expect(loadFreestyleBoard(store)).toEqual({ entries: {} });
  });

  it('finds the scene-wide best across drones', () => {
    const board = { entries: {} };
    addFreestyleEntry(board, run({ score: 400, droneName: 'A' }));
    addFreestyleEntry(board, run({ score: 800, droneName: 'B' }));
    addFreestyleEntry(board, run({ score: 999, scene: 'bando', droneName: 'C' }));
    expect(getFreestyleBestForScene(board, 'island').score).toBe(800);
    expect(getFreestyleBestForScene(board, 'nope')).toBe(null);
  });

  it('sanitizes trick counts to integers', () => {
    const board = { entries: {} };
    addFreestyleEntry(board, run({ counts: { roll: 2.7, flip: undefined } }));
    const e = getFreestyleTop(board, 'island', 'Squirt')[0];
    expect(e.counts).toEqual({ roll: 2, flip: 0, dive_drop: 0, proximity_skim: 0,
      power_loop: 0, split_s: 0, inverted_hang: 0 });
  });

  it('reads legacy counts and preserves all seven moves after saving a run', () => {
    const store = memStore();
    const board = loadFreestyleBoard(store);
    addFreestyleEntry(board, run({ bestCombo: 3, counts: {
      roll: 1, flip: 2, dive: 3, lowpass: 4, powerloop: 5, split_s: 6, inverted_hang: 7,
    } }));
    saveFreestyleBoard(board, store);
    expect(getFreestyleTop(loadFreestyleBoard(store), 'island', 'Squirt')[0]).toMatchObject({
      bestCombo: 3, counts: { roll: 1, flip: 2, dive_drop: 3, proximity_skim: 4, power_loop: 5, split_s: 6, inverted_hang: 7 },
    });
  });
});
