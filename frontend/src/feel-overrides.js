/**
 * feel-overrides.js — owner-gated feel experiment flags.
 *
 * Default: ALL flags OFF (behavior-neutral merge).
 *
 * To evaluate a flag, set in browser devtools BEFORE page load (or reload
 * after setting — the flag is read at applyActiveConfig time):
 *
 *   window.fpvFeelOverride = { dramaticRates: true };
 *
 * The override is hot-applied the next time a tune or config is applied
 * (e.g. open the tuning panel and hit Apply, or reload the page so the
 * initial drone spawn picks it up).
 *
 * ─── dramaticRates ────────────────────────────────────────────────────────
 * Raises Actual-curve rates for a snappier stick-center response ("more drama"
 * direction per owner feel-feedback notes).
 *
 *   Defaults → Drama  (raw BF integers, Actual-curve interpretation)
 *   rc_rate:    7  →  8    center sensitivity 70 → 80 deg/s
 *   rc_expo:   30  → 30    (unchanged)
 *   super_rate: 67  → 77    max rate 670 → 770 deg/s
 *
 * Before/after at stick = 0.5 (Actual curve formula):
 *   flag OFF:  ≈ 142.8 deg/s
 *   flag ON:   ≈ 164.0 deg/s   (+21.2 deg/s, +14.8%)
 *
 * These values are meaningfully different but not extreme — no axis exceeds
 * 770 deg/s max rate, which is a normal 5" freestyle range.
 * ──────────────────────────────────────────────────────────────────────────
 */

import { shouldExposeDebugGlobals } from './app-runtime.js';

// ── DRAMATIC RATES defaults ──────────────────────────────────────────────
// Raw BF integers. Actual-curve only (the curve string on the per-axis config
// must be 'actual' for these to have the intended feel; other curves use the
// same fields but interpret them differently).
const DRAMA_RC_RATE = 8;      // default: 7  (center sensitivity × 10 deg/s)
const DRAMA_RC_EXPO = 30;     // default: 30 (unchanged)
const DRAMA_SUPER_RATE = 77;  // default: 67 (max rate × 10 deg/s)

/**
 * Read a single key from globalThis.fpvFeelOverride.
 *
 * Returns the value (any type) if the key exists, otherwise undefined.
 * Intentionally returns undefined (not null) so callers can distinguish
 * "not set" from "explicitly set to null/false/0".
 *
 * @param {string} key
 * @returns {*}
 */
export function getFeelOverride(key) {
  if (!shouldExposeDebugGlobals()) return undefined;
  const ovr =
    typeof globalThis !== 'undefined' &&
    globalThis.fpvFeelOverride != null &&
    typeof globalThis.fpvFeelOverride === 'object'
      ? globalThis.fpvFeelOverride
      : null;
  return ovr ? ovr[key] : undefined;
}

/**
 * Returns a per-axis rates override object when the dramaticRates flag is on,
 * otherwise null (default — no change to stored values).
 *
 * The returned object applies the same delta to every axis (roll/pitch/yaw)
 * so the caller can do:
 *
 *   const drama = getDramaticRatesOverride();
 *   if (drama) {
 *     for (const axis of ['roll', 'pitch', 'yaw']) {
 *       cfg.fc.rates[axis].rc_rate    = drama.rc_rate;
 *       cfg.fc.rates[axis].rc_expo    = drama.rc_expo;
 *       cfg.fc.rates[axis].super_rate = drama.super_rate;
 *     }
 *   }
 *
 * @returns {{ rc_rate: number, rc_expo: number, super_rate: number } | null}
 */
export function getDramaticRatesOverride() {
  if (!getFeelOverride('dramaticRates')) return null;
  return {
    rc_rate: DRAMA_RC_RATE,
    rc_expo: DRAMA_RC_EXPO,
    super_rate: DRAMA_SUPER_RATE,
  };
}
