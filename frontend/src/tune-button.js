/**
 * tune-button.js — Floating in-flight "Tune" HUD button.
 *
 * Renders a small clickable DOM button inside #ui-overlay so it is hidden
 * automatically by the H (clean-feed) toggle along with all other HUD
 * elements.  Clicking it calls triggerAction('toggleAutotune'), routing
 * through the REAL flight-actions dispatch path (same as the menu entry and
 * the keyboard shortcut).
 *
 * Optional active-state reflection: the button gains the CSS class
 * `tune-btn--active` while the autotune panel is open (read via
 * isWindowOpen('autotune-panel') from window-chrome.js).
 */

import { triggerAction } from './input.js';
import { isWindowOpen } from './window-chrome.js';

/** @type {HTMLButtonElement | null} */
let btnEl = null;

/**
 * Create and inject the Tune button into #ui-overlay.
 * Safe to call multiple times — subsequent calls are no-ops.
 */
export function initTuneButton() {
  if (btnEl) return; // already mounted

  const overlay = document.getElementById('ui-overlay');
  if (!overlay) return; // headless / test environment without DOM — bail gracefully

  const btn = document.createElement('button');
  btn.id = 'tune-btn';
  btn.className = 'tune-btn';
  btn.textContent = 'Tune';
  btn.title = 'Toggle Autotune panel';
  btn.setAttribute('aria-label', 'Toggle Autotune panel');

  btn.addEventListener('click', () => {
    triggerAction('toggleAutotune');
  });

  overlay.appendChild(btn);
  btnEl = btn;
}

/**
 * Sync the active-state CSS class on the button.
 * Call once per frame (or on each state-change event) from the render loop.
 */
export function updateTuneButton() {
  if (!btnEl) return;
  const active = isWindowOpen('autotune-panel');
  btnEl.classList.toggle('tune-btn--active', active);
}

/**
 * Exposed for testing only — returns the live button element (null if not yet
 * mounted).
 */
export function _getTuneButtonEl() { return btnEl; }

/**
 * Exposed for testing only — tears down so tests can re-init cleanly.
 */
export function _resetTuneButton() { btnEl = null; }
