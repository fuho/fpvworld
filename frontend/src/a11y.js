// Accessibility settings: UI scale + colorblind-safe HUD palette.
//
// UI SCALE
//   A CSS custom property `--ui-scale` is set on <html> (the :root). Every HUD
//   panel that uses `font: 12px monospace` style declarations can reference
//   `calc(12px * var(--ui-scale))` — but for back-compat with the existing
//   inline-style panels we instead apply a CSS `zoom`-alike via a wrapper
//   transform. We use the simpler approach: set --ui-scale and additionally
//   apply `font-size: calc(var(--ui-scale) * 100%)` to the #ui-overlay so
//   all em/rem-based sizing inside scales naturally. The 3D canvas is NOT
//   inside #ui-overlay so it is unaffected.
//
// COLORBLIND PALETTE
//   Writes the chosen palette key to the hud-colors.js singleton which OSD
//   and race-hud read every frame. No refresh needed — next paint picks it up.
//
// PERSISTENCE
//   Both settings are stored in localStorage under the keys below (registered
//   in SETTINGS_SCHEMA in settings-panel.js so they appear in export/import).

import { setHudPalette } from './hud-colors.js';

export const LS_KEY_SCALE   = 'fpvsim.a11y.uiScale';
export const LS_KEY_PALETTE = 'fpvsim.a11y.cbPalette';

// Clamp the scale to a sane range. 0.75 → 1.5, step 0.05 (UI slider).
export const SCALE_MIN     = 0.75;
export const SCALE_MAX     = 1.50;
export const SCALE_DEFAULT = 1.00;

export const PALETTE_OPTIONS = [
  { value: 'off',          label: 'Off (default)' },
  { value: 'deuteranopia', label: 'Deuteranopia-safe' },
  { value: 'protanopia',   label: 'Protanopia-safe' },
];

// Clamp helper — pure, exported for tests.
export function clampScale(v) {
  const n = Number(v);
  // NaN falls back to default; Infinity/-Infinity are handled by Math.min/max below.
  if (Number.isNaN(n)) return SCALE_DEFAULT;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, n));
}

// Return the selected palette token if valid, else 'off'.
export function resolvePalette(value) {
  return PALETTE_OPTIONS.some(o => o.value === value) ? value : 'off';
}

// Storage accessor — defaults to globalThis.localStorage, accepts stub.
function getStorage(s) {
  if (s !== undefined) return s;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

// Read persisted scale (falls back to SCALE_DEFAULT if absent/invalid).
export function loadScale(storage) {
  const s = getStorage(storage);
  if (!s) return SCALE_DEFAULT;
  const raw = s.getItem(LS_KEY_SCALE);
  if (raw == null) return SCALE_DEFAULT;
  return clampScale(parseFloat(raw));
}

// Read persisted palette (falls back to 'off' if absent/invalid).
export function loadPalette(storage) {
  const s = getStorage(storage);
  if (!s) return 'off';
  const raw = s.getItem(LS_KEY_PALETTE);
  return resolvePalette(raw);
}

// --- Live application helpers (DOM-side) ------------------------------------

// Apply scale: set CSS custom property + scale the HUD font-size root.
// Safe to call in Node (tests) — guards all DOM access.
export function applyScale(scale, root) {
  const clamped = clampScale(scale);
  const el = root || (typeof document !== 'undefined' ? document.documentElement : null);
  if (el && el.style) {
    el.style.setProperty('--ui-scale', String(clamped));
  }
  // Drive the HUD overlay font size so em-based children scale with it.
  if (typeof document !== 'undefined') {
    const overlay = document.getElementById('ui-overlay');
    if (overlay) {
      overlay.style.fontSize = clamped === 1 ? '' : `calc(${clamped} * 12px)`;
    }
  }
}

// Apply palette: update hud-colors singleton (next frame picks up the change).
export function applyPalette(palette) {
  setHudPalette(resolvePalette(palette));
}

// Persist + apply scale in one call.
export function setScale(scale, storage) {
  const s = getStorage(storage);
  const clamped = clampScale(scale);
  if (s) s.setItem(LS_KEY_SCALE, String(clamped));
  applyScale(clamped);
  return clamped;
}

// Persist + apply palette in one call.
export function setPalette(palette, storage) {
  const s = getStorage(storage);
  const resolved = resolvePalette(palette);
  if (s) s.setItem(LS_KEY_PALETTE, resolved);
  applyPalette(resolved);
  return resolved;
}

// Call once at app startup to restore persisted values.
export function initA11y(storage) {
  applyScale(loadScale(storage));
  applyPalette(loadPalette(storage));
}
