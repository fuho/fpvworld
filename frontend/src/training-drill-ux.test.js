// training-drill-ux.test.js — Unit tests for buildDrillLadderHtml pure helper
//
// Tests the drill sequence ladder HTML builder exported from training.js.
// All tests are fully headless (no DOM, no window) — buildDrillLadderHtml only
// produces an HTML string, never touches the DOM itself.

import { describe, it, expect } from 'vitest';
import { buildDrillLadderHtml, getDrillSequenceStatus, DRILL_STAGES } from './training.js';
import { MEDAL_GLYPH, MEDAL_COLOR } from './training-medals.js';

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

// ---------------------------------------------------------------------------
// buildDrillLadderHtml — medal glyph wiring (T2: training-medal-glyphs)
// ---------------------------------------------------------------------------
//
// These tests verify that when a player profile with completion records is
// supplied as the third argument, the ladder renders the correct medal glyph
// (🥇 / 🥈 / 🥉) and colour for each completed drill, and that drills with
// no record or no earned medal show no glyph.

/** Build a profile where the first drill was completed with a specific bestMs. */
function profileWithFirstDrillAt(bestMs) {
  return { records: { [DRILL_STAGES[0].id]: { bestMs } } };
}

describe('buildDrillLadderHtml — medal glyph population (profile supplied)', () => {
  it('gold glyph appears in HTML when first drill beaten at gold threshold', () => {
    const stage0 = DRILL_STAGES[0];
    const goldMs = stage0.tiers.gold; // at exactly the threshold → gold
    const profile = profileWithFirstDrillAt(goldMs);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain(MEDAL_GLYPH.gold);
  });

  it('silver glyph appears when first drill beaten at silver (but not gold) threshold', () => {
    const stage0 = DRILL_STAGES[0];
    // silver threshold is higher ms than gold (slower time still earns silver)
    const silverMs = stage0.tiers.silver;
    const profile = profileWithFirstDrillAt(silverMs);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain(MEDAL_GLYPH.silver);
    expect(html).not.toContain(MEDAL_GLYPH.gold);
  });

  it('bronze glyph appears when first drill beaten at bronze (but not silver) threshold', () => {
    const stage0 = DRILL_STAGES[0];
    const bronzeMs = stage0.tiers.bronze;
    const profile = profileWithFirstDrillAt(bronzeMs);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain(MEDAL_GLYPH.bronze);
    expect(html).not.toContain(MEDAL_GLYPH.silver);
    expect(html).not.toContain(MEDAL_GLYPH.gold);
  });

  it('gold color style applied to badge for gold medal', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.gold);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain(MEDAL_COLOR.gold);
  });

  it('silver color style applied to badge for silver medal', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.silver);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain(MEDAL_COLOR.silver);
  });

  it('bronze color style applied to badge for bronze medal', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.bronze);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain(MEDAL_COLOR.bronze);
  });

  it('badge has tr-drill-medal-gold class for a gold record', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.gold);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain('tr-drill-medal-gold');
  });

  it('badge has tr-drill-medal-silver class for a silver record', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.silver);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain('tr-drill-medal-silver');
  });

  it('badge has tr-drill-medal-bronze class for a bronze record', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.bronze);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    expect(html).toContain('tr-drill-medal-bronze');
  });

  it('no medal glyph for a completed drill that failed all tiers (very slow bestMs)', () => {
    const stage0 = DRILL_STAGES[0];
    // A time far above the bronze threshold earns no medal
    const tooSlowMs = stage0.tiers.bronze + 999999;
    const profile = profileWithFirstDrillAt(tooSlowMs);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    // Still shows the badge span (drill is completed), but no glyph
    expect(html).toContain('tr-drill-medal');
    expect(html).not.toContain(MEDAL_GLYPH.gold);
    expect(html).not.toContain(MEDAL_GLYPH.silver);
    expect(html).not.toContain(MEDAL_GLYPH.bronze);
  });

  it('no medal glyph when no profile supplied (backward-compat — 2-arg call)', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.gold);
    const seq = getDrillSequenceStatus(profile);
    // Deliberately omit the profile argument — existing callers must still work
    const html = buildDrillLadderHtml(seq, -1);
    expect(html).not.toContain(MEDAL_GLYPH.gold);
    expect(html).not.toContain(MEDAL_GLYPH.silver);
    expect(html).not.toContain(MEDAL_GLYPH.bronze);
  });

  it('no medal glyph when profile is null', () => {
    const stage0 = DRILL_STAGES[0];
    const profile = profileWithFirstDrillAt(stage0.tiers.gold);
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, null);
    expect(html).not.toContain(MEDAL_GLYPH.gold);
  });

  it('badge span has tr-drill-medal-none class when no record exists for a completed drill', () => {
    // Construct a sequenceStatus manually — mark drill 0 as completed but provide no profile record
    const seq = [{ id: DRILL_STAGES[0].id, title: DRILL_STAGES[0].title, index: 0, status: 'completed' }];
    const html = buildDrillLadderHtml(seq, -1, null);
    expect(html).toContain('tr-drill-medal-none');
  });

  it('all drills completed with gold records all show the gold glyph', () => {
    const records = {};
    for (const stage of DRILL_STAGES) {
      records[stage.id] = { bestMs: stage.tiers.gold };
    }
    const profile = { records };
    const seq = getDrillSequenceStatus(profile);
    const html = buildDrillLadderHtml(seq, -1, profile);
    // Every completed row should have a gold glyph — count occurrences
    const goldGlyphCount = (html.match(new RegExp(MEDAL_GLYPH.gold, 'g')) || []).length;
    expect(goldGlyphCount).toBe(DRILL_STAGES.length);
  });

  it('locked drills do not show any medal badge span', () => {
    // Fresh profile — only drill 0 is 'next', rest are 'locked'
    const seq = getDrillSequenceStatus({ records: {} });
    const html = buildDrillLadderHtml(seq, -1, null);
    // No medal badge spans at all — none completed
    expect(html).not.toContain('tr-drill-medal');
  });
});
