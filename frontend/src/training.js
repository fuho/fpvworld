// training.js — Structured Training Mode: a data-driven skill-ladder framework
// where each drill is a plain JS object (the stage list). Only the hover-hold
// drill (stage 1) is fully implemented; later stages are pure data placeholders
// added at zero code cost once this engine exists.
//
// Architecture:
//   DRILL_STAGES  — the data-driven stage list (add new drills here, no code changes)
//   evaluateDrillObjective()  — pure function; game-loop calls this every frame
//   TrainingSession  — mutable state machine for one drill attempt
//   startTraining()   — DOM entry point: shows overlay, returns session
//   stopTraining()    — teardown
//
// Guard: no top-level window/document access — this module must import cleanly
// in headless vitest. DOM work is deferred until startTraining() is called.

// ---------------------------------------------------------------------------
// Pure eval re-exports (back-compat) — the real implementations live in
// training-eval.js; importing from either path works identically.
// ---------------------------------------------------------------------------
export { EvalType, DRILL_STAGES, isInsideHoverBox, evaluateHoverHold,
  evaluateGatePass, evaluateSpeedBurst, evaluateYawSpin,
  evaluateWaypointRun, evaluateDrillObjective } from './training-eval.js';

import { EvalType, DRILL_STAGES, evaluateDrillObjective } from './training-eval.js';

// ---------------------------------------------------------------------------
// Medal helpers — extracted to training-medals.js; re-exported here for
// back-compat so all existing callers (`import { medalFor } from './training.js'`)
// continue to work unchanged.
// ---------------------------------------------------------------------------

export { MEDAL_GLYPH, MEDAL_COLOR, medalFor, nextTierDelta } from './training-medals.js';

// Internal aliases used by _showResult() below.
import { medalFor, nextTierDelta, MEDAL_GLYPH, MEDAL_COLOR } from './training-medals.js';
import { loadProfile } from './player-profile.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

// ---------------------------------------------------------------------------
// Session + persistence + progression — extracted to training-session.js;
// re-exported here for back-compat.
// ---------------------------------------------------------------------------

export {
  TrainingSession,
  loadDrillBest,
  saveDrillBest,
  getDrillSequenceStatus,
  isDrillAvailable,
} from './training-session.js';

import { TrainingSession, getDrillSequenceStatus } from './training-session.js';

// ---------------------------------------------------------------------------
// HUD text + ladder HTML + tips helpers — extracted to training-hud.js;
// re-exported here for back-compat.
// ---------------------------------------------------------------------------

export {
  hudLabelText,
  resultLineText,
  buildDrillLadderHtml,
  cycleTips,
  applyTipsToEl,
} from './training-hud.js';

import { hudLabelText, resultLineText, buildDrillLadderHtml, applyTipsToEl } from './training-hud.js';

// ---------------------------------------------------------------------------
// DOM overlay (deferred — never executed at import time)
// ---------------------------------------------------------------------------

// Persistent panel body element — created once, registered with window-chrome
// so it gets a drag handle, bg-cycle button, and position/bg persisted to
// fpvwin_training in localStorage. Rebuilt inner HTML on each startTraining().
let _panelEl = null;
let _overlayEl = null; // alias to _panelEl body element (for _updateHud compat)
let _activeSession = null;
let _onStopCallback = null;
let _tipInterval = null;

/// Start the training mode for a given stage index (default 0).
/// @param {number} stageIndex   — index into DRILL_STAGES
/// @param {Function} onStop     — called when the session ends (pass/fail/quit)
/// @returns {TrainingSession}
export function startTraining(stageIndex = 0, onStop = null) {
  stopTraining(); // tear down any previous session

  const stage = DRILL_STAGES[stageIndex] || DRILL_STAGES[0];
  _activeSession = new TrainingSession(stage);
  _onStopCallback = onStop;
  _buildOverlay(stage);
  return _activeSession;
}

/// Stop and tear down the current training session (no-op if none active).
export function stopTraining() {
  _activeSession = null;
  _destroyOverlay();
  const cb = _onStopCallback;
  _onStopCallback = null;
  if (typeof cb === 'function') cb();
}

/// Returns the currently active TrainingSession, or null.
export function getActiveTrainingSession() {
  return _activeSession;
}

/// Called by the game loop each frame to tick the drill and update the HUD.
/// @param {object} droneState  — physics drone state
/// @param {number} dtMs        — frame delta in milliseconds
/// @param {Function} [onPass]  — optional callback(session) when drill passes
/// @param {Function} [onFail]  — optional callback(session) when drill fails
export function updateTraining(droneState, dtMs, onPass, onFail) {
  if (!_activeSession || _activeSession.isDone) return;
  const r = _activeSession.tick(droneState, dtMs);
  _updateHud(r, _activeSession.stage.params);
  if (_activeSession.isDone) {
    if (_activeSession.passed && typeof onPass === 'function') onPass(_activeSession);
    if (!_activeSession.passed && typeof onFail === 'function') onFail(_activeSession);
  }
}

// ---------------------------------------------------------------------------
// DOM helpers (all lazy — deferred until startTraining() is called)
// ---------------------------------------------------------------------------

function _destroyOverlay() {
  if (_tipInterval) { _tipInterval(); _tipInterval = null; }
  // Close via window-chrome (hides the window; does NOT remove it from the DOM
  // so position/bg persist across sessions and the panel can reopen without
  // re-registering).  Falls back to direct DOM removal if window-chrome is
  // unavailable (e.g. test environments that stub document only).
  if (_panelEl) {
    closeWindow('training-panel');
  } else if (_overlayEl && _overlayEl.parentNode) {
    _overlayEl.parentNode.removeChild(_overlayEl);
  }
  _overlayEl = null;
}

function _buildOverlay(stage) {
  _injectStyles();

  // The first-run landing card (tutorial.js) sits at z-index 210 with
  // pointer-events: auto and inset: 0 — it covers the entire viewport and
  // will silently swallow every click on the training overlay (z-index 180)
  // if it is still visible.  Starting a drill is an implicit choice, so
  // dismiss the card and mark the tutorial seen so it won't reappear.
  const landingCard = document.getElementById('landing-card-overlay');
  if (landingCard && landingCard.parentNode) {
    landingCard.parentNode.removeChild(landingCard);
    // Mark tutorial seen so the card doesn't re-appear on the next page load.
    try {
      if (globalThis.localStorage) {
        globalThis.localStorage.setItem('fpv_tutorial_seen', '1');
      }
    } catch { /* ignore — private-browsing / storage quota */ }
  }

  const stageIndex = DRILL_STAGES.findIndex((s) => s.id === stage.id);

  // Build drill ladder from the canonical player profile (loadProfile reads the
  // correct versioned storage key + guards corrupt/absent data → { records: {} }).
  let profile = { records: {} };
  try {
    profile = loadProfile() || { records: {} };
  } catch { /* ignore — fall back to empty profile */ }
  const seqStatus = getDrillSequenceStatus(profile);
  const ladderHtml = buildDrillLadderHtml(seqStatus, stageIndex, profile);

  // Create the persistent panel body the first time, then re-use it.
  // window-chrome wraps it in a draggable .app-window frame.
  if (!_panelEl) {
    _panelEl = document.createElement('div');
    _panelEl.id = 'training-panel';
    // Append to body so registerWindow can move it into #window-layer.
    const container = document.getElementById('ui-overlay') || document.body;
    container.appendChild(_panelEl);
    registerWindow(_panelEl, {
      id: 'training-panel',
      title: 'Training',
      defaultSize: { width: 360 },
      defaultPos: { top: 44, center: true },
      persistOpen: true,
      startOpen: false,
      onClose: () => { stopTraining(); },
    });
  }

  // Rebuild the body HTML for this drill (title, brief, ladder, meter).
  _panelEl.innerHTML = `
    <div class="tr-card">
      <div class="tr-header">
        <span class="tr-badge">TRAINING</span>
        <span class="tr-title" id="tr-title"></span>
      </div>
      <div class="tr-brief" id="tr-brief"></div>
      <div class="tr-target-box" id="tr-target-box">
        <div class="tr-target-label">TARGET ZONE</div>
        <div class="tr-indicator" id="tr-indicator"></div>
      </div>
      <div class="tr-meter-wrap">
        <div class="tr-meter-bg">
          <div class="tr-meter-fill" id="tr-meter-fill"></div>
        </div>
        <div class="tr-meter-label" id="tr-meter-label">0.0 / 5.0 s</div>
      </div>
      <div class="tr-tips" id="tr-tips"></div>
      <div class="tr-ladder-section">
        <div class="tr-ladder-heading">DRILL SEQUENCE</div>
        <div id="tr-drill-ladder">${ladderHtml}</div>
      </div>
    </div>
  `;

  _panelEl.querySelector('#tr-title').textContent = stage.title;
  _panelEl.querySelector('#tr-brief').textContent = stage.brief;

  // Tips cycle — rotate through all tips every 6 s while overlay is active.
  if (_tipInterval) { _tipInterval(); _tipInterval = null; }
  const tipsEl = _panelEl.querySelector('#tr-tips');
  _tipInterval = applyTipsToEl(tipsEl, stage.tips);

  // Wire up "▶ Start" buttons in the ladder
  _panelEl.querySelectorAll('.tr-drill-start').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.drillIndex, 10);
      if (Number.isFinite(idx)) {
        const cb = _onStopCallback;
        _onStopCallback = null;
        _activeSession = null;
        // Don't destroy overlay — just rebuild with new stage content.
        startTraining(idx, cb);
      }
    });
  });

  _overlayEl = _panelEl; // alias for _updateHud / _showResult compat
  openWindow('training-panel');
}

/// Update the in-flight HUD elements each frame.
function _updateHud(evalResult, params) {
  if (!_overlayEl) return;
  const { fraction, inBand, status } = evalResult;
  const evalType = _activeSession?.stage?.evalType;

  const fill = _overlayEl.querySelector('#tr-meter-fill');
  const label = _overlayEl.querySelector('#tr-meter-label');
  const indicator = _overlayEl.querySelector('#tr-indicator');
  const targetBox = _overlayEl.querySelector('#tr-target-box');

  if (fill) fill.style.width = `${Math.round(fraction * 100)}%`;
  if (label) label.textContent = hudLabelText(evalType, evalResult, params);

  if (indicator) {
    indicator.className = `tr-indicator${inBand ? ' tr-indicator-in' : ''}`;
  }
  if (targetBox) {
    targetBox.className = `tr-target-box${inBand ? ' tr-target-in' : ''}`;
  }

  if (status === 'pass' || status === 'fail') {
    _showResult(status, evalResult);
  }
}

function _showResult(status, evalResult) {
  if (!_overlayEl) return;
  const card = _overlayEl.querySelector('.tr-card');
  if (!card) return;

  const isPass = status === 'pass';

  // Medal computation (only on pass, use elapsedMs as the timed value).
  const stage = _activeSession?.stage;
  const evalType = stage?.evalType;
  const tiers = stage?.tiers;
  let medalHtml = '';
  if (isPass && tiers) {
    const medal = medalFor(evalResult.elapsedMs, tiers);
    if (medal) {
      medalHtml = `<div class="tr-medal tr-medal-${medal}">${MEDAL_GLYPH[medal]} ${medal.toUpperCase()}</div>`;
    }
    const next = nextTierDelta(evalResult.elapsedMs, tiers);
    if (next && !medal) {
      const deltaSec = (next.delta / 1000).toFixed(1);
      medalHtml = `<div class="tr-next-tier">${deltaSec}s off ${next.nextMedal}</div>`;
    } else if (next && medal !== 'gold') {
      const deltaSec = (next.delta / 1000).toFixed(1);
      medalHtml += `<div class="tr-next-tier">${deltaSec}s off ${next.nextMedal}</div>`;
    }
  }

  // Build a drill-type-appropriate result line via the pure helper — never shows NaN.
  const resultLine = resultLineText(evalType, isPass, evalResult);

  card.innerHTML = `
    <div class="tr-result-badge ${isPass ? 'tr-pass' : 'tr-fail'}">
      ${isPass ? 'PASS' : 'FAIL'}
    </div>
    ${medalHtml}
    <div class="tr-result-line">
      ${resultLine}
    </div>
    <button class="tr-retry" id="tr-retry">Try again</button>
    <button class="tr-quit-result" id="tr-quit-result">Exit training</button>
  `;

  card.querySelector('#tr-retry').addEventListener('click', () => {
    const stageIndex = DRILL_STAGES.findIndex((s) => s.id === (_activeSession?.stage?.id));
    const cb = _onStopCallback;
    _onStopCallback = null; // don't fire on teardown
    _activeSession = null;
    _destroyOverlay();
    startTraining(stageIndex >= 0 ? stageIndex : 0, cb);
  });

  card.querySelector('#tr-quit-result').addEventListener('click', () => {
    stopTraining();
  });
}

let _stylesInjected = false;
function _injectStyles() {
  if (_stylesInjected) return;
  _stylesInjected = true;

  const style = document.createElement('style');
  style.id = 'training-styles';
  // Styles are scoped to #training-panel (the .win-body inside window-chrome).
  // window-chrome owns position/z-index/drag — we only style the content.
  style.textContent = `
    #training-panel {
      font-family: 'Courier New', monospace;
      min-width: 280px;
    }
    #training-panel .tr-card {
      padding: 10px 14px 10px;
      color: #cfe;
    }
    #training-panel .tr-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    #training-panel .tr-badge {
      background: rgba(0, 255, 136, 0.15);
      border: 1px solid rgba(0, 255, 136, 0.4);
      border-radius: 4px;
      color: #00ff88;
      font-size: 10px;
      font-weight: bold;
      letter-spacing: 0.12em;
      padding: 2px 7px;
    }
    #training-panel .tr-title {
      color: #e8f0ff;
      font-size: 14px;
      font-weight: bold;
      flex: 1;
    }
    #training-panel .tr-brief {
      font-size: 12px;
      color: #9ab;
      margin-bottom: 10px;
      line-height: 1.5;
    }
    #training-panel .tr-target-box {
      border: 2px dashed rgba(0, 200, 255, 0.4);
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      gap: 10px;
      transition: border-color 0.15s, background 0.15s;
    }
    #training-panel .tr-target-box.tr-target-in {
      border-color: rgba(0, 255, 136, 0.7);
      background: rgba(0, 255, 136, 0.07);
    }
    #training-panel .tr-target-label {
      font-size: 10px;
      color: #7aa;
      letter-spacing: 0.1em;
      flex: 1;
    }
    #training-panel .tr-indicator {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: rgba(255, 80, 80, 0.7);
      border: 2px solid rgba(255, 80, 80, 0.9);
      transition: background 0.12s, border-color 0.12s;
    }
    #training-panel .tr-indicator.tr-indicator-in {
      background: rgba(0, 255, 136, 0.8);
      border-color: rgba(0, 255, 136, 1);
    }
    #training-panel .tr-meter-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    #training-panel .tr-meter-bg {
      flex: 1;
      height: 8px;
      background: rgba(255,255,255,0.08);
      border-radius: 4px;
      overflow: hidden;
    }
    #training-panel .tr-meter-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #00aa55, #00ff88);
      border-radius: 4px;
      transition: width 0.12s;
    }
    #training-panel .tr-meter-label {
      font-size: 11px;
      color: #9ab;
      min-width: 72px;
      text-align: right;
    }
    #training-panel .tr-tips {
      font-size: 11px;
      color: #7a9cc2;
      font-style: italic;
      line-height: 1.4;
    }
    /* Result screen */
    #training-panel .tr-result-badge {
      font-size: 36px;
      font-weight: bold;
      text-align: center;
      letter-spacing: 0.15em;
      padding: 12px 0 6px;
    }
    #training-panel .tr-result-badge.tr-pass { color: #00ff88; }
    #training-panel .tr-result-badge.tr-fail { color: #ff4455; }
    #training-panel .tr-result-line {
      text-align: center;
      font-size: 13px;
      color: #9ab;
      margin-bottom: 16px;
    }
    #training-panel #tr-retry,
    #training-panel #tr-quit-result {
      display: block;
      width: 100%;
      margin-bottom: 6px;
      padding: 8px;
      border-radius: 5px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    #training-panel #tr-retry {
      background: rgba(0, 255, 136, 0.8);
      color: #04130b;
      border: none;
      font-weight: bold;
    }
    #training-panel #tr-quit-result {
      background: #1a1a38;
      color: #9ab;
      border: 1px solid #2a2a50;
    }
    #training-panel #tr-retry:hover,
    #training-panel #tr-quit-result:hover { filter: brightness(1.12); }
    #training-panel .tr-medal {
      text-align: center;
      font-size: 28px;
      font-weight: bold;
      letter-spacing: 0.1em;
      margin: 6px 0;
    }
    #training-panel .tr-medal-gold   { color: #ffd700; }
    #training-panel .tr-medal-silver { color: #c0c0c0; }
    #training-panel .tr-medal-bronze { color: #cd7f32; }
    #training-panel .tr-next-tier {
      text-align: center;
      font-size: 11px;
      color: #8a9cc0;
      margin-bottom: 6px;
      font-style: italic;
    }
    /* Drill ladder section */
    #training-panel .tr-ladder-section {
      margin-top: 10px;
      border-top: 1px solid rgba(0, 255, 136, 0.15);
      padding-top: 8px;
    }
    #training-panel .tr-ladder-heading {
      font-size: 9px;
      letter-spacing: 0.14em;
      color: rgba(0, 255, 136, 0.55);
      margin-bottom: 6px;
      font-weight: bold;
    }
    #training-panel .tr-ladder {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    #training-panel .tr-drill-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 6px;
      border-radius: 4px;
      font-size: 11px;
      transition: background 0.1s;
    }
    #training-panel .tr-drill-row-locked {
      opacity: 0.38;
    }
    #training-panel .tr-drill-row-completed {
      color: #8ecfa0;
    }
    #training-panel .tr-drill-row-next {
      background: rgba(0, 255, 136, 0.08);
      border: 1px solid rgba(0, 255, 136, 0.22);
      color: #d0ffe8;
    }
    #training-panel .tr-drill-row-active {
      background: rgba(0, 200, 255, 0.1);
      border: 1px solid rgba(0, 200, 255, 0.3);
    }
    #training-panel .tr-drill-icon {
      width: 16px;
      text-align: center;
      flex-shrink: 0;
      font-size: 10px;
    }
    #training-panel .tr-drill-done {
      color: #00cc66;
      font-weight: bold;
    }
    #training-panel .tr-drill-next-icon {
      color: #00ff88;
    }
    #training-panel .tr-drill-name {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #training-panel .tr-drill-medal {
      font-size: 12px;
      flex-shrink: 0;
    }
    #training-panel .tr-drill-start {
      background: rgba(0, 255, 136, 0.75);
      color: #04130b;
      border: none;
      border-radius: 3px;
      font: inherit;
      font-size: 10px;
      font-weight: bold;
      padding: 2px 7px;
      cursor: pointer;
      flex-shrink: 0;
    }
    #training-panel .tr-drill-start:hover { filter: brightness(1.15); }
    #training-panel .tr-ladder-empty {
      font-size: 11px;
      color: #778;
      font-style: italic;
    }
  `;
  document.head.appendChild(style);
}
