// Race HUD: a small DOM readout (current / last / best lap + next gate). It
// builds its own element under #ui-overlay so the H-key clean-feed toggle hides
// it like every other panel, and updates on a ~15 Hz throttle the same way
// ui.js / telemetry-chart.js do. All timing logic lives in race.js; this only
// renders a snapshot and flashes a banner when a lap completes.

import { formatLapTime } from './race.js';
import { flashBanner } from './status-banner.js';
import { registerWindow } from './window-chrome.js';

let el = null;
let lastUpdateMs = 0;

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
    'color:#00e0ff',
    'font:12px "Courier New", monospace',
    'line-height:1.5',
    'text-shadow:1px 1px 2px rgba(0,0,0,0.8)',
    'pointer-events:none',
  ].join(';');
  const overlay = document.getElementById('ui-overlay');
  if (overlay) overlay.appendChild(el);
  else document.body.appendChild(el);
  registerWindow(el, {
    id: 'race-hud', title: 'Race', persistOpen: true, defaultBg: 'dim',
    defaultPos: { left: 10, top: 230 }, defaultSize: { width: 200 },
  });
  return el;
}

// Create + register the race window at startup so the menu can toggle it even
// before the first lap update populates it.
export function initRaceHud() { ensureEl(); }

/// Announce a completed lap once (called by main.js when update() reports one).
export function flashLap(lapMs, isBest) {
  const t = formatLapTime(lapMs);
  flashBanner('race-lap', isBest ? `New best lap! ${t}` : `Lap ${t}`);
}

/// Render a RaceTracker.snapshot(). Throttled to ~15 Hz; the live lap clock
/// still reads smoothly at that cadence.
export function updateRaceHud(snap, nowMs) {
  if (!snap || snap.gateCount === 0) return;
  if (nowMs - lastUpdateMs < 66) return;
  lastUpdateMs = nowMs;

  const node = ensureEl();
  const cur = formatLapTime(snap.currentMs);
  const last = snap.lastLapMs !== null ? formatLapTime(snap.lastLapMs) : '--:--';
  const best = snap.bestLapMs !== null ? formatLapTime(snap.bestLapMs) : '--:--';
  const gateLabel = `${snap.nextGate + 1}/${snap.gateCount}`;
  const status = snap.running ? '' : ' (cross gate 1 to start)';

  node.innerHTML = [
    `<div style="color:#ffaa00">RACE — gate ${gateLabel}${status}</div>`,
    `<div>CUR : ${cur}</div>`,
    `<div>LAST: ${last}</div>`,
    `<div>BEST: ${best}  (laps ${snap.lapCount})</div>`,
  ].join('');
}
