// First flight and pause menu. Preview selections are local until launch, so
// opening the menu in mid-air and resuming cannot reset a quad or a lap.
//
// Features:
// - Full Controller Tree Navigation via self-centering Pitch (↑/↓) & Roll (←/→)
//   sticks with Schmitt hysteresis + Long-Hold Right (Confirm/Launch) & Long-Hold
//   Left (Back/Close) with live visual hold-progress bars (stick-nav.js).
// - Fixed-position drone prev/next arrows + 1-click visual Drone Roster strip.
// - Integrated Pickup Truck switcher + Realism ↔ Arcade physics slider.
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
import { loadSmoothCameraPref, saveSmoothCameraPref } from './camera-transition.js';
import { TRUCK_FLEET, loadTruckArcadePref, saveTruckArcadePref } from './truck-controller.js';
import { StickNavController, readMenuStickAxes } from './stick-nav.js';

export const VENUES = [
  { id: 'island', name: 'Island', line: 'Coast & village' },
  { id: 'bando', name: 'Bando', line: 'Warehouse & yard' },
  { id: 'canyon', name: 'Canyon', line: 'Ravine & overpass' },
  { id: 'alder', name: 'Alder Valley', line: 'River & farmland' },
];
const MODES = new Set(['learn', 'free', 'race', 'freestyle', 'line', 'campaign']);
const ICONS = {
  learn: '<path d="M2 12h20M12 5v14M7 9l5-4 5 4"/>',
  free: '<path d="M12 3l3 8 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z"/>',
  race: '<path d="M5 3v18M5 4h11l-2 4 2 4H5"/>',
  freestyle: '<path d="M12 21c5-3 7-7 7-11a7 7 0 1 0-14 0c0 4 2 8 7 11z"/><circle cx="12" cy="10" r="2.2"/>',
  campaign: '<path d="M6 4h12v5a6 6 0 0 1-12 0zM6 6H3v2a3 3 0 0 0 3 3M18 6h3v2a3 3 0 0 1-3 3M12 15v5M8 20h8"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  radio: '<rect x="3" y="7" width="18" height="12" rx="3"/><circle cx="8.5" cy="13" r="2"/><circle cx="15.5" cy="13" r="2"/><path d="M12 7V3"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h2M10 10h4M16 10h2M7 14h10"/>',
  resume: '<path d="M8 5l11 7-11 7z"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const modes = [
  ['learn', 'Hover lesson', 'Angle mode · Guided takeoff'],
  ['free', 'Free fly', 'Open airspace · No clock'],
  ['race', 'Race', 'Timed gates · Medals'],
  ['freestyle', 'Trickline', 'Scored freestyle run'],
];

function arcadeLabel(val) {
  const pct = Math.round(Math.max(0, Math.min(1, val)) * 100);
  if (pct <= 10) return `${pct}% · Max Realism`;
  if (pct <= 35) return `${pct}% · Sim-Weighted`;
  if (pct <= 65) return `${pct}% · Balanced`;
  if (pct <= 88) return `${pct}% · Forgiving`;
  return `${pct}% · Full Arcade`;
}

export function flightUrl(venue, mode, name) {
  const params = new URLSearchParams({ scene: venue, flight: mode, craft: name });
  return `?${params}`;
}

export function readLaunch(params) {
  const mode = params.get('flight');
  if (!MODES.has(mode)) return null;
  return { mode, name: params.get('craft') };
}

let host = null;
let menu = null;

export function configureFlightMenu(next) { host = next; }

export function isFlightMenuOpen() { return !!menu; }

export function closeFlightMenu() {
  const root = menu?.root || globalThis.document?.getElementById('landing-card-overlay');
  if (menu) {
    clearInterval(menu.updateId);
    clearInterval(menu.meterId);
    if (menu.stickRaf) cancelAnimationFrame(menu.stickRaf);
    menu.diagram?.dispose?.();
    menu.viewer?.dispose();
    menu = null;
  }
  if (!root) return;
  setFlightDialog(root, false);
  document.body?.classList?.remove('flight-menu-open');
  if (typeof root.remove === 'function') root.remove();
  else root.parentNode?.removeChild?.(root);
  markTutorialSeen();
}

export function openFlightMenu(opts = false) {
  const first = typeof opts === 'boolean' ? opts : Boolean(opts?.first);
  if (menu || !host) return;
  const { venue, drones, activeId, session } = host.snapshot();
  let selected = venue;
  let index = Math.max(0, drones.findIndex(item => item.id === activeId));
  const stages = campaignProgress(loadProfile());
  const earned = new Set(stages.filter(s => s.droneUnlocked).map(s => s.droneReward));
  const completed = stages.filter(s => s.status === 'completed').length;
  const truckCtrl = getRuntime('fpvTruckCtrl');
  let selectedTruckId = truckCtrl?.presetId || TRUCK_FLEET[0].id;
  let arcadeVal = truckCtrl?.getArcadeFactor?.() ?? loadTruckArcadePref();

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
          <button type="button" id="lc-smooth-cam" aria-pressed="${String(loadSmoothCameraPref())}" title="Smoothly glide between cameras instead of snapping">Smooth cam: ${loadSmoothCameraPref() ? 'ON' : 'OFF'}</button>
          <button type="button" id="lc-bug-report" title="Copy offline diagnostics report">Bug report</button>
          ${first ? '' : `<button type="button" id="lc-resume">${icon('resume')} Resume <kbd>Esc</kbd></button>`}
        </div>
      </header>

      <div class="fm-main">
        <section id="fm-mode-panel" aria-label="Flight mode">
          <div class="fm-section-row">
            <div class="fm-section" id="fm-session"></div>
            <div class="fm-tree-crumb" id="fm-tree-crumb">Menu</div>
          </div>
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

          <div class="fm-drive-card" aria-label="Pickup truck & physics realism">
            <div class="fm-drive-head">
              <span class="fm-section fm-section-tight">Pickup Truck &amp; Physics</span>
              <button type="button" id="lc-drive-now" class="fm-drive-launch" title="Hop straight into the pickup truck (Tab)">Drive truck ${icon('arrow')}</button>
            </div>
            <div class="fm-truck-pills" role="group" aria-label="Select pickup truck">
              ${TRUCK_FLEET.map(t => `<button type="button" class="fm-truck-pill" data-truck="${t.id}" aria-pressed="${String(t.id === selectedTruckId)}">${t.shortName}</button>`).join('')}
            </div>
            <label class="fm-arcade-row" for="fm-arcade-slider">
              <span class="fm-arcade-ends"><strong>Realism</strong><output id="fm-arcade-out">${arcadeLabel(arcadeVal)}</output><strong>Arcade</strong></span>
              <input type="range" id="fm-arcade-slider" min="0" max="100" step="5" value="${Math.round(arcadeVal * 100)}" aria-label="Truck physics realism to arcade" />
            </label>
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
          <div id="fm-drone-roster" class="fm-drone-roster" role="listbox" aria-label="Quick drone selector"></div>
          <div id="fm-error" role="alert"></div>
        </section>
      </div>

      <section class="fm-sites" aria-label="Flying sites">
        <div class="fm-section-row">
          <div class="fm-section">Flying site</div>
          <a class="fm-studio" href="/maps/editor?v2" target="_blank" rel="noopener">World Studio V2 ↗</a>
        </div>
        <div class="fm-site-list">
          ${VENUES.map(site => `<button type="button" class="fm-site" data-site="${site.id}" style="background-image:url('/venues/${site.id}.webp')">
            <strong>${site.name}</strong><small>${site.line}</small>${icon('check')}
          </button>`).join('')}
        </div>
      </section>

      <footer class="fm-stick-bar" id="fm-stick-bar" aria-label="Controller menu navigation">
        <div class="fm-stick-hints">
          <span><b>Pitch ↑↓</b> Move</span>
          <span><b>Roll →</b> Enter / Next</span>
          <span><b>Roll ←</b> Back / Prev</span>
        </div>
        <div class="fm-hold-meters">
          <div class="fm-hold-pill fm-hold-left" id="fm-hold-left">
            <span class="fm-hold-fill" id="fm-hold-left-fill"></span>
            <span class="fm-hold-label">Hold ← ${first ? 'Back' : 'Resume'}</span>
          </div>
          <div class="fm-hold-pill fm-hold-right" id="fm-hold-right">
            <span class="fm-hold-fill" id="fm-hold-right-fill"></span>
            <span class="fm-hold-label">Hold → Launch</span>
          </div>
        </div>
      </footer>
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

  // --- Fast Visual Drone Roster + Fixed-Width Prev/Next Selector ---
  const choose = get('#fm-choose');
  const roster = get('#fm-drone-roster');
  const launchButtons = root.querySelectorAll('[data-mode]');
  const rosterChips = [];
  for (const [i, { id, slot, config, key }] of drones.entries()) {
    const label = typeof id === 'number' ? 'Slot ' + slot : 'Library';
    choose.add(new Option(`${label} · ${config.name}${earned.has(key) ? ' ★ Circuit' : ''}`, String(i)));

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'fm-drone-chip';
    chip.setAttribute('role', 'option');
    chip.dataset.idx = String(i);
    chip.innerHTML = `<span class="fm-chip-name">${config.name}</span><small>${classForDrone(config)} · ${config.battery.cell_count}S</small>`;
    chip.addEventListener('click', () => selectCraftIndex(i));
    roster.appendChild(chip);
    rosterChips.push(chip);
  }
  choose.onchange = () => selectCraftIndex(choose.selectedIndex);

  function selectCraftIndex(nextIdx) {
    index = ((nextIdx % drones.length) + drones.length) % drones.length;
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
    for (let i = 0; i < rosterChips.length; i++) {
      const active = i === index;
      rosterChips[i].setAttribute('aria-selected', String(active));
      rosterChips[i].classList.toggle('active', active);
      if (active) rosterChips[i].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    menu.viewer?.show(config);
  }
  function pickCraft(delta) { selectCraftIndex(index + delta); }

  get('#fm-prev').onclick = () => pickCraft(-1);
  get('#fm-next').onclick = () => pickCraft(1);
  selectCraftIndex(index);

  import('./quad-preview.js').then(({ mountPreview }) => {
    if (menu?.root !== root) return;
    menu.viewer = mountPreview(get('#fm-preview'));
    menu.viewer.show(drones[index].config);
  }).catch(err => {
    console.warn('3D preview unavailable', err);
    get('#fm-preview').hidden = true;
  });

  // --- Truck Picker & Realism <-> Arcade Slider ---
  const arcadeSlider = get('#fm-arcade-slider');
  const arcadeOut = get('#fm-arcade-out');
  function applyArcade(nextVal) {
    arcadeVal = Math.max(0, Math.min(1, nextVal));
    if (arcadeSlider) arcadeSlider.value = String(Math.round(arcadeVal * 100));
    if (arcadeOut) arcadeOut.textContent = arcadeLabel(arcadeVal);
    const tc = getRuntime('fpvTruckCtrl');
    if (tc?.setArcadeFactor) tc.setArcadeFactor(arcadeVal);
    else saveTruckArcadePref(arcadeVal);
  }
  arcadeSlider?.addEventListener('input', () => applyArcade(Number(arcadeSlider.value) / 100));

  function selectTruck(id) {
    selectedTruckId = id;
    for (const btn of root.querySelectorAll('.fm-truck-pill')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.truck === id));
    }
    const tc = getRuntime('fpvTruckCtrl');
    if (tc?.selectPreset && tc.presetId !== id) tc.selectPreset(id);
  }
  for (const btn of root.querySelectorAll('.fm-truck-pill')) {
    btn.addEventListener('click', () => selectTruck(btn.dataset.truck));
  }
  get('#lc-drive-now')?.addEventListener('click', () => {
    const tc = getRuntime('fpvTruckCtrl');
    if (tc?.selectPreset && tc.presetId !== selectedTruckId) tc.selectPreset(selectedTruckId);
    dismiss();
    host.resume();
    getRuntime('fpvToggleTruck')?.(true);
  });

  // --- Controls & Preferences Header ---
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

  const smoothCamBtn = get('#lc-smooth-cam');
  const syncSmoothCamBtn = (on) => {
    if (!smoothCamBtn) return;
    smoothCamBtn.setAttribute('aria-pressed', String(Boolean(on)));
    smoothCamBtn.textContent = on ? 'Smooth cam: ON' : 'Smooth cam: OFF';
  };
  syncSmoothCamBtn(getRuntime('fpvRenderer')?.areCameraTransitionsEnabled?.() ?? loadSmoothCameraPref());
  smoothCamBtn?.addEventListener('click', () => {
    const renderer = getRuntime('fpvRenderer');
    const next = renderer?.toggleCameraTransitions
      ? renderer.toggleCameraTransitions()
      : (() => {
        const flipped = !loadSmoothCameraPref();
        saveSmoothCameraPref(flipped);
        return flipped;
      })();
    syncSmoothCamBtn(next);
  });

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
    updateCrumb();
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

  // --- Controller Tree Navigation (Pitch ↑↓ Move · Roll → Enter · Roll ← Back · Long Hold → Launch · Long Hold ← Close) ---
  const crumbEl = get('#fm-tree-crumb');
  const holdLeftEl = get('#fm-hold-left');
  const holdRightEl = get('#fm-hold-right');
  const holdLeftFill = get('#fm-hold-left-fill');
  const holdRightFill = get('#fm-hold-right-fill');

  // Ordered navigable tree sections:
  // 0: Flight Modes | 1: Drone Roster | 2: Flying Sites | 3: Pickup Truck & Physics
  const TREE_BRANCHES = [
    {
      name: 'Flight Modes',
      items: () => Array.from(root.querySelectorAll('#fm-mode-panel [data-mode]')),
      onActivate: (el) => el.click(),
    },
    {
      name: 'Drone Hangar',
      items: () => rosterChips,
      onActivate: (el) => {
        el.click();
        treeBranch = 0; // Jump back to Flight Modes so Roll → launches!
        treeIdx = 0;
        syncTreeFocus();
      },
    },
    {
      name: 'Flying Site',
      items: () => Array.from(root.querySelectorAll('.fm-site')),
      onActivate: (el) => {
        el.click();
        treeBranch = 0;
        treeIdx = 0;
        syncTreeFocus();
      },
    },
    {
      name: 'Truck & Physics',
      items: () => [
        ...Array.from(root.querySelectorAll('.fm-truck-pill')),
        arcadeSlider,
        get('#lc-drive-now'),
        smoothCamBtn,
      ].filter(Boolean),
      onActivate: (el) => {
        if (el === arcadeSlider) applyArcade(arcadeVal + 0.05);
        else el.click();
      },
      onStepLeft: (el) => {
        if (el === arcadeSlider) {
          applyArcade(arcadeVal - 0.05);
          return true;
        }
        return false;
      },
    },
  ];

  let treeBranch = 0;
  let treeIdx = 0;
  let focusedEl = null;

  function updateCrumb() {
    if (!crumbEl) return;
    if (!controls.hidden) {
      crumbEl.textContent = 'Controls & Radio · Roll ← Back';
      return;
    }
    const b = TREE_BRANCHES[treeBranch];
    crumbEl.textContent = `${b.name} (${treeBranch + 1}/${TREE_BRANCHES.length}) · Roll ← Section`;
  }

  function syncTreeFocus() {
    if (focusedEl) focusedEl.classList.remove('fm-stick-focus');
    focusedEl = null;
    if (!controls.hidden) {
      updateCrumb();
      return;
    }
    const b = TREE_BRANCHES[treeBranch];
    const list = b.items();
    if (!list.length) return;
    treeIdx = ((treeIdx % list.length) + list.length) % list.length;
    focusedEl = list[treeIdx];
    focusedEl.classList.add('fm-stick-focus');
    focusedEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    // Live preview when scrubbing across Drone Hangar or Flying Sites!
    if (treeBranch === 1 && focusedEl.dataset?.idx != null) {
      selectCraftIndex(Number(focusedEl.dataset.idx));
    } else if (treeBranch === 2 && focusedEl.dataset?.site) {
      selectSite(focusedEl.dataset.site);
    }
    updateCrumb();
  }
  syncTreeFocus();

  const stickNav = new StickNavController({
    isSliderFocused: () => focusedEl === arcadeSlider,
    onMove: (delta) => {
      if (!controls.hidden) return;
      const list = TREE_BRANCHES[treeBranch].items();
      if (!list.length) return;
      const next = treeIdx + delta;
      if (next < 0) {
        // Wrap smoothly into previous tree branch
        treeBranch = (treeBranch - 1 + TREE_BRANCHES.length) % TREE_BRANCHES.length;
        treeIdx = Math.max(0, TREE_BRANCHES[treeBranch].items().length - 1);
      } else if (next >= list.length) {
        // Wrap smoothly into next tree branch
        treeBranch = (treeBranch + 1) % TREE_BRANCHES.length;
        treeIdx = 0;
      } else {
        treeIdx = next;
      }
      syncTreeFocus();
    },
    onRight: () => {
      if (!controls.hidden) return;
      const b = TREE_BRANCHES[treeBranch];
      if (focusedEl) b.onActivate(focusedEl);
    },
    onLeft: () => {
      if (!controls.hidden) {
        showControls(false);
        return;
      }
      const b = TREE_BRANCHES[treeBranch];
      if (focusedEl && b.onStepLeft?.(focusedEl)) return;
      // Short Roll Left cycles cleanly between root sections (Modes -> Truck -> Sites -> Hangar)
      treeBranch = (treeBranch + 1) % TREE_BRANCHES.length;
      treeIdx = 0;
      syncTreeFocus();
    },
    onLongRight: () => {
      // Long Hold Right = Confirm / Launch immediately!
      if (!controls.hidden) {
        showControls(false);
        return;
      }
      if (treeBranch === 3) {
        get('#lc-drive-now')?.click();
      } else {
        const modeBtn = (focusedEl?.dataset?.mode ? focusedEl : get('#fm-mode-panel [data-mode]'));
        if (modeBtn && !modeBtn.disabled) launch(modeBtn.dataset.mode);
      }
    },
    onLongLeft: () => {
      // Long Hold Left = Exit / Discard / Resume!
      if (!controls.hidden) {
        showControls(false);
      } else if (!first) {
        dismiss();
        host.resume();
      } else {
        treeBranch = 0;
        treeIdx = 0;
        syncTreeFocus();
      }
    },
    onHoldProgress: ({ dir, progress }) => {
      if (holdLeftFill) holdLeftFill.style.transform = `scaleX(${dir === 'left' ? progress : 0})`;
      if (holdRightFill) holdRightFill.style.transform = `scaleX(${dir === 'right' ? progress : 0})`;
      holdLeftEl?.classList.toggle('active', dir === 'left' && progress > 0.02);
      holdRightEl?.classList.toggle('active', dir === 'right' && progress > 0.02);
    },
  });

  // Poll active controller at 60 fps while the menu is open
  let lastStickMs = typeof performance !== 'undefined' ? performance.now() : 0;
  function pollMenuStick(nowMs) {
    if (menu?.root !== root) return;
    const dtMs = Math.max(4, Math.min(60, nowMs - lastStickMs));
    lastStickMs = nowMs;
    const gp = getActiveGamepad();
    if (gp) {
      const { pitch, roll } = readMenuStickAxes(gp, getControllerMapping());
      stickNav.step(pitch, roll, dtMs);
    }
    menu.stickRaf = requestAnimationFrame(pollMenuStick);
  }
  if (typeof requestAnimationFrame === 'function') {
    menu.stickRaf = requestAnimationFrame(pollMenuStick);
  }

  root.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      if (!controls.hidden) showControls(false);
      else dismiss();
      return;
    }
    // Mirror stick tree navigation onto keyboard arrows when not focused inside select/input
    const tag = e.target?.tagName;
    if (tag === 'SELECT' || tag === 'INPUT' || e.target?.id === 'fm-preview') return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      stickNav.cb.onMove(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      stickNav.cb.onMove(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stickNav.cb.onRight();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stickNav.cb.onLeft();
    }
  });
}
