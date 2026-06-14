// Best-lap persistence, keyed per course × drone (a heavier quad and a tiny
// whoop earn separate records, and each course keeps its own — a short sprint
// PB must not block or overwrite a long track's). Mirrors tune-store.js: prefix
// key, shape-check on load, in-memory cache, try/catch around storage so a
// private-mode / quota failure degrades to "this session only" instead of
// throwing. The pure timing logic lives in race.js; this is only the durable
// record.

const STORAGE_PREFIX = 'fpvsim_best_lap_';

// `${courseName}_${droneName}` -> { bestLapMs, timestamp } | null
const cache = new Map();

function storageKey(courseName, droneName) {
  return `${STORAGE_PREFIX}${courseName}_${droneName}`;
}

function sanitize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ms = raw.bestLapMs;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  const ts = Number.isFinite(raw.timestamp) ? raw.timestamp : 0;
  return { bestLapMs: ms, timestamp: ts };
}

/// Best lap (ms) for a course × drone, or null if none recorded. Cached after
/// first read.
export function loadBestLap(courseName, droneName) {
  if (!courseName || !droneName) return null;
  const key = storageKey(courseName, droneName);
  if (cache.has(key)) return cache.get(key);
  let entry = null;
  try {
    entry = sanitize(JSON.parse(localStorage.getItem(key)));
  } catch {
    entry = null;
  }
  cache.set(key, entry);
  return entry;
}

/// Persist a lap as the new best only if it actually beats the stored record
/// (or there's none). Returns true if it became the new best.
export function saveBestLap(courseName, droneName, lapMs) {
  if (!courseName || !droneName || typeof lapMs !== 'number' || !Number.isFinite(lapMs) || lapMs <= 0) {
    return false;
  }
  const current = loadBestLap(courseName, droneName);
  if (current && lapMs >= current.bestLapMs) return false;

  const key = storageKey(courseName, droneName);
  const entry = { bestLapMs: lapMs, timestamp: Date.now() };
  cache.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch (e) {
    console.warn('Failed to persist best lap:', e);
  }
  return true;
}

/// Wipe a course × drone record (used by a long-press / explicit clear if
/// wired; kept small and pure for symmetry with the store API).
export function clearBestLap(courseName, droneName) {
  if (!courseName || !droneName) return;
  const key = storageKey(courseName, droneName);
  cache.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable — nothing to clear */
  }
}

/// Test hook: drop the in-memory cache so a fresh localStorage state is read.
export function _clearCache() {
  cache.clear();
}
