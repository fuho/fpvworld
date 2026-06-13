import { describe, it, expect, beforeEach } from 'vitest';
import {
  getTunes, getActiveIndex, getTuneCount,
  saveNewTune, updateTune, renameTune, deleteTune, setActiveIndex,
  applyTuneToConfig, cycleActiveTune, exportTunes, importTunes, _clearCache,
} from './tune-store.js';

// A minimal fc with the two parts a tune captures.
function fc(p) {
  return {
    rates: {
      roll: { curve: 'actual', center_sensitivity: 70, max_rate: 670, expo: 0.3 },
      pitch: { curve: 'actual', center_sensitivity: 70, max_rate: 670, expo: 0.3 },
      yaw: { curve: 'actual', center_sensitivity: 65, max_rate: 560, expo: 0.25 },
    },
    pid: {
      roll: { p, i: 123, d: 9, ff: 727 },
      pitch: { p, i: 123, d: 9, ff: 727 },
      yaw: { p: 125, i: 246, d: 0, ff: 727 },
    },
    airmode: true,
  };
}

function config(name, p) {
  return { name, fc: fc(p), total_mass_g: 28 };
}

beforeEach(() => {
  localStorage.clear();
  _clearCache();
});

describe('tune-store basics', () => {
  it('starts empty for an unknown drone', () => {
    expect(getTunes('Whoop')).toEqual([]);
    expect(getActiveIndex('Whoop')).toBe(-1);
    expect(getTuneCount('Whoop')).toBe(0);
  });

  it('saves a new tune and makes it active', () => {
    const idx = saveNewTune('Whoop', 'Smooth', fc(62));
    expect(idx).toBe(0);
    expect(getTuneCount('Whoop')).toBe(1);
    expect(getActiveIndex('Whoop')).toBe(0);
    expect(getTunes('Whoop')[0].name).toBe('Smooth');
    expect(getTunes('Whoop')[0].pid.roll.p).toBe(62);
  });

  it('falls back to an auto name when none is given', () => {
    saveNewTune('Whoop', '   ', fc(62));
    expect(getTunes('Whoop')[0].name).toBe('Tune 1');
  });

  it('captures only rates and pid, not other fc fields', () => {
    saveNewTune('Whoop', 'Smooth', fc(62));
    const t = getTunes('Whoop')[0];
    expect(Object.keys(t).sort()).toEqual(['name', 'pid', 'rates']);
  });

  it('snapshots are deep-copied (later fc edits do not leak in)', () => {
    const live = fc(62);
    saveNewTune('Whoop', 'Smooth', live);
    live.pid.roll.p = 999;
    expect(getTunes('Whoop')[0].pid.roll.p).toBe(62);
  });
});

describe('update / rename / delete', () => {
  it('updates a tune in place, keeping its name', () => {
    saveNewTune('Whoop', 'Smooth', fc(62));
    expect(updateTune('Whoop', 0, fc(80))).toBe(true);
    expect(getTunes('Whoop')[0].name).toBe('Smooth');
    expect(getTunes('Whoop')[0].pid.roll.p).toBe(80);
  });

  it('renames a tune; rejects blank names', () => {
    saveNewTune('Whoop', 'Smooth', fc(62));
    expect(renameTune('Whoop', 0, 'Racey')).toBe(true);
    expect(getTunes('Whoop')[0].name).toBe('Racey');
    expect(renameTune('Whoop', 0, '   ')).toBe(false);
    expect(getTunes('Whoop')[0].name).toBe('Racey');
  });

  it('deletes a tune and fixes up the active index', () => {
    saveNewTune('Whoop', 'A', fc(10)); // idx 0
    saveNewTune('Whoop', 'B', fc(20)); // idx 1, active
    saveNewTune('Whoop', 'C', fc(30)); // idx 2, active
    setActiveIndex('Whoop', 2);
    deleteTune('Whoop', 0); // removing before active shifts it down
    expect(getTuneCount('Whoop')).toBe(2);
    expect(getActiveIndex('Whoop')).toBe(1); // C is now at index 1
    expect(getTunes('Whoop')[1].name).toBe('C');
  });

  it('clears active index when the active tune is deleted', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(getActiveIndex('Whoop')).toBe(0);
    deleteTune('Whoop', 0);
    expect(getActiveIndex('Whoop')).toBe(-1);
  });
});

describe('applyTuneToConfig', () => {
  it('replaces fc.rates and fc.pid, leaves the rest, and does not mutate input', () => {
    const cfg = config('Whoop', 62);
    const tune = { name: 'Racey', ...exportSingle(fc(99)) };
    const next = applyTuneToConfig(cfg, tune);
    expect(next.fc.pid.roll.p).toBe(99);
    expect(next.fc.airmode).toBe(true); // untouched fc field preserved
    expect(next.total_mass_g).toBe(28);
    expect(cfg.fc.pid.roll.p).toBe(62); // original untouched
  });
});

// Build a {rates,pid} pair like a tune body.
function exportSingle(f) {
  return { rates: f.rates, pid: f.pid };
}

describe('cycleActiveTune', () => {
  it('returns null with no tunes', () => {
    expect(cycleActiveTune('Whoop')).toBeNull();
  });

  it('wraps through tunes in order', () => {
    saveNewTune('Whoop', 'A', fc(10)); // active 0
    saveNewTune('Whoop', 'B', fc(20)); // active 1
    expect(cycleActiveTune('Whoop')).toMatchObject({ index: 0 }); // wrap 1 -> 0
    expect(cycleActiveTune('Whoop')).toMatchObject({ index: 1 });
    expect(cycleActiveTune('Whoop')).toMatchObject({ index: 0 });
  });

  it('with one tune re-selects it', () => {
    saveNewTune('Whoop', 'Only', fc(10));
    expect(cycleActiveTune('Whoop')).toMatchObject({ index: 0, tune: { name: 'Only' } });
  });
});

describe('persistence and export/import', () => {
  it('survives a cache drop (reads back from localStorage)', () => {
    saveNewTune('Whoop', 'Smooth', fc(62));
    _clearCache();
    expect(getTuneCount('Whoop')).toBe(1);
    expect(getTunes('Whoop')[0].name).toBe('Smooth');
  });

  it('keeps tunes separate per drone name', () => {
    saveNewTune('Whoop', 'W', fc(62));
    saveNewTune('Freestyle', 'F', fc(45));
    expect(getTunes('Whoop')).toHaveLength(1);
    expect(getTunes('Freestyle')[0].name).toBe('F');
  });

  it('exports and re-imports a payload onto another drone', () => {
    saveNewTune('Whoop', 'Smooth', fc(62));
    const payload = exportTunes('Whoop');
    importTunes('Clone', payload);
    expect(getTunes('Clone')[0].name).toBe('Smooth');
    expect(getActiveIndex('Clone')).toBe(0);
  });

  it('importing a malformed payload yields an empty store, not a crash', () => {
    importTunes('Whoop', { tunes: 'not-an-array' });
    expect(getTunes('Whoop')).toEqual([]);
    importTunes('Whoop', null);
    expect(getTunes('Whoop')).toEqual([]);
  });

  it('drops malformed tune entries on import', () => {
    importTunes('Whoop', {
      tunes: [
        { name: 'ok', rates: {}, pid: {} },
        { name: 'missing-pid', rates: {} },
        null,
      ],
      activeIndex: 0,
    });
    expect(getTunes('Whoop')).toHaveLength(1);
    expect(getTunes('Whoop')[0].name).toBe('ok');
  });

  it('clamps an out-of-range active index from storage', () => {
    importTunes('Whoop', { tunes: [{ name: 'a', rates: {}, pid: {} }], activeIndex: 9 });
    expect(getActiveIndex('Whoop')).toBe(-1);
  });
});
