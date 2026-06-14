// Calibration Wizard: a stepped DOM overlay that guides users through mapping
// gamepad axes and buttons to flight controls (throttle, yaw, pitch, roll, arm).
//
// The wizard:
// 1. Receives a ControllerMapping + a getGamepad() callback (decoupled from input.js)
// 2. Walks the user through 5 steps: throttle, yaw, pitch, roll, arm_button
// 3. For each axis step, displays live bars and auto-detects the axis with
//    the highest variance over a 2-second detection window
// 4. For the button step, waits for a button press and assigns it to 'arm'
// 5. Persists each assignment via ControllerMapping.setAxisRole/setButtonRole
//
// Pure helper (DOM-free):
//   detectPeakAxis(samples) — finds the axis index with the highest variance
//
// API:
//   openCalibrationWizard(mapping, getGamepad)
//   closeCalibrationWizard()
//   isCalibrationWizardOpen()

const WIZARD_STEPS = ['throttle', 'yaw', 'pitch', 'roll', 'arm_button'];
const DETECTION_WINDOW_MS = 2000;
// Axis must show variance above this threshold to be auto-detected (ignores
// small jitter from uncalibrated sticks at rest).
const MIN_VARIANCE = 0.01;

// ---- pure helpers -----------------------------------------------------------

// Compute variance of an array of numbers.
function variance(arr) {
  if (arr.length < 2) return 0;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  return arr.reduce((s, v) => s + (v - mean) ** 2, 0) / arr.length;
}

// Given an array of {axisValues: number[]} snapshots, return the index of the
// axis with the highest variance, or -1 if no axis moved enough to register.
export function detectPeakAxis(samples) {
  if (!samples || samples.length < 2) return -1;
  const axisCount = samples[0].axisValues.length;
  let peakIdx = -1;
  let peakVar = MIN_VARIANCE; // must beat this to be selected
  for (let i = 0; i < axisCount; i++) {
    const vals = samples.map(s => s.axisValues[i]);
    const v = variance(vals);
    if (v > peakVar) { peakVar = v; peakIdx = i; }
  }
  return peakIdx;
}

// ---- module state -----------------------------------------------------------

let wizardEl = null;
let stepIndex = 0;
let currentMapping = null;
let getGamepadFn = null;
let rafId = null;
let samples = [];           // {axisValues} or {btns} depending on step
let prevButtonStates = [];  // last-frame button pressed[] for edge detection
let stepStartMs = 0;
let detectedOk = false;     // true once the axis/button has been found

// ---- DOM helpers ------------------------------------------------------------

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function valueToColor(val) {
  const t = (val + 1) / 2;
  const u = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
  const [r, g, b] = t < 0.5
    ? [0, Math.round(255 * u), Math.round(255 * (1 - u))]
    : [Math.round(255 * u), Math.round(255 * (1 - u)), 0];
  return `rgb(${r},${g},${b})`;
}

let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const css = `
    #calibration-wizard {
      position: fixed; inset: 0; z-index: 210;
      display: flex; align-items: center; justify-content: center;
      background: rgba(8, 8, 18, 0.78);
      pointer-events: auto;
      font-family: 'Courier New', monospace;
    }
    #calibration-wizard .cal-card {
      position: relative;
      width: min(500px, calc(100vw - 40px));
      max-height: calc(100vh - 60px);
      overflow-y: auto;
      background: rgba(20, 20, 40, 0.97);
      border: 1px solid rgba(0, 255, 136, 0.4);
      border-radius: 10px;
      box-shadow: 0 8px 40px rgba(0,0,0,0.6);
      padding: 22px 24px 16px;
      color: #cfe;
    }
    #calibration-wizard .cal-close {
      position: absolute; top: 8px; right: 10px;
      background: none; border: none; color: #889;
      font-size: 22px; line-height: 1; cursor: pointer; padding: 2px 6px;
    }
    #calibration-wizard .cal-close:hover { color: #00ff88; }
    #calibration-wizard .cal-title {
      color: #00ff88; font-size: 18px; font-weight: bold; margin-bottom: 6px;
    }
    #calibration-wizard .cal-sub {
      font-size: 11px; color: #667; margin-bottom: 14px;
    }
    #calibration-wizard .cal-para {
      font-size: 13px; line-height: 1.6; color: #cdd6e6; margin-bottom: 10px;
    }
    #calibration-wizard .cal-axes { margin: 12px 0; display: flex; flex-direction: column; gap: 6px; }
    #calibration-wizard .cal-axis-row { display: flex; align-items: center; gap: 8px; }
    #calibration-wizard .cal-axis-lbl { min-width: 50px; font-size: 11px; color: #99a; text-align: right; }
    #calibration-wizard .cal-bar-wrap {
      flex: 1; height: 18px; background: rgba(0,0,0,0.3);
      border: 1px solid rgba(255,255,255,0.08); border-radius: 3px; overflow: hidden;
    }
    #calibration-wizard .cal-bar { height: 100%; width: 50%; }
    #calibration-wizard .cal-btns { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
    #calibration-wizard .cal-btn-chip {
      min-width: 36px; height: 28px; display: flex; align-items: center; justify-content: center;
      background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.1);
      border-radius: 4px; font-size: 10px; color: #888;
    }
    #calibration-wizard .cal-btn-chip.pressed {
      background: rgba(0,255,136,0.7); border-color: #00ff88; color: #040; font-weight: bold;
    }
    #calibration-wizard .cal-status {
      font-size: 12px; color: #88ff00; font-weight: bold; margin: 10px 0 4px;
      min-height: 1.5em;
    }
    #calibration-wizard .cal-foot {
      display: flex; align-items: center; justify-content: space-between;
      margin-top: 18px; gap: 12px;
    }
    #calibration-wizard .cal-prog { font-size: 10px; color: #778; }
    #calibration-wizard button.cal-skip,
    #calibration-wizard button.cal-next {
      background: #22224a; color: #cfe;
      border: 1px solid #3a3a6a; border-radius: 5px;
      padding: 5px 14px; font: inherit; font-size: 12px; cursor: pointer;
    }
    #calibration-wizard button.cal-next {
      background: rgba(0,255,136,0.85); color: #04130b; font-weight: bold; border-color: transparent;
    }
    #calibration-wizard button.cal-skip { color: #99a; }
    #calibration-wizard button:hover { filter: brightness(1.12); }
    #calibration-wizard button:disabled { opacity: 0.35; cursor: default; filter: none; }
  `;
  const style = document.createElement('style');
  style.id = 'calibration-wizard-styles';
  style.textContent = css;
  document.head.appendChild(style);
}

function buildOverlay() {
  injectStyles();
  const el = document.createElement('div');
  el.id = 'calibration-wizard';
  el.innerHTML = `
    <div class="cal-card" role="dialog" aria-modal="true" aria-label="Controller Calibration">
      <button class="cal-close" title="Cancel (Esc)" aria-label="Close">×</button>
      <div class="cal-body"></div>
      <div class="cal-foot">
        <button class="cal-skip">Skip</button>
        <span class="cal-prog"></span>
        <button class="cal-next">Next ▸</button>
      </div>
    </div>
  `;
  el.querySelector('.cal-close').addEventListener('click', closeCalibrationWizard);
  el.querySelector('.cal-skip').addEventListener('click', () => advance(true));
  el.querySelector('.cal-next').addEventListener('click', () => advance(false));
  el.addEventListener('click', (e) => { if (e.target === el) closeCalibrationWizard(); });
  const host = document.getElementById('ui-overlay') || document.body;
  host.appendChild(el);
  return el;
}

// ---- rendering --------------------------------------------------------------

function renderBody() {
  if (!wizardEl) return;
  const body = wizardEl.querySelector('.cal-body');
  const prog = wizardEl.querySelector('.cal-prog');
  const nextBtn = wizardEl.querySelector('.cal-next');

  const isComplete = stepIndex >= WIZARD_STEPS.length;
  prog.textContent = isComplete ? 'Done' : `${stepIndex + 1} / ${WIZARD_STEPS.length}`;
  nextBtn.textContent = isComplete ? 'Done' : (detectedOk ? 'Next ▸' : 'Next ▸');
  nextBtn.disabled = !isComplete && !detectedOk;

  if (isComplete) {
    body.innerHTML = `
      <div class="cal-title">Calibration complete</div>
      <p class="cal-para">All axes and the arm button are mapped. Settings are saved — go fly!</p>
    `;
    return;
  }

  const step = WIZARD_STEPS[stepIndex];
  const gp = getGamepadFn();

  if (!gp) {
    body.innerHTML = `
      <div class="cal-title">No gamepad detected</div>
      <p class="cal-para">Connect a gamepad and try again.</p>
    `;
    return;
  }

  if (step === 'arm_button') {
    const btnsHtml = Array.from({ length: gp.buttons.length }, (_, i) => {
      const on = gp.buttons[i] && gp.buttons[i].pressed;
      return `<div class="cal-btn-chip${on ? ' pressed' : ''}">B${i}</div>`;
    }).join('');
    body.innerHTML = `
      <div class="cal-title">Map arm button</div>
      <div class="cal-sub">Step ${stepIndex + 1} of ${WIZARD_STEPS.length}</div>
      <p class="cal-para">Press the button on your TX that you want to use to <strong>arm</strong>.</p>
      <div class="cal-btns">${btnsHtml}</div>
      <div class="cal-status" id="cal-status">Waiting for button press…</div>
    `;
  } else {
    const axesHtml = Array.from({ length: gp.axes.length }, (_, i) => {
      const val = gp.axes[i] || 0;
      const pct = ((val + 1) / 2) * 100;
      return `
        <div class="cal-axis-row">
          <div class="cal-axis-lbl">Axis ${i}</div>
          <div class="cal-bar-wrap">
            <div class="cal-bar" id="cal-bar-${i}" style="width:${pct}%;background:${valueToColor(val)};"></div>
          </div>
        </div>
      `;
    }).join('');
    body.innerHTML = `
      <div class="cal-title">Map ${escapeHtml(step)}</div>
      <div class="cal-sub">Step ${stepIndex + 1} of ${WIZARD_STEPS.length}</div>
      <p class="cal-para">Wiggle the <strong>${escapeHtml(step)}</strong> stick — hold it to an extreme and back to center.</p>
      <div class="cal-axes">${axesHtml}</div>
      <div class="cal-status" id="cal-status">Listening…</div>
    `;
  }
}

// ---- RAF loop ---------------------------------------------------------------

function rafLoop() {
  if (!wizardEl || wizardEl.style.display === 'none') return;
  const gp = getGamepadFn();

  if (!gp) {
    renderBody();
    rafId = requestAnimationFrame(rafLoop);
    return;
  }

  const step = WIZARD_STEPS[stepIndex];
  const now = performance.now();
  const elapsed = now - stepStartMs;
  const statusEl = wizardEl.querySelector('#cal-status');

  if (step === 'arm_button') {
    // Update button chips
    const chips = wizardEl.querySelectorAll('.cal-btn-chip');
    chips.forEach((chip, i) => {
      const on = gp.buttons[i] && gp.buttons[i].pressed;
      chip.classList.toggle('pressed', !!on);
    });
    // Detect button edge
    if (!detectedOk) {
      for (let i = 0; i < gp.buttons.length; i++) {
        const cur = gp.buttons[i] && gp.buttons[i].pressed;
        const prev = prevButtonStates[i] || false;
        if (cur && !prev) {
          currentMapping.setButtonRole(i, 'arm');
          detectedOk = true;
          if (statusEl) statusEl.textContent = `Detected: Button ${i} → arm ✓`;
          wizardEl.querySelector('.cal-next').disabled = false;
        }
        prevButtonStates[i] = cur;
      }
    }
  } else {
    // Update axis bars
    for (let i = 0; i < gp.axes.length; i++) {
      const bar = wizardEl.querySelector(`#cal-bar-${i}`);
      if (!bar) continue;
      const val = gp.axes[i] || 0;
      const pct = ((val + 1) / 2) * 100;
      bar.style.width = `${pct}%`;
      bar.style.background = valueToColor(val);
    }
    // Collect samples
    if (!detectedOk) {
      samples.push({ axisValues: Array.from(gp.axes).map(v => v || 0) });
      if (elapsed >= DETECTION_WINDOW_MS) {
        const peak = detectPeakAxis(samples);
        if (peak !== -1) {
          currentMapping.setAxisRole(peak, step);
          detectedOk = true;
          if (statusEl) statusEl.textContent = `Detected: Axis ${peak} → ${step} ✓`;
          wizardEl.querySelector('.cal-next').disabled = false;
        } else {
          // Reset window and try again
          samples = [];
          stepStartMs = now;
          if (statusEl) statusEl.textContent = 'No clear movement — keep trying…';
        }
      } else {
        const pct = Math.min(100, Math.round((elapsed / DETECTION_WINDOW_MS) * 100));
        if (statusEl) statusEl.textContent = `Listening… ${pct}%`;
      }
    }
  }

  rafId = requestAnimationFrame(rafLoop);
}

// ---- step control -----------------------------------------------------------

function startStep() {
  samples = [];
  prevButtonStates = [];
  detectedOk = false;
  stepStartMs = performance.now();
  renderBody();
  if (!rafId) rafId = requestAnimationFrame(rafLoop);
}

function advance(skip) {
  if (stepIndex < WIZARD_STEPS.length && !skip && !detectedOk) return;
  stepIndex++;
  if (stepIndex >= WIZARD_STEPS.length) {
    // Show done screen
    renderBody();
    wizardEl.querySelector('.cal-next').disabled = false;
    wizardEl.querySelector('.cal-next').textContent = 'Done';
    wizardEl.querySelector('.cal-next').onclick = closeCalibrationWizard;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    return;
  }
  startStep();
}

function onKeyNav(e) {
  if (e.key === 'Escape') { e.stopPropagation(); closeCalibrationWizard(); }
}

// ---- public API -------------------------------------------------------------

export function openCalibrationWizard(mapping, getGamepad) {
  if (!mapping || typeof getGamepad !== 'function') return;
  currentMapping = mapping;
  getGamepadFn = getGamepad;
  stepIndex = 0;
  if (!wizardEl) wizardEl = buildOverlay();
  wizardEl.style.display = 'flex';
  // Reset the Done button in case it was re-wired
  const nextBtn = wizardEl.querySelector('.cal-next');
  nextBtn.onclick = () => advance(false);
  startStep();
  window.addEventListener('keydown', onKeyNav, true);
}

export function closeCalibrationWizard() {
  if (wizardEl) wizardEl.style.display = 'none';
  if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  window.removeEventListener('keydown', onKeyNav, true);
  currentMapping = null;
  getGamepadFn = null;
}

export function isCalibrationWizardOpen() {
  return !!(wizardEl && wizardEl.style.display !== 'none');
}
