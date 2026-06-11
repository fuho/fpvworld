// Drone manager panel (N key): list, select, add, and remove drones at
// runtime. Modeled on configurator-panel.js: same right-stack mount and
// toggle/refresh export pattern. All sim/renderer/bookkeeping mutations go
// through callbacks supplied by main.js so selection and add/remove share
// one code path with the number-row keys.

import { listPresets } from './wasm-bridge.js';
import { listJsonDrones, getJsonDroneName } from './drone-library.js';

// One drone per number-row key; main.js enforces the same cap on add.
export const MAX_DRONES = 9;

let panelEl = null;
let visible = false;
let lastCtx = null;

export function toggleDroneManagerPanel(ctx) {
  visible = !visible;
  lastCtx = ctx;
  if (!visible) {
    if (panelEl) panelEl.style.display = 'none';
    return;
  }
  if (!panelEl) {
    panelEl = document.createElement('div');
    panelEl.id = 'drone-manager-panel';
    document.getElementById('right-stack').appendChild(panelEl);
  }
  render(ctx);
  panelEl.style.display = 'block';
}

/// Re-render with current state (after selection changes and add/remove).
export function refreshDroneManagerPanel() {
  if (visible && panelEl && lastCtx) {
    render(lastCtx);
  }
}

function render(ctx) {
  const ids = Array.from(ctx.listDroneIds());
  const activeId = ctx.getActiveDroneId();
  const lastDrone = ids.length <= 1;
  const full = ids.length >= MAX_DRONES;

  let html = '<div class="panel-header">Drone Manager <span class="tuning-hint">(N to close)</span></div>';

  html += '<div class="panel-section"><div class="panel-section-title">DRONES (1-9 to select)</div>';
  ids.slice(0, MAX_DRONES).forEach((id, slot) => {
    const active = id === activeId;
    html += `<div class="config-row drone-row${active ? ' drone-row-active' : ''}" data-drone-id="${id}">`
      + `<span class="config-label">[${slot + 1}] ${escapeHtml(ctx.getDroneName(id))}${active ? ' &#9664;' : ''}</span>`
      + `<button class="tuning-btn drone-remove" data-drone-id="${id}"${lastDrone ? ' disabled title="Cannot remove the last drone"' : ''}>Remove</button>`
      + '</div>';
  });
  html += '</div>';

  html += '<div class="panel-section"><div class="panel-section-title">ADD DRONE</div>';
  for (const preset of listPresets()) {
    html += `<button class="tuning-btn drone-add" data-preset="${escapeHtml(preset)}"${full ? ' disabled' : ''}>+ ${escapeHtml(preset)}</button> `;
  }
  html += '<div class="panel-section-title">ADD REAL DRONE (JSON)</div>';
  for (const key of listJsonDrones()) {
    html += `<button class="tuning-btn drone-add-json" data-key="${escapeHtml(key)}"${full ? ' disabled' : ''} title="${escapeHtml(key)}.json">+ ${escapeHtml(getJsonDroneName(key))}</button> `;
  }
  if (full) html += `<div class="tuning-hint">max ${MAX_DRONES} drones (number row)</div>`;
  html += '</div>';

  panelEl.innerHTML = html;

  for (const row of panelEl.querySelectorAll('.drone-row')) {
    row.addEventListener('click', () => {
      ctx.selectDrone(Number(row.dataset.droneId));
    });
  }
  for (const btn of panelEl.querySelectorAll('.drone-remove')) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation(); // don't also select the row being removed
      ctx.removeDrone(Number(btn.dataset.droneId));
    });
  }
  for (const btn of panelEl.querySelectorAll('.drone-add')) {
    btn.addEventListener('click', () => {
      ctx.addDrone(btn.dataset.preset);
    });
  }
  for (const btn of panelEl.querySelectorAll('.drone-add-json')) {
    btn.addEventListener('click', () => {
      ctx.addDroneFromLibrary(btn.dataset.key);
    });
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
