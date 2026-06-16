// In-app tips system: contextual flight tips shown as brief toasts.
//
// Pure functions (DOM-free, testable):
//   buildTips()  — returns the full tip library [{id, text, trigger, cooldownMs}]
//   selectTip(tips, event, seenIds, nowMs, lastShownMs, globalCooldownMs?)
//   markTipSeen(id, seenIds)  — adds to Set, returns it
//
// DOM API:
//   initTips(showFn?)   — call once at startup; showFn(text) overrides default toast
//   triggerTipsEvent(event)  — call on state transitions

import { flashBanner } from './status-banner.js';

// ---- pure helpers -----------------------------------------------------------

export function buildTips() {
  return [
    {
      id: 'tip_arm',
      text: 'Tip: arm with Spacebar (or your mapped TX arm button). Throttle up slowly from center.',
      trigger: 'first_arm',
      cooldownMs: 0,
    },
    {
      id: 'tip_crash',
      text: 'Tip: crashed? Press R to reset. In Angle mode the drone self-levels — good for beginners.',
      trigger: 'first_crash',
      cooldownMs: 0,
    },
    {
      id: 'tip_acro',
      text: 'Tip: Acro (rate) mode gives full freestyle control. Cycle with N.',
      trigger: 'idle',
      cooldownMs: 30000,
    },
    {
      id: 'tip_throttle',
      text: 'Tip: in Acro mode, hold throttle center to maintain altitude — the sim uses real BF physics.',
      trigger: 'low_throttle',
      cooldownMs: 20000,
    },
    {
      id: 'tip_help',
      text: 'Tip: press ? for the keybinding reference. All TX roles are remappable in the controller panel.',
      trigger: 'idle',
      cooldownMs: 60000,
    },
    // --- First-use coachmarks for unadvertised panels (Wave 6) ---------------
    // These fire once on a contextual event so pilots discover panels that only
    // appear in the ? overlay. One-time only (cooldownMs: 0, seen after first show).
    {
      id: 'tip_gate_editor',
      text: 'Tip: press I to open the Gate / Course Editor — build custom courses and race your own gates.',
      trigger: 'first_flight',
      cooldownMs: 0,
    },
    {
      id: 'tip_player_profile',
      text: 'Tip: your best times and medals are saved automatically. Open your Player Profile via the View menu.',
      trigger: 'first_pass',
      cooldownMs: 0,
    },
    {
      id: 'tip_render_panel',
      text: 'Tip: press ; (semicolon) to open the Render Quality panel — tune presets and enable auto-quality.',
      trigger: 'first_flight',
      cooldownMs: 0,
    },
    {
      id: 'tip_course_picker',
      text: 'Tip: open the Course Picker (Race menu) to choose a challenge course and start a timed race.',
      trigger: 'first_pass',
      cooldownMs: 0,
    },
  ];
}

// Select a tip for the given event. Returns the tip object or null.
//   seenIds         — Set of tip ids shown this session
//   nowMs           — current time (performance.now() or Date.now())
//   lastShownMs     — when last tip was shown (0 = never)
//   globalCooldownMs — min gap between any two tips (default 15 s)
export function selectTip(tips, event, seenIds, nowMs, lastShownMs = 0, globalCooldownMs = 15000) {
  if (lastShownMs > 0 && nowMs - lastShownMs < globalCooldownMs) return null;
  for (const tip of tips) {
    if (tip.trigger === event && !seenIds.has(tip.id)) return tip;
  }
  return null;
}

export function markTipSeen(id, seenIds) {
  seenIds.add(id);
  return seenIds;
}

// ---- DOM API ----------------------------------------------------------------

let initialized = false;
let seenIds = new Set();
let lastShownMs = 0;
let allTips = [];
let showFnOverride = null;

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const css = `
    #tips-toast {
      position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
      z-index: 65; pointer-events: none;
      background: rgba(16, 28, 20, 0.94);
      border: 1px solid rgba(0, 200, 100, 0.6);
      border-radius: 5px; padding: 7px 14px;
      font: 11px 'Courier New', monospace; color: #4cff7f;
      max-width: 360px; text-align: center; line-height: 1.5;
      box-shadow: 0 2px 12px rgba(0,0,0,0.5);
      opacity: 0; transition: opacity 0.25s;
    }
    #tips-toast.visible { opacity: 1; }
  `;
  const style = document.createElement('style');
  style.id = 'tips-styles';
  style.textContent = css;
  document.head.appendChild(style);
}

function defaultShow(text) {
  // Prefer flashBanner (which the sim already uses for transient messages).
  // Pass 5000 ms so it auto-fades; the banner's id lets repeated calls
  // replace the same toast rather than stack.
  flashBanner('tips-tip', text, 5000);
}

export function initTips(showFn = null) {
  if (initialized) return;
  initialized = true;
  allTips = buildTips();
  showFnOverride = showFn;
  injectStyles();
}

export function triggerTipsEvent(event) {
  if (!initialized) initTips();
  const nowMs = performance.now();
  const tip = selectTip(allTips, event, seenIds, nowMs, lastShownMs);
  if (!tip) return;
  markTipSeen(tip.id, seenIds);
  lastShownMs = nowMs;
  const fn = showFnOverride || defaultShow;
  fn(tip.text);
}
