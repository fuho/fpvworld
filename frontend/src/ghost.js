// Ghost replay — "race your own best run".
//
// While you fly, recordSample() captures the active drone's pose (position +
// orientation quaternion + a monotonic timestamp) into a buffer. On demand the
// buffer is played back as a TRANSLUCENT clone drone (renderer.addGhostDrone)
// flying the exact recorded path alongside your live craft, so you can chase a
// previous attempt.
//
// The record/sample/interpolation core is pure and side-effect free (no DOM,
// no localStorage, no three.js) so it unit-tests cleanly; the GhostController
// class at the bottom is the thin stateful shell the game loop drives. Poses
// are kept in the physics body frame exactly as the sim reports them, so the
// renderer applies the same frame mapping it uses for the live drone — ghost
// and live always agree.
//
// P8: exportRunBlob / importRivalBlob — compact share/import for rival ghost
// battles. A blob is { v: 2, courseId, dur, samples } (~600 decimated samples),
// base64-encoded for clipboard/file. RivalGhostController drives the magenta
// rival ghost in its own rendering slot (renderer.addRivalGhost) so it never
// touches the PB self-ghost slot that P12 reads.

import { flashBanner } from './status-banner.js';

// Base storage key. Per-course storage uses `ghost_runs_v2:<courseName>`.
// v1 used a single global key (wrong — ghosts bled across courses). v2 keys
// by course name so each course has its own best/last run.
const STORAGE_KEY_V2_PREFIX = 'ghost_runs_v2:';
// Legacy key — left here only for migration: on first v2 load we move any
// existing v1 data under the special sentinel key "default" and delete v1.
const STORAGE_KEY_V1 = 'ghost_runs_v1';

// Max samples persisted into a leaderboard ghost entry (localStorage budget).
// At 50 Hz a 60-second lap = 3000 samples; we cap + decimate to 600 so each
// ghost entry stays under ~100 KB (600 × ~160 bytes serialized).
export const LEADERBOARD_GHOST_MAX_SAMPLES = 600;
// Cap recording length so a forgotten recorder can't grow unbounded. At ~50 Hz
// (see SAMPLE_MIN_DT) this is ~10 minutes of flight.
const MAX_SAMPLES = 30000;
// Don't store a sample more often than this — the loop runs far faster than we
// need for smooth playback, and interpolation fills the gaps. 20 ms = 50 Hz.
const SAMPLE_MIN_DT = 0.02;

// ---------------------------------------------------------------------------
// Pure core
// ---------------------------------------------------------------------------

// Pull a compact, plain-object pose out of a sim drone-state. Returns null if
// the state lacks the fields we need (e.g. before the first physics step), so
// callers can simply skip it. `time` is the caller's monotonic clock (seconds).
export function poseFromState(state, time) {
  if (!state || !state.position || !state.orientation) return null;
  const p = state.position;
  const o = state.orientation;
  return {
    t: time,
    position: { x: p.x, y: p.y, z: p.z },
    orientation: { x: o.x, y: o.y, z: o.z, w: o.w },
  };
}

// Append `pose` to `samples` if enough time has elapsed since the last one.
// Returns true if it was stored. Decoupling the rate-limit keeps the loop from
// flooding the buffer regardless of frame rate. The buffer's timestamps are
// rebased so the first sample sits at t = 0 (a run is relative time).
export function appendSample(samples, pose, minDt = SAMPLE_MIN_DT, maxSamples = MAX_SAMPLES) {
  if (!pose) return false;
  if (samples.length >= maxSamples) return false;
  if (samples.length === 0) {
    samples.push({ ...pose, t: 0 });
    return true;
  }
  // Rebase against the run start (sample 0 is always t = 0).
  // Guard: if _t0 is absent (plain array, sliced buffer, deserialized ghost)
  // treat the origin as 0 so the rate-limiter still fires correctly.
  const t0 = typeof samples._t0 === 'number' ? samples._t0 : 0;
  const base = pose.t - t0;
  const last = samples[samples.length - 1];
  if (base - last.t < minDt) return false;
  samples.push({ ...pose, t: base });
  return true;
}

// Create a fresh recording buffer. We stash the wall-clock start on the array
// itself (_t0) so appendSample can rebase without a separate state object.
export function newBuffer(startTime) {
  const buf = [];
  buf._t0 = startTime;
  return buf;
}

// Total duration of a run in seconds (0 for empty / single-sample runs).
export function runDuration(samples) {
  if (!samples || samples.length === 0) return 0;
  return samples[samples.length - 1].t;
}

// Spherical-linear interpolation between two unit quaternions. Plain math so
// the core stays free of three.js. Handles the double-cover (negates b if the
// dot is negative) and falls back to NLERP for nearly-parallel quats.
export function slerp(a, b, t) {
  let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (dot > 0.9995) {
    // Near-parallel: linear blend + normalize avoids a divide-by-~0.
    return normalizeQuat({
      x: a.x + (bx - a.x) * t,
      y: a.y + (by - a.y) * t,
      z: a.z + (bz - a.z) * t,
      w: a.w + (bw - a.w) * t,
    });
  }
  const theta0 = Math.acos(dot);
  const theta = theta0 * t;
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.sin(theta0 - theta) / sinTheta0;
  const s1 = Math.sin(theta) / sinTheta0;
  return {
    x: a.x * s0 + bx * s1,
    y: a.y * s0 + by * s1,
    z: a.z * s0 + bz * s1,
    w: a.w * s0 + bw * s1,
  };
}

function normalizeQuat(q) {
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

function lerp(a, b, t) { return a + (b - a) * t; }

// Index of the last sample whose timestamp is <= `t` (binary search; samples
// are sorted by construction). Returns -1 if `t` precedes the first sample.
export function findSampleIndex(samples, t) {
  let lo = 0, hi = samples.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans;
}

// Pose of a run at relative time `t` (seconds), interpolated by timestamp for
// smooth playback regardless of the recorded sample spacing. Clamps to the
// endpoints outside the recorded span; returns null for an empty run.
export function sampleAt(samples, t) {
  if (!samples || samples.length === 0) return null;
  if (t <= samples[0].t) return clonePose(samples[0]);
  const last = samples[samples.length - 1];
  if (t >= last.t) return clonePose(last);

  const i = findSampleIndex(samples, t);
  const a = samples[i];
  const b = samples[i + 1];
  const span = b.t - a.t;
  const f = span > 0 ? (t - a.t) / span : 0;
  return {
    t,
    position: {
      x: lerp(a.position.x, b.position.x, f),
      y: lerp(a.position.y, b.position.y, f),
      z: lerp(a.position.z, b.position.z, f),
    },
    orientation: slerp(a.orientation, b.orientation, f),
  };
}

function clonePose(s) {
  return {
    t: s.t,
    position: { x: s.position.x, y: s.position.y, z: s.position.z },
    orientation: { x: s.orientation.x, y: s.orientation.y, z: s.orientation.z, w: s.orientation.w },
  };
}

// A run "scores" by how long it lasted *and* how far it travelled — a longer,
// further flight beats a short hop. We use path length as the headline metric
// so a tighter, faster line over the same course wins. Pure: no I/O.
export function runDistance(samples) {
  if (!samples || samples.length < 2) return 0;
  let d = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1].position;
    const b = samples[i].position;
    d += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return d;
}

// Is `candidate` a better run than `best`? A run with no incumbent always wins.
// "Better" = longer travelled distance (the pilot flew further/cleaner before
// crashing or stopping). Ties break on duration.
export function isBetterRun(candidate, best) {
  if (!candidate || candidate.length < 2) return false;
  if (!best || best.length < 2) return true;
  const dc = runDistance(candidate);
  const db = runDistance(best);
  if (Math.abs(dc - db) > 1e-6) return dc > db;
  return runDuration(candidate) > runDuration(best);
}

// ---------------------------------------------------------------------------
// Persistence (last + best run) — separated so it stays trivially mockable.
// ---------------------------------------------------------------------------

// Serialize a run for storage. Stored as the raw sample array plus a tiny
// header; small enough to keep in localStorage even for long flights.
export function serializeRun(samples, droneName) {
  return JSON.stringify({
    v: 1,
    droneName: droneName || '',
    duration: runDuration(samples),
    distance: runDistance(samples),
    samples,
  });
}

export function deserializeRun(raw) {
  try {
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.samples)) return null;
    return data;
  } catch {
    return null;
  }
}

// Decimate a samples array down to at most `maxSamples` by uniformly dropping
// every Nth sample. First and last samples are always kept. Pure; returns a
// new array (original is unchanged).
export function decimateRun(samples, maxSamples = LEADERBOARD_GHOST_MAX_SAMPLES) {
  if (!samples || samples.length <= maxSamples) return samples ? samples.slice() : [];
  const out = [];
  const step = (samples.length - 1) / (maxSamples - 1);
  for (let i = 0; i < maxSamples; i++) {
    const idx = Math.round(i * step);
    out.push(samples[idx]);
  }
  // Guarantee both endpoints are exact (rounding may have missed them).
  out[0] = samples[0];
  out[out.length - 1] = samples[samples.length - 1];
  return out;
}

// Build the per-course v2 storage key.
function _v2Key(courseName) {
  return STORAGE_KEY_V2_PREFIX + (courseName || 'default');
}

// Migrate a v1 entry (global, no course) into v2 under key "default" once,
// then delete the v1 key so it only happens once per browser session.
function _migrateV1IfNeeded(storage) {
  try {
    if (!storage) return;
    const v1 = storage.getItem(STORAGE_KEY_V1);
    if (!v1) return;
    const defaultKey = _v2Key('default');
    // Only migrate if v2 "default" doesn't already exist (don't overwrite).
    if (!storage.getItem(defaultKey)) {
      storage.setItem(defaultKey, v1);
    }
    storage.removeItem(STORAGE_KEY_V1);
  } catch {
    // Ignore migration errors — v1 data is cosmetic, not safety-critical.
  }
}

/**
 * Load ghost runs for a specific course from per-course v2 storage.
 *
 * @param {string} courseName  The course whose ghost to load ('default' for free-flight).
 * @param {Storage} [storage]  Injectable for testing.
 */
export function loadRuns(courseName = 'default', storage = globalThis.localStorage) {
  _migrateV1IfNeeded(storage);
  try {
    const raw = storage && storage.getItem(_v2Key(courseName));
    if (!raw) return { last: null, best: null };
    const data = JSON.parse(raw);
    return {
      last: data.last && Array.isArray(data.last.samples) ? data.last : null,
      best: data.best && Array.isArray(data.best.samples) ? data.best : null,
    };
  } catch {
    return { last: null, best: null };
  }
}

/**
 * Persist ghost runs for a specific course.
 *
 * @param {string} courseName  The course to key these runs under.
 * @param {object} runs        { last, best } run objects.
 * @param {Storage} [storage]  Injectable for testing.
 */
export function saveRuns(courseName = 'default', runs, storage = globalThis.localStorage) {
  try {
    storage.setItem(_v2Key(courseName), JSON.stringify(runs));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// GhostController — stateful shell the game loop drives.
// ---------------------------------------------------------------------------
//
// Lifecycle the loop calls:
//   onActiveState(state, now)  every frame: feeds the recorder + advances
//                              playback, driving the renderer ghost.
//   toggleRecording()          start/stop capturing the live drone.
//   togglePlayback()           show/hide + (re)start the ghost replay.
//
// `deps` injects the renderer-facing side effects so the controller itself is
// thin: { renderer, getActiveDroneId, getDroneName }.

export class GhostController {
  constructor(deps) {
    this.now = deps.now ?? (() => performance.now());
    this.deps = deps;
    this.recording = false;
    this.playing = false;
    this.buffer = null;          // active recording buffer
    this.playStartMs = 0;        // flight clock when playback began
    this.racing = false;         // official ghosts play once, manual replays loop
    this._courseName = 'default';
    this.lastSavedRuns = loadRuns(this._courseName); // { last, best }
  }

  /**
   * Switch the active course. Immediately reloads ghost runs for the new
   * course from storage so recordings and playback are always course-local.
   */
  setCourseName(name) {
    const next = name || 'default';
    if (next === this._courseName) return;
    this._courseName = next;
    this.lastSavedRuns = loadRuns(this._courseName);
    // Stop any in-progress playback so the wrong-course ghost isn't shown.
    if (this.playing) this._stopPlayback();
  }

  /** Current course name (read-only). */
  get courseName() { return this._courseName; }

  // Best-run samples, or null. Exposed for the HUD / debugging.
  bestRun() {
    return this.lastSavedRuns.best ? this.lastSavedRuns.best.samples : null;
  }
  lastRun() {
    return this.lastSavedRuns.last ? this.lastSavedRuns.last.samples : null;
  }

  toggleRecording() {
    if (this.recording) {
      this._stopRecording();
    } else {
      this.buffer = newBuffer(this.now() / 1000);
      this.recording = true;
      flashBanner('ghost', 'Ghost: recording run…');
    }
  }

  _stopRecording() {
    this.recording = false;
    const samples = this.buffer || [];
    this.buffer = null;
    if (samples.length < 2) {
      flashBanner('ghost', 'Ghost: run too short to save');
      return;
    }
    const name = this.deps.getDroneName ? this.deps.getDroneName() : '';
    const run = { droneName: name, duration: runDuration(samples), distance: runDistance(samples), samples };
    const prevBest = this.bestRun();
    this.lastSavedRuns.last = run;
    if (isBetterRun(samples, prevBest)) {
      this.lastSavedRuns.best = run;
      flashBanner('ghost', `Ghost: new best! ${runDistance(samples).toFixed(0)} m`);
    } else {
      flashBanner('ghost', `Ghost: run saved (${runDuration(samples).toFixed(1)} s)`);
    }
    saveRuns(this._courseName, this.lastSavedRuns);
  }

  /**
   * Load and immediately start playing a specific set of ghost samples (e.g.
   * from a leaderboard entry). Stops any current playback first, then spawns
   * the translucent drone and begins replaying `samples`.
   *
   * @param {Array} samples  Array of pose objects ({t, position, orientation}).
   * @returns {boolean}      True if playback started successfully.
   */
  loadGhost(samples) {
    if (!samples || samples.length < 2) {
      flashBanner('ghost', 'Ghost: no replay data in this entry');
      return false;
    }
    if (this.playing) this._stopPlayback();
    this.playRun = samples;
    const srcId = this.deps.getActiveDroneId();
    const ok = this.deps.renderer.addGhostDrone(srcId);
    if (!ok) {
      flashBanner('ghost', 'Ghost: could not spawn (no active drone)');
      return false;
    }
    this.playing = true;
    this.playStartMs = this.now();
    flashBanner('ghost', `Ghost: racing leaderboard entry (${runDuration(samples).toFixed(1)} s)`);
    return true;
  }

  // Toggle the translucent replay. Plays the BEST run if there is one, else the
  // last run. Restarting playback re-spawns the ghost from the current active
  // drone so it always matches the craft you're flying now.
  togglePlayback() {
    if (this.playing) {
      this._stopPlayback();
      return;
    }
    const run = this.bestRun() || this.lastRun();
    if (!run || run.length < 2) {
      flashBanner('ghost', 'Ghost: no saved run yet (record one first)');
      return;
    }
    this.playRun = run;
    const srcId = this.deps.getActiveDroneId();
    const ok = this.deps.renderer.addGhostDrone(srcId);
    if (!ok) {
      flashBanner('ghost', 'Ghost: could not spawn (no active drone)');
      return;
    }
    this.playing = true;
    this.playStartMs = this.now();
    flashBanner('ghost', `Ghost: racing your best (${runDuration(run).toFixed(1)} s)`);
  }

  /**
   * Automatically start racing the saved PB ghost for the current course when a
   * race begins (no-op if no real-stick PB ghost is saved yet).
   */
  startBestIfAvailable() {
    const run = this.bestRun();
    if (!run || run.length < 2) return false;
    if (this.playing) this._stopPlayback();
    this.playRun = run;
    const srcId = this.deps.getActiveDroneId();
    if (!this.deps.renderer.addGhostDrone(srcId)) return false;
    this.playing = true;
    this.playStartMs = this.now();
    flashBanner('ghost', `Ghost: racing your PB (${runDuration(run).toFixed(1)} s)`);
    return true;
  }

  // Start on the scoring frame, including a retry on the same course.
  startRace(samples, startMs, nowMs = startMs) {
    this.stopRace();
    if (!Array.isArray(samples) || samples.length < 2 || !(runDuration(samples) > 0)) return false;
    const valid = samples.every(s => s?.position && s.orientation &&
      [s.t, s.position.x, s.position.y, s.position.z, s.orientation.x, s.orientation.y,
        s.orientation.z, s.orientation.w].every(Number.isFinite));
    if (!valid) return false;
    if (this.playing) this._stopPlayback(true);
    if (!this.deps.renderer.addGhostDrone(this.deps.getActiveDroneId())) return false;
    this.playing = this.racing = true;
    this.playRun = samples;
    this.playStartMs = startMs;
    this.deps.renderer.updateGhostPose(sampleAt(samples, (nowMs - startMs) / 1000));
    return true;
  }

  stopRace() {
    if (this.racing) this._stopPlayback(true);
  }

  _stopPlayback(quiet = false) {
    this.racing = false;
    this.playing = false;
    this.playRun = null;
    this.deps.renderer.removeGhostDrone();
    if (!quiet) flashBanner('ghost', 'Ghost: playback off');
  }

  // Driven every frame with the active drone's state. `now` is the flight clock in ms.
  onActiveState(state, now) {
    if (this.recording && this.buffer) {
      const pose = poseFromState(state, now / 1000);
      appendSample(this.buffer, pose);
    }

    if (this.playing && this.playRun) {
      const dur = runDuration(this.playRun);
      let t = (now - this.playStartMs) / 1000;
      if (this.racing && t >= dur) {
        this.stopRace();
        return;
      }
      if (dur > 0) t %= dur; // loop the replay so the ghost laps the course
      const pose = sampleAt(this.playRun, t);
      this.deps.renderer.updateGhostPose(pose);
    }
  }
}

// ---------------------------------------------------------------------------
// P8 — Share/import rival ghost blobs
// ---------------------------------------------------------------------------
//
// Blob format (v2):
//   { v: 2, courseId: string, dur: number, samples: Array<{t,px,py,pz,ox,oy,oz,ow}> }
//
// Samples are compacted from the full pose format ({t, position:{x,y,z},
// orientation:{x,y,z,w}}) into flat numeric fields (px/py/pz/ox/oy/oz/ow) to
// reduce the base64 payload size. ~600 decimated samples → ~90 KB base64.
// The blob is base64-encoded so it's safe to paste into a URL, clipboard or
// a JSON file without escaping.
//
// Validation rules (importRivalBlob checks all):
//   - Must be a valid base64 string that decodes to JSON
//   - v === 2
//   - courseId is a non-empty string
//   - samples is an array with at least 2 entries
//   - each sample has t (number), px/py/pz (numbers), ox/oy/oz/ow (numbers)
//   - courseId must match the expected value (when caller supplies one)
//
// PURE: no DOM, no localStorage, no three.js — vitest-safe.

/** Convert a compact sample object back to the full pose format. */
function _sampleToCompact(s) {
  return {
    t: s.t,
    px: s.position.x, py: s.position.y, pz: s.position.z,
    ox: s.orientation.x, oy: s.orientation.y, oz: s.orientation.z, ow: s.orientation.w,
  };
}

/** Expand a compact sample back to the full pose format used by sampleAt(). */
function _compactToPose(c) {
  return {
    t: c.t,
    position: { x: c.px, y: c.py, z: c.pz },
    orientation: { x: c.ox, y: c.oy, z: c.oz, w: c.ow },
  };
}

/**
 * Export a run blob from a recorded samples array.
 *
 * @param {Array}  samples   — raw sample array (from a recording or bestRun())
 * @param {string} courseId  — course identifier (ghost.courseName or course picker id)
 * @returns {string|null}    — base64-encoded blob string, or null if samples is too short
 */
export function exportRunBlob(samples, courseId) {
  if (!samples || samples.length < 2 || !courseId) return null;
  const decimated = decimateRun(samples, LEADERBOARD_GHOST_MAX_SAMPLES);
  const compact = decimated.map(_sampleToCompact);
  const payload = {
    v: 2,
    courseId: String(courseId),
    dur: runDuration(decimated),
    samples: compact,
  };
  try {
    return btoa(JSON.stringify(payload));
  } catch {
    return null;
  }
}

/**
 * Import a rival run blob. Validates the blob format and optionally checks
 * that it belongs to the expected course.
 *
 * @param {string}  blobStr         — base64 blob string (from exportRunBlob)
 * @param {string} [expectedCourse] — if provided, blob must match this courseId
 * @returns {{ samples: Array, courseId: string, dur: number }|null}
 *          Expanded run object, or null if validation fails.
 */
export function importRivalBlob(blobStr, expectedCourse) {
  if (typeof blobStr !== 'string' || blobStr.length === 0) return null;
  let payload;
  try {
    payload = JSON.parse(atob(blobStr));
  } catch {
    return null;
  }
  // Structural validation
  if (!payload || payload.v !== 2) return null;
  if (typeof payload.courseId !== 'string' || payload.courseId.length === 0) return null;
  if (!Array.isArray(payload.samples) || payload.samples.length < 2) return null;
  // Sample field validation (check first + last; full scan is expensive)
  for (const s of [payload.samples[0], payload.samples[payload.samples.length - 1]]) {
    if (
      typeof s.t !== 'number' ||
      typeof s.px !== 'number' || typeof s.py !== 'number' || typeof s.pz !== 'number' ||
      typeof s.ox !== 'number' || typeof s.oy !== 'number' || typeof s.oz !== 'number' || typeof s.ow !== 'number'
    ) return null;
  }
  // Course match guard
  if (expectedCourse !== undefined && payload.courseId !== expectedCourse) return null;

  const samples = payload.samples.map(_compactToPose);
  return { samples, courseId: payload.courseId, dur: payload.dur };
}

// ---------------------------------------------------------------------------
// RivalGhostController — P8 rival ghost driving shell
// ---------------------------------------------------------------------------
//
// Mirrors GhostController's lifecycle but uses the renderer's RIVAL ghost slot
// (renderer.addRivalGhost / removeRivalGhost / updateRivalPose) so the rival
// ghost never clobbers the PB self-ghost slot that P12 reads.
//
// Usage:
//   const rival = new RivalGhostController({ renderer, getActiveDroneId });
//   rival.loadRival(blob, courseId);  // import + spawn the magenta ghost
//   rival.stop();                     // remove the rival ghost
//   rival.onFrame(now);               // called each frame (drives the pose)
//   rival.playRun                     // the expanded samples (for gap HUD)
//   rival.playing                     // boolean — whether the rival is active

export class RivalGhostController {
  constructor(deps) {
    this.now = deps.now ?? (() => performance.now());
    this.deps = deps;       // { renderer, getActiveDroneId }
    this.playing = false;
    this.playRun = null;    // expanded sample array (pose format)
    this.playStartMs = 0;
    this._courseId = null;
  }

  /** The courseId the rival is loaded for (or null). */
  get courseId() { return this._courseId; }

  /**
   * Load a rival blob and start the magenta ghost.
   *
   * @param {string}  blobStr        — base64 blob from exportRunBlob
   * @param {string} [expectedCourse]— if provided, rejects blobs for other courses
   * @returns {boolean} true if the rival was loaded and spawned successfully
   */
  loadRival(blobStr, expectedCourse) {
    const result = importRivalBlob(blobStr, expectedCourse);
    if (!result) {
      flashBanner('rival-ghost', 'Rival: invalid or wrong-course ghost blob');
      return false;
    }
    this.stop();
    const srcId = this.deps.getActiveDroneId();
    const ok = this.deps.renderer.addRivalGhost(srcId);
    if (!ok) {
      flashBanner('rival-ghost', 'Rival: could not spawn (no active drone)');
      return false;
    }
    this.playRun = result.samples;
    this._courseId = result.courseId;
    this.playing = true;
    this.playStartMs = this.now();
    flashBanner('rival-ghost', `Rival ghost loaded (${result.dur.toFixed(1)} s on ${result.courseId})`);
    return true;
  }

  /** Stop and remove the rival ghost. */
  stop() {
    if (!this.playing) return;
    this.playing = false;
    this.playRun = null;
    this._courseId = null;
    this.deps.renderer.removeRivalGhost();
    flashBanner('rival-ghost', 'Rival ghost removed');
  }

  /** Toggle: if playing → stop; otherwise no-op (caller must call loadRival). */
  toggleStop() {
    if (this.playing) this.stop();
  }

  /** Drive the rival ghost pose each frame. `now` is the flight clock in ms. */
  onFrame(now) {
    if (!this.playing || !this.playRun) return;
    const dur = runDuration(this.playRun);
    let t = (now - this.playStartMs) / 1000;
    if (dur > 0) t %= dur; // loop the rival ghost
    const pose = sampleAt(this.playRun, t);
    this.deps.renderer.updateRivalPose(pose);
  }
}
