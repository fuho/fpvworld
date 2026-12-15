// Training mode pairs each attempt with a fresh, venue-relative set of targets.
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

import { EvalType, DRILL_STAGES } from './training-eval.js';

// ---------------------------------------------------------------------------
// Medal helpers — extracted to training-medals.js; re-exported here for
// back-compat so all existing callers (`import { medalFor } from './training.js'`)
// continue to work unchanged.
// ---------------------------------------------------------------------------

export { MEDAL_GLYPH, MEDAL_COLOR, medalFor, nextTierDelta } from './training-medals.js';

// Internal aliases used by _showResult() below.
import { medalFor, nextTierDelta, MEDAL_GLYPH } from './training-medals.js';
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

import { closeFlightMenu } from './flight-menu.js';
import { keyLabel } from './keyboard-bindings.js';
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

import { hudLabelText, resultLineText, buildDrillLadderHtml, hoverCorrection } from './training-hud.js';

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
let host = {};
let guided = false;
let lastHudAt = 0;

export function configureTraining(callbacks) { host = callbacks; }

export function retryTraining() {
  if (!_activeSession) return;
  const index = DRILL_STAGES.findIndex(stage => stage.id === _activeSession.stage.id);
  switchDrill(index);
}

function switchDrill(index) {
  const cb = _onStopCallback;
  _onStopCallback = null;
  startTraining(index, cb, guided, _activeSession?.campaignId);
}

/// Start the training mode for a given stage index (default 0).
/// @param {number} stageIndex   — index into DRILL_STAGES
/// @param {Function} onStop     — called when the session ends (pass/fail/quit)
/// @returns {TrainingSession}
export function startTraining(stageIndex = 0, onStop = null, useGuide = false, campaignId = null) {
  stopTraining(); // tear down any previous session

  const template = DRILL_STAGES[stageIndex] || DRILL_STAGES[0];
  guided = useGuide;
  const stage = host.prepare?.(template, guided, campaignId) ?? template;
  lastHudAt = 0;
  _activeSession = new TrainingSession(stage);
  _activeSession.campaignId = campaignId;
  _onStopCallback = onStop;
  _buildOverlay(stage);
  return _activeSession;
}

/// Stop and tear down the current training session (no-op if none active).
export function stopTraining() {
  if (!_activeSession) return;
  _activeSession = null;
  host.stop?.();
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
  const session = _activeSession;
  const r = session.tick(droneState, dtMs);
  // Persist the result before rendering the campaign's next available stage.
  if (session.isDone) {
    if (session.passed && typeof onPass === 'function') onPass(session);
    if (!session.passed && typeof onFail === 'function') onFail(session);
  }
  if (_activeSession === session && (session.isDone || !lastHudAt || r.elapsedMs - lastHudAt >= 50 || r.status === 'waiting')) {
    _updateHud(r, session.stage.params, droneState);
    lastHudAt = r.elapsedMs;
  }
}

// ---------------------------------------------------------------------------
// DOM helpers (all lazy — deferred until startTraining() is called)
// ---------------------------------------------------------------------------

function _destroyOverlay() {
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

  closeFlightMenu();

  const stageIndex = DRILL_STAGES.findIndex((s) => s.id === stage.id);
  const circuit = host.circuit?.(_activeSession.campaignId);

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
      defaultSize: { width: 296 },
      defaultPos: { top: 108, left: 16 },
      persistOpen: false,
      startOpen: false,
      onClose: () => { stopTraining(); },
    });
  }

  // Rebuild the body HTML for this drill (title, brief, ladder, meter).
  _panelEl.innerHTML = `
    <div class="tr-card">
      <div class="tr-header">
        <span class="tr-badge">${circuit?.number ?? stageIndex + 1} / ${circuit?.total ?? DRILL_STAGES.length}</span>
        <strong class="tr-title" id="tr-title"></strong>
        <span id="tr-time"></span>
      </div>
      <div id="tr-cue"></div>
      <div id="tr-data"></div>
      <div id="tr-trim"></div>
      <div class="tr-meter-wrap">
        <div class="tr-meter-bg">
          <div class="tr-meter-fill" id="tr-meter-fill"></div>
        </div>
        <div class="tr-meter-label" id="tr-meter-label">0.0 / 5.0 s</div>
      </div>
      <details class="tr-ladder-section" ${circuit ? 'hidden' : ''}>
        <summary>Drill sequence</summary>
        <div class="tr-brief" id="tr-brief"></div>
        <div id="tr-drill-ladder">${ladderHtml}</div>
      </details>
    </div>
  `;

  _panelEl.querySelector('#tr-title').textContent = stage.title;
  _panelEl.querySelector('#tr-brief').textContent = stage.brief;

  _panelEl.querySelectorAll('.tr-drill-start').forEach(btn => {
    btn.addEventListener('click', () => switchDrill(Number(btn.dataset.drillIndex)));
  });
  _panelEl.querySelector('#tr-cue').textContent = armHint();
  _overlayEl = _panelEl; // alias for _updateHud / _showResult compat
  openWindow('training-panel');
}

function armHint(keyboard = true) {
  if (!keyboard) return 'Arm with your switch or ' + keyLabel('toggleArm');
  return `Arm with ${keyLabel('toggleArm') || 'your switch'} to begin`;
}

function guidance(type, result, params, state) {
  const height = state.heightAboveGround;
  if (result.status === 'waiting') return armHint(state.keyboard);
  if (type === EvalType.GATE_PASS) return `Fly through gate ${result.gatesPassed + 1}`;
  if (type === EvalType.SPEED_BURST) return result.inBurst ? 'Hold your speed' : 'Accelerate to 8 m/s';
  if (type === EvalType.WAYPOINT_RUN) {
    return `Marker ${result.waypointIndex + 1}  ·  ${result.distanceToNextM.toFixed(1)} m away`;
  }
  const adjust = state.keyboard ? hoverCorrection(state, params.box) : '';
  if (adjust && height > 0.45) return `Tap ${adjust} to correct drift`;
  if (result.inBand) {
    if (type === EvalType.YAW_SPIN) return 'Yaw two turns inside the box';
    if (state.linear_velocity?.z > 0.8) return 'Ease off the throttle';
    if (state.linear_velocity?.z < -0.8) return 'Add a little throttle';
    return 'Hold steady inside the box';
  }
  if (height < params.targetAltM - params.boxHalfM.z) return state.keyboard ? 'Hold W to lift, aim for 2 m' : 'Raise throttle gently to 2 m';
  if (height > params.targetAltM + params.boxHalfM.z) return state.keyboard ? 'Tap S to descend to 2 m' : 'Lower throttle gently to 2 m';
  return 'Move back inside the box';
}

function _updateHud(r, params, state) {
  if (!_overlayEl) return;
  if (r.status === 'pass' || r.status === 'fail') {
    _showResult(r.status, r);
    return;
  }
  const type = _activeSession.stage.evalType;
  const target = _overlayEl.querySelector('.tr-card');
  target.classList.toggle('on-target', !!(r.inBand || r.inBurst));
  _overlayEl.querySelector('#tr-time').textContent = `${Math.ceil((params.timeLimitMs - r.elapsedMs) / 1000)} s`;
  _overlayEl.querySelector('#tr-cue').textContent = guidance(type, r, params, state);
  const height = Math.max(0, state.heightAboveGround || 0).toFixed(1);
  const vz = state.linear_velocity?.z || 0;
  _overlayEl.querySelector('#tr-data').textContent = type === EvalType.SPEED_BURST
    ? `Speed  ${(state.airspeedMs || 0).toFixed(1)} m/s`
    : `Height  ${height} m    ${vz < -0.05 ? '↓' : '↑'} ${Math.abs(vz).toFixed(1)} m/s`;
  _overlayEl.querySelector('#tr-trim').textContent = state.keyboard && params.box
    ? 'W / S adjust throttle  ·  Shift for fine trim' : '';
  _overlayEl.querySelector('#tr-meter-fill').style.width = `${Math.round(r.fraction * 100)}%`;
  _overlayEl.querySelector('#tr-meter-label').textContent = hudLabelText(type, r, params);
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
  const resultLine = evalResult.reason || resultLineText(evalType, isPass, evalResult);
  const nextIndex = DRILL_STAGES.findIndex(s => s.id === stage.id) + 1;
  const circuit = host.circuit?.(_activeSession.campaignId);
  const qualified = isPass && tiers && medalFor(evalResult.elapsedMs, tiers);
  const next = circuit ? (qualified && circuit.nextTitle) : (isPass && DRILL_STAGES[nextIndex]?.title);
  const badge = circuit && isPass && !qualified ? 'Bronze required' : isPass ? 'PASS' : 'FAIL';

  card.innerHTML = `
    <div class="tr-result-badge ${isPass ? 'tr-pass' : 'tr-fail'}">
      ${badge}
    </div>
    ${medalHtml}
    <div class="tr-result-line">
      ${resultLine}
    </div>
    ${circuit?.milestone && qualified ? `<div>Earned · ${circuit.milestone}</div>` : ''}
    ${next ? `<button id="tr-next">Next · ${next}</button>` : ''}
    <button id="tr-retry">Try again</button>
    <button class="tr-quit-result" id="tr-quit-result">${circuit ? 'View circuit' : 'Exit training'}</button>
  `;

  if (next) card.querySelector('#tr-next').addEventListener('click', () => {
    if (circuit) circuit.advance();
    else switchDrill(nextIndex);
  });
  card.querySelector('#tr-retry').addEventListener('click', retryTraining);
  card.querySelector('#tr-quit-result').addEventListener('click', () => {
    stopTraining();
    if (circuit) host.leaveCircuit();
  });
  card.querySelector(next ? '#tr-next' : '#tr-retry')?.focus?.({ preventScroll: true });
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
    #training-panel { color: #eef4fa; font: 13px/1.45 var(--ui-font-sans, system-ui); }
    #training-panel .tr-card { padding: 12px 14px; }
    #training-panel .tr-header, #training-panel .tr-meter-wrap, #training-panel .tr-drill-row {
      display: flex; align-items: center; gap: 9px;
    }
    #training-panel .tr-badge, #training-panel #tr-time, #training-panel #tr-meter-label {
      color: #b6cadd; font-size: 12px; font-variant-numeric: tabular-nums;
    }
    #training-panel .tr-title { font-size: 15px; flex: 1; }
    #training-panel #tr-cue { margin-top: 10px; font-weight: 600; color: #ffda91; }
    #training-panel .on-target #tr-cue, #training-panel .tr-pass { color: #6decd3; }
    #training-panel #tr-data { color: #d3e2ef; font-variant-numeric: tabular-nums; white-space: pre; margin: 4px 0 7px; }
    #training-panel #tr-trim:not(:empty) { font-size: 12px; color: #b6cadd; margin: 0 0 9px; }
    #training-panel .tr-meter-bg { height: 6px; background: #394458; flex: 1; border-radius: 4px; overflow: hidden; }
    #training-panel #tr-meter-fill { width: 0; height: 100%; background: #5eead4; }
    #training-panel details { border-top: 1px solid #ffffff20; margin-top: 10px; padding-top: 8px; }
    #training-panel summary { cursor: pointer; color: #bfcedd; font-size: 12px; }
    #training-panel .tr-brief { padding: 9px 0; }
    #training-panel .tr-drill-row { min-height: 28px; font-size: 12px; }
    #training-panel .tr-drill-name { flex: 1; }
    #training-panel .tr-drill-row-locked { color: #99adbf; }
    #training-panel .tr-drill-row-active { color: #5eead4; }
    #training-panel .tr-result-badge { font-size: 19px; font-weight: 750; letter-spacing: .06em; }
    #training-panel .tr-medal { color: #ffda91; font-weight: 700; }
    #training-panel .tr-result-line { margin: 8px 0; }
    #training-panel button { cursor: pointer; padding: 7px 10px; margin: 3px 4px 3px 0; background: #263445; color: #f0f7ff; border: 1px solid #ffffff29; border-radius: 6px; }
    #training-panel button:hover { filter: brightness(1.25); }
    #training-panel #tr-next, #training-panel .tr-fail ~ #tr-retry {
      display: block; width: 100%; background: #5eead4; color: #0b1c28; font-weight: 700;
    }
  `;
  document.head.appendChild(style);
}
