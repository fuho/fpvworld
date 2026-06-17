// In-app blackbox chart viewer (Z key): inspect the LAST recorded session
// inline, without exporting a .bbl and opening Betaflight Blackbox Explorer.
//
// It snapshots the recorder's raw frames (sim.get_blackbox_frames — the same
// un-quantized buffer the autotune analyzer reads) when you open it, then draws
// stacked time-series strips on a dependency-free canvas, in the same idiom as
// telemetry-chart.js (DPR-scaled canvas, min/max strips, monospace labels).
//
// Charts (a selector switches groups so each strip stays readable):
//   - GYRO   : gyro vs setpoint per axis (roll/pitch/yaw), deg/s — tracking
//   - PID    : P / I / D / FF term per axis, mix units — what the FC is doing
//   - MOTORS : per-motor RPM + throttle (0..1) — saturation / desync at a glance
//   - POWER  : battery voltage (sag) + current draw
//
// A scrub slider pans a zoom window over the flight; a zoom selector sets the
// window width. The session is a static snapshot, so this is pure inspection —
// nothing is applied and the live sim is untouched.

import {
  decimateMinMax, seriesRange, valueToY, scrubWindow,
} from './blackbox-decimate.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

// --- layout (matches the right-stack panel widths) ------------------------
const WIDTH = 360;
const PLOT_W = WIDTH - 4; // small inset so strokes don't clip the canvas edge
const STRIP_H = 64;
const STRIP_GAP = 10;
const HEAD_H = 14; // per-strip label row above the plot
const MAX_BUCKETS = PLOT_W; // one envelope column per horizontal pixel

// Distinct, colour-blind-friendly-ish line colours reused across charts.
const C = {
  roll: '#ff5d5d', pitch: '#5dff9e', yaw: '#5db8ff',
  setpoint: 'rgba(255,255,255,0.55)',
  p: '#ffcc00', i: '#00ccff', d: '#ff66cc', f: '#88ff88',
  m0: '#ff5d5d', m1: '#5dff9e', m2: '#5db8ff', m3: '#ffcc00',
  throttle: 'rgba(255,255,255,0.5)',
  volt: '#ffcc00', amp: '#00ccff',
  grid: 'rgba(255,255,255,0.10)', axis0: 'rgba(255,255,255,0.22)',
};

// Zoom window widths (fraction of the whole flight shown at once).
const ZOOMS = [
  { label: 'All', width: 1 },
  { label: '50%', width: 0.5 },
  { label: '20%', width: 0.2 },
  { label: '10%', width: 0.1 },
  { label: '5%', width: 0.05 },
];

// Each chart names the strips it draws and how to pull the series from frames.
// `lines` is [{ label, color, get(frame) }]. Built lazily once we have frames.
const CHARTS = {
  GYRO: {
    title: 'Gyro vs setpoint (deg/s)',
    strips: [
      { name: 'roll', lines: [
        { label: 'gyro', color: C.roll, get: f => f.gyro[0] },
        { label: 'sp', color: C.setpoint, get: f => f.setpoint[0] },
      ] },
      { name: 'pitch', lines: [
        { label: 'gyro', color: C.pitch, get: f => f.gyro[1] },
        { label: 'sp', color: C.setpoint, get: f => f.setpoint[1] },
      ] },
      { name: 'yaw', lines: [
        { label: 'gyro', color: C.yaw, get: f => f.gyro[2] },
        { label: 'sp', color: C.setpoint, get: f => f.setpoint[2] },
      ] },
    ],
  },
  PID: {
    title: 'PID terms (mix units)',
    strips: [
      { name: 'roll', lines: [
        { label: 'P', color: C.p, get: f => f.axis_p[0] },
        { label: 'I', color: C.i, get: f => f.axis_i[0] },
        { label: 'D', color: C.d, get: f => f.axis_d[0] },
        { label: 'FF', color: C.f, get: f => f.axis_f[0] },
      ] },
      { name: 'pitch', lines: [
        { label: 'P', color: C.p, get: f => f.axis_p[1] },
        { label: 'I', color: C.i, get: f => f.axis_i[1] },
        { label: 'D', color: C.d, get: f => f.axis_d[1] },
        { label: 'FF', color: C.f, get: f => f.axis_f[1] },
      ] },
      { name: 'yaw', lines: [
        { label: 'P', color: C.p, get: f => f.axis_p[2] },
        { label: 'I', color: C.i, get: f => f.axis_i[2] },
        { label: 'D', color: C.d, get: f => f.axis_d[2] },
        { label: 'FF', color: C.f, get: f => f.axis_f[2] },
      ] },
    ],
  },
  MOTORS: {
    title: 'Motor RPM + throttle',
    strips: [
      { name: 'rpm', lines: [
        { label: 'M1', color: C.m0, get: f => f.rpm[0] },
        { label: 'M2', color: C.m1, get: f => f.rpm[1] },
        { label: 'M3', color: C.m2, get: f => f.rpm[2] },
        { label: 'M4', color: C.m3, get: f => f.rpm[3] },
      ] },
      { name: 'throttle', lines: [
        { label: 'thr', color: C.throttle, get: f => f.throttle },
      ] },
    ],
  },
  POWER: {
    title: 'Battery',
    strips: [
      { name: 'voltage', lines: [
        { label: 'V', color: C.volt, get: f => f.vbat_v },
      ] },
      { name: 'current', lines: [
        { label: 'A', color: C.amp, get: f => f.amperage_a },
      ] },
    ],
  },
};
const CHART_KEYS = Object.keys(CHARTS);

// --- module state ---------------------------------------------------------
let panelEl = null;
let canvas = null;
let ctx = null;
let visible = false;
let context = null;     // { getFrames } injected by flight-actions
let frames = [];        // snapshot taken on open
let chartKey = 'GYRO';
let zoomIdx = 0;        // index into ZOOMS
let scrub = 0.5;        // 0..1 window centre

// Snapshot the recorder buffer for the active drone (errors -> empty).
function loadFrames() {
  try {
    const f = context && context.getFrames ? context.getFrames() : [];
    frames = Array.isArray(f) ? f : [];
  } catch (e) {
    console.error('Blackbox viewer: get_blackbox_frames failed:', e);
    frames = [];
  }
}

export function toggleBlackboxViewer(ctxArg) {
  visible = !visible;
  context = ctxArg;
  if (!visible) {
    closeWindow('blackbox-viewer');
    return;
  }
  ensurePanel();
  loadFrames();      // fresh snapshot each time it opens
  scrub = 0.5;       // re-centre on the latest session
  render();
  openWindow('blackbox-viewer');
}

export function isBlackboxViewerVisible() { return visible; }

function ensurePanel() {
  if (panelEl) return;
  panelEl = document.createElement('div');
  panelEl.id = 'blackbox-viewer';
  document.getElementById('right-stack').appendChild(panelEl);
  registerWindow(panelEl, {
    id: 'blackbox-viewer', title: 'Blackbox', defaultSize: { width: 380, height: 500 },
    persistOpen: true,
    onClose: () => { visible = false; },
  });
}

// Build the chart/zoom selectors + a status line + scrub slider, then a canvas.
// Re-rendered (innerHTML) on any control change; the canvas is re-created and
// redrawn each time, which is cheap for a one-shot static plot.
function render() {
  if (!panelEl) return;
  const dur = frames.length ? frames[frames.length - 1].time_s - frames[0].time_s : 0;

  let html = `<div class="panel-header">Blackbox</div>`;

  html += '<div class="panel-section bbv-controls">';
  for (const k of CHART_KEYS) {
    const on = k === chartKey ? ' bbv-tab-on' : '';
    html += `<button class="bbv-tab${on}" data-chart="${k}">${k}</button>`;
  }
  html += '</div>';

  if (!frames.length) {
    html += `<div class="at-status">No recorded session. Arm, fly, then disarm — the recorder runs arm-to-disarm. Reopen (Z) to load it.</div>`;
    panelEl.innerHTML = html;
    wire();
    return;
  }

  html += '<div class="panel-section bbv-controls">';
  html += '<span class="bbv-zoom-label">Zoom</span>';
  for (let z = 0; z < ZOOMS.length; z++) {
    const on = z === zoomIdx ? ' bbv-tab-on' : '';
    html += `<button class="bbv-zoom${on}" data-zoom="${z}">${ZOOMS[z].label}</button>`;
  }
  html += '</div>';

  html += `<div class="at-status">${frames.length} frames · ${dur.toFixed(1)} s · ${CHARTS[chartKey].title}</div>`;

  // Canvas placeholder — height depends on the active chart's strip count.
  const stripCount = CHARTS[chartKey].strips.length;
  const h = stripCount * (STRIP_H + HEAD_H) + (stripCount - 1) * STRIP_GAP + 18;
  html += `<canvas id="bbv-canvas" style="width:${WIDTH}px;height:${h}px;display:block;"></canvas>`;

  // Scrub: pans the zoom window; disabled (full view) when zoom width is 1.
  const scrubDisabled = ZOOMS[zoomIdx].width >= 1 ? ' disabled' : '';
  html += `<div class="panel-section"><input id="bbv-scrub" class="bbv-scrub" type="range" min="0" max="1000" value="${Math.round(scrub * 1000)}"${scrubDisabled}></div>`;

  panelEl.innerHTML = html;

  canvas = panelEl.querySelector('#bbv-canvas');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = WIDTH * dpr;
  canvas.height = h * dpr;
  ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  drawChart(h);

  wire();
}

// Slice the snapshot to the current zoom/scrub window, then draw each strip.
function drawChart(totalH) {
  const chart = CHARTS[chartKey];
  const n = frames.length;
  const [i0, i1] = scrubWindow(n, scrub, ZOOMS[zoomIdx].width);
  const win = frames.slice(i0, i1);
  const tStart = win.length ? win[0].time_s : 0;
  const tEnd = win.length ? win[win.length - 1].time_s : 0;

  ctx.clearRect(0, 0, WIDTH, totalH);
  ctx.font = '10px "Courier New", monospace';
  ctx.textBaseline = 'alphabetic';

  let top = 0;
  chart.strips.forEach((strip) => {
    drawStrip(strip, win, top);
    top += STRIP_H + HEAD_H + STRIP_GAP;
  });

  // Time axis footer (window span), aligned to the plotted region.
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.textAlign = 'left';
  ctx.fillText(`${tStart.toFixed(2)} s`, 2, totalH - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`${tEnd.toFixed(2)} s`, WIDTH - 2, totalH - 4);
  ctx.textAlign = 'left';
}

function drawStrip(strip, win, top) {
  const labelY = top + 10;
  const plotTop = top + HEAD_H;
  const h = STRIP_H;

  // Extract every line's window series once; share one Y-range across the
  // strip so co-plotted signals (gyro+setpoint, all PID terms) compare 1:1.
  const series = strip.lines.map(l => win.map(l.get));
  const [lo, hi] = seriesRange(series);

  // Strip frame + zero line (when 0 is in range — handy for PID terms / setpoint).
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, plotTop + 0.5, PLOT_W, h - 1);
  if (lo < 0 && hi > 0) {
    const zy = valueToY(0, lo, hi, plotTop, h);
    ctx.strokeStyle = C.axis0;
    ctx.beginPath();
    ctx.moveTo(0.5, zy + 0.5);
    ctx.lineTo(PLOT_W + 0.5, zy + 0.5);
    ctx.stroke();
  }

  // One min/max envelope band + mid line per series.
  strip.lines.forEach((line, li) => {
    const data = series[li];
    if (data.length < 2) return;
    const { min, max, x } = decimateMinMax(data, MAX_BUCKETS);
    const px = i => 1 + x[i] * (PLOT_W - 2); // inset 1px each side

    // Filled band between per-column min and max so spikes read at any zoom.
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

    // Mid line (mean of min/max per column) for the trace itself.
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

  // Label row: strip name + per-line legend (latest value in the window).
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

  // Y-range readout at the strip's right edge.
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.textAlign = 'right';
  ctx.fillText(hi.toFixed(hi >= 100 ? 0 : 1), PLOT_W - 2, plotTop + 9);
  ctx.fillText(lo.toFixed(lo >= 100 ? 0 : 1), PLOT_W - 2, plotTop + h - 2);
  ctx.textAlign = 'left';
}

function fmtVal(v) {
  const a = Math.abs(v);
  if (a >= 1000) return v.toFixed(0);
  if (a >= 10) return v.toFixed(0);
  return v.toFixed(2);
}

// Apply an alpha to a #rrggbb or rgba(...) colour for the envelope fill.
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

function wire() {
  panelEl.querySelectorAll('.bbv-tab').forEach((b) => {
    b.addEventListener('click', () => { chartKey = b.dataset.chart; render(); });
  });
  panelEl.querySelectorAll('.bbv-zoom').forEach((b) => {
    b.addEventListener('click', () => { zoomIdx = Number(b.dataset.zoom); render(); });
  });
  const slider = panelEl.querySelector('#bbv-scrub');
  if (slider) {
    // Redraw the canvas in place on scrub (no full re-render — keeps it smooth).
    slider.addEventListener('input', () => {
      scrub = Number(slider.value) / 1000;
      const stripCount = CHARTS[chartKey].strips.length;
      const h = stripCount * (STRIP_H + HEAD_H) + (stripCount - 1) * STRIP_GAP + 18;
      drawChart(h);
    });
  }
}
