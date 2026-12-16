// Unified Settings panel (I key, or a mapped TX switch via the `settings`
import { getRuntime } from './app-runtime.js';
// role): one place to view, reset, export and import every persisted
// preference the app keeps in localStorage. Back up a setup to a single JSON
// file, share it, or wipe back to defaults — without hunting through the
// individual panels (audio, tunes, controller mapping, filter, sun).
//
// Design notes:
//  - Storage is injected (defaults to the global localStorage) so the
//    collection/export/import logic is pure and unit-testable in Node.
//  - We never rename or reshape the underlying keys. Export captures the raw
//    stored strings verbatim; import writes them back verbatim. A round-trip
//    is therefore lossless and forward-compatible with future key additions.
//  - Keys are described by a small SCHEMA of exact names and prefixes. Only
//    keys that match the schema are surfaced/exported, so we never leak
//    unrelated localStorage entries some other script on the page may have set.

import { flashBanner } from './status-banner.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';
import {
  LS_KEY_SCALE, LS_KEY_PALETTE,
  SCALE_MIN, SCALE_MAX,
  PALETTE_OPTIONS,
  loadScale, loadPalette,
  setScale, setPalette,
} from './a11y.js';
import {
  LS_KEY_GATE_COLLISION,
  GATE_COLLISION_OPTIONS,
  loadGateCollisionMode,
  saveGateCollisionMode,
} from './gate-collision-mode.js';

// The app's persisted-preference keys. Mirrors the constants defined in their
// owning modules (kept in sync deliberately — see each `owner` note). `prefix`
// entries match any key starting with that string (per-controller / per-drone).
//
//   exact   — a single fixed key
//   prefix  — a family of keys (one per controller id, one per drone name, …)
//   safe    — surfaced for reset/export. All current keys are safe to wipe;
//             the flag exists so a future "device token" style key could be
//             excluded from the bulk reset without disappearing from view.
export const SETTINGS_SCHEMA = [
  // --- Accessibility ----------------------------------------------------------
  { id: 'a11yUiScale',   kind: 'exact', key: LS_KEY_SCALE,   label: 'UI scale', owner: 'a11y.js', safe: true },
  { id: 'a11yPalette',   kind: 'exact', key: LS_KEY_PALETTE, label: 'Colorblind palette', owner: 'a11y.js', safe: true },
  // --- FPV camera -------------------------------------------------------------
  { id: 'fpvFilter', kind: 'exact', key: 'fpv_filter_mode', label: 'FPV camera filter mode', owner: 'fpv-filter.js', safe: true },
  { id: 'smoothCameraTransitions', kind: 'exact', key: 'fpvsim.smoothCameraTransitions', label: 'Smooth camera transitions', owner: 'camera-transition.js', safe: true },
  // --- Keyboard --------------------------------------------------------------
  { id: 'keybindings', kind: 'exact', key: 'fpvsim.keybindings', label: 'Custom key bindings', owner: 'keymap-view.js', safe: true },
  // --- Controller -------------------------------------------------------------
  { id: 'controllerMapping', kind: 'prefix', key: 'controller_mapping_', label: 'Controller mappings', owner: 'controller-mapping.js', safe: true },
  // --- Tuning -----------------------------------------------------------------
  { id: 'tunes', kind: 'prefix', key: 'fpvsim_tunes_', label: 'Saved PID tunes (per drone)', owner: 'tune-store.js', safe: true },
  // --- Race records -----------------------------------------------------------
  { id: 'bestLaps', kind: 'prefix', key: 'fpvsim_best_lap_', label: 'Best laps (per course × drone)', owner: 'course-store.js', safe: true },
  { id: 'leaderboard', kind: 'exact', key: 'fpvsim_leaderboard_v1', label: 'Leaderboard', owner: 'leaderboard.js', safe: true },
  // --- Audio ------------------------------------------------------------------
  { id: 'audioParams', kind: 'exact', key: 'fpvsim.audioParams', label: 'Audio engine parameters', owner: 'motor-audio.js', safe: true },
  { id: 'ambientVolume', kind: 'exact', key: 'fpvsim.ambientVolume', label: 'Environment audio volume', owner: 'ambient-audio.js', safe: true },
  { id: 'windParams', kind: 'exact', key: 'fpvsim.windParams', label: 'Wind audio parameters', owner: 'wind-audio.js', safe: true },
  { id: 'audioMuted', kind: 'exact', key: 'fpvsim.audioMuted', label: 'Master audio mute', owner: 'audio-master.js', safe: true },
  { id: 'motorMuted', kind: 'exact', key: 'fpvsim.motorMuted', label: 'Motor mute', owner: 'motor-audio.js', safe: true },
  { id: 'ambientMuted', kind: 'exact', key: 'fpvsim.ambientMuted', label: 'Environment mute', owner: 'ambient-audio.js', safe: true },
  { id: 'windMuted', kind: 'exact', key: 'fpvsim.windMuted', label: 'Wind mute', owner: 'wind-audio.js', safe: true },
  { id: 'audiolabMidi', kind: 'exact', key: 'fpvsim.audiolab.midi', label: 'AudioLab MIDI mapping', owner: 'audiolab/midi.js', safe: true },
  { id: 'audiolabSnapshots', kind: 'exact', key: 'fpvsim.audiolab.snapshots', label: 'AudioLab snapshots', owner: 'audiolab/main.js', safe: true },
  { id: 'audiolabPresets', kind: 'exact', key: 'fpvsim.audiolab.presets', label: 'AudioLab presets', owner: 'audiolab/main.js', safe: true },
  { id: 'audiolabTakeover', kind: 'exact', key: 'fpvsim.audiolab.takeover', label: 'AudioLab soft-takeover', owner: 'audiolab/main.js', safe: true },
  // --- Render quality --------------------------------------------------------
  { id: 'renderQualityPreset', kind: 'exact', key: 'fpvsim.renderQualityPreset', label: 'Render quality preset (Low/Med/High)', owner: 'render-quality.js', safe: true },
  { id: 'autoQuality',        kind: 'exact', key: 'fpvsim.autoQuality',       label: 'Auto-quality (FPS-driven preset switching)', owner: 'render-quality.js', safe: true },
  { id: 'renderQualityLock',  kind: 'exact', key: 'fpvsim.renderQualityLock', label: 'Render quality user lock (disables auto-quality)', owner: 'render-quality.js', safe: true },
  // --- Gameplay --------------------------------------------------------------
  { id: 'crashesEnabled', kind: 'exact', key: 'fpvsim.crashesEnabled', label: 'Crashes enabled (off = no-crash mode)', owner: 'crash-mode.js', safe: true },
  { id: 'gateCollisionMode', kind: 'exact', key: LS_KEY_GATE_COLLISION, label: 'Gate frame collision mode (Auto/Virtual/Physical)', owner: 'gate-collision-mode.js', safe: true },
  { id: 'truckArcade', kind: 'exact', key: 'fpvsim.truckArcade', label: 'Truck physics realism ↔ arcade slider', owner: 'truck-controller.js', safe: true },
];

// Marker embedded in exported files so import can sanity-check what it's eating.
export const EXPORT_FORMAT = 'fpvsim.settings';
export const EXPORT_VERSION = 1;

// Resolve the storage to use. Only `undefined` (arg omitted) falls back to the
// global localStorage; an explicit `null` means "no storage" so callers can
// opt out, and SSR/Node without a localStorage degrades to null too.
function getStorage(storage) {
  if (storage !== undefined) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

// Enumerate every key currently in storage. Works with the real Storage object
// (enumerable own keys) and with the length/key(i) Storage API; returns [] if
// neither is available so callers degrade gracefully.
export function listStorageKeys(storage) {
  const s = getStorage(storage);
  if (!s) return [];
  const seen = new Set();
  // Own enumerable keys (real localStorage exposes its keys this way).
  try {
    for (const k of Object.keys(s)) seen.add(k);
  } catch { /* not enumerable */ }
  // length/key(i) fallback for stubs/proxies that don't enumerate.
  try {
    const n = typeof s.length === 'number' ? s.length : 0;
    for (let i = 0; i < n; i++) {
      const k = s.key(i);
      if (k != null) seen.add(k);
    }
  } catch { /* no key()/length */ }
  return Array.from(seen);
}

// Does `key` belong to schema entry `entry`?
function keyMatchesEntry(key, entry) {
  return entry.kind === 'prefix' ? key.startsWith(entry.key) : key === entry.key;
}

// The real keys present in storage, grouped by schema entry. Each group lists
// the concrete keys it matched and their count (a prefix entry can match many).
// Keys that match no schema entry are ignored — we only touch what we own.
export function collectSettings(storage) {
  const s = getStorage(storage);
  const present = listStorageKeys(s);
  const groups = [];
  for (const entry of SETTINGS_SCHEMA) {
    const keys = present.filter(k => keyMatchesEntry(k, entry)).sort();
    groups.push({ ...entry, keys, count: keys.length });
  }
  return groups;
}

// Every concrete safe key currently present (flattened, deduped). Used by
// "reset all" and as the export key set.
export function collectSafeKeys(storage) {
  const keys = new Set();
  for (const g of collectSettings(storage)) {
    if (!g.safe) continue;
    for (const k of g.keys) keys.add(k);
  }
  return Array.from(keys).sort();
}

// Build the export payload: a portable JSON object with the raw stored values
// keyed verbatim. Only safe, schema-matched keys are captured.
export function buildExport(storage) {
  const s = getStorage(storage);
  const data = {};
  for (const key of collectSafeKeys(s)) {
    const v = s.getItem(key);
    if (v != null) data[key] = v;
  }
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
}

// Validate a parsed import payload. Returns { ok, error?, data? } where data is
// the verbatim key/value map. Accepts either our wrapped format or a bare
// key/value object (so a hand-written file still works), but always restricts
// the keys written to schema-matched safe ones.
export function validateImport(payload) {
  if (payload == null || typeof payload !== 'object') {
    return { ok: false, error: 'Not a JSON object' };
  }
  // Wrapped format: { format, version, data }. Bare format: a flat object.
  let raw = payload;
  if (payload.format !== undefined || payload.data !== undefined) {
    if (payload.format !== EXPORT_FORMAT) {
      return { ok: false, error: `Unrecognised format (${String(payload.format)})` };
    }
    if (payload.data == null || typeof payload.data !== 'object') {
      return { ok: false, error: 'Missing "data" object' };
    }
    raw = payload.data;
  }
  const data = {};
  let kept = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'string') continue; // stored values are always strings
    const entry = SETTINGS_SCHEMA.find(e => e.safe && keyMatchesEntry(k, e));
    if (!entry) continue; // ignore foreign keys
    data[k] = v;
    kept++;
  }
  if (kept === 0) return { ok: false, error: 'No recognised settings keys in file' };
  return { ok: true, data, count: kept };
}

// Apply a validated import to storage. Returns the number of keys written.
// Verbatim write — values keep the exact shape their owning module expects.
export function applyImport(parsed, storage) {
  const s = getStorage(storage);
  if (!s) return 0;
  let n = 0;
  for (const [k, v] of Object.entries(parsed.data)) {
    s.setItem(k, v);
    n++;
  }
  return n;
}

// Remove every safe, schema-matched key. Returns the number removed.
export function resetAllSettings(storage) {
  const s = getStorage(storage);
  if (!s) return 0;
  const keys = collectSafeKeys(s);
  for (const k of keys) s.removeItem(k);
  return keys.length;
}

// Parse + validate + apply in one shot from a raw file string. Returns the
// validateImport result, with `applied` set on success.
export function importFromString(text, storage) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, error: 'File is not valid JSON' };
  }
  const result = validateImport(payload);
  if (!result.ok) return result;
  result.applied = applyImport(result, storage);
  return result;
}

// ---------------------------------------------------------------------------
// DOM panel. Kept out of the pure logic above so tests never touch the DOM.
// ---------------------------------------------------------------------------

let panelEl = null;
let visible = false;

const PANEL_STYLE = {
  position: 'absolute',
  top: '70px',
  right: '12px',
  width: '320px',
  maxHeight: 'calc(100vh - 120px)',
  overflowY: 'auto',
  padding: '14px 16px',
  background: 'rgba(16, 20, 28, 0.94)',
  backdropFilter: 'blur(10px)',
  border: '1px solid rgba(148, 163, 184, 0.20)',
  borderRadius: '10px',
  boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
  font: '12px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  color: '#e2e8f0',
  zIndex: 31,
  pointerEvents: 'auto',
};

function styleButton(b) {
  Object.assign(b.style, {
    background: 'rgba(28, 35, 48, 0.92)',
    color: '#e2e8f0',
    border: '1px solid rgba(148, 163, 184, 0.22)',
    borderRadius: '6px',
    margin: '2px',
    padding: '5px 11px',
    cursor: 'pointer',
    font: 'inherit',
  });
}

function timestampedName() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `fpvsim-settings_${stamp}.json`;
}

function triggerDownload(filename, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function renderList(listEl) {
  listEl.innerHTML = '';
  const groups = collectSettings();
  for (const g of groups) {
    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex', justifyContent: 'space-between',
      padding: '3px 0', borderBottom: '1px solid #1c1c38',
    });
    const left = document.createElement('span');
    left.textContent = g.label;
    const right = document.createElement('span');
    right.style.color = g.count ? '#8fe39f' : '#667';
    right.textContent = g.count ? (g.kind === 'prefix' ? `${g.count} saved` : 'set') : '—';
    row.appendChild(left);
    row.appendChild(right);
    listEl.appendChild(row);
  }
}

// Shared heading style for panel sections.
function sectionHeading(text) {
  const h = document.createElement('div');
  Object.assign(h.style, {
    color: '#e6b566',
    fontSize: '10px',
    fontWeight: '600',
    letterSpacing: '0.08em',
    marginTop: '10px',
    marginBottom: '5px',
    paddingBottom: '3px',
    borderBottom: '1px solid rgba(148, 163, 184, 0.16)',
  });
  h.textContent = text;
  return h;
}

// Build the accessibility controls section (UI scale + colorblind palette).
// Returns the container element; controls are live — no page reload needed.
function buildA11ySection() {
  const wrap = document.createElement('div');

  // --- UI Scale slider ---
  const scaleRow = document.createElement('div');
  Object.assign(scaleRow.style, { display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 0' });

  const scaleLabel = document.createElement('label');
  scaleLabel.style.flex = '1';
  scaleLabel.textContent = 'UI scale';
  scaleLabel.htmlFor = 'settings-a11y-scale';

  const scaleVal = document.createElement('span');
  scaleVal.style.cssText = 'width:32px;text-align:right;color:#8fbcff;font-size:11px;';

  const scaleSlider = document.createElement('input');
  scaleSlider.type = 'range';
  scaleSlider.id = 'settings-a11y-scale';
  scaleSlider.min = String(SCALE_MIN);
  scaleSlider.max = String(SCALE_MAX);
  scaleSlider.step = '0.05';
  scaleSlider.value = String(loadScale());
  scaleSlider.style.cssText = 'flex:1;accent-color:#5eead4;cursor:pointer;';
  scaleVal.textContent = parseFloat(scaleSlider.value).toFixed(2);

  scaleSlider.addEventListener('input', () => {
    const v = setScale(parseFloat(scaleSlider.value));
    scaleVal.textContent = v.toFixed(2);
  });

  scaleRow.appendChild(scaleLabel);
  scaleRow.appendChild(scaleSlider);
  scaleRow.appendChild(scaleVal);

  // --- Colorblind palette select ---
  const paletteRow = document.createElement('div');
  Object.assign(paletteRow.style, { display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 0' });

  const paletteLabel = document.createElement('label');
  paletteLabel.style.flex = '1';
  paletteLabel.textContent = 'HUD palette';
  paletteLabel.htmlFor = 'settings-a11y-palette';

  const paletteSelect = document.createElement('select');
  paletteSelect.id = 'settings-a11y-palette';
  paletteSelect.style.cssText = 'background:rgba(28,35,48,0.92);color:#e2e8f0;border:1px solid rgba(148,163,184,0.22);border-radius:5px;padding:3px 6px;font:inherit;cursor:pointer;';
  for (const opt of PALETTE_OPTIONS) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === loadPalette()) o.selected = true;
    paletteSelect.appendChild(o);
  }
  paletteSelect.addEventListener('change', () => {
    setPalette(paletteSelect.value);
  });

  paletteRow.appendChild(paletteLabel);
  paletteRow.appendChild(paletteSelect);

  // --- Gate collision mode select (Auto / Virtual / Physical) ---
  const gateRow = document.createElement('div');
  Object.assign(gateRow.style, { display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 0' });

  const gateLabel = document.createElement('label');
  gateLabel.style.flex = '1';
  gateLabel.textContent = 'Gate frames';
  gateLabel.htmlFor = 'settings-gate-collision';

  const gateSelect = document.createElement('select');
  gateSelect.id = 'settings-gate-collision';
  gateSelect.style.cssText = 'background:rgba(28,35,48,0.92);color:#e2e8f0;border:1px solid rgba(148,163,184,0.22);border-radius:5px;padding:3px 6px;font:inherit;cursor:pointer;max-width:190px;';
  const curGateMode = loadGateCollisionMode();
  for (const opt of GATE_COLLISION_OPTIONS) {
    const o = document.createElement('option');
    o.value = opt.id;
    o.textContent = opt.label;
    if (opt.id === curGateMode) o.selected = true;
    gateSelect.appendChild(o);
  }
  gateSelect.addEventListener('change', () => {
    saveGateCollisionMode(gateSelect.value);
    const onGateModeChange = getRuntime('fpvOnGateCollisionModeChange');
    if (typeof onGateModeChange === 'function') {
      onGateModeChange();
    }
  });

  gateRow.appendChild(gateLabel);
  gateRow.appendChild(gateSelect);

  wrap.appendChild(scaleRow);
  wrap.appendChild(paletteRow);
  wrap.appendChild(gateRow);
  return wrap;
}

function buildPanel() {
  panelEl = document.createElement('div');
  panelEl.id = 'settings-panel';
  panelEl.innerHTML = `
    <div class="settings-title" style="font-weight:bold;margin-bottom:8px;">SETTINGS</div>
    <div id="settings-a11y-section"></div>
    <div id="settings-saved-section"></div>
    <div id="settings-list" style="margin-bottom:10px;"></div>
    <div class="settings-row" style="display:flex;flex-wrap:wrap;">
      <button id="settings-export">Export…</button>
      <button id="settings-import">Import…</button>
      <button id="settings-reset" style="margin-left:auto;">Reset all</button>
    </div>
    <input type="file" id="settings-file" accept="application/json,.json" style="display:none;">
    <div id="settings-status" style="margin-top:8px;min-height:1.2em;color:#8fe39f;"></div>
  `;
  Object.assign(panelEl.style, PANEL_STYLE);
  (document.getElementById('ui-overlay') || document.body).appendChild(panelEl);

  for (const b of panelEl.querySelectorAll('button')) styleButton(b);
  panelEl.querySelector('#settings-reset').style.borderColor = '#6a3a3a';

  // Accessibility section
  const a11ySection = panelEl.querySelector('#settings-a11y-section');
  a11ySection.appendChild(sectionHeading('ACCESSIBILITY'));
  a11ySection.appendChild(buildA11ySection());

  // Saved preferences section (the existing schema list)
  const savedSection = panelEl.querySelector('#settings-saved-section');
  savedSection.appendChild(sectionHeading('SAVED PREFERENCES'));

  const listEl = panelEl.querySelector('#settings-list');
  const statusEl = panelEl.querySelector('#settings-status');
  const fileEl = panelEl.querySelector('#settings-file');
  const setStatus = (msg, ok = true) => {
    statusEl.textContent = msg;
    statusEl.style.color = ok ? '#8fe39f' : '#ff8888';
  };

  panelEl.querySelector('#settings-export').addEventListener('click', () => {
    const payload = buildExport();
    const n = Object.keys(payload.data).length;
    if (n === 0) { setStatus('Nothing saved yet to export', false); return; }
    triggerDownload(timestampedName(), JSON.stringify(payload, null, 2));
    setStatus(`Exported ${n} setting${n === 1 ? '' : 's'}`);
  });

  panelEl.querySelector('#settings-import').addEventListener('click', () => fileEl.click());
  fileEl.addEventListener('change', () => {
    const file = fileEl.files && fileEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = importFromString(String(reader.result));
      if (result.ok) {
        setStatus(`Imported ${result.applied} setting${result.applied === 1 ? '' : 's'} — reload to apply`);
        renderList(listEl);
        flashBanner('settings-import', 'Settings imported — reload the page to apply');
      } else {
        setStatus(`Import failed: ${result.error}`, false);
      }
    };
    reader.onerror = () => setStatus('Could not read file', false);
    reader.readAsText(file);
    fileEl.value = ''; // allow re-importing the same file
  });

  panelEl.querySelector('#settings-reset').addEventListener('click', () => {
    const keys = collectSafeKeys();
    if (keys.length === 0) { setStatus('Nothing to reset', false); return; }
    const ok = (typeof confirm === 'function')
      ? confirm(`Reset all ${keys.length} saved preference key${keys.length === 1 ? '' : 's'} to defaults?\n\nThis clears accessibility, audio, tunes, controller mappings and filter settings. Reload to take effect.`)
      : true;
    if (!ok) return;
    const n = resetAllSettings();
    renderList(listEl);
    setStatus(`Reset ${n} key${n === 1 ? '' : 's'} — reload to apply`);
    flashBanner('settings-reset', 'Settings reset — reload the page to apply');
  });

  return listEl;
}

// Toggle the panel (I key / mapped `settings` role). Mirrors the other panels'
// toggle idiom in flight-actions.js.
export function toggleSettingsPanel() {
  visible = !visible;
  if (!panelEl) {
    const listEl = buildPanel();
    renderList(listEl);
  } else {
    renderList(panelEl.querySelector('#settings-list'));
  }
  registerWindow(panelEl, {
    id: 'settings-panel', title: 'Settings', defaultSize: { width: 280 },
    persistOpen: true,
    onClose: () => { visible = false; },
  });
  if (visible) openWindow('settings-panel'); else closeWindow('settings-panel');
}
