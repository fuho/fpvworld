// Leaderboard — top-N lap times per (courseName × mode × droneName) combo.
// Separate from course-store.js which tracks the single best-lap per drone;
// the leaderboard stores the ranked table across multiple drones / share sessions.
//
// Pure logic with injectable storage (defaults to globalThis.localStorage) so
// it unit-tests without a browser. Shape matches the ghost-run design: try/catch
// around storage so a quota failure or private-mode browser degrades gracefully
// to "this session only" instead of throwing.
//
// Entry shape:
//   { lapMs, splits, droneName, courseName, mode, timestamp, ghost? }
// ghost is optional — an array of pose samples (from ghost.js) for replay.
//
// Board shape stored in storage:
//   { entries: { [courseKey]: Entry[] } }
// courseKey = `${courseName}::${mode}::${droneName}`

import { formatLapTime } from './race.js';

const STORAGE_KEY = 'fpvsim_leaderboard_v1';

/// Maximum entries retained per (course, mode, drone) key.
const MAX_ENTRIES = 10;

/// Build the composite key for a (courseName, mode, droneName) triple.
function courseKey(courseName, mode, droneName) {
  return `${courseName}::${mode}::${droneName}`;
}

/// Validate a single entry object. Returns the sanitized entry or null.
function sanitizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.lapMs !== 'number' || !Number.isFinite(raw.lapMs) || raw.lapMs <= 0) return null;
  if (typeof raw.droneName !== 'string' || !raw.droneName) return null;
  if (typeof raw.courseName !== 'string' || !raw.courseName) return null;
  if (typeof raw.mode !== 'string' || !raw.mode) return null;
  return {
    lapMs: raw.lapMs,
    ...(Number.isFinite(raw.rawMs) && raw.rawMs >= 0 ? { rawMs: raw.rawMs } : {}),
    ...(Number.isFinite(raw.timePenaltyMs) && raw.timePenaltyMs >= 0 ? { timePenaltyMs: raw.timePenaltyMs } : {}),
    ...(Number.isInteger(raw.missedGates) && raw.missedGates >= 0 ? { missedGates: raw.missedGates } : {}),
    splits: Array.isArray(raw.splits) ? raw.splits.slice() : [],
    droneName: raw.droneName,
    courseName: raw.courseName,
    mode: raw.mode,
    timestamp: Number.isFinite(raw.timestamp) ? raw.timestamp : 0,
    ...(Array.isArray(raw.ghost) ? { ghost: raw.ghost } : {}),
    // Optional spec-class stamp (added by main.js at race finish). Preserved
    // as-is; older entries that lack it are treated as "all classes" by
    // filterBySpecClass() in spec-class.js.
    ...(typeof raw.specClass === 'string' && raw.specClass ? { specClass: raw.specClass } : {}),
  };
}

/// Load the full leaderboard from storage.
/// Returns { entries: { [courseKey]: Entry[] } } or { entries: {} } on failure.
export function loadLeaderboard(store = globalThis.localStorage) {
  try {
    const raw = store && store.getItem(STORAGE_KEY);
    if (!raw) return { entries: {} };
    const data = JSON.parse(raw);
    if (!data || typeof data.entries !== 'object' || Array.isArray(data.entries)) {
      return { entries: {} };
    }
    // Sanitize every entry list so corrupt individual rows don't block the rest.
    const entries = {};
    for (const key of Object.keys(data.entries)) {
      const list = data.entries[key];
      if (!Array.isArray(list)) continue;
      const clean = list.map(sanitizeEntry).filter(Boolean);
      if (clean.length > 0) entries[key] = clean;
    }
    return { entries };
  } catch {
    return { entries: {} };
  }
}

/// Persist the leaderboard to storage. Returns true on success.
export function saveLeaderboard(board, store = globalThis.localStorage) {
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(board));
    return true;
  } catch (e) {
    console.warn('leaderboard: failed to persist:', e);
    return false;
  }
}

/// Add a new lap result to the leaderboard. Mutates `board` in place.
/// Inserts only if it belongs in the top MAX_ENTRIES for its key, maintains
/// ascending sort (fastest first), and trims to MAX_ENTRIES.
/// Returns { added: boolean, rank: number|null, isNewRecord: boolean }.
///   rank is 1-based; null when not added.
///   isNewRecord is true when this entry displaces the previous rank-1 time.
export function addLeaderboardEntry(board, entry) {
  const clean = sanitizeEntry(entry);
  if (!clean) return { added: false, rank: null, isNewRecord: false };

  const key = courseKey(clean.courseName, clean.mode, clean.droneName);
  if (!board.entries[key]) board.entries[key] = [];

  const list = board.entries[key];
  const prevBest = list.length > 0 ? list[0].lapMs : null;

  // Find insertion index (ascending by lapMs).
  let insertAt = list.length; // default: append at end
  for (let i = 0; i < list.length; i++) {
    if (clean.lapMs < list[i].lapMs) {
      insertAt = i;
      break;
    }
  }

  // If this time is slower than every kept entry AND the list is already full,
  // it doesn't make the top-N — don't add it.
  if (insertAt >= MAX_ENTRIES) {
    return { added: false, rank: null, isNewRecord: false };
  }

  list.splice(insertAt, 0, clean);
  if (list.length > MAX_ENTRIES) list.length = MAX_ENTRIES;

  const rank = insertAt + 1; // 1-based
  const isNewRecord = prevBest === null || clean.lapMs < prevBest;
  return { added: true, rank, isNewRecord };
}

/// Get the top-N entries for a (courseName, mode, droneName) combo, sorted
/// fastest first. Returns an empty array for an unknown key.
export function getTopEntries(board, courseName, mode, droneName, n = MAX_ENTRIES) {
  const key = courseKey(courseName, mode, droneName);
  const list = board.entries[key];
  if (!list || list.length === 0) return [];
  return list.slice(0, n);
}

/// Get the personal best (rank 1) for a (courseName, mode, droneName) combo.
/// Returns the entry or null if no times are recorded.
export function getPersonalBest(board, courseName, mode, droneName) {
  const top = getTopEntries(board, courseName, mode, droneName, 1);
  return top.length > 0 ? top[0] : null;
}

/// Get the single fastest entry across ALL drones for a (courseName, mode) pair.
/// Scans every key whose prefix matches `"${courseName}::${mode}::"` and returns
/// the entry with the lowest lapMs. Returns null if no entries exist.
/// Use this instead of getPersonalBest when the active drone is unknown (e.g.
/// the Challenges tab, where the PB should surface regardless of which drone
/// the pilot flew that lap).
export function getBestEntryForCourse(board, courseName, mode) {
  if (!board || !board.entries) return null;
  const prefix = `${courseName}::${mode}::`;
  let best = null;
  for (const key of Object.keys(board.entries)) {
    if (!key.startsWith(prefix)) continue;
    const list = board.entries[key];
    if (!Array.isArray(list) || list.length === 0) continue;
    // list[0] is already rank-1 (fastest) for this drone key.
    const candidate = list[0];
    if (best === null || candidate.lapMs < best.lapMs) best = candidate;
  }
  return best;
}

/// Format a leaderboard row for display, e.g. '#1  0:23.456  Shendrones Squirt'.
/// Uses formatLapTime from race.js for the time portion.
export function formatLeaderboardRow(rank, entry) {
  const rankStr = `#${rank}`.padEnd(4);
  const timeStr = formatLapTime(entry.lapMs).padEnd(10);
  return `${rankStr}${timeStr}${entry.droneName}`;
}
