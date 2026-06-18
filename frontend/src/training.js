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


// ---------------------------------------------------------------------------
// TrainingSession — mutable state machine for one drill attempt
// ---------------------------------------------------------------------------

export class TrainingSession {
  /// @param {object} stage — one entry from DRILL_STAGES
  constructor(stage) {
    this.stage = stage;
    this.progress = { inBand: false, holdMs: 0, elapsedMs: 0 };
    this.result = null;       // null | 'pass' | 'fail'
    this.evalResult = null;   // last evaluateDrillObjective return value
  }

  /// Call once per rendered frame while the session is active.
  /// @param {object} droneState  — physics drone state
  /// @param {number} dtMs        — frame delta (ms)
  /// @returns {object}           — evaluateDrillObjective result
  tick(droneState, dtMs) {
    if (this.result !== null) return this.evalResult; // already done
    const r = evaluateDrillObjective(
      this.stage.evalType,
      droneState,
      this.stage.params,
      this.progress,
      dtMs,
    );
    this.evalResult = r;
    if (r.status === 'pass' || r.status === 'fail') {
      this.result = r.status;
    }
    return r;
  }

  get isDone() { return this.result !== null; }
  get passed()  { return this.result === 'pass'; }
}

// ---------------------------------------------------------------------------
// Persistence — best drill times (parallel to course-store.js)
// ---------------------------------------------------------------------------

const TRAINING_STORAGE_PREFIX = 'fpvsim_training_';

/// Load the best completion time (ms) for a drill id, or null.
export function loadDrillBest(drillId, store = globalThis.localStorage) {
  try {
    const raw = store && store.getItem(TRAINING_STORAGE_PREFIX + drillId);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return typeof v.bestMs === 'number' && Number.isFinite(v.bestMs) && v.bestMs > 0
      ? v : null;
  } catch {
    return null;
  }
}

/// Save completion time; only persists if it is a new record.
/// @returns {boolean} true if a new record was set
export function saveDrillBest(drillId, completionMs, store = globalThis.localStorage) {
  if (!drillId || typeof completionMs !== 'number' || !Number.isFinite(completionMs) || completionMs <= 0) {
    return false;
  }
  const current = loadDrillBest(drillId, store);
  if (current && completionMs >= current.bestMs) return false;
  try {
    store.setItem(TRAINING_STORAGE_PREFIX + drillId, JSON.stringify({ bestMs: completionMs, timestamp: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Drill ladder sequence — unlock / progression logic (pure, headless-testable)
// ---------------------------------------------------------------------------

/// Stage status for the progression ladder.
/// Returns an array parallel to DRILL_STAGES:
///   { id, title, index, status: 'completed'|'next'|'locked' }
///
/// Rules:
///   - Stage 0 is always at least 'next' (first available).
///   - A stage is 'completed' if the player profile holds a record for it.
///   - A stage is 'next' if all previous stages are 'completed' and this one
///     has not yet been completed.
///   - A stage is 'locked' if any earlier stage is still 'next' or 'locked'.
///
/// `profile` is a player-profile object from loadProfile() (or { records: {} }).
/// Alternatively pass a plain `store` (localStorage-compatible) via `storeOrProfile`
/// and the function will look up completion records by drill id.
///
/// To keep the logic pure and decoupled from DOM/import ordering we accept the
/// profile object directly; the caller is responsible for loading it first.
export function getDrillSequenceStatus(profile) {
  const records = (profile && typeof profile.records === 'object') ? profile.records : {};
  const result = [];
  let allPrevCompleted = true;

  for (let i = 0; i < DRILL_STAGES.length; i++) {
    const stage = DRILL_STAGES[i];
    const hasRecord = !!(records[stage.id] && typeof records[stage.id].bestMs === 'number' && records[stage.id].bestMs > 0);

    let status;
    if (hasRecord) {
      status = 'completed';
    } else if (allPrevCompleted) {
      status = 'next';
    } else {
      status = 'locked';
    }

    result.push({ id: stage.id, title: stage.title, index: i, status });

    if (!hasRecord) {
      allPrevCompleted = false;
    }
  }
  return result;
}

/// Convenience: is stage `index` (0-based) available to play?
/// Available = completed or next (i.e. not locked).
export function isDrillAvailable(index, profile) {
  const seq = getDrillSequenceStatus(profile);
  return seq[index] ? seq[index].status !== 'locked' : false;
}

// ---------------------------------------------------------------------------
// Drill ladder HTML builder (pure — no DOM access, exported for unit tests)
// ---------------------------------------------------------------------------

/// Escape a string for safe HTML attribute and text content interpolation.
/// Prevents XSS if this helper is ever called with non-static data in future.
function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/// Build the HTML string for the drill sequence ladder section.
///
/// @param {Array} sequenceStatus — result from getDrillSequenceStatus(profile)
///   Each entry: { id: string, title: string, index: number, status: 'locked'|'next'|'completed' }
/// @param {number} [currentStageIndex] — index of the currently active drill (-1 if none)
/// @param {object} [profile] — player profile object ({ records: { [drillId]: { bestMs } } }).
///   When provided, completed drills show their earned medal glyph (🥇/🥈/🥉) and color.
/// @returns {string} HTML string safe to set as innerHTML inside a container div
///
/// Each row shows: status icon (🔒 locked | ✓ completed | ▶ next), drill title,
/// medal badge if completed (with glyph when profile record exists), and a
/// "▶ Start" button for the next available drill.
export function buildDrillLadderHtml(sequenceStatus, currentStageIndex = -1, profile = null) {
  if (!Array.isArray(sequenceStatus) || sequenceStatus.length === 0) {
    return '<div class="tr-ladder-empty">No drills available</div>';
  }

  // Build a lookup map from drill id → DRILL_STAGES entry so we can access tiers.
  const stageByIdMap = new Map(DRILL_STAGES.map((s) => [s.id, s]));

  // Extract records from the profile (null-safe).
  const records = (profile && typeof profile.records === 'object') ? profile.records : {};

  const rows = sequenceStatus.map((entry) => {
    const isActive = entry.index === currentStageIndex;
    const isLocked = entry.status === 'locked';
    const isCompleted = entry.status === 'completed';
    const isNext = entry.status === 'next';

    // Escape user-visible strings — currently static, but safe for future extensibility.
    const safeTitle = _escHtml(entry.title ?? '');
    const safeId    = _escHtml(entry.id ?? '');

    // Status icon
    let icon;
    if (isLocked) icon = '<span class="tr-drill-lock" aria-label="locked">🔒</span>';
    else if (isCompleted) icon = '<span class="tr-drill-done" aria-label="completed">✓</span>';
    else icon = '<span class="tr-drill-next-icon" aria-label="next">▶</span>';

    // Medal badge — shown for completed entries.
    // When the player profile has a record for this drill, resolve the actual
    // medal tier and render the corresponding glyph (🥇/🥈/🥉) with its color.
    // Falls back to an empty badge span if no record or no earned medal.
    let medalBadge = '';
    if (isCompleted) {
      const drillRecord = records[entry.id];
      const stage = stageByIdMap.get(entry.id);
      const medal = (drillRecord && stage && typeof drillRecord.bestMs === 'number')
        ? medalFor(drillRecord.bestMs, stage.tiers)
        : null;
      const glyphContent = medal
        ? `<span aria-label="${medal} medal">${MEDAL_GLYPH[medal]}</span>`
        : '';
      const colorStyle = medal ? ` style="color:${MEDAL_COLOR[medal]}"` : '';
      medalBadge = `<span class="tr-drill-medal tr-drill-medal-${medal ?? 'none'}"${colorStyle} data-drill-id="${safeId}">${glyphContent}</span>`;
    }

    // CTA button — only on the next (unlocked, not yet completed) drill
    const ctaBtn = isNext
      ? `<button class="tr-drill-start" data-drill-index="${entry.index}" aria-label="Start ${safeTitle}">▶ Start</button>`
      : '';

    const rowClass = [
      'tr-drill-row',
      isLocked ? 'tr-drill-row-locked' : '',
      isCompleted ? 'tr-drill-row-completed' : '',
      isNext ? 'tr-drill-row-next' : '',
      isActive ? 'tr-drill-row-active' : '',
    ].filter(Boolean).join(' ');

    return `<div class="${rowClass}" data-drill-index="${entry.index}">
      <span class="tr-drill-icon">${icon}</span>
      <span class="tr-drill-name">${safeTitle}</span>
      ${medalBadge}
      ${ctaBtn}
    </div>`;
  });

  return `<div class="tr-ladder">${rows.join('')}</div>`;
}

// ---------------------------------------------------------------------------
// DOM overlay (deferred — never executed at import time)
// ---------------------------------------------------------------------------

let _overlayEl = null;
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

/// Pure helper: cycles tips array on tipsEl using setInterval.
/// Returns a cleanup function that clears the interval.
/// No-op (returns no-op cleanup) if tips.length <= 1.
/// Exported for unit tests.
export function cycleTips(tips, tipsEl, intervalMs = 6000) {
  if (!tips || tips.length <= 1) return () => {};
  let idx = 0;
  const id = setInterval(() => {
    idx = (idx + 1) % tips.length;
    // tipsEl.isConnected is false when detached from DOM; plain objects lack it
    // (undefined), so the check is satisfied for test fakes.
    if (tipsEl && tipsEl.isConnected !== false) {
      tipsEl.textContent = tips[idx];
    }
  }, intervalMs);
  return () => clearInterval(id);
}

/// Null-safe tips initialiser: sets the first tip text and starts the cycle.
/// Returns a cleanup function (or no-op). Safe when tipsEl is null (element
/// not found) or when tips is empty — exported for unit tests.
export function applyTipsToEl(tipsEl, tips) {
  if (!tipsEl || !tips || tips.length === 0) return () => {};
  tipsEl.textContent = tips[0];
  return cycleTips(tips, tipsEl);
}

function _destroyOverlay() {
  if (_tipInterval) { _tipInterval(); _tipInterval = null; }
  if (_overlayEl && _overlayEl.parentNode) {
    _overlayEl.parentNode.removeChild(_overlayEl);
  }
  _overlayEl = null;
}

function _buildOverlay(stage) {
  _injectStyles();

  const stageIndex = DRILL_STAGES.findIndex((s) => s.id === stage.id);

  // Build drill ladder from the canonical player profile (loadProfile reads the
  // correct versioned storage key + guards corrupt/absent data → { records: {} }).
  let profile = { records: {} };
  try {
    profile = loadProfile() || { records: {} };
  } catch { /* ignore — fall back to empty profile */ }
  const seqStatus = getDrillSequenceStatus(profile);
  const ladderHtml = buildDrillLadderHtml(seqStatus, stageIndex, profile);

  const el = document.createElement('div');
  el.id = 'training-overlay';
  el.innerHTML = `
    <div class="tr-card">
      <div class="tr-header">
        <span class="tr-badge">TRAINING</span>
        <span class="tr-title" id="tr-title"></span>
        <button class="tr-quit" title="Quit drill" aria-label="Quit drill">✕</button>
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

  el.querySelector('#tr-title').textContent = stage.title;
  el.querySelector('#tr-brief').textContent = stage.brief;

  // Tips cycle — rotate through all tips every 6 s while overlay is active.
  if (_tipInterval) { _tipInterval(); _tipInterval = null; }
  const tipsEl = el.querySelector('#tr-tips');
  _tipInterval = applyTipsToEl(tipsEl, stage.tips);

  el.querySelector('.tr-quit').addEventListener('click', () => {
    stopTraining();
  });

  // Wire up "▶ Start" buttons in the ladder
  el.querySelectorAll('.tr-drill-start').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.drillIndex, 10);
      if (Number.isFinite(idx)) {
        const cb = _onStopCallback;
        _onStopCallback = null;
        _activeSession = null;
        _destroyOverlay();
        startTraining(idx, cb);
      }
    });
  });

  const container = document.getElementById('ui-overlay') || document.body;
  container.appendChild(el);
  _overlayEl = el;
}

/// Pure helper: return the meter-label text for a given drill type and eval result.
/// No DOM access — exported so it can be unit-tested without a browser.
///
/// @param {string} evalType — EvalType constant
/// @param {object} evalResult — result from evaluateDrillObjective
/// @param {object} params — the stage's params object
/// @returns {string}
export function hudLabelText(evalType, evalResult, params) {
  if (evalType === EvalType.GATE_PASS) {
    const passed = evalResult.gatesPassed ?? 0;
    const required = evalResult.requiredGates ?? params.requiredGates ?? '?';
    return `${passed} / ${required} gates`;
  }
  if (evalType === EvalType.SPEED_BURST) {
    const holdSec = ((evalResult.holdMs ?? 0) / 1000).toFixed(1);
    const targetSec = (params.holdDurationMs / 1000).toFixed(1);
    return `${holdSec} / ${targetSec} s burst`;
  }
  if (evalType === EvalType.YAW_SPIN) {
    const accDeg = Math.round(evalResult.accumulatedDeg ?? 0);
    const reqDeg = evalResult.requiredDeg ?? (params.requiredRotations != null ? params.requiredRotations * 360 : 360);
    return `${accDeg}° / ${reqDeg}°`;
  }
  if (evalType === EvalType.WAYPOINT_RUN) {
    const wpIdx = evalResult.waypointIndex ?? 0;
    const total = evalResult.totalWaypoints ?? params.waypoints?.length ?? '?';
    return `${wpIdx} / ${total} waypoints`;
  }
  // hover_hold (default): show time-on-target vs required hold time.
  const holdSec = ((evalResult.holdMs ?? 0) / 1000).toFixed(1);
  const targetSec = (params.holdDurationMs / 1000).toFixed(1);
  return `${holdSec} / ${targetSec} s`;
}

/// Pure helper: return the result-line text for a given drill type, pass/fail status,
/// and eval result. No DOM access — exported for unit tests.
///
/// @param {string} evalType — EvalType constant
/// @param {boolean} isPass
/// @param {object} evalResult — result from evaluateDrillObjective
/// @returns {string}
export function resultLineText(evalType, isPass, evalResult) {
  const elapsed = (evalResult.elapsedMs / 1000).toFixed(1);
  if (evalType === EvalType.GATE_PASS) {
    const passed = evalResult.gatesPassed ?? 0;
    const required = evalResult.requiredGates ?? '?';
    return isPass
      ? `Passed ${passed}/${required} gates in ${elapsed}s`
      : `Passed ${passed}/${required} gates — keep practicing`;
  }
  if (evalType === EvalType.SPEED_BURST) {
    const holdSec = ((evalResult.holdMs ?? 0) / 1000).toFixed(1);
    return isPass
      ? `Sustained speed for ${holdSec}s in ${elapsed}s`
      : `Only held burst for ${holdSec}s — keep pushing`;
  }
  if (evalType === EvalType.YAW_SPIN) {
    const accDeg = Math.round(evalResult.accumulatedDeg ?? 0);
    const reqDeg = evalResult.requiredDeg ?? '?';
    return isPass
      ? `Completed ${accDeg}° of spin in ${elapsed}s`
      : `Accumulated ${accDeg}° / ${reqDeg}° — keep spinning`;
  }
  if (evalType === EvalType.WAYPOINT_RUN) {
    const wpIdx = evalResult.waypointIndex ?? 0;
    const total = evalResult.totalWaypoints ?? '?';
    return isPass
      ? `Hit all ${total} waypoints in ${elapsed}s`
      : `Reached ${wpIdx}/${total} waypoints — keep going`;
  }
  // hover_hold (default): show time-on-target vs elapsed.
  const holdsec = ((evalResult.holdMs ?? 0) / 1000).toFixed(1);
  return isPass
    ? `Held for ${holdsec}s in ${elapsed}s`
    : `Only held ${holdsec}s — keep practicing`;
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
  style.textContent = `
    #training-overlay {
      position: fixed;
      top: 44px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 180;
      pointer-events: auto;
      font-family: 'Courier New', monospace;
    }
    #training-overlay .tr-card {
      background: rgba(12, 12, 30, 0.94);
      border: 1px solid rgba(0, 255, 136, 0.4);
      border-radius: 8px;
      padding: 14px 18px 12px;
      min-width: 320px;
      max-width: 400px;
      color: #cfe;
      box-shadow: 0 4px 24px rgba(0, 0, 0, 0.5);
    }
    #training-overlay .tr-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    #training-overlay .tr-badge {
      background: rgba(0, 255, 136, 0.15);
      border: 1px solid rgba(0, 255, 136, 0.4);
      border-radius: 4px;
      color: #00ff88;
      font-size: 10px;
      font-weight: bold;
      letter-spacing: 0.12em;
      padding: 2px 7px;
    }
    #training-overlay .tr-title {
      color: #e8f0ff;
      font-size: 14px;
      font-weight: bold;
      flex: 1;
    }
    #training-overlay .tr-quit {
      background: none;
      border: none;
      color: #778;
      font-size: 15px;
      cursor: pointer;
      padding: 2px 4px;
      line-height: 1;
    }
    #training-overlay .tr-quit:hover { color: #ff5566; }
    #training-overlay .tr-brief {
      font-size: 12px;
      color: #9ab;
      margin-bottom: 10px;
      line-height: 1.5;
    }
    #training-overlay .tr-target-box {
      border: 2px dashed rgba(0, 200, 255, 0.4);
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      gap: 10px;
      transition: border-color 0.15s, background 0.15s;
    }
    #training-overlay .tr-target-box.tr-target-in {
      border-color: rgba(0, 255, 136, 0.7);
      background: rgba(0, 255, 136, 0.07);
    }
    #training-overlay .tr-target-label {
      font-size: 10px;
      color: #7aa;
      letter-spacing: 0.1em;
      flex: 1;
    }
    #training-overlay .tr-indicator {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: rgba(255, 80, 80, 0.7);
      border: 2px solid rgba(255, 80, 80, 0.9);
      transition: background 0.12s, border-color 0.12s;
    }
    #training-overlay .tr-indicator.tr-indicator-in {
      background: rgba(0, 255, 136, 0.8);
      border-color: rgba(0, 255, 136, 1);
    }
    #training-overlay .tr-meter-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    #training-overlay .tr-meter-bg {
      flex: 1;
      height: 8px;
      background: rgba(255,255,255,0.08);
      border-radius: 4px;
      overflow: hidden;
    }
    #training-overlay .tr-meter-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #00aa55, #00ff88);
      border-radius: 4px;
      transition: width 0.12s;
    }
    #training-overlay .tr-meter-label {
      font-size: 11px;
      color: #9ab;
      min-width: 72px;
      text-align: right;
    }
    #training-overlay .tr-tips {
      font-size: 11px;
      color: #7a9cc2;
      font-style: italic;
      line-height: 1.4;
    }
    /* Result screen */
    #training-overlay .tr-result-badge {
      font-size: 36px;
      font-weight: bold;
      text-align: center;
      letter-spacing: 0.15em;
      padding: 12px 0 6px;
    }
    #training-overlay .tr-result-badge.tr-pass { color: #00ff88; }
    #training-overlay .tr-result-badge.tr-fail { color: #ff4455; }
    #training-overlay .tr-result-line {
      text-align: center;
      font-size: 13px;
      color: #9ab;
      margin-bottom: 16px;
    }
    #training-overlay #tr-retry,
    #training-overlay #tr-quit-result {
      display: block;
      width: 100%;
      margin-bottom: 6px;
      padding: 8px;
      border-radius: 5px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    #training-overlay #tr-retry {
      background: rgba(0, 255, 136, 0.8);
      color: #04130b;
      border: none;
      font-weight: bold;
    }
    #training-overlay #tr-quit-result {
      background: #1a1a38;
      color: #9ab;
      border: 1px solid #2a2a50;
    }
    #training-overlay #tr-retry:hover,
    #training-overlay #tr-quit-result:hover { filter: brightness(1.12); }
    #training-overlay .tr-medal {
      text-align: center;
      font-size: 28px;
      font-weight: bold;
      letter-spacing: 0.1em;
      margin: 6px 0;
    }
    #training-overlay .tr-medal-gold   { color: #ffd700; }
    #training-overlay .tr-medal-silver { color: #c0c0c0; }
    #training-overlay .tr-medal-bronze { color: #cd7f32; }
    #training-overlay .tr-next-tier {
      text-align: center;
      font-size: 11px;
      color: #8a9cc0;
      margin-bottom: 6px;
      font-style: italic;
    }
    /* Drill ladder section */
    #training-overlay .tr-ladder-section {
      margin-top: 10px;
      border-top: 1px solid rgba(0, 255, 136, 0.15);
      padding-top: 8px;
    }
    #training-overlay .tr-ladder-heading {
      font-size: 9px;
      letter-spacing: 0.14em;
      color: rgba(0, 255, 136, 0.55);
      margin-bottom: 6px;
      font-weight: bold;
    }
    #training-overlay .tr-ladder {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    #training-overlay .tr-drill-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 6px;
      border-radius: 4px;
      font-size: 11px;
      transition: background 0.1s;
    }
    #training-overlay .tr-drill-row-locked {
      opacity: 0.38;
    }
    #training-overlay .tr-drill-row-completed {
      color: #8ecfa0;
    }
    #training-overlay .tr-drill-row-next {
      background: rgba(0, 255, 136, 0.08);
      border: 1px solid rgba(0, 255, 136, 0.22);
      color: #d0ffe8;
    }
    #training-overlay .tr-drill-row-active {
      background: rgba(0, 200, 255, 0.1);
      border: 1px solid rgba(0, 200, 255, 0.3);
    }
    #training-overlay .tr-drill-icon {
      width: 16px;
      text-align: center;
      flex-shrink: 0;
      font-size: 10px;
    }
    #training-overlay .tr-drill-done {
      color: #00cc66;
      font-weight: bold;
    }
    #training-overlay .tr-drill-next-icon {
      color: #00ff88;
    }
    #training-overlay .tr-drill-name {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #training-overlay .tr-drill-medal {
      font-size: 12px;
      flex-shrink: 0;
    }
    #training-overlay .tr-drill-start {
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
    #training-overlay .tr-drill-start:hover { filter: brightness(1.15); }
    #training-overlay .tr-ladder-empty {
      font-size: 11px;
      color: #778;
      font-style: italic;
    }
  `;
  document.head.appendChild(style);
}
