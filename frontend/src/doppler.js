// Doppler pitch correction for non-active drones.
//
// Physics: when a sound source moves toward/away from a listener the perceived
// frequency is f' = f × (c / (c ∓ v_radial)) where c ≈ 343 m/s (speed of
// sound) and v_radial is the component of the source's velocity along the
// listener→source axis (positive = moving away).
//
// Web Audio has no built-in Doppler (it was removed from the spec in 2012).
// We approximate it by adjusting the playbackRate of each non-active drone's
// audio node — or, since the motor voices use oscillators, by adjusting a
// shared pitch-scale multiplier that updateMotorAudio can apply.
//
// This module is purely mathematical: it computes the Doppler factor and lets
// the caller apply it however the voice graph allows.  No AudioContext is
// created here — the computation is testable in vitest without a browser.

const SPEED_OF_SOUND = 343; // m/s

/// Compute the Doppler pitch factor for a sound source.
///
/// @param listenerPos  {x, y, z}  listener world position (m)
/// @param sourcePos    {x, y, z}  source world position   (m)
/// @param sourceVel    {x, y, z}  source linear velocity  (m/s)
/// @returns  factor > 1 when approaching (pitch up), < 1 when receding (down)
///           Clamped to [0.5, 2.0] so extreme values don't crack audio.
// `exaggeration` (default 1 = physically exact) scales the radial velocity so a
// flyby reads more dramatically than the true ~4-5% shift at typical model
// speeds. Optional so existing callers / unit tests stay exact.
export function dopplerFactor(listenerPos, sourcePos, sourceVel, exaggeration = 1) {
  if (!listenerPos || !sourcePos || !sourceVel) return 1;
  const dx = (sourcePos.x ?? 0) - (listenerPos.x ?? 0);
  const dy = (sourcePos.y ?? 0) - (listenerPos.y ?? 0);
  const dz = (sourcePos.z ?? 0) - (listenerPos.z ?? 0);
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 0.01) return 1; // same position — no shift

  // Unit vector from listener toward source.
  const ux = dx / dist;
  const uy = dy / dist;
  const uz = dz / dist;

  // Radial velocity of the source along listener→source (positive = receding).
  const vr = ((sourceVel.x ?? 0) * ux + (sourceVel.y ?? 0) * uy + (sourceVel.z ?? 0) * uz) * exaggeration;

  // Classic Doppler formula: f' = f × c / (c + vr).
  // vr > 0 → source recedes → denominator > c → factor < 1 (lower pitch).
  // vr < 0 → source approaches → denominator < c → factor > 1 (higher pitch).
  const raw = SPEED_OF_SOUND / (SPEED_OF_SOUND + vr);
  return Math.max(0.5, Math.min(2.0, raw));
}

/// Compute how much of the source's velocity is radial (recede positive).
/// Convenience for debugging / telemetry overlays.
export function radialVelocity(listenerPos, sourcePos, sourceVel) {
  if (!listenerPos || !sourcePos || !sourceVel) return 0;
  const dx = (sourcePos.x ?? 0) - (listenerPos.x ?? 0);
  const dy = (sourcePos.y ?? 0) - (listenerPos.y ?? 0);
  const dz = (sourcePos.z ?? 0) - (listenerPos.z ?? 0);
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 0.01) return 0;
  return (
    (sourceVel.x ?? 0) * (dx / dist) +
    (sourceVel.y ?? 0) * (dy / dist) +
    (sourceVel.z ?? 0) * (dz / dist)
  );
}

/// Given an array of other-drone states and the active-drone state, return a
/// Map<droneId, dopplerFactor>.  Both droneState objects must have .position
/// {x,y,z} and .linear_velocity {x,y,z}.
///
/// @param activeDroneState  state of the listener (active drone / camera)
/// @param otherDroneStates  array of {id, state} for non-active drones
/// @returns  Map<id, factor>
export function computeDopplerFactors(activeDroneState, otherDroneStates) {
  const result = new Map();
  if (!activeDroneState || !otherDroneStates) return result;
  const lPos = activeDroneState.position;
  for (const { id, state } of otherDroneStates) {
    if (!state) continue;
    result.set(id, dopplerFactor(lPos, state.position, state.linear_velocity));
  }
  return result;
}

// ---------------------------------------------------------------- voice registry
// motor-audio creates MotorVoice instances for the active drone only.  For
// other drones we keep a lightweight registry: per-drone gain nodes (one per
// drone id) whose connected oscillators' frequencies are pre-multiplied by the
// Doppler factor each frame.  Since motor-audio doesn't expose its internals,
// we provide a thin wrapper that callers use from main.js.

const dopplerRegistry = new Map(); // id → { gainNode, pitchFactor }

/// Register / update a per-drone Doppler pitch factor.  Callers (main.js)
/// call this each frame after computing factors.  The factor is stored and
/// returned by getDopplerFactor() so motor-audio-like voice builders can
/// query it without importing this module.
export function setDopplerFactor(droneId, factor) {
  const clamped = Math.max(0.5, Math.min(2.0, Number.isFinite(factor) ? factor : 1));
  dopplerRegistry.set(droneId, clamped);
}

export function getDopplerFactor(droneId) {
  return dopplerRegistry.get(droneId) ?? 1;
}

export function clearDopplerRegistry() {
  dopplerRegistry.clear();
}

if (typeof window !== 'undefined') {
  window.fpvDoppler = {
    dopplerFactor,
    radialVelocity,
    computeDopplerFactors,
    getDopplerFactor,
    setDopplerFactor,
  };
}
