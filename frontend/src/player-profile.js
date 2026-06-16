// player-profile.js — Career stats: best medal + best time per drill and per
// challenge course. Parallel to leaderboard.js / course-store.js.
// No top-level window/DOM access — safe to import in headless tests.

import { medalFor } from './training.js';

const STORAGE_KEY = 'fpvsim_player_profile_v1';

// Entry shape:
//   { key: string, label: string, bestMs: number, medal: string|null, timestamp: number }
// key is either drill id ('hover_hold_1') or challenge course id ('shoreline-sprint')

function emptyProfile() {
  return { records: {} };
}

/// Load profile from storage. Returns { records: { [key]: entry } } or empty.
export function loadProfile(store = globalThis.localStorage) {
  try {
    const raw = store && store.getItem(STORAGE_KEY);
    if (!raw) return emptyProfile();
    const data = JSON.parse(raw);
    if (!data || typeof data.records !== 'object') return emptyProfile();
    // Sanitize records
    const records = {};
    for (const [k, v] of Object.entries(data.records)) {
      if (typeof v.bestMs === 'number' && Number.isFinite(v.bestMs) && v.bestMs > 0) {
        records[k] = {
          key: k,
          label: typeof v.label === 'string' ? v.label : k,
          bestMs: v.bestMs,
          medal: typeof v.medal === 'string' ? v.medal : null,
          timestamp: Number.isFinite(v.timestamp) ? v.timestamp : 0,
        };
      }
    }
    return { records };
  } catch {
    return emptyProfile();
  }
}

/// Save profile to storage. Returns true on success.
export function saveProfile(profile, store = globalThis.localStorage) {
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

/// Record a completion. Only updates if this is a new best time.
/// @param {object}  profile  — mutable profile (from loadProfile)
/// @param {string}  key      — drill id or challenge course id
/// @param {string}  label    — human-readable name
/// @param {number}  timeMs   — completion time in ms
/// @param {object|null} tiers — { gold, silver, bronze } ms thresholds, or null
/// @returns {boolean} true if a new record was set
export function recordCompletion(profile, key, label, timeMs, tiers = null) {
  if (!key || typeof timeMs !== 'number' || !Number.isFinite(timeMs) || timeMs <= 0) return false;
  const existing = profile.records[key];
  if (existing && timeMs >= existing.bestMs) return false;
  profile.records[key] = {
    key,
    label: label || key,
    bestMs: timeMs,
    medal: tiers ? medalFor(timeMs, tiers) : null,
    timestamp: Date.now(),
  };
  return true;
}

/// Get a single record by key, or null.
export function getRecord(profile, key) {
  return profile.records[key] || null;
}

/// Get all records, sorted by key alphabetically.
export function getAllRecords(profile) {
  return Object.values(profile.records).sort((a, b) => a.key.localeCompare(b.key));
}

/// Show a simple panel listing best times + medals for all recorded drills/courses.
/// Creates a floating div; closes on Escape or clicking X.
/// Toggle behaviour: if the panel is already open, calling this closes it.
export function showPlayerProfile(store = globalThis.localStorage) {
  // Toggle: remove existing panel if present.
  const existing = typeof document !== 'undefined' && document.getElementById('player-profile-panel');
  if (existing) { existing.parentNode.removeChild(existing); return; }
  if (typeof document === 'undefined') return;

  const profile = loadProfile(store);
  const records = getAllRecords(profile);

  const panel = document.createElement('div');
  panel.id = 'player-profile-panel';
  Object.assign(panel.style, {
    position: 'fixed',
    top: '50%', left: '50%',
    transform: 'translate(-50%, -50%)',
    background: 'rgba(12, 12, 30, 0.96)',
    border: '1px solid #2a2a6a',
    borderRadius: '8px',
    padding: '16px 20px',
    minWidth: '320px',
    maxWidth: '420px',
    maxHeight: '70vh',
    overflowY: 'auto',
    color: '#cfe3ff',
    fontFamily: '"Courier New", monospace',
    fontSize: '13px',
    zIndex: '9500',
    pointerEvents: 'auto',
  });

  const MEDAL_GLYPH = { gold: '🥇', silver: '🥈', bronze: '🥉' };

  const rows = records.length === 0
    ? '<div style="color:#7a9cc2;padding:10px 0">No records yet — complete a drill or challenge to start your career stats.</div>'
    : records.map((r) => {
        const medal = r.medal ? `${MEDAL_GLYPH[r.medal]} ` : '';
        const timeStr = `${(r.bestMs / 1000).toFixed(2)}s`;
        return `<div style="padding:4px 0;border-bottom:1px solid #1a1a40">
          <span style="color:#e8f0ff">${medal}${r.label}</span>
          <span style="float:right;color:#00e0ff">${timeStr}</span>
        </div>`;
      }).join('');

  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <span style="font-weight:bold;letter-spacing:0.1em;color:#00e0ff">PLAYER PROFILE</span>
      <button id="pp-close" style="background:none;border:none;color:#778;font-size:16px;cursor:pointer">&#x2715;</button>
    </div>
    ${rows}
  `;

  const container = document.getElementById('ui-overlay') || document.body;
  container.appendChild(panel);

  panel.querySelector('#pp-close').addEventListener('click', () => {
    if (panel.parentNode) panel.parentNode.removeChild(panel);
  });

  const onKey = (e) => {
    if (e.key === 'Escape') {
      if (panel.parentNode) panel.parentNode.removeChild(panel);
      window.removeEventListener('keydown', onKey);
    }
  };
  window.addEventListener('keydown', onKey);
}
