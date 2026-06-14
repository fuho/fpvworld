// Live scrolling battery telemetry chart (voltage / current / power) for the
// active drone. Dependency-free canvas, lives in the #right-stack column.

const SAMPLE_INTERVAL_MS = 100;
const HISTORY = 300; // 30 s window
// Each strip is one live battery signal. `name` is spelled out on the strip so a
// glance tells you what the trace is (the bare unit alone read as cryptic).
const STRIPS = [
  { key: 'v', name: 'Voltage', color: '#ffcc00', unit: 'V' },
  { key: 'i', name: 'Current', color: '#00ccff', unit: 'A' },
  { key: 'p', name: 'Power',   color: '#ff66cc', unit: 'W' },
];
const STRIP_H = 44;
const PAD_TOP = 4;
const HEADER_H = 14; // title row naming the chart
const FOOTER_H = 18;
const WIDTH = 300;
const HEIGHT = PAD_TOP + HEADER_H + STRIPS.length * STRIP_H + FOOTER_H;

let canvas = null;
let ctx = null;
let samples = { v: [], i: [], p: [] };
let accum = { v: 0, i: 0, p: 0, n: 0 };
let lastSampleTime = 0;
let cellCount = 1;
let capacityMah = 1;

export function initTelemetryChart() {
  const container = document.createElement('div');
  container.id = 'telemetry-chart';
  canvas = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = WIDTH * dpr;
  canvas.height = HEIGHT * dpr;
  canvas.style.width = `${WIDTH}px`;
  canvas.style.height = `${HEIGHT}px`;
  container.appendChild(canvas);
  document.getElementById('right-stack').appendChild(container);
  ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
}

export function resetTelemetryChart() {
  samples = { v: [], i: [], p: [] };
  accum = { v: 0, i: 0, p: 0, n: 0 };
}

export function updateTelemetryChart(state, config, nowMs) {
  if (!ctx || !state || !config) return;
  cellCount = config.battery.cell_count;
  capacityMah = config.battery.capacity_mah;

  const v = state.battery_voltage;
  const i = state.battery_current_a || 0;
  accum.v += v;
  accum.i += i;
  accum.p += v * i;
  accum.n += 1;

  if (nowMs - lastSampleTime >= SAMPLE_INTERVAL_MS) {
    lastSampleTime = nowMs;
    samples.v.push(accum.v / accum.n);
    samples.i.push(accum.i / accum.n);
    samples.p.push(accum.p / accum.n);
    accum = { v: 0, i: 0, p: 0, n: 0 };
    for (const key of ['v', 'i', 'p']) {
      if (samples[key].length > HISTORY) samples[key].shift();
    }
  }

  draw(state);
}

function stripRange(key, data) {
  if (key === 'v') {
    // Fixed per-pack scale so sag reads at a glance.
    return [cellCount * 3.0, cellCount * 4.3];
  }
  let max = 1;
  for (const x of data) max = Math.max(max, x);
  // Round up to a tidy step so the scale doesn't jitter.
  const step = max <= 5 ? 1 : max <= 20 ? 5 : max <= 100 ? 20 : 100;
  return [0, Math.ceil(max / step) * step];
}

function draw(state) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.font = '10px "Courier New", monospace';

  // Header: name the whole chart so it isn't a mystery graph in the corner.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.textAlign = 'left';
  ctx.fillText('BATTERY — live (30 s)', 2, PAD_TOP + 10);

  STRIPS.forEach((strip, idx) => {
    const top = PAD_TOP + HEADER_H + idx * STRIP_H;
    const h = STRIP_H - 12;
    const data = samples[strip.key];
    const [lo, hi] = stripRange(strip.key, data);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeRect(0.5, top + 10.5, WIDTH - 1, h);

    if (data.length > 1) {
      ctx.strokeStyle = strip.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const x0 = WIDTH - data.length; // scroll in from the right
      for (let k = 0; k < data.length; k++) {
        const t = (data[k] - lo) / (hi - lo);
        const y = top + 10 + h - Math.min(Math.max(t, 0), 1) * h;
        if (k === 0) ctx.moveTo(x0 + k, y);
        else ctx.lineTo(x0 + k, y);
      }
      ctx.stroke();
      ctx.lineWidth = 1;
    }

    const latest = data.length ? data[data.length - 1] : 0;
    ctx.fillStyle = strip.color;
    const digits = strip.key === 'v' ? 2 : 1;
    ctx.fillText(`${strip.name}: ${latest.toFixed(digits)} ${strip.unit}`, 2, top + 8);
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.textAlign = 'right';
    ctx.fillText(`${hi.toFixed(0)} ${strip.unit}`, WIDTH - 2, top + 8);
    ctx.textAlign = 'left';
  });

  // Footer: remaining-charge bar + numbers, with a low-battery warning.
  const top = PAD_TOP + HEADER_H + STRIPS.length * STRIP_H + 3;
  const frac = capacityMah > 0 ? state.battery_remaining_mah / capacityMah : 0;
  const perCell = cellCount > 0 ? state.battery_voltage / cellCount : 0;
  const low = perCell < 3.5 || frac < 0.15;

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, top, 110, 9);
  ctx.fillStyle = low ? '#ff4444' : '#00ff88';
  ctx.fillRect(0, top, 110 * Math.min(Math.max(frac, 0), 1), 9);
  ctx.fillText(
    `${state.battery_remaining_mah.toFixed(0)} mAh  ${(frac * 100).toFixed(0)}%  ${perCell.toFixed(2)} V/cell`,
    116,
    top + 8,
  );
}
