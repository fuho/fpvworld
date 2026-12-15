// training-hud.test.js — Characterization tests for training-hud.js
//
// Exercises hudLabelText, resultLineText, buildDrillLadderHtml, cycleTips,
// and applyTipsToEl imported DIRECTLY from the new module (not via training.js)
// to pin the extracted behaviour.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  hudLabelText, hoverCorrection,
  resultLineText,
  buildDrillLadderHtml,
  cycleTips,
  applyTipsToEl,
} from './training-hud.js';
import { EvalType, DRILL_STAGES } from './training-eval.js';
import { getDrillSequenceStatus } from './training-session.js';

// ---------------------------------------------------------------------------
// hudLabelText — characterization (imported from training-hud.js directly)
// ---------------------------------------------------------------------------

describe('hudLabelText (from training-hud.js)', () => {
  it('hover_hold: returns "X.X / Y.Y s" format', () => {
    const result = hudLabelText(EvalType.HOVER_HOLD, { holdMs: 2500 }, { holdDurationMs: 5000 });
    expect(result).toBe('2.5 / 5.0 s');
    expect(result).not.toContain('NaN');
  });

  it('hover_hold: missing holdMs defaults to 0.0', () => {
    const result = hudLabelText(EvalType.HOVER_HOLD, {}, { holdDurationMs: 5000 });
    expect(result).toBe('0.0 / 5.0 s');
  });

  it('gate_pass: returns "X / Y gates" format', () => {
    const result = hudLabelText(EvalType.GATE_PASS, { gatesPassed: 3, requiredGates: 5 }, { requiredGates: 5 });
    expect(result).toBe('3 / 5 gates');
  });

  it('gate_pass: falls back to params.requiredGates when not in evalResult', () => {
    const result = hudLabelText(EvalType.GATE_PASS, { gatesPassed: 1 }, { requiredGates: 5 });
    expect(result).toBe('1 / 5 gates');
  });

  it('speed_burst: returns "X.X / Y.Y s burst" format', () => {
    const result = hudLabelText(EvalType.SPEED_BURST, { holdMs: 1500 }, { holdDurationMs: 3000 });
    expect(result).toBe('1.5 / 3.0 s burst');
  });

  it('yaw_spin: returns "Xdeg / Ydeg" format', () => {
    const result = hudLabelText(EvalType.YAW_SPIN, { accumulatedDeg: 180, requiredDeg: 720 }, { requiredRotations: 2 });
    expect(result).toBe('180° / 720°');
  });

  it('yaw_spin: derives requiredDeg from params.requiredRotations when not in evalResult', () => {
    const result = hudLabelText(EvalType.YAW_SPIN, { accumulatedDeg: 90 }, { requiredRotations: 1 });
    expect(result).toBe('90° / 360°');
  });

  it('waypoint_run: returns "X / Y waypoints" format', () => {
    const result = hudLabelText(EvalType.WAYPOINT_RUN, { waypointIndex: 2, totalWaypoints: 4 }, {});
    expect(result).toBe('2 / 4 waypoints');
  });

  it('unknown evalType falls back to hover_hold display', () => {
    const result = hudLabelText('bogus', { holdMs: 0 }, { holdDurationMs: 5000 });
    expect(result).toBe('0.0 / 5.0 s');
    expect(result).not.toContain('NaN');
  });
});

// ---------------------------------------------------------------------------
// resultLineText — characterization (imported from training-hud.js directly)
// ---------------------------------------------------------------------------

describe('resultLineText (from training-hud.js)', () => {
  it('hover_hold pass: "Held for Xs in Ys"', () => {
    const text = resultLineText(EvalType.HOVER_HOLD, true, { holdMs: 5000, elapsedMs: 12000 });
    expect(text).toBe('Held for 5.0s in 12.0s');
  });

  it('hover_hold fail: "Only held Xs — keep practicing"', () => {
    const text = resultLineText(EvalType.HOVER_HOLD, false, { holdMs: 2000, elapsedMs: 60000 });
    expect(text).toBe('Only held 2.0s — keep practicing');
  });

  it('gate_pass pass: "Passed X/Y gates in Zs"', () => {
    const text = resultLineText(EvalType.GATE_PASS, true, { gatesPassed: 5, requiredGates: 5, elapsedMs: 18000 });
    expect(text).toBe('Passed 5/5 gates in 18.0s');
  });

  it('gate_pass fail: "Passed X/Y gates — keep practicing"', () => {
    const text = resultLineText(EvalType.GATE_PASS, false, { gatesPassed: 3, requiredGates: 5, elapsedMs: 30000 });
    expect(text).toBe('Passed 3/5 gates — keep practicing');
  });

  it('speed_burst pass: "Sustained speed for Xs in Ys"', () => {
    const text = resultLineText(EvalType.SPEED_BURST, true, { holdMs: 3000, elapsedMs: 9000 });
    expect(text).toBe('Sustained speed for 3.0s in 9.0s');
  });

  it('speed_burst fail: "Only held burst for Xs — keep pushing"', () => {
    const text = resultLineText(EvalType.SPEED_BURST, false, { holdMs: 1500, elapsedMs: 30000 });
    expect(text).toBe('Only held burst for 1.5s — keep pushing');
  });

  it('yaw_spin pass: "Completed Xdeg of spin in Ys"', () => {
    const text = resultLineText(EvalType.YAW_SPIN, true, { accumulatedDeg: 720, requiredDeg: 720, elapsedMs: 10000 });
    expect(text).toBe('Completed 720° of spin in 10.0s');
  });

  it('yaw_spin fail: "Accumulated Xdeg / Ydeg — keep spinning"', () => {
    const text = resultLineText(EvalType.YAW_SPIN, false, { accumulatedDeg: 450, requiredDeg: 720, elapsedMs: 45000 });
    expect(text).toBe('Accumulated 450° / 720° — keep spinning');
  });

  it('waypoint_run pass: "Hit all X waypoints in Ys"', () => {
    const text = resultLineText(EvalType.WAYPOINT_RUN, true, { waypointIndex: 4, totalWaypoints: 4, elapsedMs: 25000 });
    expect(text).toBe('Hit all 4 waypoints in 25.0s');
  });

  it('waypoint_run fail: "Reached X/Y waypoints — keep going"', () => {
    const text = resultLineText(EvalType.WAYPOINT_RUN, false, { waypointIndex: 2, totalWaypoints: 4, elapsedMs: 60000 });
    expect(text).toBe('Reached 2/4 waypoints — keep going');
  });

  it('no NaN in any output when values are missing (gate_pass)', () => {
    const text = resultLineText(EvalType.GATE_PASS, false, { elapsedMs: 30000 });
    expect(text).not.toContain('NaN');
  });
});

// ---------------------------------------------------------------------------
// buildDrillLadderHtml — characterization (imported from training-hud.js directly)
// ---------------------------------------------------------------------------

describe('buildDrillLadderHtml (from training-hud.js)', () => {
  it('returns empty-fallback HTML for null input', () => {
    const html = buildDrillLadderHtml(null);
    expect(html).toContain('tr-ladder-empty');
  });

  it('returns empty-fallback HTML for empty array', () => {
    const html = buildDrillLadderHtml([]);
    expect(html).toContain('tr-ladder-empty');
  });

  it('wraps result in tr-ladder container', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq);
    expect(html).toContain('tr-ladder');
  });

  it('renders one row per stage', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq);
    const rowCount = (html.match(/tr-drill-row/g) || []).length;
    expect(rowCount).toBeGreaterThanOrEqual(DRILL_STAGES.length);
  });

  it('first row is "next" and shows Start button', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq);
    expect(html).toContain('tr-drill-row-next');
    expect(html).toContain('tr-drill-start');
  });

  it('locked rows show lock icon and locked class', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq);
    expect(html).toContain('tr-drill-row-locked');
    expect(html).toContain('🔒');
  });

  it('active class appears on currentStageIndex row', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq, 0);
    expect(html).toContain('tr-drill-row-active');
    const activeCount = (html.match(/tr-drill-row-active/g) || []).length;
    expect(activeCount).toBe(1);
  });

  it('no active class when currentStageIndex is -1', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    expect(buildDrillLadderHtml(seq, -1)).not.toContain('tr-drill-row-active');
  });

  it('shows all drill titles', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq);
    for (const stage of DRILL_STAGES) {
      expect(html).toContain(stage.title);
    }
  });

  it('no locked rows or Start buttons when all completed', () => {
    const records = {};
    for (const s of DRILL_STAGES) records[s.id] = { bestMs: 5000 };
    const seq = getDrillSequenceStatus({ records });
    const html = buildDrillLadderHtml(seq);
    expect(html).not.toContain('tr-drill-row-locked');
    expect(html).not.toContain('tr-drill-start');
  });

  it('checkmarks appear for completed drills', () => {
    const records = {};
    for (const s of DRILL_STAGES) records[s.id] = { bestMs: 5000 };
    const seq = getDrillSequenceStatus({ records });
    expect(buildDrillLadderHtml(seq)).toContain('✓');
  });
});

// ---------------------------------------------------------------------------
// cycleTips — characterization (imported from training-hud.js directly)
// ---------------------------------------------------------------------------

describe('cycleTips (from training-hud.js)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('returns a no-op cleanup for single-element array', () => {
    const el = { textContent: '' };
    const cleanup = cycleTips(['only'], el);
    expect(typeof cleanup).toBe('function');
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('');
  });

  it('cycles to next tip after intervalMs', () => {
    const el = { textContent: 'a' };
    cycleTips(['a', 'b', 'c'], el);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
  });

  it('wraps around after last tip', () => {
    const el = { textContent: '' };
    cycleTips(['a', 'b'], el);
    vi.advanceTimersByTime(6000);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('a');
  });

  it('cleanup stops the cycle', () => {
    const el = { textContent: '' };
    const cleanup = cycleTips(['a', 'b', 'c'], el);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
    cleanup();
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
  });

  it('skips DOM update when element isConnected=false', () => {
    const el = { textContent: 'start', isConnected: false };
    cycleTips(['start', 'next'], el);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('start');
  });

  it('respects custom intervalMs', () => {
    const el = { textContent: '' };
    cycleTips(['a', 'b'], el, 200);
    vi.advanceTimersByTime(199);
    expect(el.textContent).toBe('');
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe('b');
  });
});

// ---------------------------------------------------------------------------
// applyTipsToEl — characterization (imported from training-hud.js directly)
// ---------------------------------------------------------------------------

describe('applyTipsToEl (from training-hud.js)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does not throw when tipsEl is null', () => {
    expect(() => applyTipsToEl(null, ['a', 'b'])).not.toThrow();
  });

  it('returns a no-op cleanup when tipsEl is null', () => {
    const cleanup = applyTipsToEl(null, ['a']);
    expect(typeof cleanup).toBe('function');
    expect(() => cleanup()).not.toThrow();
  });

  it('returns a no-op cleanup when tips is empty', () => {
    const el = { textContent: '' };
    const cleanup = applyTipsToEl(el, []);
    expect(typeof cleanup).toBe('function');
    expect(el.textContent).toBe('');
  });

  it('sets first tip text immediately', () => {
    const el = { textContent: '' };
    applyTipsToEl(el, ['hello', 'world']);
    expect(el.textContent).toBe('hello');
  });

  it('starts cycling when multiple tips are provided', () => {
    const el = { textContent: '' };
    applyTipsToEl(el, ['a', 'b', 'c']);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
  });
});

it('shows corrective steering in the pilot frame and anticipates drift', () => {
  const box = { cx: 0, cy: 0, hx: 3, hy: 3 };
  const state = {
    position: { x: 0, y: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 },
    linear_velocity: { x: 0, y: 0 },
  };
  expect(hoverCorrection(state, box)).toBe('');
  state.linear_velocity.x = 2;
  expect(hoverCorrection(state, box)).toBe('←');
  state.position.y = -2;
  expect(hoverCorrection(state, box)).toBe('↑ ←');
  state.orientation = { x: 0, y: 0, z: 1, w: 0 };
  expect(hoverCorrection(state, box)).toBe('↓ →');
});
