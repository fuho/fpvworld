/**
 * physics-overrides.js — devtools feel-evaluation hook
 *
 * Provides a runtime read of window.fpvPhysicsOverride so the owner can
 * evaluate physics feel constants without a Rust rebuild.
 *
 * HOW TO USE (browser devtools, before or during flight):
 *
 *   window.fpvPhysicsOverride = { angularDamping: 0.04 };
 *
 * The `angularDamping` key maps to the Rust constant
 * ANGULAR_DAMPING_TIME_CONSTANT (currently 0.02 in rust/src/config.rs).
 * NOTE: the actual live damping coefficients are ANG_DAMP_K0 / ANG_DAMP_K1
 * in rust/src/physics/realistic.rs (RPM-scaled), which can't be hot-patched
 * from JS without a new WASM method. Until that method exists, reading this
 * override is a no-op at runtime — it is a design stub that:
 *   1. Documents the intent and value range in one place.
 *   2. Keeps getPhysicsOverride() in the call graph so wiring up the WASM
 *      side is a one-liner addition (no import/plumbing work).
 *   3. Confirms the hook pattern works end-to-end via tests.
 *
 * Value range guidance:
 *   0.01 — very twitchy, rotation stops almost instantly
 *   0.02 — current compiled default (ANGULAR_DAMPING_TIME_CONSTANT)
 *   0.03 — slightly heavier feel, rotation bleeds off slower
 *   0.04 — noticeably floatier, good for heavy 5" feel evaluation
 *   0.06 — heavy momentum, freestyle feel
 *
 * Default is null / undefined — behavior-neutral, nothing changes.
 *
 * To enable the live effect once a set_angular_damping(tau) WASM method
 * exists, add to the physics step in main.js:
 *
 *   const tau = getPhysicsOverride('angularDamping');
 *   if (tau != null) sim.set_angular_damping(tau);
 */

import { shouldExposeDebugGlobals } from './app-runtime.js';

/**
 * Read a single key from window.fpvPhysicsOverride.
 *
 * @param {string} key - the override key to read (e.g. 'angularDamping')
 * @returns {*} the value if window.fpvPhysicsOverride is a non-null object
 *   and the key exists, otherwise null.
 */
export function getPhysicsOverride(key) {
  if (!shouldExposeDebugGlobals()) return null;
  // Use globalThis so the guard works in both browser (window) and Node (tests).
  const override = globalThis.fpvPhysicsOverride;
  if (override == null || typeof override !== 'object') {
    return null;
  }
  const value = override[key];
  return value !== undefined ? value : null;
}

/**
 * Returns the full override object, or null if unset / invalid.
 * Useful for logging / debug-view display.
 *
 * @returns {object|null}
 */
export function getPhysicsOverrides() {
  if (!shouldExposeDebugGlobals()) return null;
  // Use globalThis so the guard works in both browser (window) and Node (tests).
  const override = globalThis.fpvPhysicsOverride;
  if (override == null || typeof override !== 'object') {
    return null;
  }
  return override;
}
