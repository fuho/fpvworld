// FPV Filter Lab (/filterlab): tune the video-link filters live with an MPK
// Mini against a real FPV feed. A lightweight 3D scene (the real Renderer, one
// drone, a looping scripted flythrough) drives the exact filter the sim uses,
// so lens distortion, AGC, occlusion-driven signal and per-mode drama all read
// against real motion. On-screen knobs mirror the hardware and double as
// sliders; a manual signal slider sweeps the whole degradation arc; copy-as-code
// bakes a tuning into FILTER_PARAMS.

import {
  FILTER_PARAMS, setFilterParam, setFilterParams, getFilterParamValues, resetFilterParams,
} from '../fpv-filter.js';
import { initWasm, getSim, listPresets } from '../wasm-bridge.js';
import { Renderer } from '../renderer.js';
import { buildWorldLayout } from '../world-layout.js';
import { MidiInput, DEFAULT_MAP } from '../audiolab/midi.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const PRESETS_KEY = 'fpvsim.filterlab.presets';
const SNAPSHOT_KEY = 'fpvsim.filterlab.snapshots';
const TAKEOVER_KEY = 'fpvsim.filterlab.takeover';
const PAGE = 8; // knobs per bank (one MPK row)

// Pads are filter-lab specific (mode + signal + snapshots + bank + copy).
const PAD_ACTIONS = [
  { id: 'mode', label: 'Mode A/D' },
  { id: 'signalMode', label: 'Sig Auto/Man' },
  { id: 'recallA', label: 'Recall A' },
  { id: 'recallB', label: 'Recall B' },
  { id: 'storeA', label: 'Store A' },
  { id: 'storeB', label: 'Store B' },
  { id: 'bank', label: 'Next Bank' },
  { id: 'reset', label: 'Reset' },
  { id: 'copyCode', label: 'Copy Code' },
];
const FILTER_DEFAULT_MAP = {
  knobs: { ...DEFAULT_MAP.knobs },
  pads: {
    36: 'mode', 37: 'signalMode', 38: 'recallA', 39: 'recallB',
    40: 'storeA', 41: 'storeB', 42: 'bank', 43: 'reset', 44: 'copyCode',
  },
};

let renderer = null;
let sim = null;
let droneId = null;
let droneConfig = null;
const crafts = {}; // preset name -> DroneConfig

let mode = 'digital';      // lab toggles digital <-> analog
let bank = 0;
let signalMode = 'auto';   // 'auto' | 'manual'
let manualSignal = 1;
let flying = true;         // scripted flythrough advancing
let running = true;        // rAF loop renders (paused while a frame is pinned)
let flyT = 0;

let softTakeover = false;
try { softTakeover = localStorage.getItem(TAKEOVER_KEY) === '1'; } catch { /* no storage */ }
let pickup = new Array(8).fill(false);
let lastKnob = new Array(8).fill(null);

// Params visible for the current mode: shared (camera/lens) + the active mode's.
const visibleParams = () => FILTER_PARAMS.filter((p) => p.scope === 'shared' || p.scope === mode);
const bankCount = () => Math.max(1, Math.ceil(visibleParams().length / PAGE));
const bankParams = () => visibleParams().slice(bank * PAGE, bank * PAGE + PAGE);

// ---------------------------------------------------------------- knobs UI

function renderKnobs() {
  const grid = $('knob-grid');
  grid.innerHTML = '';
  bankParams().forEach((p, slot) => {
    const cc = midi.ccForSlot(slot);
    const cell = document.createElement('div');
    cell.className = 'knob-cell';
    cell.id = `knob-${slot}`;
    cell.innerHTML = `
      <div class="k-label">${p.label}</div>
      <div class="k-value">—</div>
      <input type="range" min="0" max="1" step="0.001">
      <div class="k-cc"><span>K${slot + 1}${cc !== null ? ` · CC${cc}` : ''}</span>
        <span class="k-learn" title="MIDI learn">&#9678;</span></div>`;
    cell.querySelector('input').addEventListener('input', (e) => onKnob(slot, Number(e.target.value), true));
    cell.querySelector('.k-learn').addEventListener('click', () => {
      document.querySelectorAll('.knob-cell').forEach((c) => c.classList.remove('learning'));
      cell.classList.add('learning');
      midi.learnKnob(slot);
    });
    grid.appendChild(cell);
  });
  $('bank-label').textContent = `Bank ${bank + 1}/${bankCount()}`;
  refreshKnobValues();
}

function refreshKnobValues() {
  const values = getFilterParamValues();
  bankParams().forEach((p, slot) => {
    const cell = $(`knob-${slot}`);
    if (!cell) return;
    const v = values[p.id];
    cell.querySelector('.k-value').textContent =
      p.max >= 100 ? v.toFixed(0) : v.toFixed(p.max - p.min < 0.5 ? 3 : 2);
    const slider = cell.querySelector('input');
    if (document.activeElement !== slider) slider.value = (v - p.min) / (p.max - p.min);
    cell.classList.toggle('pickup', softTakeover && !pickup[slot]);
  });
}

// fromSlider: on-screen drag is the value, so it ignores soft-takeover; only
// hardware knobs (which can be anywhere) have to catch the current value first.
function onKnob(slot, v01, fromSlider = false) {
  const p = bankParams()[slot];
  if (!p) return;
  if (!fromSlider && softTakeover && !pickup[slot]) {
    const cur01 = (getFilterParamValues()[p.id] - p.min) / (p.max - p.min);
    const last = lastKnob[slot];
    const crossed = last !== null && (last - cur01) * (v01 - cur01) <= 0;
    if (crossed || Math.abs(v01 - cur01) < 0.04) pickup[slot] = true;
  }
  lastKnob[slot] = v01;
  if (fromSlider || !softTakeover || pickup[slot]) setFilterParam(p.id, p.min + v01 * (p.max - p.min));
  refreshKnobValues();
}

function paramsJumped() {
  pickup = pickup.map(() => false);
  lastKnob = lastKnob.map(() => null);
  refreshKnobValues();
}

function changeBank(b) {
  bank = (b + bankCount()) % bankCount();
  paramsJumped();
  renderKnobs();
}

// ----------------------------------------------------------------- pads UI

function renderPads() {
  const grid = $('pad-grid');
  grid.innerHTML = '';
  PAD_ACTIONS.forEach((a, i) => {
    const note = midi.noteForAction(a.id);
    const cell = document.createElement('div');
    cell.className = 'pad-cell';
    cell.id = `pad-${a.id}`;
    cell.innerHTML = `${i + 1} · ${a.label}
      <div class="p-note">${note !== null ? `note ${note}` : 'unbound'}
        <span class="p-learn" title="MIDI learn">&#9678;</span></div>`;
    cell.addEventListener('click', (e) => { if (!e.target.classList.contains('p-learn')) onPad(a.id); });
    cell.querySelector('.p-learn').addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.pad-cell').forEach((c) => c.classList.remove('learning'));
      cell.classList.add('learning');
      midi.learnPad(a.id);
    });
    grid.appendChild(cell);
  });
  refreshPadStates();
}

function refreshPadStates() {
  $('pad-mode')?.classList.toggle('on', mode === 'analog');
  $('pad-signalMode')?.classList.toggle('on', signalMode === 'manual');
}

function flashPad(actionId) {
  const cell = $(`pad-${actionId}`);
  if (!cell) return;
  cell.classList.add('hit');
  setTimeout(() => cell.classList.remove('hit'), 120);
}

function loadSnapshots() {
  try { return JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || '{}'); } catch { return {}; }
}

function onPad(actionId) {
  flashPad(actionId);
  const snaps = loadSnapshots();
  switch (actionId) {
    case 'mode': setMode(mode === 'digital' ? 'analog' : 'digital'); break;
    case 'signalMode': setSignalMode(signalMode === 'auto' ? 'manual' : 'auto'); break;
    case 'recallA': if (snaps.A) { setFilterParams(snaps.A); paramsJumped(); } break;
    case 'recallB': if (snaps.B) { setFilterParams(snaps.B); paramsJumped(); } break;
    case 'storeA':
    case 'storeB': {
      snaps[actionId === 'storeA' ? 'A' : 'B'] = getFilterParamValues();
      try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snaps)); } catch { /* quota */ }
      break;
    }
    case 'bank': changeBank(bank + 1); break;
    case 'reset': resetFilterParams(); paramsJumped(); break;
    case 'copyCode': copyCode(); break;
  }
}

// --------------------------------------------------------------- mode/signal

function setMode(m) {
  mode = m === 'analog' ? 'analog' : 'digital';
  bank = 0;
  renderer.fpvFilter.mode = mode;
  renderer.fpvFilter._camValid = false;
  $('btn-mode-digital').classList.toggle('active', mode === 'digital');
  $('btn-mode-analog').classList.toggle('active', mode === 'analog');
  $('feed-mode').textContent = mode === 'analog' ? 'Analog' : 'Digital';
  renderKnobs();
  refreshPadStates();
}

function applySignal() {
  renderer.setLinkOverride(signalMode === 'manual' ? { signal: manualSignal } : {});
}

function setSignalMode(s) {
  signalMode = s === 'manual' ? 'manual' : 'auto';
  $('btn-signal-mode').textContent = signalMode === 'manual' ? 'Manual' : 'Auto';
  $('btn-signal-mode').classList.toggle('active', signalMode === 'manual');
  $('signal-slider').disabled = signalMode !== 'manual';
  applySignal();
  refreshPadStates();
}

// ---------------------------------------------------------------- presets

function loadPresets() {
  try { return JSON.parse(localStorage.getItem(PRESETS_KEY) || '{}'); } catch { return {}; }
}

function renderPresets() {
  const presets = loadPresets();
  const list = $('preset-list');
  list.innerHTML = '';
  for (const name of Object.keys(presets).sort()) {
    const row = document.createElement('div');
    row.className = 'preset-item';
    row.innerHTML = `<span class="p-name">${name}</span><span class="p-del">&times;</span>`;
    row.querySelector('.p-name').addEventListener('click', () => { setFilterParams(presets[name]); paramsJumped(); });
    row.querySelector('.p-del').addEventListener('click', () => {
      delete presets[name];
      try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch { /* quota */ }
      renderPresets();
    });
    list.appendChild(row);
  }
}

function savePreset() {
  const name = $('preset-name').value.trim() || `tuning ${new Date().toISOString().slice(0, 16)}`;
  const presets = loadPresets();
  presets[name] = getFilterParamValues();
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch { /* quota */ }
  $('preset-name').value = '';
  renderPresets();
}

function copyCode() {
  const v = getFilterParamValues();
  const lines = FILTER_PARAMS.map((p) => `  ${p.id}: ${Number(v[p.id].toFixed(4))},`);
  navigator.clipboard?.writeText(`// filterlab tuning — paste as FILTER_PARAMS defaults\n{\n${lines.join('\n')}\n}\n`);
}

// ---------------------------------------------------------- scene / flythrough

// Pure pose for flythrough time `t`: a slow level orbit around the settlement,
// body facing the tangent so the camera sweeps the scene (sun in/out for AGC,
// buildings occluding for the auto signal). Physics frame: x east, y north, z up.
function flythroughPose(t) {
  const w = 0.25, R = 28, cz = 7;
  const ang = t * w;
  const pos = { x: R * Math.cos(ang), y: R * Math.sin(ang), z: cz };
  const vel = { x: -R * w * Math.sin(ang), y: R * w * Math.cos(ang), z: 0 };
  const psi = Math.atan2(vel.y, vel.x) - Math.PI / 2; // body +y faces velocity
  const orientation = { x: 0, y: 0, z: Math.sin(psi / 2), w: Math.cos(psi / 2) };
  const nominalV = droneConfig.battery.cell_count * 3.9;
  const maxRpm = nominalV * droneConfig.motors[0].kv;
  const rpm = maxRpm * 0.35;
  const motors = [0, 1, 2, 3].map(() => ({ current_rpm: rpm, target_rpm: rpm, thrust: 1 }));
  return {
    position: pos, orientation, linear_velocity: vel,
    angular_velocity: { x: 0, y: 0, z: w }, motors, prop_damage: [0, 0, 0, 0],
    battery_voltage: nominalV, armed: true, crashed: false, on_ground: false,
  };
}

function updateReadout() {
  const sig = signalMode === 'manual' ? manualSignal : (renderer._signalSmoother?.value ?? 1);
  $('signal-readout').textContent = sig.toFixed(2);
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (running) {
    if (flying) {
      flyT += dt;
      renderer.updateDrone(droneId, flythroughPose(flyT), droneConfig);
    }
    renderer.render();
    updateReadout();
  }
  requestAnimationFrame(frame);
}

// Deterministic single-frame hooks for the contact-sheet tool: pin a fixed
// pose + shader clock so only the swept params change between cells.
const PIN_T = 3.0;
function pinFrame({ pose, time = 1000, seed = 1 } = {}) {
  running = false;
  flying = false;
  $('btn-fly').classList.remove('active');
  const st = pose ? { ...flythroughPose(PIN_T), ...pose } : flythroughPose(PIN_T);
  renderer.updateDrone(droneId, st, droneConfig);
  const override = { time, seed };
  if (signalMode === 'manual') override.signal = manualSignal;
  renderer.setLinkOverride(override);
}

function renderOnce() {
  // Never reuse a held/frozen frame for a sheet cell — render the pinned one.
  renderer.fpvFilter._frozen = false;
  renderer.fpvFilter._camValid = false;
  renderer.render();
  updateReadout();
}

function resume() {
  running = true;
  flying = true;
  $('btn-fly').classList.add('active');
  applySignal();
}

// ------------------------------------------------------------------- craft

function loadCraft(name) {
  if (droneId !== null) renderer.removeDrone(droneId);
  droneId = sim.add_drone(name);
  droneConfig = sim.get_drone_config(droneId);
  renderer.addDrone(droneId, droneConfig);
  renderer.setActiveDrone(droneId);
  renderer.setFpvCameraConfig(droneConfig.camera);
}

// --------------------------------------------------------------------- midi

const midi = new MidiInput({
  onKnob,
  onPad,
  onActivity: (text) => { $('midi-monitor').textContent = text; },
  onStatus: (text, ok) => {
    $('midi-status').textContent = text;
    $('midi-status').classList.toggle('connected', ok);
  },
  onMapChanged: () => { renderKnobs(); renderPads(); },
}, { storageKey: 'fpvsim.filterlab.midi', defaultMap: FILTER_DEFAULT_MAP });

function wireUi() {
  $('btn-mode-digital').addEventListener('click', () => setMode('digital'));
  $('btn-mode-analog').addEventListener('click', () => setMode('analog'));
  $('btn-fly').addEventListener('click', () => {
    running = true;
    flying = !flying;
    $('btn-fly').classList.toggle('active', flying);
    applySignal();
  });
  $('btn-bank-prev').addEventListener('click', () => changeBank(bank - 1));
  $('btn-bank-next').addEventListener('click', () => changeBank(bank + 1));
  const takeoverLabel = () => {
    $('btn-takeover').textContent = `Takeover: ${softTakeover ? 'ON' : 'OFF'}`;
    $('btn-takeover').classList.toggle('active', softTakeover);
  };
  takeoverLabel();
  $('btn-takeover').addEventListener('click', () => {
    softTakeover = !softTakeover;
    localStorage.setItem(TAKEOVER_KEY, softTakeover ? '1' : '0');
    paramsJumped();
    takeoverLabel();
  });
  $('btn-reset').addEventListener('click', () => { resetFilterParams(); paramsJumped(); });
  $('btn-signal-mode').addEventListener('click', () => setSignalMode(signalMode === 'auto' ? 'manual' : 'auto'));
  $('signal-slider').addEventListener('input', (e) => {
    manualSignal = Number(e.target.value);
    if (signalMode !== 'manual') setSignalMode('manual');
    applySignal();
    updateReadout();
  });
  $('btn-save-preset').addEventListener('click', savePreset);
  $('btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(getFilterParamValues(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'fpv-filter-tuning.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('btn-copy-code').addEventListener('click', copyCode);
  $('craft-select').addEventListener('change', (e) => loadCraft(e.target.value));

  // Cheap catch-all for value changes from presets/console.
  setInterval(refreshKnobValues, 250);
}

async function boot() {
  await initWasm();
  sim = getSim();

  // Enumerate craft configs (one drone is kept live; the rest just populate
  // the dropdown).
  for (const name of listPresets()) {
    const id = sim.add_drone(name);
    crafts[name] = sim.get_drone_config(id);
    sim.remove_drone(id);
  }
  const select = $('craft-select');
  for (const name of Object.keys(crafts)) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = `Craft: ${crafts[name].name || name}`;
    select.appendChild(opt);
  }

  const canvas = $('filterlab-canvas');
  renderer = new Renderer(canvas);
  renderer.addLaunchPad(sim.get_launch_pad());
  // Fixed high-summer midday sun: bright, consistent light for tuning (the sim
  // uses real time, but a dark night feed is useless here) and reproducible
  // across contact-sheet runs.
  renderer.setSunDate(new Date(2026, 5, 21, 13, 30, 0));

  const layout = buildWorldLayout(sim.get_terrain(), sim);
  sim.set_terrain_from_json(JSON.stringify(layout.roadTerrain));
  renderer.addTerrain(sim.get_terrain());
  renderer.scene.add(layout.group);
  if (layout.inlandLakes) {
    for (const lake of layout.inlandLakes) {
      renderer.scene.add(lake.group);
    }
  }
  renderer.setLinkWorld({
    station: { x: 0, y: 0, z: sim.get_launch_pad().top_m },
    colliders: layout.colliders,
  });

  const firstCraft = Object.keys(crafts)[0];
  select.value = firstCraft;
  loadCraft(firstCraft);

  renderer.fpvFilter.mode = mode;
  setMode(mode);
  setSignalMode('auto');

  wireUi();
  renderPads();
  renderPresets();
  midi.connect();

  // Debug / Playwright handle (also the contact-sheet tool's API).
  window.fpvFilterLab = {
    setMode,
    setParam: setFilterParam,
    setParams: setFilterParams,
    getParams: getFilterParamValues,
    setSignal: (v) => { manualSignal = clamp(v, 0, 1); setSignalMode('manual'); applySignal(); updateReadout(); },
    setSignalMode,
    pinFrame,
    renderOnce,
    resume,
    canvas: () => canvas,
    midi,
  };

  requestAnimationFrame(frame);
}

boot();
