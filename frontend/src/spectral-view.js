// spectral-view.js — In-app PSD (Power Spectral Density) panel for gyro / D-term.
//
// Opened via toggleSpectralView({ getFrames }). Shows a filled spectrum plot
// for the selected axis and signal type (GYRO or D-TERM), with a noise floor
// reference line at 100 Hz, peak-bin marker, and summary stats.
//
// Follows the same ensurePanel / render / wire pattern as blackbox-viewer.js.

import { psd, zeroPadToPow2 } from './fft.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

// ---------------------------------------------------------------------------
// Layout constants
// ---------------------------------------------------------------------------
const CANVAS_W = 360;
const CANVAS_H = 280;
const PAD_L = 44;  // room for Y labels
const PAD_R = 10;
const PAD_T = 12;
const PAD_B = 32;  // room for X labels

const PLOT_W = CANVAS_W - PAD_L - PAD_R;
const PLOT_H = CANVAS_H - PAD_T - PAD_B;

const MAX_DISPLAY_HZ = 500;
const NOISE_FLOOR_HZ = 100;

const AXIS_COLORS = {
  0: '#ff5d5d', // ROLL
  1: '#5dff9e', // PITCH
  2: '#5db8ff', // YAW
};

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------
let panelEl = null;
let canvasEl = null;
let canvasCtx = null;
let visible = false;
let getFramesFn = null;

let axisIdx = 0;       // 0=ROLL, 1=PITCH, 2=YAW
let signalKey = 'GYRO'; // 'GYRO' | 'D-TERM'

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Toggle the spectral-view panel open or closed. */
export function toggleSpectralView(ctxArg) {
  if (ctxArg && ctxArg.getFrames) getFramesFn = ctxArg.getFrames;

  ensurePanel();

  if (visible) {
    visible = false;
    closeWindow('spectral-view');
  } else {
    visible = true;
    render();
    openWindow('spectral-view');
  }
}

/** Returns true when the panel is currently shown. */
export function isSpectralViewVisible() {
  return visible;
}

// ---------------------------------------------------------------------------
// Panel lifecycle
// ---------------------------------------------------------------------------

function ensurePanel() {
  if (panelEl) return;

  panelEl = document.createElement('div');
  panelEl.id = 'spectral-view';

  registerWindow(panelEl, {
    id: 'spectral-view',
    title: 'Spectral Analysis',
    defaultSize: { width: 400, height: 520 },
    persistOpen: true,
    onClose() { visible = false; },
  });

  const stack = document.getElementById('right-stack');
  if (stack) stack.appendChild(panelEl);
  else document.body.appendChild(panelEl);
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

function render() {
  // getFramesFn is `() => sim.get_blackbox_frames(...)`, which can throw if the
  // wasm sim isn't ready yet (e.g. during boot-restore). Degrade to an empty
  // session instead of crashing the render — mirrors step-response-view.js.
  let frames = [];
  try {
    if (getFramesFn) frames = getFramesFn() || [];
  } catch (e) {
    console.error('SpectralView: getFrames failed:', e);
    frames = [];
  }
  const hasFrames = frames && frames.length > 0;

  panelEl.innerHTML = `
    <div class="sv-header">Spectral Analysis (Gyro / D-term)</div>

    <div class="sv-tabs sv-axis-tabs">
      <button class="sv-tab${axisIdx === 0 ? ' active' : ''}" data-axis="0">ROLL</button>
      <button class="sv-tab${axisIdx === 1 ? ' active' : ''}" data-axis="1">PITCH</button>
      <button class="sv-tab${axisIdx === 2 ? ' active' : ''}" data-axis="2">YAW</button>
    </div>

    <div class="sv-tabs sv-signal-tabs">
      <button class="sv-tab${signalKey === 'GYRO' ? ' active' : ''}" data-signal="GYRO">GYRO</button>
      <button class="sv-tab${signalKey === 'D-TERM' ? ' active' : ''}" data-signal="D-TERM">D-TERM</button>
    </div>

    <canvas id="sv-canvas" width="${CANVAS_W}" height="${CANVAS_H}"
      style="display:block;width:${CANVAS_W}px;height:${CANVAS_H}px;"></canvas>

    <div class="sv-stats" id="sv-stats">&nbsp;</div>

    ${hasFrames ? '' : '<div class="sv-no-session">No session — record a flight first.</div>'}
  `;

  // --- DPR-scale the canvas ------------------------------------------------
  canvasEl = panelEl.querySelector('#sv-canvas');
  const dpr = window.devicePixelRatio || 1;
  canvasEl.width = CANVAS_W * dpr;
  canvasEl.height = CANVAS_H * dpr;
  canvasEl.style.width = CANVAS_W + 'px';
  canvasEl.style.height = CANVAS_H + 'px';
  canvasCtx = canvasEl.getContext('2d');
  canvasCtx.scale(dpr, dpr);

  if (hasFrames) {
    drawSpectrum(frames);
  } else {
    // blank canvas
    canvasCtx.fillStyle = 'rgba(0,0,0,0.35)';
    canvasCtx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }

  wire();
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

function wire() {
  panelEl.querySelectorAll('.sv-axis-tabs .sv-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      axisIdx = parseInt(btn.dataset.axis, 10);
      render();
    });
  });

  panelEl.querySelectorAll('.sv-signal-tabs .sv-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      signalKey = btn.dataset.signal;
      render();
    });
  });
}

// ---------------------------------------------------------------------------
// PSD computation
// ---------------------------------------------------------------------------

function computePSD(frames) {
  // Derive sample rate from the first two frames.
  let sampleRateHz = 1000;
  if (frames.length >= 2) {
    const dt = frames[1].time_s - frames[0].time_s;
    if (dt > 0) sampleRateHz = 1 / dt;
  }

  // Extract signal.
  const raw = frames.map(f =>
    signalKey === 'GYRO' ? f.gyro[axisIdx] : f.axis_d[axisIdx]
  );

  const padded = zeroPadToPow2(raw);
  const { freqs, power } = psd(padded, sampleRateHz);

  // Limit to MAX_DISPLAY_HZ or Nyquist, whichever is lower.
  const nyquist = sampleRateHz / 2;
  const maxHz = Math.min(MAX_DISPLAY_HZ, nyquist);
  const cutIdx = freqs.findIndex(f => f > maxHz);
  const displayCount = cutIdx === -1 ? freqs.length : cutIdx;

  return {
    freqs: freqs.slice(0, displayCount),
    power: power.slice(0, displayCount),
    maxHz,
    sampleRateHz,
  };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function drawSpectrum(frames) {
  const c = canvasCtx;
  const color = AXIS_COLORS[axisIdx];

  // --- clear ----------------------------------------------------------------
  c.clearRect(0, 0, CANVAS_W, CANVAS_H);
  c.fillStyle = 'rgba(0,0,0,0.45)';
  c.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // --- compute PSD ----------------------------------------------------------
  const { freqs, power, maxHz } = computePSD(frames);
  if (freqs.length < 2) return;

  // --- Y range (auto with 5 % headroom) -------------------------------------
  let yMin = 0;
  let yMax = 0;
  for (let i = 0; i < power.length; i++) if (power[i] > yMax) yMax = power[i];
  yMax = yMax <= 0 ? 1 : yMax * 1.05;

  // Helper: map (freq, power) to canvas pixel
  const xOf = hz => PAD_L + (hz / maxHz) * PLOT_W;
  const yOf = p => PAD_T + PLOT_H - (p / yMax) * PLOT_H;

  // --- vertical grid lines every 50 Hz -------------------------------------
  c.strokeStyle = 'rgba(255,255,255,0.08)';
  c.lineWidth = 1;
  for (let hz = 50; hz <= maxHz; hz += 50) {
    const x = xOf(hz);
    c.beginPath();
    c.moveTo(x, PAD_T);
    c.lineTo(x, PAD_T + PLOT_H);
    c.stroke();
  }

  // --- 100 Hz noise-floor reference line (dashed orange) -------------------
  const refX = xOf(NOISE_FLOOR_HZ);
  c.save();
  c.strokeStyle = '#ffaa00';
  c.lineWidth = 1.5;
  c.setLineDash([4, 4]);
  c.beginPath();
  c.moveTo(refX, PAD_T);
  c.lineTo(refX, PAD_T + PLOT_H);
  c.stroke();
  c.setLineDash([]);
  c.restore();

  // --- filled spectrum area -------------------------------------------------
  c.beginPath();
  // Start at x=0 baseline.
  c.moveTo(xOf(freqs[0]), PAD_T + PLOT_H);
  for (let i = 0; i < freqs.length; i++) {
    c.lineTo(xOf(freqs[i]), yOf(power[i]));
  }
  // Close path back down to baseline.
  c.lineTo(xOf(freqs[freqs.length - 1]), PAD_T + PLOT_H);
  c.closePath();

  c.fillStyle = hexToRgba(color, 0.35);
  c.fill();

  // Solid stroke on top.
  c.beginPath();
  c.moveTo(xOf(freqs[0]), yOf(power[0]));
  for (let i = 1; i < freqs.length; i++) {
    c.lineTo(xOf(freqs[i]), yOf(power[i]));
  }
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.stroke();

  // --- peak bin marker ------------------------------------------------------
  let peakIdx = 0;
  for (let i = 1; i < power.length; i++) {
    if (power[i] > power[peakIdx]) peakIdx = i;
  }
  const peakHz = Math.round(freqs[peakIdx]);
  const peakX = xOf(freqs[peakIdx]);
  const peakY = yOf(power[peakIdx]);

  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(peakX, peakY - 8);
  c.lineTo(peakX, peakY - 2);
  c.stroke();

  c.fillStyle = color;
  c.font = 'bold 10px monospace';
  c.textAlign = peakX > CANVAS_W - 70 ? 'right' : 'left';
  c.fillText(`peak ${peakHz}hz`, peakX + (peakX > CANVAS_W - 70 ? -4 : 4), peakY - 10);

  // --- X axis labels --------------------------------------------------------
  c.fillStyle = 'rgba(255,255,255,0.55)';
  c.font = '10px monospace';
  c.textAlign = 'center';
  const labelHz = [0, 100, 200, 300, 400, 500].filter(hz => hz <= maxHz);
  for (const hz of labelHz) {
    const x = xOf(hz);
    c.fillText(hz === 0 ? '0' : `${hz}`, x, PAD_T + PLOT_H + 14);
    // Short tick
    c.strokeStyle = 'rgba(255,255,255,0.2)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x, PAD_T + PLOT_H);
    c.lineTo(x, PAD_T + PLOT_H + 4);
    c.stroke();
  }

  // Hz unit label
  c.fillStyle = 'rgba(255,255,255,0.35)';
  c.font = '9px monospace';
  c.textAlign = 'right';
  c.fillText('Hz', CANVAS_W - PAD_R, PAD_T + PLOT_H + 14);

  // --- Y axis labels --------------------------------------------------------
  c.textAlign = 'right';
  c.fillStyle = 'rgba(255,255,255,0.4)';
  c.font = '9px monospace';
  const yTicks = 4;
  for (let i = 0; i <= yTicks; i++) {
    const p = (yMax * i) / yTicks;
    const y = yOf(p);
    c.fillText(fmtPower(p), PAD_L - 4, y + 3);
    // Horizontal gridline
    c.strokeStyle = 'rgba(255,255,255,0.06)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(PAD_L, y);
    c.lineTo(PAD_L + PLOT_W, y);
    c.stroke();
  }

  // --- stats below canvas --------------------------------------------------
  // RMS noise above 100 Hz
  let noiseSumSq = 0;
  let noiseCount = 0;
  for (let i = 0; i < freqs.length; i++) {
    if (freqs[i] >= NOISE_FLOOR_HZ) {
      noiseSumSq += power[i];
      noiseCount++;
    }
  }
  const noiseRms = noiseCount > 0 ? Math.sqrt(noiseSumSq / noiseCount) : 0;

  const statsEl = panelEl.querySelector('#sv-stats');
  if (statsEl) {
    statsEl.textContent =
      `Peak noise: ${peakHz} Hz  |  RMS >100 Hz: ${noiseRms.toFixed(3)}`;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function fmtPower(p) {
  if (p === 0) return '0';
  if (p >= 1000) return `${(p / 1000).toFixed(1)}k`;
  if (p >= 1) return p.toFixed(1);
  return p.toExponential(1);
}
