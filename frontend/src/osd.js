// Goggles-style OSD overlay drawn on top of the FPV camera view. A single 2D
// canvas sits over the WebGL canvas (never touching renderer.js) and is redrawn
// each frame from the active drone's DroneState. The look is deliberately
// analog-FPV: thin monospace glyphs, a translucent black stroke behind every
// line so it stays legible over any scene, screen-edge anchoring, a centre
// artificial horizon, and blinking warnings for low battery / crash.
//
// Live data comes from window.fpvSim.get_drone_state(id) via main.js, which
// hands us the already-deserialized DroneStateRepr (vectors are plain {x,y,z}
// objects, the orientation a {x,y,z,w} quaternion — the WASM Repr gotcha).
//
// Toggle: O-on-keyboard maps to 'toggleOsd' (input.js KEY_MAP) and the 'osd'
// controller role (controller-mapping.js ROLE_ACTIONS). The canvas lives inside
// #ui-overlay so clean-feed mode (H → body.hud-hidden) hides it like every
// other HUD element, no special-casing required.

// --- Pure formatting / geometry helpers (unit-tested in osd.test.js) ---------

// Quaternion (body→world, z-up) to pitch/roll in degrees. Mirrors the euler
// math ui.js uses for its debug panel so the numbers agree everywhere.
export function quatToPitchRoll(q) {
  const pitch = Math.atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
  const roll = Math.asin(Math.max(-1, Math.min(1, 2 * (q.w * q.y - q.z * q.x))));
  const toDeg = 180 / Math.PI;
  return { pitch: pitch * toDeg, roll: roll * toDeg };
}

// mAh drawn out of the pack so far (capacity − remaining), floored at 0 so a
// rounding wobble never prints a negative.
export function mahUsed(capacityMah, remainingMah) {
  return Math.max(0, capacityMah - remainingMah);
}

// Pack charge as a 0..1 fraction; clamped and guards a zero/absent capacity.
export function batteryFraction(remainingMah, capacityMah) {
  if (!capacityMah || capacityMah <= 0) return 0;
  return Math.max(0, Math.min(1, remainingMah / capacityMah));
}

// mm:ss flight timer; negative or NaN reads as 00:00.
export function formatTimer(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

// Throttle % from motor commands. DroneState carries no throttle channel, so we
// proxy it with the mean motor target_rpm against a running peak — monotonic
// with the stick and stable once the drone has spun up. peakRpm is threaded
// back in by the caller so the proxy survives across frames.
export function throttlePercent(motors, peakRpm) {
  if (!motors || motors.length === 0) return { pct: 0, peakRpm: peakRpm || 0 };
  let sum = 0;
  for (const m of motors) sum += m.target_rpm;
  const mean = sum / motors.length;
  const peak = Math.max(peakRpm || 0, mean);
  const pct = peak > 0 ? Math.round((mean / peak) * 100) : 0;
  return { pct, peakRpm: peak };
}

// Per-cell voltage decides low/critical battery; a LiPo cell sits ~4.2 V full
// and sags hard past 3.5 V/cell, so those are the warning gates.
export function batteryWarning(voltage, cellCount) {
  const cells = cellCount && cellCount > 0 ? cellCount : 1;
  const perCell = voltage / cells;
  if (perCell <= 3.3) return 'critical';
  if (perCell <= 3.5) return 'low';
  return 'ok';
}

// Convert signal [0,1] to RSSI bars count (0–4) and a rough dBm.
// 4 bars: signal >= 0.75, 3 bars: >= 0.50, 2 bars: >= 0.25, 1 bar: > 0.05, 0 bars: <= 0.05
// Fake dBm: maps [0,1] → [-100, -50] dBm linearly, rounded to int.
export function rssiFromSignal(signal) {
  const s = Math.max(0, Math.min(1, signal ?? 1));
  const bars = s >= 0.75 ? 4 : s >= 0.50 ? 3 : s >= 0.25 ? 2 : s > 0.05 ? 1 : 0;
  const dbm = Math.round(-100 + s * 50); // -100 dBm (dead) to -50 dBm (full)
  return { bars, dbm };
}

// Capacity bar geometry constants (exported so tests can reference them without
// magic numbers).
export const BAR_W = 80;  // logical pixels wide
export const BAR_H = 8;   // logical pixels tall

// Bar fill color for a given 0..1 fraction — matches batteryWarning thresholds.
// Green above 30%, amber 15-30%, red below 15%.
export function barColor(fraction, colors) {
  if (fraction > 0.30) return colors.COLOR_OK;
  if (fraction > 0.15) return colors.COLOR_WARN;
  return colors.COLOR_CRIT;
}

// Draw the horizontal capacity bar anchored at (x, y) — top-left corner.
// Exported for testability; relies only on ctx (passed in).
export function drawCapacityBar(ctx2d, x, y, fraction, colors) {
  const f = Math.max(0, Math.min(1, fraction));
  // Background track
  ctx2d.fillStyle = 'rgba(0,0,0,0.45)';
  ctx2d.fillRect(x, y, BAR_W, BAR_H);
  // Fill
  if (f > 0) {
    ctx2d.fillStyle = barColor(f, colors);
    ctx2d.fillRect(x, y, Math.round(BAR_W * f), BAR_H);
  }
  // Border — thin 1px outline so it reads over bright backgrounds
  ctx2d.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx2d.lineWidth = 1;
  ctx2d.strokeRect(x + 0.5, y + 0.5, BAR_W - 1, BAR_H - 1);
}

// --- Live overlay ------------------------------------------------------------

import { getHudColors } from './hud-colors.js';
import { checkBatteryCallout, resetCallouts } from './battery-callout.js';

let canvas = null;
let ctx = null;
let enabled = true;          // starts on; O / the osd role toggle it
let armStartMs = null;       // performance.now() when the drone was last armed
let heldTimerS = 0;          // last live timer value, held while disarmed
let lastArmed = false;
let peakRpm = 0;             // running throttle-proxy peak (see throttlePercent)
let dpr = 1;
// The horizon ladder and the centre crosshair toggle independently and only
// draw in FPV (first-person) view; the rest of the OSD stays on every mode.
const MENU_H = 26;           // OSD canvas sits below the menu bar, like #canvas
let showHorizon = true;
let showCrosshair = true;

function resize() {
  if (!canvas) return;
  dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight - MENU_H;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
}

// Create the overlay canvas and park it inside #ui-overlay so the hud-hidden
// rule scopes it for free. Idempotent: a second call (HMR) re-uses the element.
export function initOsd() {
  canvas = document.getElementById('osd-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'osd-canvas';
    Object.assign(canvas.style, {
      position: 'absolute',
      top: '26px', // align with #canvas — below the menu bar
      left: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none', // read-only feed; never eats clicks
      zIndex: '15',          // above telemetry text, below interactive panels
    });
    const overlay = document.getElementById('ui-overlay') || document.body;
    overlay.appendChild(canvas);
  }
  ctx = canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
}

export function isOsdEnabled() { return enabled; }

// Flip the overlay; clears the canvas on the way out so nothing lingers.
export function toggleOsd() {
  enabled = !enabled;
  if (!enabled && ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
  return enabled;
}

// Horizon ladder and centre crosshair are independent toggles (both FPV-only).
export function toggleHorizon() { showHorizon = !showHorizon; return showHorizon; }
export function toggleCrosshair() { showCrosshair = !showCrosshair; return showCrosshair; }
export function isHorizonEnabled() { return showHorizon; }
export function isCrosshairEnabled() { return showCrosshair; }

// Text with a translucent dark stroke behind it — the analog trick that keeps
// thin glyphs readable over bright sky and dark ground alike.
function label(text, x, y, color, align = 'left', size = 16) {
  ctx.font = `bold ${size}px 'Courier New', monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// Pitch/roll ladder: a horizon line rolled and pitched like the real thing,
// so the ground rotates around the aircraft.
function drawHorizonLine(w, h, pitch, roll) {
  const cx = w / 2;
  const cy = h / 2;
  // ~6 px per degree of pitch keeps a useful range on screen.
  const pitchPx = Math.max(-h / 2, Math.min(h / 2, pitch * 6));
  const half = Math.min(w, h) * 0.22;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-roll * Math.PI) / 180);
  ctx.translate(0, pitchPx);

  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-half, 0); ctx.lineTo(-half * 0.3, 0);
  ctx.moveTo(half * 0.3, 0); ctx.lineTo(half, 0);
  ctx.stroke();

  ctx.strokeStyle = getHudColors().COLOR_OK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-half, 0); ctx.lineTo(-half * 0.3, 0);
  ctx.lineTo(-half * 0.3, 8); // small wingtip tick, betaflight-ladder style
  ctx.moveTo(half * 0.3, 0); ctx.lineTo(half, 0);
  ctx.moveTo(half * 0.3, 0); ctx.lineTo(half * 0.3, 8);
  ctx.stroke();
  ctx.restore();
}

// Fixed centre reticle (the aircraft).
function drawCrosshair(w, h) {
  const cx = w / 2;
  const cy = h / 2;
  ctx.strokeStyle = getHudColors().COLOR_WARN;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 18, cy); ctx.lineTo(cx - 6, cy);
  ctx.moveTo(cx + 6, cy); ctx.lineTo(cx + 18, cy);
  ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
  ctx.stroke();
}

// Blink helper for warnings — ~2 Hz off wall-clock.
function blinkOn() {
  return Math.floor(performance.now() / 250) % 2 === 0;
}

// Draw analog-FPV RSSI icon: 4 vertical bars of increasing height, filled to `bars`.
function drawRssiBars(x, y, bars, color, dimColor) {
  // 4 bars, each 5px wide, 2px gap, heights 6/9/12/15px, right-aligned from x
  const BAR_W = 5, GAP = 2;
  const HEIGHTS = [6, 9, 12, 15];
  for (let i = 0; i < 4; i++) {
    const bx = x - (4 - i) * (BAR_W + GAP);
    const bh = HEIGHTS[i];
    ctx.fillStyle = i < bars ? color : dimColor;
    ctx.fillRect(bx, y - bh, BAR_W, bh);
  }
}

// Draw a full OSD frame from the active drone's state. `config` supplies the
// battery capacity / cell count the state object doesn't carry; `armed` is the
// loop's arm flag (kept in sync with the FC, which self-disarms on a crash).
export function updateOsd(state, config, armed, cameraMode, signal = 1) {
  if (!ctx || !canvas) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!enabled || !state || !state.position) return;

  // Logical (CSS-pixel) coordinate space regardless of DPR.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = window.innerWidth;
  const h = window.innerHeight - MENU_H;

  // Flight timer: runs from the arm transition, then holds its last value while
  // disarmed so a landing reads as a lap time rather than snapping to zero.
  const isArmed = !!(armed ?? state.armed);
  const wasArmed = lastArmed;
  if (isArmed && !lastArmed) armStartMs = performance.now();
  lastArmed = isArmed;
  if (isArmed && armStartMs !== null) {
    heldTimerS = (performance.now() - armStartMs) / 1000;
  }
  const elapsedS = heldTimerS;

  const battery = config?.battery || {};
  const capacity = battery.capacity_mah || 0;
  const cells = battery.cell_count || 1;
  const used = mahUsed(capacity, state.battery_remaining_mah);
  const warn = batteryWarning(state.battery_voltage, cells);
  const fraction = batteryFraction(state.battery_remaining_mah, capacity);
  const thr = throttlePercent(state.motors, peakRpm);
  peakRpm = thr.peakRpm;
  const { pitch, roll } = quatToPitchRoll(state.orientation);

  // Arm-cycle transition: reset one-shot callout state when the drone is newly
  // armed (arm edge), and check thresholds every frame while armed.
  if (isArmed && !wasArmed) resetCallouts();
  if (isArmed && capacity > 0) checkBatteryCallout(fraction);

  // Horizon ladder + crosshair are FPV-only and individually toggleable.
  if (cameraMode === 'fpv') {
    if (showHorizon) drawHorizonLine(w, h, pitch, roll);
    if (showCrosshair) drawCrosshair(w, h);
  }

  // Bottom-left: pack + power. Voltage colour tracks the warning state and
  // blinks once low/critical.
  const { COLOR_OK, COLOR_WARN, COLOR_CRIT, COLOR_DIM } = getHudColors();
  const vColor = warn === 'critical' ? COLOR_CRIT : warn === 'low' ? COLOR_WARN : COLOR_OK;
  const vBlink = warn === 'ok' || blinkOn();
  let by = h - 84;
  // Capacity bar — persistent, full→empty, color-coded green→amber→red.
  if (capacity > 0) {
    drawCapacityBar(ctx, 16, by, fraction, { COLOR_OK, COLOR_WARN, COLOR_CRIT });
    by += BAR_H + 6; // bar height + gap before voltage text
  } else {
    by += 14; // keep voltage at a consistent y when no capacity data
  }
  if (vBlink) label(`${state.battery_voltage.toFixed(2)}V`, 16, by, vColor, 'left', 22);
  by += 22;
  label(`${(state.battery_current_a || 0).toFixed(1)}A  ${(state.battery_voltage * (state.battery_current_a || 0)).toFixed(0)}W`,
    16, by, COLOR_DIM, 'left', 16);
  by += 20;
  label(`${used.toFixed(0)}/${capacity.toFixed(0)}mAh`, 16, by, COLOR_DIM, 'left', 16);

  // Bottom-right: throttle.
  label(`THR ${thr.pct}%`, w - 16, h - 24, COLOR_OK, 'right', 22);

  // Top-left: flight mode + armed state.
  const modeStr = (state.flight_mode || 'acro').toUpperCase() + (state.airmode ? '+AIR' : '');
  label(modeStr, 16, 30, COLOR_DIM, 'left', 18);
  label(isArmed ? 'ARMED' : 'DISARMED', 16, 54, isArmed ? COLOR_OK : COLOR_CRIT, 'left', 18);

  // Top-centre: flight timer (the big readout pilots glance at).
  label(formatTimer(elapsedS), w / 2, 32, COLOR_OK, 'center', 24);

  // Top-right: pitch/roll attitude readout to pair with the ladder.
  label(`P${pitch >= 0 ? '+' : ''}${pitch.toFixed(0)}  R${roll >= 0 ? '+' : ''}${roll.toFixed(0)}`,
    w - 16, 30, COLOR_DIM, 'right', 16);

  // Top-right: RSSI bars + dBm readout below pitch/roll.
  const { bars, dbm } = rssiFromSignal(signal);
  const rssiColor = bars >= 4 ? COLOR_OK : bars >= 2 ? COLOR_WARN : COLOR_CRIT;
  if (bars === 0) {
    if (blinkOn()) label('NO SIGNAL', w - 16, 54, COLOR_CRIT, 'right', 14);
  } else {
    label(`${dbm}dBm`, w - 16, 54, rssiColor, 'right', 14);
    drawRssiBars(w - 80, 54, bars, rssiColor, COLOR_DIM);
  }

  // Warnings — centred under the horizon, blinking, in priority order.
  let wy = h / 2 + Math.min(w, h) * 0.22 + 40;
  if (state.crashed) {
    if (blinkOn()) label('*** CRASH ***', w / 2, wy, COLOR_CRIT, 'center', 26);
    wy += 30;
  }
  if (warn === 'critical') {
    if (blinkOn()) label('! BATTERY CRITICAL !', w / 2, wy, COLOR_CRIT, 'center', 22);
  } else if (warn === 'low') {
    if (blinkOn()) label('LOW BATTERY', w / 2, wy, COLOR_WARN, 'center', 20);
  }
}
