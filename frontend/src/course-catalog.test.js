import { describe, it, expect } from 'vitest';
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import {
  challengesAt, loadAlderCourse, readChallenge, challengeParams, courseStandings, bestGhostEntry,
} from './course-catalog.js';
import { elevationProfile, elevationSvg } from './course-preview.js';

describe('race selection', () => {
  it('resolves every venue to its own geometry after a reload', async () => {
    const alder = await loadAlderCourse();
    const seen = new Set();
    for (const scene of ['island', 'canyon', 'bando', 'alder']) {
      const courses = challengesAt(scene, alder);
      expect(courses.length).toBeGreaterThan(0);
      for (const challenge of courses) {
        expect(seen.has(challenge.id)).toBe(false);
        seen.add(challenge.id);
        const options = { ruleset: '+5s', boardClass: '5-inch', withGhost: true };
        const query = new URLSearchParams(challengeParams(challenge, options));
        expect(readChallenge(query, scene, alder)).toEqual({ challenge, options });
        expect(readChallenge(query, scene === 'canyon' ? 'island' : 'canyon', alder)).toBeNull();
      }
    }
    expect(seen.size).toBe(BUNDLED_CHALLENGES.length + 1);
    expect(challengesAt('alder', alder)[0].course.gates).toEqual(alder.gates);
  });

  it('falls back to the picker for unknown routes and ignores bad options', () => {
    expect(readChallenge(new URLSearchParams('challenge=other'), 'island')).toBeNull();
    const query = new URLSearchParams('challenge=shoreline-sprint&rule=-10&board=nope&ghost=false');
    expect(readChallenge(query, 'island').options).toEqual({ ruleset: 'strict', boardClass: 'All', withGhost: false });
  });

  it('ranks the selected class across quads and finds the fastest complete line', () => {
    const cut = { specClass: 'Micro', lapMs: 2000, missedGates: 1, ghost: [{}, {}] };
    const clean = { specClass: 'Micro', lapMs: 3000, ghost: [{}, {}] };
    const open = { specClass: 'Open', lapMs: 1000, ghost: [{}, {}] };
    const board = { entries: {
      'Course::time_trial::one': [clean], 'Course::time_trial::two': [cut],
      'Course::time_trial::three': [open], 'Course::n_laps-3::one': [clean],
    } };
    const rows = courseStandings(board, 'Course', 'time_trial', 'Micro');
    expect(rows).toEqual([cut, clean]);
    expect(bestGhostEntry(rows)).toBe(clean);
    expect(courseStandings(board, 'Course', 'time_trial')).toEqual([open, cut, clean]);
    expect(courseStandings(board, 'Course', 'time_trial', 'Tiny-Whoop')).toEqual([]);
  });
});

describe('race height profile', () => {
  it('uses distance flown through a stack and height relative to the first gate', () => {
    const profile = elevationProfile([10, 4, 12].map(z => ({ center: [0, 0, z] })));
    expect(profile).toEqual({
      highest: 2, lowest: -6, distance: 14,
      samples: [{ distance: 0, height: 0 }, { distance: 6, height: -6 }, { distance: 14, height: 2 }],
    });
    expect(elevationSvg(profile)).toContain('Gate 2 · -6 m');
  });
  it('can show a flat or degenerate route without drawing invalid points', () => {
    expect(elevationSvg(elevationProfile([{ center: [3, 0, 1] }]))).not.toMatch(/NaN|Infinity/);
    expect(elevationSvg(elevationProfile([]))).toBe('');
  });
});
