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
// Medal helpers — pure, exported, fully headless-testable
// ---------------------------------------------------------------------------

/// Medal presentation — single source of truth for the medal emoji + tier
/// colours, shared by every screen that renders a medal (finish-screen,
/// player-profile, course-picker, and the drill banner below). Keep these here
/// next to medalFor so a re-skin or a new tier touches exactly one place.
export const MEDAL_GLYPH = { gold: '🥇', silver: '🥈', bronze: '🥉' };
export const MEDAL_COLOR = { gold: '#ffd700', silver: '#c0c0c0', bronze: '#cd7f32' };

/// Medal thresholds. Each tier has a `max` value (inclusive upper bound).
/// For time-based drills (lower is better): bronze/silver/gold thresholds are
/// completion times in ms — a lower time earns a higher medal.
/// Convention: { bronze: maxMs, silver: maxMs, gold: maxMs }
/// Returns 'gold'|'silver'|'bronze'|null.
export function medalFor(value, tiers) {
  if (!tiers || typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (typeof tiers.gold === 'number' && value <= tiers.gold) return 'gold';
  if (typeof tiers.silver === 'number' && value <= tiers.silver) return 'silver';
  if (typeof tiers.bronze === 'number' && value <= tiers.bronze) return 'bronze';
  return null;
}

/// Next-tier info: what medal is next and how far away?
/// Returns { nextMedal: string, delta: number } or null if already gold or no tiers.
export function nextTierDelta(value, tiers) {
  if (!tiers || typeof value !== 'number' || !Number.isFinite(value)) return null;
  const current = medalFor(value, tiers);
  if (current === 'gold') return null;
  if (current === 'silver') return { nextMedal: 'gold', delta: value - tiers.gold };
  if (current === 'bronze') return { nextMedal: 'silver', delta: value - tiers.silver };
  // no medal yet
  if (typeof tiers.bronze === 'number') return { nextMedal: 'bronze', delta: value - tiers.bronze };
  return null;
}

// ---------------------------------------------------------------------------
// Stage list (DATA-DRIVEN — add stages here, never write new evaluator code
// for basic objective types; extend EvalType if a genuinely new mechanic arrives)
// ---------------------------------------------------------------------------

export const EvalType = {
  HOVER_HOLD: 'hover_hold',    // keep the drone inside a target box for N seconds
  GATE_PASS: 'gate_pass',      // fly through N gates within a time limit
  SPEED_BURST: 'speed_burst',  // sustain speed above threshold for N seconds
};

/// The complete ordered stage list. Each stage is self-contained data.
/// Fields:
///   id        {string}   — unique key, used for persistence
///   title     {string}   — display name
///   brief     {string}   — one-line instruction shown to the pilot
///   evalType  {string}   — EvalType constant
///   params    {object}   — eval-type-specific parameters
///   tips      {string[]} — up to 3 short tips shown during the drill
export const DRILL_STAGES = [
  {
    id: 'hover_hold_1',
    title: 'Hover Hold',
    brief: 'Fly into the green box at hover height and keep the drone inside it for 5 seconds.',
    evalType: EvalType.HOVER_HOLD,
    params: {
      targetAltM: 2.0,       // centre altitude of the target box (m, world up)
      boxHalfM: { x: 1.5, y: 1.5, z: 1.0 }, // half-extents → 3×3 m wide, 2 m tall
      holdDurationMs: 5000,  // total time-on-target needed to pass
      decayFactor: 0.5,      // off-target, hold drains at half the fill rate (forgiving)
      timeLimitMs: 60000,    // hard time limit (failure if not completed)
    },
    tiers: { gold: 8000, silver: 15000, bronze: 30000 },  // ms to complete
    tips: [
      'Use Angle mode (aux1) — the drone self-levels, making hover much easier.',
      'Raise throttle gently until the drone lifts, then find the hover point.',
      'Small corrections beat big ones — hover is 90% throttle control.',
    ],
  },
  {
    id: 'hover_hold_2',
    title: 'Hover Hold — Precision',
    brief: 'Hold inside the tighter green box at 2 m for 8 seconds.',
    evalType: EvalType.HOVER_HOLD,
    params: {
      targetAltM: 2.0,
      boxHalfM: { x: 0.8, y: 0.8, z: 0.5 }, // tighter: 1.6×1.6 m wide, 1 m tall
      holdDurationMs: 8000,
      decayFactor: 0.5,
      timeLimitMs: 90000,
    },
    tiers: { gold: 12000, silver: 25000, bronze: 50000 },
    tips: [
      'Tiny throttle nudges only — overshoot and you restart the hold timer.',
      'Watch the altitude readout in the corner, not the drone itself.',
      'Breathe — tension makes your inputs jerky.',
    ],
  },
  {
    id: 'gate_pass_1',
    title: 'Gate Sprint',
    brief: 'Fly through 5 gates within 30 seconds.',
    evalType: EvalType.GATE_PASS,
    params: { requiredGates: 5, timeLimitMs: 30000 },
    tiers: { gold: 10000, silver: 18000, bronze: 28000 },
    tips: [
      'Aim for the center of each gate — clipping an edge counts as a miss.',
      'Maintain momentum between gates rather than stopping to re-aim.',
      'Look ahead to the next gate before you clear the current one.',
    ],
  },
  {
    id: 'speed_burst_1',
    title: 'Speed Burst',
    brief: 'Sustain 8 m/s airspeed for 3 seconds.',
    evalType: EvalType.SPEED_BURST,
    params: { minSpeedMs: 8.0, holdDurationMs: 3000, timeLimitMs: 30000 },
    tiers: { gold: 5000, silver: 10000, bronze: 20000 },
    tips: [
      'Push forward stick in Acro mode for maximum acceleration.',
      'Pick a long straight line — turns bleed speed.',
      'Full throttle into the wind gives less airspeed than flying with it.',
    ],
  },
];

// ---------------------------------------------------------------------------
// Pure objective evaluator — no side effects, fully unit-testable
// ---------------------------------------------------------------------------

/// True if a position (physics frame, z up) is inside an axis-aligned target
/// box. `box` = { cx, cy, cz, hx, hy, hz } — centre + half-extents in metres.
/// Pure + headless-testable; the render/main layer uses it to derive the
/// per-frame `onTarget` flag it injects into the drone state.
export function isInsideHoverBox(pos, box) {
  if (!pos || !box) return false;
  return Math.abs((pos.x ?? 0) - box.cx) <= box.hx
      && Math.abs((pos.y ?? 0) - box.cy) <= box.hy
      && Math.abs((pos.z ?? 0) - box.cz) <= box.hz;
}

/// Evaluate one frame of a hover-hold drill.
///
/// The drone must sit inside a target volume (a green box rendered at the spawn
/// XY and the configured altitude). `state.onTarget` (a boolean the caller sets
/// via isInsideHoverBox) says whether the drone's COG is inside it this frame.
/// Time-on-target accumulates while inside and BLEEDS BACK at `decayFactor` (a
/// fraction < 1) while outside — so drifting out doesn't wipe your progress, you
/// just fly back in. This is far more forgiving than the old strict altitude band.
///
/// @param {object} state     — { onTarget: boolean, crashed: boolean }
/// @param {object} params    — { holdDurationMs, timeLimitMs, decayFactor }
/// @param {object} progress  — mutable: { inBand, holdMs, elapsedMs }
/// @param {number} dtMs      — frame delta in milliseconds
/// @returns {{ status:'active'|'pass'|'fail', holdMs, elapsedMs, inBand, fraction }}
///   inBand: whether the drone is currently inside the target box (drives the HUD)
///   holdMs: accumulated time-on-target this attempt (can decrease off-target)
export function evaluateHoverHold(state, params, progress, dtMs) {
  const { holdDurationMs, timeLimitMs, decayFactor = 0.5 } = params;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;
  progress.holdMs = progress.holdMs || 0;

  const failResult = () => ({
    status: 'fail',
    holdMs: progress.holdMs,
    elapsedMs: progress.elapsedMs,
    inBand: false,
    fraction: Math.min(1, progress.holdMs / holdDurationMs),
  });

  if (state.crashed) return failResult();          // crash → fail
  if (progress.elapsedMs >= timeLimitMs) return failResult(); // ran out of time

  const inBand = !!state.onTarget;
  progress.inBand = inBand;

  if (inBand) {
    progress.holdMs += dtMs;
  } else {
    // Off-target: bleed accumulated time at a fraction of the fill rate so
    // leaving the box is recoverable rather than a hard reset.
    progress.holdMs = Math.max(0, progress.holdMs - dtMs * decayFactor);
  }

  if (progress.holdMs >= holdDurationMs) {
    return { status: 'pass', holdMs: progress.holdMs, elapsedMs: progress.elapsedMs, inBand, fraction: 1 };
  }
  return {
    status: 'active',
    holdMs: progress.holdMs,
    elapsedMs: progress.elapsedMs,
    inBand,
    fraction: Math.min(1, progress.holdMs / holdDurationMs),
  };
}

/// Evaluate a gate-pass drill: pilot must accumulate N gate passes within timeLimitMs.
/// State must include state.gatesPassedThisFrame (number, 0 or more, set by physics/render layer).
/// Since the drill is headless-testable, gatesPassedThisFrame defaults to 0 if absent.
///
/// params: { requiredGates: number, timeLimitMs: number }
/// progress: { elapsedMs, gatesPassed }
/// returns: { status, gatesPassed, requiredGates, elapsedMs, fraction }
export function evaluateGatePass(state, params, progress, dtMs) {
  const { requiredGates, timeLimitMs } = params;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;
  progress.gatesPassed = (progress.gatesPassed || 0);

  if (state.crashed) {
    return {
      status: 'fail',
      gatesPassed: progress.gatesPassed,
      requiredGates,
      elapsedMs: progress.elapsedMs,
      fraction: Math.min(1, progress.gatesPassed / requiredGates),
    };
  }

  if (progress.elapsedMs >= timeLimitMs) {
    return {
      status: 'fail',
      gatesPassed: progress.gatesPassed,
      requiredGates,
      elapsedMs: progress.elapsedMs,
      fraction: Math.min(1, progress.gatesPassed / requiredGates),
    };
  }

  // Count gates passed this frame (provided by physics/rendering layer).
  const newPasses = (typeof state.gatesPassedThisFrame === 'number' && state.gatesPassedThisFrame > 0)
    ? state.gatesPassedThisFrame
    : 0;
  progress.gatesPassed += newPasses;

  if (progress.gatesPassed >= requiredGates) {
    return {
      status: 'pass',
      gatesPassed: progress.gatesPassed,
      requiredGates,
      elapsedMs: progress.elapsedMs,
      fraction: 1,
    };
  }

  return {
    status: 'active',
    gatesPassed: progress.gatesPassed,
    requiredGates,
    elapsedMs: progress.elapsedMs,
    fraction: Math.min(1, progress.gatesPassed / requiredGates),
  };
}

/// Evaluate a speed-burst drill: sustain airspeed >= minSpeedMs for holdDurationMs.
/// state.airspeedMs must be provided (m/s). Computed from linear_velocity by the caller.
///
/// params: { minSpeedMs: number, holdDurationMs: number, timeLimitMs: number }
/// progress: { elapsedMs, holdMs, inBurst }
/// returns: { status, holdMs, elapsedMs, inBurst, fraction }
export function evaluateSpeedBurst(state, params, progress, dtMs) {
  const { minSpeedMs, holdDurationMs, timeLimitMs } = params;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;

  if (state.crashed) {
    return {
      status: 'fail',
      holdMs: progress.holdMs || 0,
      elapsedMs: progress.elapsedMs,
      inBurst: false,
      fraction: Math.min(1, (progress.holdMs || 0) / holdDurationMs),
    };
  }

  if (progress.elapsedMs >= timeLimitMs) {
    return {
      status: 'fail',
      holdMs: progress.holdMs || 0,
      elapsedMs: progress.elapsedMs,
      inBurst: false,
      fraction: Math.min(1, (progress.holdMs || 0) / holdDurationMs),
    };
  }

  const speed = typeof state.airspeedMs === 'number' ? state.airspeedMs : 0;
  const inBurst = speed >= minSpeedMs;
  progress.inBurst = inBurst;

  if (inBurst) {
    progress.holdMs = (progress.holdMs || 0) + dtMs;
  }

  if ((progress.holdMs || 0) >= holdDurationMs) {
    return {
      status: 'pass',
      holdMs: progress.holdMs,
      elapsedMs: progress.elapsedMs,
      inBurst,
      fraction: 1,
    };
  }

  return {
    status: 'active',
    holdMs: progress.holdMs || 0,
    elapsedMs: progress.elapsedMs,
    inBurst,
    fraction: Math.min(1, (progress.holdMs || 0) / holdDurationMs),
  };
}

/// Top-level dispatch — call this from the game loop.
/// Dispatches to the right evaluator by evalType.
/// Returns the same shape as evaluateHoverHold (extended per-type if needed).
export function evaluateDrillObjective(evalType, state, params, progress, dtMs) {
  switch (evalType) {
    case EvalType.HOVER_HOLD:
      return evaluateHoverHold(state, params, progress, dtMs);
    case EvalType.GATE_PASS:
      return evaluateGatePass(state, params, progress, dtMs);
    case EvalType.SPEED_BURST:
      return evaluateSpeedBurst(state, params, progress, dtMs);
    default:
      // Unknown eval type — treat as always-active (safe default for placeholders).
      return { status: 'active', holdMs: 0, elapsedMs: 0, inBand: false, fraction: 0 };
  }
}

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
// DOM overlay (deferred — never executed at import time)
// ---------------------------------------------------------------------------

let _overlayEl = null;
let _activeSession = null;
let _onStopCallback = null;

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
  if (_overlayEl && _overlayEl.parentNode) {
    _overlayEl.parentNode.removeChild(_overlayEl);
  }
  _overlayEl = null;
}

function _buildOverlay(stage) {
  _injectStyles();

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
    </div>
  `;

  el.querySelector('#tr-title').textContent = stage.title;
  el.querySelector('#tr-brief').textContent = stage.brief;

  // Tips cycle — show one at a time, static for now.
  const tipsEl = el.querySelector('#tr-tips');
  if (stage.tips && stage.tips.length > 0) {
    tipsEl.textContent = stage.tips[0];
  }

  el.querySelector('.tr-quit').addEventListener('click', () => {
    stopTraining();
  });

  const container = document.getElementById('ui-overlay') || document.body;
  container.appendChild(el);
  _overlayEl = el;
}

/// Update the in-flight HUD elements each frame.
function _updateHud(evalResult, params) {
  if (!_overlayEl) return;
  const { fraction, inBand, holdMs, status } = evalResult;
  const holdSec = (holdMs / 1000).toFixed(1);
  const targetSec = (params.holdDurationMs / 1000).toFixed(1);

  const fill = _overlayEl.querySelector('#tr-meter-fill');
  const label = _overlayEl.querySelector('#tr-meter-label');
  const indicator = _overlayEl.querySelector('#tr-indicator');
  const targetBox = _overlayEl.querySelector('#tr-target-box');

  if (fill) fill.style.width = `${Math.round(fraction * 100)}%`;
  if (label) label.textContent = `${holdSec} / ${targetSec} s`;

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

  const holdsec = (evalResult.holdMs / 1000).toFixed(1);
  const elapsed = (evalResult.elapsedMs / 1000).toFixed(1);
  const isPass = status === 'pass';

  // Medal computation (only on pass, use elapsedMs as the timed value).
  const stage = _activeSession?.stage;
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

  card.innerHTML = `
    <div class="tr-result-badge ${isPass ? 'tr-pass' : 'tr-fail'}">
      ${isPass ? 'PASS' : 'FAIL'}
    </div>
    ${medalHtml}
    <div class="tr-result-line">
      ${isPass
    ? `Held for ${holdsec}s in ${elapsed}s`
    : `Only held ${holdsec}s — keep practicing`}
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
  `;
  document.head.appendChild(style);
}
