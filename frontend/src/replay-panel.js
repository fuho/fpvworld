// replay-panel.js — timeline / scrubber UI for session replay.
// Exports: initReplayPanel(recorder, player), toggleReplayPanel(), updateReplayPanel()

import { registerWindow, toggleWindow } from './window-chrome.js';

let _recorder = null;
let _player   = null;
let _panelEl  = null;
let _scrubberDragging = false;
let _wasPlaying = false;

let _timeEl    = null;
let _scrubEl   = null;
let _playBtn   = null;
let _speedBtns = null;   // Map<number, buttonEl>
let _controlEls = null;

// ── Styles (injected once) ────────────────────────────────────────────────────

let _stylesInjected = false;
function _injectStyles() {
  if (_stylesInjected) return;
  _stylesInjected = true;
  const s = document.createElement('style');
  s.textContent = [
    '#replay-panel{padding:8px 10px;font:12px monospace;color:#cfe3ff;min-width:300px}',
    '#replay-panel .rp-row{display:flex;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap}',
    '#replay-panel .rp-time{flex:1}',
    '#replay-panel .rp-scrubber{width:100%;box-sizing:border-box;accent-color:#cfe3ff;margin-bottom:6px;display:block}',
    '#replay-panel .rp-btn{background:#22224a;color:#cfe3ff;border:1px solid #3a3a6a;',
    '  border-radius:4px;padding:3px 8px;cursor:pointer;font:inherit;font-size:12px}',
    '#replay-panel .rp-btn:disabled{opacity:.35;cursor:default}',
    '#replay-panel .rp-btn.rp-speed-active{background:#3a3a7a;border-color:#8888cc}',
    '#replay-panel .rp-notice{color:#667;font-size:11px;margin-top:4px}',
  ].join('\n');
  document.head.appendChild(s);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Convert a scrubber integer value (0–10000) to a seek time in seconds.
 * Returns 0 if recorder is null or has no duration (avoids TypeError on null
 * recorder — matches the guard pattern used at the _syncTime call site).
 * @param {string|number} value   — raw scrubber element value
 * @param {object|null}   recorder
 * @returns {number} seek time in seconds
 */
export function scrubValueToTime(value, recorder) {
  return (parseInt(value, 10) / 10000) * (recorder ? recorder.getDuration() : 0);
}

const _fmt = (secs) => {
  const s = Math.max(0, secs);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

/** Exported for unit tests — exercise the null-recorder guard directly. */
export function _onExportClick() {
  if (!_recorder) return;
  const iso = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  _download(`fpvsim_replay_${iso}.json`, JSON.stringify(_recorder.exportSession()));
}

export function _download(filename, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename;
  a.click();
  // Defer revoke so Firefox has time to initiate the download before the blob
  // URL is invalidated.  Synchronous revoke causes an empty download in Firefox.
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function _notice(msg, err = false) {
  const el = _panelEl && _panelEl.querySelector('#rp-notice');
  if (!el) return;
  el.textContent = msg;
  el.style.color = err ? '#ff8888' : '#8fe39f';
}

function _syncPlayBtn() {
  if (_playBtn) _playBtn.textContent = (_player && _player.isPlaying()) ? '⏸' : '▶';
}

function _syncSpeed(speed) {
  if (!_speedBtns) return;
  for (const [s, b] of _speedBtns) b.classList.toggle('rp-speed-active', s === speed);
  const lb = _panelEl && _panelEl.querySelector('#rp-speed-label');
  if (lb) lb.textContent = `Speed: ${speed}x`;
}

function _syncTime() {
  if (_timeEl)
    _timeEl.textContent = `Time: ${_fmt(_player ? _player.getCurrentTime() : 0)} / ${_fmt(_recorder ? _recorder.getDuration() : 0)}`;
}

// ── DOM build ─────────────────────────────────────────────────────────────────

function _buildPanel() {
  _injectStyles();
  const el = document.createElement('div');
  el.id = 'replay-panel';
  el.innerHTML = `
    <div class="rp-row">
      <span class="rp-time" id="rp-time">Time: 0:00 / 0:00</span>
      <span id="rp-speed-label">Speed: 1x</span>
    </div>
    <input type="range" class="rp-scrubber" id="rp-scrubber" min="0" max="10000" step="1" value="0">
    <div class="rp-row" id="rp-transport">
      <button class="rp-btn" id="rp-step-back" title="Step back">⏮</button>
      <button class="rp-btn" id="rp-play" title="Play / Pause">▶</button>
      <button class="rp-btn" id="rp-step-fwd" title="Step forward">⏭</button>
      <span style="flex:1"></span>
      <button class="rp-btn rp-speed" data-speed="0.25">0.25x</button>
      <button class="rp-btn rp-speed" data-speed="0.5">0.5x</button>
      <button class="rp-btn rp-speed rp-speed-active" data-speed="1">1x</button>
      <button class="rp-btn rp-speed" data-speed="2">2x</button>
      <button class="rp-btn rp-speed" data-speed="4">4x</button>
    </div>
    <div class="rp-row" style="margin-top:2px;">
      <button class="rp-btn" id="rp-export">Export JSON</button>
      <button class="rp-btn" id="rp-import">Import JSON</button>
    </div>
    <input type="file" id="rp-file" accept="application/json,.json" style="display:none;">
    <div class="rp-notice" id="rp-notice"></div>`;

  document.body.appendChild(el); // window-chrome re-parents into #window-layer

  _timeEl  = el.querySelector('#rp-time');
  _scrubEl = el.querySelector('#rp-scrubber');
  _playBtn = el.querySelector('#rp-play');

  _speedBtns = new Map();
  for (const b of el.querySelectorAll('.rp-speed'))
    _speedBtns.set(parseFloat(b.dataset.speed), b);

  _controlEls = el.querySelectorAll('#rp-transport .rp-btn, #rp-scrubber, #rp-export');

  // Scrubber — pause while dragging, resume on release.
  _scrubEl.addEventListener('pointerdown', () => {
    _wasPlaying = _player && _player.isPlaying();
    _scrubberDragging = true;
    if (_player && _player.isActive()) _player.pause();
  });
  _scrubEl.addEventListener('input', () => {
    if (!_player || !_player.isActive()) return;
    _player.seek(scrubValueToTime(_scrubEl.value, _recorder));
    _syncTime();
  });
  _scrubEl.addEventListener('pointerup', () => {
    _scrubberDragging = false;
    if (_wasPlaying && _player && _player.isActive()) _player.play();
  });

  // Transport buttons.
  el.querySelector('#rp-step-back').addEventListener('click', () => _player && _player.isActive() && _player.stepFrame(-1));
  el.querySelector('#rp-step-fwd').addEventListener('click',  () => _player && _player.isActive() && _player.stepFrame(+1));
  _playBtn.addEventListener('click', () => {
    if (_player && _player.isActive()) _player.togglePlay();
    _syncPlayBtn();
  });

  // Speed buttons.
  for (const [speed, btn] of _speedBtns) {
    btn.addEventListener('click', () => { if (_player) _player.setSpeed(speed); _syncSpeed(speed); });
  }

  // Export.
  el.querySelector('#rp-export').addEventListener('click', () => _onExportClick());

  // Import.
  const fileEl = el.querySelector('#rp-file');
  el.querySelector('#rp-import').addEventListener('click', () => fileEl.click());
  fileEl.addEventListener('change', () => {
    const file = fileEl.files && fileEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let obj;
      try { obj = JSON.parse(String(reader.result)); }
      catch { _notice('Import failed: invalid JSON', true); return; }
      if (!_recorder.importSession(obj)) { _notice('Import failed: unrecognised format', true); return; }
      _player.activate();
      _notice(`Imported ${Array.isArray(obj.samples) ? obj.samples.length : '?'} samples`);
    };
    reader.onerror = () => _notice('Could not read file', true);
    reader.readAsText(file);
    fileEl.value = '';
  });

  return el;
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Call once at boot. Builds DOM, registers window chrome, leaves panel closed. */
export function initReplayPanel(recorder, player) {
  _recorder = recorder;
  _player   = player;
  _panelEl  = _buildPanel();
  registerWindow(_panelEl, {
    id: 'replay-panel', title: 'Replay',
    defaultPos: { bottom: 60, center: true },
    defaultBg: 'dim', startOpen: false, persistOpen: true,
  });
}

/** Toggle the panel open / closed. */
export function toggleReplayPanel() { toggleWindow('replay-panel'); }

/** Call every render frame from main.js to keep the UI in sync. */
export function updateReplayPanel() {
  if (!_panelEl) return;

  const hasData = _recorder && _recorder.getSampleCount() >= 2;
  const active  = _player && _player.isActive();
  const enabled = hasData && active;

  if (_controlEls) for (const el of _controlEls) el.disabled = !enabled;

  const noticeEl = _panelEl.querySelector('#rp-notice');
  if (noticeEl) {
    if (!hasData) { noticeEl.textContent = 'No recording yet'; noticeEl.style.color = '#667'; }
    else if (noticeEl.textContent === 'No recording yet') noticeEl.textContent = '';
  }

  _syncTime();
  _syncPlayBtn();
  _syncSpeed(_player ? _player.getSpeed() : 1);

  if (!_scrubberDragging && _scrubEl && enabled) {
    const dur = _recorder.getDuration();
    _scrubEl.value = dur > 0 ? Math.round((_player.getCurrentTime() / dur) * 10000) : 0;
  }
}
