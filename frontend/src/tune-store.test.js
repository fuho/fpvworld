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
      roll: { curve: 'actual', rc_rate: 7, rc_expo: 30, super_rate: 67 },
      pitch: { curve: 'actual', rc_rate: 7, rc_expo: 30, super_rate: 67 },
      yaw: { curve: 'actual', rc_rate: 7, rc_expo: 25, super_rate: 56 },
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

describe('tune-store edge cases: setActiveIndex', () => {
  it('rejects negative index out of range', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(setActiveIndex('Whoop', -2)).toBe(false);
    expect(getActiveIndex('Whoop')).toBe(0); // unchanged
  });

  it('rejects index >= tune count', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(setActiveIndex('Whoop', 1)).toBe(false);
    expect(getActiveIndex('Whoop')).toBe(0);
  });

  it('accepts -1 to clear active index', () => {
    saveNewTune('Whoop', 'A', fc(10));
    saveNewTune('Whoop', 'B', fc(20));
    expect(setActiveIndex('Whoop', -1)).toBe(true);
    expect(getActiveIndex('Whoop')).toBe(-1);
  });

  it('sets valid indices correctly', () => {
    saveNewTune('Whoop', 'A', fc(10));
    saveNewTune('Whoop', 'B', fc(20));
    saveNewTune('Whoop', 'C', fc(30));
    expect(setActiveIndex('Whoop', 0)).toBe(true);
    expect(getActiveIndex('Whoop')).toBe(0);
    expect(setActiveIndex('Whoop', 2)).toBe(true);
    expect(getActiveIndex('Whoop')).toBe(2);
    expect(setActiveIndex('Whoop', 1)).toBe(true);
    expect(getActiveIndex('Whoop')).toBe(1);
  });
});

describe('tune-store edge cases: updateTune', () => {
  it('rejects update to non-existent index', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(updateTune('Whoop', 1, fc(20))).toBe(false);
    expect(updateTune('Whoop', -1, fc(20))).toBe(false);
  });

  it('sets active index to updated tune', () => {
    saveNewTune('Whoop', 'A', fc(10));
    saveNewTune('Whoop', 'B', fc(20));
    setActiveIndex('Whoop', 0);
    expect(getActiveIndex('Whoop')).toBe(0);
    expect(updateTune('Whoop', 1, fc(99))).toBe(true);
    expect(getActiveIndex('Whoop')).toBe(1); // active shifts to updated tune
  });

  it('does not mutate the original fc passed to updateTune', () => {
    saveNewTune('Whoop', 'A', fc(10));
    const live = fc(20);
    expect(updateTune('Whoop', 0, live)).toBe(true);
    live.pid.roll.p = 999;
    expect(getTunes('Whoop')[0].pid.roll.p).toBe(20); // not 999
  });

  it('preserves the tune name across update', () => {
    saveNewTune('Whoop', 'NamedTune', fc(10));
    expect(updateTune('Whoop', 0, fc(99))).toBe(true);
    expect(getTunes('Whoop')[0].name).toBe('NamedTune');
  });
});

describe('tune-store edge cases: renameTune', () => {
  it('rejects rename of non-existent index', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(renameTune('Whoop', 1, 'NewName')).toBe(false);
    expect(renameTune('Whoop', -1, 'NewName')).toBe(false);
  });

  it('rejects empty or whitespace-only names', () => {
    saveNewTune('Whoop', 'Original', fc(10));
    expect(renameTune('Whoop', 0, '')).toBe(false);
    expect(renameTune('Whoop', 0, '   ')).toBe(false);
    expect(renameTune('Whoop', 0, '\t\n')).toBe(false);
    expect(getTunes('Whoop')[0].name).toBe('Original');
  });

  it('trims whitespace from valid names', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(renameTune('Whoop', 0, '  SpacedName  ')).toBe(true);
    expect(getTunes('Whoop')[0].name).toBe('SpacedName');
  });

  it('accepts names with special characters', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(renameTune('Whoop', 0, 'Tune™ (αβγ) 🎮')).toBe(true);
    expect(getTunes('Whoop')[0].name).toBe('Tune™ (αβγ) 🎮');
  });

  it('does not move active index on rename', () => {
    saveNewTune('Whoop', 'A', fc(10));
    saveNewTune('Whoop', 'B', fc(20));
    setActiveIndex('Whoop', 0);
    renameTune('Whoop', 1, 'NewB');
    expect(getActiveIndex('Whoop')).toBe(0);
  });
});

describe('tune-store edge cases: deleteTune', () => {
  it('rejects delete of non-existent index', () => {
    saveNewTune('Whoop', 'A', fc(10));
    expect(deleteTune('Whoop', 1)).toBe(false);
    expect(deleteTune('Whoop', -1)).toBe(false);
    expect(getTuneCount('Whoop')).toBe(1);
  });

  it('deletes last tune', () => {
    saveNewTune('Whoop', 'Only', fc(10));
    expect(deleteTune('Whoop', 0)).toBe(true);
    expect(getTuneCount('Whoop')).toBe(0);
    expect(getActiveIndex('Whoop')).toBe(-1);
  });

  it('shifts active index down when deleting a tune after the active one', () => {
    saveNewTune('Whoop', 'A', fc(10)); // 0
    saveNewTune('Whoop', 'B', fc(20)); // 1
    saveNewTune('Whoop', 'C', fc(30)); // 2, active
    setActiveIndex('Whoop', 2);
    deleteTune('Whoop', 1); // remove B
    expect(getActiveIndex('Whoop')).toBe(1); // C moved down
    expect(getTunes('Whoop')[1].name).toBe('C');
  });

  it('does not change active index when deleting after active', () => {
    saveNewTune('Whoop', 'A', fc(10)); // 0, active
    saveNewTune('Whoop', 'B', fc(20)); // 1
    saveNewTune('Whoop', 'C', fc(30)); // 2
    setActiveIndex('Whoop', 0);
    deleteTune('Whoop', 2);
    expect(getActiveIndex('Whoop')).toBe(0);
  });
});

describe('tune-store edge cases: cycleActiveTune', () => {
  it('returns correct tune object from cycle', () => {
    saveNewTune('Whoop', 'Alpha', fc(10));
    saveNewTune('Whoop', 'Beta', fc(20));
    const result = cycleActiveTune('Whoop');
    expect(result.tune.name).toBe('Alpha');
    expect(result.tune.pid.roll.p).toBe(10);
  });

  it('cycles even when active index is -1', () => {
    saveNewTune('Whoop', 'A', fc(10));
    saveNewTune('Whoop', 'B', fc(20));
    setActiveIndex('Whoop', -1);
    const result = cycleActiveTune('Whoop');
    expect(result.index).toBe(0);
  });
});

describe('tune-store edge cases: applyTuneToConfig', () => {
  it('handles nested deeply-copied structures', () => {
    const cfg = config('Whoop', 62);
    const tune = { name: 'Deep', ...exportSingle(fc(99)) };
    const next = applyTuneToConfig(cfg, tune);

    // Mutate the result deeply
    next.fc.rates.roll.rc_rate = 999;
    next.fc.pid.pitch.i = 888;

    // Original tune should be unaffected
    expect(tune.rates.roll.rc_rate).toBe(7);
    expect(tune.pid.pitch.i).toBe(123);
  });

  it('preserves all fc fields except rates and pid', () => {
    const cfg = {
      name: 'Custom',
      fc: {
        rates: { roll: { rc_rate: 5 }, pitch: { rc_rate: 5 }, yaw: { rc_rate: 5 } },
        pid: { roll: { p: 10 }, pitch: { p: 10 }, yaw: { p: 10 } },
        airmode: false,
        custom_field: 'should_persist',
        nested: { deep: { value: 42 } },
      },
      other_top_level: 'stays',
    };
    const tune = { name: 'T', rates: { a: 1 }, pid: { b: 2 } };
    const next = applyTuneToConfig(cfg, tune);

    expect(next.fc.airmode).toBe(false);
    expect(next.fc.custom_field).toBe('should_persist');
    expect(next.fc.nested.deep.value).toBe(42);
    expect(next.other_top_level).toBe('stays');
    expect(next.fc.rates).toEqual({ a: 1 });
    expect(next.fc.pid).toEqual({ b: 2 });
  });
});

describe('tune-store edge cases: save/import roundtrips', () => {
  it('survives auto-numbering across multiple saves', () => {
    saveNewTune('Whoop', '', fc(10)); // Tune 1
    saveNewTune('Whoop', null, fc(20)); // Tune 2
    saveNewTune('Whoop', '', fc(30)); // Tune 3
    const names = getTunes('Whoop').map(t => t.name);
    expect(names).toEqual(['Tune 1', 'Tune 2', 'Tune 3']);
  });

  it('imports preserves deep structure of rates and pid', () => {
    const original = fc(77);
    saveNewTune('Whoop', 'Complex', original);
    const payload = exportTunes('Whoop');
    _clearCache();
    importTunes('NewDrone', payload);

    const imported = getTunes('NewDrone')[0];
    expect(imported.rates.roll).toEqual(original.rates.roll);
    expect(imported.pid.yaw).toEqual(original.pid.yaw);
  });

  it('imports with numeric negative activeIndex clamps to -1', () => {
    importTunes('Whoop', {
      tunes: [{ name: 'a', rates: {}, pid: {} }],
      activeIndex: -5,
    });
    expect(getActiveIndex('Whoop')).toBe(-1);
  });

  it('imports ignores tunes with missing name field', () => {
    importTunes('Whoop', {
      tunes: [
        { rates: {}, pid: {} }, // no name
        { name: 'good', rates: {}, pid: {} },
      ],
      activeIndex: 0,
    });
    expect(getTuneCount('Whoop')).toBe(1);
    expect(getTunes('Whoop')[0].name).toBe('good');
  });

  it('imports ignores tunes with undefined rates or pid', () => {
    importTunes('Whoop', {
      tunes: [
        { name: 'no-rates', pid: {} },
        { name: 'no-pid', rates: {} },
        { name: 'both', rates: {}, pid: {} },
      ],
      activeIndex: 0,
    });
    expect(getTuneCount('Whoop')).toBe(1);
    expect(getTunes('Whoop')[0].name).toBe('both');
  });
});

describe('tune-store edge cases: persistence across drones', () => {
  it('each drone maintains independent tunes and active indices', () => {
    saveNewTune('Whoop', 'W1', fc(10));
    saveNewTune('Whoop', 'W2', fc(20));
    saveNewTune('Freestyle', 'F1', fc(30));
    setActiveIndex('Whoop', 0);
    setActiveIndex('Freestyle', 0);

    _clearCache();

    expect(getTunes('Whoop')).toHaveLength(2);
    expect(getTunes('Freestyle')).toHaveLength(1);
    expect(getActiveIndex('Whoop')).toBe(0);
    expect(getActiveIndex('Freestyle')).toBe(0);
  });
});

describe('tune-store edge cases: saveNewTune naming', () => {
  it('increments auto-number correctly after deletions', () => {
    saveNewTune('Whoop', 'A', fc(10)); // index 0
    saveNewTune('Whoop', 'B', fc(20)); // index 1
    deleteTune('Whoop', 0);
    saveNewTune('Whoop', '', fc(30)); // Should be Tune 2 (based on pre-deletion count)
    const names = getTunes('Whoop').map(t => t.name);
    expect(names).toContain('Tune 2');
  });

  it('uses provided name even if it looks like auto-numbering', () => {
    saveNewTune('Whoop', 'Tune 999', fc(10));
    expect(getTunes('Whoop')[0].name).toBe('Tune 999');
  });
});

describe('tune-store edge cases: multiple drones integration', () => {
  it('import overwrites only the target drone', () => {
    saveNewTune('Whoop', 'W', fc(10));
    saveNewTune('Freestyle', 'F', fc(20));

    const whoop_payload = exportTunes('Whoop');
    importTunes('Freestyle', whoop_payload);

    expect(getTunes('Freestyle')).toHaveLength(1);
    expect(getTunes('Freestyle')[0].name).toBe('W');
    expect(getTunes('Whoop')).toHaveLength(1);
    expect(getTunes('Whoop')[0].name).toBe('W');
  });
});

describe('export/import round-trip (relocated)', () => {
  // Roundtrip's distinct fc: mixed yaw curve 'betaflight', ff param.
  // Defined here to shadow the module-level fc for these nested blocks only.
  function fc(p, ff = 727) {
    return {
      rates: {
        roll: { curve: 'actual', rc_rate: 7, rc_expo: 30, super_rate: 67 },
        pitch: { curve: 'actual', rc_rate: 7, rc_expo: 30, super_rate: 67 },
        // Mixed per-axis curve exercises that the round-trip is curve-agnostic.
        yaw: { curve: 'betaflight', rc_rate: 100, rc_expo: 25, super_rate: 70 },
      },
      pid: {
        roll: { p, i: 123, d: 9, ff },
        pitch: { p, i: 123, d: 9, ff },
        yaw: { p: 125, i: 246, d: 0, ff },
      },
      airmode: true,
    };
  }

  describe('export/import full round-trip', () => {
    it('round-trips a multi-tune store with its active index intact', () => {
      saveNewTune('Nazgul', 'Smooth', fc(40));
      saveNewTune('Nazgul', 'Racey', fc(55));
      saveNewTune('Nazgul', 'Cinematic', fc(33));
      setActiveIndex('Nazgul', 1);

      const payload = exportTunes('Nazgul');
      importTunes('NazgulClone', payload);

      expect(getTuneCount('NazgulClone')).toBe(3);
      expect(getActiveIndex('NazgulClone')).toBe(1);
      const names = getTunes('NazgulClone').map(t => t.name);
      expect(names).toEqual(['Smooth', 'Racey', 'Cinematic']);
      expect(getTunes('NazgulClone')[1].pid.roll.p).toBe(55);
      // Mixed rate curves survive the round-trip verbatim.
      expect(getTunes('NazgulClone')[0].rates.yaw.curve).toBe('betaflight');
    });

    it('serializes through JSON (a real config-file trip) without loss', () => {
      saveNewTune('FT5', 'Locked', fc(48, 800));
      setActiveIndex('FT5', 0);

      // Simulate the configurator stuffing _tunes into a config and re-reading it.
      const bundle = { name: 'FT5', _tunes: exportTunes('FT5') };
      const wire = JSON.parse(JSON.stringify(bundle));
      importTunes('FT5-restored', wire._tunes);

      expect(getTuneCount('FT5-restored')).toBe(1);
      expect(getTunes('FT5-restored')[0].pid.roll.ff).toBe(800);
      expect(getActiveIndex('FT5-restored')).toBe(0);
    });

    it('exported payload is a deep copy (later store edits do not leak in)', () => {
      saveNewTune('Whoop', 'A', fc(20));
      const payload = exportTunes('Whoop');
      // Mutate the live store afterwards.
      saveNewTune('Whoop', 'B', fc(99));
      // The previously exported payload must be unaffected.
      expect(payload.tunes).toHaveLength(1);
      expect(payload.tunes[0].pid.roll.p).toBe(20);
    });

    it('import overwrites the target store rather than merging', () => {
      saveNewTune('Dest', 'Old1', fc(10));
      saveNewTune('Dest', 'Old2', fc(11));
      expect(getTuneCount('Dest')).toBe(2);

      importTunes('Dest', { tunes: [{ name: 'New', rates: {}, pid: {} }], activeIndex: 0 });
      expect(getTuneCount('Dest')).toBe(1);
      expect(getTunes('Dest')[0].name).toBe('New');
    });

    it('imported tunes persist across a cache drop', () => {
      importTunes('Persisted', { tunes: [{ name: 'Z', rates: {}, pid: {} }], activeIndex: 0 });
      _clearCache();
      expect(getTuneCount('Persisted')).toBe(1);
      expect(getTunes('Persisted')[0].name).toBe('Z');
    });

    it('exporting an empty store yields an empty, importable payload', () => {
      const payload = exportTunes('NeverTouched');
      expect(payload).toEqual({ tunes: [], activeIndex: -1 });
      importTunes('Target', payload);
      expect(getTunes('Target')).toEqual([]);
      expect(getActiveIndex('Target')).toBe(-1);
    });
  });

  describe('import robustness against hostile payloads', () => {
    it('coerces a non-integer activeIndex to -1', () => {
      importTunes('W', { tunes: [{ name: 'a', rates: {}, pid: {} }], activeIndex: 'nope' });
      expect(getActiveIndex('W')).toBe(-1);
    });

    it('coerces a negative-out-of-range activeIndex to -1', () => {
      importTunes('W', { tunes: [{ name: 'a', rates: {}, pid: {} }], activeIndex: -5 });
      expect(getActiveIndex('W')).toBe(-1);
    });

    it('keeps a valid activeIndex that is in range', () => {
      importTunes('W', {
        tunes: [{ name: 'a', rates: {}, pid: {} }, { name: 'b', rates: {}, pid: {} }],
        activeIndex: 1,
      });
      expect(getActiveIndex('W')).toBe(1);
    });

    it('drops entries missing rates or pid but keeps the good ones', () => {
      importTunes('W', {
        tunes: [
          { name: 'good', rates: {}, pid: {} },
          { name: 'no-pid', rates: {} },
          { name: 'no-rates', pid: {} },
          { rates: {}, pid: {} }, // no name
          'a string',
          42,
          { name: 'good2', rates: {}, pid: {} },
        ],
        activeIndex: 6,
      });
      const names = getTunes('W').map(t => t.name);
      expect(names).toEqual(['good', 'good2']);
      // activeIndex 6 is out of range for the 2 surviving entries -> -1.
      expect(getActiveIndex('W')).toBe(-1);
    });

    it('treats missing/garbage tunes arrays as empty', () => {
      importTunes('W', undefined);
      expect(getTunes('W')).toEqual([]);
      importTunes('W', { tunes: { not: 'an array' } });
      expect(getTunes('W')).toEqual([]);
      importTunes('W', 12345);
      expect(getTunes('W')).toEqual([]);
    });
  });

  describe('applyTuneToConfig edge cases', () => {
    it('does not mutate the source config or the tune', () => {
      const cfg = { name: 'X', fc: fc(60), total_mass_g: 28 };
      const tune = { name: 'T', rates: fc(99).rates, pid: fc(99).pid };
      const next = applyTuneToConfig(cfg, tune);
      expect(next.fc.pid.roll.p).toBe(99);
      expect(cfg.fc.pid.roll.p).toBe(60); // source untouched
      // Mutating the result must not bleed into the tune.
      next.fc.pid.roll.p = 5;
      expect(tune.pid.roll.p).toBe(99);
    });

    it('preserves untouched fc fields and other config keys', () => {
      const cfg = { name: 'X', fc: { ...fc(60), extra_flag: true }, total_mass_g: 31, props: { d: 5 } };
      const tune = { name: 'T', rates: fc(20).rates, pid: fc(20).pid };
      const next = applyTuneToConfig(cfg, tune);
      expect(next.fc.airmode).toBe(true);
      expect(next.fc.extra_flag).toBe(true);
      expect(next.total_mass_g).toBe(31);
      expect(next.props).toEqual({ d: 5 });
    });
  });
});
