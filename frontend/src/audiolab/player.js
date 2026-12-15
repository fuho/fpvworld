// Telemetry playback for the audio lab. Every source is normalized into a
// "log": uniform-ish time series of per-motor actual/target RPM plus pack
// voltage — the same quantities the sim feeds updateMotorAudio each frame.

/// Convert a parse_blackbox() result into a playable log. Target RPM is
/// reconstructed from motor duty the same way the sim defines it:
/// duty * (terminal voltage * kv).
export function blackboxToLog(parsed, kv, fileName) {
  const n = parsed.time_s.length;
  const t0 = n > 0 ? parsed.time_s[0] : 0;
  const time = new Float64Array(n);
  for (let i = 0; i < n; i++) time[i] = Math.max(0, parsed.time_s[i] - t0);
  const target = [0, 1, 2, 3].map((m) => {
    const t = new Float64Array(n);
    for (let i = 0; i < n; i++) t[i] = parsed.duty[m][i] * parsed.vbat_v[i] * kv;
    return t;
  });
  // Real Betaflight logs without bidirectional DShot / RPM debug arrive with
  // zero rpm[]; synthesize smoothed actual RPM from duty * vbat * kv so any
  // standard .bfl/.bbl log plays back audibly with realistic motor inertia.
  const hasLoggedRpm = parsed.rpm.some((arr) => arr.some((v) => v > 100));
  const rpm = hasLoggedRpm
    ? parsed.rpm.map((a) => Float64Array.from(a))
    : [0, 1, 2, 3].map((m) => {
        const out = new Float64Array(n);
        let cur = target[m][0] ?? 0;
        for (let i = 0; i < n; i++) {
          const dt = i > 0 ? Math.max(0.0001, Math.min(0.05, time[i] - time[i - 1])) : 0.001;
          cur += (target[m][i] - cur) * Math.min(1, dt / 0.032);
          out[i] = cur;
        }
        return out;
      });
  return {
    name: fileName || 'blackbox',
    craftName: parsed.craft_name,
    time,
    rpm,
    target,
    vbat: Float64Array.from(parsed.vbat_v),
    duty: parsed.duty.map((a) => Float64Array.from(a)), // kept for kv changes
  };
}

/// Recompute targets after the user picks a different craft (kv change).
export function retargetLog(log, kv) {
  if (!log.duty) return;
  for (let m = 0; m < 4; m++) {
    for (let i = 0; i < log.time.length; i++) {
      log.target[m][i] = log.duty[m][i] * log.vbat[i] * kv;
    }
  }
}

/// Synthesized 12 s hover/punch/descent profile so the lab makes sound
/// before any .bbl exists. Placeholder until scripted runs through the real
/// sim land; the motor response is a simple first-order lag.
export function makeDemoLog(maxRpm, cells) {
  const DUR = 12, HZ = 1000, n = DUR * HZ;
  const time = new Float64Array(n);
  const vbat = new Float64Array(n);
  const rpm = [0, 1, 2, 3].map(() => new Float64Array(n));
  const target = [0, 1, 2, 3].map(() => new Float64Array(n));
  const phase = [0, 1.7, 3.1, 4.6];

  const throttleAt = (t) => {
    if (t < 2.5) return 0.42;
    if (t < 3.2) return 0.95;          // punch-out
    if (t < 5.0) return 0.45;
    if (t < 5.8) return 0.12;          // chopped descent
    if (t < 8.0) return 0.48;
    if (t < 8.6) return 0.95;          // second punch
    if (t < 11.0) return 0.44;
    return 0.30;
  };

  const cur = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const t = i / HZ;
    time[i] = t;
    const thr = throttleAt(t);
    // Sag with load and a slow drain over the clip.
    vbat[i] = cells * (4.05 - 0.02 * t - 0.25 * thr * 0.5);
    for (let m = 0; m < 4; m++) {
      const wobble = 0.025 * Math.sin(2.2 * t * 2 * Math.PI * 0.5 + phase[m])
        + 0.012 * Math.sin(7.3 * t + phase[m] * 2);
      const tgt = Math.max(0, Math.min(1, thr + wobble)) * maxRpm;
      target[m][i] = tgt;
      cur[m] += (tgt - cur[m]) * (1 / HZ) / 0.035;
      rpm[m][i] = cur[m];
    }
  }
  return { name: 'demo hover', craftName: null, time, rpm, target, vbat, duty: null };
}

function indexAt(log, t) {
  const time = log.time;
  let lo = 0, hi = time.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (time[mid] <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/// Sample a log at time t → the state shape updateMotorAudio expects.
export function sampleLog(log, t) {
  const i = indexAt(log, t);
  return {
    battery_voltage: log.vbat[i],
    motors: [0, 1, 2, 3].map((m) => ({
      current_rpm: log.rpm[m][i],
      target_rpm: log.target[m][i],
    })),
  };
}

export class Transport {
  constructor() {
    this.t = 0;
    this.playing = false;
    this.loop = true;
    this.speed = 1;
    this.bend = 1; // momentary joystick speed multiplier
    this.log = null;
  }

  get duration() {
    return this.log ? this.log.time[this.log.time.length - 1] : 0;
  }

  setLog(log) {
    this.log = log;
    this.t = 0;
  }

  toggle() {
    if (!this.log) return;
    this.playing = !this.playing;
  }

  restart() {
    this.t = 0;
  }

  seek(t) {
    this.t = Math.max(0, Math.min(t, this.duration));
  }

  /// Advance by real elapsed seconds; returns the telemetry state or null
  /// when stopped / no log.
  tick(dt) {
    if (!this.log) return null;
    if (this.playing) {
      this.t += dt * this.speed * this.bend;
      if (this.t >= this.duration) {
        if (this.loop) {
          this.t %= this.duration;
        } else {
          this.t = this.duration;
          this.playing = false;
        }
      }
    }
    return sampleLog(this.log, this.t);
  }
}
