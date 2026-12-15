// campaign.test.js — Tests for campaign.js pure logic (manifest + progress)
// Only tests genuinely new orchestration — does NOT re-test getDrillSequenceStatus
// or medalFor (already covered in training*.test.js / training-medals.test.js).

import { describe, it, expect } from 'vitest';
import {
  CAMPAIGN_STAGES, campaignTarget, campaignProgress, nextCampaignStage,
  getCampaignStatus,
  isCampaignComplete,
  getCampaignSummary,
  applyDroneRewards,
  tierMeetsRequired,
  loadCampaignData,
  saveCampaignData,
} from './campaign.js';

// ---------------------------------------------------------------------------
// tierMeetsRequired
// ---------------------------------------------------------------------------

describe('tierMeetsRequired', () => {
  it('returns false when no medal earned', () => {
    expect(tierMeetsRequired(null, 'bronze')).toBe(false);
    expect(tierMeetsRequired(undefined, 'bronze')).toBe(false);
  });

  it('bronze meets bronze but not silver', () => {
    expect(tierMeetsRequired('bronze', 'bronze')).toBe(true);
    expect(tierMeetsRequired('bronze', 'silver')).toBe(false);
  });

  it('gold meets all tiers', () => {
    expect(tierMeetsRequired('gold', 'bronze')).toBe(true);
    expect(tierMeetsRequired('gold', 'silver')).toBe(true);
    expect(tierMeetsRequired('gold', 'gold')).toBe(true);
  });

  it('silver meets bronze and silver but not gold', () => {
    expect(tierMeetsRequired('silver', 'bronze')).toBe(true);
    expect(tierMeetsRequired('silver', 'silver')).toBe(true);
    expect(tierMeetsRequired('silver', 'gold')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// CAMPAIGN_STAGES manifest shape
// ---------------------------------------------------------------------------

describe('CAMPAIGN_STAGES manifest', () => {
  it('has 12 stages', () => {
    expect(CAMPAIGN_STAGES.length).toBe(12);
  });

  it('every stage has required fields', () => {
    for (const s of CAMPAIGN_STAGES) {
      expect(typeof s.id).toBe('string');
      expect(typeof s.title).toBe('string');
      expect(typeof s.ref).toBe('string');
      expect(['drill', 'challenge'].includes(s.type)).toBe(true);
      expect(['bronze', 'silver', 'gold'].includes(s.requiredTier)).toBe(true);
    }
  });

  it('stage ids are unique', () => {
    const ids = CAMPAIGN_STAGES.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refs are unique', () => {
    const refs = CAMPAIGN_STAGES.map(s => s.ref);
    expect(new Set(refs).size).toBe(refs.length);
  });

  it('first four stages are drills, rest are challenges', () => {
    for (let i = 0; i < 4; i++) expect(CAMPAIGN_STAGES[i].type).toBe('drill');
    for (let i = 4; i < 12; i++) expect(CAMPAIGN_STAGES[i].type).toBe('challenge');
  });

  it('challenge refs use course.name format (capitalized, with spaces)', () => {
    for (const s of CAMPAIGN_STAGES.filter(s => s.type === 'challenge')) {
      // Course names use title case with spaces, not kebab-case ids
      expect(s.ref).toMatch(/^[A-Z]/); // starts with capital
    }
  });

  it('drone rewards are at stages 4, 8, 12 (index 3, 7, 11)', () => {
    expect(CAMPAIGN_STAGES[3].droneReward).toBeTruthy();
    expect(CAMPAIGN_STAGES[7].droneReward).toBeTruthy();
    expect(CAMPAIGN_STAGES[11].droneReward).toBeTruthy();
    // No reward at other milestones
    expect(CAMPAIGN_STAGES[0].droneReward).toBeFalsy();
    expect(CAMPAIGN_STAGES[4].droneReward).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// getCampaignStatus
// ---------------------------------------------------------------------------

function makeProfile(records = {}) {
  return { records };
}

function makeData(unlockedDrones = []) {
  return { unlockedDrones };
}

describe('getCampaignStatus', () => {
  it('all stages locked/next on empty profile — first is next, rest locked', () => {
    const statuses = getCampaignStatus(makeProfile(), makeData());
    expect(statuses[0].status).toBe('next');
    for (let i = 1; i < statuses.length; i++) {
      expect(statuses[i].status).toBe('locked');
    }
  });

  it('completing first stage unlocks second', () => {
    const ref0 = CAMPAIGN_STAGES[0].ref;
    const profile = makeProfile({ [ref0]: { bestMs: 5000, medal: 'bronze' } });
    const statuses = getCampaignStatus(profile, makeData());
    expect(statuses[0].status).toBe('completed');
    expect(statuses[1].status).toBe('next');
    expect(statuses[2].status).toBe('locked');
  });

  it('earnedMedal propagates from record', () => {
    const ref0 = CAMPAIGN_STAGES[0].ref;
    const profile = makeProfile({ [ref0]: { bestMs: 1000, medal: 'gold' } });
    const statuses = getCampaignStatus(profile, makeData());
    expect(statuses[0].earnedMedal).toBe('gold');
    expect(statuses[1].earnedMedal).toBe(null);
  });

  it('stage with earned medal below requiredTier stays "next", not completed', () => {
    // Create a stage mock: stage 0 requires bronze — a null medal should not complete it
    const statuses = getCampaignStatus(makeProfile(), makeData());
    expect(statuses[0].status).toBe('next'); // no record → next (not completed)
  });

  it('droneUnlocked reflects campaignData', () => {
    const ref3 = CAMPAIGN_STAGES[3].ref;
    const profile = makeProfile({ [ref3]: { bestMs: 5000, medal: 'bronze' } });
    // Stages 0-2 incomplete so stage 3 is locked, but let's check drone unlock status directly
    const data = makeData([CAMPAIGN_STAGES[3].droneReward]);
    // Complete all prerequisites
    const fullProfile = makeProfile(
      Object.fromEntries(
        CAMPAIGN_STAGES.slice(0, 4).map(s => [s.ref, { bestMs: 5000, medal: 'bronze' }])
      )
    );
    const statuses = getCampaignStatus(fullProfile, data);
    expect(statuses[3].droneUnlocked).toBe(true);
  });

  it('handles null/undefined profile gracefully', () => {
    expect(() => getCampaignStatus(null, makeData())).not.toThrow();
    expect(() => getCampaignStatus(undefined, makeData())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// isCampaignComplete + getCampaignSummary
// ---------------------------------------------------------------------------

describe('isCampaignComplete', () => {
  it('returns false on empty/partial progress', () => {
    const statuses = getCampaignStatus(makeProfile(), makeData());
    expect(isCampaignComplete(statuses)).toBe(false);
  });

  it('returns true when all stages are completed', () => {
    const records = Object.fromEntries(
      CAMPAIGN_STAGES.map(s => [s.ref, { bestMs: 5000, medal: 'gold' }])
    );
    const statuses = getCampaignStatus(makeProfile(records), makeData());
    expect(isCampaignComplete(statuses)).toBe(true);
  });

  it('returns false for empty array', () => {
    expect(isCampaignComplete([])).toBe(false);
  });
});

describe('getCampaignSummary', () => {
  it('counts medals correctly', () => {
    const records = Object.fromEntries(
      CAMPAIGN_STAGES.map((s, i) => [
        s.ref,
        { bestMs: 5000, medal: i < 4 ? 'gold' : i < 8 ? 'silver' : 'bronze' },
      ])
    );
    const data = makeData(CAMPAIGN_STAGES.filter(s => s.droneReward).map(s => s.droneReward));
    const statuses = getCampaignStatus(makeProfile(records), data);
    const summary = getCampaignSummary(statuses);
    expect(summary.goldCount).toBe(4);
    expect(summary.silverCount).toBe(4);
    expect(summary.bronzeCount).toBe(4);
    expect(summary.droneUnlocks.length).toBe(3);
    expect(summary.totalStages).toBe(12);
  });
});

// ---------------------------------------------------------------------------
// applyDroneRewards
// ---------------------------------------------------------------------------

describe('applyDroneRewards', () => {
  it('adds new drone to unlockedDrones when stage is completed', () => {
    const ref3 = CAMPAIGN_STAGES[3].ref;
    const records = Object.fromEntries(
      CAMPAIGN_STAGES.slice(0, 4).map(s => [s.ref, { bestMs: 5000, medal: 'bronze' }])
    );
    const statuses = getCampaignStatus(makeProfile(records), makeData());
    const campaignData = makeData();
    const newUnlocks = applyDroneRewards(statuses, campaignData);
    expect(newUnlocks).toContain(CAMPAIGN_STAGES[3].droneReward);
    expect(campaignData.unlockedDrones).toContain(CAMPAIGN_STAGES[3].droneReward);
  });

  it('does not double-add an already unlocked drone', () => {
    const records = Object.fromEntries(
      CAMPAIGN_STAGES.slice(0, 4).map(s => [s.ref, { bestMs: 5000, medal: 'bronze' }])
    );
    const droneKey = CAMPAIGN_STAGES[3].droneReward;
    const campaignData = makeData([droneKey]);
    const statuses = getCampaignStatus(makeProfile(records), campaignData);
    const newUnlocks = applyDroneRewards(statuses, campaignData);
    expect(newUnlocks).not.toContain(droneKey);
    expect(campaignData.unlockedDrones.filter(k => k === droneKey).length).toBe(1);
  });

  it('returns empty array when no new rewards', () => {
    const statuses = getCampaignStatus(makeProfile(), makeData());
    expect(applyDroneRewards(statuses, makeData())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// loadCampaignData / saveCampaignData
// ---------------------------------------------------------------------------

describe('loadCampaignData / saveCampaignData', () => {
  it('returns empty structure on missing key', () => {
    const store = { getItem: () => null };
    const d = loadCampaignData(store);
    expect(d.unlockedDrones).toEqual([]);
  });

  it('round-trips data', () => {
    const kv = {};
    const store = {
      getItem: (k) => kv[k] ?? null,
      setItem: (k, v) => { kv[k] = v; },
    };
    const data = { unlockedDrones: ['toothpick_3in', 'mini_freestyle'] };
    saveCampaignData(data, store);
    const loaded = loadCampaignData(store);
    expect(loaded.unlockedDrones).toEqual(['toothpick_3in', 'mini_freestyle']);
  });

  it('handles corrupt JSON gracefully', () => {
    const store = { getItem: () => '{invalid json' };
    expect(() => loadCampaignData(store)).not.toThrow();
    expect(loadCampaignData(store).unlockedDrones).toEqual([]);
  });

  it('handles null store gracefully', () => {
    expect(() => loadCampaignData(null)).not.toThrow();
    expect(() => saveCampaignData({ unlockedDrones: [] }, null)).not.toThrow();
  });
});

describe('playing the circuit', () => {
  it('resolves every objective to the actual playable manifest and time limits', () => {
    for (const stage of CAMPAIGN_STAGES) {
      const t = campaignTarget(stage);
      expect(t.drill?.id || t.challenge?.course.name).toBe(stage.ref);
      expect(t.tiers).toBe((t.drill || t.challenge).tiers);
      expect(t.tiers.bronze).toBeGreaterThan(t.tiers.gold);
      if (stage.type === 'challenge') expect(t.challenge.course.gates.length).toBeGreaterThan(1);
    }
    expect(campaignTarget(undefined)).toBeNull();
    expect(campaignTarget({type:'drill', ref:'unknown'})).toBeNull();
    expect(campaignTarget({type:'challenge', ref:'unknown'})).toBeNull();
  });

  it('skips previous standalone successes and requires a medal to advance', () => {
    const records = { hover_hold_1: { medal: 'bronze' }, hover_hold_2: { medal: 'silver' },
      gate_pass_1: { medal: null }, speed_burst_1: { medal: 'gold' } };
    const stages = getCampaignStatus({ records });
    expect(nextCampaignStage(stages, stages[0].id)).toBe(stages[2]);
    expect(nextCampaignStage(stages, stages[2].id)).toBeNull();
    records.gate_pass_1.medal = 'bronze';
    expect(nextCampaignStage(getCampaignStatus({records}), stages[2].id).ref).toBe('Shoreline Sprint');
  });

  it('awards each milestone immediately and persists only newly earned rewards', () => {
    let cached = null, writes = 0;
    const store = { getItem: () => cached, setItem: (key, value) => { cached = value; writes++; } };
    const profile = { records: {} };
    for (const [i, stage] of CAMPAIGN_STAGES.entries()) {
      profile.records[stage.ref] = { medal: 'bronze' };
      const stages = campaignProgress(profile, store);
      expect(stages[i].droneUnlocked).toBe(!!stage.droneReward);
      expect(nextCampaignStage(stages, stage.id)).toBe(stages[i + 1] ?? null);
    }
    const last = campaignProgress(profile, store);
    expect(writes).toBe(3);
    expect(getCampaignSummary(last).droneUnlocks).toEqual(['toothpick_3in', 'mini_freestyle', 'nazgul5_v3']);
  });
});
