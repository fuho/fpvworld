import { describe, it, expect } from 'vitest';
import { formatLapTime } from './race.js';
import {
  loadLeaderboard,
  saveLeaderboard,
  addLeaderboardEntry,
  getTopEntries,
  getPersonalBest,
  getBestEntryForCourse,
  formatLeaderboardRow,
} from './leaderboard.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// In-memory mock for localStorage. Injectable into all functions under test.
function mockStore(initial = {}) {
  return {
    data: { ...initial },
    getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
    setItem(k, v) { this.data[k] = v; },
    removeItem(k) { delete this.data[k]; },
  };
}

/// Build a minimal valid entry. Callers may spread-override any field.
function entry(overrides = {}) {
  return {
    lapMs: 23456,
    splits: [10000, 23456],
    droneName: 'Shendrones Squirt',
    courseName: 'Azores Loop',
    mode: 'race',
    timestamp: 1000000,
    ...overrides,
  };
}

/// Fresh empty board returned by loadLeaderboard on a blank store.
function emptyBoard() {
  return { entries: {} };
}

// ---------------------------------------------------------------------------
// loadLeaderboard
// ---------------------------------------------------------------------------

describe('loadLeaderboard', () => {
  it('returns { entries: {} } on empty store', () => {
    const board = loadLeaderboard(mockStore());
    expect(board).toEqual({ entries: {} });
  });

  it('returns { entries: {} } when key is missing', () => {
    const store = mockStore({ some_other_key: 'foo' });
    expect(loadLeaderboard(store)).toEqual({ entries: {} });
  });

  it('returns { entries: {} } on corrupt JSON', () => {
    const store = mockStore({ fpvsim_leaderboard_v1: '{not valid json' });
    expect(loadLeaderboard(store)).toEqual({ entries: {} });
  });

  it('returns { entries: {} } when stored value has wrong shape', () => {
    const store = mockStore({ fpvsim_leaderboard_v1: JSON.stringify([1, 2, 3]) });
    expect(loadLeaderboard(store)).toEqual({ entries: {} });
  });

  it('drops corrupt individual entries but keeps valid ones', () => {
    const key = 'Azores Loop::race::Shendrones Squirt';
    const good = entry();
    const bad = { lapMs: 'nope', droneName: 'X', courseName: 'X', mode: 'X' };
    const store = mockStore({
      fpvsim_leaderboard_v1: JSON.stringify({ entries: { [key]: [bad, good] } }),
    });
    const board = loadLeaderboard(store);
    expect(board.entries[key]).toHaveLength(1);
    expect(board.entries[key][0].lapMs).toBe(23456);
  });

  it('round-trips entries correctly via save → load', () => {
    const store = mockStore();
    const board = emptyBoard();
    addLeaderboardEntry(board, entry());
    saveLeaderboard(board, store);
    const loaded = loadLeaderboard(store);
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(loaded.entries[key]).toHaveLength(1);
    expect(loaded.entries[key][0].lapMs).toBe(23456);
  });
});

// ---------------------------------------------------------------------------
// saveLeaderboard
// ---------------------------------------------------------------------------

describe('saveLeaderboard', () => {
  it('returns true and writes to the store', () => {
    const store = mockStore();
    const board = emptyBoard();
    const ok = saveLeaderboard(board, store);
    expect(ok).toBe(true);
    expect(store.data['fpvsim_leaderboard_v1']).toBeDefined();
  });

  it('returns false when storage throws', () => {
    const brokenStore = {
      getItem() { return null; },
      setItem() { throw new Error('quota exceeded'); },
    };
    // suppress console.warn noise in test output
    const warn = console.warn;
    console.warn = () => {};
    expect(saveLeaderboard(emptyBoard(), brokenStore)).toBe(false);
    console.warn = warn;
  });
});

// ---------------------------------------------------------------------------
// addLeaderboardEntry
// ---------------------------------------------------------------------------

describe('addLeaderboardEntry', () => {
  it('adds the first entry and returns added=true rank=1 isNewRecord=true', () => {
    const board = emptyBoard();
    const result = addLeaderboardEntry(board, entry());
    expect(result).toEqual({ added: true, rank: 1, isNewRecord: true });
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(board.entries[key]).toHaveLength(1);
  });

  it('rejects an entry with invalid lapMs', () => {
    const board = emptyBoard();
    expect(addLeaderboardEntry(board, entry({ lapMs: -1 }))).toMatchObject({ added: false });
    expect(addLeaderboardEntry(board, entry({ lapMs: 'fast' }))).toMatchObject({ added: false });
    expect(addLeaderboardEntry(board, entry({ lapMs: NaN }))).toMatchObject({ added: false });
  });

  it('rejects an entry with missing required string fields', () => {
    const board = emptyBoard();
    expect(addLeaderboardEntry(board, entry({ droneName: '' }))).toMatchObject({ added: false });
    expect(addLeaderboardEntry(board, entry({ courseName: '' }))).toMatchObject({ added: false });
    expect(addLeaderboardEntry(board, entry({ mode: undefined }))).toMatchObject({ added: false });
  });

  it('inserts faster time at rank 1 and bumps existing entry to rank 2', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ lapMs: 30000 }));
    const result = addLeaderboardEntry(board, entry({ lapMs: 20000 }));
    expect(result).toEqual({ added: true, rank: 1, isNewRecord: true });
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(board.entries[key][0].lapMs).toBe(20000);
    expect(board.entries[key][1].lapMs).toBe(30000);
  });

  it('inserts slower time at the correct lower rank without marking isNewRecord', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ lapMs: 20000 }));
    const result = addLeaderboardEntry(board, entry({ lapMs: 30000 }));
    expect(result).toEqual({ added: true, rank: 2, isNewRecord: false });
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(board.entries[key]).toHaveLength(2);
    expect(board.entries[key][0].lapMs).toBe(20000);
    expect(board.entries[key][1].lapMs).toBe(30000);
  });

  it('keeps entries for different (course, mode, drone) keys separate', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ droneName: 'Squirt' }));
    addLeaderboardEntry(board, entry({ droneName: 'Chameleon' }));
    expect(Object.keys(board.entries)).toHaveLength(2);
  });

  it('caps the list at MAX_ENTRIES (10) and does not add slower entries beyond the cap', () => {
    const board = emptyBoard();
    // Fill the board with 10 entries, lap times 1000..10000 ms.
    for (let i = 1; i <= 10; i++) {
      addLeaderboardEntry(board, entry({ lapMs: i * 1000, timestamp: i }));
    }
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(board.entries[key]).toHaveLength(10);

    // An 11th entry slower than every existing one must not be added.
    const r = addLeaderboardEntry(board, entry({ lapMs: 99000 }));
    expect(r).toEqual({ added: false, rank: null, isNewRecord: false });
    expect(board.entries[key]).toHaveLength(10);
  });

  it('displaces the 10th entry when a fast time enters a full list', () => {
    const board = emptyBoard();
    for (let i = 1; i <= 10; i++) {
      addLeaderboardEntry(board, entry({ lapMs: i * 1000, timestamp: i }));
    }
    // Fastest possible time should become rank 1 and push out the old rank 10.
    const r = addLeaderboardEntry(board, entry({ lapMs: 500 }));
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(r).toEqual({ added: true, rank: 1, isNewRecord: true });
    expect(board.entries[key]).toHaveLength(10);
    expect(board.entries[key][0].lapMs).toBe(500);
    // Old rank 10 (10000 ms) must have been trimmed.
    expect(board.entries[key].every(e => e.lapMs !== 10000)).toBe(true);
  });

  it('preserves the ghost array when present', () => {
    const board = emptyBoard();
    const ghost = [{ t: 0, position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }];
    addLeaderboardEntry(board, entry({ ghost }));
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(board.entries[key][0].ghost).toEqual(ghost);
  });

  it('omits ghost field when not provided', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry()); // no ghost field
    const key = 'Azores Loop::race::Shendrones Squirt';
    expect(Object.prototype.hasOwnProperty.call(board.entries[key][0], 'ghost')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getTopEntries
// ---------------------------------------------------------------------------

describe('getTopEntries', () => {
  it('returns an empty array for an unknown key', () => {
    expect(getTopEntries(emptyBoard(), 'X', 'race', 'Y')).toEqual([]);
  });

  it('returns entries sorted fastest first', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ lapMs: 30000 }));
    addLeaderboardEntry(board, entry({ lapMs: 10000 }));
    addLeaderboardEntry(board, entry({ lapMs: 20000 }));
    const top = getTopEntries(board, 'Azores Loop', 'race', 'Shendrones Squirt');
    expect(top.map(e => e.lapMs)).toEqual([10000, 20000, 30000]);
  });

  it('respects the n limit', () => {
    const board = emptyBoard();
    for (let i = 1; i <= 5; i++) {
      addLeaderboardEntry(board, entry({ lapMs: i * 1000, timestamp: i }));
    }
    const top = getTopEntries(board, 'Azores Loop', 'race', 'Shendrones Squirt', 3);
    expect(top).toHaveLength(3);
    expect(top[0].lapMs).toBe(1000);
  });

  it('returns all entries when n exceeds the number stored', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ lapMs: 5000 }));
    const top = getTopEntries(board, 'Azores Loop', 'race', 'Shendrones Squirt', 10);
    expect(top).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// getPersonalBest
// ---------------------------------------------------------------------------

describe('getPersonalBest', () => {
  it('returns null for an unknown key', () => {
    expect(getPersonalBest(emptyBoard(), 'X', 'race', 'Y')).toBeNull();
  });

  it('returns the fastest entry (rank 1)', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ lapMs: 40000 }));
    addLeaderboardEntry(board, entry({ lapMs: 15000 }));
    addLeaderboardEntry(board, entry({ lapMs: 25000 }));
    const pb = getPersonalBest(board, 'Azores Loop', 'race', 'Shendrones Squirt');
    expect(pb).not.toBeNull();
    expect(pb.lapMs).toBe(15000);
  });

  it('is independent of insertion order', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ lapMs: 5000 }));
    addLeaderboardEntry(board, entry({ lapMs: 3000 }));
    expect(getPersonalBest(board, 'Azores Loop', 'race', 'Shendrones Squirt').lapMs).toBe(3000);
  });
});

// ---------------------------------------------------------------------------
// formatLeaderboardRow
// ---------------------------------------------------------------------------

describe('formatLeaderboardRow', () => {
  it('formats sub-minute times correctly', () => {
    const row = formatLeaderboardRow(1, entry({ lapMs: 23456, droneName: 'Shendrones Squirt' }));
    // rank column, time column, drone name
    expect(row).toContain('#1');
    expect(row).toContain(formatLapTime(23456));
    expect(row).toContain('Shendrones Squirt');
  });

  it('formats over-minute times with M:SS.mmm', () => {
    const row = formatLeaderboardRow(2, entry({ lapMs: 83456, droneName: 'Chameleon' }));
    expect(row).toContain('#2');
    expect(row).toContain('1:23.456');
    expect(row).toContain('Chameleon');
  });

  it('includes rank 10 without alignment breaking', () => {
    const row = formatLeaderboardRow(10, entry({ lapMs: 99999, droneName: 'AOS 5' }));
    expect(row).toContain('#10');
    expect(row).toContain('AOS 5');
  });
});

// ---------------------------------------------------------------------------
// getBestEntryForCourse  (fixes course-picker-pb-empty-dronename bug)
// ---------------------------------------------------------------------------

describe('getBestEntryForCourse', () => {
  it('returns null on empty board', () => {
    expect(getBestEntryForCourse(emptyBoard(), 'Hippo', 'TIME_TRIAL')).toBeNull();
  });

  it('returns null when no entry exists for that course', () => {
    const board = emptyBoard();
    // Entry is for a different course.
    addLeaderboardEntry(board, entry({ courseName: 'Other Track', mode: 'TIME_TRIAL', droneName: 'Racer 250' }));
    expect(getBestEntryForCourse(board, 'Hippo', 'TIME_TRIAL')).toBeNull();
  });

  it('returns null when mode does not match', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'race', droneName: 'Racer 250' }));
    expect(getBestEntryForCourse(board, 'Hippo', 'TIME_TRIAL')).toBeNull();
  });

  it('returns the single entry when only one drone has flown the course', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Racer 250', lapMs: 5000 }));
    const best = getBestEntryForCourse(board, 'Hippo', 'TIME_TRIAL');
    expect(best).not.toBeNull();
    expect(best.lapMs).toBe(5000);
    expect(best.droneName).toBe('Racer 250');
  });

  it('returns the fastest entry across multiple drones (drone B wins)', () => {
    const board = emptyBoard();
    // Drone A: slower
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Drone A', lapMs: 5000 }));
    // Drone B: faster
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Drone B', lapMs: 4000 }));
    const best = getBestEntryForCourse(board, 'Hippo', 'TIME_TRIAL');
    expect(best).not.toBeNull();
    expect(best.lapMs).toBe(4000);
    expect(best.droneName).toBe('Drone B');
  });

  it('returns fastest even when each drone has multiple laps stored', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Racer 250', lapMs: 6000 }));
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Racer 250', lapMs: 5500 }));
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Squirt', lapMs: 4800 }));
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Squirt', lapMs: 4900 }));
    const best = getBestEntryForCourse(board, 'Hippo', 'TIME_TRIAL');
    expect(best).not.toBeNull();
    expect(best.lapMs).toBe(4800);
    expect(best.droneName).toBe('Squirt');
  });

  // --- old-bug regression: proves getPersonalBest('') was always broken ---
  it('getPersonalBest with empty droneName returns null even when real entries exist (old bug repro)', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Racer 250', lapMs: 5000 }));
    // The old call used '' as the drone name → key "Hippo::TIME_TRIAL::" never matches.
    const oldResult = getPersonalBest(board, 'Hippo', 'TIME_TRIAL', '');
    expect(oldResult).toBeNull(); // confirms the original bug
  });

  it('getBestEntryForCourse finds the entry that getPersonalBest("") missed (fix verification)', () => {
    const board = emptyBoard();
    addLeaderboardEntry(board, entry({ courseName: 'Hippo', mode: 'TIME_TRIAL', droneName: 'Racer 250', lapMs: 5000 }));
    const fixed = getBestEntryForCourse(board, 'Hippo', 'TIME_TRIAL');
    expect(fixed).not.toBeNull();
    expect(fixed.lapMs).toBe(5000);
  });
});
