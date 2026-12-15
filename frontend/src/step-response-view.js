// In-app step-response / tracking analysis panel.
//
// Opens with toggleStepResponseView({ getFrames }). Snapshots the recorder
// buffer once on open, then lets you explore three views per axis:
//
//   TRACKING — setpoint vs gyro time-series strip (same decimated min/max idiom
//              as blackbox-viewer.js), plus a separate error strip.
//   STEP     — overlaid normalised step-response curves for every detected step
//              on the selected axis. X: 0..350 ms after the step edge.
//              Y: 0 = pre-step gyro, 1 = commanded target. Summary metrics below.
//   ERROR    — raw tracking-error trace (gyro − setpoint) over full session,
//              zero-line highlighted.
//
// Code style: matches blackbox-viewer.js exactly (module-level state, ensurePanel,
// wire() after every innerHTML, fmtVal/withAlpha helpers, DPR-scaled canvas).

import {
  decimateMinMax, seriesRange, valueToY,
} from './blackbox-decimate.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';
import {
  extractAxisTrace, findSteps, measureStep, aggregateMeasures, AXES,
} from './autotune.js';

// --- layout (mirrors blackbox-viewer.js) ------------------------------------
const WIDTH = 360;
const PLOT_W = WIDTH - 4;
const STRIP_H = 64;
const STRIP_GAP = 10;
const HEAD_H = 14;
const MAX_BUCKETS = PLOT_W;

// Canvas logical size for the step-curve plot.
const STEP_PLOT_H = 200;
// X-axis span for step-response curves (seconds).
const STEP_X_SPAN_S = 0.35;
// Y extents for the step-response normalised plot.
const STEP_Y_LO = -0.2;
const STEP_Y_HI = 1.5;

// Colors — copied verbatim from blackbox-viewer.js.
const C = {
  roll: '#ff5d5d', pitch: '#5dff9e', yaw: '#5db8ff',
  setpoint: 'rgba(255,255,255,0.55)',
  grid: 'rgba(255,255,255,0.10)', axis0: 'rgba(255,255,255,0.22)',
};

const AXIS_COLORS = [C.roll, C.pitch, C.yaw]; // indexed by 0/1/2

const VIEWS = ['TRACKING', 'STEP', 'ERROR'];

// --- module state -----------------------------------------------------------
let panelEl = null;
let canvas = null;
let ctx = null;
let visible = false;
let context = null;      // { getFrames } injected by caller
let frames = [];         // snapshot taken on open
let axisIdx = 0;         // 0=roll 1=pitch 2=yaw
let viewKey = 'TRACKING';

// Computed once per open (or per axis change): cached per-axis data so we don't
// re-run findSteps/measureStep on every canvas redraw.
const axisCache = { 0: null, 1: null, 2: null };

function loadFrames() {
  try {
    const f = context && context.getFrames ? context.getFrames() : [];
    frames = Array.isArray(f) ? f : [];
  } catch (e) {
    console.error('StepResponseView: getFrames failed:', e);
    frames = [];
  }
  axisCache[0] = null;
  axisCache[1] = null;
  axisCache[2] = null;
}

function getAxisCache(ai) {
  if (axisCache[ai]) return axisCache[ai];
  const trace = extractAxisTrace(frames, ai);
  const steps = findSteps(trace);
  const measures = steps.map(s => measureStep(trace, s));
  const summary = aggregateMeasures(measures);
  // Build per-step normalised curves for the step plot.
  const curves = [];
  for (let si = 0; si < steps.length; si++) {
    const m = measures[si];
    if (!m.valid) continue;
    const step = steps[si];
    const commanded = step.target - step.gyroBefore;
    const pts = [];
    for (let i = step.index; i <= step.winEnd; i++) {
      const tRel = trace.t[i] - step.tStart;
      if (tRel > STEP_X_SPAN_S + 0.005) break;
      pts.push({
        t: tRel,
        r: (trace.gyro[i] - step.gyroBefore) / commanded,
      });
    }
    curves.push(pts);
  }
  axisCache[ai] = { trace, steps, measures, summary, curves };
  return axisCache[ai];
}

// --- public API -------------------------------------------------------------

export function toggleStepResponseView(ctxArg) {
  visible = !visible;
  // Only adopt a new frame source when one is actually supplied. A bare toggle
  // (e.g. the close idiom, or a hotkey with no args) must NOT clobber a good
  // context with undefined — otherwise the next reopen sees no getFrames and
  // wrongly renders "No recorded session". Mirrors spectral-view.js.
  if (ctxArg && ctxArg.getFrames) context = ctxArg;
  if (!visible) {
    closeWindow('step-response-view');
    return;
  }
  ensurePanel();
  loadFrames();
  render();
  openWindow('step-response-view');
}

export function isStepResponseViewVisible() { return visible; }

// --- panel bootstrap --------------------------------------------------------

function ensurePanel() {
  if (panelEl) return;
  panelEl = document.createElement('div');
  panelEl.id = 'step-response-view';
  // Fall back to <body> when the right-stack host is absent (e.g. boot order or
  // a trimmed DOM in tests) instead of throwing on a null appendChild.
  // Mirrors spectral-view.js's guarded host lookup.
  const stack = document.getElementById('right-stack');
  (stack || document.body).appendChild(panelEl);
  registerWindow(panelEl, {
    id: 'step-response-view',
    title: 'Step Response',
    defaultSize: { width: 400, height: 580 },
    persistOpen: true,
    onClose: () => { visible = false; },
  });
}

// --- render -----------------------------------------------------------------

function render() {
  if (!panelEl) return;
  const dur = frames.length
    ? frames[frames.length - 1].time_s - frames[0].time_s
    : 0;
  const axisName = AXES[axisIdx];   // 'roll' | 'pitch' | 'yaw'
  const axColor = AXIS_COLORS[axisIdx];

  let html = `<div class="panel-header">Step Response / Tracking</div>`;

  // Axis selector tabs.
  html += '<div class="panel-section bbv-controls">';
  for (let ai = 0; ai < AXES.length; ai++) {
    const on = ai === axisIdx ? ' bbv-tab-on' : '';
    html += `<button class="bbv-tab srv-axis${on}" data-axis="${ai}">${AXES[ai].toUpperCase()}</button>`;
  }
  html += '</div>';

  // View selector tabs.
  html += '<div class="panel-section bbv-controls">';
  for (const v of VIEWS) {
    const on = v === viewKey ? ' bbv-tab-on' : '';
    html += `<button class="bbv-tab srv-view${on}" data-view="${v}">${v}</button>`;
  }
  html += '</div>';

  if (!frames.length) {
    html += `<div class="at-status">No recorded session. Arm, fly, then disarm — the recorder runs arm-to-disarm. Reopen to load it.</div>`;
    panelEl.innerHTML = html;
    wire();
    return;
  }

  html += `<div class="at-status">${frames.length} frames · ${dur.toFixed(1)} s · ${axisName} · ${viewKey}</div>`;

  // Canvas height depends on the view.
  const canvasH = (viewKey === 'STEP') ? STEP_PLOT_H : (STRIP_H + HEAD_H) * 3 + STRIP_GAP * 2 + 18;
  html += `<canvas id="srv-canvas" style="width:${WIDTH}px;height:${canvasH}px;display:block;"></canvas>`;

  // Metrics block (only for STEP view).
  if (viewKey === 'STEP') {
    html += `<div id="srv-metrics" class="at-status" style="white-space:pre;font-family:'Courier New',monospace;font-size:10px;line-height:1.5;"></div>`;
  }

  panelEl.innerHTML = html;

  canvas = panelEl.querySelector('#srv-canvas');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = WIDTH * dpr;
  canvas.height = canvasH * dpr;
  ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  ctx.font = '10px "Courier New", monospace';
  ctx.textBaseline = 'alphabetic';

  if (viewKey === 'TRACKING') {
    drawTracking(canvasH);
  } else if (viewKey === 'STEP') {
    drawStep(canvasH);
  } else {
    drawError(canvasH);
  }

  wire();
}

// --- TRACKING view ----------------------------------------------------------
// Three stacked strips: setpoint, gyro, error (gyro − setpoint).

function drawTracking(totalH) {
  const cache = getAxisCache(axisIdx);
  const { trace } = cache;
  const axColor = AXIS_COLORS[axisIdx];

  const spSeries = [trace.sp];
  const gyroSeries = [trace.gyro];
  const errSeries = [trace.gyro.map((g, i) => g - trace.sp[i])];

  const strips = [
    { name: 'setpoint', lines: [{ label: 'sp', color: C.setpoint, data: trace.sp }] },
    { name: AXES[axisIdx], lines: [{ label: 'gyro', color: axColor, data: trace.gyro }] },
    { name: 'error', lines: [{ label: 'err', color: withAlpha(axColor, 0.65), data: errSeries[0] }] },
  ];

  ctx.clearRect(0, 0, WIDTH, totalH);

  let top = 0;
  for (const strip of strips) {
    drawStripFromData(strip, top);
    top += STRIP_H + HEAD_H + STRIP_GAP;
  }

  // Time axis footer.
  const tStart = trace.t.length ? trace.t[0] : 0;
  const tEnd = trace.t.length ? trace.t[trace.t.length - 1] : 0;
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.textAlign = 'left';
  ctx.fillText(`${tStart.toFixed(2)} s`, 2, totalH - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`${tEnd.toFixed(2)} s`, WIDTH - 2, totalH - 4);
  ctx.textAlign = 'left';
}

// --- ERROR view -------------------------------------------------------------
// Single strip: gyro − setpoint over the full session.

function drawError(totalH) {
  const cache = getAxisCache(axisIdx);
  const { trace } = cache;
  const axColor = AXIS_COLORS[axisIdx];
  const errData = trace.gyro.map((g, i) => g - trace.sp[i]);

  const strips = [
    { name: 'error (gyro − sp)', lines: [{ label: 'err', color: axColor, data: errData }] },
  ];

  ctx.clearRect(0, 0, WIDTH, totalH);

  let top = 0;
  for (const strip of strips) {
    drawStripFromData(strip, top);
    top += STRIP_H + HEAD_H + STRIP_GAP;
  }

  // Time axis footer.
  const tStart = trace.t.length ? trace.t[0] : 0;
  const tEnd = trace.t.length ? trace.t[trace.t.length - 1] : 0;
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.textAlign = 'left';
  ctx.fillText(`${tStart.toFixed(2)} s`, 2, totalH - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`${tEnd.toFixed(2)} s`, WIDTH - 2, totalH - 4);
  ctx.textAlign = 'left';
}

// Shared strip drawing from pre-computed data arrays (not frame accessors).
// Mirrors drawStrip() in blackbox-viewer.js, adapted for data arrays.
function drawStripFromData(strip, top) {
  const labelY = top + 10;
  const plotTop = top + HEAD_H;
  const h = STRIP_H;

  const series = strip.lines.map(l => l.data);
  const [lo, hi] = seriesRange(series);

  // Strip frame.
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, plotTop + 0.5, PLOT_W, h - 1);

  // Zero line (when zero is in range).
  if (lo < 0 && hi > 0) {
    const zy = valueToY(0, lo, hi, plotTop, h);
    ctx.strokeStyle = C.axis0;
    ctx.beginPath();
    ctx.moveTo(0.5, zy + 0.5);
    ctx.lineTo(PLOT_W + 0.5, zy + 0.5);
    ctx.stroke();
  }

  // Per-line envelope + mid-line.
  strip.lines.forEach((line, li) => {
    const data = series[li];
    if (data.length < 2) return;
    const { min, max, x } = decimateMinMax(data, MAX_BUCKETS);
    const px = i => 1 + x[i] * (PLOT_W - 2);

    ctx.fillStyle = withAlpha(line.color, 0.18);
    ctx.beginPath();
    for (let i = 0; i < x.length; i++) {
      const y = valueToY(max[i], lo, hi, plotTop, h);
      if (i === 0) ctx.moveTo(px(i), y); else ctx.lineTo(px(i), y);
    }
    for (let i = x.length - 1; i >= 0; i--) {
      ctx.lineTo(px(i), valueToY(min[i], lo, hi, plotTop, h));
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = line.color;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i < x.length; i++) {
      const y = valueToY((min[i] + max[i]) / 2, lo, hi, plotTop, h);
      if (i === 0) ctx.moveTo(px(i), y); else ctx.lineTo(px(i), y);
    }
    ctx.stroke();
  });
  ctx.lineWidth = 1;

  // Label row.
  ctx.fillStyle = '#ffcc00';
  ctx.textAlign = 'left';
  ctx.fillText(strip.name, 2, labelY);
  let lx = WIDTH - 2;
  ctx.textAlign = 'right';
  for (let li = strip.lines.length - 1; li >= 0; li--) {
    const line = strip.lines[li];
    const data = series[li];
    const last = data.length ? data[data.length - 1] : 0;
    const txt = `${line.label} ${fmtVal(last)}`;
    ctx.fillStyle = line.color;
    ctx.fillText(txt, lx, labelY);
    lx -= ctx.measureText(txt).width + 8;
  }
  ctx.textAlign = 'left';

  // Y-range readout.
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.textAlign = 'right';
  ctx.fillText(hi.toFixed(hi >= 100 ? 0 : 1), PLOT_W - 2, plotTop + 9);
  ctx.fillText(lo.toFixed(lo >= 100 ? 0 : 1), PLOT_W - 2, plotTop + h - 2);
  ctx.textAlign = 'left';
}

// --- STEP view --------------------------------------------------------------
// Overlaid normalised step-response curves in the axis color.

function drawStep(totalH) {
  const cache = getAxisCache(axisIdx);
  const { curves, summary } = cache;
  const axColor = AXIS_COLORS[axisIdx];
  const h = totalH;

  ctx.clearRect(0, 0, WIDTH, h);

  // Background frame.
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, PLOT_W, h - 1);

  // Horizontal grid lines at 0, 0.5, 1.0, 1.5 (approx).
  const gridYs = [STEP_Y_LO, 0, 0.5, 1.0, 1.5];
  for (const yv of gridYs) {
    if (yv < STEP_Y_LO || yv > STEP_Y_HI) continue;
    const py = stepY(yv, h);
    ctx.strokeStyle = yv === 0 ? C.axis0 : C.grid;
    ctx.setLineDash(yv === 0 ? [] : [3, 4]);
    ctx.beginPath();
    ctx.moveTo(1, py);
    ctx.lineTo(PLOT_W, py);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Dashed target line at y=1.
  const targetPy = stepY(1, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.50)';
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(1, targetPy);
  ctx.lineTo(PLOT_W, targetPy);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.textAlign = 'right';
  ctx.fillText('target', PLOT_W - 2, targetPy - 3);
  ctx.textAlign = 'left';

  if (!curves.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.textAlign = 'center';
    ctx.fillText('No steps detected — fly sharper stick moves', WIDTH / 2, h / 2);
    ctx.textAlign = 'left';
    renderMetrics(summary, curves.length);
    return;
  }

  // Draw each step curve semi-transparently.
  const alpha = Math.max(0.12, Math.min(0.65, 1 / Math.sqrt(curves.length + 1)));
  ctx.strokeStyle = withAlpha(axColor, alpha);
  ctx.lineWidth = 1.2;
  for (const pts of curves) {
    if (pts.length < 2) continue;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const px = stepX(pts[i].t, h);
      const py = stepY(pts[i].r, h);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.lineWidth = 1;

  // X-axis labels.
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.textAlign = 'left';
  ctx.fillText('0 ms', 2, h - 3);
  ctx.textAlign = 'center';
  ctx.fillText('175 ms', stepX(0.175, h), h - 3);
  ctx.textAlign = 'right';
  ctx.fillText('350 ms', stepX(STEP_X_SPAN_S, h), h - 3);
  ctx.textAlign = 'left';

  // Y-axis labels (left edge).
  ctx.fillStyle = 'rgba(255,255,255,0.40)';
  ctx.fillText('1.5', 2, stepY(1.5, h) + 9);
  ctx.fillText('1.0', 2, stepY(1.0, h) - 2);
  ctx.fillText('0.5', 2, stepY(0.5, h) + 4);
  ctx.fillText('0',   2, stepY(0.0, h) + 9);

  // Step count badge.
  ctx.fillStyle = axColor;
  ctx.textAlign = 'right';
  ctx.fillText(`${curves.length} step${curves.length === 1 ? '' : 's'}`, PLOT_W - 2, 11);
  ctx.textAlign = 'left';

  renderMetrics(summary, curves.length);
}

// Map normalised response value to canvas Y within the step plot.
function stepY(r, h) {
  return valueToY(r, STEP_Y_LO, STEP_Y_HI, 0, h);
}

// Map time (seconds from step edge) to canvas X.
function stepX(t, _h) {
  return 1 + (t / STEP_X_SPAN_S) * (PLOT_W - 2);
}

// Write metrics text into #srv-metrics if it exists.
function renderMetrics(summary, curveCount) {
  const el = panelEl && panelEl.querySelector('#srv-metrics');
  if (!el) return;
  if (!summary || summary.stepCount === 0) {
    el.textContent = 'No clean steps found.';
    return;
  }
  const fmt1 = v => Number.isFinite(v) ? v.toFixed(1) : '—';
  const fmt0 = v => Number.isFinite(v) ? v.toFixed(0) : '—';
  el.textContent = [
    `Steps     : ${curveCount}`,
    `Rise      : ${fmt0(summary.riseMs)} ms`,
    `Overshoot : ${fmt1(summary.overshootPct)} %`,
    `Settle    : ${fmt0(summary.settleMs)} ms`,
    `SS error  : ${fmt1(summary.ssErrPct)} %`,
  ].join('\n');
}

// --- helpers (copied from blackbox-viewer.js) --------------------------------

function fmtVal(v) {
  const a = Math.abs(v);
  if (a >= 1000) return v.toFixed(0);
  if (a >= 10) return v.toFixed(0);
  return v.toFixed(2);
}

function withAlpha(color, alpha) {
  if (color.startsWith('#')) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  // Already rgba(...): swap its alpha.
  return color.replace(/rgba?\(([^)]+)\)/, (_, inner) => {
    const parts = inner.split(',').map(s => s.trim());
    return `rgba(${parts[0]},${parts[1]},${parts[2]},${alpha})`;
  });
}

// --- event wiring -----------------------------------------------------------

function wire() {
  panelEl.querySelectorAll('.srv-axis').forEach((b) => {
    b.addEventListener('click', () => {
      axisIdx = Number(b.dataset.axis);
      render();
    });
  });
  panelEl.querySelectorAll('.srv-view').forEach((b) => {
    b.addEventListener('click', () => {
      viewKey = b.dataset.view;
      render();
    });
  });
}
