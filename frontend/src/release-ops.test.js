import { describe, it, expect, beforeEach } from 'vitest';
import {
  APP_VERSION,
  STORAGE_SCHEMA_KEY,
  STORAGE_SCHEMA_VERSION,
  runStorageMigrations,
  recordRuntimeError,
  getRecentErrors,
  clearRecentErrors,
  buildDiagnosticsReport,
} from './release-ops.js';

function makeMemoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

describe('release-ops', () => {
  beforeEach(() => {
    clearRecentErrors();
  });

  it('stamps storage schema version and leaves valid JSON untouched', () => {
    const storage = makeMemoryStorage({
      fpvsim_tunes_v1: JSON.stringify({ quad: { p: 45 } }),
      fpvsim_courses_v1: JSON.stringify({ trackA: { gates: [] } }),
    });
    const res = runStorageMigrations(storage);
    expect(res.currentVersion).toBe(STORAGE_SCHEMA_VERSION);
    expect(res.quarantined).toEqual([]);
    expect(storage.getItem(STORAGE_SCHEMA_KEY)).toBe(String(STORAGE_SCHEMA_VERSION));
    expect(JSON.parse(storage.getItem('fpvsim_tunes_v1'))).toEqual({ quad: { p: 45 } });
  });

  it('quarantines corrupt JSON keys without wiping healthy keys', () => {
    const storage = makeMemoryStorage({
      fpvsim_tunes_v1: '{broken json',
      fpvsim_courses_v1: JSON.stringify({ ok: true }),
    });
    const res = runStorageMigrations(storage);
    expect(res.quarantined).toEqual(['fpvsim_tunes_v1']);
    expect(storage.getItem('fpvsim_tunes_v1')).toBeNull();
    expect(storage.getItem('fpvsim_corrupt_backup_fpvsim_tunes_v1')).toBe('{broken json');
    expect(JSON.parse(storage.getItem('fpvsim_courses_v1'))).toEqual({ ok: true });
  });

  it('caps recorded runtime errors and includes them in diagnostics report', () => {
    for (let i = 0; i < 15; i++) {
      recordRuntimeError('test', new Error(`err-${i}`));
    }
    expect(getRecentErrors().length).toBe(12);
    const md = buildDiagnosticsReport({
      uiMode: 'game',
      venue: 'island',
      droneName: '5-inch Freestyle',
    });
    expect(md).toContain(APP_VERSION);
    expect(md).toContain('game');
    expect(md).toContain('island');
    expect(md).toContain('5-inch Freestyle');
    expect(md).toContain('err-14');
  });
});
