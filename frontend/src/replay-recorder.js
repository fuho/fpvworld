// replay-recorder.js — ring-buffer flight recorder for the FPV replay system.
//
// Captures kinematic drone state at a fixed 50 Hz sample rate into a circular
// buffer that holds up to 10 minutes of flight. The ring is pre-allocated once
// at creation time and overwritten in place — no GC pressure during flight.
//
// Motor RPM is stored as a Float32Array (compact, typed) and expanded back to a
// plain array only on exportSession(). Everything else is plain numbers / strings
// so the sample objects stay V8-shape-stable.
//
// No DOM, no Three.js. Pure ES module. Use createRecorder() to get an instance.

export const SAMPLE_RATE_HZ = 50;
export const MAX_DURATION_S = 600; // 10 minutes

const MAX_SAMPLES = SAMPLE_RATE_HZ * MAX_DURATION_S; // 30 000
const SAMPLE_INTERVAL_MS = 1000 / SAMPLE_RATE_HZ;    // 20 ms

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function meanRpm(motors) {
  if (!motors || motors.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < motors.length; i++) sum += (motors[i].target_rpm || 0);
  return sum / motors.length;
}

function packMotors(motors) {
  if (!motors || motors.length === 0) return new Float32Array(0);
  const arr = new Float32Array(motors.length);
  for (let i = 0; i < motors.length; i++) arr[i] = motors[i].target_rpm || 0;
  return arr;
}

// Build a compact sample from a raw drone state. Returns null when required
// fields are absent (guards against pre-physics-step state objects).
function buildSample(state, nowMs, peakRpm) {
  if (!state || !state.position || !state.orientation) return null;
  const p = state.position;
  const o = state.orientation;
  const v = state.linear_velocity || {};
  const motorRpm = packMotors(state.motors);
  const mean = meanRpm(state.motors);
  // throttle is normalized against the running peak; safe to divide later when
  // peakRpm is updated by the caller.
  return {
    t: nowMs,
    px: p.x, py: p.y, pz: p.z,
    ox: o.x, oy: o.y, oz: o.z, ow: o.w,
    vx: v.x ?? 0, vy: v.y ?? 0, vz: v.z ?? 0,
    motorRpm,          // Float32Array — compact; expanded only on export
    throttle: 0,       // filled in by caller once peakRpm is known
    armed: !!state.armed,
    flightMode: state.flight_mode || '',
    crashed: !!state.crashed,
  };
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

/**
 * Create a new ring-buffer flight recorder.
 *
 * The recorder pre-allocates MAX_SAMPLES (30 000) slots and overwrites them in
 * place, so memory usage is fixed after creation regardless of flight length.
 *
 * @returns {{ sample, getDuration, getSampleCount, getSampleAt, clear, exportSession, importSession }}
 */
export function createRecorder() {
  // Ring buffer — pre-allocated, never resized.
  const ring = new Array(MAX_SAMPLES).fill(null);
  let head = 0;    // index where the NEXT write goes
  let count = 0;   // logical samples stored (≤ MAX_SAMPLES)
  let lastSampleMs = -Infinity;
  let peakRpm = 0;

  // Translate a logical index (0 = oldest) to a physical ring index.
  function physicalIndex(logicalI) {
    if (count < MAX_SAMPLES) return logicalI;
    // Ring is full: oldest slot is at `head`.
    return (head + logicalI) % MAX_SAMPLES;
  }

  /**
   * Feed the recorder a drone state snapshot.
   *
   * Internally rate-limits to SAMPLE_RATE_HZ; safe to call every render frame.
   * Does nothing when `state`, `state.position`, or `state.orientation` are absent.
   *
   * @param {object} state  - Drone state from sim.get_drone_state(id).
   * @param {number} nowMs  - Current wall time in milliseconds (e.g. performance.now()).
   */
  function sample(state, nowMs) {
    if (nowMs - lastSampleMs < SAMPLE_INTERVAL_MS) return;
    const s = buildSample(state, nowMs, peakRpm);
    if (!s) return;

    // Update peak RPM before computing throttle for this sample.
    for (let i = 0; i < s.motorRpm.length; i++) {
      if (s.motorRpm[i] > peakRpm) peakRpm = s.motorRpm[i];
    }
    s.throttle = peakRpm > 0 ? meanRpm(state.motors) / peakRpm : 0;

    ring[head] = s;
    head = (head + 1) % MAX_SAMPLES;
    if (count < MAX_SAMPLES) count++;
    lastSampleMs = nowMs;
  }

  /**
   * Total duration of recorded data in seconds. Returns 0 if fewer than 2
   * samples have been captured (not enough to define an interval).
   *
   * @returns {number}
   */
  function getDuration() {
    if (count < 2) return 0;
    const oldest = ring[physicalIndex(0)];
    const newest = ring[physicalIndex(count - 1)];
    return (newest.t - oldest.t) / 1000;
  }

  /**
   * Number of samples currently stored in the ring (≤ MAX_SAMPLES).
   *
   * @returns {number}
   */
  function getSampleCount() {
    return count;
  }

  /**
   * Return the i-th logical sample (0 = oldest), handling ring wrap.
   *
   * Returns the raw compact object with a Float32Array motorRpm. Returns null
   * for out-of-range indices.
   *
   * @param {number} i
   * @returns {object|null}
   */
  function getSampleAt(i) {
    if (i < 0 || i >= count) return null;
    return ring[physicalIndex(i)];
  }

  /**
   * Reset the recorder to an empty state. Clears the ring, head pointer,
   * sample count, last-sample timestamp, and peak RPM.
   */
  function clear() {
    for (let i = 0; i < MAX_SAMPLES; i++) ring[i] = null;
    head = 0;
    count = 0;
    lastSampleMs = -Infinity;
    peakRpm = 0;
  }

  /**
   * Export a JSON-serializable snapshot of the entire ring buffer.
   *
   * motorRpm Float32Arrays are expanded to plain number arrays so the result
   * passes through JSON.stringify / postMessage cleanly. Each sample's `t` is
   * preserved as an absolute ms timestamp.
   *
   * @returns {{ version: 1, sampleRateHz: number, peakRpm: number, exportedAt: string, samples: object[] }}
   */
  function exportSession() {
    const samples = [];
    for (let i = 0; i < count; i++) {
      const s = ring[physicalIndex(i)];
      samples.push({
        t: s.t,
        px: s.px, py: s.py, pz: s.pz,
        ox: s.ox, oy: s.oy, oz: s.oz, ow: s.ow,
        vx: s.vx, vy: s.vy, vz: s.vz,
        motorRpm: Array.from(s.motorRpm), // Float32Array → plain array
        throttle: s.throttle,
        armed: s.armed,
        flightMode: s.flightMode,
        crashed: s.crashed,
      });
    }
    return {
      version: 1,
      sampleRateHz: SAMPLE_RATE_HZ,
      peakRpm,
      exportedAt: new Date().toISOString(),
      samples,
    };
  }

  /**
   * Populate the ring buffer from a previously exported session object.
   *
   * Validates `version === 1` and that `samples` is a non-empty array before
   * touching any internal state. motorRpm arrays are converted back to
   * Float32Arrays. Returns true on success, false on bad/missing data.
   *
   * @param {object} obj - Output of a previous exportSession() call.
   * @returns {boolean}
   */
  function importSession(obj) {
    if (!obj || obj.version !== 1 || !Array.isArray(obj.samples) || obj.samples.length === 0) {
      return false;
    }
    // Validate a representative sample before committing.
    const first = obj.samples[0];
    if (
      typeof first.t !== 'number' ||
      typeof first.px !== 'number' ||
      !Array.isArray(first.motorRpm)
    ) {
      return false;
    }

    // Clear first, then repopulate.
    clear();
    const toImport = obj.samples.slice(0, MAX_SAMPLES);
    for (let i = 0; i < toImport.length; i++) {
      const src = toImport[i];
      ring[head] = {
        t: src.t,
        px: src.px, py: src.py, pz: src.pz,
        ox: src.ox, oy: src.oy, oz: src.oz, ow: src.ow,
        vx: src.vx ?? 0, vy: src.vy ?? 0, vz: src.vz ?? 0,
        motorRpm: new Float32Array(src.motorRpm),
        throttle: src.throttle ?? 0,
        armed: !!src.armed,
        flightMode: src.flightMode || '',
        crashed: !!src.crashed,
      };
      head = (head + 1) % MAX_SAMPLES;
      count++;
    }
    peakRpm = typeof obj.peakRpm === 'number' ? obj.peakRpm : 0;
    // If the stored peakRpm is 0 / missing, recompute from the imported data.
    if (peakRpm === 0) {
      for (let i = 0; i < count; i++) {
        const s = ring[physicalIndex(i)];
        for (let j = 0; j < s.motorRpm.length; j++) {
          if (s.motorRpm[j] > peakRpm) peakRpm = s.motorRpm[j];
        }
      }
    }
    return true;
  }

  return { sample, getDuration, getSampleCount, getSampleAt, clear, exportSession, importSession };
}
