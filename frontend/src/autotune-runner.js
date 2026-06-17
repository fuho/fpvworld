// Active scripted test maneuver for the autotune analyzer.
//
// Drives a clean, repeatable stick program — alternating full-ish deflections
// on roll, then pitch, then yaw, with the throttle held — so the recorder
// captures crisp step-and-hold transitions to analyze. This is the "active"
// data source; the analyzer (autotune.js) is identical whether the buffer came
// from here or from normal flying.
//
// It is a one-shot test, NOT a closed loop: run it, read the buffer, analyze,
// suggest. God mode is forced on for the duration so a drifting craft can't
// crash mid-test, and restored afterwards.

import { setInputOverride } from './input.js';

// Hold each stick position longer than the analyzer's analysis window
// (autotune DEFAULTS.analysisWindowS = 0.35) so every step "holds" long enough
// to be detected and measured — otherwise the next edge lands inside the window
// and the step is rejected as a non-hold.
const PHASE_S = 0.45;
const SETTLE_S = 0.5; // centered settle before each axis's steps
// Moderate deflection: big enough that the commanded rate clears the analyzer's
// 60 deg/s detection threshold on every preset (~120-150 deg/s here), small
// enough that the craft only banks modestly per hold and the alternating steps
// keep it oscillating near level instead of tumbling. The test runs in ACRO so
// we measure the rate-PID step response directly — in Angle mode the leveling
// controller (not the rate loop) would shape the response, and it saturates the
// rate command toward max while the craft is off-level.
const AMPLITUDE = 0.5;
// Throttle levels for the punch/cut segments (normalized 0..1). The hover value
// is the baseline the axis-step tests are flown at; punches blip toward full and
// cuts drop low so the test also exercises the vertical/throttle response, not
// just the rate loop.
const HOVER_THROTTLE = 0.55;
const PUNCH_THROTTLE = 0.95;
const LOW_THROTTLE = 0.18;

// Build the piecewise-constant stick program. Pure + testable.
// Returns { phases: [{ tEnd, roll, pitch, yaw, throttle }], totalS }.
//
// Pilot-specified routine (in order): level, punch, throttle down, punch again,
// yaw maneuvers, level, punch, level, roll maneuvers, pitch maneuvers. Each
// "<axis> maneuvers" is a settle then +amp/center/-amp/center step program at
// hover throttle, so the analyzer sees clean step-and-hold transitions; the
// punch/cut segments hold the sticks centered and only move throttle.
export function buildTestSchedule(opts = {}) {
  const o = {
    phaseS: PHASE_S, settleS: SETTLE_S, amplitude: AMPLITUDE,
    hoverThrottle: HOVER_THROTTLE, punchThrottle: PUNCH_THROTTLE, lowThrottle: LOW_THROTTLE,
    ...opts,
  };
  const phases = [];
  let t = 0;
  // Sticks default centered and throttle defaults to hover; override per phase.
  const push = (dur, over = {}) => {
    t += dur;
    phases.push({ tEnd: t, roll: 0, pitch: 0, yaw: 0, throttle: o.hoverThrottle, ...over });
  };
  const level = () => push(o.settleS, {});
  const punch = () => push(o.phaseS, { throttle: o.punchThrottle });
  const cut = () => push(o.phaseS, { throttle: o.lowThrottle });
  // One axis: settle, +amp, center, -amp, center — all at hover throttle.
  const axisSteps = (axis) => {
    push(o.settleS, {});
    push(o.phaseS, { [axis]: o.amplitude });
    push(o.phaseS, {});
    push(o.phaseS, { [axis]: -o.amplitude });
    push(o.phaseS, {});
  };

  level();             // level
  punch();             // punch
  cut();               // throttle down
  punch();             // punch again
  axisSteps('yaw');    // yaw maneuvers
  level();             // level
  punch();             // punch
  level();             // level
  axisSteps('roll');   // roll maneuvers
  axisSteps('pitch');  // pitch maneuvers

  return { phases, totalS: t };
}

// Stick values at elapsed time t (seconds). Pure + testable.
export function sampleSchedule(schedule, t) {
  for (const p of schedule.phases) {
    if (t < p.tEnd) return { roll: p.roll, pitch: p.pitch, yaw: p.yaw, throttle: p.throttle };
  }
  return { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
}

const sleep = ms => new Promise(res => setTimeout(res, ms));

// Run the active test against the sim and return the recorded raw frames.
// ctx: { sim, droneId, setArmed, throttle?, now? }. `now` is injectable for
// tests; defaults to performance.now.
export async function runActiveTest(ctx) {
  const { sim, droneId, setArmed } = ctx;
  const now = ctx.now ?? (() => performance.now());
  // ctx.throttle (legacy) seeds the hover baseline if hoverThrottle isn't given.
  const schedule = buildTestSchedule({ ...ctx, hoverThrottle: ctx.hoverThrottle ?? ctx.throttle ?? 0.55 });

  // Force god mode on for safety; remember the prior setting to restore it.
  let priorGod = false;
  try { priorGod = !!sim.get_drone_state(droneId).god_mode; } catch { /* ignore */ }
  sim.set_god_mode(droneId, true);

  // Re-arm to start a fresh blackbox session (arm clears the recorder).
  sim.disarm_drone(droneId);
  sim.arm_drone(droneId);
  setArmed(true);

  const t0 = now();
  setInputOverride(() => {
    const elapsed = (now() - t0) / 1000;
    const s = sampleSchedule(schedule, elapsed);
    // aux1 high = Acro (rate mode), aux2 high = Air Mode on.
    return { throttle: s.throttle, yaw: s.yaw, pitch: s.pitch, roll: s.roll, armed: true, aux1: 1, aux2: 1 };
  });

  try {
    await sleep(schedule.totalS * 1000 + 100);
  } finally {
    setInputOverride(null);
    sim.set_god_mode(droneId, priorGod);
  }

  return sim.get_blackbox_frames(droneId);
}
