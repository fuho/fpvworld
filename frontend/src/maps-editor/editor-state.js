/**
 * editor-state.js — Single source of truth for Map Editor tool state.
 *
 * Every UI control and the interaction layer read/write ONLY here.
 * No THREE dependency — safe to unit-test in jsdom.
 *
 * Shape:
 *   tool             : 'select' | 'raise' | 'lower' | 'flatten' | 'smooth'
 *                      | 'plateau' | 'zone' | 'object' | 'scatter'
 *   brushRadius      : number  (grid cells)
 *   brushStrength    : number  (0.05–1.0, per-stamp amount / lerp rate)
 *   brushFalloff     : number  (0.5–4.0, exponent p in 1-(d/r)^p; higher = harder edge)
 *   brushTargetHeight: number  (metres — absolute target for the Plateau brush)
 *   zone             : number  (ZONE enum value)
 *   mode             : '2d' | '3d'
 *   snap             : boolean
 *   scatterRadius    : number  (world metres — scatter brush disc radius)
 *   scatterDensity   : number  (points per m² inside the disc)
 *
 * Usage:
 *   import { getState, setState, subscribe } from './editor-state.js';
 *   subscribe(state => console.log(state.tool));
 *   setState({ tool: 'raise' });
 */

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const _state = {
  tool:              'raise',
  brushRadius:       5,
  brushStrength:     0.3,
  brushFalloff:      2.0,
  brushTargetHeight: 0,
  zone:              0,
  mode:              '2d',
  snap:              false,
  scatterRadius:     20,
  scatterDensity:    0.02,
};

// ---------------------------------------------------------------------------
// Subscribers
// ---------------------------------------------------------------------------

/** @type {Array<(state: typeof _state) => void>} */
const _subs = [];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Return a shallow copy of the current state.
 * @returns {typeof _state}
 */
export function getState() {
  return { ..._state };
}

/**
 * Merge `patch` into state and notify subscribers.
 * Only fires subscribers if at least one value actually changed.
 *
 * @param {Partial<typeof _state>} patch
 */
export function setState(patch) {
  let changed = false;
  for (const key of Object.keys(patch)) {
    if (_state[key] !== patch[key]) {
      _state[key] = patch[key];
      changed = true;
    }
  }
  if (changed) _notify();
}

/**
 * Register a subscriber that receives the full state object on every change.
 * Returns an unsubscribe function.
 *
 * @param {(state: typeof _state) => void} fn
 * @returns {() => void}  call to unsubscribe
 */
export function subscribe(fn) {
  _subs.push(fn);
  return () => {
    const i = _subs.indexOf(fn);
    if (i !== -1) _subs.splice(i, 1);
  };
}

// ---------------------------------------------------------------------------
// Private
// ---------------------------------------------------------------------------

function _notify() {
  const snap = getState();
  for (const fn of _subs) {
    try { fn(snap); } catch (e) { console.error('[editor-state] subscriber threw:', e); }
  }
}
