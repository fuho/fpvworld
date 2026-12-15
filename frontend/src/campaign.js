// campaign.js — Azores Circuit career campaign
//
// Thin orchestration manifest over existing unlock + medal infrastructure.
// Does NOT reinvent drill or challenge progression logic — it reads the
// existing player-profile records and the existing DRILL_STAGES / BUNDLED_CHALLENGES
// definitions to compute per-stage status, then surfaces a completion summary.
//
// Guard: no top-level window/document access — headless-safe (vitest).

import { DRILL_STAGES } from './training-eval.js';
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import { MEDAL_GLYPH } from './training-medals.js';

// ---------------------------------------------------------------------------
// Campaign stage manifest
// Each entry references EITHER a drill id (type:'drill') or a challenge id
// (type:'challenge'). The matching record is looked up from player-profile at
// runtime via getRecord(), so persistence is automatic.
//
// Stage 1-4 → drills (foundation)
// Stage 5-8 → beginner/intermediate challenges
// Stage 9-12 → advanced/technical challenges  ("boss" stages)
// ---------------------------------------------------------------------------

export const CAMPAIGN_STAGES = [
  // --- Foundation: drills -------------------------------------------------
  { id: 'campaign_stage_01', type: 'drill', ref: 'hover_hold_1',
    title: 'Hover Hold',
    brief: 'Hover inside the target box for 5 seconds.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_02', type: 'drill', ref: 'hover_hold_2',
    title: 'Hover Hold — Precision',
    brief: 'Hold the smaller box at 2 m for 8 seconds.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_03', type: 'drill', ref: 'gate_pass_1',
    title: 'Gate Sprint',
    brief: 'Fly through 8 gates in sequence within 45 seconds.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_04', type: 'drill', ref: 'speed_burst_1',
    title: 'Speed Burst',
    brief: 'Sustain 8 m/s for 3 seconds.',
    requiredTier: 'bronze',
    droneReward: 'toothpick_3in' },

  // --- Beginner/intermediate challenges -------------------------------------
  // NOTE: refs for challenges are the course.name (e.g. 'Shoreline Sprint'), which
  // is what main.js passes as raceCourseName to recordCompletion. This matches the
  // player-profile storage key exactly.
  { id: 'campaign_stage_05', type: 'challenge', ref: 'Shoreline Sprint',
    title: 'Shoreline Sprint',
    brief: 'Five wide gates along the south-east shoreline.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_06', type: 'challenge', ref: 'Flag Chicane',
    title: 'Flag Chicane',
    brief: 'Round every flag on the correct side.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_07', type: 'challenge', ref: 'Power Loop Pier',
    title: 'Power Loop Pier',
    brief: 'Hit the stacked power-loop gate pair.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_08', type: 'challenge', ref: 'MultiGP UTT',
    title: 'MultiGP UTT',
    brief: 'Keep your turns tight through ten gates on a timed lap.',
    requiredTier: 'bronze',
    droneReward: 'mini_freestyle' },

  // --- Advanced / boss stages -----------------------------------------------
  { id: 'campaign_stage_09', type: 'challenge', ref: 'Cliff Dive',
    title: 'Cliff Dive',
    brief: 'Launch at 25 m, plunge to the shoreline, claw back up.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_10', type: 'challenge', ref: 'Allianz Stadium',
    title: 'Allianz Stadium',
    brief: 'Accelerate along the pitch, then climb into the stadium stands.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_11', type: 'challenge', ref: 'Technical Slalom',
    title: 'Technical Slalom',
    brief: 'Eight tight gates in a rapid chicane.',
    requiredTier: 'bronze' },
  { id: 'campaign_stage_12', type: 'challenge', ref: 'Island Circuit',
    title: 'Island Circuit',
    brief: 'Ten gates orbiting the full island.',
    requiredTier: 'bronze',
    droneReward: 'nazgul5_v3' },
];

// ---------------------------------------------------------------------------
// Tier ordering (higher index = better)
// ---------------------------------------------------------------------------

const TIER_RANK = { bronze: 1, silver: 2, gold: 3 };

/// True when earned tier meets or exceeds the required tier.
export function tierMeetsRequired(earnedMedal, requiredTier) {
  if (!earnedMedal) return false;
  return (TIER_RANK[earnedMedal] ?? 0) >= (TIER_RANK[requiredTier] ?? 1);
}

// ---------------------------------------------------------------------------
// Campaign storage key
// ---------------------------------------------------------------------------

const CAMPAIGN_STORAGE_KEY = 'fpvsim_campaign_v1';

/// Load campaign-specific data from storage (drone unlocks, etc.).
/// Returns { unlockedDrones: string[] }
export function loadCampaignData(store = globalThis.localStorage) {
  try {
    const raw = store && store.getItem(CAMPAIGN_STORAGE_KEY);
    if (!raw) return { unlockedDrones: [] };
    const d = JSON.parse(raw);
    return {
      unlockedDrones: Array.isArray(d.unlockedDrones) ? d.unlockedDrones : [],
    };
  } catch {
    return { unlockedDrones: [] };
  }
}

/// Save campaign-specific data. Returns true on success.
export function saveCampaignData(data, store = globalThis.localStorage) {
  try {
    store.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Core progression query — pure, headless-testable
// ---------------------------------------------------------------------------

/// Build a per-stage status list from the player-profile records.
///
/// @param {object} profile  — { records: { [key]: { bestMs, medal } } }
/// @param {object} campaignData — { unlockedDrones: string[] }
/// @returns {Array<StageStatus>}
///
/// StageStatus shape:
///   { id, title, brief, type, ref, status: 'completed'|'next'|'locked',
///     earnedMedal: string|null, droneReward: string|undefined,
///     droneUnlocked: boolean }
export function getCampaignStatus(profile, campaignData = { unlockedDrones: [] }) {
  const records = (profile?.records && typeof profile.records === 'object') ? profile.records : {};
  const unlockedDrones = campaignData.unlockedDrones || [];
  const result = [];
  let allPrevCleared = true; // previous stage cleared to requiredTier

  for (const stage of CAMPAIGN_STAGES) {
    // Look up the best record for this stage's underlying drill or challenge.
    // Drills use their stable id. Challenges use the course name.
    const record = records[stage.ref] || null;
    const earnedMedal = Object.hasOwn(TIER_RANK, record?.medal) ? record.medal : null;
    const cleared = tierMeetsRequired(earnedMedal, stage.requiredTier);

    let status;
    if (cleared) {
      status = 'completed';
    } else if (allPrevCleared) {
      status = 'next';
    } else {
      status = 'locked';
    }

    result.push({
      id: stage.id,
      title: stage.title,
      brief: stage.brief,
      type: stage.type,
      ref: stage.ref,
      requiredTier: stage.requiredTier,
      status,
      earnedMedal,
      bestMs: record?.bestMs ?? null,
      droneReward: stage.droneReward,
      droneUnlocked: stage.droneReward ? unlockedDrones.includes(stage.droneReward) : false,
    });

    if (!cleared) allPrevCleared = false;
  }
  return result;
}

/// Scan the current status and unlock any newly-earned drone rewards.
/// Mutates `campaignData.unlockedDrones` in-place; caller is responsible for
/// persisting via saveCampaignData().
/// @returns {string[]} newly-unlocked drone keys (empty if none)
export function applyDroneRewards(stageStatuses, campaignData) {
  const newUnlocks = [];
  for (const s of stageStatuses) {
    if (s.droneReward && s.status === 'completed' && !campaignData.unlockedDrones.includes(s.droneReward)) {
      campaignData.unlockedDrones.push(s.droneReward);
      newUnlocks.push(s.droneReward);
    }
  }
  return newUnlocks;
}

/// True when every stage is 'completed'.
export function isCampaignComplete(stageStatuses) {
  return stageStatuses.length > 0 && stageStatuses.every(s => s.status === 'completed');
}

/// Summary object for the completion banner.
/// @returns {{ totalStages, goldCount, silverCount, bronzeCount, droneUnlocks }}
export function getCampaignSummary(stageStatuses) {
  let goldCount = 0, silverCount = 0, bronzeCount = 0;
  const droneUnlocks = [];
  for (const s of stageStatuses) {
    if (s.earnedMedal === 'gold') goldCount++;
    else if (s.earnedMedal === 'silver') silverCount++;
    else if (s.earnedMedal === 'bronze') bronzeCount++;
    if (s.droneUnlocked && s.droneReward) droneUnlocks.push(s.droneReward);
  }
  return { totalStages: stageStatuses.length, goldCount, silverCount, bronzeCount, droneUnlocks };
}

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

export { MEDAL_GLYPH };

// Resolve the same drill or challenge that normal play uses, including its
// tiers. The campaign never keeps its own copy of timing thresholds.
export function campaignTarget(stage) {
  if (!stage) return null;
  if (stage.type === 'drill') {
    const index = DRILL_STAGES.findIndex(d => d.id === stage.ref);
    if (index < 0) return null;
    return { index, drill: DRILL_STAGES[index], tiers: DRILL_STAGES[index].tiers };
  }
  const challenge = BUNDLED_CHALLENGES.find(c => c.course.name === stage.ref);
  if (!challenge || (challenge.scene && challenge.scene !== 'island')) return null;
  return { challenge, tiers: challenge.tiers };
}

export function campaignProgress(profile, store = globalThis.localStorage) {
  const data = loadCampaignData(store);
  const statuses = getCampaignStatus(profile, data);
  const earned = applyDroneRewards(statuses, data);
  if (earned.length) {
    saveCampaignData(data, store);
    for (const stage of statuses) if (earned.includes(stage.droneReward)) stage.droneUnlocked = true;
  }
  return statuses;
}

// A stand-alone challenge may already have earned a medal. Advance past
// previously cleared stages to the first outstanding objective.
export function nextCampaignStage(statuses, id) {
  const current = statuses.find(s => s.id === id);
  if (current?.status !== 'completed') return null;
  return statuses.find(s => s.status === 'next') ?? null;
}
