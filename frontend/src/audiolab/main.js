// FPV Audio Lab (/audiolab): WAM/VST-style plugin rack for Motor Synth (Banks A/B)
// and Wind Synth (Bank C). Supports live telemetry playback (Betaflight .bfl/.bbl
// or synthetic profiles), CC0 field-recording A/B comparison with RMS matching,
// rotary knob controls with units/log taper, MIDI learn, and versioned patch export.

import {
  AUDIO_PARAMS, MOTOR_PLUGIN_DESCRIPTOR, setAudioParam, setAudioParams, getAudioParamValues,
  PREVIOUS_TONE, beginMotorPreview, applyMotorPreview, followMotorMix, enableMotorAudio, toggleMotorAudio, isMotorAudioEnabled,
  updateMotorAudio, createAnalyser, getAudioContext, setSynthMonitorGain,
} from '../motor-audio.js';
import {
  WIND_PARAMS, WIND_PLUGIN_DESCRIPTOR, setWindParam, setWindParams, getWindParamValues, resetWindParams,
  beginWindPreview, applyWindPreview, followWindMix, enableWindAudio, isWindAudioEnabled, toggleWindAudio,
  updateWindAudio, createWindAnalyser, getWindAudioContext, setWindMonitorGain,
} from '../wind-audio.js';
import {
  normalizeParam, denormalizeParam, formatParamValue, serializePatch, deserializePatch,
} from '../audio-plugin.js';
import { initWasm, getSim, listPresets } from '../wasm-bridge.js';
import { parse_blackbox } from '@wasm/fpv_physics.js';
import { Transport, blackboxToLog, retargetLog, makeDemoLog } from './player.js';
import { MidiInput, PAD_ACTIONS } from './midi.js';
import { listJsonDrones, getJsonDrone } from '../drone-library.js';
import { spectrumBands, clipLevels, matchGain, RECORDINGS, WIND_RECORDINGS, comparisonLog } from './matching.js';
import { PROFILES, makeProfileLog } from './profiles.js';

const $ = (id) => document.getElementById(id);
const MOTOR_COLORS = ['#4cc9f0', '#f72585', '#ffd166', '#90e039'];
const SNAPSHOT_KEY = 'fpvsim.audiolab.snapshots';
const PRESETS_KEY = 'fpvsim.audiolab.presets';
const WIND_PRESETS_KEY = 'fpvsim.audiolab.windPresets';

let appliedMotor = beginMotorPreview();
let appliedWind = beginWindPreview();
let undoMotor = null;
let undoWind = null;
let saveError = false;

const transport = new Transport();
const crafts = {};            // preset name -> DroneConfig
let craftName = null;
let bank = 0;                 // 0 = Motor A, 1 = Motor B, 2 = Wind C
let bblLog = null;
let heldNotes = new Map();
let lastState = null;

// Motor & Wind analysers/buffers
let motorAnalyser = null;
let motorAnalyserBuf = null;
let motorScopeBuf = null;
let windAnalyser = null;
let windAnalyserBuf = null;
let windScopeBuf = null;

// Wind live test-drive parameters
const windDrive = { airspeed: 12, ambient: 7.5, propwash: 0, layerMotors: false };

const TAKEOVER_KEY = 'fpvsim.audiolab.takeover';
let softTakeover = false;
try { softTakeover = localStorage.getItem(TAKEOVER_KEY) === '1'; } catch { /* no storage */ }
let pickup = Array(10).fill(false);
let lastKnob = Array(10).fill(null);

// Reference recording for real-vs-synth A/B (lives on motor AudioContext).
let refBuffer = null;
let refSource = null;
let refGain = null;
let refAnalyser = null;
let refSpecBuf = null;
let monitoringRef = false;

const isWindMode = () => bank === 2;
const activeDescriptor = () => isWindMode() ? WIND_PLUGIN_DESCRIPTOR : MOTOR_PLUGIN_DESCRIPTOR;
const craft = () => crafts[craftName];
const cells = () => craft().battery.cell_count;
const kv = () => craft().motors[0].kv;
const nominalV = () => cells() * 3.9;
const ALL_PARAMS = [...AUDIO_PARAMS, ...WIND_PARAMS];
const bankParams = () => ALL_PARAMS.filter((p) => p.bank === bank);

function getBankParamValues() {
  return isWindMode() ? getWindParamValues() : getAudioParamValues();
}
function setBankParam(id, value) {
  if (isWindMode()) setWindParam(id, value);
  else setAudioParam(id, value);
}
function resetBankParams() {
  if (isWindMode()) resetWindParams();
  else for (const p of bankParams()) setAudioParam(p.id, p.def);
}

// ---------------------------------------------------------------- SVG rotary dial

const DIAL_R = 16;
const DIAL_CIRC = 2 * Math.PI * DIAL_R;
const DIAL_ARC = DIAL_CIRC * 0.75; // 270-degree VST knob sweep

function dialSvgMarkup() {
  return `<svg class="k-dial" viewBox="0 0 42 42" aria-hidden="true">
    <circle cx="21" cy="21" r="${DIAL_R}" fill="#0d1117" stroke="#283240" stroke-width="3.2"
      stroke-dasharray="${DIAL_ARC.toFixed(2)} ${DIAL_CIRC.toFixed(2)}"
      transform="rotate(135 21 21)" stroke-linecap="round"/>
    <circle class="k-arc" cx="21" cy="21" r="${DIAL_R}" fill="none" stroke="#19f0a5" stroke-width="3.2"
      stroke-dasharray="0 ${DIAL_CIRC.toFixed(2)}"
      transform="rotate(135 21 21)" stroke-linecap="round"/>
    <line class="k-needle" x1="21" y1="21" x2="21" y2="9" stroke="#e6edf3" stroke-width="2" stroke-linecap="round"
      transform="rotate(-135 21 21)"/>
  </svg>`;
}

function updateDialSvg(cell, norm01) {
  const n = Math.max(0, Math.min(1, norm01));
  const arc = cell.querySelector('.k-arc');
  const needle = cell.querySelector('.k-needle');
  if (arc) arc.setAttribute('stroke-dasharray', `${(n * DIAL_ARC).toFixed(2)} ${DIAL_CIRC.toFixed(2)}`);
  if (needle) needle.setAttribute('transform', `rotate(${(-135 + n * 270).toFixed(1)} 21 21)`);
}

// ---------------------------------------------------------------- knobs UI

function renderKnobs() {
  const grid = $('knob-grid');
  grid.classList.toggle('wind-layout', isWindMode());
  grid.innerHTML = '';
  bankParams().forEach((p, slot) => {
    const cc = slot < 8 ? midi.ccForSlot(slot) : null;
    const cell = document.createElement('div');
    cell.className = 'knob-cell';
    cell.id = `knob-${slot}`;
    cell.innerHTML = `
      <div class="k-group">${p.group || ''}</div>
      <div class="k-label">${p.label}</div>
      ${dialSvgMarkup()}
      <div class="k-value">—</div>
      <input class="k-slider" type="range" aria-label="${p.label}" min="${p.min}" max="${p.max}" step="${(p.max - p.min) / 1000}">
      <div class="k-cc"><span>${slot < 8 ? `K${slot + 1}${cc !== null ? ` · CC${cc}` : ''}` : 'Rack'}</span>
        ${slot < 8 ? '<span class="k-learn" title="MIDI learn">&#9678;</span>' : ''}</div>`;

    const slider = cell.querySelector('.k-slider');
    slider.addEventListener('input', (e) => {
      setBankParam(p.id, Number(e.target.value));
      pickup[slot] = false;
      lastKnob[slot] = null;
      refreshKnobValues();
    });

    // Vertical drag on rotary dial + double-click resets param to default.
    const dial = cell.querySelector('.k-dial');
    dial.title = 'Drag vertically to adjust · Double-click to reset';
    dial.addEventListener('dblclick', () => {
      setBankParam(p.id, p.def);
      refreshKnobValues();
    });
    dial.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dial.setPointerCapture(e.pointerId);
      const startY = e.clientY;
      const startNorm = normalizeParam(p, getBankParamValues()[p.id]);
      const onMove = (ev) => {
        const delta = (startY - ev.clientY) / (ev.shiftKey ? 420 : 140);
        setBankParam(p.id, denormalizeParam(p, startNorm + delta));
        refreshKnobValues();
      };
      const onUp = () => {
        dial.removeEventListener('pointermove', onMove);
        dial.removeEventListener('pointerup', onUp);
        dial.removeEventListener('pointercancel', onUp);
      };
      dial.addEventListener('pointermove', onMove);
      dial.addEventListener('pointerup', onUp);
      dial.addEventListener('pointercancel', onUp);
    });

    const learn = cell.querySelector('.k-learn');
    if (learn) {
      learn.addEventListener('click', () => {
        document.querySelectorAll('.knob-cell').forEach((c) => c.classList.remove('learning'));
        cell.classList.add('learning');
        midi.learnKnob(slot);
      });
    }
    grid.appendChild(cell);
  });
  refreshKnobValues();
}

function refreshKnobValues() {
  const wind = isWindMode();
  const draft = wind ? getWindParamValues() : getAudioParamValues();
  const appliedRef = wind ? appliedWind : appliedMotor;
  const undoRef = wind ? undoWind : undoMotor;
  const dirty = Object.keys(draft).some((id) => draft[id] !== appliedRef[id]);
  const status = $('mix-state');
  status.textContent = saveError ? 'Storage unavailable' : dirty ? 'Preview only' : 'In sync with sim';
  status.classList.toggle('dirty', dirty);
  $('btn-apply').disabled = $('btn-discard').disabled = !dirty;
  $('btn-undo').disabled = !undoRef;

  const values = getBankParamValues();
  bankParams().forEach((p, slot) => {
    const cell = $(`knob-${slot}`);
    if (!cell) return;
    const v = values[p.id];
    cell.querySelector('.k-value').textContent = formatParamValue(p, v);
    cell.querySelector('.k-slider').value = v;
    updateDialSvg(cell, normalizeParam(p, v));
    cell.classList.toggle('pickup', softTakeover && slot < 8 && !pickup[slot]);
  });
}

function syncAudioRouting() {
  // Route monitoring cleanly between Motor Synth, Wind Synth, and Reference clip.
  const wind = isWindMode();
  if (isMotorAudioEnabled()) {
    const motorAudible = !monitoringRef && (!wind || windDrive.layerMotors);
    setSynthMonitorGain(motorAudible ? 1 : 0);
  }
  if (isWindAudioEnabled()) {
    const windAudible = !monitoringRef && wind;
    setWindMonitorGain(windAudible ? 1 : 0);
  }
  if (refGain && getAudioContext()) {
    refGain.gain.setTargetAtTime(monitoringRef ? refTrim : 0, getAudioContext().currentTime, 0.015);
  }
}

function setBank(b) {
  bank = b;
  pickup = pickup.map(() => false);
  lastKnob = lastKnob.map(() => null);
  const wind = isWindMode();
  $('bank-label').textContent = ['Bank A · Motor Core', 'Bank B · Motor Shaping', 'Bank C · Wind & Airflow'][bank] ?? `Bank ${bank}`;
  $('btn-bank-a').classList.toggle('active', bank === 0);
  $('btn-bank-b').classList.toggle('active', bank === 1);
  $('btn-bank-c')?.classList.toggle('active', bank === 2);

  $('tab-plugin-motor').classList.toggle('active', !wind);
  $('tab-plugin-motor').setAttribute('aria-selected', String(!wind));
  $('tab-plugin-wind').classList.toggle('active', wind);
  $('tab-plugin-wind').setAttribute('aria-selected', String(wind));

  const desc = activeDescriptor();
  $('plugin-meta').textContent = `${desc.id} · v${desc.version}`;
  $('mix-title').textContent = wind ? 'Wind mix' : 'Motor mix';
  $('btn-previous').hidden = wind;
  $('wind-drive-bar').classList.toggle('visible', wind);

  if (wind && isMotorAudioEnabled()) ensureWindAudio();
  syncAudioRouting();
  renderKnobs();
  renderPresets();
}

function onKnob(slot, v01) {
  const p = bankParams()[slot];
  if (!p) return;
  if (softTakeover && !pickup[slot]) {
    const cur01 = normalizeParam(p, getBankParamValues()[p.id]);
    const last = lastKnob[slot];
    const crossed = last !== null && (last - cur01) * (v01 - cur01) <= 0;
    if (crossed || Math.abs(v01 - cur01) < 0.04) pickup[slot] = true;
  }
  lastKnob[slot] = v01;
  if (!softTakeover || pickup[slot]) setBankParam(p.id, denormalizeParam(p, v01));
  refreshKnobValues();
}

function paramsJumped() {
  pickup = pickup.map(() => false);
  lastKnob = lastKnob.map(() => null);
  refreshKnobValues();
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
    cell.innerHTML = `${i < 8 ? i + 1 : `B${i - 7}`} · ${a.label}
      <div class="p-note">${note !== null ? `note ${note}` : 'unbound'}
        <span class="p-learn" title="MIDI learn">&#9678;</span></div>`;
    cell.addEventListener('click', (e) => { if (!e.target.closest('.p-learn')) onPad(a.id); });
    cell.querySelector('.p-learn').addEventListener('click', () => {
      document.querySelectorAll('.pad-cell').forEach((c) => c.classList.remove('learning'));
      cell.classList.add('learning');
      midi.learnPad(a.id);
    });
    grid.appendChild(cell);
  });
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
  const key = (slot) => (isWindMode() ? `W_${slot}` : slot);
  switch (actionId) {
    case 'playpause': playPause(); break;
    case 'restart':
      transport.restart();
      if (refBuffer) startRef();
      break;
    case 'refToggle': setMonitor(!monitoringRef); break;
    case 'recallA':
      if (snaps[key('A')]) {
        if (isWindMode()) setWindParams(snaps[key('A')]); else setAudioParams(snaps[key('A')]);
        paramsJumped();
      }
      break;
    case 'recallB':
      if (snaps[key('B')]) {
        if (isWindMode()) setWindParams(snaps[key('B')]); else setAudioParams(snaps[key('B')]);
        paramsJumped();
      }
      break;
    case 'storeA':
    case 'storeB': {
      snaps[key(actionId === 'storeA' ? 'A' : 'B')] = getBankParamValues();
      try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snaps)); } catch { /* quota */ }
      break;
    }
    case 'bank': setBank((bank + 1) % 3); break;
    case 'reset': resetBankParams(); paramsJumped(); break;
  }
}

// ------------------------------------------------------- instrument (keys)

function noteState() {
  const notes = [...heldNotes.entries()].slice(-4);
  const blades = craft().props.blade_count;
  const maxRpm = nominalV() * kv();
  const motors = [0, 1, 2, 3].map((m) => {
    const [note, vel] = notes[m % notes.length];
    const f = 440 * Math.pow(2, (note - 69) / 12);
    const rpm = (f / blades) * 60 * (1 + m * 0.004);
    return { current_rpm: rpm, target_rpm: rpm + vel * 0.125 * maxRpm };
  });
  return { battery_voltage: nominalV(), motors };
}

// ---------------------------------------------------------------- drawing

function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth * dpr, h = canvas.clientHeight * dpr;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return [w, h];
}

let timelineImage = null;

function drawTimelineBase() {
  const canvas = $('timeline-canvas');
  const [w, h] = fitCanvas(canvas);
  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const g = off.getContext('2d');
  g.fillStyle = '#0b0e12';
  g.fillRect(0, 0, w, h);
  const log = transport.log;
  if (log) {
    let maxRpm = 1;
    for (let m = 0; m < 4; m++) {
      for (let i = 0; i < log.rpm[m].length; i += 16) maxRpm = Math.max(maxRpm, log.rpm[m][i]);
    }
    maxRpm *= 1.05;
    for (let m = 0; m < 4; m++) {
      g.strokeStyle = MOTOR_COLORS[m];
      g.globalAlpha = 0.8;
      g.lineWidth = 1;
      g.beginPath();
      for (let x = 0; x < w; x++) {
        const i = Math.min(log.time.length - 1, Math.floor((x / w) * log.time.length));
        const y = h - (log.rpm[m][i] / maxRpm) * h;
        if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  timelineImage = off;
}

function drawTimeline() {
  const canvas = $('timeline-canvas');
  const g = canvas.getContext('2d');
  if (!timelineImage) drawTimelineBase();
  g.drawImage(timelineImage, 0, 0);
  if (transport.log) {
    const x = (transport.t / transport.duration) * canvas.width;
    g.strokeStyle = '#19f0a5';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, canvas.height);
    g.stroke();
  }
}

function mountMeters() {
  $('bands').innerHTML = ['80–500 Hz', '500 Hz–2 kHz', '2–6 kHz', '6–14 kHz'].map((label) =>
    `<div>${label}${['synth', 'field'].map((key) =>
      `<div class="meter ${key}"><i><b></b></i><span>—</span></div>`).join('')}</div>`).join('');
}

function drawMeters(key, bands) {
  $('bands').querySelectorAll('.' + key).forEach((el, i) => {
    el.querySelector('b').style.width = (bands?.[i] ?? 0) + '%';
    el.querySelector('span').textContent = bands ? Math.round(bands[i]) + '%' : '—';
  });
}

function activeAnalyser() {
  return isWindMode() && windAnalyser ? { an: windAnalyser, spec: windAnalyserBuf, scope: windScopeBuf }
    : motorAnalyser ? { an: motorAnalyser, spec: motorAnalyserBuf, scope: motorScopeBuf }
      : null;
}

function drawAnalyzer() {
  const active = activeAnalyser();
  if (!active) return;
  const { an, spec, scope: scopeData } = active;
  const canvas = $('analyzer-canvas');
  const [w, h] = fitCanvas(canvas);
  const g = canvas.getContext('2d');
  an.getFloatFrequencyData(spec);
  g.fillStyle = '#0b0e12';
  g.fillRect(0, 0, w, h);

  const sampleRate = an.context.sampleRate;
  const nyquist = sampleRate / 2;
  const fMin = 25, fMax = 16000;
  const xOf = (f) => (Math.log(f / fMin) / Math.log(fMax / fMin)) * w;
  const dbTop = -10, dbBot = -100;

  if (isWindMode()) {
    if (frameCount % 6 === 0) {
      $('rpm-readout').textContent =
        `Wind Synth · airspeed ${windDrive.airspeed.toFixed(1)} m/s · ambient ${windDrive.ambient.toFixed(1)} m/s · propwash ${Math.round(windDrive.propwash * 100)}%`;
    }
    // Reference markers for Buffet (80/250 Hz) and Rush band (rushLo..rushHi).
    const wp = getWindParamValues();
    for (const [f, col] of [[80, 'rgba(76,201,240,0.25)'], [wp.rushLo, 'rgba(25,240,165,0.25)'], [wp.rushHi, 'rgba(25,240,165,0.25)']]) {
      if (f < fMin || f > fMax) continue;
      g.strokeStyle = col;
      g.beginPath(); g.moveTo(xOf(f), 0); g.lineTo(xOf(f), h); g.stroke();
    }
  } else if (lastState) {
    const blades = craft().props.blade_count;
    const polePairs = craft().props.diameter_m < 0.06 ? 6 : 7;
    const meanRpm = lastState.motors.reduce((s, m) => s + m.current_rpm, 0) / 4;
    const rotHz = meanRpm / 60;
    if (frameCount % 6 === 0) {
      $('rpm-readout').textContent = Math.round(meanRpm).toLocaleString() + ' RPM · ' +
        Math.round(rotHz * blades) + ' Hz blade pass · ' + blades + ' blades · ' +
        lastState.battery_voltage.toFixed(1) + ' V';
    }
    for (let k = 1; k <= 5; k++) {
      const f = rotHz * blades * k;
      if (f < fMin || f > fMax) continue;
      g.strokeStyle = 'rgba(25, 240, 165, 0.25)';
      g.beginPath(); g.moveTo(xOf(f), 0); g.lineTo(xOf(f), h); g.stroke();
    }
    const eHz = rotHz * polePairs;
    if (eHz > fMin && eHz < fMax) {
      g.strokeStyle = 'rgba(240, 165, 25, 0.35)';
      g.beginPath(); g.moveTo(xOf(eHz), 0); g.lineTo(xOf(eHz), h); g.stroke();
    }
  }

  const trace = (buf, binCount, color, width) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    let started = false;
    for (let i = 1; i < binCount; i++) {
      const f = (i / binCount) * nyquist;
      if (f < fMin || f > fMax) continue;
      const x = xOf(f);
      const y = h - ((buf[i] - dbBot) / (dbTop - dbBot)) * h;
      if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
    }
    g.stroke();
  };

  let fieldBands = null;
  if (refAnalyser && refSource) {
    refAnalyser.getFloatFrequencyData(refSpecBuf);
    if (frameCount % 6 === 0) fieldBands = spectrumBands(refSpecBuf, sampleRate);
    const db = 20 * Math.log10(Math.max(1e-6, refTrim));
    for (let i = 0; i < refSpecBuf.length; i++) refSpecBuf[i] += db;
    trace(refSpecBuf, refAnalyser.frequencyBinCount, 'rgba(240, 165, 25, 0.85)', 1.2);
  }
  trace(spec, an.frequencyBinCount, '#19f0a5', 1.5);

  if (frameCount % 6 === 0) {
    drawMeters('synth', spectrumBands(spec, sampleRate));
    drawMeters('field', fieldBands);
  }

  g.fillStyle = '#6e7681';
  g.font = `${10 * (window.devicePixelRatio || 1)}px monospace`;
  for (const f of [40, 100, 500, 1000, 5000, 10000]) {
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, xOf(f) + 3, h - 4);
  }

  const scope = $('scope-canvas');
  const [sw, sh] = fitCanvas(scope);
  const sg = scope.getContext('2d');
  an.getFloatTimeDomainData(scopeData);
  if (frameCount % 5 === 0) updateTrim(scopeData);

  // Update live DAW output peak/RMS VU meter.
  if (frameCount % 3 === 0) {
    let peak = 0;
    for (let i = 0; i < scopeData.length; i += 4) {
      const a = Math.abs(scopeData[i]);
      if (a > peak) peak = a;
    }
    const db = peak > 1e-5 ? 20 * Math.log10(peak) : -Infinity;
    const pct = Number.isFinite(db) ? Math.max(0, Math.min(100, ((db + 54) / 54) * 100)) : 0;
    $('vu-fill').style.width = `${pct.toFixed(1)}%`;
    $('vu-db').textContent = Number.isFinite(db) ? `${db.toFixed(1)} dB` : '-∞ dB';
  }

  sg.fillStyle = '#0b0e12';
  sg.fillRect(0, 0, sw, sh);
  sg.strokeStyle = '#4cc9f0';
  sg.beginPath();
  for (let x = 0; x < sw; x++) {
    const v = scopeData[Math.floor((x / sw) * scopeData.length)];
    const y = sh / 2 - v * sh * 0.48;
    if (x === 0) sg.moveTo(x, y); else sg.lineTo(x, y);
  }
  sg.stroke();
}

// ---------------------------------------------------------------- presets

function presetStoreKey() { return isWindMode() ? WIND_PRESETS_KEY : PRESETS_KEY; }

function loadPresets() {
  try { return JSON.parse(localStorage.getItem(presetStoreKey()) || '{}'); } catch { return {}; }
}

function renderPresets() {
  const presets = loadPresets();
  const list = $('preset-list');
  list.innerHTML = '';
  for (const name of Object.keys(presets).sort()) {
    const row = document.createElement('div');
    row.className = 'preset-item';
    row.innerHTML = `<span class="p-name">${name}</span><span class="p-del">&times;</span>`;
    row.querySelector('.p-name').addEventListener('click', () => {
      if (isWindMode()) setWindParams(presets[name]);
      else setAudioParams(presets[name]);
      paramsJumped();
    });
    row.querySelector('.p-del').addEventListener('click', () => {
      delete presets[name];
      try { localStorage.setItem(presetStoreKey(), JSON.stringify(presets)); } catch { /* quota */ }
      renderPresets();
    });
    list.appendChild(row);
  }
}

function savePreset() {
  const name = $('preset-name').value.trim() || `${isWindMode() ? 'wind' : 'motor'} ${new Date().toISOString().slice(0, 16)}`;
  const presets = loadPresets();
  presets[name] = getBankParamValues();
  try { localStorage.setItem(presetStoreKey(), JSON.stringify(presets)); } catch { /* quota */ }
  $('preset-name').value = '';
  renderPresets();
}

async function importPatchFile(file) {
  try {
    const text = await file.text();
    const raw = JSON.parse(text);
    // Auto-switch plugin tab if the patch specifies a pluginId.
    if (raw?.pluginId === WIND_PLUGIN_DESCRIPTOR.id && !isWindMode()) setBank(2);
    else if (raw?.pluginId === MOTOR_PLUGIN_DESCRIPTOR.id && isWindMode()) setBank(0);
    const parsed = deserializePatch(raw, activeDescriptor());
    if (isWindMode()) setWindParams(parsed.params);
    else setAudioParams(parsed.params);
    paramsJumped();
    $('ref-info').textContent = `Loaded VST patch "${parsed.name}" into ${activeDescriptor().shortName}.`;
  } catch (err) {
    $('ref-info').textContent = `Could not import patch: ${err.message}`;
  }
}

// --------------------------------------------------------- reference audio

let comparison = null;
let loadId = 0, levels, refTrim = 1, synthPower = 0;

function updateTrim(scopeData) {
  if (!levels || !scopeData || (!transport.playing && !isWindMode())) return;
  let sum = 0;
  for (let i = 0; i < scopeData.length; i++) sum += scopeData[i] * scopeData[i];
  const power = sum / scopeData.length;
  if (power > 1e-8) synthPower = synthPower ? 0.91 * synthPower + 0.09 * power : power;
  refTrim = $('match').checked ? matchGain(levels, Math.sqrt(synthPower)) : 1;
  $('level-info').textContent = refTrim ? (20 * Math.log10(refTrim)).toFixed(1) + ' dB ref' : 'Silent';
  if (monitoringRef && refGain) refGain.gain.setTargetAtTime(refTrim, getAudioContext().currentTime, 0.08);
}

function stopRef() {
  if (!refSource) return;
  refSource.stop();
  refSource.disconnect();
  refSource = null;
}

function startRef() {
  if (!refBuffer || (!transport.playing && !isWindMode())) return;
  const ctx = getAudioContext();
  stopRef();
  if (!refGain) {
    refGain = ctx.createGain();
    refGain.gain.value = 0;
    refAnalyser = ctx.createAnalyser();
    refAnalyser.fftSize = 4096;
    refAnalyser.smoothingTimeConstant = 0.7;
    refSpecBuf = new Float32Array(refAnalyser.frequencyBinCount);
    refGain.connect(ctx.destination);
  }
  refSource = ctx.createBufferSource();
  refSource.buffer = refBuffer;
  refSource.loop = true;
  refSource.connect(refAnalyser);
  refSource.connect(refGain);
  refSource.start(0, transport.t % refBuffer.duration);
  refGain.gain.setTargetAtTime(monitoringRef ? refTrim : 0, ctx.currentTime, 0.015);
}

function setMonitor(ref) {
  monitoringRef = ref && !!refBuffer;
  syncAudioRouting();
  const btn = $('btn-ref-toggle');
  btn.textContent = monitoringRef ? 'Hear synth' : 'Hear recording';
  btn.classList.toggle('active', monitoringRef);
  btn.setAttribute('aria-pressed', String(monitoringRef));
}

async function loadRefFile(file, id = null) {
  const request = ++loadId;
  try {
    ensureAudio();
    const name = file?.name ?? $('recording').selectedOptions[0].textContent;
    $('ref-info').textContent = 'Loading ' + name;
    const source = file ?? await fetch('/audio/' + id + '.mp3');
    if (source.ok === false) throw new Error('Clip unavailable');
    const decoded = await getAudioContext().decodeAudioData(await source.arrayBuffer());
    if (request !== loadId) return;
    levels = clipLevels(decoded);
    refBuffer = decoded;
    synthPower = 0;
    refTrim = $('match').checked ? matchGain(levels, 0.065) : 1;
    const link = $('ref-source');
    link.hidden = !id;
    comparison = RECORDINGS[id] || WIND_RECORDINGS[id];
    $('pair-clip').hidden = !comparison;
    if (comparison) {
      if (comparison.kind === 'wind') {
        $('pair-clip').textContent = `Match Wind Synth · ${comparison.label}`;
      } else {
        $('pair-clip').textContent = 'Try synthetic RPM · ' + crafts[comparison.craft].name;
      }
      link.href = 'https://freesound.org/people/' + comparison.by + '/sounds/' + id + '/';
      link.textContent = comparison.by + ' · CC0 ↗';
    }
    $('ref-info').textContent = name + ' · ' + decoded.duration.toFixed(1) + ' s · orange spectrum';
    $('btn-ref-toggle').disabled = false;
    setMonitor(false);
    startRef();
  } catch (err) {
    if (request === loadId) $('ref-info').textContent = 'Could not load recording. ' + err.message;
  }
}

function loadFile(file) {
  if (/\.json$/i.test(file.name)) importPatchFile(file);
  else if (/\.(bbl|bfl|txt)$/i.test(file.name)) loadBblFile(file);
  else loadRefFile(file);
}

// ------------------------------------------------------------ log loading

function setLog(log) {
  transport.setLog(log);
  syncTransport();
  timelineImage = null;
  $('log-info').textContent =
    `${log.name} — ${transport.duration.toFixed(1)} s` +
    (log.craftName ? ` — ${log.craftName}` : '');
}

async function loadBblFile(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parse_blackbox(bytes);
    const match = Object.entries(crafts).find(([, c]) => c.name === parsed.craft_name);
    if (match) {
      craftName = match[0];
      $('craft-select').value = craftName;
    }
    bblLog = blackboxToLog(parsed, kv(), file.name);
    $('source-select').value = 'blackbox';
    setLog(bblLog);
  } catch (err) {
    $('log-info').textContent = `load failed: ${err.message || err}`;
  }
}

function applySource() {
  const src = $('source-select').value;
  if (src === 'demo') {
    setLog(makeDemoLog(nominalV() * kv(), cells()));
  } else if (src === 'profiles') {
    loadSelectedProfile();
  } else if (bblLog) {
    setLog(bblLog);
  } else {
    transport.playing = false;
    transport.setLog(null);
    syncTransport();
    timelineImage = null;
    $('log-info').textContent = 'no log loaded — drop a Betaflight .bfl/.bbl, press L in sim, or use Demo';
  }
}

function loadSelectedProfile() {
  const profileId = $('profile-select').value;
  try {
    const log = makeProfileLog(profileId, nominalV() * kv(), cells());
    setLog(log);
  } catch (err) {
    $('log-info').textContent = `profile error: ${err.message || err}`;
  }
}

// --------------------------------------------------------------- controls

function ensureWindAudio() {
  if (!isWindAudioEnabled()) {
    enableWindAudio();
  }
  if (!windAnalyser) {
    windAnalyser = createWindAnalyser();
    windAnalyserBuf = new Float32Array(windAnalyser.frequencyBinCount);
    windScopeBuf = new Float32Array(windAnalyser.fftSize);
  }
  syncAudioRouting();
}

function ensureAudio() {
  if (!isMotorAudioEnabled()) {
    enableMotorAudio();
    if (!motorAnalyser) {
      motorAnalyser = createAnalyser();
      motorAnalyserBuf = new Float32Array(motorAnalyser.frequencyBinCount);
      motorScopeBuf = new Float32Array(motorAnalyser.fftSize);
    }
  }
  if (isWindMode()) ensureWindAudio();
  syncAudioRouting();
  $('btn-audio').textContent = 'Audio: ON';
  $('btn-audio').classList.add('active');
}

function playPause() {
  ensureAudio();
  if (!transport.log) applySource();
  transport.toggle();
  syncTransport();
}

function syncTransport() {
  if (transport.playing || isWindMode()) startRef();
  else stopRef();
  $('btn-play').innerHTML = transport.playing ? '&#10074;&#10074; Pause' : '&#9654; Play';
}

function applyWindDrivePreset(airspeed, ambient, propwash) {
  windDrive.airspeed = airspeed;
  windDrive.ambient = ambient;
  windDrive.propwash = propwash;
  $('wd-airspeed').value = airspeed;
  $('wd-ambient').value = ambient;
  $('wd-propwash').value = propwash;
  $('wd-air-val').textContent = `${airspeed.toFixed(1)} m/s`;
  $('wd-amb-val').textContent = `${ambient.toFixed(1)} m/s`;
  $('wd-pw-val').textContent = `${Math.round(propwash * 100)}%`;
}

const midi = new MidiInput({
  onKnob,
  onPad,
  onNoteOn: (note, vel) => { ensureAudio(); heldNotes.set(note, vel); },
  onNoteOff: (note) => heldNotes.delete(note),
  onBend: (b) => { transport.bend = Math.pow(2, b); },
  onActivity: (text) => { $('midi-monitor').textContent = text; },
  onStatus: (text, ok) => {
    $('midi-status').textContent = ok ? text : 'Retry MIDI';
    $('midi-status').title = text;
    $('midi-status').classList.toggle('connected', ok);
  },
  onMapChanged: () => { renderKnobs(); renderPads(); },
});

function wireUi() {
  $('btn-audio').addEventListener('click', () => {
    if (isMotorAudioEnabled()) {
      toggleMotorAudio();
      if (isWindAudioEnabled()) toggleWindAudio();
      $('btn-audio').textContent = 'Audio: OFF';
      $('btn-audio').classList.remove('active');
    } else {
      ensureAudio();
    }
  });
  $('btn-play').addEventListener('click', playPause);
  $('btn-loop').addEventListener('click', () => {
    transport.loop = !transport.loop;
    $('btn-loop').classList.toggle('active', transport.loop);
  });
  $('speed').addEventListener('input', (e) => { transport.speed = Number(e.target.value); });

  $('tab-plugin-motor').addEventListener('click', () => { if (isWindMode()) setBank(0); });
  $('tab-plugin-wind').addEventListener('click', () => { setBank(2); ensureAudio(); ensureWindAudio(); });
  $('btn-bank-a').addEventListener('click', () => setBank(0));
  $('btn-bank-b').addEventListener('click', () => setBank(1));
  $('btn-bank-c')?.addEventListener('click', () => { setBank(2); if (isMotorAudioEnabled()) ensureWindAudio(); });

  // Wind test-drive controls
  $('wd-airspeed').addEventListener('input', (e) => {
    windDrive.airspeed = Number(e.target.value);
    $('wd-air-val').textContent = `${windDrive.airspeed.toFixed(1)} m/s`;
  });
  $('wd-ambient').addEventListener('input', (e) => {
    windDrive.ambient = Number(e.target.value);
    $('wd-amb-val').textContent = `${windDrive.ambient.toFixed(1)} m/s`;
  });
  $('wd-propwash').addEventListener('input', (e) => {
    windDrive.propwash = Number(e.target.value);
    $('wd-pw-val').textContent = `${Math.round(windDrive.propwash * 100)}%`;
  });
  $('wind-with-motors').addEventListener('change', (e) => {
    windDrive.layerMotors = e.target.checked;
    syncAudioRouting();
  });
  $('btn-wind-gust').onclick = () => { ensureAudio(); ensureWindAudio(); applyWindDrivePreset(4, 7.5, 0); };
  $('btn-wind-buffet').onclick = () => { ensureAudio(); ensureWindAudio(); applyWindDrivePreset(12, 11, 0.5); };
  $('btn-wind-rush').onclick = () => { ensureAudio(); ensureWindAudio(); applyWindDrivePreset(22, 3, 0); };

  const takeoverLabel = () => {
    $('btn-takeover').textContent = `Takeover: ${softTakeover ? 'ON' : 'OFF'}`;
    $('btn-takeover').classList.toggle('active', softTakeover);
  };
  takeoverLabel();
  $('btn-takeover').addEventListener('click', () => {
    softTakeover = !softTakeover;
    localStorage.setItem(TAKEOVER_KEY, softTakeover ? '1' : '0');
    if (softTakeover) paramsJumped(); else refreshKnobValues();
    takeoverLabel();
  });

  function recall(mix) {
    if (isWindMode()) setWindParams(mix);
    else setAudioParams(mix);
    paramsJumped();
  }
  function apply() {
    if (isWindMode()) {
      try {
        undoWind = appliedWind;
        appliedWind = applyWindPreview();
        saveError = false;
      } catch { saveError = true; }
    } else {
      saveError = !applyMotorPreview();
      if (!saveError) {
        undoMotor = appliedMotor;
        appliedMotor = getAudioParamValues();
      }
    }
    refreshKnobValues();
  }

  followMotorMix((next) => {
    appliedMotor = next;
    undoMotor = null;
    if (!isWindMode()) paramsJumped();
  });
  followWindMix((next) => {
    appliedWind = next;
    undoWind = null;
    if (isWindMode()) paramsJumped();
  });

  $('btn-reset').onclick = () => { resetBankParams(); paramsJumped(); };
  $('btn-natural').onclick = () => {
    if (isWindMode()) recall(Object.fromEntries(WIND_PARAMS.filter((p) => p.id !== 'wVolume').map((p) => [p.id, p.def])));
    else recall(Object.fromEntries(AUDIO_PARAMS.filter((p) => p.id !== 'volume').map((p) => [p.id, p.def])));
  };
  $('btn-previous').onclick = () => recall(PREVIOUS_TONE);
  $('btn-apply').onclick = apply;
  $('btn-discard').onclick = () => recall(isWindMode() ? appliedWind : appliedMotor);
  $('btn-undo').onclick = () => {
    const prev = isWindMode() ? undoWind : undoMotor;
    if (!prev) return;
    recall(prev);
    apply();
    if (!saveError) {
      if (isWindMode()) undoWind = null;
      else undoMotor = null;
    }
    refreshKnobValues();
  };

  $('pair-clip').onclick = () => {
    if (comparison?.kind === 'wind') {
      setBank(2);
      ensureAudio();
      ensureWindAudio();
      applyWindDrivePreset(comparison.wind.airspeed, comparison.wind.ambient, comparison.wind.propwash);
      setMonitor(false);
      if (!transport.playing) playPause();
      return;
    }
    if (isWindMode()) setBank(0);
    craftName = comparison.craft;
    $('craft-select').value = craftName;
    $('source-select').value = 'compare';
    $('profiles-section').style.display = 'none';
    setLog(comparisonLog(comparison));
    setMonitor(false);
    if (!transport.playing) playPause();
  };

  $('btn-compare').onclick = () => loadRefFile(null, $('recording').value);
  $('btn-ref-file').addEventListener('click', () => $('ref-file-input').click());
  $('ref-file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) loadRefFile(e.target.files[0]);
  });
  $('btn-ref-toggle').onclick = () => {
    if (!transport.playing && !isWindMode()) playPause();
    setMonitor(!monitoringRef);
  };

  $('btn-save-preset').addEventListener('click', savePreset);
  $('btn-export').addEventListener('click', () => {
    const desc = activeDescriptor();
    const patch = serializePatch(desc, getBankParamValues(), $('preset-name').value.trim() || desc.shortName);
    const blob = new Blob([JSON.stringify(patch, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${desc.id.split('.').pop()}-patch.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('btn-import-patch').addEventListener('click', () => $('patch-file-input').click());
  $('patch-file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) importPatchFile(e.target.files[0]);
    e.target.value = '';
  });
  $('btn-copy-code').addEventListener('click', () => {
    const desc = activeDescriptor();
    const v = getBankParamValues();
    const lines = desc.parameters.map((p) => `  ${p.id}: ${Number(v[p.id].toFixed(4))},`);
    navigator.clipboard.writeText(`// ${desc.id} v${desc.version} defaults\n{\n${lines.join('\n')}\n}\n`);
  });

  $('btn-file').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) loadFile(e.target.files[0]);
  });
  $('source-select').addEventListener('change', () => {
    const src = $('source-select').value;
    $('profiles-section').style.display = src === 'profiles' ? 'flex' : 'none';
    applySource();
  });
  $('profile-select').addEventListener('change', () => {
    if ($('source-select').value === 'profiles') loadSelectedProfile();
  });
  $('btn-load-profile').addEventListener('click', () => {
    $('source-select').value = 'profiles';
    $('profiles-section').style.display = 'flex';
    loadSelectedProfile();
  });
  $('craft-select').addEventListener('change', (e) => {
    craftName = e.target.value;
    if ($('source-select').value === 'compare') $('source-select').value = 'demo';
    if (transport.log === bblLog && bblLog) {
      retargetLog(bblLog, kv());
    } else if (transport.log) {
      applySource();
    }
  });
  $('timeline-canvas').addEventListener('pointerdown', (e) => {
    if (!transport.log) return;
    const rect = e.currentTarget.getBoundingClientRect();
    transport.seek(((e.clientX - rect.left) / rect.width) * transport.duration);
    startRef();
  });

  let dragDepth = 0;
  document.body.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    document.body.classList.add('dragging');
  });
  document.body.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); }
  });
  document.body.addEventListener('dragover', (e) => e.preventDefault());
  document.body.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dragging');
    if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]);
  });

  window.addEventListener('resize', () => { timelineImage = null; });
  document.addEventListener('pointerdown', () => {
    if (isMotorAudioEnabled()) enableMotorAudio();
    if (isWindAudioEnabled()) enableWindAudio();
  });
}

// -------------------------------------------------------------- main loop

let lastFrame = performance.now();
let frameCount = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  const playing = transport.playing;
  let state = transport.tick(dt);
  if (playing && !transport.playing) syncTransport();
  if (!transport.playing) state = null;
  if (heldNotes.size > 0) state = noteState();
  if (!state) {
    state = {
      battery_voltage: nominalV(),
      motors: [0, 1, 2, 3].map(() => ({ current_rpm: 0, target_rpm: 0 })),
    };
  }
  lastState = state;
  updateMotorAudio(state, craft());
  if (isWindAudioEnabled()) {
    if (isWindMode()) {
      const t = now / 1000;
      const gust = 1 + 0.22 * Math.sin(t * 1.1) + 0.14 * Math.cos(t * 2.7);
      updateWindAudio(windDrive.airspeed, windDrive.ambient * gust, windDrive.propwash);
    } else {
      updateWindAudio(0, 0, 0);
    }
  }
  drawTimeline();
  drawAnalyzer();
  if (++frameCount % 10 === 0) refreshKnobValues();
  $('time-readout').textContent =
    `${transport.t.toFixed(3)} / ${transport.duration.toFixed(3)} s`;
  requestAnimationFrame(frame);
}

async function boot() {
  await initWasm();
  const sim = getSim();
  for (const name of listPresets()) {
    const id = sim.add_drone(name);
    crafts[name] = sim.get_drone_config(id);
    sim.remove_drone(id);
  }
  for (const key of listJsonDrones()) crafts[key] ??= getJsonDrone(key);
  const select = $('craft-select');
  for (const name of Object.keys(crafts)) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = `Craft: ${crafts[name].name || name}`;
    select.appendChild(opt);
  }
  const requested = new URLSearchParams(location.search).get('craft');
  craftName = Object.keys(crafts).find((k) => crafts[k].name === requested) ?? 'nazgul5_v3';
  select.value = craftName;

  const profileSelect = $('profile-select');
  for (const p of PROFILES) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    profileSelect.appendChild(opt);
  }

  mountMeters();
  wireUi();
  applySource();
  renderKnobs();
  renderPads();
  renderPresets();
  $('midi-status').onclick = () => midi.connect();

  window.fpvAudioLab = {
    transport,
    midi,
    plugins: { motor: MOTOR_PLUGIN_DESCRIPTOR, wind: WIND_PLUGIN_DESCRIPTOR },
    setBank,
    loadDemo: () => { $('source-select').value = 'demo'; applySource(); },
    loadProfile: (id) => {
      $('profile-select').value = id;
      $('source-select').value = 'profiles';
      $('profiles-section').style.display = 'flex';
      loadSelectedProfile();
    },
    pad: onPad,
    knob: onKnob,
    noteOn: (n, v) => { ensureAudio(); heldNotes.set(n, v); },
    noteOff: (n) => heldNotes.delete(n),
    state: () => lastState,
    monitoringRef: () => monitoringRef,
    isWindMode,
  };

  requestAnimationFrame(frame);
}

boot();
