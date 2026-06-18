// training-medals.js — Medal presentation helpers extracted from training.js
//
// Single source of truth for medal glyphs, tier colours, and the two pure
// functions that compute medal tier and next-tier distance.  Kept separate so
// finish-screen, player-profile, course-picker, and the training HUD can each
// import exactly what they need without pulling in the full drill engine.
//
// Guard: no DOM/window access — fully headless-safe.

/// Medal presentation — single source of truth for the medal emoji + tier
/// colours, shared by every screen that renders a medal (finish-screen,
/// player-profile, course-picker, and the drill banner in training.js).
/// Keep these here next to medalFor so a re-skin or a new tier touches
/// exactly one place.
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
