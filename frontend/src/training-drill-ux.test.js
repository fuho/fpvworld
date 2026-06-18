// training-drill-ux.test.js — Unit tests for buildDrillLadderHtml pure helper
//
// Tests the drill sequence ladder HTML builder exported from training.js.
// All tests are fully headless (no DOM, no window) — buildDrillLadderHtml only
// produces an HTML string, never touches the DOM itself.

import { describe, it, expect } from 'vitest';
import { buildDrillLadderHtml, getDrillSequenceStatus, DRILL_STAGES } from './training.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a minimal profile with all drills completed (bestMs=5000 each). */
function allCompletedProfile() {
  const records = {};
  for (const stage of DRILL_STAGES) {
    records[stage.id] = { bestMs: 5000 };
  }
  return { records };
}

/** Build a profile with first N drills completed. */
function firstNCompletedProfile(n) {
  const records = {};
  for (let i = 0; i < n && i < DRILL_STAGES.length; i++) {
    records[DRILL_STAGES[i].id] = { bestMs: 5000 };
  }
  return { records };
}

// ---------------------------------------------------------------------------
// buildDrillLadderHtml — edge / boundary cases
// ---------------------------------------------------------------------------

describe('buildDrillLadderHtml — edge cases', () => {
  it('returns a non-empty fallback string for empty array input', () => {
    const html = buildDrillLadderHtml([]);
    expect(typeof html).toBe('string');
    expect(html.length).toBeGreaterThan(0);
    expect(html).toContain('tr-ladder-empty');
  });

  it('returns a non-empty fallback string for null input', () => {
    const html = buildDrillLadderHtml(null);
    expect(typeof html).toBe('string');
    expect(html).toContain('tr-ladder-empty');
  });

  it('returns a non-empty fallback string for undefined input', () => {
    const html = buildDrillLadderHtml(undefined);
    expect(typeof html).toBe('string');
    expect(html).toContain('tr-ladder-empty');
  });
});

// ---------------------------------------------------------------------------
// buildDrillLadderHtml — all locked (fresh profile, stage 0 is 'next', rest locked)
// ---------------------------------------------------------------------------

describe('buildDrillLadderHtml — fresh profile (first drill unlocked, rest locked)', () => {
  let html;
  let seq;

  it('setup: getDrillSequenceStatus returns expected shape', () => {
    seq = getDrillSequenceStatus({ records: {} });
    expect(seq[0].status).toBe('next');
    for (let i = 1; i < seq.length; i++) {
      expect(seq[i].status).toBe('locked');
    }
  });

  it('contains a tr-ladder container', () => {
    seq = getDrillSequenceStatus({ records: {} });
    html = buildDrillLadderHtml(seq);
    expect(html).toContain('tr-ladder');
  });

  it('renders one row per drill stage', () => {
    seq = getDrillSequenceStatus({ records: {} });
    html = buildDrillLadderHtml(seq);
    const rowCount = (html.match(/tr-drill-row/g) || []).length;
    // Each row has class "tr-drill-row" (and potentially others). Count opening class=".tr-drill-row" occurrences.
    expect(rowCount).toBeGreaterThanOrEqual(DRILL_STAGES.length);
  });

  it('first row has tr-drill-row-next class', () => {
    seq = getDrillSequenceStatus({ records: {} });
    html = buildDrillLadderHtml(seq);
    expect(html).toContain('tr-drill-row-next');
  });

  it('shows a Start button for the first (next) drill', () => {
    seq = getDrillSequenceStatus({ records: {} });
    html = buildDrillLadderHtml(seq);
    expect(html).toContain('tr-drill-start');
    expect(html).toContain('▶ Start');
  });

  it('locked rows have tr-drill-row-locked class', () => {
    seq = getDrillSequenceStatus({ records: {} });
    html = buildDrillLadderHtml(seq);
    expect(html).toContain('tr-drill-row-locked');
  });

  it('locked rows show lock icon 🔒', () => {
    seq = getDrillSequenceStatus({ records: {} });
    html = buildDrillLadderHtml(seq);
    expect(html).toContain('🔒');
  });

  it('shows all drill titles', () => {
    seq = getDrillSequenceStatus({ records: {} });
    html = buildDrillLadderHtml(seq);
    for (const stage of DRILL_STAGES) {
      expect(html).toContain(stage.title);
    }
  });
});

// ---------------------------------------------------------------------------
// buildDrillLadderHtml — all completed
// ---------------------------------------------------------------------------

describe('buildDrillLadderHtml — all drills completed', () => {
  it('no locked rows when all drills are completed', () => {
    const seq = getDrillSequenceStatus(allCompletedProfile());
    const html = buildDrillLadderHtml(seq);
    expect(html).not.toContain('tr-drill-row-locked');
    expect(html).not.toContain('🔒');
  });

  it('all rows have tr-drill-row-completed class', () => {
    const seq = getDrillSequenceStatus(allCompletedProfile());
    const html = buildDrillLadderHtml(seq);
    const completedCount = (html.match(/tr-drill-row-completed/g) || []).length;
    expect(completedCount).toBe(DRILL_STAGES.length);
  });

  it('checkmark ✓ appears for completed drills', () => {
    const seq = getDrillSequenceStatus(allCompletedProfile());
    const html = buildDrillLadderHtml(seq);
    expect(html).toContain('✓');
  });

  it('no Start button shown when all drills are completed', () => {
    const seq = getDrillSequenceStatus(allCompletedProfile());
    const html = buildDrillLadderHtml(seq);
    expect(html).not.toContain('tr-drill-start');
    expect(html).not.toContain('▶ Start');
  });
});

// ---------------------------------------------------------------------------
// buildDrillLadderHtml — mixed state (some completed, one next, rest locked)
// ---------------------------------------------------------------------------

describe('buildDrillLadderHtml — mixed state', () => {
  it('exactly one Start button visible when middle drill is next', () => {
    if (DRILL_STAGES.length < 3) return; // guard for short lists
    const seq = getDrillSequenceStatus(firstNCompletedProfile(2));
    const html = buildDrillLadderHtml(seq);
    const startCount = (html.match(/tr-drill-start/g) || []).length;
    expect(startCount).toBe(1);
  });

  it('completed drills before next drill show checkmark', () => {
    if (DRILL_STAGES.length < 2) return;
    const seq = getDrillSequenceStatus(firstNCompletedProfile(1));
    const html = buildDrillLadderHtml(seq);
    expect(html).toContain('✓');
  });

  it('active drill row has tr-drill-row-active class', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq, 0);
    expect(html).toContain('tr-drill-row-active');
  });

  it('active drill index is embedded in data-drill-index attribute', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq, 0);
    expect(html).toContain('data-drill-index="0"');
  });
});

// ---------------------------------------------------------------------------
// buildDrillLadderHtml — currentStageIndex highlighting
// ---------------------------------------------------------------------------

describe('buildDrillLadderHtml — currentStageIndex', () => {
  it('no active class when currentStageIndex is -1 (default)', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq, -1);
    expect(html).not.toContain('tr-drill-row-active');
  });

  it('active class appears on matching index', () => {
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq, 0);
    expect(html).toContain('tr-drill-row-active');
  });

  it('active class does not appear on non-matching indices', () => {
    if (DRILL_STAGES.length < 2) return;
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq, 0);
    // The second drill should not be active — verify by checking the
    // first row contains active and only once.
    const activeCount = (html.match(/tr-drill-row-active/g) || []).length;
    expect(activeCount).toBe(1);
  });
});
