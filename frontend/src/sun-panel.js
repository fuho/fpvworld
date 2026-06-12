// Sun / time-of-day panel (K key): pick any date and time and the island
// gets that exact sun — light direction, color, sky and shadows all follow
// the real solar geometry for the home location (see sun-position.js).

import { HOME } from './sun-position.js';

let panelEl = null;
let visible = false;

// Quick times of day, as UTC hours (solar noon at 25.67 W is ~13:43 UTC).
const QUICK_TIMES = [
  ['Dawn', 7.9],
  ['Morning', 10.5],
  ['Noon', 13.7],
  ['Golden', 19.6],
  ['Night', 2.0],
];

function localInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function readout(renderer) {
  const azel = renderer.getSunAzEl();
  if (!azel) return '';
  const { azimuthDeg, elevationDeg } = azel;
  return `az ${azimuthDeg.toFixed(0)}°  el ${elevationDeg.toFixed(1)}°`
    + (elevationDeg < -0.8 ? '  (sun is down)' : '');
}

export function toggleSunPanel(renderer) {
  visible = !visible;
  if (!visible) {
    if (panelEl) panelEl.style.display = 'none';
    return;
  }
  if (!panelEl) {
    panelEl = document.createElement('div');
    panelEl.id = 'sun-panel';
    panelEl.innerHTML = `
      <div class="sun-title">SUN — ${HOME.name} (${HOME.latDeg}°N ${-HOME.lonDeg}°W)</div>
      <div class="sun-row">
        <input type="datetime-local" id="sun-datetime">
        <button id="sun-now">Now</button>
      </div>
      <div class="sun-row" id="sun-quick"></div>
      <div class="sun-readout" id="sun-readout"></div>
    `;
    Object.assign(panelEl.style, {
      position: 'absolute',
      top: '70px',
      right: '12px',
      padding: '10px 12px',
      background: 'rgba(20, 20, 40, 0.92)',
      border: '1px solid #2a2a4a',
      borderRadius: '6px',
      font: '12px monospace',
      color: '#cfe3ff',
      zIndex: 30,
      pointerEvents: 'auto',
    });
    document.getElementById('ui-overlay').appendChild(panelEl);

    const input = panelEl.querySelector('#sun-datetime');
    const update = (date) => {
      renderer.setSunDate(date);
      input.value = localInputValue(date);
      panelEl.querySelector('#sun-readout').textContent = readout(renderer);
    };
    input.addEventListener('change', () => {
      const d = new Date(input.value);
      if (!Number.isNaN(d.getTime())) update(d);
    });
    panelEl.querySelector('#sun-now').addEventListener('click', () => update(new Date()));
    const quick = panelEl.querySelector('#sun-quick');
    for (const [label, utcHour] of QUICK_TIMES) {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => {
        const base = renderer.getSunDate() ?? new Date();
        const d = new Date(base);
        d.setUTCHours(Math.floor(utcHour), Math.round((utcHour % 1) * 60), 0, 0);
        update(d);
      });
      quick.appendChild(b);
    }
    for (const b of panelEl.querySelectorAll('button')) {
      Object.assign(b.style, {
        background: '#22224a',
        color: '#cfe3ff',
        border: '1px solid #3a3a6a',
        borderRadius: '4px',
        margin: '2px',
        padding: '2px 8px',
        cursor: 'pointer',
        font: 'inherit',
      });
    }
    Object.assign(input.style, {
      background: '#101030',
      color: '#cfe3ff',
      border: '1px solid #3a3a6a',
      borderRadius: '4px',
      font: 'inherit',
    });
  }
  panelEl.style.display = 'block';
  const d = renderer.getSunDate() ?? new Date();
  panelEl.querySelector('#sun-datetime').value = localInputValue(d);
  panelEl.querySelector('#sun-readout').textContent = readout(renderer);
}
