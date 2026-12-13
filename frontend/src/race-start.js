// Race START sequence — staging, arm-lock, DRL-style countdown, early-start and
// missed-gate penalties. Pure logic: no DOM, no wasm, no timers of its own. The
// game loop feeds it wall-clock ms + the drone's altitude-above-pad + the live
// RaceTracker each frame; it returns what the loop should enforce (arm allowed?
// throttle cap? countdown phase? penalties?). The HUD (race-hud.js) renders the
// phase; flight-actions.js asks canArm(); main.js's input poll asks throttleCap()
// and clamps the controller throttle before set_controller_input().
//
// Frame: physics frame — x east, y north, z up (matches race.js / rust/world.rs).
//
// State machine (research doc §1, R1):
//   Staging      — drone teleported to pad, DISARMED, arm switch IGNORED.
//   Armed        — pilot armed on the "ARM" command; throttle capped to
//                  ARM_THROTTLE_CAP so props spin but the craft can't lift off.
//   RandomHold   — still capped; a random 0.5–3 s hold so the tone can't be
//                  anticipated (this is the suspense window real timing systems
//                  add before the tone). Folded into the Armed→tone wait.
//   StartTone    — the GO tone fires; a brief 'go' flash then Live.
//   Live         — track open; throttle uncapped; lap timing runs off the first
//                  start/finish-gate crossing (RaceTracker, not the tone).
//
// Early start: lifting off (alt > LIFT_OFF_M above the pad) OR exceeding the arm
// throttle cap OR crossing a gate plane before the tone is a jump-start. First
// offense = warning + a 1-lap penalty (research: −1 lap); second offense in the
// same heat = DQ. Penalties accrue on the instance and are surfaced to the HUD.

/// Throttle ceiling while Armed/holding (research R1: "limit throttle to 15%").
/// Props spin (idle + a little) but stay well below the hover threshold.
export const ARM_THROTTLE_CAP = 0.15;

/// Altitude (m) above the pad that counts as having left the pad before the
/// tone — a jump-start. Research R1 uses 30 cm.
export const LIFT_OFF_M = 0.30;

/// A tiny grace over the cap before a throttle violation is flagged, so float
/// dust / a single over-frame doesn't DQ a pilot who's sitting right at the cap.
const THROTTLE_VIOLATION_EPS = 0.02;

/// 'go' flash duration after the tone before the state goes Live (mirrors the
/// CountdownTimer GO window so the HUD reads consistently).
const GO_FLASH_MS = 500;

/// Random pre-tone hold window (ms): the tone fires Armed+[0.5s, 3.0s].
export const HOLD_MIN_MS = 500;
export const HOLD_MAX_MS = 3000;

/// Missed-gate time penalty (ms) applied per uncleared gate at lap end when the
/// pilot opts not to backtrack. Research R2: "+5 second penalty per missed gate".
export const MISSED_GATE_PENALTY_MS = 5000;

/// Missed-gate ruleset options. 'strict' = traditional backtrack-required (default);
/// '+5s' = MultiGP-style, skipping a gate accrues MISSED_GATE_PENALTY_MS per gate.
export const RaceRuleset = {
  STRICT: 'strict',
  PLUS_5S: '+5s',
};

/// Penalty applied for a first jump-start, expressed as a lap deduction (the
/// research's "−1 lap"). The loop subtracts this from the final lap count.
export const EARLY_START_LAP_PENALTY = 1;

/// Phase identifiers. 'staging' and 'armed' precede the tone; 'tone' is the GO
/// flash; 'live' is the open track. Kept string-y to match CountdownTimer.
export const StartPhase = {
  STAGING: 'staging',
  ARMED: 'armed',
  TONE: 'tone',
  LIVE: 'live',
};

/// Deterministic-by-default RNG seam so tests can pin the random hold. Defaults
/// to Math.random; pass a function returning [0,1) to make the hold reproducible.
function defaultRng() {
  return Math.random();
}

export class RaceStart {
  /// @param {object} opts
  ///   opts.rng {function} — returns [0,1); defaults to Math.random.
  ///   opts.holdMinMs / opts.holdMaxMs — override the random hold window.
  ///   opts.ruleset {string} — RaceRuleset.STRICT (default) or RaceRuleset.PLUS_5S.
  constructor(opts = {}) {
    this._rng = typeof opts.rng === 'function' ? opts.rng : defaultRng;
    this._holdMinMs = Number.isFinite(opts.holdMinMs) ? opts.holdMinMs : HOLD_MIN_MS;
    this._holdMaxMs = Number.isFinite(opts.holdMaxMs) ? opts.holdMaxMs : HOLD_MAX_MS;
    this.ruleset = opts.ruleset === RaceRuleset.PLUS_5S ? RaceRuleset.PLUS_5S : RaceRuleset.STRICT;
    this.reset();
  }

  /// Wipe to a fresh Staging state. Called by main.js at every race arm. Pilot
  /// starts DISARMED on the pad; the arm switch is locked until armNow().
  reset() {
    this._phase = StartPhase.STAGING;
    this._armedAtMs = null;   // wall-clock ms the pilot armed (Armed phase began)
    this._toneAtMs = null;    // wall-clock ms the tone is scheduled / fired
    this._holdMs = null;      // randomized hold once armNow() picks it
    this.offenses = 0;        // jump-start count this heat
    this.dq = false;          // true after the 2nd jump-start
    this.lapPenalty = 0;      // accrued lap deductions (early start)
    this.timePenaltyMs = 0;   // accrued time penalties (missed gates)
    this.warning = null;      // transient message for the HUD (one shot)
    this._earlyThisWindow = false; // de-dup: one offense per pre-tone window
  }

  get phase() { return this._phase; }
  get isLive() { return this._phase === StartPhase.LIVE; }
  get isStaging() { return this._phase === StartPhase.STAGING; }
  /// Before the tone the arm throttle cap is in force.
  get preTone() {
    return this._phase === StartPhase.STAGING || this._phase === StartPhase.ARMED;
  }

  /// The arm switch is honoured only once we're past Staging — i.e. the pilot
  /// has been given the ARM command. During Staging the sim must NOT arm.
  /// DQ'd pilots can't re-arm into the heat either.
  canArm() {
    if (this.dq) return false;
    return this._phase !== StartPhase.STAGING;
  }

  /// Move Staging → Armed: the "ARM NOW" command. Picks the randomized hold and
  /// schedules the tone. No-op if not in Staging (idempotent re-arm presses).
  /// @param {number} nowMs — wall-clock ms.
  armNow(nowMs) {
    if (this._phase !== StartPhase.STAGING) return;
    this._phase = StartPhase.ARMED;
    this._armedAtMs = nowMs;
    const span = Math.max(0, this._holdMaxMs - this._holdMinMs);
    this._holdMs = this._holdMinMs + this._rng() * span;
    this._toneAtMs = nowMs + this._holdMs;
    this._earlyThisWindow = false;
  }

  /// Throttle ceiling the input poll must clamp to this frame. Full open (1.0)
  /// once Live; capped before the tone. (Returned regardless of arm state so the
  /// caller can clamp unconditionally.)
  throttleCap() {
    return this.preTone ? ARM_THROTTLE_CAP : 1.0;
  }

  /// Advance the state machine. Drives Armed → tone (after the random hold) →
  /// 'tone' GO flash → Live. Returns a snapshot for the HUD.
  /// @param {number} nowMs — wall-clock ms.
  tick(nowMs) {
    if (this._phase === StartPhase.ARMED && nowMs >= this._toneAtMs) {
      this._phase = StartPhase.TONE;
      this._toneAtMs = nowMs; // pin the actual tone instant for the GO flash
    }
    if (this._phase === StartPhase.TONE && nowMs - this._toneAtMs >= GO_FLASH_MS) {
      this._phase = StartPhase.LIVE;
    }
    return this.snapshot(nowMs);
  }

  /// Slide the hold/tone schedule forward by dtMs. Called each frame WHILE THE
  /// GAME IS PAUSED so paused wall-clock time isn't counted against the random
  /// hold (otherwise the GO tone fires during/just after a pause while the
  /// drone is frozen on the pad, skipping the suspense + the arm-lock window).
  /// Only the ARMED hold and the brief TONE flash carry a clock to shift.
  /// @param {number} dtMs — wall-clock ms elapsed during this paused frame.
  pauseShift(dtMs) {
    if (!(dtMs > 0)) return;
    if (this._phase === StartPhase.ARMED || this._phase === StartPhase.TONE) {
      this._armedAtMs += dtMs;
      this._toneAtMs += dtMs;
    }
  }

  /// Early-start detection. Call each pre-tone frame with the drone's altitude
  /// (m) above the pad and its current (post-cap-from-input, pre-clamp) throttle
  /// command, plus whether a gate plane was crossed this frame. Any of:
  ///   • altitude > LIFT_OFF_M           (lifted off the pad)
  ///   • throttle > cap + eps            (tried to punch past the cap)
  ///   • gateCrossed                     (drifted/launched through a gate)
  /// before the tone is a jump-start. Returns the offense info if one fired this
  /// call, else null. One offense per pre-tone window (de-duped): the pilot can
  /// keep hovering at the cap after the warning without compounding.
  ///
  /// @param {object} ev
  ///   ev.altAbovePadM {number} — drone z minus pad-top z.
  ///   ev.throttle {number}     — commanded throttle this frame [0,1].
  ///   ev.gateCrossed {boolean} — RaceTracker reported a gate pass this frame.
  /// @returns {null | { offense, dq, lapPenalty, message }}
  checkEarlyStart(ev = {}) {
    if (!this.preTone) return null;         // only meaningful before the tone

    const lifted = (ev.altAbovePadM ?? 0) > LIFT_OFF_M;
    const punched = (ev.throttle ?? 0) > ARM_THROTTLE_CAP + THROTTLE_VIOLATION_EPS;
    const crossed = ev.gateCrossed === true;
    const violating = lifted || punched || crossed;

    // De-dup within ONE continuous violation: once flagged, the pilot can hover
    // at the cap without compounding the offense. But settling back onto the pad
    // (no violation this frame) re-arms detection, so a DISTINCT second jump
    // counts as offense #2 and reaches the DQ branch below. (Previously the flag
    // only cleared on re-stage, making 2nd-offense DQ structurally unreachable.)
    if (!violating) {
      this._earlyThisWindow = false;
      return null;
    }
    if (this._earlyThisWindow) return null; // already flagged this lift-off

    this._earlyThisWindow = true;
    this.offenses += 1;

    if (this.offenses >= 2) {
      this.dq = true;
      this.warning = 'JUMP START — DISQUALIFIED';
      return { offense: this.offenses, dq: true, lapPenalty: 0, message: this.warning };
    }

    this.lapPenalty += EARLY_START_LAP_PENALTY;
    this.warning = 'JUMP START — warning (−1 lap)';
    return {
      offense: this.offenses,
      dq: false,
      lapPenalty: EARLY_START_LAP_PENALTY,
      message: this.warning,
    };
  }

  /// Apply missed-gate penalties at lap end. The pilot is expected to backtrack
  /// and re-clear a missed gate (RaceTracker already withholds lap credit until
  /// nextGate advances in order). If they instead cross the finish with gates
  /// still unvalidated, charge MISSED_GATE_PENALTY_MS per missed gate.
  ///
  /// @param {number} missedCount — number of gates skipped this lap.
  /// @returns {number} total time penalty (ms) added by this call.
  applyMissedGatePenalty(missedCount) {
    const n = Math.max(0, Math.floor(missedCount || 0));
    const add = n * MISSED_GATE_PENALTY_MS;
    this.timePenaltyMs += add;
    return add;
  }

  /// Consume the one-shot warning message (so the HUD flashes it exactly once).
  takeWarning() {
    const w = this.warning;
    this.warning = null;
    return w;
  }

  /// HUD snapshot. `remaining` is ms left until the tone while holding (so the
  /// HUD can show a tightening bar / extinguishing LEDs); 0 otherwise.
  snapshot(nowMs) {
    let remaining = 0;
    if (this._phase === StartPhase.ARMED && this._toneAtMs !== null) {
      remaining = Math.max(0, this._toneAtMs - nowMs);
    }
    return {
      phase: this._phase,
      remaining,
      preTone: this.preTone,
      isLive: this.isLive,
      offenses: this.offenses,
      dq: this.dq,
      lapPenalty: this.lapPenalty,
      timePenaltyMs: this.timePenaltyMs,
      throttleCap: this.throttleCap(),
      ruleset: this.ruleset,
    };
  }
}

// ---------------------------------------------------------------------------
// Missed-gate accounting helper
// ---------------------------------------------------------------------------

/// Given the gate the pilot *was* chasing (nextGate before this frame) and the
/// gate they actually crossed, how many gates did they skip? On a closed course
/// gates are sequential 0..N-1; crossing gate `crossed` while chasing `expected`
/// means gates [expected, crossed) were missed. Returns 0 if they hit the gate
/// they were chasing (or an earlier one — handled by RaceTracker's forward-only
/// crossing). Pure; used by the loop to feed applyMissedGatePenalty.
///
/// @param {number} expected — RaceTracker.nextGate before the crossing.
/// @param {number} crossed  — index of the gate actually crossed.
/// @param {number} gateCount — total gates on the course.
/// @returns {number} count of skipped gates.
export function missedGateCount(expected, crossed, gateCount) {
  if (!Number.isFinite(expected) || !Number.isFinite(crossed)) return 0;
  if (!Number.isFinite(gateCount) || gateCount <= 0) return 0;
  // Forward skip within the lap: chasing `expected`, jumped ahead to `crossed`.
  const diff = crossed - expected;
  return diff > 0 ? diff : 0;
}

// ---------------------------------------------------------------------------
// Start-line staging pose helper — pure, no DOM/wasm, vitest-safe.
// ---------------------------------------------------------------------------

/// How far behind gate 0's plane the drone is staged (m). The drone is placed
/// on the approach side so the pilot faces the gate at arm time.
export const STAGING_BACK_M = 6;

/// Compute the (x, y, yaw_rad) staging pose for the start line, given gate 0.
/// Returns { x, y, yaw_rad } or null if gate0 is falsy / has no center.
/// The drone is placed STAGING_BACK_M behind gate 0's plane along its axis
/// (axis = (sin yaw, cos yaw)) so the pilot approaches gate 0 head-on.
/// Z clamping (terrain / water surface) is caller-side because it needs sim access.
///
/// @param {{ center: [number, number, number], yaw_rad?: number } | null} gate0
/// @returns {{ x: number, y: number, yaw_rad: number } | null}
export function computeStartStagePose(gate0) {
  if (!gate0 || !gate0.center) return null;
  const yaw = gate0.yaw_rad || 0;
  const ax = Math.sin(yaw);
  const ay = Math.cos(yaw);
  return {
    x: gate0.center[0] - ax * STAGING_BACK_M,
    y: gate0.center[1] - ay * STAGING_BACK_M,
    yaw_rad: yaw,
  };
}

// A drone placed at pad altitude far from the pad can fall and crash
// during the hold. Start just above grade. For a gate over a cove,
// extend the approach on the same heading until it reaches dry ground.
export function terrainStagePose(gate, sim, terrain) {
  const pose = computeStartStagePose(gate);
  if (!pose) return null;
  const { yaw_rad } = pose;
  for (let back = 0; back <= 40; back++) {
    const x = pose.x - Math.sin(yaw_rad) * back;
    const y = pose.y - Math.cos(yaw_rad) * back;
    if (Math.abs(x) > terrain.width_m / 2 || Math.abs(y) > terrain.height_m / 2) continue;
    const h = sim.sample_height(x, y);
    if (!Number.isFinite(h) || h < terrain.water_level_m + 0.25) continue;
    if (terrain.lakes?.some(l => Math.hypot(x - l.cx, y - l.cy) < l.radius_m + 0.25)) continue;
    return { x, y, z: h + 0.05, yaw_rad };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Singleton accessor — lets flight-actions.js (canArm) and main.js's input poll
// (throttleCap) query the active RaceStart without a circular import or threading
// it through every call site. main.js owns the instance and registers it here.
// ---------------------------------------------------------------------------

let _active = null;

/// Register (or clear) the active RaceStart. main.js calls this when arming a
/// race and clears it when no race start is in force (free-fly).
export function setActiveRaceStart(rs) { _active = rs || null; }

/// The active RaceStart, or null when not in a race-start sequence (free-fly).
export function getActiveRaceStart() { return _active; }
