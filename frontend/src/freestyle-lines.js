// Venue freestyle line goals, demonstration flights, live tracking and clean-line replays.
// Uses the shared trick recognizer (freestyle-score.js) and ghost pose math (ghost.js).
import { createFreestyleScorer, TRICK_DEFS } from './freestyle-score.js';
import { appendSample, decimateRun, poseFromState, runDuration, sampleAt } from './ghost.js';
import { canyonAxis } from './venue.js';

const STORAGE_PREFIX = 'fpvsim_freestyle_line_v1:';
const MAX_LINE_SAMPLES = 360;
const FOLLOW_THROUGH_MS = 700;

function quatMul(a, b) {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

function quatAxis(ax, ay, az, angle) {
  const half = angle / 2;
  const s = Math.sin(half);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
}

// Physics frame: +X east, +Y north, +Z up; compass yaw rotates clockwise from +Y toward +X.
export function poseQuat(yawRad, pitchRad = 0, rollRad = 0) {
  const qYaw = quatAxis(0, 0, 1, -yawRad);
  const qPitch = quatAxis(1, 0, 0, pitchRad);
  const qRoll = quatAxis(0, 1, 0, rollRad);
  return quatMul(quatMul(qYaw, qPitch), qRoll);
}

function smooth(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function buildSamples(durationS, stepS, evalAt) {
  const out = [];
  const count = Math.round(durationS / stepS);
  for (let i = 0; i <= count; i++) {
    const t = +(i * stepS).toFixed(4);
    const { x, y, z, yaw, pitch = 0, roll = 0 } = evalAt(t);
    out.push({
      t,
      position: { x, y, z },
      orientation: poseQuat(yaw, pitch, roll),
    });
  }
  return out;
}

// --- Demo trajectory builders (pure math, verified against real venue colliders + scorer) ---

// 1. Bando: drop south through the 8x8 roof opening (2.54, 11.93, z=9.0..9.4) into the clear
//    north-central aisle, accelerate under the y=7 ceiling girder (z=8.5), then pull a clean
//    vertical power loop in the open bay (x=2.54, peaking at z=7.3, bottoming at z=2.5).
function buildBandoDemo() {
  const rx = 2.54;
  return buildSamples(5.6, 0.04, (t) => {
    if (t <= 1.2) {
      // Drop from rooftop approach through the roof opening (2.54, 11.93, 9.2)
      const u = t / 1.2;
      const y = lerp(17.5, 9.5, u);
      const z = lerp(13.5, 4.6, smooth(u));
      const pitch = lerp(-0.35, -0.58, Math.sin(u * Math.PI));
      return { x: rx, y, z, yaw: Math.PI, pitch };
    }
    if (t <= 2.2) {
      // Level out and build forward speed along the clear warehouse aisle
      const u = (t - 1.2) / 1.0;
      const y = lerp(9.5, -1.5, u);
      const z = lerp(4.6, 2.7, smooth(u));
      const pitch = lerp(-0.32, -0.16, u);
      return { x: rx, y, z, yaw: Math.PI, pitch };
    }
    if (t <= 4.6) {
      // Full 360° vertical power loop: pitch back (+X), climb to 7.2 m, invert, exit at 2.6 m
      const u = (t - 2.2) / 2.4;
      const theta = u * Math.PI * 2;
      const y = -1.5 - 3.6 * Math.sin(theta) - 5.2 * u;
      const z = 4.95 - 2.25 * Math.cos(theta);
      const pitch = -0.16 + theta;
      return { x: rx, y, z, yaw: Math.PI, pitch };
    }
    // Smooth follow-through glide along the south aisle
    const u = (t - 4.6) / 1.0;
    return {
      x: rx,
      y: lerp(-6.7, -15.5, u),
      z: lerp(2.7, 3.2, smooth(u)),
      yaw: Math.PI,
      pitch: -0.18,
    };
  });
}

// 2. Canyon: dive north from above the rim past/under the overpass bridge (y=30, deck ~15.6 m)
//    at > 10 m/s descent, pull out cleanly above the ravine floor, then skim low at ~14 m/s.
function buildCanyonDemo() {
  return buildSamples(5.4, 0.04, (t) => {
    let y, z, pitch;
    if (t <= 1.8) {
      // Steep dive down past the canyon bridge (y=14 -> 34, z=24.5 -> 4.4)
      const u = t / 1.8;
      y = lerp(14, 34, u);
      z = lerp(24.5, 4.4, Math.pow(u, 1.15));
      pitch = lerp(-0.45, -0.82, Math.sin(u * Math.PI * 0.7));
    } else if (t <= 2.6) {
      // Pull-out leveling into the ravine wash
      const u = (t - 1.8) / 0.8;
      y = lerp(34, 44, u);
      z = lerp(4.4, 2.35, smooth(u));
      pitch = lerp(-0.62, -0.22, smooth(u));
    } else {
      // Fast low-altitude proximity skim following canyonAxis(y)
      const u = (t - 2.6) / 2.8;
      y = lerp(44, 78, u);
      const approxFloor = y < 56 ? lerp(1.1, 0.5, (y - 44) / 12) : lerp(0.5, 0.9, (y - 56) / 22);
      z = approxFloor + 1.45;
      pitch = -0.24;
    }
    const x = canyonAxis(y);
    const dx = canyonAxis(y + 0.5) - x;
    const yaw = Math.atan2(dx, 0.5);
    const roll = Math.max(-0.45, Math.min(0.45, dx * 0.35));
    return { x, y, z, yaw, pitch, roll };
  });
}

// 3. Island: sweep east over the harbour boathouse and wooden fishing pier (36, 14.5)
//    out over the open cove water, pull a clean power loop, and exit toward the lighthouse.
function buildIslandDemo() {
  return buildSamples(5.6, 0.04, (t) => {
    if (t <= 1.9) {
      // Approach east over boathouse & cove pier (x: 18 -> 41, y: 14.5)
      const u = t / 1.9;
      const x = lerp(18, 41, u);
      const z = lerp(8.5, 4.4, smooth(u));
      return { x, y: 14.5, z, yaw: Math.PI / 2, pitch: -0.22 };
    }
    if (t <= 4.3) {
      // Full 360° vertical power loop over the open cove (x: 41 -> 54, z: 4.4 -> 11.4 -> 4.4)
      const u = (t - 1.9) / 2.4;
      const theta = u * Math.PI * 2;
      const x = 41 + 4.0 * Math.sin(theta) + 8.0 * u;
      const z = 7.9 - 3.5 * Math.cos(theta);
      const pitch = -0.20 + theta;
      return { x, y: 14.5, z, yaw: Math.PI / 2, pitch };
    }
    // Turn slightly south-east toward the headland lighthouse
    const u = (t - 4.3) / 1.3;
    const x = lerp(49, 61, u);
    const y = lerp(14.5, 7.5, smooth(u));
    const z = lerp(4.4, 5.4, smooth(u));
    const yaw = lerp(Math.PI / 2, Math.PI / 2 + 0.55, smooth(u));
    return { x, y, z, yaw, pitch: -0.18, roll: 0.25 * Math.sin(u * Math.PI) };
  });
}

// 4. Alder Valley: dive south over the river crossing bridge (-2.9, 108.4, deck=1.45 m)
//    then pull out into a low-altitude skim following the meandering river channel.
function alderRiverX(y) {
  return 14 * Math.sin(y / 28) + 6 * Math.cos(y / 16);
}

function buildAlderDemo() {
  return buildSamples(5.4, 0.04, (t) => {
    let y, z, pitch;
    if (t <= 1.7) {
      // Dive south over the bridge from y=124 down to y=103
      const u = t / 1.7;
      y = lerp(124, 103, u);
      z = lerp(18.5, 3.3, Math.pow(u, 1.12));
      pitch = lerp(-0.42, -0.78, Math.sin(u * Math.PI * 0.72));
    } else if (t <= 2.5) {
      // Pull out cleanly above the river surface (water at z=0)
      const u = (t - 1.7) / 0.8;
      y = lerp(103, 93, u);
      z = lerp(3.3, 1.65, smooth(u));
      pitch = lerp(-0.55, -0.22, smooth(u));
    } else {
      // Skim low along the river corridor past the wooded bends
      const u = (t - 2.5) / 2.9;
      y = lerp(93, 58, u);
      z = 1.65;
      pitch = -0.24;
    }
    const x = alderRiverX(y);
    const dx = alderRiverX(y - 0.5) - x;
    const yaw = Math.atan2(dx, -0.5);
    const roll = Math.max(-0.4, Math.min(0.4, -dx * 0.35));
    return { x, y, z, yaw, pitch, roll };
  });
}

const BANDO_GAP = { x: 2.541478811763227, y: 11.934342691674829, z: 9.2 };
const CANYON_BRIDGE = { x: canyonAxis(30), y: 30, z: 10.5 };
const ISLAND_PIER = { x: 38.0, y: 14.5, z: 4.5 };
const ALDER_BRIDGE = { x: -2.9, y: 108.36, z: 5.5 };

export const VENUE_LINES = Object.freeze({
  bando: {
    id: 'bando-roof-loop',
    scene: 'bando',
    title: 'Roof Gap to Power Loop',
    short: 'Roof gap → Power loop',
    brief: 'Drop through the marked warehouse roof opening, pull out in the hall and complete a clean Power Loop.',
    start: { x: 2.54, y: 17.5, z: 13.5, yaw_rad: Math.PI },
    feature: {
      id: 'roof_gap',
      label: 'Drop through roof gap',
      center: [BANDO_GAP.x, BANDO_GAP.y, BANDO_GAP.z],
      radius: 4.2,
      check(prev, pos) {
        const inside = Math.abs(pos.x - BANDO_GAP.x) <= 4.2 && Math.abs(pos.y - BANDO_GAP.y) <= 4.2;
        if (!inside) return false;
        const crossed = prev && prev.z > 8.6 && pos.z <= 9.5;
        return crossed || (pos.z >= 4.2 && pos.z <= 9.5);
      },
    },
    requiredTricks: ['power_loop'],
    demo: buildBandoDemo(),
  },
  canyon: {
    id: 'canyon-bridge-dive',
    scene: 'canyon',
    title: 'Bridge Dive to Low Pass',
    short: 'Bridge dive → Low pass',
    brief: 'Plunge past the canyon overpass bridge into a Dive Drop, then hold a fast Proximity Skim down the ravine.',
    start: {
      x: canyonAxis(14),
      y: 14,
      z: 24.5,
      yaw_rad: Math.atan2(canyonAxis(30) - canyonAxis(14), 16),
    },
    feature: {
      id: 'canyon_bridge',
      label: 'Dive past overpass bridge',
      center: [CANYON_BRIDGE.x, CANYON_BRIDGE.y, CANYON_BRIDGE.z],
      radius: 12,
      check(_prev, pos) {
        return pos.y >= 24 && pos.y <= 36 && Math.abs(pos.x - CANYON_BRIDGE.x) <= 13 && pos.z <= 19;
      },
    },
    requiredTricks: ['dive_drop', 'proximity_skim'],
    demo: buildCanyonDemo(),
  },
  island: {
    id: 'island-pier-loop',
    scene: 'island',
    title: 'Cove Pier Power Loop',
    short: 'Cove pier → Power loop',
    brief: 'Sweep east across the fishing pier toward the lighthouse headland and pull a clean Power Loop over the cove.',
    start: { x: 18, y: 14.5, z: 8.5, yaw_rad: Math.PI / 2 },
    feature: {
      id: 'cove_pier',
      label: 'Sweep across cove pier',
      center: [ISLAND_PIER.x, ISLAND_PIER.y, ISLAND_PIER.z],
      radius: 9,
      check(_prev, pos) {
        return Math.hypot(pos.x - ISLAND_PIER.x, pos.y - ISLAND_PIER.y) <= 9.5 && pos.z >= 0.4 && pos.z <= 12;
      },
    },
    requiredTricks: ['power_loop'],
    demo: buildIslandDemo(),
  },
  alder: {
    id: 'alder-river-skim',
    scene: 'alder',
    title: 'River Crossing Dive & Skim',
    short: 'River dive → Bank skim',
    brief: 'Dive over the northern river bridge into a clean Dive Drop, then skim low along the winding riverbanks.',
    start: { x: alderRiverX(124), y: 124, z: 18.5, yaw_rad: Math.PI - 0.12 },
    feature: {
      id: 'alder_bridge',
      label: 'Dive over river bridge',
      center: [ALDER_BRIDGE.x, ALDER_BRIDGE.y, ALDER_BRIDGE.z],
      radius: 11,
      check(_prev, pos) {
        return Math.hypot(pos.x - ALDER_BRIDGE.x, pos.y - ALDER_BRIDGE.y) <= 12 && pos.z >= 1.2 && pos.z <= 14.5;
      },
    },
    requiredTricks: ['dive_drop', 'proximity_skim'],
    demo: buildAlderDemo(),
  },
});

export function lineForVenue(sceneId) {
  return VENUE_LINES[sceneId] ?? VENUE_LINES.island;
}

export function allVenueLines() {
  return Object.values(VENUE_LINES);
}

// --- Local persistence for a pilot's best clean line per venue ---

function storageKey(lineId) {
  return STORAGE_PREFIX + lineId;
}

function validSamples(samples) {
  return Array.isArray(samples) && samples.length >= 2 && samples.every((s, i) =>
    s?.position && s.orientation &&
    [s.t, s.position.x, s.position.y, s.position.z,
      s.orientation.x, s.orientation.y, s.orientation.z, s.orientation.w].every(Number.isFinite) &&
    (!i || s.t >= samples[i - 1].t));
}

export function loadBestLine(lineId, store = globalThis.localStorage) {
  try {
    const raw = store?.getItem?.(storageKey(lineId));
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Number.isFinite(data.score) || !validSamples(data.samples)) return null;
    return {
      score: Math.round(data.score),
      durationMs: Number.isFinite(data.durationMs) ? Math.round(data.durationMs) : Math.round(runDuration(data.samples) * 1000),
      tricks: Array.isArray(data.tricks) ? data.tricks.filter(t => typeof t === 'string') : [],
      droneName: typeof data.droneName === 'string' ? data.droneName : '',
      samples: data.samples,
    };
  } catch {
    return null;
  }
}

export function saveBestLine(lineId, record, store = globalThis.localStorage) {
  if (!record || !validSamples(record.samples)) return false;
  try {
    store?.setItem?.(storageKey(lineId), JSON.stringify({
      score: Math.round(record.score),
      durationMs: Math.round(record.durationMs),
      tricks: record.tricks ?? [],
      droneName: record.droneName || '',
      samples: decimateRun(record.samples, MAX_LINE_SAMPLES),
    }));
    return true;
  } catch {
    return false;
  }
}

// --- Demonstration & Best-Line Replay Playback ---

export class LinePlayback {
  constructor(samples, kind = 'demo', title = '') {
    this.samples = samples;
    this.kind = kind; // 'demo' | 'best'
    this.title = title;
    this.duration = runDuration(samples);
    this.elapsed = 0;
    this.finished = false;
  }

  restart() {
    this.elapsed = 0;
    this.finished = false;
  }

  step(dt) {
    if (!this.samples?.length) return null;
    if (!this.finished && Number.isFinite(dt) && dt > 0) {
      this.elapsed = Math.min(this.duration, this.elapsed + dt);
      if (this.elapsed >= this.duration) this.finished = true;
    }
    const pose = sampleAt(this.samples, this.elapsed);
    const next = sampleAt(this.samples, Math.min(this.duration, this.elapsed + 0.04));
    const prev = sampleAt(this.samples, Math.max(0, this.elapsed - 0.04));
    const span = Math.max(0.001, (next?.t ?? 0) - (prev?.t ?? 0));
    const velocity = pose && next && prev ? {
      x: (next.position.x - prev.position.x) / span,
      y: (next.position.y - prev.position.y) / span,
      z: (next.position.z - prev.position.z) / span,
    } : { x: 0, y: 0, z: 0 };
    return {
      pose,
      velocity,
      elapsed: this.elapsed,
      duration: this.duration,
      progress: this.duration > 0 ? Math.min(1, this.elapsed / this.duration) : 1,
      finished: this.finished,
    };
  }
}

// --- Live Freestyle Line Session (mirrors SectorPractice lifecycle) ---

export class FreestyleLineSession {
  constructor(line, launchThrottle, opts = {}) {
    this.line = line;
    this.launchThrottle = launchThrottle;
    this.store = opts.store;
    this.getDroneName = opts.getDroneName || (() => '');
    this.scorer = createFreestyleScorer({
      groundHeightAt: opts.groundHeightAt,
      nearestObstacleDist: opts.nearestObstacleDist,
    });
    this.best = loadBestLine(line.id, this.store);
    this.attempts = 0;
    this.streak = 0;
    this.stage();
  }

  stage() {
    if (this.started && !this.result) {
      this.attempts++;
      this.streak = 0;
    }
    this.scorer.reset();
    this.holding = true;
    this.started = false;
    this.startMs = null;
    this.completedAtMs = null;
    this.featureHit = false;
    this.tricksHit = new Set();
    this.landedEvents = [];
    this.assisted = false;
    this.prevPos = null;
    this.samples = [];
    this.result = null;
  }

  get objectives() {
    return [
      { id: this.line.feature.id, label: this.line.feature.label, done: this.featureHit },
      ...this.line.requiredTricks.map((type) => ({
        id: type,
        label: TRICK_DEFS[type]?.label || type,
        done: this.tricksHit.has(type),
      })),
    ];
  }

  get allGoalsMet() {
    return this.featureHit && this.line.requiredTricks.every((t) => this.tricksHit.has(t));
  }

  hold(armed, throttle) {
    if (this.holding && armed && throttle >= this.launchThrottle) {
      this.holding = false;
      this.started = true;
    }
    return this.holding;
  }

  update(state, dt, nowMs) {
    if (this.holding || this.result || !state?.position) return [];
    if (this.startMs === null) this.startMs = nowMs;
    if (state.god_mode) this.assisted = true;

    const elapsedS = Math.max(0, (nowMs - this.startMs) / 1000);
    const pose = poseFromState(state, elapsedS);
    if (pose) appendSample(this.samples, pose, 0.02);

    const failed = state.crashed || !state.armed;
    if (failed) {
      this.attempts++;
      this.streak = 0;
      this.result = {
        completed: false,
        clean: false,
        improved: false,
        score: Math.round(this.scorer.getScore()),
        durationMs: Math.round(nowMs - this.startMs),
        tricks: this.landedEvents.map((e) => e.label),
        reason: state.crashed ? 'Crashed' : 'Disarmed',
      };
      return [];
    }

    if (!this.featureHit && this.line.feature.check(this.prevPos, state.position)) {
      this.featureHit = true;
    }
    this.prevPos = { x: state.position.x, y: state.position.y, z: state.position.z };

    const events = this.scorer.update(state, dt, nowMs);
    for (const ev of events) {
      this.landedEvents.push(ev);
      if (this.line.requiredTricks.includes(ev.type)) {
        this.tricksHit.add(ev.type);
      }
    }

    if (this.allGoalsMet && this.completedAtMs === null) {
      this.completedAtMs = nowMs;
    }
    if (this.completedAtMs !== null && nowMs - this.completedAtMs >= FOLLOW_THROUGH_MS) {
      this._finishClean(nowMs);
    }
    return events;
  }

  _finishClean(nowMs) {
    const score = Math.round(this.scorer.getScore());
    const durationMs = Math.round(nowMs - (this.startMs ?? nowMs));
    const clean = !this.assisted && this.samples.length >= 2;
    this.attempts++;
    this.streak = clean ? this.streak + 1 : 0;
    const improved = clean && (!this.best || score > this.best.score);
    const tricks = this.landedEvents.map((e) => e.label);
    if (improved) {
      const record = {
        score,
        durationMs,
        tricks,
        droneName: this.getDroneName(),
        samples: decimateRun(this.samples, MAX_LINE_SAMPLES),
      };
      this.best = record;
      saveBestLine(this.line.id, record, this.store);
    }
    this.result = {
      completed: true,
      clean,
      improved,
      score,
      durationMs,
      tricks,
      reason: this.assisted ? 'God mode · not saved as clean line' : null,
    };
  }
}
