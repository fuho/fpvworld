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

// Build a {rates,pid} pair like a tune body.
function exportSingle(f) {
  return { rates: f.rates, pid: f.pid };
}
