// Rolling per-second performance counters for the HUD's PERF panel: render
// fps, sim steps/s, sim CPU load %, and the measured RC update rate. The loop
// feeds it raw counts each frame; once a second it folds them into a snapshot.

import { getRcUpdateHz } from './input.js';

const perf = { renderFps: 0, simStepsPerSec: 0, simLoadPct: 0, rcUpdateHz: 0 };
let frames = 0;
let simSteps = 0;
let simTimeMs = 0;
let windowStart = 0;

// Count one rendered frame plus this frame's sim work (steps run and the wall
// time they took). `now` is the rAF timestamp.
export function recordFrame(now, stepsThisFrame, simMs) {
  frames++;
  simSteps += stepsThisFrame;
  simTimeMs += simMs;
  if (now - windowStart >= 1000) {
    const windowSec = (now - windowStart) / 1000;
    perf.renderFps = frames / windowSec;
    perf.simStepsPerSec = simSteps / windowSec;
    perf.simLoadPct = (simTimeMs / (now - windowStart)) * 100;
    perf.rcUpdateHz = getRcUpdateHz();
    frames = 0;
    simSteps = 0;
    simTimeMs = 0;
    windowStart = now;
  }
}

// Live snapshot object (mutated in place) handed to updateUI each frame.
export function getPerf() {
  return perf;
}
