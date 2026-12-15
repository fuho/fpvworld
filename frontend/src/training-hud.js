// training-hud.js — Pure, headless-testable HUD helpers extracted from training.js.
//
// Contains:
//   hudLabelText    — meter-label text per drill type (no DOM access)
//   resultLineText  — result-card text per drill type (no DOM access)
//   buildDrillLadderHtml — ladder HTML string builder (no DOM access)
//   cycleTips       — tip-cycling helper using setInterval
//   applyTipsToEl   — null-safe tips initialiser
//
// Guard: no top-level window/document/DOM access — imports cleanly in Vitest.

import { EvalType, DRILL_STAGES } from './training-eval.js';
import { medalFor, MEDAL_GLYPH, MEDAL_COLOR } from './training-medals.js';

// ---------------------------------------------------------------------------
// HUD label / result text helpers (pure — no DOM)
// ---------------------------------------------------------------------------

// Project an anticipated position error into the pilot's horizontal view.
// Lead the correction by a second so the pilot can brake before leaving the box.
export function hoverCorrection({ position, orientation: q, linear_velocity: v }, box) {
  if (!box || !position || !q || !v) return '';
  const dx = box.cx - position.x - v.x;
  const dy = box.cy - position.y - v.y;
  if (Math.hypot(dx, dy) < Math.min(box.hx, box.hy) * 0.45) return '';
  // In physics coordinates, the nose is the body's +Y axis.
  const fx = 2 * (q.x * q.y - q.z * q.w);
  const fy = 1 - 2 * (q.x * q.x + q.z * q.z);
  const right = dx * fy - dy * fx;
  const forward = dx * fx + dy * fy;
  const threshold = 0.45 * Math.max(Math.abs(right), Math.abs(forward));
  const arrows = [];
  if (Math.abs(forward) > threshold) arrows.push(forward > 0 ? '↑' : '↓');
  if (Math.abs(right) > threshold) arrows.push(right > 0 ? '→' : '←');
  return arrows.join(' ');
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

// ---------------------------------------------------------------------------
// Drill ladder HTML builder (pure — no DOM access)
// ---------------------------------------------------------------------------

/// Escape a string for safe HTML attribute and text content interpolation.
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
/// @param {number} [currentStageIndex] — index of the currently active drill (-1 if none)
/// @param {object} [profile] — player profile object
/// @returns {string} HTML string safe to set as innerHTML inside a container div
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

    const safeTitle = _escHtml(entry.title ?? '');
    const safeId    = _escHtml(entry.id ?? '');

    // Status icon
    let icon;
    if (isLocked) icon = '<span class="tr-drill-lock" aria-label="locked">🔒</span>';
    else if (isCompleted) icon = '<span class="tr-drill-done" aria-label="completed">✓</span>';
    else icon = '<span class="tr-drill-next-icon" aria-label="next">▶</span>';

    // Medal badge — shown for completed entries.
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
// Tips cycling helpers
// ---------------------------------------------------------------------------

/// Pure helper: cycles tips array on tipsEl using setInterval.
/// Returns a cleanup function that clears the interval.
/// No-op (returns no-op cleanup) if tips.length <= 1.
export function cycleTips(tips, tipsEl, intervalMs = 6000) {
  if (!tips || tips.length <= 1) return () => {};
  let idx = 0;
  const id = setInterval(() => {
    idx = (idx + 1) % tips.length;
    if (tipsEl && tipsEl.isConnected !== false) {
      tipsEl.textContent = tips[idx];
    }
  }, intervalMs);
  return () => clearInterval(id);
}

/// Null-safe tips initialiser: sets the first tip text and starts the cycle.
/// Returns a cleanup function (or no-op). Safe when tipsEl is null or tips is empty.
export function applyTipsToEl(tipsEl, tips) {
  if (!tipsEl || !tips || tips.length === 0) return () => {};
  tipsEl.textContent = tips[0];
  return cycleTips(tips, tipsEl);
}
