import { describe, it, expect, beforeEach } from 'vitest';
import { loadBestLap, saveBestLap, clearBestLap, _clearCache } from './course-store.js';

beforeEach(() => {
  localStorage.clear();
  _clearCache();
});

describe('course-store best laps', () => {
  it('returns null for an unrecorded course × drone', () => {
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });

  it('persists and reads back a best lap', () => {
    expect(saveBestLap('sprint', 'Whoop', 12000)).toBe(true);
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(12000);
  });

  it('only overwrites when the new lap is faster', () => {
    saveBestLap('sprint', 'Whoop', 12000);
    expect(saveBestLap('sprint', 'Whoop', 13000)).toBe(false); // slower
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(12000);
    expect(saveBestLap('sprint', 'Whoop', 11000)).toBe(true); // faster
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(11000);
  });

  it('keeps records independent across courses for the same drone', () => {
    saveBestLap('sprint', 'Whoop', 9000);
    saveBestLap('endurance', 'Whoop', 60000);
    // The long-course time must not be seen as "slower" against the sprint PB,
    // and the sprint PB must not leak into the endurance record (regression
    // for the drone-only-keyed bug).
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(9000);
    expect(loadBestLap('endurance', 'Whoop').bestLapMs).toBe(60000);
    // A new endurance PB leaves the sprint record untouched.
    expect(saveBestLap('endurance', 'Whoop', 55000)).toBe(true);
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(9000);
  });

  it('keeps records independent across drones on the same course', () => {
    saveBestLap('sprint', 'Whoop', 9000);
    saveBestLap('sprint', 'Nazgul', 7000);
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(9000);
    expect(loadBestLap('sprint', 'Nazgul').bestLapMs).toBe(7000);
  });

  it('clears a single course × drone record without touching others', () => {
    saveBestLap('sprint', 'Whoop', 9000);
    saveBestLap('endurance', 'Whoop', 60000);
    clearBestLap('sprint', 'Whoop');
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
    expect(loadBestLap('endurance', 'Whoop').bestLapMs).toBe(60000);
  });

  it('rejects invalid inputs', () => {
    expect(saveBestLap('', 'Whoop', 9000)).toBe(false);
    expect(saveBestLap('sprint', '', 9000)).toBe(false);
    expect(saveBestLap('sprint', 'Whoop', 0)).toBe(false);
    expect(saveBestLap('sprint', 'Whoop', NaN)).toBe(false);
    expect(loadBestLap('', 'Whoop')).toBeNull();
  });
});

describe('course-store edge cases: input validation', () => {
  it('rejects negative lap times', () => {
    expect(saveBestLap('sprint', 'Whoop', -1)).toBe(false);
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });

  it('rejects non-finite numbers', () => {
    expect(saveBestLap('sprint', 'Whoop', Infinity)).toBe(false);
    expect(saveBestLap('sprint', 'Whoop', -Infinity)).toBe(false);
    expect(saveBestLap('sprint', 'Whoop', NaN)).toBe(false);
  });

  it('rejects null/undefined/non-numeric lap times', () => {
    expect(saveBestLap('sprint', 'Whoop', null)).toBe(false);
    expect(saveBestLap('sprint', 'Whoop', undefined)).toBe(false);
    expect(saveBestLap('sprint', 'Whoop', 'not-a-number')).toBe(false);
    expect(saveBestLap('sprint', 'Whoop', {})).toBe(false);
  });

  it('rejects empty strings for course/drone names', () => {
    expect(saveBestLap('', 'Whoop', 5000)).toBe(false);
    expect(saveBestLap('sprint', '', 5000)).toBe(false);
    expect(saveBestLap(null, 'Whoop', 5000)).toBe(false);
    expect(saveBestLap('sprint', null, 5000)).toBe(false);
    expect(loadBestLap('', 'Whoop')).toBeNull();
    expect(loadBestLap('sprint', '')).toBeNull();
  });

  it('rejects clearBestLap with missing parameters', () => {
    saveBestLap('sprint', 'Whoop', 5000);
    clearBestLap('', 'Whoop');
    // Should still be there
    expect(loadBestLap('sprint', 'Whoop')).not.toBeNull();
    clearBestLap('sprint', '');
    // Should still be there
    expect(loadBestLap('sprint', 'Whoop')).not.toBeNull();
  });
});

describe('course-store edge cases: boundary times', () => {
  it('handles very small positive lap times', () => {
    expect(saveBestLap('sprint', 'Whoop', 0.001)).toBe(true);
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(0.001);
  });

  it('handles very large lap times', () => {
    const huge = Number.MAX_SAFE_INTEGER;
    expect(saveBestLap('marathon', 'Whoop', huge)).toBe(true);
    expect(loadBestLap('marathon', 'Whoop').bestLapMs).toBe(huge);
  });

  it('treats equal times as not an improvement', () => {
    expect(saveBestLap('sprint', 'Whoop', 12000)).toBe(true);
    expect(saveBestLap('sprint', 'Whoop', 12000)).toBe(false); // exactly equal, not faster
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(12000);
  });

  it('handles fractional milliseconds', () => {
    expect(saveBestLap('sprint', 'Whoop', 12345.6789)).toBe(true);
    expect(loadBestLap('sprint', 'Whoop').bestLapMs).toBe(12345.6789);
  });
});

describe('course-store edge cases: timestamp handling', () => {
  it('records a timestamp on save', () => {
    const before = Date.now();
    expect(saveBestLap('sprint', 'Whoop', 12000)).toBe(true);
    const after = Date.now();

    const record = loadBestLap('sprint', 'Whoop');
    expect(record.timestamp).toBeGreaterThanOrEqual(before);
    expect(record.timestamp).toBeLessThanOrEqual(after);
  });

  it('updates timestamp when a new best is set', () => {
    saveBestLap('sprint', 'Whoop', 12000);
    const first = loadBestLap('sprint', 'Whoop').timestamp;

    // Wait a tiny bit to ensure timestamps differ
    const start = Date.now();
    while (Date.now() === start) {} // spin until next ms

    saveBestLap('sprint', 'Whoop', 11000);
    const second = loadBestLap('sprint', 'Whoop').timestamp;

    expect(second).toBeGreaterThan(first);
  });

  it('preserves timestamp when a slower time is rejected', () => {
    saveBestLap('sprint', 'Whoop', 12000);
    const original = loadBestLap('sprint', 'Whoop').timestamp;

    saveBestLap('sprint', 'Whoop', 13000); // rejected as slower

    const unchanged = loadBestLap('sprint', 'Whoop').timestamp;
    expect(unchanged).toBe(original);
  });
});

describe('course-store edge cases: persistence and caching', () => {
  it('loads from localStorage on first read', () => {
    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', JSON.stringify({
      bestLapMs: 9999,
      timestamp: 1234567890,
    }));
    const record = loadBestLap('sprint', 'Whoop');
    expect(record.bestLapMs).toBe(9999);
    expect(record.timestamp).toBe(1234567890);
  });

  it('caches the record after first load', () => {
    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', JSON.stringify({
      bestLapMs: 9999,
      timestamp: 1234567890,
    }));
    loadBestLap('sprint', 'Whoop');
    localStorage.removeItem('fpvsim_best_lap_sprint_Whoop');
    const cached = loadBestLap('sprint', 'Whoop');
    expect(cached.bestLapMs).toBe(9999);
  });

  it('recovers from malformed localStorage data', () => {
    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', 'not json at all');
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });

  it('ignores invalid stored entries (missing bestLapMs)', () => {
    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', JSON.stringify({
      timestamp: 1234567890,
      // no bestLapMs
    }));
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });

  it('ignores stored entries with non-numeric bestLapMs', () => {
    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', JSON.stringify({
      bestLapMs: 'not-a-number',
      timestamp: 1234567890,
    }));
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });

  it('ignores stored entries with non-positive bestLapMs', () => {
    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', JSON.stringify({
      bestLapMs: 0,
      timestamp: 1234567890,
    }));
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();

    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', JSON.stringify({
      bestLapMs: -100,
      timestamp: 1234567890,
    }));
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });

  it('clears cache on _clearCache and re-reads from storage', () => {
    saveBestLap('sprint', 'Whoop', 12000);
    _clearCache();
    localStorage.removeItem('fpvsim_best_lap_sprint_Whoop');
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });
});

describe('course-store edge cases: multi-course, multi-drone interactions', () => {
  it('each course × drone combination is independent', () => {
    const pairs = [
      ['sprint', 'Whoop', 5000],
      ['sprint', 'Nazgul', 4000],
      ['endurance', 'Whoop', 60000],
      ['endurance', 'Nazgul', 55000],
    ];
    pairs.forEach(([course, drone, time]) => {
      saveBestLap(course, drone, time);
    });

    pairs.forEach(([course, drone, time]) => {
      const record = loadBestLap(course, drone);
      expect(record.bestLapMs).toBe(time);
    });
  });

  it('clearing one record does not affect others', () => {
    saveBestLap('sprint', 'Whoop', 5000);
    saveBestLap('sprint', 'Nazgul', 4000);
    saveBestLap('endurance', 'Whoop', 60000);

    clearBestLap('sprint', 'Whoop');

    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
    expect(loadBestLap('sprint', 'Nazgul')).not.toBeNull();
    expect(loadBestLap('endurance', 'Whoop')).not.toBeNull();
  });

  it('handles same course name across different drones', () => {
    const courses = ['A', 'B', 'C'];
    const drones = ['D1', 'D2', 'D3'];
    for (const c of courses) {
      for (const d of drones) {
        saveBestLap(c, d, Math.random() * 50000);
      }
    }
    expect(loadBestLap('A', 'D1')).not.toBeNull();
    expect(loadBestLap('B', 'D2')).not.toBeNull();
    expect(loadBestLap('C', 'D3')).not.toBeNull();
  });

  it('improves best lap independently per course', () => {
    saveBestLap('short', 'Whoop', 5000);
    saveBestLap('long', 'Whoop', 60000);

    expect(saveBestLap('short', 'Whoop', 4000)).toBe(true);
    expect(saveBestLap('long', 'Whoop', 59000)).toBe(true);
    expect(saveBestLap('short', 'Whoop', 59000)).toBe(false); // would be slow for short course (59000 > 4000)
    expect(saveBestLap('long', 'Whoop', 58000)).toBe(true); // improves long course (58000 < 59000)

    expect(loadBestLap('short', 'Whoop').bestLapMs).toBe(4000);
    expect(loadBestLap('long', 'Whoop').bestLapMs).toBe(58000);
  });
});

describe('course-store edge cases: persistence after failures', () => {
  it('degrades gracefully if localStorage is unavailable on save', () => {
    // This tests the try/catch in saveBestLap; we can't actually disable localStorage
    // in vitest without mocking, but we verify the function doesn't throw
    expect(() => {
      saveBestLap('sprint', 'Whoop', 5000);
    }).not.toThrow();
  });

  it('returns null if localStorage JSON parse fails', () => {
    localStorage.setItem('fpvsim_best_lap_sprint_Whoop', '{invalid json}');
    expect(loadBestLap('sprint', 'Whoop')).toBeNull();
  });
});

describe('course-store edge cases: special characters in names', () => {
  it('handles special characters in course names', () => {
    expect(saveBestLap('track™ (v2)', 'Whoop', 5000)).toBe(true);
    expect(loadBestLap('track™ (v2)', 'Whoop').bestLapMs).toBe(5000);
  });

  it('handles special characters in drone names', () => {
    expect(saveBestLap('sprint', 'Quad™ αβγ 🚁', 5000)).toBe(true);
    expect(loadBestLap('sprint', 'Quad™ αβγ 🚁').bestLapMs).toBe(5000);
  });

  it('treats whitespace variations as different keys', () => {
    saveBestLap('sprint', 'Whoop', 5000);
    expect(loadBestLap('sprint ', 'Whoop')).toBeNull(); // trailing space
    expect(loadBestLap(' sprint', 'Whoop')).toBeNull(); // leading space
  });
});
