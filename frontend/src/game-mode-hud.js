// Minimal, non-overwhelming Game Mode HUD chrome:
// - Top-left compact pill bar (Menu / Venue·Quad / Courses / Controller / OSD)
// - Bottom-center quick-hints strip (Arm, Quads 1–9, Courses E, Maps Esc, Camera C, Reset R)
// - Short live 3-step First-Flight Quick Guide that checks off Arm → Takeoff
//   and fades away cleanly after first flight or dismiss.

import { keyLabel } from './keyboard-bindings.js';
import { isGameMode } from './ui-mode.js';

const GUIDE_DONE_KEY = 'fpvsim_gm_guide_done_v1';
const HINTS_COLLAPSED_KEY = 'fpvsim_gm_hints_collapsed_v1';

const VENUE_NAMES = {
  island: 'Island',
  bando: 'Bando',
  canyon: 'Canyon',
  alder: 'Alder Valley',
};

let _root = null;
let _els = null;
let _callbacks = null;
let _guideDismissed = false;
let _hintsCollapsed = false;
let _stepArmedDone = false;
let _stepTakeoffDone = false;
let _fadeTimer = null;
let _lastKey = '';

function readFlag(key) {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1'; }
  catch { return false; }
}

function writeFlag(key, on) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch { /* ignore */ }
}

function dismissGuide(persist = true) {
  _guideDismissed = true;
  if (persist) writeFlag(GUIDE_DONE_KEY, true);
  if (_els?.guide) {
    _els.guide.hidden = true;
    _els.guide.classList.remove('fading');
  }
  if (_fadeTimer) { clearTimeout(_fadeTimer); _fadeTimer = null; }
}

export function showGameQuickGuide() {
  _guideDismissed = false;
  _stepArmedDone = false;
  _stepTakeoffDone = false;
  writeFlag(GUIDE_DONE_KEY, false);
  if (_els?.guide) {
    _els.guide.classList.remove('fading');
    _els.guide.hidden = false;
  }
}

export function initGameModeHud(callbacks = {}) {
  _callbacks = callbacks;
  if (typeof document === 'undefined' || !document.body) return;
  if (document.getElementById('game-mode-chrome')) return;

  _guideDismissed = readFlag(GUIDE_DONE_KEY);
  _hintsCollapsed = readFlag(HINTS_COLLAPSED_KEY);

  const root = document.createElement('div');
  root.id = 'game-mode-chrome';
  root.innerHTML = `
    <div id="gm-top-bar" role="toolbar" aria-label="Quick flight actions">
      <button type="button" class="gm-pill gm-primary" id="gm-menu-btn" title="Maps, drones, modes & Advanced mode (Esc)">
        Menu <kbd>Esc</kbd>
      </button>
      <button type="button" class="gm-pill" id="gm-status-pill" title="Switch flying site or drone">
        <span class="gm-dot" id="gm-arm-dot"></span>
        <span id="gm-venue-label">Island</span>
        <span class="gm-sep">·</span>
        <span id="gm-drone-label">5&quot; Freestyle</span>
      </button>
      <button type="button" class="gm-pill" id="gm-courses-btn" title="Open race courses & time trials (E)">
        Courses <kbd>E</kbd>
      </button>
      <button type="button" class="gm-pill" id="gm-truck-btn" title="Drive FPV overland pickup truck & launch off tailgate (Tab)">
        Drive Truck <kbd>Tab</kbd>
      </button>
      <button type="button" class="gm-pill" id="gm-recall" title="Bring truck to drone (Shift + Tab)">Bring truck to drone</button>
      <button type="button" class="gm-pill" id="gm-controller-btn" title="Interactive controller setup & visual diagram">
        Controller
      </button>
      <button type="button" class="gm-pill" id="gm-osd-btn" title="Toggle goggles OSD (Z)" aria-pressed="true">
        OSD
      </button>
    </div>

    <aside id="gm-quick-guide" aria-label="Quick start guide" ${_guideDismissed ? 'hidden' : ''}>
      <div class="gm-guide-head">
        <span class="gm-guide-title">Quick Flight Start</span>
        <button type="button" class="gm-guide-close" id="gm-guide-close" aria-label="Dismiss guide">×</button>
      </div>
      <ol class="gm-guide-steps">
        <li class="gm-guide-step" id="gm-step-arm">
          <span class="gm-step-check" aria-hidden="true">✓</span>
          <span id="gm-step-arm-text">Press <kbd>Space</kbd> (or flip your Arm switch) to spin props</span>
        </li>
        <li class="gm-guide-step" id="gm-step-lift">
          <span class="gm-step-check" aria-hidden="true">✓</span>
          <span id="gm-step-lift-text">Raise throttle (<kbd>W</kbd> or left stick up) to lift off</span>
        </li>
        <li class="gm-guide-step" id="gm-step-explore">
          <span class="gm-step-check" aria-hidden="true">✓</span>
          <span>Switch drones <kbd>1–9</kbd>, race <kbd>E</kbd>, or switch maps <kbd>Esc</kbd></span>
        </li>
      </ol>
      <div class="gm-guide-actions">
        <button type="button" class="gm-guide-btn" id="gm-guide-controller">Controller setup</button>
        <button type="button" class="gm-guide-btn" id="gm-guide-learn">Hover lesson</button>
      </div>
    </aside>

    <div id="gm-hint-strip" class="${_hintsCollapsed ? 'collapsed' : ''}" aria-label="Flight shortcuts">
      <span class="gm-hint-item gm-hint-arm" id="gm-hint-arm"><kbd id="gm-arm-key">Space</kbd> <span id="gm-arm-word">Arm</span></span>
      <span class="gm-hint-item"><kbd>1–9</kbd> Drones</span>
      <span class="gm-hint-item"><kbd>E</kbd> Courses</span>
      <span class="gm-hint-item"><kbd>Tab</kbd> Truck</span>
      <span class="gm-hint-item"><kbd>Esc</kbd> Maps &amp; Mode</span>
      <span class="gm-hint-item"><kbd id="gm-cam-key">V</kbd> Camera</span>
      <span class="gm-hint-item"><kbd>R</kbd> Reset</span>
      <button type="button" id="gm-hint-toggle" title="Hide or show control hints" aria-label="Toggle control hints">${_hintsCollapsed ? '?' : '×'}</button>
    </div>
  `;

  document.body.appendChild(root);
  _root = root;
  _els = {
    menuBtn: root.querySelector('#gm-menu-btn'),
    statusPill: root.querySelector('#gm-status-pill'),
    armDot: root.querySelector('#gm-arm-dot'),
    venueLabel: root.querySelector('#gm-venue-label'),
    droneLabel: root.querySelector('#gm-drone-label'),
    coursesBtn: root.querySelector('#gm-courses-btn'),
    recallBtn:root.querySelector('#gm-recall'),
    truckBtn: root.querySelector('#gm-truck-btn'),
    controllerBtn: root.querySelector('#gm-controller-btn'),
    osdBtn: root.querySelector('#gm-osd-btn'),
    guide: root.querySelector('#gm-quick-guide'),
    guideClose: root.querySelector('#gm-guide-close'),
    stepArm: root.querySelector('#gm-step-arm'),
    stepArmText: root.querySelector('#gm-step-arm-text'),
    stepLift: root.querySelector('#gm-step-lift'),
    stepLiftText: root.querySelector('#gm-step-lift-text'),
    guideController: root.querySelector('#gm-guide-controller'),
    guideLearn: root.querySelector('#gm-guide-learn'),
    hintStrip: root.querySelector('#gm-hint-strip'),
    hintArm: root.querySelector('#gm-hint-arm'),
    armKey: root.querySelector('#gm-arm-key'),
    armWord: root.querySelector('#gm-arm-word'),
    camKey: root.querySelector('#gm-cam-key'),
    hintToggle: root.querySelector('#gm-hint-toggle'),
    hintItems: Array.from(root.querySelectorAll('#gm-hint-strip .gm-hint-item')),
  };

  function applyHintCollapse() {
    _els.hintStrip.classList.toggle('collapsed', _hintsCollapsed);
    for (const item of _els.hintItems) item.style.display = _hintsCollapsed ? 'none' : '';
    _els.hintToggle.textContent = _hintsCollapsed ? '? Hints' : '×';
  }
  applyHintCollapse();

  const wireBtn = (btn, fn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      btn.blur();
      fn?.();
    });
  };

  wireBtn(_els.menuBtn, () => _callbacks?.openMenu?.());
  wireBtn(_els.statusPill, () => _callbacks?.openMenu?.());
  wireBtn(_els.coursesBtn, () => _callbacks?.openCourses?.());
  wireBtn(_els.recallBtn,()=>_callbacks?.recallTruck?.());
  wireBtn(_els.truckBtn, () => _callbacks?.toggleTruck?.());
  wireBtn(_els.controllerBtn, () => _callbacks?.openController?.());
  wireBtn(_els.osdBtn, () => _callbacks?.toggleOsd?.());
  wireBtn(_els.guideClose, () => dismissGuide(true));
  wireBtn(_els.guideController, () => _callbacks?.openController?.());
  wireBtn(_els.guideLearn, () => { dismissGuide(true); _callbacks?.startHoverLesson?.(); });
  wireBtn(_els.hintToggle, () => {
    _hintsCollapsed = !_hintsCollapsed;
    writeFlag(HINTS_COLLAPSED_KEY, _hintsCollapsed);
    applyHintCollapse();
  });
}

export function updateGameModeHud({
  venue = 'island',
  droneName = '',
  armed = false,
  altitudeM = 0,
  gamepadName = '',
  osdEnabled = true,
  trainingActive = false,
} = {}) {
  if (!_els || !isGameMode()) return;

  const armKey = keyLabel('toggleArm') || 'Space';
  const camKey = keyLabel('switchCamera') || 'V';
  const stateKey = `${venue}|${droneName}|${armed}|${!!gamepadName}|${osdEnabled}|${trainingActive}|${armKey}|${camKey}`;
  if (stateKey !== _lastKey) {
    _lastKey = stateKey;
    if (_els.camKey) _els.camKey.textContent = camKey;
    _els.venueLabel.textContent = VENUE_NAMES[venue] || venue;
    _els.droneLabel.textContent = droneName || 'Quad';
    _els.armDot.classList.toggle('armed', armed);
    _els.osdBtn.classList.toggle('gm-active', !!osdEnabled);
    _els.osdBtn.setAttribute('aria-pressed', String(!!osdEnabled));
    _els.hintArm.classList.toggle('is-armed', armed);
    _els.armKey.textContent = gamepadName ? 'Switch' : armKey;
    _els.armWord.textContent = armed ? 'Armed' : 'Arm';
    _els.controllerBtn.textContent = gamepadName ? 'Controller ✓' : 'Controller';

    if (!_guideDismissed) {
      _els.guide.hidden = !!trainingActive;
      if (gamepadName) {
        _els.stepArmText.innerHTML = 'Flip your controller <strong>Arm</strong> switch (or press <kbd>' + armKey + '</kbd>)';
        _els.stepLiftText.innerHTML = 'Raise the <strong>left stick</strong> gently to lift off';
      } else {
        _els.stepArmText.innerHTML = 'Press <kbd>' + armKey + '</kbd> to arm and spin props';
        _els.stepLiftText.innerHTML = 'Tap <kbd>W</kbd> to raise throttle, arrows to pitch/roll';
      }
    }
  }

  // Live first-flight checklist progression
  if (!_guideDismissed && !_els.guide.hidden) {
    if (armed && !_stepArmedDone) {
      _stepArmedDone = true;
      _els.stepArm.classList.add('done');
    }
    if (armed && altitudeM >= 1.0 && !_stepTakeoffDone) {
      _stepTakeoffDone = true;
      _els.stepLift.classList.add('done');
      if (!_fadeTimer) {
        _fadeTimer = setTimeout(() => {
          _els?.guide?.classList.add('fading');
          setTimeout(() => dismissGuide(true), 350);
        }, 4200);
      }
    }
  }
}
