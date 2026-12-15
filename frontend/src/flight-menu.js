// First flight and pause menu. Preview selections are local until launch, so
// opening the menu in mid-air and resuming cannot reset a quad or a lap.
import {
  setFlightDialog, getDetectedGamepadName, getActiveGamepad, getControllerMapping,
  getInputDevices, selectInputDevice,
} from './input.js';
import { STICK_ROLES, findControl } from './radio-calibration.js';
import { keyLabel } from './keyboard-bindings.js';
import { loadProfile } from './player-profile.js';
import { campaignProgress } from './campaign.js';
import { markTutorialSeen } from './tutorial-logic.js';
import { classForDrone } from './spec-class.js';
import { lineForVenue } from './freestyle-lines.js';
import { getUiMode, setUiMode, UI_MODES } from './ui-mode.js';
import { mountControllerDiagram } from './controller-diagram.js';
import { copyDiagnosticsReport } from './release-ops.js';
import { getRuntime } from './app-runtime.js';

export const VENUES = [
  { id: 'island', name: 'Island', line: 'Coast & village' },
  { id: 'bando', name: 'Bando', line: 'Warehouse & yard' },
  { id: 'canyon', name: 'Canyon', line: 'Ravine & overpass' },
  { id: 'alder', name: 'Alder Valley', line: 'River & farmland' },
];

const symbols = {
  learn: '<path d="m2 9 10-5 10 5-10 5zM6 11v6q6 5 12 0v-6m4-2v7"/>',
  free: '<path d="m3 13 18-10-9 18-2-8zM10 13l5-5"/>',
  race: '<path d="M5 22V4m0 1q4-3 8-1t8 0v10q-4 2-8 0t-8 1"/><path stroke="none" fill="currentColor" d="M5 5q2-1.6 5-1.6v5Q7 8.5 5 10zm5 3.4q2 0 5 1v5q-3-1-5-1zm5-4q3 1 6 0v5q-3 1-6 0z"/>',
  freestyle: '<path d="M12 12C8 6 7 6 5 6c-5 0-5 12 0 12 6 0 8-12 14-12 5 0 5 12 0 12-2 0-3-.5-5-3"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8"/>',
  radio: '<rect x="2" y="6" width="20" height="14" rx="4"/><path d="M8 6 6 2m10 4 2-4"/><circle cx="7" cy="13" r="2.5"/><circle cx="17" cy="13" r="2.5"/>',
  campaign: '<path d="M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v2q0 5 5 5m9-7h4v2q0 5-5 5m-4 2v6m-4 1h8"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  resume: '<path d="M8 5v14l11-7z"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${symbols[name]}</svg>`;
const modes = [
  ['learn', 'Learn to fly', 'Take off and hold a steady hover'],
  ['free', 'Free flight', 'Explore without a timer'],
  ['race', 'Race', 'Choose a course and beat your best'],
  ['freestyle', 'Freestyle', 'Link tricks in a two-minute run'],
];

export function flightUrl(scene, mode, craft) {
  const params = new URLSearchParams({ scene, flight: mode, craft });
  return '?' + params;
}

export function readLaunch(params) {
  const flight = params.get('flight');
  if (![...modes.map(([id]) => id), 'line', 'campaign'].includes(flight)) return null;
  return { mode: flight, name: params.get('craft') };
}

let host = null;
let menu = null;
export function configureFlightMenu(callbacks) { host = callbacks; }
export function isFlightMenuOpen() { return menu !== null; }
export function closeFlightMenu() {
  // A hot module reload can leave a mounted, unowned first-flight layer.
  const root = menu?.root || globalThis.document?.getElementById('landing-card-overlay');
  if (!root) return;
  const { viewer, updateId, meterId, diagram } = menu || {};
  menu = null;
  setFlightDialog(root, false);
  clearInterval(updateId);
  clearInterval(meterId);
  diagram?.dispose();
  viewer?.dispose();
  root.parentNode?.removeChild(root);
  document.body.classList.remove('flight-menu-open');
  markTutorialSeen();
}

export function openFlightMenu(first = false) {
  if (menu || !host) return;
  const { venue, drones, activeId, session } = host.snapshot();
  let selected = venue;
  let index = Math.max(0, drones.findIndex(item => item.id === activeId));
  const stages = campaignProgress(loadProfile());
  const earned = new Set(stages.filter(s => s.droneUnlocked).map(s => s.droneReward));
  const completed = stages.filter(s => s.status === 'completed').length;
  const root = document.createElement('div');
  root.id = 'landing-card-overlay';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Flight menu');
  const choices = first ? modes : [modes[1], modes[0], ...modes.slice(2)];
  root.innerHTML = `
    <div class="fm-landscape" aria-hidden="true"></div>
    <div class="fm-frame">
      <header class="fm-header">
        <h1 class="fm-brand" tabindex="-1" aria-label="FPV Simulator">
          <svg viewBox="0 0 46 32" aria-hidden="true"><path fill="currentColor" d="M0 1h46l-6 7H12L7 16h26l-6 7H14L7 31H0l12-15H7z"/></svg>FPV<span>SIM</span>
        </h1>
        <div class="fm-nav">
          <div class="fm-mode-switch" role="group" aria-label="Interface mode">
            <button type="button" id="lc-mode-game" aria-pressed="${String(getUiMode() === UI_MODES.GAME)}" title="Clean, distraction-free flying mode">Game</button>
            <button type="button" id="lc-mode-advanced" aria-pressed="${String(getUiMode() === UI_MODES.ADVANCED)}" title="Full menus, PID tuning, blackbox, and labs">Advanced</button>
          </div>
          <button type="button" id="lc-controls" aria-expanded="false" aria-controls="fm-controls-panel"></button>
          <button type="button" id="lc-bug-report" title="Copy offline diagnostics report">Bug report</button>
          ${first ? '' : `<button type="button" id="lc-resume">${icon('resume')} Resume <kbd>Esc</kbd></button>`}
        </div>
      </header>
      <div class="fm-main">
        <section id="fm-mode-panel" aria-label="Flight mode">
          <div class="fm-section" id="fm-session"></div>
          <div class="fm-options">
            ${choices.map(([id, title, caption]) => `
              <button type="button" id="lc-${id}" class="fm-option" data-mode="${id}">
                ${icon(id)}
                <span><strong>${title}</strong><small>${caption}</small></span>
                ${icon('arrow')}
              </button>`).join('')}
            <button type="button" id="lc-line" class="fm-campaign" data-mode="line">
              ${icon('freestyle')} Venue line <small id="fm-line-name"></small>${icon('next')}
            </button>
            <button type="button" id="lc-campaign" class="fm-campaign" data-mode="campaign">
              ${icon('campaign')} Azores Circuit <small>${completed} / ${stages.length} stages</small>${icon('next')}
            </button>
          </div>
        </section>
        <section id="fm-controls-panel" aria-label="Flight controls" hidden>
          <button type="button" id="fm-back">${icon('back')} Flight modes</button>
          <label class="fm-input-label">Input <select id="fm-input-device"></select></label>
          <div id="fm-controller-diagram"></div>
          <div id="fm-control-keys"></div>
          <p id="fm-key-tip">Throttle holds when you release W or S. Hold Shift with either key for smaller adjustments.</p>
          <div id="fm-radio-values" hidden></div>
          <div id="fm-radio-hint"></div>
          <button type="button" id="fm-calibrate" hidden>Calibrate radio ${icon('arrow')}</button>
        </section>
        <section class="fm-craft" aria-label="Quad selection">
          <span id="fm-slot" aria-live="polite"></span>
          <canvas id="fm-preview" tabindex="0" role="img" aria-label="3D preview. Drag or use arrow keys to rotate."></canvas>
          <div class="fm-craft-controls">
            <button type="button" id="fm-prev" aria-label="Previous quad">${icon('back')}</button>
            <div class="fm-craft-spec" aria-live="polite">
              <label class="fm-model">
                <strong id="fm-craft-name"></strong>
                <select id="fm-choose" aria-label="Choose quad"></select>
              </label>
              <span id="fm-craft-data"></span>
            </div>
            <button type="button" id="fm-next" aria-label="Next quad">${icon('next')}</button>
          </div>
          <div id="fm-error" role="alert"></div>
        </section>
      </div>
      <section class="fm-sites" aria-label="Flying sites">
        <div class="fm-section">Flying site</div>
        <div class="fm-site-list">
          ${VENUES.map(site => `<button type="button" class="fm-site" data-site="${site.id}" style="background-image:url('/venues/${site.id}.webp')">
            <strong>${site.name}</strong><small>${site.line}</small>${icon('check')}
          </button>`).join('')}
        </div>
      </section>
    </div>`;
  const get = selector => root.querySelector(selector);
  document.body.appendChild(root);
  document.body.classList.add('flight-menu-open');
  setFlightDialog(root, true);
  menu = { root };
  get('#fm-session').textContent = first ? 'Flight mode' : `Paused  /  ${session}`;
  get('.fm-brand').focus({ preventScroll: true });

  const error = get('#fm-error');
  function selectSite(id) {
    selected = id;
    error.textContent = '';
    get('.fm-landscape').style.backgroundImage = `url('/venues/${id}.webp')`;
    get('#fm-line-name').textContent = lineForVenue(id).short;
    for (const button of root.querySelectorAll('[data-site]')) {
      button.setAttribute('aria-pressed', String(id === button.dataset.site));
    }
  }
  for (const button of root.querySelectorAll('[data-site]')) {
    button.addEventListener('click', () => selectSite(button.dataset.site));
  }
  selectSite(venue);

  const choose = get('#fm-choose');
  const launchButtons = root.querySelectorAll('[data-mode]');
  for (const [i, { id, slot, config, key }] of drones.entries()) {
    const label = typeof id === 'number' ? 'Slot ' + slot : 'Library';
    choose.add(new Option(`${label} · ${config.name}${earned.has(key) ? ' ★ Circuit' : ''}`, String(i)));
  }
  choose.onchange = () => pickCraft(choose.selectedIndex - index);
  function pickCraft(delta) {
    index = (index + delta + drones.length) % drones.length;
    const { config, id, key, slot } = drones[index];
    choose.selectedIndex = index;
    error.textContent = '';
    for (const button of launchButtons) button.disabled = slot === null;
    const slotLabel = typeof id === 'number' ? 'Slot ' + slot :
      slot === null ? 'Free a slot in Drone Manager' : 'Library → slot ' + slot;
    get('#fm-slot').textContent = earned.has(key) ? '★ Circuit  ·  ' + slotLabel : slotLabel;
    const cells = config.battery.cell_count;
    const mass = Math.round(config.total_mass_g);
    get('#fm-craft-name').textContent = config.name;
    get('#fm-craft-data').textContent = `${classForDrone(config)}   ·   ${mass} g   ·   ${cells}S   ·   ${Math.round(config.battery.capacity_mah)} mAh`;
    menu.viewer?.show(config);
  }
  get('#fm-prev').onclick = () => pickCraft(-1);
  get('#fm-next').onclick = () => pickCraft(1);
  pickCraft(0);
  import('./quad-preview.js').then(({ mountPreview }) => {
    if (menu?.root !== root) return;
    menu.viewer = mountPreview(get('#fm-preview'));
    menu.viewer.show(drones[index].config);
  }).catch(err => {
    // A constrained GPU can still use every mode and the text selector.
    console.warn('3D preview unavailable', err);
    get('#fm-preview').hidden = true;
  });

  const controls = get('#fm-controls-panel');
  const toggle = get('#lc-controls');
  const modeGameBtn = get('#lc-mode-game');
  const modeAdvBtn = get('#lc-mode-advanced');
  function syncModeButtons(mode) {
    modeGameBtn?.setAttribute('aria-pressed', String(mode === UI_MODES.GAME));
    modeAdvBtn?.setAttribute('aria-pressed', String(mode === UI_MODES.ADVANCED));
  }
  modeGameBtn?.addEventListener('click', () => syncModeButtons(setUiMode(UI_MODES.GAME)));
  modeAdvBtn?.addEventListener('click', () => syncModeButtons(setUiMode(UI_MODES.ADVANCED)));

  const bugBtn = get('#lc-bug-report');
  bugBtn?.addEventListener('click', async () => {
    const ctx = getRuntime('fpvDiagCtx')?.() || {};
    const res = await copyDiagnosticsReport(ctx);
    bugBtn.textContent = res.copied ? 'Report copied ✓' : 'Logged to console';
    if (!res.copied) console.info(res.text);
    setTimeout(() => { if (bugBtn.isConnected) bugBtn.textContent = 'Bug report'; }, 2400);
  });

  function showControls(open) {
    get('#fm-mode-panel').hidden = open;
    controls.hidden = !open;
    clearInterval(menu.meterId);
    if (open) {
      refreshInput();
      if (!menu.diagram) {
        menu.diagram = mountControllerDiagram(get('#fm-controller-diagram'), { compact: true });
      } else {
        menu.diagram.refresh();
      }
      menu.meterId = setInterval(updateMeters, 66);
    } else if (menu.diagram) {
      menu.diagram.dispose();
      menu.diagram = null;
    }
    toggle.setAttribute('aria-expanded', String(open));
    (open ? get('#fm-back') : toggle).focus();
  }
  for (const [label, key] of [
    ['Arm / disarm', keyLabel('toggleArm')], ['Throttle', 'W / S'], ['Yaw', 'A / D'],
    ['Pitch / roll', '↑ ↓ ← →'], ['Reset', keyLabel('reset')], ['All bindings', keyLabel('toggleHelp')],
  ]) {
    const row = document.createElement('div');
    row.textContent = label;
    const kbd = document.createElement('kbd');
    kbd.textContent = key || 'Unbound';
    row.appendChild(kbd);
    get('#fm-control-keys').appendChild(row);
  }
  toggle.onclick = () => showControls(controls.hidden);
  get('#fm-back').onclick = () => showControls(false);
  const picker = get('#fm-input-device');
  const meters = get('#fm-radio-values');
  const meterRows = [...STICK_ROLES, 'arm'].map(role => {
    const row = document.createElement('div');
    row.innerHTML = `<span>${role[0].toUpperCase() + role.slice(1)}</span><small></small><output></output>`;
    meters.appendChild(row);
    return { role, detail: row.querySelector('small'), value: row.querySelector('output') };
  });

  function updateMeters() {
    if (meters.hidden || controls.hidden) return;
    const gp = getActiveGamepad();
    const mapping = getControllerMapping();
    if (!gp || !mapping) return;
    const input = mapping.getMappedInput(gp);
    for (const { role, detail, value } of meterRows) {
      const a = findControl(mapping, role);
      const source = a ? (a.source === 'axes' ? 'Axis ' : 'Button ') + a.index : 'Keyboard';
      let live = '—';
      if (role === 'arm') live = !a ? (keyLabel('toggleArm') || 'Unbound')
        : a.source === 'buttons' ? (gp.buttons[a.index].pressed ? 'On' : 'Off')
          : gp.axes[a.index] > 0.5 ? 'High' : gp.axes[a.index] < -0.5 ? 'Low' : 'Mid';
      else if (a) live = Math.round(input[role] * 100) + '%';
      if (source !== detail.textContent) detail.textContent = source;
      if (live !== value.textContent) value.textContent = live;
    }
  }

  let previousState;
  function refreshInput() {
    const { preferred, devices } = getInputDevices();
    const name = getDetectedGamepadName();
    const state = JSON.stringify([preferred, ...devices, name]);
    if (previousState === state) return;
    previousState = state;
    picker.replaceChildren(...Array.from(devices, ([id, text]) => new Option(text, id)));
    picker.value = preferred;
    toggle.innerHTML = `${icon(name ? 'radio' : 'keyboard')} ${name ? 'Radio' : 'Keyboard'} controls`;
    get('#fm-control-keys').hidden = get('#fm-key-tip').hidden = !!name;
    meters.hidden = get('#fm-calibrate').hidden = !name;
    const hint = get('#fm-radio-hint');
    hint.hidden = !!name && preferred !== 'auto';
    hint.textContent = name || (preferred === 'keyboard'
      ? 'Select Automatic to enable USB controls.'
      : preferred === 'auto' ? 'To connect a USB radio, move a stick or press a button.'
        : 'Selected radio offline. Keyboard controls are active.');
    get('#lc-learn small').textContent = name ? 'Guided hover with your radio' : 'Angle mode · Gentle keyboard input';
    updateMeters();
  }
  picker.onchange = () => {
    selectInputDevice(picker.value);
    refreshInput();
  };
  refreshInput();
  menu.updateId = setInterval(refreshInput, 350);
  get('#fm-calibrate').onclick = async () => {
    const { openCalibrationWizard } = await import('./calibration-wizard.js');
    if (menu?.root === root && getActiveGamepad()) {
      openCalibrationWizard(getControllerMapping(), getActiveGamepad);
    }
  };

  function dismiss() { closeFlightMenu(); }
  function launch(mode) {
    const site = mode === 'campaign' ? 'island' : selected;
    const message = host.launch(mode, drones[index], site);
    if (message) error.textContent = message;
    else dismiss();
  }
  for (const button of launchButtons) {
    button.onclick = () => launch(button.dataset.mode);
  }
  if (!first) get('#lc-resume').onclick = () => {
    dismiss();
    host.resume();
  };
  root.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    e.preventDefault();
    if (!controls.hidden) showControls(false);
    else dismiss();
  });
}
