// Feature Flags panel — owner-gated feel / experiment flags.
//
// Flags are toggled via checkboxes in this panel; state is persisted to
// localStorage AND applied immediately to globalThis.fpvFeelOverride so the
// feel system picks up the change on the next config apply (tuning panel → Apply,
// or page reload).
//
// To add a new flag:
//   1. Append an entry to FLAGS_REGISTRY below.
//   2. Add the corresponding check in feel-overrides.js (or whatever module reads it).
//
// The panel follows the same window-chrome pattern as settings-panel.js and
// other tool panels: registerWindow + openWindow/closeWindow.

import { registerWindow, openWindow, closeWindow, isWindowOpen } from './window-chrome.js';

// ─── Flags registry ────────────────────────────────────────────────────────
// id         — the key in fpvFeelOverride / localStorage
// label      — short display name shown in the panel
// description — one-liner shown beneath the label
// default    — value used when not in localStorage (always false for safety)
export const FLAGS_REGISTRY = [
  {
    id: 'dramaticRates',
    label: 'Dramatic Rates',
    description: 'Snappier stick-center response (+14.8% mid-stick, max 770 °/s). Requires Apply in tuning panel (or reload).',
    default: false,
  },
];

export const LS_KEY = 'fpvsim.featureFlags';

// ─── Persistence helpers (injectable storage for tests) ─────────────────────

function getStorage(storage) {
  if (storage !== undefined) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

/**
 * Load all flag values from storage. Returns an object keyed by flag id.
 * Missing / unparseable entries fall back to the flag's default.
 * @param {Storage|null} [storage]
 * @returns {Record<string, boolean>}
 */
export function loadFlags(storage) {
  const s = getStorage(storage);
  const out = {};
  let saved = null;
  if (s) {
    try { saved = JSON.parse(s.getItem(LS_KEY)); } catch { /* ignore */ }
  }
  for (const flag of FLAGS_REGISTRY) {
    out[flag.id] =
      saved && typeof saved[flag.id] === 'boolean'
        ? saved[flag.id]
        : flag.default;
  }
  return out;
}

/**
 * Save flag values to storage.
 * @param {Record<string, boolean>} values
 * @param {Storage|null} [storage]
 */
export function saveFlags(values, storage) {
  const s = getStorage(storage);
  if (!s) return;
  try { s.setItem(LS_KEY, JSON.stringify(values)); } catch { /* quota */ }
}

/**
 * Apply flag values to globalThis.fpvFeelOverride (merges; doesn't clobber
 * keys belonging to other callers).
 * @param {Record<string, boolean>} values
 */
export function applyFlagsToOverride(values) {
  if (typeof globalThis === 'undefined') return;
  if (!globalThis.fpvFeelOverride || typeof globalThis.fpvFeelOverride !== 'object') {
    globalThis.fpvFeelOverride = {};
  }
  for (const [k, v] of Object.entries(values)) {
    globalThis.fpvFeelOverride[k] = v;
  }
}

/**
 * Hydrate fpvFeelOverride from localStorage on page load.
 * Call this once at startup (before the first config apply).
 * @param {Storage|null} [storage]
 */
export function hydrateFeelOverridesFromStorage(storage) {
  const values = loadFlags(storage);
  applyFlagsToOverride(values);
}

// ─── DOM panel ─────────────────────────────────────────────────────────────

const PANEL_ID = 'feature-flags-panel';
let panelEl = null;

function buildPanel() {
  panelEl = document.createElement('div');
  panelEl.id = PANEL_ID;

  // Title
  const title = document.createElement('div');
  Object.assign(title.style, {
    fontWeight: 'bold',
    marginBottom: '10px',
    fontSize: '12px',
    color: '#ffaa00',
    letterSpacing: '1px',
  });
  title.textContent = 'FEATURE FLAGS';
  panelEl.appendChild(title);

  // Subtitle / hint
  const hint = document.createElement('div');
  Object.assign(hint.style, {
    fontSize: '10px',
    color: '#667',
    marginBottom: '10px',
    lineHeight: '1.4',
  });
  hint.textContent = 'Flags take effect on the next config apply (open Tuning → Apply) or page reload.';
  panelEl.appendChild(hint);

  // Flag rows
  const values = loadFlags();
  for (const flag of FLAGS_REGISTRY) {
    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'flex',
      flexDirection: 'column',
      padding: '6px 0',
      borderBottom: '1px solid #1c1c38',
    });

    // Top: checkbox + label
    const top = document.createElement('label');
    Object.assign(top.style, {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      cursor: 'pointer',
    });

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = `fflag-${flag.id}`;
    cb.checked = values[flag.id];
    Object.assign(cb.style, {
      accentColor: '#00ff88',
      cursor: 'pointer',
      width: '14px',
      height: '14px',
    });

    const labelText = document.createElement('span');
    Object.assign(labelText.style, { fontSize: '12px', color: '#cfe3ff' });
    labelText.textContent = flag.label;

    top.appendChild(cb);
    top.appendChild(labelText);
    row.appendChild(top);

    // Description line
    const desc = document.createElement('div');
    Object.assign(desc.style, {
      fontSize: '10px',
      color: '#667',
      marginLeft: '22px',
      marginTop: '2px',
      lineHeight: '1.4',
    });
    desc.textContent = flag.description;
    row.appendChild(desc);

    panelEl.appendChild(row);

    // On toggle: persist + apply immediately
    cb.addEventListener('change', () => {
      const current = loadFlags();
      current[flag.id] = cb.checked;
      saveFlags(current);
      applyFlagsToOverride(current);
    });
  }

  // Apply styling consistent with other panels (matches settings-panel style)
  Object.assign(panelEl.style, {
    padding: '12px 14px',
    background: 'rgba(20, 20, 40, 0.94)',
    border: '1px solid #2a2a4a',
    borderRadius: '6px',
    font: '12px monospace',
    color: '#cfe3ff',
    width: '280px',
    minHeight: '80px',
  });

  (document.getElementById('ui-overlay') || document.body).appendChild(panelEl);
}

/**
 * Toggle the Feature Flags panel (called from handleActions + menu item).
 */
export function toggleFeatureFlagsPanel() {
  if (!panelEl) {
    buildPanel();
    registerWindow(panelEl, {
      id: PANEL_ID,
      title: 'Feature Flags',
      defaultSize: { width: 280 },
      defaultPos: { top: 70, right: 12 },
      persistOpen: true,
      startOpen: false,
      onClose: () => { /* no local state to sync */ },
    });
  }

  if (isWindowOpen(PANEL_ID)) {
    closeWindow(PANEL_ID);
  } else {
    openWindow(PANEL_ID);
  }
}
