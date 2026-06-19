import { describe, it, expect } from 'vitest';
import {
  RaceStart, StartPhase, missedGateCount,
  setActiveRaceStart, getActiveRaceStart,
  ARM_THROTTLE_CAP, LIFT_OFF_M, MISSED_GATE_PENALTY_MS,
} from './race-start.js';

// A fixed-hold RaceStart: rng returns 0 so the tone fires exactly holdMin after
// arming. Lets tests pin the tone instant deterministically.
function fixedStart(holdMs = 1000) {
  return new RaceStart({ rng: () => 0, holdMinMs: holdMs, holdMaxMs: holdMs });
}

describe('RaceStart state machine', () => {
  it('begins in Staging, disarmed, arm switch locked', () => {
    const rs = fixedStart();
    expect(rs.phase).toBe(StartPhase.STAGING);
    expect(rs.isStaging).toBe(true);
    expect(rs.canArm()).toBe(false); // race director hasn't said "ARM" yet
    expect(rs.isLive).toBe(false);
    expect(rs.preTone).toBe(true);
  });

  it('caps throttle to ARM_THROTTLE_CAP before the tone, opens it once Live', () => {
    const rs = fixedStart(1000);
    expect(rs.throttleCap()).toBe(ARM_THROTTLE_CAP); // staging
    rs.armNow(0);
    expect(rs.throttleCap()).toBe(ARM_THROTTLE_CAP); // armed/holding
    rs.tick(1000); // tone fires
    rs.tick(1600); // past GO flash → Live
    expect(rs.isLive).toBe(true);
    expect(rs.throttleCap()).toBe(1.0); // open track
  });

  it('armNow moves Staging → Armed and schedules the tone after the hold', () => {
    const rs = fixedStart(800);
    rs.armNow(100);
    expect(rs.phase).toBe(StartPhase.ARMED);
    // Still armed just before the tone.
    expect(rs.tick(800).phase).toBe(StartPhase.ARMED);
    // Tone at armedAt + hold = 100 + 800 = 900.
    expect(rs.tick(900).phase).toBe(StartPhase.TONE);
  });

  it('TONE → LIVE after the GO flash window', () => {
    const rs = fixedStart(500);
    rs.armNow(0);
    rs.tick(500);                 // tone
    expect(rs.phase).toBe(StartPhase.TONE);
    expect(rs.tick(900).phase).toBe(StartPhase.TONE);  // still inside GO flash
    expect(rs.tick(1000).phase).toBe(StartPhase.LIVE); // 500ms GO elapsed
  });

  it('canArm unlocks once past Staging (Armed onward), and a DQ relocks it', () => {
    const rs = fixedStart();
    expect(rs.canArm()).toBe(false);
    rs.armNow(0);
    expect(rs.canArm()).toBe(true);
    rs.dq = true;
    expect(rs.canArm()).toBe(false);
  });

  it('armNow is idempotent — a second press does not reschedule the tone', () => {
    const rs = fixedStart(1000);
    rs.armNow(0);
    const tone1 = rs.snapshot(0).remaining;
    rs.armNow(500); // ignored: already Armed
    const tone2 = rs.snapshot(500).remaining;
    // remaining shrinks with time but the absolute tone instant is unchanged:
    // at t=0 remaining=1000 (tone@1000); at t=500 remaining=500 (still tone@1000).
    expect(tone1).toBe(1000);
    expect(tone2).toBe(500);
  });
});

describe('RaceStart early-start detection', () => {
  it('lifting off above LIFT_OFF_M before the tone = 1st offense + lap penalty', () => {
    const rs = fixedStart();
    rs.armNow(0);
    const off = rs.checkEarlyStart({ altAbovePadM: LIFT_OFF_M + 0.1 });
    expect(off).not.toBeNull();
    expect(off.offense).toBe(1);
    expect(off.dq).toBe(false);
    expect(off.lapPenalty).toBe(1);
    expect(rs.lapPenalty).toBe(1);
  });

  it('punching past the throttle cap before the tone is a jump-start', () => {
    const rs = fixedStart();
    rs.armNow(0);
    const off = rs.checkEarlyStart({ altAbovePadM: 0, throttle: ARM_THROTTLE_CAP + 0.2 });
    expect(off).not.toBeNull();
    expect(off.offense).toBe(1);
  });

  it('crossing a gate before the tone is a jump-start', () => {
    const rs = fixedStart();
    rs.armNow(0);
    const off = rs.checkEarlyStart({ altAbovePadM: 0, gateCrossed: true });
    expect(off).not.toBeNull();
  });

  it('one offense per pre-tone window — repeated lift does not compound', () => {
    const rs = fixedStart();
    rs.armNow(0);
    expect(rs.checkEarlyStart({ altAbovePadM: 1.0 })).not.toBeNull();
    expect(rs.checkEarlyStart({ altAbovePadM: 1.0 })).toBeNull(); // de-duped
    expect(rs.offenses).toBe(1);
  });

  it('sitting at the cap / on the pad is NOT a jump-start', () => {
    const rs = fixedStart();
    rs.armNow(0);
    expect(rs.checkEarlyStart({ altAbovePadM: LIFT_OFF_M - 0.01, throttle: ARM_THROTTLE_CAP })).toBeNull();
  });

  it('does not flag after the tone (Live)', () => {
    const rs = fixedStart(0);
    rs.armNow(0);
    rs.tick(0);    // tone
    rs.tick(600);  // Live
    expect(rs.checkEarlyStart({ altAbovePadM: 5 })).toBeNull();
  });

  it('a distinct second lift-off (after settling back on the pad) DQs the heat [M2]', () => {
    // Real gameplay path — no manual flag poke. The de-dup only suppresses a
    // single continuous lift; dropping back onto the pad re-arms detection so a
    // genuinely separate second jump-start reaches DQ.
    const rs = fixedStart(1000);
    rs.armNow(0);
    expect(rs.checkEarlyStart({ altAbovePadM: 1.0 }).offense).toBe(1); // 1st jump
    expect(rs.checkEarlyStart({ altAbovePadM: 1.0 })).toBeNull();      // still up → no compound
    expect(rs.offenses).toBe(1);
    expect(rs.checkEarlyStart({ altAbovePadM: 0 })).toBeNull();        // settled back → re-arms
    const off2 = rs.checkEarlyStart({ altAbovePadM: 1.0 });            // 2nd distinct jump
    expect(off2.dq).toBe(true);
    expect(rs.dq).toBe(true);
    expect(rs.canArm()).toBe(false);
  });
});

describe('missed-gate penalty math', () => {
  it('missedGateCount counts gates skipped forward', () => {
    expect(missedGateCount(2, 5, 10)).toBe(3); // chasing 2, crossed 5 → skipped 2,3,4
    expect(missedGateCount(2, 3, 10)).toBe(1); // crossed the next-next gate
    expect(missedGateCount(2, 2, 10)).toBe(0); // hit the chased gate, no miss
    expect(missedGateCount(5, 2, 10)).toBe(0); // backward (re-clear) → no skip
  });

  it('guards bad input', () => {
    expect(missedGateCount(NaN, 5, 10)).toBe(0);
    expect(missedGateCount(2, 5, 0)).toBe(0);
  });

  it('applyMissedGatePenalty charges MISSED_GATE_PENALTY_MS per gate', () => {
    const rs = fixedStart();
    expect(rs.applyMissedGatePenalty(2)).toBe(2 * MISSED_GATE_PENALTY_MS);
    expect(rs.timePenaltyMs).toBe(2 * MISSED_GATE_PENALTY_MS);
    expect(rs.applyMissedGatePenalty(0)).toBe(0); // no-op
    expect(rs.applyMissedGatePenalty(-3)).toBe(0); // clamped
  });
});

describe('RaceStart snapshot + warning', () => {
  it('snapshot exposes phase / remaining / penalties / throttle cap', () => {
    const rs = fixedStart(1000);
    rs.armNow(0);
    const s = rs.snapshot(300);
    expect(s.phase).toBe(StartPhase.ARMED);
    expect(s.remaining).toBe(700); // tone @1000, now 300
    expect(s.preTone).toBe(true);
    expect(s.throttleCap).toBe(ARM_THROTTLE_CAP);
  });

  it('takeWarning is one-shot', () => {
    const rs = fixedStart();
    rs.armNow(0);
    rs.checkEarlyStart({ altAbovePadM: 1.0 });
    expect(rs.takeWarning()).toMatch(/JUMP START/);
    expect(rs.takeWarning()).toBeNull(); // consumed
  });

  it('reset wipes offenses / penalties back to a fresh Staging', () => {
    const rs = fixedStart();
    rs.armNow(0);
    rs.checkEarlyStart({ altAbovePadM: 1.0 });
    rs.reset();
    expect(rs.phase).toBe(StartPhase.STAGING);
    expect(rs.offenses).toBe(0);
    expect(rs.lapPenalty).toBe(0);
    expect(rs.dq).toBe(false);
  });
});

describe('active RaceStart singleton', () => {
  it('set/get round-trips and clears', () => {
    const rs = fixedStart();
    setActiveRaceStart(rs);
    expect(getActiveRaceStart()).toBe(rs);
    setActiveRaceStart(null);
    expect(getActiveRaceStart()).toBeNull();
  });
});
