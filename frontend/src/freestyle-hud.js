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
    'position:fixed;top:68px;left:0;right:0;text-align:center;pointer-events:none;z-index:40;display:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';
  calloutEl = document.createElement('div');
  calloutEl.id = 'freestyle-callout';
  calloutEl.style.cssText =
    'font-size:28px;font-weight:800;letter-spacing:0.06em;color:#e6b566;text-shadow:0 2px 12px rgba(0,0,0,0.75);opacity:0;transition:opacity .16s';
  hudEl = document.createElement('div');
  hudEl.id = 'freestyle-hud';
  hudEl.style.cssText =
    'display:inline-block;margin-top:6px;padding:5px 14px;border-radius:999px;background:rgba(15,19,26,0.82);backdrop-filter:blur(8px);border:1px solid rgba(148,163,184,0.22);font-size:13px;font-weight:600;letter-spacing:0.04em;color:#5eead4;font-variant-numeric:tabular-nums';
  overlayEl.appendChild(hudEl);
  overlayEl.appendChild(calloutEl);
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
  if (calloutEl) calloutEl.style.opacity = '0';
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
    hudEl.textContent = info.waiting ? `FREESTYLE  ·  Arm to start  ·  ${info.remainingS}s` :
      `FREESTYLE  ${info.score} pts  ${mult > 1 ? `combo x${mult}  ` : ''}${info.remainingS}s`;
  }
}
