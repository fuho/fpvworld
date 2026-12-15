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
import { keyLabel } from './keyboard-bindings.js';
import { setFlightDialog, detectInputMode, getDetectedGamepadName } from './input.js';
import { isWindowOpen } from './window-chrome.js';

// Pure helpers live in tutorial-logic.js (no DOM, no Three.js). Imported for
// local use and re-exported so existing importers that go through tutorial.js
// keep working unchanged.
import {
  buildTutorialSteps, DEFAULT_TUTORIAL_KEYS,
  clampStep,
  stepProgress,
  hasSeenTutorial,
  markTutorialSeen,
} from './tutorial-logic.js';

export {
  buildTutorialSteps,
  clampStep,
  stepProgress,
  hasSeenTutorial,
  markTutorialSeen,
};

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
  steps = buildTutorialSteps({
    ...DEFAULT_TUTORIAL_KEYS, arm: keyLabel('toggleArm'), flightMode: keyLabel('cycleFlightMode'),
    airmode: keyLabel('toggleAirmode'), reset: keyLabel('reset'), camera: keyLabel('switchCamera'),
  });
  if (!overlayEl) overlayEl = buildOverlay();
  stepIndex = 0;
  overlayEl.style.display = 'flex';
  renderStep();
  setFlightDialog(overlayEl, true);
  overlayEl.querySelector('.tut-next').focus();
  // Capture phase so we intercept nav keys before input.js's window listener.
  window.addEventListener('keydown', onKeyNav, true);
}

export function closeTutorial() {
  if (overlayEl) overlayEl.style.display = 'none';
  setFlightDialog(overlayEl, false);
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
//
// Suppressed/deferred (without marking seen) when another modal (such as the
// Course Picker requested via ?courses=1) is already open or requested.
export function maybeShowFirstRun({ suppress = false } = {}) {
  if (suppress || hasSeenTutorial()) return false;
  if (isWindowOpen('course-picker-panel')) return false;
  try {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location?.search || '').has('courses')) {
      return false;
    }
  } catch { /* ignore */ }
  _showLandingCard(detectInputMode(), getDetectedGamepadName());
  return true;
}

export function closeLandingCard() {
  _closeLandingCard();
}

// ---------------------------------------------------------------------------
// First-run landing card (shown once; two choices: free flight or training)
// ---------------------------------------------------------------------------

let _landingEl = null;

function _showLandingCard(inputMode = 'keyboard', radioName = null) {
  _injectLandingStyles();
  const el = document.createElement('div');
  el.id = 'landing-card-overlay';
  const isKeyboard = inputMode !== 'gamepad';
  const subText = isKeyboard
    ? 'No radio needed — keyboard controls work out of the box!'
    : (radioName
      ? `Radio detected (${escapeHtml(radioName)}) — how do you want to start?`
      : 'Radio detected — how do you want to start?');
  const keyboardHint = isKeyboard
    ? `<div class="lc-keyboard-hint">
        <kbd class="lc-kbd">W/S</kbd> throttle &nbsp;·&nbsp;
        <kbd class="lc-kbd">Arrows</kbd> pitch/roll &nbsp;·&nbsp;
        <kbd class="lc-kbd">A/D</kbd> yaw &nbsp;·&nbsp;
        <kbd class="lc-kbd">${escapeHtml(keyLabel('toggleArm'))}</kbd> arm
      </div>`
    : `<div class="lc-keyboard-hint">
        Keyboard also works anytime:
        <kbd class="lc-kbd">W/S</kbd> throttle · <kbd class="lc-kbd">Arrows</kbd> pitch/roll · <kbd class="lc-kbd">${escapeHtml(keyLabel('toggleArm'))}</kbd> arm
      </div>`;
  el.innerHTML = `
    <div class="lc-card" role="dialog" aria-modal="true" aria-label="Welcome">
      <div class="lc-logo">FPV SIM</div>
      <div class="lc-heading">Welcome aboard</div>
      <div class="lc-sub">${subText}</div>
      ${keyboardHint}
      <div class="lc-choices">
        <button class="lc-btn lc-btn-learn" id="lc-learn">
          <span class="lc-btn-title">Learn to Fly</span>
          <span class="lc-btn-desc">${isKeyboard ? 'Angle mode · gentle keyboard controls' : 'Guided hover drill with your radio'}</span>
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
    startTraining(0, null, isKeyboard);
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
  setFlightDialog(el, true);
  const title = el.querySelector('.lc-heading');
  title.tabIndex = -1;
  title.focus();
}

function _closeLandingCard() {
  if (_landingEl && _landingEl.parentNode) {
    _landingEl.parentNode.removeChild(_landingEl);
  }
  setFlightDialog(_landingEl, false);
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
      background: rgba(7, 10, 15, 0.72);
      backdrop-filter: blur(6px);
      font-family: var(--ui-font-sans, system-ui, sans-serif);
      pointer-events: auto;
    }
    #landing-card-overlay .lc-card {
      background: rgba(16, 20, 28, 0.94);
      border: 1px solid rgba(148, 163, 184, 0.20);
      border-radius: 14px;
      padding: 32px 28px 26px;
      width: min(440px, calc(100vw - 40px));
      text-align: center;
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.58);
    }
    #landing-card-overlay .lc-logo {
      color: #5eead4; font-size: 11px; font-weight: 600;
      letter-spacing: 0.32em; margin-bottom: 14px;
    }
    #landing-card-overlay .lc-heading {
      color: #f1f5f9; font-size: 24px; font-weight: 700; margin-bottom: 6px; letter-spacing: -0.01em;
    }
    #landing-card-overlay .lc-sub {
      color: #94a3b8; font-size: 13px; margin-bottom: 24px;
    }
    #landing-card-overlay .lc-choices {
      display: flex; flex-direction: column; gap: 10px;
    }
    #landing-card-overlay .lc-btn {
      display: flex; flex-direction: column; align-items: flex-start;
      padding: 14px 18px; border-radius: 10px; border: 1px solid;
      cursor: pointer; text-align: left; font-family: inherit;
      transition: background 0.14s, border-color 0.14s;
    }
    #landing-card-overlay .lc-btn:hover { filter: brightness(1.10); }
    #landing-card-overlay .lc-btn-learn {
      background: rgba(94, 234, 212, 0.10);
      border-color: rgba(94, 234, 212, 0.36);
    }
    #landing-card-overlay .lc-btn-free {
      background: rgba(255, 255, 255, 0.035);
      border-color: rgba(148, 163, 184, 0.18);
    }
    #landing-card-overlay .lc-btn-title {
      font-size: 15px; font-weight: 600; margin-bottom: 3px;
    }
    #landing-card-overlay .lc-btn-learn .lc-btn-title { color: #5eead4; }
    #landing-card-overlay .lc-btn-free .lc-btn-title { color: #e2e8f0; }
    #landing-card-overlay .lc-btn-desc {
      font-size: 11.5px; color: #94a3b8;
    }
    #landing-card-overlay .lc-keyboard-hint {
      font-size: 11.5px; color: #cbd5e1; margin-bottom: 18px;
      background: rgba(94, 234, 212, 0.07); border: 1px solid rgba(94, 234, 212, 0.16);
      border-radius: 8px; padding: 8px 12px; line-height: 1.9;
    }
    #landing-card-overlay .lc-kbd {
      display: inline-block; background: rgba(30, 41, 59, 0.9);
      border: 1px solid rgba(148, 163, 184, 0.30); border-bottom-width: 2px;
      border-radius: 4px; padding: 1px 6px; font-size: 10.5px;
      color: #5eead4; font-family: var(--ui-font-mono, monospace);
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
      background: rgba(7, 10, 15, 0.68);
      backdrop-filter: blur(4px);
      pointer-events: auto;
      font-family: var(--ui-font-sans, system-ui, sans-serif);
    }
    #tutorial-overlay .tut-card {
      position: relative;
      width: min(540px, calc(100vw - 40px));
      max-height: calc(100vh - 60px);
      overflow-y: auto;
      background: rgba(16, 20, 28, 0.96);
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 12px;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.58);
      padding: 22px 24px 18px;
      color: #e2e8f0;
    }
    #tutorial-overlay .tut-close {
      position: absolute; top: 10px; right: 12px;
      background: none; border: none; color: #94a3b8;
      font-size: 22px; line-height: 1; cursor: pointer; padding: 2px 6px;
    }
    #tutorial-overlay .tut-close:hover { color: #e2e8f0; }
    #tutorial-overlay .tut-title {
      color: #5eead4; font-size: 18px; font-weight: 600; margin-bottom: 12px;
    }
    #tutorial-overlay .tut-para {
      font-size: 13px; line-height: 1.65; color: #cbd5e1; margin-bottom: 10px;
    }
    #tutorial-overlay .tut-keys {
      margin-top: 12px; padding-top: 10px;
      border-top: 1px solid rgba(148, 163, 184, 0.16);
      display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px;
    }
    #tutorial-overlay .tut-keyrow { display: flex; align-items: center; gap: 8px; }
    #tutorial-overlay .tut-keydesc { font-size: 11.5px; color: #94a3b8; }
    #tutorial-overlay .tut-key {
      display: inline-block; min-width: 18px; text-align: center;
      background: rgba(30, 41, 59, 0.9);
      border: 1px solid rgba(148, 163, 184, 0.28);
      border-bottom-width: 2px; border-radius: 4px;
      padding: 2px 7px; font-size: 11px; color: #5eead4; white-space: nowrap;
      font-family: var(--ui-font-mono, monospace);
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
      background: rgba(148, 163, 184, 0.25);
    }
    #tutorial-overlay .tut-dot-on { background: #5eead4; }
    #tutorial-overlay .tut-count { font-size: 10.5px; color: #64748b; min-width: 3.2em; text-align: right; }
    #tutorial-overlay .tut-nav { display: flex; gap: 8px; }
    #tutorial-overlay button.tut-skip,
    #tutorial-overlay button.tut-back,
    #tutorial-overlay button.tut-next {
      background: rgba(30, 41, 59, 0.9); color: #e2e8f0;
      border: 1px solid rgba(148, 163, 184, 0.24); border-radius: 6px;
      padding: 6px 14px; font: inherit; font-size: 12px; font-weight: 500; cursor: pointer;
    }
    #tutorial-overlay button.tut-next {
      background: #5eead4; color: #0b131e; font-weight: 600; border-color: transparent;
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
