// First-run onboarding overlay: a dismissible, stepped guide that covers
// connecting a TX (or flying on the keyboard), arming, throttle, the flight
// modes on aux1, the key map, and where each panel lives. Shows itself once on
// the first visit (a localStorage flag), and is reopenable any time from the
// Help menu or a mapped TX switch (role `tutorial`).
//
// The step list and progress math are pure functions (no DOM, no globals) so
// they're unit-testable; the overlay shell below is plain DOM in the idiom of
// sun-panel.js / error-overlay.js. The key labels come from the REAL bindings
// in input.js (KEY_MAP) — passed in, never invented — so the guide can never
// drift from what the sim actually listens for.

// training.js is already in the main bundle (statically imported by flight-actions.js
// and main.js), so a direct import here is safe — no circular dependency.
import { startTraining } from './training.js';
import { detectInputMode } from './input.js';

const SEEN_KEY = 'fpv_tutorial_seen';

// The handful of keys the guide names, pulled from input.js's KEY_MAP. Keeping
// the labels here (vs. re-deriving from KEY_MAP) lets the copy read naturally
// ("Shift / Ctrl") while a test still pins them against the real action names.
const KEYS = {
  arm: 'Space',
  throttleUp: 'W',
  throttleDown: 'S',
  pitchRoll: 'Arrow keys',
  yaw: 'A / D',
  flightMode: 'N',
  airmode: 'B',
  reset: 'R',
  camera: 'V',
  drones: '1–9',
  menu: 'top menu bar',
};

// The ordered guide. Each step is data only: a title, lines of body copy, and
// an optional `keys` list of {label, desc} chips rendered as a key map. Built
// as a function (not a const) so it's cheap to re-evaluate and easy to test in
// isolation.
export function buildTutorialSteps(keys = KEYS) {
  return [
    {
      id: 'welcome',
      title: 'Welcome to the FPV Simulator',
      body: [
        'A quick tour of the controls. You can skip it any time and reopen '
          + 'it later from the Help menu.',
        'Fly with a real radio (TX) over USB, or straight from the keyboard — '
          + 'both work out of the box.',
      ],
    },
    {
      id: 'connect',
      title: 'Connect a radio — or use the keyboard',
      body: [
        'Plug in a gamepad/TX and press any button or wiggle a stick; it binds '
          + 'automatically and the controller panel (bottom-left) wakes up.',
        'No radio? The keyboard flies it. Map your TX axes/switches in that '
          + 'panel — every action here also lives on a mappable role.',
      ],
      keys: [
        { label: keys.pitchRoll, desc: 'Pitch / Roll (right stick)' },
        { label: keys.yaw, desc: 'Yaw (left stick)' },
        { label: `${keys.throttleUp} / ${keys.throttleDown}`, desc: 'Throttle up / down' },
      ],
    },
    {
      id: 'arm',
      title: 'Arm before you fly',
      body: [
        `Press ${keys.arm} to arm. The motors spin up and the drone is live; `
          + `press ${keys.arm} again to disarm.`,
        'A crash auto-disarms. Arming is also the gesture that unlocks motor '
          + 'audio in the browser.',
      ],
      keys: [
        { label: keys.arm, desc: 'Arm / disarm' },
        { label: keys.reset, desc: 'Reset drone to the pad' },
      ],
    },
    {
      id: 'throttle',
      title: 'Throttle & sticks',
      body: [
        `On the keyboard, hold ${keys.throttleUp} to spool up and ${keys.throttleDown} `
          + 'to spool down — it ramps and holds, like a spring-less throttle stick.',
        `The ${keys.pitchRoll} are pitch and roll, ${keys.yaw} is yaw. On a TX it is `
          + 'all on the sticks, exactly where you mapped them.',
      ],
      keys: [
        { label: keys.throttleUp, desc: 'Throttle up (hold)' },
        { label: keys.throttleDown, desc: 'Throttle down (hold)' },
      ],
    },
    {
      id: 'modes',
      title: 'Flight modes (aux1)',
      body: [
        `Flight mode rides on aux1. Cycle it with ${keys.flightMode}: Acro → Angle → `
          + 'Horizon. Acro is rate mode (full freestyle); Angle self-levels; '
          + 'Horizon self-levels but lets you flip.',
        `${keys.airmode} toggles airmode (aux2) — keeps the PID authority alive at `
          + 'zero throttle.',
      ],
      keys: [
        { label: keys.flightMode, desc: 'Cycle flight mode (aux1)' },
        { label: keys.airmode, desc: 'Toggle airmode (aux2)' },
      ],
    },
    {
      id: 'panels',
      title: 'Where the panels live',
      body: [
        'Every panel — Tuning, Configurator, Autotune, Drone manager, Sun & '
          + `weather, Blackbox — opens from the ${keys.menu}. Click a heading `
          + '(View · Tools · World · Audio · Race · Sim) and pick one.',
        'The menu ✓s whatever is open and shows a key hint where one still '
          + 'exists, so there is nothing to memorize.',
      ],
      keys: [
        { label: keys.drones, desc: 'Select drone (1–9)' },
      ],
    },
    {
      id: 'go',
      title: 'You are ready',
      body: [
        `That's the tour. ${keys.camera} switches camera, and the Help menu reopens this `
          + 'guide whenever you want it.',
        'Have fun — arm up and send it.',
      ],
    },
  ];
}

// --- pure progress helpers (no DOM) ---------------------------------------

// Keep a step index inside [0, count-1]; an empty list pins to 0 so callers
// never index past the end.
export function clampStep(index, count) {
  if (count <= 0) return 0;
  if (index < 0) return 0;
  if (index >= count) return count - 1;
  return index;
}

// 1-based human position and a 0..1 fraction for a dot/bar readout.
export function stepProgress(index, count) {
  const i = clampStep(index, count);
  return {
    current: count === 0 ? 0 : i + 1,
    total: count,
    fraction: count <= 1 ? 1 : i / (count - 1),
    isFirst: i === 0,
    isLast: count === 0 ? true : i === count - 1,
  };
}

// First-visit check against an injectable storage (defaults to localStorage so
// tests can pass a stub). Anything truthy under the flag counts as "seen".
export function hasSeenTutorial(storage = globalThis.localStorage) {
  try {
    return !!(storage && storage.getItem(SEEN_KEY));
  } catch {
    return false; // storage blocked → treat as unseen, but never throw
  }
}

export function markTutorialSeen(storage = globalThis.localStorage) {
  try {
    if (storage) storage.setItem(SEEN_KEY, '1');
  } catch {
    /* storage unavailable; the worst case is the guide shows again next visit */
  }
}

// --- DOM overlay shell -----------------------------------------------------

let overlayEl = null;
let stepIndex = 0;
let steps = [];

function chipHtml(label) {
  return `<kbd class="tut-key">${escapeHtml(label)}</kbd>`;
}

function renderStep() {
  if (!overlayEl) return;
  stepIndex = clampStep(stepIndex, steps.length);
  const step = steps[stepIndex];
  const prog = stepProgress(stepIndex, steps.length);

  const keysHtml = (step.keys || [])
    .map((k) => `<div class="tut-keyrow">${chipHtml(k.label)}<span class="tut-keydesc">${escapeHtml(k.desc)}</span></div>`)
    .join('');

  const dots = steps
    .map((_, i) => `<span class="tut-dot${i === stepIndex ? ' tut-dot-on' : ''}"></span>`)
    .join('');

  overlayEl.querySelector('.tut-body').innerHTML = `
    <div class="tut-title">${escapeHtml(step.title)}</div>
    ${step.body.map((p) => `<p class="tut-para">${escapeHtml(p)}</p>`).join('')}
    ${keysHtml ? `<div class="tut-keys">${keysHtml}</div>` : ''}
  `;
  overlayEl.querySelector('.tut-dots').innerHTML = dots;
  overlayEl.querySelector('.tut-count').textContent = `${prog.current} / ${prog.total}`;
  overlayEl.querySelector('.tut-back').disabled = prog.isFirst;
  overlayEl.querySelector('.tut-next').textContent = prog.isLast ? 'Done' : 'Next ▸';
}

function goTo(index) {
  stepIndex = clampStep(index, steps.length);
  renderStep();
}

function onKeyNav(e) {
  if (!overlayEl) return;
  // Stop the sim's input layer from also acting on these while the modal is up.
  if (e.key === 'Escape') { e.stopPropagation(); closeTutorial(); }
  else if (e.key === 'ArrowRight') { e.stopPropagation(); next(); }
  else if (e.key === 'ArrowLeft') { e.stopPropagation(); goTo(stepIndex - 1); }
}

function next() {
  if (stepProgress(stepIndex, steps.length).isLast) {
    closeTutorial();
  } else {
    goTo(stepIndex + 1);
  }
}

function buildOverlay() {
  injectStyles();
  const el = document.createElement('div');
  el.id = 'tutorial-overlay';
  el.innerHTML = `
    <div class="tut-card" role="dialog" aria-modal="true" aria-label="Tutorial">
      <button class="tut-close" title="Close (Esc)" aria-label="Close">×</button>
      <div class="tut-body"></div>
      <div class="tut-foot">
        <button class="tut-skip">Skip</button>
        <div class="tut-progress">
          <div class="tut-dots"></div>
          <span class="tut-count"></span>
        </div>
        <div class="tut-nav">
          <button class="tut-back">◂ Back</button>
          <button class="tut-next">Next ▸</button>
        </div>
      </div>
    </div>
  `;
  el.querySelector('.tut-close').addEventListener('click', closeTutorial);
  el.querySelector('.tut-skip').addEventListener('click', closeTutorial);
  el.querySelector('.tut-back').addEventListener('click', () => goTo(stepIndex - 1));
  el.querySelector('.tut-next').addEventListener('click', next);
  // Click the dimmed backdrop (but not the card) to dismiss.
  el.addEventListener('click', (e) => { if (e.target === el) closeTutorial(); });
  document.getElementById('ui-overlay').appendChild(el);
  return el;
}

export function openTutorial() {
  if (!steps.length) steps = buildTutorialSteps();
  if (!overlayEl) overlayEl = buildOverlay();
  stepIndex = 0;
  overlayEl.style.display = 'flex';
  renderStep();
  // Capture phase so we intercept nav keys before input.js's window listener.
  window.addEventListener('keydown', onKeyNav, true);
}

export function closeTutorial() {
  if (overlayEl) overlayEl.style.display = 'none';
  window.removeEventListener('keydown', onKeyNav, true);
  markTutorialSeen();
}

export function toggleTutorial() {
  const open = overlayEl && overlayEl.style.display !== 'none';
  if (open) closeTutorial();
  else openTutorial();
}

// Auto-show on the very first visit; subsequent visits stay quiet. Closing the
// guide (any path) sets the seen flag, so this is a true once-ever prompt.
//
// On the very first visit we show a LANDING CARD instead of jumping straight
// into the tutorial: the pilot can choose "Free Flight" (dismiss → fly) or
// "Learn to Fly" (→ start the hover drill). The tutorial slide-show is still
// reachable via the Help menu at any time.
export function maybeShowFirstRun() {
  if (hasSeenTutorial()) return false;
  _showLandingCard(detectInputMode());
  return true;
}

// ---------------------------------------------------------------------------
// First-run landing card (shown once; two choices: free flight or training)
// ---------------------------------------------------------------------------

let _landingEl = null;

function _showLandingCard(inputMode = 'keyboard') {
  _injectLandingStyles();
  const el = document.createElement('div');
  el.id = 'landing-card-overlay';
  const isKeyboard = inputMode !== 'gamepad';
  const subText = isKeyboard
    ? 'No radio needed — keyboard controls work out of the box!'
    : 'Radio detected — how do you want to start?';
  const keyboardHint = isKeyboard
    ? `<div class="lc-keyboard-hint">
        <kbd class="lc-kbd">W/S</kbd> throttle &nbsp;·&nbsp;
        <kbd class="lc-kbd">Arrows</kbd> pitch/roll &nbsp;·&nbsp;
        <kbd class="lc-kbd">A/D</kbd> yaw &nbsp;·&nbsp;
        <kbd class="lc-kbd">Space</kbd> arm
      </div>`
    : '';
  el.innerHTML = `
    <div class="lc-card" role="dialog" aria-modal="true" aria-label="Welcome">
      <div class="lc-logo">FPV SIM</div>
      <div class="lc-heading">Welcome aboard</div>
      <div class="lc-sub">${subText}</div>
      ${keyboardHint}
      <div class="lc-choices">
        <button class="lc-btn lc-btn-learn" id="lc-learn">
          <span class="lc-btn-title">Learn to Fly</span>
          <span class="lc-btn-desc">Guided hover drill — the easiest start</span>
        </button>
        <button class="lc-btn lc-btn-free" id="lc-free">
          <span class="lc-btn-title">Free Flight</span>
          <span class="lc-btn-desc">Jump straight in (reopen guide from Help)</span>
        </button>
      </div>
    </div>
  `;

  el.querySelector('#lc-learn').addEventListener('click', () => {
    _closeLandingCard();
    markTutorialSeen();
    startTraining(0);
  });

  el.querySelector('#lc-free').addEventListener('click', () => {
    _closeLandingCard();
    markTutorialSeen();
  });

  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); _closeLandingCard(); markTutorialSeen(); }
  });

  const container = document.getElementById('ui-overlay') || document.body;
  container.appendChild(el);
  _landingEl = el;
}

function _closeLandingCard() {
  if (_landingEl && _landingEl.parentNode) {
    _landingEl.parentNode.removeChild(_landingEl);
  }
  _landingEl = null;
}

let _landingStylesInjected = false;
function _injectLandingStyles() {
  if (_landingStylesInjected) return;
  _landingStylesInjected = true;
  const style = document.createElement('style');
  style.id = 'landing-card-styles';
  style.textContent = `
    #landing-card-overlay {
      position: fixed; inset: 0; z-index: 210;
      display: flex; align-items: center; justify-content: center;
      background: rgba(4, 6, 16, 0.82);
      font-family: 'Courier New', monospace;
      pointer-events: auto;
    }
    #landing-card-overlay .lc-card {
      background: rgba(16, 16, 36, 0.97);
      border: 1px solid rgba(0, 255, 136, 0.35);
      border-radius: 12px;
      padding: 32px 28px 24px;
      width: min(440px, calc(100vw - 40px));
      text-align: center;
      box-shadow: 0 8px 48px rgba(0, 0, 0, 0.7);
    }
    #landing-card-overlay .lc-logo {
      color: #00ff88; font-size: 11px; font-weight: bold;
      letter-spacing: 0.4em; margin-bottom: 16px;
    }
    #landing-card-overlay .lc-heading {
      color: #e8f4ff; font-size: 24px; font-weight: bold; margin-bottom: 6px;
    }
    #landing-card-overlay .lc-sub {
      color: #7a9cc2; font-size: 13px; margin-bottom: 24px;
    }
    #landing-card-overlay .lc-choices {
      display: flex; flex-direction: column; gap: 12px;
    }
    #landing-card-overlay .lc-btn {
      display: flex; flex-direction: column; align-items: flex-start;
      padding: 14px 18px; border-radius: 8px; border: 1px solid;
      cursor: pointer; text-align: left; font-family: inherit;
      transition: filter 0.12s;
    }
    #landing-card-overlay .lc-btn:hover { filter: brightness(1.12); }
    #landing-card-overlay .lc-btn-learn {
      background: rgba(0, 255, 136, 0.12);
      border-color: rgba(0, 255, 136, 0.5);
    }
    #landing-card-overlay .lc-btn-free {
      background: rgba(255,255,255,0.04);
      border-color: rgba(255,255,255,0.12);
    }
    #landing-card-overlay .lc-btn-title {
      font-size: 15px; font-weight: bold; margin-bottom: 3px;
    }
    #landing-card-overlay .lc-btn-learn .lc-btn-title { color: #00ff88; }
    #landing-card-overlay .lc-btn-free .lc-btn-title { color: #cfe3ff; }
    #landing-card-overlay .lc-btn-desc {
      font-size: 11px; color: #7a9cc2;
    }
    #landing-card-overlay .lc-keyboard-hint {
      font-size: 11px; color: #6af09a; margin-bottom: 18px;
      background: rgba(0,255,136,0.07); border-radius: 6px;
      padding: 8px 12px; line-height: 1.9;
    }
    #landing-card-overlay .lc-kbd {
      display: inline-block; background: rgba(0,255,136,0.15);
      border: 1px solid rgba(0,255,136,0.35); border-bottom-width: 2px;
      border-radius: 3px; padding: 1px 5px; font-size: 10px;
      color: #00ff88; font-family: inherit;
    }
  `;
  document.head.appendChild(style);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const css = `
    #tutorial-overlay {
      position: fixed; inset: 0; z-index: 200;
      display: flex; align-items: center; justify-content: center;
      background: rgba(8, 8, 18, 0.72);
      pointer-events: auto;
      font-family: 'Courier New', monospace;
    }
    #tutorial-overlay .tut-card {
      position: relative;
      width: min(540px, calc(100vw - 40px));
      max-height: calc(100vh - 60px);
      overflow-y: auto;
      background: rgba(20, 20, 40, 0.97);
      border: 1px solid rgba(0, 255, 136, 0.4);
      border-radius: 10px;
      box-shadow: 0 8px 40px rgba(0, 0, 0, 0.6);
      padding: 22px 24px 16px;
      color: #cfe;
    }
    #tutorial-overlay .tut-close {
      position: absolute; top: 8px; right: 10px;
      background: none; border: none; color: #889;
      font-size: 22px; line-height: 1; cursor: pointer; padding: 2px 6px;
    }
    #tutorial-overlay .tut-close:hover { color: #00ff88; }
    #tutorial-overlay .tut-title {
      color: #00ff88; font-size: 18px; font-weight: bold; margin-bottom: 12px;
    }
    #tutorial-overlay .tut-para {
      font-size: 13px; line-height: 1.6; color: #cdd6e6; margin-bottom: 10px;
    }
    #tutorial-overlay .tut-keys {
      margin-top: 12px; padding-top: 10px;
      border-top: 1px solid rgba(255,255,255,0.08);
      display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px;
    }
    #tutorial-overlay .tut-keyrow { display: flex; align-items: center; gap: 8px; }
    #tutorial-overlay .tut-keydesc { font-size: 11px; color: #9aa7bd; }
    #tutorial-overlay .tut-key {
      display: inline-block; min-width: 18px; text-align: center;
      background: rgba(0, 255, 136, 0.12);
      border: 1px solid rgba(0, 255, 136, 0.35);
      border-bottom-width: 2px; border-radius: 4px;
      padding: 2px 7px; font-size: 11px; color: #00ff88; white-space: nowrap;
    }
    #tutorial-overlay .tut-foot {
      display: flex; align-items: center; justify-content: space-between;
      margin-top: 18px; gap: 12px;
    }
    #tutorial-overlay .tut-progress {
      display: flex; align-items: center; gap: 8px; flex: 1; justify-content: center;
    }
    #tutorial-overlay .tut-dots { display: flex; gap: 5px; }
    #tutorial-overlay .tut-dot {
      width: 7px; height: 7px; border-radius: 50%;
      background: rgba(255,255,255,0.2);
    }
    #tutorial-overlay .tut-dot-on { background: #00ff88; }
    #tutorial-overlay .tut-count { font-size: 10px; color: #778; min-width: 3.2em; text-align: right; }
    #tutorial-overlay .tut-nav { display: flex; gap: 8px; }
    #tutorial-overlay button.tut-skip,
    #tutorial-overlay button.tut-back,
    #tutorial-overlay button.tut-next {
      background: #22224a; color: #cfe;
      border: 1px solid #3a3a6a; border-radius: 5px;
      padding: 5px 14px; font: inherit; font-size: 12px; cursor: pointer;
    }
    #tutorial-overlay button.tut-next {
      background: rgba(0, 255, 136, 0.85); color: #04130b; font-weight: bold; border-color: transparent;
    }
    #tutorial-overlay button.tut-skip { color: #99a; }
    #tutorial-overlay button:hover { filter: brightness(1.12); }
    #tutorial-overlay button:disabled { opacity: 0.35; cursor: default; filter: none; }
  `;
  const style = document.createElement('style');
  style.id = 'tutorial-styles';
  style.textContent = css;
  document.head.appendChild(style);
}
