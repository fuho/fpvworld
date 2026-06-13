// Round-trip and robustness tests for tune-store export/import (tune-store.js).
//
// Complements tune-store.test.js: these focus on the configurator export/import
// path — full fidelity round-trips, deep-clone isolation, activeIndex
// preservation, and resilience to hostile/partial payloads.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  getTunes, getActiveIndex, getTuneCount,
  saveNewTune, setActiveIndex, applyTuneToConfig,
  exportTunes, importTunes, _clearCache,
} from './tune-store.js';

// A minimal fc with the two parts a tune captures.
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

beforeEach(() => {
  localStorage.clear();
  _clearCache();
});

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
