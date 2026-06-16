import { describe, it, expect, beforeEach } from 'vitest';
import { loadProfile, saveProfile, recordCompletion, getRecord, getAllRecords } from './player-profile.js';

function makeStore() {
  const data = {};
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = v; },
    removeItem: (k) => { delete data[k]; },
  };
}

describe('loadProfile', () => {
  it('returns empty profile when store is empty', () => {
    const p = loadProfile(makeStore());
    expect(p.records).toEqual({});
  });

  it('returns empty profile on corrupt JSON', () => {
    const store = makeStore();
    store.setItem('fpvsim_player_profile_v1', '{invalid}');
    const p = loadProfile(store);
    expect(p.records).toEqual({});
  });
});

describe('recordCompletion', () => {
  let profile;
  beforeEach(() => { profile = { records: {} }; });

  it('records a new completion', () => {
    const changed = recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 12000);
    expect(changed).toBe(true);
    expect(profile.records['hover_hold_1'].bestMs).toBe(12000);
  });

  it('updates when a faster time comes in', () => {
    recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 12000);
    const changed = recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 9000);
    expect(changed).toBe(true);
    expect(profile.records['hover_hold_1'].bestMs).toBe(9000);
  });

  it('does NOT update when a slower time comes in', () => {
    recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 9000);
    const changed = recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 12000);
    expect(changed).toBe(false);
    expect(profile.records['hover_hold_1'].bestMs).toBe(9000);
  });

  it('stores medal when tiers provided', () => {
    const tiers = { gold: 8000, silver: 15000, bronze: 30000 };
    recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 7000, tiers);
    expect(profile.records['hover_hold_1'].medal).toBe('gold');
  });

  it('medal is null when no tiers', () => {
    recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 7000, null);
    expect(profile.records['hover_hold_1'].medal).toBe(null);
  });

  it('rejects invalid inputs', () => {
    expect(recordCompletion(profile, '', 'x', 5000)).toBe(false);
    expect(recordCompletion(profile, 'x', 'x', -1)).toBe(false);
    expect(recordCompletion(profile, 'x', 'x', NaN)).toBe(false);
  });
});

describe('saveProfile + loadProfile roundtrip', () => {
  it('roundtrips a profile', () => {
    const store = makeStore();
    const profile = { records: {} };
    recordCompletion(profile, 'hover_hold_1', 'Hover Hold', 9000, { gold: 8000, silver: 15000, bronze: 30000 });
    saveProfile(profile, store);
    const loaded = loadProfile(store);
    expect(loaded.records['hover_hold_1'].bestMs).toBe(9000);
    expect(loaded.records['hover_hold_1'].medal).toBe('silver');
  });
});

describe('getRecord', () => {
  it('returns null for unknown key', () => {
    expect(getRecord({ records: {} }, 'x')).toBe(null);
  });
  it('returns the record for a known key', () => {
    const profile = { records: {} };
    recordCompletion(profile, 'a', 'A', 1000);
    expect(getRecord(profile, 'a').bestMs).toBe(1000);
  });
});

describe('getAllRecords', () => {
  it('returns empty array when no records', () => {
    expect(getAllRecords({ records: {} })).toEqual([]);
  });
  it('returns all records sorted by key', () => {
    const profile = { records: {} };
    recordCompletion(profile, 'z_drill', 'Z', 1000);
    recordCompletion(profile, 'a_drill', 'A', 2000);
    const all = getAllRecords(profile);
    expect(all[0].key).toBe('a_drill');
    expect(all[1].key).toBe('z_drill');
  });
});
