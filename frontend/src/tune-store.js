// Named PID+rates "tunes" per drone, swappable in flight.
//
// A tune is a snapshot of the two parts of fc that define how a craft flies:
// the rate curves (fc.rates) and the PID gains (fc.pid). Filters and the BF
// feature toggles are deliberately NOT captured — a tune is the feel profile,
// not the whole FC config.
//
// Tunes live here on the JS side rather than inside the wasm DroneConfig: the
// Rust struct re-serializes only the fields it knows about, so anything extra
// stuffed into the config JSON is dropped on the next get_drone_config(). We
// persist to localStorage keyed by drone NAME so tunes survive reloads and a
// drone keeps its tunes across spawn/remove (ids are ephemeral). Export/import
// (configurator) bundles them under a `_tunes` key so they travel with a
// shared config file too.

const STORAGE_PREFIX = 'fpvsim_tunes_';

// droneName -> { tunes: Tune[], activeIndex: number }. Lazily hydrated from
// localStorage on first access, then kept in sync on every mutation.
const cache = new Map();

function storageKey(droneName) {
  return STORAGE_PREFIX + droneName;
}

// A tune captures only the feel-defining parts of fc.
function makeTune(name, fc) {
  return {
    name,
    rates: structuredClone(fc.rates),
    pid: structuredClone(fc.pid),
  };
}

// Validate the shape we persist, so a hand-edited or stale localStorage entry
// can't crash the panel. Returns a sanitized entry or a fresh empty one.
function sanitizeEntry(raw) {
  const empty = { tunes: [], activeIndex: -1 };
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tunes)) return empty;
  const tunes = raw.tunes.filter(
    t => t && typeof t.name === 'string' && t.rates && t.pid,
  );
  let activeIndex = Number.isInteger(raw.activeIndex) ? raw.activeIndex : -1;
  if (activeIndex < -1 || activeIndex >= tunes.length) activeIndex = -1;
  return { tunes, activeIndex };
}

function load(droneName) {
  if (cache.has(droneName)) return cache.get(droneName);
  let entry;
  try {
    entry = sanitizeEntry(JSON.parse(localStorage.getItem(storageKey(droneName))));
  } catch {
    entry = { tunes: [], activeIndex: -1 };
  }
  cache.set(droneName, entry);
  return entry;
}

function persist(droneName, entry) {
  cache.set(droneName, entry);
  try {
    localStorage.setItem(storageKey(droneName), JSON.stringify(entry));
  } catch (e) {
    console.error('Failed to persist tunes:', e);
  }
}

// --- read API ---

export function getTunes(droneName) {
  return load(droneName).tunes;
}

export function getActiveIndex(droneName) {
  return load(droneName).activeIndex;
}

export function getTuneCount(droneName) {
  return load(droneName).tunes.length;
}

// --- mutation API ---

// Snapshot the active drone's current fc as a new named tune; becomes active.
// Returns the new tune's index.
export function saveNewTune(droneName, displayName, fc) {
  const entry = load(droneName);
  const name = (displayName || '').trim() || `Tune ${entry.tunes.length + 1}`;
  entry.tunes.push(makeTune(name, fc));
  entry.activeIndex = entry.tunes.length - 1;
  persist(droneName, entry);
  return entry.activeIndex;
}

// Overwrite an existing tune's rates+pid from the current fc, keeping its name.
export function updateTune(droneName, index, fc) {
  const entry = load(droneName);
  const t = entry.tunes[index];
  if (!t) return false;
  t.rates = structuredClone(fc.rates);
  t.pid = structuredClone(fc.pid);
  entry.activeIndex = index;
  persist(droneName, entry);
  return true;
}

export function renameTune(droneName, index, newName) {
  const entry = load(droneName);
  const t = entry.tunes[index];
  if (!t) return false;
  const name = (newName || '').trim();
  if (!name) return false;
  t.name = name;
  persist(droneName, entry);
  return true;
}

export function deleteTune(droneName, index) {
  const entry = load(droneName);
  if (index < 0 || index >= entry.tunes.length) return false;
  entry.tunes.splice(index, 1);
  if (entry.activeIndex === index) entry.activeIndex = -1;
  else if (entry.activeIndex > index) entry.activeIndex -= 1;
  persist(droneName, entry);
  return true;
}

export function setActiveIndex(droneName, index) {
  const entry = load(droneName);
  if (index < -1 || index >= entry.tunes.length) return false;
  entry.activeIndex = index;
  persist(droneName, entry);
  return true;
}

// --- applying a tune to a config ---

// Return a deep clone of `config` with its fc.rates and fc.pid replaced by the
// tune's. The caller feeds the result through applyConfig (wasm round-trip),
// which preserves the drone's in-flight state — so swaps are seamless.
export function applyTuneToConfig(config, tune) {
  const next = structuredClone(config);
  next.fc.rates = structuredClone(tune.rates);
  next.fc.pid = structuredClone(tune.pid);
  return next;
}

// Advance to the next tune (wrapping). Returns { index, tune } or null when the
// drone has no saved tunes. With one tune this re-selects it (a no-op swap).
export function cycleActiveTune(droneName) {
  const entry = load(droneName);
  if (entry.tunes.length === 0) return null;
  const next = (entry.activeIndex + 1) % entry.tunes.length;
  entry.activeIndex = next;
  persist(droneName, entry);
  return { index: next, tune: entry.tunes[next] };
}

// --- export / import (configurator JSON bundling) ---

// The payload attached to an exported config under `_tunes`.
export function exportTunes(droneName) {
  const entry = load(droneName);
  return { tunes: structuredClone(entry.tunes), activeIndex: entry.activeIndex };
}

// Replace a drone's tunes from an imported `_tunes` payload (overwrites).
export function importTunes(droneName, payload) {
  persist(droneName, sanitizeEntry(payload));
}

// Test/utility hook: drop the in-memory cache so a test starts clean.
export function _clearCache() {
  cache.clear();
}
