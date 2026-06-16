// Cinematic capture director — "one button → good-looking shareable shot".
//
// Combines the four independently-built pieces (replay-player, cine-cam,
// post-fx, capture) into a single orchestrated sequence:
//
//   1. Ensure cine camera is active (switch to it if not).
//   2. Play back the LAST recorded run from t=0 at 1× speed.
//   3. Enable bloom + tone-map post-FX for the cine view.
//   4. Hide the HUD (body class "hud-hidden").
//   5. Seek to a "hero moment" (10 % into the recording — gives clear air ahead).
//   6. Force a render and grab a clean PNG screenshot.
//   7. Restore HUD, leave post-FX on (user can turn it off via Q panel).
//
// Everything is wired through existing public APIs — no new renderer internals.
// The caller supplies the live context refs so this module stays side-effect-free
// at import time (no top-level window access).

import { captureScreenshot } from './capture.js';
import { flashBanner } from './status-banner.js';

// Default hero-moment fraction: 10 % into the flight for clear-air composition.
const HERO_FRAC = 0.10;

// Minimum recording length (seconds) before we attempt a capture — less than
// this is barely a frame and produces a black shot.
const MIN_DURATION_S = 0.2;

// Post-FX settings for the cinematic capture shot.
const CINE_POST_OPTS = {
  cineDoF:   false, // DoF requires focus-distance tuning the user hasn't set yet
  cineBlur:  false, // motion blur needs a warm accumulator (first frame = stale)
  cineBloom: true,
  // toneMap is implied by any of the above via renderer.setRenderQuality:
  //   "toneMap: !!(cineDoF || cineBlur || cineBloom)"
};

/**
 * Trigger a one-shot cinematic capture of the last recorded flight.
 *
 * @param {object} ctx
 *   @param {object} ctx.renderer      - Renderer instance (switchCamera, setRenderQuality, render, canvas)
 *   @param {object} ctx.replayPlayer  - createPlayer() instance from replay-player.js
 *   @param {object} ctx.replayRecorder - createRecorder() instance from replay-recorder.js
 *   @param {Function} ctx.getLabel    - () => string — label for the filename (drone name)
 *   @param {object}  [ctx.loopState]  - mutable loop state ({ paused })
 *
 * @returns {boolean}  true if a capture was initiated, false if prerequisites missing.
 */
export function triggerCineCapture(ctx) {
  const { renderer, replayPlayer, replayRecorder, getLabel, loopState } = ctx || {};

  // Guard: need all pieces wired.
  if (!renderer || !replayPlayer || !replayRecorder) {
    flashBanner('cine-director', 'Cine capture: replay not ready');
    return false;
  }

  const duration = replayRecorder.getDuration();
  if (duration < MIN_DURATION_S || replayRecorder.getSampleCount() < 2) {
    flashBanner('cine-director', 'Cine capture: fly first, then capture');
    return false;
  }

  // 1. Switch to cine cam if not already there.
  if (renderer.getCameraMode && renderer.getCameraMode() !== 'cine') {
    renderer.cycleCinePreset(); // switches + resets the cine cam
  }

  // 2. Enable bloom + tone-map on the cine camera.
  if (typeof renderer.setRenderQuality === 'function') {
    renderer.setRenderQuality(CINE_POST_OPTS);
  }

  // 3. Activate replay at the hero moment.
  replayPlayer.activate(); // resets playhead to end (safe), pauses physics
  replayPlayer.seek(duration * HERO_FRAC);

  // 4. Hide the HUD for the shot.
  const body = typeof document !== 'undefined' ? document.body : null;
  const hudWasHidden = body ? body.classList.contains('hud-hidden') : false;
  if (body) body.classList.add('hud-hidden');

  // 5. Force a render and capture. The render happens synchronously in the
  //    same task so the WebGL buffer is live when toBlob fires.
  let captured = false;
  try {
    if (typeof renderer.render === 'function') renderer.render();
    captured = captureScreenshot({
      canvas: renderer.canvas,
      render: () => renderer.render?.(),
      getLabel: getLabel ?? (() => 'cine'),
    });
  } catch (e) {
    console.error('[cine-director] capture failed:', e);
  }

  // 6. Restore HUD (leave post-FX on — user can tune via Q panel).
  if (!hudWasHidden && body) body.classList.remove('hud-hidden');

  // 7. Deactivate replay (restores live sim). Keep cine cam active so the
  //    user can appreciate the post-FX look.
  replayPlayer.deactivate();

  // Restore loopState if the player left it paused.
  if (loopState) loopState.paused = false;

  if (captured) {
    flashBanner('cine-director', 'Cinematic shot saved');
  } else {
    flashBanner('cine-director', 'Cine capture: canvas not ready');
  }

  return captured;
}
