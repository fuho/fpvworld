// freestyle-hud.js — on-screen trick callouts + running score for Freestyle mode.
//
// Owns the Freestyle overlay DOM and nothing else: a big trick callout
// ("ROLL +200 x2") that flashes as a trick lands, and a compact run readout
// (score / combo multiplier / time remaining). Kept separate from
// freestyle-mode.js so the run state machine stays pure-logic and testable —
// this module is the only place that touches document.
//
// Drama-leaning styling per the "drama over subtlety" feel note: oversized,
// glowing callouts so a landed trick reads instantly in the goggles.
//
// Import-side-effect-free: the DOM is built lazily on the first show().

const CALLOUT_HOLD_MS = 900; // how long a callout stays at full opacity

let overlayEl = null;
let hudEl = null;
let calloutEl = null;
let calloutHideAt = 0;

function ensureDom() {
  if (typeof document === 'undefined') return;
  if (overlayEl) return;
  overlayEl = document.createElement('div');
  overlayEl.id = 'freestyle-overlay';
  overlayEl.style.cssText =
    'position:fixed;top:12%;left:0;right:0;text-align:center;pointer-events:none;z-index:40;display:none;font-family:monospace';
  calloutEl = document.createElement('div');
  calloutEl.id = 'freestyle-callout';
  calloutEl.style.cssText =
    'font-size:34px;font-weight:900;color:#ffd23f;text-shadow:0 0 12px #ff7b00,0 2px 4px #000;opacity:0;transition:opacity .15s';
  hudEl = document.createElement('div');
  hudEl.id = 'freestyle-hud';
  hudEl.style.cssText =
    'margin-top:8px;font-size:18px;color:#00e0ff;text-shadow:0 1px 3px #000';
  overlayEl.appendChild(calloutEl);
  overlayEl.appendChild(hudEl);
  document.body.appendChild(overlayEl);
}

/** Reveal the overlay (called when a run starts). */
export function showFreestyleHud() {
  ensureDom();
  if (overlayEl) overlayEl.style.display = 'block';
}

/** Hide the overlay (called when a run ends). */
export function hideFreestyleHud() {
  if (overlayEl) overlayEl.style.display = 'none';
  calloutHideAt = 0;
}

/**
 * Flash a trick callout. `ev` is a trick event from the scorer
 * ({ label, points, multiplier }).
 */
export function flashTrickCallout(ev, nowMs) {
  if (!calloutEl) return;
  const mult = ev.multiplier > 1 ? `  x${ev.multiplier}` : '';
  calloutEl.textContent = `${ev.label}  +${ev.points}${mult}`;
  calloutEl.style.opacity = '1';
  calloutHideAt = nowMs + CALLOUT_HOLD_MS;
}

/**
 * Per-frame HUD refresh: fades a stale callout out and rewrites the run readout.
 *
 * @param {object} info  { score, multiplier, remainingS }
 * @param {number} nowMs
 */
export function updateFreestyleHud(info, nowMs) {
  if (calloutEl && calloutHideAt && nowMs > calloutHideAt) {
    calloutEl.style.opacity = '0';
    calloutHideAt = 0;
  }
  if (hudEl) {
    const mult = info.multiplier;
    hudEl.textContent =
      `FREESTYLE  ${info.score} pts  ${mult > 1 ? `combo x${mult}  ` : ''}${info.remainingS}s`;
  }
}
