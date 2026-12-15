// freestyle-mode.js — Freestyle Trickline run orchestrator.
//
// Wires the pure trick detector (freestyle-score.js) to the live sim: ticks the
// scorer each frame, drives the on-screen callouts/HUD (freestyle-hud.js) as
// tricks land, ends a run and posts the score to the freestyle leaderboard, and
// offers one-button cine-director capture of the scored run.
//
// Kept out of main.js so the main loop hook stays one line. Pure run-state
// machine: all DOM lives in freestyle-hud.js. Import-side-effect-free.

import { createFreestyleScorer } from './freestyle-score.js';
import {
  loadFreestyleBoard, saveFreestyleBoard, addFreestyleEntry, getFreestyleBestForScene,
} from './freestyle-leaderboard.js';
import { flashBanner } from './status-banner.js';
import { triggerCineCapture } from './cine-director.js';
import {
  showFreestyleHud, hideFreestyleHud, flashTrickCallout, updateFreestyleHud,
} from './freestyle-hud.js';

const RUN_LENGTH_S = 120; // a freestyle run is timed like a lap; generous window

/**
 * Create the Freestyle mode controller.
 *
 * @param {object} ctx
 *   @param {()=>string}  ctx.getScene      — current scene id
 *   @param {()=>string}  ctx.getDroneName  — active drone display name
 *   @param {object}      [ctx.cineCtx]     — context passed to triggerCineCapture
 *   @param {object}      [ctx.store]       — storage (defaults to localStorage)
 */
export function createFreestyleMode(ctx = {}) {
  const getScene = ctx.getScene || (() => 'island');
  const getDroneName = ctx.getDroneName || (() => 'drone');
  const store = ctx.store; // undefined → scorer/board use localStorage default

  const scorer = createFreestyleScorer(ctx);
  let pilot, scene;
  let active = false;
  let runEndsAt = null; // first armed frame starts the timed run

  function isActive() { return active; }

  function start() {
    ctx.onStart?.();
    // A number-row change has already selected the next aircraft by the
    // time the old run stops. Credit the one that actually flew it.
    pilot = getDroneName();
    scene = getScene();
    scorer.reset();
    active = true;
    runEndsAt = null;
    showFreestyleHud();
    updateFreestyleHud({ waiting: true, remainingS: RUN_LENGTH_S }, 0);
  }

  // End the run: post the score to the leaderboard and announce the result.
  function stop() {
    if (!active) return;
    active = false;
    hideFreestyleHud();
    const summary = scorer.getRunSummary();
    if (summary.totalTricks > 0 && summary.score > 0) {
      const board = loadFreestyleBoard(store);
      const res = addFreestyleEntry(board, {
        score: summary.score,
        counts: summary.counts,
        droneName: pilot, scene, bestCombo: summary.bestCombo,
        timestamp: Date.now(),
      });
      const saved = !res.added || saveFreestyleBoard(board, store);
      const tag = res.isNewRecord ? 'NEW BEST! ' : (res.rank ? `#${res.rank} ` : '');
      const note = saved ? '' : ' · Storage full, score unsaved';
      flashBanner('freestyle', tag + summary.score + ' pts · ' + summary.totalTricks + ' tricks' + note, 6000);
    } else {
      flashBanner('freestyle', 'Freestyle run ended — no tricks scored');
    }
    return summary;
  }

  function toggle() {
    if (active) stop(); else start();
  }

  /**
   * Per-frame tick. No-op unless a run is active. Call from the main loop.
   * @returns {Array} trick events landed this frame.
   */
  function update(state, dt, nowMs) {
    if (!active) return [];
    if (runEndsAt === null) {
      if (!state?.armed) return [];
      runEndsAt = nowMs + RUN_LENGTH_S * 1000;
    }
    const events = scorer.update(state, dt, nowMs);
    for (const ev of events) flashTrickCallout(ev, nowMs);

    const remainingS = Math.max(0, Math.ceil((runEndsAt - nowMs) / 1000));
    updateFreestyleHud(
      {
        score: scorer.getScore(),
        multiplier: scorer.getMultiplier(),
        remainingS,
        proximity: scorer.getProximityProgress(),
      },
      nowMs,
    );
    if (nowMs >= runEndsAt) stop();
    return events;
  }

  // One-button cinematic capture of the run just flown (delegates to cine-director).
  function captureRun() {
    if (!ctx.cineCtx) {
      flashBanner('freestyle', 'Cine capture not available');
      return false;
    }
    return triggerCineCapture(ctx.cineCtx);
  }

  function getBestForScene() {
    return getFreestyleBestForScene(loadFreestyleBoard(store), getScene());
  }

  return { isActive, start, stop, toggle, update, captureRun, getBestForScene, _scorer: scorer };
}
