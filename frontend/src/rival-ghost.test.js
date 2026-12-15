// rival-ghost.test.js — P8 regression tests for the rival ghost feature.
//
// Coverage:
//   (a) export→import round-trip: exportRunBlob / importRivalBlob preserve
//       courseId and samples, reject malformed blobs and wrong-course blobs.
//   (b) computeRivalGapMs sign/magnitude: positive = BEHIND rival, negative = AHEAD.
//       Same sign convention as P12 computeGhostDeltaMs — tested here independently
//       so P8's gap computation can regress without breaking P12 tests.
//   (c) curated-ghosts: all 3 blobs are importRivalBlob-parseable.
//
// NO DOM needed for the pure functions (exportRunBlob, importRivalBlob,
// computeRivalGapMs are all pure). The computeRivalGapMs test requires race-hud.js
// which imports race.js / race-modes.js / hud-colors.js etc. — stub them.

import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Stubs required by race-hud.js at import time
// ---------------------------------------------------------------------------

vi.mock('./race.js', () => ({ formatLapTime: vi.fn((ms) => String(ms)) }));
vi.mock('./race-modes.js', () => ({ formatSplitDelta: vi.fn() }));
vi.mock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
vi.mock('./window-chrome.js', () => ({ registerWindow: vi.fn() }));
vi.mock('./hud-colors.js', () => ({
  getHudColors: vi.fn(() => ({
    COLOR_OK: '#00ff88', COLOR_WARN: '#ffaa00', COLOR_CRIT: '#ff3344',
    COLOR_DIM: '#88ccff', COLOR_SPLIT_FASTER: '#00ff88', COLOR_SPLIT_SLOWER: '#cc44ff',
  })),
}));

import { exportRunBlob, importRivalBlob } from './ghost.js';
import { computeRivalGapMs } from './race-hud.js';
import { CURATED_RIVAL_GHOSTS, getCuratedGhostForCourse } from './curated-ghosts.js';
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a minimal valid samples array (pose format). */
function makeSamples(n = 5, lapS = 30) {
  const samples = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * lapS;
    samples.push({
      t,
      position: { x: 0, y: i * 10, z: 2 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    });
  }
  return samples;
}

// ---------------------------------------------------------------------------
// (a) export→import round-trip
// ---------------------------------------------------------------------------

describe('exportRunBlob / importRivalBlob — round-trip', () => {
  it('exports a non-null blob for a valid samples array', () => {
    const samples = makeSamples(10, 20);
    const blob = exportRunBlob(samples, 'shoreline-sprint');
    expect(typeof blob).toBe('string');
    expect(blob.length).toBeGreaterThan(0);
  });

  it('returns null for samples shorter than 2', () => {
    expect(exportRunBlob([makeSamples(1)[0]], 'test-course')).toBeNull();
  });

  it('returns null when courseId is missing', () => {
    expect(exportRunBlob(makeSamples(5), '')).toBeNull();
    expect(exportRunBlob(makeSamples(5), null)).toBeNull();
  });

  it('importRivalBlob recovers the courseId from an exported blob', () => {
    const courseId = 'island-circuit';
    const blob = exportRunBlob(makeSamples(10, 42), courseId);
    const result = importRivalBlob(blob);
    expect(result).not.toBeNull();
    expect(result.courseId).toBe(courseId);
  });

  it('importRivalBlob recovers samples with correct length (decimated to ≤ 600)', () => {
    // 10 samples < max, so they all come through intact.
    const samples = makeSamples(10, 20);
    const blob = exportRunBlob(samples, 'test-course');
    const result = importRivalBlob(blob);
    expect(result).not.toBeNull();
    // Samples survive the round-trip (may be decimated but at most the original count).
    expect(result.samples.length).toBeGreaterThanOrEqual(2);
    expect(result.samples.length).toBeLessThanOrEqual(600);
  });

  it('importRivalBlob preserves position values across export→import', () => {
    const samples = makeSamples(5, 10);
    const blob = exportRunBlob(samples, 'test-course');
    const result = importRivalBlob(blob);
    expect(result).not.toBeNull();
    // First sample position should be recoverable.
    const s0 = result.samples[0];
    expect(s0.position.x).toBeCloseTo(0, 5);
    expect(s0.position.z).toBeCloseTo(2, 5); // z=2 was set in makeSamples
  });

  it('importRivalBlob rejects a malformed base64 string', () => {
    expect(importRivalBlob('not-valid-base64!!!@@@')).toBeNull();
  });

  it('importRivalBlob rejects an empty string', () => {
    expect(importRivalBlob('')).toBeNull();
  });

  it('importRivalBlob rejects null', () => {
    expect(importRivalBlob(null)).toBeNull();
  });

  it('importRivalBlob rejects a blob with the wrong version number', () => {
    // Build a v1 blob manually (our format is v2).
    const bad = btoa(JSON.stringify({ v: 1, courseId: 'test', samples: makeSamples(3) }));
    expect(importRivalBlob(bad)).toBeNull();
  });

  it('importRivalBlob rejects a blob with samples array shorter than 2', () => {
    const bad = btoa(JSON.stringify({ v: 2, courseId: 'test', dur: 10, samples: [] }));
    expect(importRivalBlob(bad)).toBeNull();
  });

  it('importRivalBlob rejects a blob whose courseId does not match the expected course', () => {
    const blob = exportRunBlob(makeSamples(5, 10), 'island-circuit');
    // Reject if the caller specifies a different expected course.
    expect(importRivalBlob(blob, 'shoreline-sprint')).toBeNull();
  });

  it('importRivalBlob accepts a blob when expectedCourse matches', () => {
    const blob = exportRunBlob(makeSamples(5, 10), 'island-circuit');
    const result = importRivalBlob(blob, 'island-circuit');
    expect(result).not.toBeNull();
    expect(result.courseId).toBe('island-circuit');
  });

  it('importRivalBlob accepts a blob when expectedCourse is not supplied (no filter)', () => {
    const blob = exportRunBlob(makeSamples(5, 10), 'any-course');
    expect(importRivalBlob(blob)).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// (b) computeRivalGapMs — sign and magnitude
// ---------------------------------------------------------------------------

/** Build a straight-line sample array in the full pose format (for computeRivalGapMs). */
function makeStraightLine(count = 5) {
  const samples = [];
  for (let i = 0; i < count; i++) {
    samples.push({
      t: i,
      position: { x: 0, y: i * 10, z: 1 },
    });
  }
  return samples;
}

describe('computeRivalGapMs — input validation', () => {
  it('returns null for null samples', () => {
    expect(computeRivalGapMs(null, { x: 0, y: 0, z: 1 }, 1)).toBeNull();
  });

  it('returns null for empty samples', () => {
    expect(computeRivalGapMs([], { x: 0, y: 0, z: 1 }, 1)).toBeNull();
  });

  it('returns null for a single-sample array', () => {
    expect(computeRivalGapMs([{ t: 0, position: { x: 0, y: 0, z: 0 } }], { x: 0, y: 0, z: 0 }, 0)).toBeNull();
  });

  it('returns null when pilotPos is null', () => {
    expect(computeRivalGapMs(makeStraightLine(), null, 1)).toBeNull();
  });

  it('returns null when pilotElapsedS is negative', () => {
    expect(computeRivalGapMs(makeStraightLine(), { x: 0, y: 0, z: 1 }, -1)).toBeNull();
  });

  it('returns null when pilotElapsedS is NaN', () => {
    expect(computeRivalGapMs(makeStraightLine(), { x: 0, y: 0, z: 1 }, NaN)).toBeNull();
  });

  it('returns null when pilotPos is missing x', () => {
    expect(computeRivalGapMs(makeStraightLine(), { y: 0, z: 1 }, 1)).toBeNull();
  });
});

describe('computeRivalGapMs — BEHIND rival → positive delta', () => {
  // Rival ran the straight at 1 s per 10 m. Pilot is at y=10 (rival t=1)
  // but pilot took 2 s to get here. Pilot is BEHIND: delta = +1000 ms.
  it('returns positive delta when pilot is BEHIND the rival', () => {
    const samples = makeStraightLine(5);
    const delta = computeRivalGapMs(samples, { x: 0, y: 10, z: 1 }, 2);
    expect(delta).toBeCloseTo(1000, 0);
    expect(delta).toBeGreaterThan(0);
  });

  it('returns +500 ms for a half-second deficit', () => {
    const samples = makeStraightLine(5);
    const delta = computeRivalGapMs(samples, { x: 0, y: 20, z: 1 }, 2.5);
    expect(delta).toBeCloseTo(500, 0);
    expect(delta).toBeGreaterThan(0);
  });
});

describe('computeRivalGapMs — AHEAD of rival → negative delta', () => {
  // Pilot at y=10 (rival t=1) but pilot's elapsed is 0.5 s → pilot is AHEAD.
  it('returns negative delta when pilot is AHEAD of the rival', () => {
    const samples = makeStraightLine(5);
    const delta = computeRivalGapMs(samples, { x: 0, y: 10, z: 1 }, 0.5);
    expect(delta).toBeCloseTo(-500, 0);
    expect(delta).toBeLessThan(0);
  });

  it('returns −2000 ms for a two-second lead', () => {
    const samples = makeStraightLine(5);
    const delta = computeRivalGapMs(samples, { x: 0, y: 30, z: 1 }, 1);
    expect(delta).toBeCloseTo(-2000, 0);
    expect(delta).toBeLessThan(0);
  });
});

describe('computeRivalGapMs — zero delta', () => {
  it('returns 0 when pilot exactly matches the rival position and time', () => {
    const samples = makeStraightLine(5);
    const delta = computeRivalGapMs(samples, { x: 0, y: 20, z: 1 }, 2);
    expect(delta).toBeCloseTo(0, 5);
  });
});

describe('computeRivalGapMs — spatial closest-sample selection', () => {
  it('picks the spatially closest rival sample (not time-closest)', () => {
    const samples = makeStraightLine(5); // y=0,10,20,30,40; t=0,1,2,3,4
    // Pilot at y=14: closer to t=1 (y=10, dist=4) than t=2 (y=20, dist=6).
    const delta = computeRivalGapMs(samples, { x: 0, y: 14, z: 1 }, 3);
    // Expected: pilotElapsed(3) − rivalT(1) = 2 s = 2000 ms
    expect(delta).toBeCloseTo(2000, 0);
  });
});

// ---------------------------------------------------------------------------
// (c) curated ghosts — all 3 blobs are importRivalBlob-parseable
// ---------------------------------------------------------------------------

describe('CURATED_RIVAL_GHOSTS — blob validity', () => {
  it('exports exactly 3 curated ghosts', () => {
    expect(CURATED_RIVAL_GHOSTS.length).toBe(3);
  });

  for (const ghost of CURATED_RIVAL_GHOSTS) {
    it(`curated ghost "${ghost.courseId}" is importRivalBlob-parseable`, () => {
      const result = importRivalBlob(ghost.blob, ghost.courseId);
      expect(result).not.toBeNull();
      expect(result.courseId).toBe(ghost.courseId);
      expect(result.samples.length).toBeGreaterThanOrEqual(2);
    });
  }

  it('all 3 curated ghost courseIds are distinct', () => {
    const ids = CURATED_RIVAL_GHOSTS.map((g) => g.courseId);
    expect(new Set(ids).size).toBe(3);
  });

  it('each curated ghost has a non-empty label', () => {
    for (const g of CURATED_RIVAL_GHOSTS) {
      expect(typeof g.label).toBe('string');
      expect(g.label.trim().length).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// (d) getCuratedGhostForCourse — display-name runtime path
//
// REGRESSION: _armRace passes challenge.course.name (display name, e.g.
// 'Shoreline Sprint') to ghost.setCourseName(), so loadCuratedGhost() calls
// getCuratedGhostForCourse('Shoreline Sprint') at runtime — NOT the slug.
// The old slug-only lookup returned null, making the headline "non-empty on
// first use" deliverable unreachable for every bundled course.
// ---------------------------------------------------------------------------

describe('getCuratedGhostForCourse — slug and display-name resolution', () => {
  // Find the 3 bundled challenges that have curated ghosts.
  const curatedIds = CURATED_RIVAL_GHOSTS.map((g) => g.courseId);
  const curatedChallenges = BUNDLED_CHALLENGES.filter((c) => curatedIds.includes(c.id));

  it('resolves via slug (existing / test path) — still returns the ghost', () => {
    for (const c of curatedChallenges) {
      const result = getCuratedGhostForCourse(c.id);
      expect(result, `slug "${c.id}" should find a curated ghost`).not.toBeNull();
      expect(result.courseId).toBe(c.id);
    }
  });

  it('resolves via display name (runtime path: what ghost.courseName holds after _armRace)', () => {
    // This is the exact value _armRace sets: challenge.course.name
    // e.g. 'Shoreline Sprint', 'Island Circuit', 'Technical Slalom'
    for (const c of curatedChallenges) {
      const displayName = c.course.name;
      const result = getCuratedGhostForCourse(displayName);
      expect(result, `display name "${displayName}" must find a curated ghost (was broken before fix)`).not.toBeNull();
      expect(result.courseId).toBe(c.id);
    }
  });

  it('returns null for an unknown identifier', () => {
    expect(getCuratedGhostForCourse('does-not-exist')).toBeNull();
    expect(getCuratedGhostForCourse('')).toBeNull();
    expect(getCuratedGhostForCourse(null)).toBeNull();
    expect(getCuratedGhostForCourse(undefined)).toBeNull();
  });

  it('display-name lookup resolves to the same entry as the slug lookup', () => {
    for (const c of curatedChallenges) {
      const bySlug = getCuratedGhostForCourse(c.id);
      const byName = getCuratedGhostForCourse(c.course.name);
      expect(bySlug).not.toBeNull();
      expect(byName).not.toBeNull();
      expect(byName.courseId).toBe(bySlug.courseId);
      expect(byName.label).toBe(bySlug.label);
    }
  });
});
