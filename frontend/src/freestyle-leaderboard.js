// freestyle-leaderboard.js — top-N freestyle run scores per (scene × drone).
//
// The racing leaderboard (leaderboard.js) ranks ascending lap times; freestyle
// ranks DESCENDING run scores (higher = better), so it gets its own storage key
// and insert logic rather than overloading the lap board. Same defensive shape:
// injectable storage, try/catch so a quota failure or private-mode browser
// degrades to "this session only" instead of throwing.
//
// Entry shape:
//   { score, counts, droneName, scene, timestamp }
// counts = { roll, flip, dive, lowpass } — trick tally for the run.
//
// Stored shape:  { entries: { [key]: Entry[] } }  key = `${scene}::${droneName}`

import { TRICK_DEFS } from './freestyle-score.js';

const LEGACY_KEYS = { power_loop: 'powerloop', dive_drop: 'dive', proximity_skim: 'lowpass' };
const count = n => Number.isSafeInteger(Math.floor(n)) && n > 0 ? Math.floor(n) : 0;
const STORAGE_KEY = 'fpvsim_freestyle_leaderboard_v1';
const MAX_ENTRIES = 10;

function key(scene, droneName) {
  return `${scene}::${droneName}`;
}

function sanitizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.score !== 'number' || !Number.isFinite(raw.score) || raw.score < 0) return null;
  if (typeof raw.droneName !== 'string' || !raw.droneName) return null;
  if (typeof raw.scene !== 'string' || !raw.scene) return null;
  const c = raw.counts && typeof raw.counts === 'object' ? raw.counts : {};
  return {
    score: Math.round(raw.score),
    counts: Object.fromEntries(Object.keys(TRICK_DEFS).map(type =>
      [type, count(c[type] ?? c[LEGACY_KEYS[type]])])),
    bestCombo: count(raw.bestCombo),
    droneName: raw.droneName,
    scene: raw.scene,
    timestamp: Number.isFinite(raw.timestamp) ? raw.timestamp : 0,
  };
}

/// Load the full freestyle leaderboard. Returns { entries: {} } on any failure.
export function loadFreestyleBoard(store = globalThis.localStorage) {
  try {
    const raw = store && store.getItem(STORAGE_KEY);
    if (!raw) return { entries: {} };
    const data = JSON.parse(raw);
    if (!data || typeof data.entries !== 'object' || Array.isArray(data.entries)) {
      return { entries: {} };
    }
    const entries = {};
    for (const k of Object.keys(data.entries)) {
      const list = data.entries[k];
      if (!Array.isArray(list)) continue;
      const clean = list.map(sanitizeEntry).filter(Boolean);
      if (clean.length > 0) entries[k] = clean;
    }
    return { entries };
  } catch {
    return { entries: {} };
  }
}

/// Persist the board. Returns true on success.
export function saveFreestyleBoard(board, store = globalThis.localStorage) {
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(board));
    return true;
  } catch (e) {
    console.warn('freestyle-leaderboard: failed to persist:', e);
    return false;
  }
}

/// Add a run result. Mutates `board` in place; keeps the top MAX_ENTRIES sorted
/// DESCENDING by score. Returns { added, rank, isNewRecord }.
export function addFreestyleEntry(board, entry) {
  const clean = sanitizeEntry(entry);
  if (!clean) return { added: false, rank: null, isNewRecord: false };

  const k = key(clean.scene, clean.droneName);
  if (!board.entries[k]) board.entries[k] = [];
  const list = board.entries[k];
  const prevBest = list.length > 0 ? list[0].score : null;

  // insertion index — descending by score (highest first)
  let insertAt = list.length;
  for (let i = 0; i < list.length; i++) {
    if (clean.score > list[i].score) { insertAt = i; break; }
  }
  if (insertAt >= MAX_ENTRIES) return { added: false, rank: null, isNewRecord: false };

  list.splice(insertAt, 0, clean);
  if (list.length > MAX_ENTRIES) list.length = MAX_ENTRIES;

  return {
    added: true,
    rank: insertAt + 1,
    isNewRecord: prevBest === null || clean.score > prevBest,
  };
}

/// Top-N entries for a (scene, drone) combo, highest score first.
export function getFreestyleTop(board, scene, droneName, n = MAX_ENTRIES) {
  const list = board && board.entries ? board.entries[key(scene, droneName)] : null;
  if (!list || list.length === 0) return [];
  return list.slice(0, n);
}

/// Best run across ALL drones for a scene (for a scene-wide high score).
export function getFreestyleBestForScene(board, scene) {
  if (!board || !board.entries) return null;
  const prefix = `${scene}::`;
  let best = null;
  for (const k of Object.keys(board.entries)) {
    if (!k.startsWith(prefix)) continue;
    const list = board.entries[k];
    if (!Array.isArray(list) || list.length === 0) continue;
    if (best === null || list[0].score > best.score) best = list[0];
  }
  return best;
}
