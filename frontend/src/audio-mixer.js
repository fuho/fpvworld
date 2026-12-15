// Audio mixer panel — one place to balance the three independent sound engines
// the sim runs:
//   • Motor       (motor-audio.js)   — the per-motor procedural drone sound
//   • Environment (ambient-audio.js) — island soundscape: sea, birds, breeze
//   • Wind whoosh (wind-audio.js)    — drone-body airflow rush + weather howl
//
// Each engine already owns its own AudioContext, master gain, and persisted
// volume; this panel is purely a control surface that reads/writes those
// existing knobs. No new audio graph is created here. The wind layer used to be
// chained to the environment toggle in lockstep (the ";" key gated both); with
// this mixer it gets its own mute + level so it can be balanced separately.
//
// Styled to match weather.js / sun-panel.js and hosted in the shared draggable
// window chrome, so it persists position/size like every other panel.

import { registerWindow, openWindow, closeWindow } from './window-chrome.js';
import { getActiveDroneId, getDroneConfig } from './drone-state.js';
import { onUiRefresh } from './ui-bus.js';
import {
  getAudioParamValues, setAudioParam, isMotorAudioEnabled, toggleMotorAudio,
} from './motor-audio.js';
import {
  getAmbientVolume, setAmbientVolume, isAmbientAudioEnabled, toggleAmbientAudio,
} from './ambient-audio.js';
import {
  getWindParamValues, setWindParam, isWindAudioEnabled, toggleWindAudio,
} from './wind-audio.js';
import { isAudioMasterMuted, toggleAudioMaster } from './audio-master.js';

// Each channel is described by the small set of accessors it needs from its
// engine, so the row builder/sync below stay engine-agnostic. Volumes are all
// 0..1 masters; `get`/`set` read/write that master, `isOn`/`toggle` mute it.
const CHANNELS = [
  {
    key: 'motor', label: 'Motor',
    get: () => getAudioParamValues().volume ?? 0,
    set: (v) => setAudioParam('volume', v),
    isOn: isMotorAudioEnabled,
    toggle: toggleMotorAudio,
  },
  {
    key: 'env', label: 'Environment',
    get: () => getAmbientVolume(),
    set: (v) => setAmbientVolume(v),
    isOn: isAmbientAudioEnabled,
    toggle: toggleAmbientAudio,
  },
  {
    key: 'wind', label: 'Wind whoosh',
    get: () => getWindParamValues().wVolume ?? 0,
    set: (v) => setWindParam('wVolume', v),
    isOn: isWindAudioEnabled,
    toggle: toggleWindAudio,
  },
];

// Faders read linearly in *amplitude*, but loudness is perceived ~logarithmically,
// so a linear fader crams almost all the audible change into the bottom and feels
// dead up top. A full dB taper (60 dB, equal-travel-equal-dB) over-corrects the
// other way: the very bottom of the slider turns hyper-sensitive, a hair's nudge
// swinging the level. Split the difference with a power-law taper, gain = pos^EXP:
// EXP=1 is linear, higher curves toward log. 2.5 sits about halfway — gentle at
// the bottom without the dead top of a linear fader. Cleanly invertible for the
// readout. Position 1 → unity gain, position 0 → silence.
const FADER_TAPER_EXP = 2.5;

function faderPosToGain(pos) {
  if (pos <= 0) return 0;
  if (pos >= 1) return 1;
  return Math.pow(pos, FADER_TAPER_EXP);
}

function gainToFaderPos(gain) {
  if (gain <= 0) return 0;
  if (gain >= 1) return 1;
  return Math.pow(gain, 1 / FADER_TAPER_EXP);
}

let panelEl = null;
let visible = false;

export function toggleAudioMixerPanel() {
  visible = !visible;
  if (!visible) {
    closeWindow('audio-mixer-panel');
    return;
  }
  if (!panelEl) buildPanel();
  registerWindow(panelEl, {
    id: 'audio-mixer-panel', title: 'Audio Mixer', defaultSize: { width: 240 },
    persistOpen: true,
    onClose: () => { visible = false; },
  });
  openWindow('audio-mixer-panel');
  syncPanel();
}

function buildPanel() {
  panelEl = document.createElement('div');
  panelEl.id = 'audio-mixer-panel';
  panelEl.innerHTML = `
    <div class="ax-title">AUDIO MIXER</div>
    <div class="ax-chan" data-key="master">
      <button class="ax-mute" id="ax-master-mute"></button>
      <label>Master (M)</label>
      <span id="ax-master-state" style="flex:1;opacity:0.6;"></span>
    </div>
    ${CHANNELS.map((c) => `
      <div class="ax-chan" data-key="${c.key}">
        <button class="ax-mute" id="ax-${c.key}-mute"></button>
        <label>${c.label}</label>
        <input type="range" id="ax-${c.key}-vol" min="0" max="1" step="0.01">
        <span id="ax-${c.key}-v"></span>
      </div>`).join('')}
    <div class="ax-readout" id="ax-readout"><a href="/audiolab" target="_blank" rel="noopener" style="color:#76e5ce">Tune motors in Audio Lab ↗</a></div>
  `;
  Object.assign(panelEl.style, {
    position: 'absolute',
    top: '70px',
    left: '12px',
    padding: '10px 12px',
    background: 'rgba(20, 20, 40, 0.92)',
    border: '1px solid #2a2a4a',
    borderRadius: '6px',
    font: '12px monospace',
    color: '#cfe3ff',
    zIndex: 30,
    pointerEvents: 'auto',
    minWidth: '210px',
  });
  (document.getElementById('ui-overlay') || document.body).appendChild(panelEl);

  // Master "mute all" — the same overlay the M key drives. Gates every engine
  // at once without disturbing the per-bus mute state below.
  panelEl.querySelector('#ax-master-mute').addEventListener('click', () => {
    toggleAudioMaster();
    syncPanel();
  });

  // Wire each channel's slider (live volume) and mute button (engine toggle).
  for (const c of CHANNELS) {
    const slider = panelEl.querySelector(`#ax-${c.key}-vol`);
    slider.addEventListener('input', () => {
      c.set(faderPosToGain(parseFloat(slider.value)));
      syncPanel();
    });
    panelEl.querySelector(`#ax-${c.key}-mute`).addEventListener('click', () => {
      c.toggle();      // the click is the user gesture the AudioContext needs
      syncPanel();
    });
  }

  // Style to match the weather/sun panel idiom.
  for (const b of panelEl.querySelectorAll('button')) {
    Object.assign(b.style, {
      background: '#22224a', color: '#cfe3ff', border: '1px solid #3a3a6a',
      borderRadius: '4px', margin: '2px 6px 2px 0', padding: '2px 6px',
      cursor: 'pointer', font: 'inherit', minWidth: '2.6em',
    });
  }
  for (const s of panelEl.querySelectorAll('input[type=range]')) {
    Object.assign(s.style, { flex: '1', accentColor: '#cfe3ff', margin: '0 6px' });
  }
  for (const row of panelEl.querySelectorAll('.ax-chan')) {
    Object.assign(row.style, { display: 'flex', alignItems: 'center', marginTop: '4px' });
    const label = row.querySelector('label');
    Object.assign(label.style, { minWidth: '6.4em' });
    const val = row.querySelector('span');
    Object.assign(val.style, { minWidth: '2.8em', textAlign: 'right' });
  }
  const readout = panelEl.querySelector('#ax-readout');
  Object.assign(readout.style, { marginTop: '8px', opacity: '1', fontSize: '11px', lineHeight: '1.3' });

  // Re-sync when a channel is toggled from elsewhere (the "M"/";" hotkeys, the
  // Audio menu, a TX switch) so the panel never shows a stale mute/level.
  onUiRefresh(() => { if (visible) syncPanel(); });
}

// Reflect each engine's live state into its widgets.
function syncPanel() {
  if (!panelEl) return;
  const craft = getDroneConfig(getActiveDroneId())?.name;
  panelEl.querySelector('#ax-readout a').href = craft ? '/audiolab?craft=' + encodeURIComponent(craft) : '/audiolab';
  const allMuted = isAudioMasterMuted();
  // Master row: the button reads ON when audio is live, MUTED when gated.
  const masterBtn = panelEl.querySelector('#ax-master-mute');
  masterBtn.textContent = allMuted ? 'MUTED' : 'ON';
  masterBtn.style.background = allMuted ? '#5a2c2c' : '#2c5a2c';
  masterBtn.style.borderColor = allMuted ? '#8a4a4a' : '#4a8a4a';
  panelEl.querySelector('#ax-master-state').textContent = allMuted ? 'all audio muted' : '';
  for (const c of CHANNELS) {
    const on = c.isOn();
    const vol = c.get();
    panelEl.querySelector(`#ax-${c.key}-vol`).value = gainToFaderPos(vol);
    panelEl.querySelector(`#ax-${c.key}-v`).textContent = `${Math.round(vol * 100)}%`;
    const mute = panelEl.querySelector(`#ax-${c.key}-mute`);
    mute.textContent = on ? 'ON' : 'off';
    mute.style.background = on ? '#2c5a2c' : '#5a2c2c';
    mute.style.borderColor = on ? '#4a8a4a' : '#8a4a4a';
    // Dim a muted channel's row so the balance reads at a glance. While the
    // master is muted, dim every bus row — nothing's audible regardless of its
    // own toggle (its per-bus state is preserved for the unmute).
    panelEl.querySelector(`.ax-chan[data-key="${c.key}"]`).style.opacity = (on && !allMuted) ? '1' : '0.5';
  }
}
