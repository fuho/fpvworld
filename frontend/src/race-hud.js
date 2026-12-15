// Race HUD: a small DOM readout (current / last / best lap + next gate). It
// builds its own element under #ui-overlay so the H-key clean-feed toggle hides
// it like every other panel, and updates on a ~15 Hz throttle the same way
// ui.js / telemetry-chart.js do. All timing logic lives in race.js; this only
// renders a snapshot and flashes a banner when a lap completes.

import { keyLabel } from './keyboard-bindings.js';
import { formatLapTime } from './race.js';
import { formatSplitDelta } from './race-modes.js';
import { flashBanner } from './status-banner.js';
import { registerWindow } from './window-chrome.js';
import { getHudColors } from './hud-colors.js';

let el = null;
let lastUpdateMs = 0;

// --- countdown overlay state ---
let countdownEl = null;

// --- prominent progress badge (top-center) + off-screen next-gate chevron ---
let progressEl = null;
let chevronEl = null;

// --- mode label state ---
let raceModeLabel = '';

/// Escape a string for safe interpolation into innerHTML.
/// Replaces &, <, >, and " with their HTML entities.
function _escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- sector HUD state ---
let lastSectorUpdateMs = 0;

// Stable sub-element references inside #race-hud. Populated by ensureHudRows()
// so that updateRaceHud can update individual rows without rebuilding innerHTML
// (which would destroy + recreate #race-hud-sectors, wiping sector content
// written by the last updateSectorHud call and leaving it blank until the next
// 66 ms tick fires).
let hudRowMode       = null;
let hudRowGate       = null;
let hudRowCur        = null;
let hudRowLast       = null;
let hudRowBest       = null;
let hudRowPenalty    = null;
let hudRowSectors    = null;
let hudRowCoach      = null;  // "vs OPTIMAL" delta row (racing-line coach)
let lastCoachUpdateMs = 0;
// --- P12 ghost-delta HUD state ---
let hudRowGhostDelta    = null;  // live +/- gap vs the active ghost
let lastGhostDeltaUpdateMs = 0;
// --- P8 rival-gap HUD state ---
let hudRowRivalGap      = null;  // live +/- gap vs the imported rival ghost
let lastRivalGapUpdateMs = 0;

function ensureEl() {
  if (el) return el;
  el = document.getElementById('race-hud');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'race-hud';
  // Sit under the top-left telemetry block; styling inline so no index.html
  // edit is needed (matches telemetry-chart.js building its own container).
  el.style.cssText = [
    'position:absolute',
    'top:170px',
    'left:10px',
    'color:#d8f6fc',
    'font:13px ui-monospace, monospace',
    'line-height:1.5',
    'text-shadow:1px 1px 2px rgba(0,0,0,0.8)',
    'pointer-events:none',
  ].join(';');
  const overlay = document.getElementById('ui-overlay');
  if (overlay) overlay.appendChild(el);
  else document.body.appendChild(el);
  registerWindow(el, {
    id: 'race-hud', title: 'Race', startOpen: false, defaultBg: 'solid',
    defaultPos: { left: 16, top: 106 }, defaultSize: { width: 235 },
  });
  return el;
}

/** Build the stable row elements inside #race-hud on first use, so subsequent
 *  updateRaceHud calls can mutate individual rows rather than rebuilding
 *  innerHTML (which would destroy and recreate #race-hud-sectors on every tick,
 *  wiping the sector content that updateSectorHud just wrote). */
function ensureHudRows(node) {
  if (hudRowSectors) return; // already initialised

  function makeRow(id) {
    let row = id ? document.getElementById(id) : null;
    if (!row) {
      row = document.createElement('div');
      if (id) row.id = id;
      node.appendChild(row);
    }
    return row;
  }

  hudRowMode       = makeRow('race-hud-mode');
  hudRowGate       = makeRow('race-hud-gate');
  hudRowCur        = makeRow('race-hud-cur');
  hudRowLast       = makeRow('race-hud-last');
  hudRowBest       = makeRow('race-hud-best');
  hudRowPenalty    = makeRow('race-hud-penalty');
  hudRowCoach      = makeRow('race-hud-coach');
  // P12: ghost-delta row sits BELOW the coach row, ABOVE sectors, so the pilot
  // sees "OPT: ... vs optimal" then "GHOST: +/-..." as a distinct second line.
  hudRowGhostDelta = makeRow('race-hud-ghost-delta');
  // P8: rival-gap row sits BELOW the P12 ghost-delta row — distinct row/ID so
  // it never overlaps or clobbers the P12 GHOST row.
  hudRowRivalGap   = makeRow('race-hud-rival-gap');
  hudRowSectors    = makeRow('race-hud-sectors');
}

function ensureCountdownEl() {
  if (countdownEl) return countdownEl;
  countdownEl = document.getElementById('race-countdown');
  if (countdownEl) return countdownEl;
  countdownEl = document.createElement('div');
  countdownEl.id = 'race-countdown';
  countdownEl.style.cssText = [
    'position:fixed',
    'bottom:clamp(72px,15vh,155px)',
    'left:50%',
    'transform:translateX(-50%)',
    'width:max-content',
    'max-width:calc(100vw - 56px)',
    'padding:13px 22px',
    'border-radius:14px',
    'border:1px solid rgba(183,225,249,.24)',
    'background:rgba(10,18,30,.92)',
    'box-shadow:0 6px 26px #0004',
    'color:#ffffff',
    'font-family:system-ui,sans-serif',
    'font-weight:bold',
    'text-align:center',
    'text-shadow:2px 2px 6px rgba(0,0,0,0.9)',
    'z-index:500',
    'pointer-events:none',
  ].join(';');
  document.body.appendChild(countdownEl);
  return countdownEl;
}

/// Prominent "GATE n / N" progress badge, fixed to top-center. The small
/// #race-hud panel already carries this text, but playtesters didn't notice it;
/// this large, centered badge makes the count and current target obvious. Lives
/// outside #ui-overlay's draggable window so it sits where the eye expects it,
/// and hides itself when no race is running.
function ensureProgressEl() {
  if (progressEl) return progressEl;
  progressEl = document.getElementById('race-progress');
  if (progressEl) return progressEl;
  progressEl = document.createElement('div');
  progressEl.id = 'race-progress';
  progressEl.style.cssText = [
    'position:fixed',
    'top:72px',
    'left:50%',
    'transform:translateX(-50%)',
    'color:#ffffff',
    'font:650 14px system-ui, sans-serif',
    'letter-spacing:0.06em',
    'text-align:center',
    'padding:4px 14px',
    'border-radius:6px',
    'background:rgba(10,18,30,0.91)',
    'text-shadow:1px 1px 3px rgba(0,0,0,0.9)',
    'z-index:480',
    'pointer-events:none',
    'display:none',
  ].join(';');
  document.body.appendChild(progressEl);
  return progressEl;
}

/// Off-screen next-gate direction chevron. A single triangle that parks against
/// the viewport edge and rotates to point toward the next gate whenever that
/// gate is off-screen (or behind the pilot). Hidden when the gate is on-screen
/// (the in-world highlight ring is guidance enough then) or no race is running.
function ensureChevronEl() {
  if (chevronEl) return chevronEl;
  chevronEl = document.getElementById('race-gate-chevron');
  if (chevronEl) return chevronEl;
  chevronEl = document.createElement('div');
  chevronEl.id = 'race-gate-chevron';
  // A right-pointing triangle via CSS borders; rotated by angleRad each update.
  chevronEl.style.cssText = [
    'position:fixed',
    'width:0',
    'height:0',
    'border-top:14px solid transparent',
    'border-bottom:14px solid transparent',
    'border-left:24px solid #33ffff',
    'filter:drop-shadow(0 0 3px rgba(0,0,0,0.9))',
    'z-index:485',
    'pointer-events:none',
    'display:none',
    // transform-origin centered so rotation pivots about the triangle's middle.
    'transform-origin:8px 14px',
  ].join(';');
  document.body.appendChild(chevronEl);
  return chevronEl;
}

// Create + register the race window at startup so the menu can toggle it even
// before the first lap update populates it.
export function initRaceHud() { ensureEl(); }

/// Reset per-race throttle timestamps so the first update of a new race renders
/// immediately rather than being silently skipped if the previous race's last
/// HUD tick happened within the throttle window.
/// Called by main.js _armRace() on every new race start.
export function resetRaceHud() {
  lastUpdateMs = 0;
  lastSectorUpdateMs = 0;
  lastCoachUpdateMs = 0;
  lastGhostDeltaUpdateMs = 0;
  lastRivalGapUpdateMs = 0;
  if (hudRowCoach) hudRowCoach.style.display = 'none';
  if (hudRowGhostDelta) hudRowGhostDelta.style.display = 'none';
  if (hudRowRivalGap) hudRowRivalGap.style.display = 'none';
}

/// Hide the prominent progress badge and the next-gate chevron (e.g. when a
/// race ends or the clean-feed/HUD is toggled off). Idempotent.
export function hideRaceGuidance() {
  if (progressEl) progressEl.style.display = 'none';
  if (chevronEl) chevronEl.style.display = 'none';
}

/// Announce a completed lap once (called by main.js when update() reports one).
export function flashLap(lapMs, isBest) {
  const t = formatLapTime(lapMs);
  flashBanner('race-lap', isBest ? `New best lap! ${t}` : `Lap ${t}`);
}

/// Render a RaceTracker.snapshot(). Throttled to ~15 Hz; the live lap clock
/// still reads smoothly at that cadence.
/// @param {object} [opts]
///   opts.timePenaltyMs {number} — accrued +5s missed-gate penalty (ms); shown
///   in the HUD when nonzero so the pilot knows their penalty total.
///   opts.chevron {object|null} — renderer.projectGateToScreen() result for the
///   NEXT gate ({ onScreen, edgeX, edgeY, angleRad }); drives the off-screen
///   direction chevron. Omit/null to leave the chevron hidden.
///   opts.totalLaps {number} — race lap target (for the progress badge); omit
///   for time-trial / open practice where there's no fixed lap count.
///   opts.guidanceOn {boolean} — whether course gate-guidance is enabled (the
///   courseViz overlay). When false the prominent badge + chevron stay hidden so
///   the always-on world time-trial track doesn't clutter free flight.
export function updateRaceHud(snap, nowMs, opts) {
  if (!snap || snap.gateCount === 0) return;
  if (nowMs - lastUpdateMs < 66) return;
  lastUpdateMs = nowMs;

  const node = ensureEl();
  // Build stable sub-rows once (does not touch innerHTML of `node` after the
  // first call, so #race-hud-sectors is never destroyed between ticks).
  ensureHudRows(node);

  const cur = formatLapTime(snap.currentMs);
  const last = snap.lastLapMs !== null ? formatLapTime(snap.lastLapMs) : '--:--';
  const best = snap.bestLapMs !== null ? formatLapTime(snap.bestLapMs) : '--:--';

  const { COLOR_WARN } = getHudColors();

  // Mode name row (shown when a mode is active).
  if (raceModeLabel) {
    hudRowMode.style.cssText = 'color:#ffffff;font-weight:bold;letter-spacing:0.08em';
    hudRowMode.textContent = opts?.practiceReason ? `PRACTICE · ${opts.practiceReason}` : raceModeLabel.toUpperCase();
    hudRowMode.style.display = '';
  } else {
    hudRowMode.style.display = 'none';
  }

  // Gate status row — show how to start if not yet running, or next gate if running.
  hudRowGate.style.display = opts?.guidanceOn ? 'none' : '';
  if (!snap.running) {
    hudRowGate.innerHTML = `<span style="color:${COLOR_WARN}">RACE — </span><span style="color:#ffcc00">fly through gate 1 to start</span>`;
  } else {
    hudRowGate.innerHTML = `<span style="color:${COLOR_WARN}">RACE — next gate: </span><span style="color:#00e0ff">${snap.nextGate + 1} of ${snap.gateCount}</span>`;
  }

  hudRowCur.textContent  = `CUR : ${cur}`;
  hudRowLast.textContent = `LAST: ${last}`;
  hudRowBest.textContent = `BEST: ${best}  (laps ${snap.lapCount})`;

  // Time penalty row — only visible when +5s ruleset has accrued a penalty.
  const penaltyMs = (opts && opts.timePenaltyMs > 0) ? opts.timePenaltyMs : 0;
  if (hudRowPenalty) {
    if (penaltyMs > 0) {
      hudRowPenalty.innerHTML = `<span style="color:#ff8844">PEN : +${(penaltyMs / 1000).toFixed(0)}s</span>`;
      hudRowPenalty.style.display = '';
    } else {
      hudRowPenalty.style.display = 'none';
    }
  }

  // hudRowSectors is left untouched — updateSectorHud owns its content.

  // --- Prominent top-center progress badge (item 4) -------------------------
  // The #race-hud panel above already shows the next-gate count, but it sits in
  // a small draggable corner block testers overlooked. Mirror it big & centered.
  // Only while gate guidance is on (so the always-on world track stays quiet in
  // free flight); _armRace turns guidance on for every race.
  const guidanceOn = !opts || opts.guidanceOn === undefined ? true : !!opts.guidanceOn;
  const badge = ensureProgressEl();
  if (!guidanceOn) {
    badge.style.display = 'none';
    if (chevronEl) chevronEl.style.display = 'none';
    return;
  }
  if (!snap.running) {
    badge.innerHTML = 'GATE <span style="color:#ffcc00">1</span> ' +
      `/ ${snap.gateCount} &mdash; <span style="color:#ffcc00">fly through to start</span>`;
  } else {
    const lapPart = (opts && opts.totalLaps > 0)
      ? `&nbsp;&nbsp;LAP <span style="color:#33ffff">${Math.min(snap.lapCount + 1, opts.totalLaps)}</span>/${opts.totalLaps}`
      : (snap.lapCount > 0 ? `&nbsp;&nbsp;LAP <span style="color:#33ffff">${snap.lapCount + 1}</span>` : '');
    badge.innerHTML = `GATE <span style="color:#33ffff">${snap.nextGate + 1}</span> / ${snap.gateCount}${lapPart}`;
  }
  badge.style.display = '';

  // --- Off-screen next-gate direction chevron (item 3) ----------------------
  // The in-world highlight ring (race-course-viz) marks the next gate, but it's
  // useless when that gate is behind you or off the edge of the frame. Park a
  // chevron on the viewport edge pointing toward it whenever it's off-screen.
  updateGateChevron(snap.running ? opts?.chevron : null);
}

export function updateGateChevron(c) {
  const chev = ensureChevronEl();
  if (c && !c.onScreen) {
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;
    // edgeX/edgeY are screen fractions [0,1]; place the triangle's pivot there.
    chev.style.left = `${(c.edgeX * vw - 8).toFixed(1)}px`;
    chev.style.top = `${(c.edgeY * vh - 14).toFixed(1)}px`;
    chev.style.transform = `rotate(${c.angleRad}rad)`;
    chev.style.display = '';
  } else {
    chev.style.display = 'none';
  }
}

/// Render the three DRL-style start LEDs. `lit` = how many of the 3 red lights
/// are still on (3 → all red, 0 → all out, about to go green). Returns markup.
function _ledRow(lit, green) {
  const dot = (on, color) =>
    `<span style="display:inline-block;width:15px;height:15px;margin:0 5px;border-radius:50%;` +
    `background:${on ? color : '#2a2a2a'};` +
    `box-shadow:${on ? `0 0 9px 2px ${color}` : 'none'};` +
    `border:2px solid rgba(255,255,255,0.25);"></span>`;
  if (green) return dot(true, '#22ff44') + dot(true, '#22ff44') + dot(true, '#22ff44');
  return [0, 1, 2].map((i) => dot(i < lit, '#ff2222')).join('');
}

/// Show start-sequence phase in the HUD center of screen.
/// phase: 'staging' | 'hold' | 'countdown' | 'go' | 'racing'
///   'staging'   — disarmed on the pad; prompt to ARM.
///   'hold'      — armed, holding for the tone; DRL LEDs extinguish (remaining ms).
///   'countdown' — legacy 3-2-1 digit countdown (CountdownTimer path).
///   'go'        — green flash + GO! (the start tone instant).
///   'racing'    — hidden.
export function updateCountdownHud(phase, remaining, courseName = '', hasGhost = false, usingRadio = false) {
  const node = ensureCountdownEl();

  if (phase === 'racing') {
    node.style.display = 'none';
    return;
  }

  node.style.display = 'block';

  if (phase === 'staging') {
    node.style.fontSize = '19px';
    const arm = keyLabel('toggleArm');
    const instruction = usingRadio || !arm ? 'Arm to begin' : `Press ${_escHtml(arm)} to arm`;
    const label = _escHtml(courseName) + (hasGhost ? ' · Ghost ready' : '');
    const markup = `<div style="font-size:13px;color:#a6c5dc;font-weight:550;margin-bottom:3px">${label}</div>` +
      `<div style="color:#ffdc91">${instruction}</div>`;
    if (node.innerHTML !== markup) node.innerHTML = markup;
  } else if (phase === 'hold') {
    // Armed, holding for the tone. Map the shrinking remaining window onto the
    // 3 red LEDs extinguishing one by one (DRL countdown look).
    node.style.fontSize = '18px';
    // remaining is the ms left in the random hold; clamp to [0, ~3s] for the LED
    // mapping so the lights visibly extinguish toward the tone.
    const frac = Math.max(0, Math.min(1, remaining / 1500));
    const lit = Math.ceil(frac * 3);
    const leds = _ledRow(lit, false);
    node.innerHTML =
      `<div>${leds}</div><div style="color:#ffbf96">Hold for green</div>`;
  } else if (phase === 'countdown') {
    // remaining counts down from 3000 → 0; display 3, 2, 1.
    const digit = Math.ceil(remaining / 1000);
    node.style.fontSize = '80px';
    node.textContent = String(digit);
  } else if (phase === 'go') {
    node.style.fontSize = '48px';
    const leds = _ledRow(0, true);
    const subtitle = raceModeLabel ? `<div style="font-size:18px;margin-top:8px;color:#aaccff">${_escHtml(raceModeLabel)}</div>` : '';
    node.innerHTML = `<div style="font-size:16px">${leds}</div>GO!${subtitle}`;
  }
}

/// Show the current race mode in the HUD header. Call once when mode changes.
/// modeLabel: 'Time Trial' | '3-Lap Race' | etc.
export function setRaceModeLabel(modeLabel) {
  raceModeLabel = modeLabel || '';
}

/// Update split/sector display. sectors: [{sectorMs, deltaMs|null}, ...]
/// Only last 3 sectors shown; call each frame (throttled internally, same as updateRaceHud).
export function updateSectorHud(sectors, nowMs) {
  if (nowMs - lastSectorUpdateMs < 66) return;
  lastSectorUpdateMs = nowMs;

  // Use the stable module-level reference when available (set by ensureHudRows).
  // Fall back to getElementById for calls that arrive before the first updateRaceHud tick.
  const container = hudRowSectors || document.getElementById('race-hud-sectors');
  if (!container) return;

  if (!Array.isArray(sectors) || sectors.length === 0) {
    container.innerHTML = '';
    return;
  }

  const { COLOR_SPLIT_FASTER, COLOR_SPLIT_SLOWER, COLOR_DIM } = getHudColors();
  const visible = sectors.slice(-3);
  container.innerHTML = visible.map((s, i) => {
    const t = formatLapTime(s.sectorMs);
    const delta = s.deltaMs !== null && s.deltaMs !== undefined
      ? formatSplitDelta(s.deltaMs)
      : '';
    const deltaColor = (s.deltaMs !== null && s.deltaMs !== undefined)
      ? (s.deltaMs <= 0 ? COLOR_SPLIT_FASTER : COLOR_SPLIT_SLOWER)
      : COLOR_DIM;
    const sectorIndex = sectors.length - visible.length + i + 1;
    return `<div>S${sectorIndex}: ${t}` +
      (delta ? ` <span style="color:${deltaColor}">${delta}</span>` : '') +
      '</div>';
  }).join('');
}

/**
 * Show (or hide) the current lap delta vs the optimal racing line.
 *
 * deltaMs: number (positive = slower than optimal, negative = faster than
 *          the model — unlikely but possible if the pilot takes a tighter line)
 *          or null to hide the row (e.g. when no race is running or the coach
 *          overlay is off).
 * nowMs:   rAF timestamp for the 66 ms throttle guard.
 */
export function updateCoachDelta(deltaMs, nowMs) {
  if (nowMs - lastCoachUpdateMs < 66) return;
  lastCoachUpdateMs = nowMs;

  // Ensure ensureHudRows has run (it will have if updateRaceHud fired first,
  // but defend against a late-arrival call ordering).
  const node = ensureEl();
  ensureHudRows(node);

  if (deltaMs === null || deltaMs === undefined || !Number.isFinite(deltaMs)) {
    if (hudRowCoach) hudRowCoach.style.display = 'none';
    return;
  }

  const { COLOR_OK, COLOR_CRIT } = getHudColors();
  const sign = deltaMs >= 0 ? '+' : '';
  const formatted = `${sign}${formatLapTime(Math.abs(deltaMs))}`;
  // Positive delta = slower → red/warn; negative = faster → green.
  const color = deltaMs <= 0 ? COLOR_OK : COLOR_CRIT;

  hudRowCoach.innerHTML =
    `OPT : <span style="color:${color}">${_escHtml(formatted)}</span>` +
    ` <span style="color:#ffaa22;font-size:10px">vs optimal</span>`;
  hudRowCoach.style.display = '';
}

// ---------------------------------------------------------------------------
// P12 — Live ghost-delta ticker
// ---------------------------------------------------------------------------
//
// Sign convention (matches the finish delta direction):
//   delta > 0 → pilot is BEHIND the ghost (pilot took longer to reach this
//               position; ghost was faster). Shown in red with a "+" prefix.
//   delta < 0 → pilot is AHEAD of the ghost (pilot reached this position
//               earlier than the ghost did). Shown in green with a "-" prefix.
//
// Computation: given the pilot's current 3-D position, scan the ghost's
// sample array for the sample CLOSEST in Euclidean distance to the pilot.
// The gap is: delta = pilotElapsedS − ghost.t_at_closest_sample.
// A positive delta means the pilot arrived here LATER than the ghost did
// (pilot is slower = BEHIND). A negative delta means the pilot arrived
// earlier (pilot is faster = AHEAD).
//
// This approach is purely spatial: it works regardless of whether the ghost
// and the pilot started their laps at the same wall-clock time, requires no
// separate progress metric, and the sign naturally matches the finish delta
// (at the finish line, the pilot arrives at time T; the ghost crossed the same
// point at time ghost_finish_time; delta = T − ghost_finish_time which is
// exactly the finish delta when T = lapMs).

/**
 * Compute a signed live delta (seconds) between the pilot's current position
 * on track and the equivalent point in the ghost's recorded run.
 *
 * Pure function — no DOM, no side-effects; vitest-safe.
 *
 * @param {Array}  ghostSamples   — ghost.playRun sample array ({t, position:{x,y,z}} each)
 * @param {{x:number,y:number,z:number}} pilotPos — pilot's current world position (physics frame)
 * @param {number} pilotElapsedS  — pilot's current lap elapsed time (seconds)
 * @returns {number|null} signed delta in seconds, or null if inputs are invalid
 */
export function computeGhostDeltaMs(ghostSamples, pilotPos, pilotElapsedS) {
  // Validate inputs.
  if (
    !ghostSamples || ghostSamples.length < 2 ||
    !pilotPos ||
    typeof pilotPos.x !== 'number' || typeof pilotPos.y !== 'number' || typeof pilotPos.z !== 'number' ||
    !Number.isFinite(pilotElapsedS) || pilotElapsedS < 0
  ) {
    return null;
  }

  // Find the ghost sample closest (in 3-D Euclidean distance) to the pilot's
  // current position. Linear scan: the sample buffer is small (≤600 decimated
  // or ≤3000 live samples) and this runs at most 15 Hz (throttled), so the
  // cost is negligible.
  let bestIdx = 0;
  let bestDist2 = Infinity;
  for (let i = 0; i < ghostSamples.length; i++) {
    const s = ghostSamples[i];
    const dx = s.position.x - pilotPos.x;
    const dy = s.position.y - pilotPos.y;
    const dz = s.position.z - pilotPos.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestIdx = i;
    }
  }

  // ghost.t at the closest sample is when the ghost was at this track position.
  const ghostTimeAtPilotPos = ghostSamples[bestIdx].t; // seconds since ghost run start

  // delta > 0 → pilot arrived here later (BEHIND, red)
  // delta < 0 → pilot arrived here earlier (AHEAD, green)
  // Return as ms to match other HUD delta conventions.
  return (pilotElapsedS - ghostTimeAtPilotPos) * 1000;
}

/**
 * Show (or hide) the live ghost-delta row in the race HUD.
 *
 * deltaMs: number — signed gap in milliseconds. Positive = pilot is BEHIND
 *          ghost (red "+"), negative = AHEAD (green "−"). Or null to hide.
 * nowMs:   rAF timestamp for the 66 ms throttle guard.
 */
export function updateGhostDelta(deltaMs, nowMs) {
  if (nowMs - lastGhostDeltaUpdateMs < 66) return;
  lastGhostDeltaUpdateMs = nowMs;

  // Ensure ensureHudRows has run (defend against call ordering — same pattern
  // as updateCoachDelta).
  const node = ensureEl();
  ensureHudRows(node);

  if (deltaMs === null || deltaMs === undefined || !Number.isFinite(deltaMs)) {
    if (hudRowGhostDelta) hudRowGhostDelta.style.display = 'none';
    return;
  }

  const { COLOR_OK, COLOR_CRIT } = getHudColors();
  // Positive delta = pilot is BEHIND → red (bad); negative = AHEAD → green (good).
  const color = deltaMs <= 0 ? COLOR_OK : COLOR_CRIT;
  const sign = deltaMs >= 0 ? '+' : '';
  const formatted = `${sign}${formatLapTime(Math.abs(deltaMs))}`;

  hudRowGhostDelta.innerHTML =
    `GHOST: <span style="color:${color}">${_escHtml(formatted)}</span>` +
    ` <span style="color:#88ccff;font-size:10px">vs ghost</span>`;
  hudRowGhostDelta.style.display = '';
}

// ---------------------------------------------------------------------------
// P8 — Live rival-gap ticker
// ---------------------------------------------------------------------------
//
// Sign convention: IDENTICAL to P12 (computeGhostDeltaMs) so the two rows are
// consistent. Positive = pilot is BEHIND the rival (red "+"), negative = AHEAD
// (green "−"). Row id = 'race-hud-rival-gap', label = 'RIVAL'.
//
// computeRivalGapMs is a re-export of the same spatial-closest algorithm used
// by computeGhostDeltaMs; it is separate so it can be imported and tested
// independently (and to make the P8 seam clear in main.js).

/**
 * Compute a signed live gap (ms) between the pilot's current position and the
 * equivalent point in the rival's recorded run.
 *
 * Sign convention (same as computeGhostDeltaMs):
 *   positive → pilot BEHIND rival (red "+")
 *   negative → pilot AHEAD of rival (green "−")
 *
 * Pure function — no DOM, no side-effects; vitest-safe.
 *
 * @param {Array}  rivalSamples   — RivalGhostController.playRun ({t, position} each)
 * @param {{x,y,z}} pilotPos     — pilot's current world position (physics frame)
 * @param {number} pilotElapsedS — pilot's current lap elapsed time (seconds)
 * @returns {number|null}
 */
export function computeRivalGapMs(rivalSamples, pilotPos, pilotElapsedS) {
  // Input validation — same guards as computeGhostDeltaMs.
  if (
    !rivalSamples || rivalSamples.length < 2 ||
    !pilotPos ||
    typeof pilotPos.x !== 'number' || typeof pilotPos.y !== 'number' || typeof pilotPos.z !== 'number' ||
    !Number.isFinite(pilotElapsedS) || pilotElapsedS < 0
  ) {
    return null;
  }

  // Spatially closest rival sample (same algorithm as P12).
  let bestIdx = 0;
  let bestDist2 = Infinity;
  for (let i = 0; i < rivalSamples.length; i++) {
    const s = rivalSamples[i];
    const dx = s.position.x - pilotPos.x;
    const dy = s.position.y - pilotPos.y;
    const dz = s.position.z - pilotPos.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestIdx = i;
    }
  }

  const rivalTimeAtPilotPos = rivalSamples[bestIdx].t;
  return (pilotElapsedS - rivalTimeAtPilotPos) * 1000;
}

/**
 * Show (or hide) the live rival-gap row in the race HUD.
 *
 * deltaMs: number — signed gap in milliseconds (same sign as P12's ghost delta).
 *          Positive = pilot BEHIND rival (red "+"), negative = AHEAD (green "−").
 *          Or null to hide.
 * nowMs:   rAF timestamp for the 66 ms throttle guard.
 */
export function updateRivalGap(deltaMs, nowMs) {
  if (nowMs - lastRivalGapUpdateMs < 66) return;
  lastRivalGapUpdateMs = nowMs;

  const node = ensureEl();
  ensureHudRows(node);

  if (deltaMs === null || deltaMs === undefined || !Number.isFinite(deltaMs)) {
    if (hudRowRivalGap) hudRowRivalGap.style.display = 'none';
    return;
  }

  const { COLOR_OK, COLOR_CRIT } = getHudColors();
  const color = deltaMs <= 0 ? COLOR_OK : COLOR_CRIT;
  const sign = deltaMs >= 0 ? '+' : '';
  const formatted = `${sign}${formatLapTime(Math.abs(deltaMs))}`;

  hudRowRivalGap.innerHTML =
    `RIVAL: <span style="color:${color}">${_escHtml(formatted)}</span>` +
    ` <span style="color:#ff88cc;font-size:10px">vs rival</span>`;
  hudRowRivalGap.style.display = '';
}
