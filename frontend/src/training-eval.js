// training-eval.js — Pure drill evaluation: constants + evaluator functions
//
// This module is the pure-logic core of the training system. It contains only:
//   - EvalType       — drill-type enum constants
//   - DRILL_STAGES   — ordered stage data list (data-driven; add stages here)
//   - isInsideHoverBox + evaluate* functions — data-in / data-out, no side effects
//
// Nothing here touches the DOM, window, localStorage, or any module-level
// globals. All functions are fully headless-testable in vitest.
//
// training.js re-exports everything from here for back-compat; do NOT import
// training.js from this file (would create a circular dependency).

// ---------------------------------------------------------------------------
// Drill type enum
// ---------------------------------------------------------------------------

export const EvalType = {
  HOVER_HOLD: 'hover_hold',    // keep the drone inside a target box for N seconds
  GATE_PASS: 'gate_pass',      // fly through N gates within a time limit
  SPEED_BURST: 'speed_burst',  // sustain speed above threshold for N seconds
  YAW_SPIN: 'yaw_spin',        // hover in box AND accumulate full yaw rotations
  WAYPOINT_RUN: 'waypoint_run', // visit N waypoints in sequence within time limit
};

// ---------------------------------------------------------------------------
// Stage list (DATA-DRIVEN — add stages here, never write new evaluator code
// for basic objective types; extend EvalType if a genuinely new mechanic arrives)
// ---------------------------------------------------------------------------

/// The complete ordered stage list. Each stage is self-contained data.
/// Fields:
///   id        {string}   — unique key, used for persistence
///   title     {string}   — display name
///   brief     {string}   — one-line instruction shown to the pilot
///   evalType  {string}   — EvalType constant
///   params    {object}   — eval-type-specific parameters
///   tips      {string[]} — up to 3 short tips shown during the drill
export const DRILL_STAGES = [
  {
    id: 'hover_hold_1',
    title: 'Hover Hold',
    brief: 'Fly into the green box at hover height and keep the drone inside it for 5 seconds.',
    evalType: EvalType.HOVER_HOLD,
    params: {
      targetAltM: 2.0,       // centre altitude of the target box (m, world up)
      boxHalfM: { x: 3.0, y: 3.0, z: 1.25 }, // 0.75–3.25 m above the launch surface
      holdDurationMs: 5000,  // total time-on-target needed to pass
      decayFactor: 0.5,      // off-target, hold drains at half the fill rate (forgiving)
      timeLimitMs: 60000,    // hard time limit (failure if not completed)
    },
    tiers: { gold: 8000, silver: 15000, bronze: 30000 },  // ms to complete
    tips: [
      'Use Angle mode (aux1) — the drone self-levels, making hover much easier.',
      'Raise throttle gently until the drone lifts, then find the hover point.',
      'Small corrections beat big ones — hover is 90% throttle control.',
    ],
  },
  {
    id: 'hover_hold_2',
    title: 'Hover Hold — Precision',
    brief: 'Hold inside the tighter green box at 2 m for 8 seconds.',
    evalType: EvalType.HOVER_HOLD,
    params: {
      targetAltM: 2.0,
      boxHalfM: { x: 1.6, y: 1.6, z: 1.0 }, // tighter: 3.2×3.2 m wide, 2 m tall
      holdDurationMs: 8000,
      decayFactor: 0.5,
      timeLimitMs: 90000,
    },
    tiers: { gold: 12000, silver: 25000, bronze: 50000 },
    tips: [
      'Small throttle corrections help. Progress drains if you leave the box.',
      'Watch the altitude readout in the corner, not the drone itself.',
      'Breathe — tension makes your inputs jerky.',
    ],
  },
  {
    id: 'gate_pass_1',
    title: 'Gate Sprint',
    brief: 'Fly through 8 gates within 45 seconds.',
    evalType: EvalType.GATE_PASS,
    // requiredGates must stay <= the 14 gates the default_track() bakes into
    // the Rust world (world.rs WAYPOINTS array). The drill tracker seeds from
    // race.gates at runtime; setting this higher than the actual gate count
    // makes the drill uncompletable. 8/14 gives meaningful progression room
    // while staying well within the available gate set.
    params: { requiredGates: 8, timeLimitMs: 45000 },
    tiers: { gold: 20000, silver: 32000, bronze: 42000 },
    tips: [
      'Aim for the center of each gate — clipping an edge counts as a miss.',
      'Maintain momentum between gates rather than stopping to re-aim.',
      'Look ahead to the next gate before you clear the current one.',
    ],
  },
  {
    id: 'speed_burst_1',
    title: 'Speed Burst',
    brief: 'Sustain 8 m/s airspeed for 3 seconds.',
    evalType: EvalType.SPEED_BURST,
    params: { minSpeedMs: 8.0, holdDurationMs: 3000, timeLimitMs: 30000 },
    tiers: { gold: 5000, silver: 10000, bronze: 20000 },
    tips: [
      'Push forward stick in Acro mode for maximum acceleration.',
      'Pick a long straight line — turns bleed speed.',
      'Try a level pass along an open stretch of the course.',
    ],
  },
  {
    id: 'yaw_spin_1',
    title: 'Yaw Spin',
    brief: 'Stay inside the hover box and spin 2 full rotations (720°) without drifting out.',
    evalType: EvalType.YAW_SPIN,
    params: {
      targetAltM: 2.0,
      boxHalfM: { x: 1.5, y: 1.5, z: 1.0 },
      requiredRotations: 2,          // full 360° rotations needed
      penaltyDegPerMs: 90 / 1000,    // drift penalty: lose 90°/s of spin progress while off-target
      timeLimitMs: 45000,
    },
    tiers: { gold: 10000, silver: 20000, bronze: 35000 },
    tips: [
      'Keep throttle steady — yaw input on most quads does not affect altitude in Angle mode.',
      'Slow, smooth yaw lets you keep position; fast spins cause drift.',
      'Pre-trim your hover throttle before starting to spin.',
    ],
  },
  {
    id: 'waypoint_run_1',
    title: 'Waypoint Run',
    brief: 'Visit 4 waypoints in order. Fly within 3 m of each marker to check it off.',
    evalType: EvalType.WAYPOINT_RUN,
    params: {
      // Waypoints in physics frame (x right, y forward, z up). Laid out as a
      // rough square around the spawn point so any spawn works.
      waypoints: [
        { x:  8, y:  8, z: 2.5 },
        { x: -8, y:  8, z: 2.5 },
        { x: -8, y: -8, z: 2.5 },
        { x:  8, y: -8, z: 2.5 },
      ],
      captureRadiusM: 3.0,   // must get within this radius of each waypoint
      timeLimitMs: 60000,
    },
    tiers: { gold: 18000, silver: 30000, bronze: 50000 },
    tips: [
      'Watch the distance readout — you need to pass within 3 m of each marker.',
      'The waypoints unlock in order; you cannot skip ahead.',
      'Smooth banking turns between waypoints are faster than full stops.',
    ],
  },
  {
    id: 'waypoint_run_2',
    title: 'Figure Eight',
    brief: 'Complete a figure-eight: visit 6 waypoints forming two loops, in order.',
    evalType: EvalType.WAYPOINT_RUN,
    params: {
      // Two overlapping circles of 3 waypoints each — a figure-eight at 2.5 m AGL.
      waypoints: [
        { x:  6, y:  0, z: 2.5 },   // right loop — far
        { x: 10, y:  5, z: 2.5 },   // right loop — top
        { x:  0, y:  0, z: 2.5 },   // crossover
        { x: -6, y:  0, z: 2.5 },   // left loop — far
        { x: -10, y: -5, z: 2.5 },  // left loop — bottom
        { x:  0, y:  0, z: 2.5 },   // crossover return
      ],
      captureRadiusM: 3.5,
      timeLimitMs: 90000,
    },
    tiers: { gold: 25000, silver: 45000, bronze: 75000 },
    tips: [
      'The crossover points are shared — you must pass through them twice.',
      'Carry speed through the loops — the figure-eight rewards flowing lines.',
      'Altitude discipline is key; wandering up/down wastes time on each pass.',
    ],
  },
];

// ---------------------------------------------------------------------------
// Pure objective evaluators — no side effects, fully unit-testable
// ---------------------------------------------------------------------------

/// True if a position (physics frame, z up) is inside an axis-aligned target
/// box. `box` = { cx, cy, cz, hx, hy, hz } — centre + half-extents in metres.
/// Pure + headless-testable; the render/main layer uses it to derive the
/// per-frame `onTarget` flag it injects into the drone state.
export function isInsideHoverBox(pos, box) {
  if (!pos || !box) return false;
  return Math.abs((pos.x ?? 0) - box.cx) <= box.hx
      && Math.abs((pos.y ?? 0) - box.cy) <= box.hy
      && Math.abs((pos.z ?? 0) - box.cz) <= box.hz;
}

/// Evaluate one frame of a hover-hold drill.
///
/// The drone must sit inside a target volume (a green box rendered at the spawn
/// XY and the configured altitude). `state.onTarget` (a boolean the caller sets
/// via isInsideHoverBox) says whether the drone's COG is inside it this frame.
/// Time-on-target accumulates while inside and BLEEDS BACK at `decayFactor` (a
/// fraction < 1) while outside — so drifting out doesn't wipe your progress, you
/// just fly back in. This is far more forgiving than the old strict altitude band.
///
/// @param {object} state     — { onTarget: boolean, crashed: boolean }
/// @param {object} params    — { holdDurationMs, timeLimitMs, decayFactor }
/// @param {object} progress  — mutable: { inBand, holdMs, elapsedMs }
/// @param {number} dtMs      — frame delta in milliseconds
/// @returns {{ status:'active'|'pass'|'fail', holdMs, elapsedMs, inBand, fraction }}
///   inBand: whether the drone is currently inside the target box (drives the HUD)
///   holdMs: accumulated time-on-target this attempt (can decrease off-target)
export function evaluateHoverHold(state, params, progress, dtMs) {
  const { holdDurationMs, timeLimitMs, decayFactor = 0.5 } = params;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;
  progress.holdMs = progress.holdMs || 0;

  const failResult = () => ({
    status: 'fail',
    holdMs: progress.holdMs,
    elapsedMs: progress.elapsedMs,
    inBand: false,
    fraction: Math.min(1, progress.holdMs / holdDurationMs),
  });

  if (state.crashed) return failResult();          // crash → fail
  if (progress.elapsedMs >= timeLimitMs) return failResult(); // ran out of time

  const inBand = state.armed !== false && !!state.onTarget;
  progress.inBand = inBand;

  if (inBand) {
    progress.holdMs += dtMs;
  } else {
    // Off-target: bleed accumulated time at a fraction of the fill rate so
    // leaving the box is recoverable rather than a hard reset.
    progress.holdMs = Math.max(0, progress.holdMs - dtMs * decayFactor);
  }

  if (progress.holdMs >= holdDurationMs) {
    return { status: 'pass', holdMs: progress.holdMs, elapsedMs: progress.elapsedMs, inBand, fraction: 1 };
  }
  return {
    status: 'active',
    holdMs: progress.holdMs,
    elapsedMs: progress.elapsedMs,
    inBand,
    fraction: Math.min(1, progress.holdMs / holdDurationMs),
  };
}

/// Evaluate a gate-pass drill: pilot must accumulate N gate passes within timeLimitMs.
/// State must include state.gatesPassedThisFrame (number, 0 or more, set by physics/render layer).
/// Since the drill is headless-testable, gatesPassedThisFrame defaults to 0 if absent.
///
/// params: { requiredGates: number, timeLimitMs: number }
/// progress: { elapsedMs, gatesPassed }
/// returns: { status, gatesPassed, requiredGates, elapsedMs, fraction }
export function evaluateGatePass(state, params, progress, dtMs) {
  const { requiredGates, timeLimitMs } = params;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;
  progress.gatesPassed = (progress.gatesPassed || 0);

  if (state.crashed) {
    return {
      status: 'fail',
      gatesPassed: progress.gatesPassed,
      requiredGates,
      elapsedMs: progress.elapsedMs,
      fraction: Math.min(1, progress.gatesPassed / requiredGates),
    };
  }

  if (progress.elapsedMs >= timeLimitMs) {
    return {
      status: 'fail',
      gatesPassed: progress.gatesPassed,
      requiredGates,
      elapsedMs: progress.elapsedMs,
      fraction: Math.min(1, progress.gatesPassed / requiredGates),
    };
  }

  // Count gates passed this frame (provided by physics/rendering layer).
  const newPasses = (typeof state.gatesPassedThisFrame === 'number' && state.gatesPassedThisFrame > 0)
    ? state.gatesPassedThisFrame
    : 0;
  progress.gatesPassed += newPasses;

  if (progress.gatesPassed >= requiredGates) {
    return {
      status: 'pass',
      gatesPassed: progress.gatesPassed,
      requiredGates,
      elapsedMs: progress.elapsedMs,
      fraction: 1,
    };
  }

  return {
    status: 'active',
    gatesPassed: progress.gatesPassed,
    requiredGates,
    elapsedMs: progress.elapsedMs,
    fraction: Math.min(1, progress.gatesPassed / requiredGates),
  };
}

/// Evaluate a speed-burst drill: sustain airspeed >= minSpeedMs for holdDurationMs.
/// state.airspeedMs must be provided (m/s). Computed from linear_velocity by the caller.
///
/// params: { minSpeedMs: number, holdDurationMs: number, timeLimitMs: number }
/// progress: { elapsedMs, holdMs, inBurst }
/// returns: { status, holdMs, elapsedMs, inBurst, fraction }
export function evaluateSpeedBurst(state, params, progress, dtMs) {
  const { minSpeedMs, holdDurationMs, timeLimitMs } = params;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;

  if (state.crashed) {
    return {
      status: 'fail',
      holdMs: progress.holdMs || 0,
      elapsedMs: progress.elapsedMs,
      inBurst: false,
      fraction: Math.min(1, (progress.holdMs || 0) / holdDurationMs),
    };
  }

  if (progress.elapsedMs >= timeLimitMs) {
    return {
      status: 'fail',
      holdMs: progress.holdMs || 0,
      elapsedMs: progress.elapsedMs,
      inBurst: false,
      fraction: Math.min(1, (progress.holdMs || 0) / holdDurationMs),
    };
  }

  const speed = typeof state.airspeedMs === 'number' ? state.airspeedMs : 0;
  const inBurst = speed >= minSpeedMs;
  progress.inBurst = inBurst;

  if (inBurst) {
    progress.holdMs = (progress.holdMs || 0) + dtMs;
  }

  if ((progress.holdMs || 0) >= holdDurationMs) {
    return {
      status: 'pass',
      holdMs: progress.holdMs,
      elapsedMs: progress.elapsedMs,
      inBurst,
      fraction: 1,
    };
  }

  return {
    status: 'active',
    holdMs: progress.holdMs || 0,
    elapsedMs: progress.elapsedMs,
    inBurst,
    fraction: Math.min(1, (progress.holdMs || 0) / holdDurationMs),
  };
}

/// Evaluate a yaw-spin drill: accumulate full 360° rotations while staying
/// inside the hover box. Progress is measured in accumulated yaw degrees.
/// Leaving the box bleeds spin progress at `penaltyDegPerMs` deg/ms so the
/// pilot is punished for drifting but can recover.
///
/// state must include:
///   state.onTarget      — boolean: drone COG inside box (computed via isInsideHoverBox)
///   state.yawRateDegSec — instantaneous yaw rate in degrees/second (absolute value OK
///                         when rotation direction does not matter; signed if the caller
///                         wants direction-locked spin future extension)
///   state.crashed       — boolean
///
/// params: { requiredRotations, penaltyDegPerMs, timeLimitMs, boxHalfM, targetAltM }
/// progress: { elapsedMs, accumulatedDeg, inBand }
/// returns: { status, accumulatedDeg, requiredDeg, elapsedMs, inBand, fraction }
export function evaluateYawSpin(state, params, progress, dtMs) {
  const { requiredRotations, penaltyDegPerMs = 90 / 1000, timeLimitMs } = params;
  const requiredDeg = requiredRotations * 360;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;
  progress.accumulatedDeg = progress.accumulatedDeg || 0;

  const failResult = () => ({
    status: 'fail',
    accumulatedDeg: progress.accumulatedDeg,
    requiredDeg,
    elapsedMs: progress.elapsedMs,
    inBand: false,
    fraction: Math.min(1, progress.accumulatedDeg / requiredDeg),
  });

  if (state.crashed) return failResult();
  if (progress.elapsedMs >= timeLimitMs) return failResult();

  const inBand = state.armed !== false && !!state.onTarget;
  progress.inBand = inBand;

  // Yaw rate provided by physics layer (deg/s, absolute value counts rotation).
  const yawRateDegSec = typeof state.yawRateDegSec === 'number'
    ? Math.abs(state.yawRateDegSec)
    : 0;

  if (inBand) {
    // Accumulate rotation only while inside the box.
    progress.accumulatedDeg += yawRateDegSec * (dtMs / 1000);
  } else {
    // Off-target: spin progress drains at penaltyDegPerMs (not a reset).
    progress.accumulatedDeg = Math.max(
      0,
      progress.accumulatedDeg - penaltyDegPerMs * dtMs,
    );
  }

  if (progress.accumulatedDeg >= requiredDeg) {
    return {
      status: 'pass',
      accumulatedDeg: progress.accumulatedDeg,
      requiredDeg,
      elapsedMs: progress.elapsedMs,
      inBand,
      fraction: 1,
    };
  }

  return {
    status: 'active',
    accumulatedDeg: progress.accumulatedDeg,
    requiredDeg,
    elapsedMs: progress.elapsedMs,
    inBand,
    fraction: Math.min(1, progress.accumulatedDeg / requiredDeg),
  };
}

/// Evaluate a waypoint-run drill: visit each waypoint in sequence by flying
/// within `captureRadiusM` of it. Only the CURRENT waypoint can be captured;
/// the pilot must work through them in order.
///
/// state must include:
///   state.position   — { x, y, z } drone position in physics frame
///   state.crashed    — boolean
///
/// params: { waypoints: [{x,y,z}], captureRadiusM: number, timeLimitMs: number }
/// progress: { elapsedMs, waypointIndex }
///   waypointIndex — the index of the NEXT waypoint to capture (0-based)
/// returns:
///   { status, waypointIndex, totalWaypoints, distanceToNextM, elapsedMs, fraction }
///   distanceToNextM is Infinity when all waypoints are captured (pass state).
export function evaluateWaypointRun(state, params, progress, dtMs) {
  const { waypoints, captureRadiusM, timeLimitMs } = params;
  const totalWaypoints = waypoints.length;

  progress.elapsedMs = (progress.elapsedMs || 0) + dtMs;
  progress.waypointIndex = progress.waypointIndex || 0;

  const failResult = (distanceToNextM = Infinity) => ({
    status: 'fail',
    waypointIndex: progress.waypointIndex,
    totalWaypoints,
    distanceToNextM,
    elapsedMs: progress.elapsedMs,
    fraction: Math.min(1, progress.waypointIndex / totalWaypoints),
  });

  if (state.crashed) return failResult();
  if (progress.elapsedMs >= timeLimitMs) return failResult();

  const pos = state.position || { x: 0, y: 0, z: 0 };

  // Check if there is a current waypoint to capture.
  if (progress.waypointIndex >= totalWaypoints) {
    // All waypoints already captured — this frame arrived after pass was declared.
    return {
      status: 'pass',
      waypointIndex: progress.waypointIndex,
      totalWaypoints,
      distanceToNextM: 0,
      elapsedMs: progress.elapsedMs,
      fraction: 1,
    };
  }

  const target = waypoints[progress.waypointIndex];
  const dx = (pos.x || 0) - target.x;
  const dy = (pos.y || 0) - target.y;
  const dz = (pos.z || 0) - target.z;
  const distanceToNextM = Math.sqrt(dx * dx + dy * dy + dz * dz);

  if (distanceToNextM <= captureRadiusM) {
    progress.waypointIndex += 1;
  }

  if (progress.waypointIndex >= totalWaypoints) {
    return {
      status: 'pass',
      waypointIndex: progress.waypointIndex,
      totalWaypoints,
      distanceToNextM: 0,
      elapsedMs: progress.elapsedMs,
      fraction: 1,
    };
  }

  return {
    status: 'active',
    waypointIndex: progress.waypointIndex,
    totalWaypoints,
    distanceToNextM,
    elapsedMs: progress.elapsedMs,
    fraction: Math.min(1, progress.waypointIndex / totalWaypoints),
  };
}

/// Top-level dispatch — call this from the game loop.
/// Dispatches to the right evaluator by evalType.
/// Returns the same shape as evaluateHoverHold (extended per-type if needed).
export function evaluateDrillObjective(evalType, state, params, progress, dtMs) {
  switch (evalType) {
    case EvalType.HOVER_HOLD:
      return evaluateHoverHold(state, params, progress, dtMs);
    case EvalType.GATE_PASS:
      return evaluateGatePass(state, params, progress, dtMs);
    case EvalType.SPEED_BURST:
      return evaluateSpeedBurst(state, params, progress, dtMs);
    case EvalType.YAW_SPIN:
      return evaluateYawSpin(state, params, progress, dtMs);
    case EvalType.WAYPOINT_RUN:
      return evaluateWaypointRun(state, params, progress, dtMs);
    default:
      // Unknown eval type — treat as always-active (safe default for placeholders).
      return { status: 'active', holdMs: 0, elapsedMs: 0, inBand: false, fraction: 0 };
  }
}
