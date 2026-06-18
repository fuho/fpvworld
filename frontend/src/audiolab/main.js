// FPV Audio Lab (/audiolab): tune the motor-audio synth live with an MPK
// Mini while looping recorded (blackbox) or synthetic telemetry through the
// exact engine the sim uses. On-screen knobs/pads mirror the hardware —
// the hardware is the controller, the screen is the display.

import {
  AUDIO_PARAMS, setAudioParam, setAudioParams, getAudioParamValues,
  resetAudioParams, enableMotorAudio, toggleMotorAudio, isMotorAudioEnabled,
  updateMotorAudio, createAnalyser, getAudioContext, setSynthMonitorGain,
} from '../motor-audio.js';
import {
  WIND_PARAMS, setWindParam, getWindParamValues, resetWindParams,
} from '../wind-audio.js';
import { initWasm, getSim, listPresets } from '../wasm-bridge.js';
import { parse_blackbox } from '@wasm/fpv_physics.js';
import { Transport, blackboxToLog, retargetLog, makeDemoLog, sampleLog } from './player.js';
import { MidiInput, PAD_ACTIONS } from './midi.js';
import { PROFILES, makeProfileLog } from './profiles.js';

const $ = (id) => document.getElementById(id);
const MOTOR_COLORS = ['#4cc9f0', '#f72585', '#ffd166', '#90e039'];
const SNAPSHOT_KEY = 'fpvsim.audiolab.snapshots';
const PRESETS_KEY = 'fpvsim.audiolab.presets';

const transport = new Transport();
const crafts = {};            // preset name -> DroneConfig
let craftName = null;
let bank = 0;
let bblLog = null;            // last loaded blackbox log
let heldNotes = new Map();    // note -> velocity 0..1
let lastState = null;
let analyser = null;
let analyserBuf = null;
let scopeBuf = null;
// Soft-takeover per knob slot: hardware must reach the param before it
// grabs. Off by default — first twist wins; toggleable in the knobs header.
const TAKEOVER_KEY = 'fpvsim.audiolab.takeover';
let softTakeover = false;
try { softTakeover = localStorage.getItem(TAKEOVER_KEY) === '1'; } catch { /* no storage */ }
let pickup = [false, false, false, false, false, false, false, false];
let lastKnob = [null, null, null, null, null, null, null, null];

// Reference recording for real-vs-synth A/B.
let refBuffer = null;
let refSource = null;
let refGain = null;
let refAnalyser = null;
let refSpecBuf = null;
let monitoringRef = false;

const craft = () => crafts[craftName];
const cells = () => craft().battery.cell_count;
const kv = () => craft().motors[0].kv;
const nominalV = () => cells() * 3.9;
// Banks A/B (0/1) are motor-audio params; Bank C (2) is wind-audio params.
const ALL_PARAMS = [...AUDIO_PARAMS, ...WIND_PARAMS];
const bankParams = () => ALL_PARAMS.filter((p) => p.bank === bank);
// Unified get/set that routes to the right module by bank.
function getBankParamValues() {
  return bank === 2 ? getWindParamValues() : getAudioParamValues();
}
function setBankParam(id, value) {
  if (bank === 2) setWindParam(id, value);
  else setAudioParam(id, value);
}
function resetBankParams() {
  if (bank === 2) resetWindParams();
  else resetAudioParams();
}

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
      <div class="k-bar"><div></div></div>
      <div class="k-cc"><span>K${slot + 1}${cc !== null ? ` · CC${cc}` : ''}</span>
        <span class="k-learn" title="MIDI learn">&#9678;</span></div>`;
    cell.querySelector('.k-learn').addEventListener('click', () => {
      document.querySelectorAll('.knob-cell').forEach((c) => c.classList.remove('learning'));
      cell.classList.add('learning');
      midi.learnKnob(slot);
    });
    grid.appendChild(cell);
  });
  refreshKnobValues();
}

function refreshKnobValues() {
  const values = getBankParamValues();
  bankParams().forEach((p, slot) => {
    const cell = $(`knob-${slot}`);
    if (!cell) return;
    const v = values[p.id];
    cell.querySelector('.k-value').textContent =
      p.max >= 100 ? v.toFixed(0) : v.toFixed(p.max - p.min < 0.5 ? 3 : 2);
    cell.querySelector('.k-bar > div').style.width =
      `${((v - p.min) / (p.max - p.min)) * 100}%`;
    cell.classList.toggle('pickup', softTakeover && !pickup[slot]);
  });
}

function setBank(b) {
  bank = b;
  pickup = pickup.map(() => false);
  lastKnob = lastKnob.map(() => null);
  $('bank-label').textContent = ['Bank A', 'Bank B', 'Bank C — Wind'][bank] ?? `Bank ${bank}`;
  $('btn-bank-a').classList.toggle('active', bank === 0);
  $('btn-bank-b').classList.toggle('active', bank === 1);
  const btnC = $('btn-bank-c');
  if (btnC) btnC.classList.toggle('active', bank === 2);
  renderKnobs();
}

function onKnob(slot, v01) {
  const p = bankParams()[slot];
  if (!p) return;
  if (softTakeover && !pickup[slot]) {
    const values = getBankParamValues();
    const cur01 = (values[p.id] - p.min) / (p.max - p.min);
    const last = lastKnob[slot];
    const crossed = last !== null && (last - cur01) * (v01 - cur01) <= 0;
    if (crossed || Math.abs(v01 - cur01) < 0.04) pickup[slot] = true;
  }
  lastKnob[slot] = v01;
  if (!softTakeover || pickup[slot]) setBankParam(p.id, p.min + v01 * (p.max - p.min));
  refreshKnobValues();
}

/// Anything that jumps param values invalidates knob pickup.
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
  switch (actionId) {
    case 'playpause': playPause(); break;
    case 'restart':
      transport.restart();
      if (refBuffer) startRef(); // re-align the reference loop with t=0
      break;
    case 'refToggle': setMonitor(!monitoringRef); break;
    case 'recallA': if (snaps.A) { setAudioParams(snaps.A); paramsJumped(); } break;
    case 'recallB': if (snaps.B) { setAudioParams(snaps.B); paramsJumped(); } break;
    case 'storeA':
    case 'storeB': {
      snaps[actionId === 'storeA' ? 'A' : 'B'] = getAudioParamValues();
      try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snaps)); } catch { /* quota */ }
      break;
    }
    case 'bank': setBank((bank + 1) % 3); break;
    case 'reset': resetBankParams(); paramsJumped(); break;
  }
}

// ------------------------------------------------------- instrument (keys)

function noteState() {
  const notes = [...heldNotes.entries()].slice(-4); // newest 4 win
  const blades = craft().props.blade_count;
  const maxRpm = nominalV() * kv();
  const motors = [0, 1, 2, 3].map((m) => {
    const [note, vel] = notes[m % notes.length];
    const f = 440 * Math.pow(2, (note - 69) / 12);
    const rpm = (f / blades) * 60 * (1 + m * 0.004); // slight per-motor spread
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
  g.fillStyle = '#0d0f12';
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

function drawAnalyzer() {
  if (!analyser) return;
  const canvas = $('analyzer-canvas');
  const [w, h] = fitCanvas(canvas);
  const g = canvas.getContext('2d');
  analyser.getFloatFrequencyData(analyserBuf);
  g.fillStyle = '#0d0f12';
  g.fillRect(0, 0, w, h);

  const sampleRate = analyser.context.sampleRate;
  const nyquist = sampleRate / 2;
  const fMin = 40, fMax = 16000;
  const xOf = (f) => (Math.log(f / fMin) / Math.log(fMax / fMin)) * w;
  const dbTop = -10, dbBot = -100;

  // Blade-pass harmonic markers + eRPM whine line from current telemetry.
  if (lastState) {
    const blades = craft().props.blade_count;
    const polePairs = craft().props.diameter_m < 0.06 ? 6 : 7;
    const meanRpm = lastState.motors.reduce((s, m) => s + m.current_rpm, 0) / 4;
    const rotHz = meanRpm / 60;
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

  // Reference recording behind (orange), synth in front (green).
  if (refAnalyser && refSource) {
    refAnalyser.getFloatFrequencyData(refSpecBuf);
    trace(refSpecBuf, refAnalyser.frequencyBinCount, 'rgba(240, 165, 25, 0.8)', 1);
  }
  trace(analyserBuf, analyser.frequencyBinCount, '#19f0a5', 1.5);

  // Frequency gridline labels.
  g.fillStyle = '#6e7681';
  g.font = `${10 * (window.devicePixelRatio || 1)}px monospace`;
  for (const f of [100, 1000, 10000]) {
    g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, xOf(f) + 3, h - 4);
  }

  // Scope.
  const scope = $('scope-canvas');
  const [sw, sh] = fitCanvas(scope);
  const sg = scope.getContext('2d');
  analyser.getFloatTimeDomainData(scopeBuf);
  sg.fillStyle = '#0d0f12';
  sg.fillRect(0, 0, sw, sh);
  sg.strokeStyle = '#4cc9f0';
  sg.beginPath();
  for (let x = 0; x < sw; x++) {
    const v = scopeBuf[Math.floor((x / sw) * scopeBuf.length)];
    const y = sh / 2 - v * sh * 0.48;
    if (x === 0) sg.moveTo(x, y); else sg.lineTo(x, y);
  }
  sg.stroke();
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
    row.querySelector('.p-name').addEventListener('click', () => {
      setAudioParams(presets[name]);
      paramsJumped();
    });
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
  presets[name] = getAudioParamValues();
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch { /* quota */ }
  $('preset-name').value = '';
  renderPresets();
}

// --------------------------------------------------------- reference audio

function startRef() {
  const ctx = getAudioContext();
  if (refSource) { try { refSource.stop(); } catch { /* already stopped */ } }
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
  refAnalyser.connect(refGain);
  refSource.start();
  refGain.gain.setTargetAtTime(monitoringRef ? 1 : 0, ctx.currentTime, 0.015);
}

/// Flip the speakers between the synth and the reference recording. Both
/// keep running (and keep feeding their analysers) — only the monitor
/// gains swap, so the A/B is instant.
function setMonitor(ref) {
  monitoringRef = ref && !!refBuffer;
  setSynthMonitorGain(monitoringRef ? 0 : 1);
  if (refGain) {
    refGain.gain.setTargetAtTime(monitoringRef ? 1 : 0, getAudioContext().currentTime, 0.015);
  }
  const btn = $('btn-ref-toggle');
  btn.textContent = monitoringRef ? 'Ref' : 'Synth';
  btn.classList.toggle('active', monitoringRef);
}

async function loadRefFile(file) {
  try {
    ensureAudio();
    refBuffer = await getAudioContext().decodeAudioData(await file.arrayBuffer());
    $('ref-info').textContent =
      `${file.name} — ${refBuffer.duration.toFixed(1)} s, ${refBuffer.sampleRate} Hz — looping`;
    $('btn-ref-toggle').disabled = false;
    startRef();
  } catch (err) {
    $('ref-info').textContent = `decode failed: ${err.message || err}`;
  }
}

/// Route a dropped/picked file by type: .bbl-ish goes to telemetry,
/// audio goes to the reference deck.
function loadFile(file) {
  if (/\.(bbl|bfl|txt)$/i.test(file.name)) loadBblFile(file);
  else loadRefFile(file);
}

// ------------------------------------------------------------ log loading

function setLog(log) {
  transport.setLog(log);
  timelineImage = null;
  $('log-info').textContent =
    `${log.name} — ${transport.duration.toFixed(1)} s` +
    (log.craftName ? ` — ${log.craftName}` : '');
}

async function loadBblFile(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parse_blackbox(bytes);
    // Auto-select the craft the log was flown on, if we know it.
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
    transport.setLog(null);
    timelineImage = null;
    $('log-info').textContent = 'no log loaded — fly in the sim and press L, or use Demo';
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

function ensureAudio() {
  if (!isMotorAudioEnabled()) {
    enableMotorAudio();
    if (!analyser) {
      analyser = createAnalyser();
      analyserBuf = new Float32Array(analyser.frequencyBinCount);
      scopeBuf = new Float32Array(analyser.fftSize);
    }
  }
  $('btn-audio').textContent = 'Audio: ON';
  $('btn-audio').classList.add('active');
}

function playPause() {
  ensureAudio();
  if (!transport.log) applySource();
  transport.toggle();
  $('btn-play').innerHTML = transport.playing ? '&#10074;&#10074; Pause' : '&#9654; Play';
}

const midi = new MidiInput({
  onKnob,
  onPad,
  onNoteOn: (note, vel) => { ensureAudio(); heldNotes.set(note, vel); },
  onNoteOff: (note) => heldNotes.delete(note),
  onBend: (b) => { transport.bend = Math.pow(2, b); },
  onActivity: (text) => { $('midi-monitor').textContent = text; },
  onStatus: (text, ok) => {
    $('midi-status').textContent = text;
    $('midi-status').classList.toggle('connected', ok);
  },
  onMapChanged: () => { renderKnobs(); renderPads(); },
});

function wireUi() {
  $('btn-audio').addEventListener('click', () => {
    if (isMotorAudioEnabled()) {
      toggleMotorAudio();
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
  $('btn-bank-a').addEventListener('click', () => setBank(0));
  $('btn-bank-b').addEventListener('click', () => setBank(1));
  $('btn-bank-c')?.addEventListener('click', () => setBank(2));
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
  $('btn-reset').addEventListener('click', () => { resetAudioParams(); paramsJumped(); });
  $('btn-ref-file').addEventListener('click', () => $('ref-file-input').click());
  $('ref-file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) loadRefFile(e.target.files[0]);
  });
  $('btn-ref-toggle').addEventListener('click', () => setMonitor(!monitoringRef));
  $('btn-save-preset').addEventListener('click', savePreset);
  $('btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(getAudioParamValues(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'fpv-audio-tuning.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('btn-copy-code').addEventListener('click', () => {
    const v = getAudioParamValues();
    const lines = AUDIO_PARAMS.map((p) => `  ${p.id}: ${Number(v[p.id].toFixed(4))},`);
    navigator.clipboard.writeText(`// audiolab tuning — paste as AUDIO_PARAMS defaults\n{\n${lines.join('\n')}\n}\n`);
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
    if (transport.log === bblLog && bblLog) {
      retargetLog(bblLog, kv());
    } else if (transport.log) {
      applySource(); // regenerate demo for the new craft
    }
  });
  $('timeline-canvas').addEventListener('pointerdown', (e) => {
    if (!transport.log) return;
    const rect = e.currentTarget.getBoundingClientRect();
    transport.seek(((e.clientX - rect.left) / rect.width) * transport.duration);
  });

  // Drag & drop a .bbl anywhere.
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

  // MIDI messages don't count as a user gesture for autoplay policy, so a
  // pad-press can leave the context suspended — any real click unsticks it.
  document.addEventListener('pointerdown', () => {
    if (isMotorAudioEnabled()) enableMotorAudio();
  });
}

// -------------------------------------------------------------- main loop

let lastFrame = performance.now();
let frameCount = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  let state = transport.tick(dt);
  if (heldNotes.size > 0) state = noteState();
  if (!state) {
    state = {
      battery_voltage: nominalV(),
      motors: [0, 1, 2, 3].map(() => ({ current_rpm: 0, target_rpm: 0 })),
    };
  }
  lastState = state;
  updateMotorAudio(state, craft());
  drawTimeline();
  drawAnalyzer();
  // Cheap catch-all for value changes from presets/console/other tabs.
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
  const select = $('craft-select');
  for (const name of Object.keys(crafts)) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = `Craft: ${crafts[name].name || name}`;
    select.appendChild(opt);
  }
  craftName = Object.keys(crafts)[0];
  select.value = craftName;

  // Populate the scripted-profile dropdown from the registry.
  const profileSelect = $('profile-select');
  for (const p of PROFILES) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    profileSelect.appendChild(opt);
  }

  wireUi();
  renderKnobs();
  renderPads();
  renderPresets();
  midi.connect();

  // Debug handle for Playwright / console poking.
  window.fpvAudioLab = {
    transport,
    midi,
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
  };

  requestAnimationFrame(frame);
}

boot();
