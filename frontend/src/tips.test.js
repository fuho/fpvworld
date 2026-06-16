import { describe, it, expect } from 'vitest';
import { buildTips, selectTip, markTipSeen } from './tips.js';

describe('buildTips', () => {
  it('returns an array of tip objects', () => {
    const tips = buildTips();
    expect(Array.isArray(tips)).toBe(true);
    expect(tips.length).toBeGreaterThan(0);
  });

  it('every tip has required fields', () => {
    for (const tip of buildTips()) {
      expect(typeof tip.id).toBe('string');
      expect(typeof tip.text).toBe('string');
      expect(typeof tip.trigger).toBe('string');
      expect(typeof tip.cooldownMs).toBe('number');
    }
  });

  it('has a tip for first_arm and first_crash', () => {
    const triggers = buildTips().map(t => t.trigger);
    expect(triggers).toContain('first_arm');
    expect(triggers).toContain('first_crash');
  });

  it('ids are unique', () => {
    const ids = buildTips().map(t => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('selectTip', () => {
  const tips = buildTips();

  it('returns null when no tip matches the event', () => {
    const seen = new Set();
    expect(selectTip(tips, 'no_such_event', seen, 100, 0)).toBeNull();
  });

  it('returns the matching tip on first_arm', () => {
    const seen = new Set();
    const tip = selectTip(tips, 'first_arm', seen, 100, 0);
    expect(tip).not.toBeNull();
    expect(tip.trigger).toBe('first_arm');
  });

  it('returns null when the tip has already been seen', () => {
    const seen = new Set(['tip_arm']);
    const tip = selectTip(tips, 'first_arm', seen, 100, 0);
    expect(tip).toBeNull();
  });

  it('returns null when within the global cooldown', () => {
    const seen = new Set();
    const now = 20000;
    const lastShown = 15000; // 5 s ago
    const globalCooldown = 15000;
    // 5 s < 15 s cooldown → null
    expect(selectTip(tips, 'first_arm', seen, now, lastShown, globalCooldown)).toBeNull();
  });

  it('returns a tip when the global cooldown has expired', () => {
    const seen = new Set();
    const now = 30000;
    const lastShown = 5000; // 25 s ago
    const globalCooldown = 15000;
    const tip = selectTip(tips, 'first_arm', seen, now, lastShown, globalCooldown);
    expect(tip).not.toBeNull();
  });

  it('always returns a tip if lastShownMs is 0 (never shown)', () => {
    const seen = new Set();
    const tip = selectTip(tips, 'first_arm', seen, 0, 0, 15000);
    expect(tip).not.toBeNull();
  });

  it('picks the first matching unseen tip for idle event', () => {
    const seen = new Set();
    const tip = selectTip(tips, 'idle', seen, 0, 0, 0);
    expect(tip).not.toBeNull();
    expect(tip.trigger).toBe('idle');
  });

  it('cycles to the next idle tip once the first is seen', () => {
    const idleTips = buildTips().filter(t => t.trigger === 'idle');
    const seen = new Set([idleTips[0].id]);
    const tip = selectTip(tips, 'idle', seen, 0, 0, 0);
    if (idleTips.length > 1) {
      expect(tip).not.toBeNull();
      expect(tip.id).toBe(idleTips[1].id);
    } else {
      expect(tip).toBeNull();
    }
  });
});

describe('markTipSeen', () => {
  it('adds the id to the set', () => {
    const seen = new Set();
    markTipSeen('tip_arm', seen);
    expect(seen.has('tip_arm')).toBe(true);
  });

  it('returns the same set', () => {
    const seen = new Set();
    const result = markTipSeen('tip_arm', seen);
    expect(result).toBe(seen);
  });

  it('is idempotent — adding the same id twice is safe', () => {
    const seen = new Set();
    markTipSeen('tip_arm', seen);
    markTipSeen('tip_arm', seen);
    expect(seen.size).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Wave-6 coachmarks — discovery tips for unadvertised panels
// ---------------------------------------------------------------------------

describe('coachmark tips', () => {
  const COACHMARK_IDS = [
    'tip_gate_editor',
    'tip_player_profile',
    'tip_render_panel',
    'tip_course_picker',
  ];

  it('all four coachmark tip ids exist in buildTips()', () => {
    const ids = buildTips().map(t => t.id);
    for (const id of COACHMARK_IDS) {
      expect(ids, `${id} should be in buildTips()`).toContain(id);
    }
  });

  it('each coachmark has a cooldownMs of 0 (one-time only)', () => {
    const tips = buildTips();
    for (const id of COACHMARK_IDS) {
      const tip = tips.find(t => t.id === id);
      expect(tip, `${id} should exist`).toBeDefined();
      expect(tip.cooldownMs, `${id} should be one-time (cooldownMs 0)`).toBe(0);
    }
  });

  it('coachmarks with first_flight trigger fire on that event', () => {
    const tips = buildTips();
    const firstFlightIds = COACHMARK_IDS.filter(
      id => tips.find(t => t.id === id)?.trigger === 'first_flight',
    );
    expect(firstFlightIds.length).toBeGreaterThan(0);
    const seen = new Set();
    for (const id of firstFlightIds) {
      const tip = selectTip(tips, 'first_flight', seen, 0, 0, 0);
      expect(tip).not.toBeNull();
      expect(tip.id).toBe(id);
      markTipSeen(id, seen);
    }
  });

  it('coachmarks with first_pass trigger fire on that event', () => {
    const tips = buildTips();
    const firstPassIds = COACHMARK_IDS.filter(
      id => tips.find(t => t.id === id)?.trigger === 'first_pass',
    );
    expect(firstPassIds.length).toBeGreaterThan(0);
    const seen = new Set();
    for (const id of firstPassIds) {
      const tip = selectTip(tips, 'first_pass', seen, 0, 0, 0);
      expect(tip).not.toBeNull();
      expect(tip.id).toBe(id);
      markTipSeen(id, seen);
    }
  });

  it('tip_render_panel does NOT fire on first_arm (must not share trigger with tip_arm)', () => {
    const tips = buildTips();
    const renderTip = tips.find(t => t.id === 'tip_render_panel');
    expect(renderTip.trigger).not.toBe('first_arm');
  });

  it('coachmark ids are globally unique among all tips', () => {
    const allIds = buildTips().map(t => t.id);
    expect(new Set(allIds).size).toBe(allIds.length);
  });
});
