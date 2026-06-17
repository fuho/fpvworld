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
