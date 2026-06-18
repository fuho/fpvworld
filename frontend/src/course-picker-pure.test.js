// course-picker-pure.test.js — unit tests for the two pure leaderboard-query
// helpers exported from course-picker.js.
//
// These functions operate entirely on a plain board object
//   { entries: { [courseKey]: Entry[] } }
// with no DOM, no I/O, no side effects.  courseKey = `${courseName}::${mode}::${droneName}`.

import { describe, it, expect, vi, beforeAll } from 'vitest';

// course-picker.js imports several UI modules (window-chrome, gate-editor, etc.)
// that touch `window` at module load time. The test-setup.js already stubs
// global.document and global.localStorage, which is enough for a clean import.
// We additionally stub registerWindow / openWindow / closeWindow so those
// module-level IIFE side-effects (if any future one is added) remain silent.

// Stub modules that have side effects we don't need in this test:
vi.mock('./window-chrome.js', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    registerWindow: vi.fn(),
    openWindow: vi.fn(),
    closeWindow: vi.fn(),
  };
});

vi.mock('./gate-editor.js', () => ({
  loadCourses: vi.fn(() => ({})),
  deserializeCourse: vi.fn(),
}));

vi.mock('./leaderboard.js', () => ({
  loadLeaderboard: vi.fn(() => ({ entries: {} })),
  getPersonalBest: vi.fn(() => null),
}));

vi.mock('./bundled-challenges/index.js', () => ({
  BUNDLED_CHALLENGES: [],
}));

vi.mock('./training.js', () => ({
  MEDAL_GLYPH: { gold: '🥇', silver: '🥈', bronze: '🥉' },
  medalFor: (value, tiers) => {
    if (!tiers || typeof value !== 'number') return null;
    if (typeof tiers.gold === 'number' && value <= tiers.gold) return 'gold';
    if (typeof tiers.silver === 'number' && value <= tiers.silver) return 'silver';
    if (typeof tiers.bronze === 'number' && value <= tiers.bronze) return 'bronze';
    return null;
  },
}));

vi.mock('./race-modes.js', () => ({
  RaceMode: { TIME_TRIAL: 'TIME_TRIAL', N_LAPS: 'N_LAPS', GATE_RUSH: 'GATE_RUSH' },
}));

vi.mock('./race.js', () => ({
  formatLapTime: (ms) => {
    if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--:--';
    const totalMs = Math.max(0, Math.round(ms));
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const millis = totalMs % 1000;
    const ss = String(seconds).padStart(2, '0');
    const mmm = String(millis).padStart(3, '0');
    return minutes > 0 ? `${minutes}:${ss}.${mmm}` : `${seconds}.${mmm}`;
  },
}));

import { _boardHasGhostForCourse, _getBestGhostSamples, _buildPbLine } from './course-picker.js';

// ---------------------------------------------------------------------------
// Shared test data helpers
// ---------------------------------------------------------------------------

/** Build a minimal board with one entry list under the given key. */
function makeBoard(key, entries) {
  return { entries: { [key]: entries } };
}

const COURSE = 'Azores Sprint';
const MODE   = 'TIME_TRIAL';
const DRONE  = 'Shendrones Squirt';

/** A well-formed ghost — two or more samples (length >= 2 is the guard). */
const VALID_GHOST = [
  { t: 0,   x: 0, y: 1, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
  { t: 100, x: 1, y: 1, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
  { t: 200, x: 2, y: 1, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
];

const SHORT_GHOST = [
  { t: 0, x: 0, y: 1, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
]; // length 1 — rejected by the length >= 2 guard

const KEY = `${COURSE}::${MODE}::${DRONE}`;

// ===========================================================================
// _boardHasGhostForCourse
// ===========================================================================

describe('_boardHasGhostForCourse', () => {
  it('returns false for a null board', () => {
    expect(_boardHasGhostForCourse(null, COURSE, MODE)).toBe(false);
  });

  it('returns false for an undefined board', () => {
    expect(_boardHasGhostForCourse(undefined, COURSE, MODE)).toBe(false);
  });

  it('returns false for a board with no entries key', () => {
    expect(_boardHasGhostForCourse({}, COURSE, MODE)).toBe(false);
  });

  it('returns false for a board with empty entries', () => {
    expect(_boardHasGhostForCourse({ entries: {} }, COURSE, MODE)).toBe(false);
  });

  it('returns false when entries exist but none match the course prefix', () => {
    const board = makeBoard(`OtherCourse::${MODE}::${DRONE}`, [
      { lapMs: 5000, ghost: VALID_GHOST },
    ]);
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(false);
  });

  it('returns false when the matching key exists but entry list is empty', () => {
    const board = makeBoard(KEY, []);
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(false);
  });

  it('returns false when the matching entry has no ghost field', () => {
    const board = makeBoard(KEY, [{ lapMs: 5000 }]);
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(false);
  });

  it('returns false when ghost is not an array', () => {
    const board = makeBoard(KEY, [{ lapMs: 5000, ghost: 'not-an-array' }]);
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(false);
  });

  it('returns false when ghost array has fewer than 2 samples (length guard)', () => {
    const board = makeBoard(KEY, [{ lapMs: 5000, ghost: SHORT_GHOST }]);
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(false);
  });

  it('returns true when a matching entry has a ghost with length >= 2', () => {
    const board = makeBoard(KEY, [{ lapMs: 5000, ghost: VALID_GHOST }]);
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(true);
  });

  it('returns true when any entry in a multi-entry list has a valid ghost', () => {
    const board = makeBoard(KEY, [
      { lapMs: 4000 },               // no ghost
      { lapMs: 5000, ghost: VALID_GHOST },
    ]);
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(true);
  });

  it('returns true when the ghost entry is keyed under a different drone for the same course+mode', () => {
    // The prefix match is ${courseName}::${mode}:: so any drone key matches
    const altKey = `${COURSE}::${MODE}::AnotherDrone`;
    const board = { entries: {
      [KEY]:    [{ lapMs: 6000 }],          // same course, no ghost
      [altKey]: [{ lapMs: 4500, ghost: VALID_GHOST }], // different drone, has ghost
    }};
    expect(_boardHasGhostForCourse(board, COURSE, MODE)).toBe(true);
  });

  it('returns false when the mode does not match', () => {
    // Key uses TIME_TRIAL; querying with a different mode should miss
    const board = makeBoard(KEY, [{ lapMs: 5000, ghost: VALID_GHOST }]);
    expect(_boardHasGhostForCourse(board, COURSE, 'N_LAPS')).toBe(false);
  });
});

// ===========================================================================
// _getBestGhostSamples
// ===========================================================================

describe('_getBestGhostSamples', () => {
  it('returns null for a null board', () => {
    expect(_getBestGhostSamples(null, COURSE, MODE)).toBeNull();
  });

  it('returns null for an undefined board', () => {
    expect(_getBestGhostSamples(undefined, COURSE, MODE)).toBeNull();
  });

  it('returns null for a board with no entries key', () => {
    expect(_getBestGhostSamples({}, COURSE, MODE)).toBeNull();
  });

  it('returns null when entries is empty', () => {
    expect(_getBestGhostSamples({ entries: {} }, COURSE, MODE)).toBeNull();
  });

  it('returns null when no entry has a ghost', () => {
    const board = makeBoard(KEY, [{ lapMs: 5000 }, { lapMs: 4000 }]);
    expect(_getBestGhostSamples(board, COURSE, MODE)).toBeNull();
  });

  it('returns null when the only ghost is too short (length < 2)', () => {
    const board = makeBoard(KEY, [{ lapMs: 5000, ghost: SHORT_GHOST }]);
    expect(_getBestGhostSamples(board, COURSE, MODE)).toBeNull();
  });

  it('returns the ghost array for a single valid entry', () => {
    const board = makeBoard(KEY, [{ lapMs: 5000, ghost: VALID_GHOST }]);
    expect(_getBestGhostSamples(board, COURSE, MODE)).toBe(VALID_GHOST);
  });

  it('returns the ghost from the entry with the lowest lapMs (fastest)', () => {
    const fastGhost  = [{ t: 0 }, { t: 50 }, { t: 100 }];
    const slowGhost  = [{ t: 0 }, { t: 90 }, { t: 200 }];
    const board = makeBoard(KEY, [
      { lapMs: 5000, ghost: slowGhost },
      { lapMs: 3800, ghost: fastGhost },   // fastest — should win
    ]);
    expect(_getBestGhostSamples(board, COURSE, MODE)).toBe(fastGhost);
  });

  it('ignores entries without ghost even if they have the lowest lapMs', () => {
    const ghostSamples = [{ t: 0 }, { t: 100 }];
    const board = makeBoard(KEY, [
      { lapMs: 2000 },                         // fastest but no ghost
      { lapMs: 4000, ghost: ghostSamples },    // slower but has ghost
    ]);
    expect(_getBestGhostSamples(board, COURSE, MODE)).toBe(ghostSamples);
  });

  it('selects the fastest ghost across multiple drone keys for the same course+mode', () => {
    const altKey = `${COURSE}::${MODE}::AnotherDrone`;
    const fastGhost = [{ t: 0 }, { t: 80 }];
    const slowGhost = [{ t: 0 }, { t: 150 }];
    const board = { entries: {
      [KEY]:    [{ lapMs: 5000, ghost: slowGhost }],
      [altKey]: [{ lapMs: 3500, ghost: fastGhost }], // faster, different drone
    }};
    expect(_getBestGhostSamples(board, COURSE, MODE)).toBe(fastGhost);
  });

  it('returns null when keys exist but none match the course+mode prefix', () => {
    const board = makeBoard(`OtherCourse::${MODE}::${DRONE}`, [
      { lapMs: 5000, ghost: VALID_GHOST },
    ]);
    expect(_getBestGhostSamples(board, COURSE, MODE)).toBeNull();
  });
});

// ===========================================================================
// _buildPbLine
// ===========================================================================

describe('_buildPbLine', () => {
  it('returns empty string when pb is null', () => {
    const tiers = { gold: 10000, silver: 15000, bronze: 20000 };
    expect(_buildPbLine(null, tiers)).toBe('');
  });

  it('returns empty string when pb has no lapMs', () => {
    const tiers = { gold: 10000, silver: 15000, bronze: 20000 };
    expect(_buildPbLine({}, tiers)).toBe('');
  });

  it('includes medal glyph and formatted time when PB earns gold', () => {
    const tiers = { gold: 10000, silver: 15000, bronze: 20000 };
    const pb = { lapMs: 8000 };
    const result = _buildPbLine(pb, tiers);
    expect(result).toContain('🥇');
    expect(result).toContain('8.000');
  });

  it('includes medal glyph and formatted time when PB earns silver', () => {
    const tiers = { gold: 10000, silver: 15000, bronze: 20000 };
    const pb = { lapMs: 12000 };
    const result = _buildPbLine(pb, tiers);
    expect(result).toContain('🥈');
    expect(result).toContain('12.000');
  });

  it('includes "Your best:" label', () => {
    const tiers = { gold: 10000, silver: 15000, bronze: 20000 };
    const pb = { lapMs: 8000 };
    const result = _buildPbLine(pb, tiers);
    expect(result).toContain('Your best:');
  });

  it('shows time but no medal glyph when PB does not qualify for any medal', () => {
    const tiers = { gold: 10000, silver: 15000, bronze: 20000 };
    const pb = { lapMs: 25000 };
    const result = _buildPbLine(pb, tiers);
    expect(result).toContain('25.000');
    expect(result).not.toContain('🥇');
    expect(result).not.toContain('🥈');
    expect(result).not.toContain('🥉');
  });
});
