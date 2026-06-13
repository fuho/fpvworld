// Best-lap persistence, keyed per drone (a heavier quad and a tiny whoop earn
// separate records on the same course). Mirrors tune-store.js: prefix key,
// shape-check on load, in-memory cache, try/catch around storage so a private-
// mode / quota failure degrades to "this session only" instead of throwing.
// The pure timing logic lives in race.js; this is only the durable record.

const STORAGE_PREFIX = 'fpvsim_best_lap_';

// droneName -> { bestLapMs, timestamp } | null
const cache = new Map();

function storageKey(droneName) {
  return STORAGE_PREFIX + droneName;
}

function sanitize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ms = raw.bestLapMs;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  const ts = Number.isFinite(raw.timestamp) ? raw.timestamp : 0;
  return { bestLapMs: ms, timestamp: ts };
}

/// Best lap (ms) for a drone, or null if none recorded. Cached after first read.
export function loadBestLap(droneName) {
  if (!droneName) return null;
  if (cache.has(droneName)) return cache.get(droneName);
  let entry = null;
  try {
    entry = sanitize(JSON.parse(localStorage.getItem(storageKey(droneName))));
  } catch {
    entry = null;
  }
  cache.set(droneName, entry);
  return entry;
}

/// Persist a lap as the new best only if it actually beats the stored record
/// (or there's none). Returns true if it became the new best.
export function saveBestLap(droneName, lapMs) {
  if (!droneName || typeof lapMs !== 'number' || !Number.isFinite(lapMs) || lapMs <= 0) {
    return false;
  }
  const current = loadBestLap(droneName);
  if (current && lapMs >= current.bestLapMs) return false;

  const entry = { bestLapMs: lapMs, timestamp: Date.now() };
  cache.set(droneName, entry);
  try {
    localStorage.setItem(storageKey(droneName), JSON.stringify(entry));
  } catch (e) {
    console.warn('Failed to persist best lap:', e);
  }
  return true;
}

/// Wipe a drone's record (used by a long-press / explicit clear if wired; kept
/// small and pure for symmetry with the store API).
export function clearBestLap(droneName) {
  if (!droneName) return;
  cache.delete(droneName);
  try {
    localStorage.removeItem(storageKey(droneName));
  } catch {
    /* storage unavailable — nothing to clear */
  }
}
