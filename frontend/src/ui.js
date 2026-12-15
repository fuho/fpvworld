import { keyLabel } from './keyboard-bindings.js';
import { getStickPositions } from './input.js';
import { registerWindow } from './window-chrome.js';

// Promote the three always-on HUD readouts (top-left telemetry, top-centre
// flight data, bottom-right 3D debug view) into draggable/resizable windows.
// They keep being written by updateUI() (wrap-don't-inject), and remember their
// open/closed + position/size/background across reloads. Call once at boot.
export function initHudWindows(renderer) {
  registerWindow(document.getElementById('telemetry'), {
    id: 'telemetry', title: 'Telemetry', persistOpen: true, startOpen: false, defaultBg: 'dim', hud: true,
    defaultPos: { top: 40, left: 10 }, defaultSize: { width: 250 },
  });
  registerWindow(document.getElementById('debug-info'), {
    id: 'debug-info', title: 'Flight data', persistOpen: true, startOpen: false, defaultBg: 'dim', hud: true,
    defaultPos: { top: 40, center: true }, defaultSize: { width: 260 },
  });
  registerWindow(document.getElementById('debug-view'), {
    id: 'debug-view', title: 'Drone debug view', persistOpen: true, startOpen: false, hud: true,
    defaultPos: { right: 10, bottom: 10 }, defaultSize: { width: 300, height: 320 },
    onResize: (w, h) => renderer.resizeDebugView && renderer.resizeDebugView(w, h),
  });
  // The V/A/W power graph (telemetry-chart.js builds #telemetry-chart into
  // #right-stack before this runs), the top-right status block, and the stick
  // overlay all become windows too.
  registerWindow(document.getElementById('telemetry-chart'), {
    id: 'telemetry-chart', title: 'Battery / power', persistOpen: true, startOpen: false, defaultBg: 'dim', hud: true,
    defaultPos: { right: 10, top: 230 }, defaultSize: { width: 320 },
  });
  registerWindow(document.getElementById('right-stack'), {
    id: 'right-stack', title: 'Status', persistOpen: true, startOpen: false, defaultBg: 'dim', hud: true,
    defaultPos: { right: 10, top: 40 }, defaultSize: { width: 200 },
  });
  registerWindow(document.getElementById('sticks'), {
    id: 'sticks', title: 'Sticks', persistOpen: true, startOpen: false, defaultBg: 'dim', hud: true,
    defaultPos: { bottom: 40, center: true }, defaultSize: { width: 332, height: 178 },
  });
}

const stickLeft = document.getElementById('stick-left');
const stickRight = document.getElementById('stick-right');
const telemetryEl = document.getElementById('telemetry');
const statusEl = document.getElementById('status');
const cameraModeEl = document.getElementById('camera-mode');
const debugInfoEl = document.getElementById('debug-info');
// Motor order in presets: 0 = FR, 1 = FL, 2 = BL, 3 = BR.
const motorRpmEls = [
  document.getElementById('rpm-fr'),
  document.getElementById('rpm-fl'),
  document.getElementById('rpm-bl'),
  document.getElementById('rpm-br'),
];
const MOTOR_LABELS = ['FR', 'FL', 'BL', 'BR'];

// The text panels are rebuilt with innerHTML — parsing + layout 60x/s adds
// up. ~15 Hz is plenty for telemetry numbers; only the stick overlay (two
// cheap transform writes) tracks every rendered frame.
let lastTextUpdateMs = 0;

export function updateUI(state, droneName, cameraMode, armed, cameraAngle, perf, audioOn, paused, prediction) {
  const pauseNotice = document.getElementById('pause-notice');
  if (pauseNotice && pauseNotice.hidden === paused) {
    pauseNotice.hidden = !paused;
    if (paused) pauseNotice.textContent = `Paused  ·  ${keyLabel('togglePause') || 'Sim menu'} to resume`;
  }
  const sticks = getStickPositions();

  const leftX = sticks.left.x * 50;
  const leftY = -sticks.left.y * 50;
  stickLeft.style.transform = `translate(calc(-50% + ${leftX}px), calc(-50% + ${leftY}px))`;

  const rightX = sticks.right.x * 50;
  const rightY = -sticks.right.y * 50;
  stickRight.style.transform = `translate(calc(-50% + ${rightX}px), calc(-50% + ${rightY}px))`;

  if (!state || !state.position) {
    console.error('Invalid state object:', state);
    return;
  }

  const nowMs = performance.now();
  if (nowMs - lastTextUpdateMs < 66) return;
  lastTextUpdateMs = nowMs;

  const pos = state.position;
  const vel = state.linear_velocity;
  const angVel = state.angular_velocity;
  const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);

  telemetryEl.innerHTML = `
    <div>POS: ${pos.x.toFixed(2)}, ${pos.y.toFixed(2)}, ${pos.z.toFixed(2)}m</div>
    <div>VEL: ${vel.x.toFixed(2)}, ${vel.y.toFixed(2)}, ${vel.z.toFixed(2)} m/s</div>
    <div>SPD: ${speed.toFixed(2)} m/s</div>
    <div>AVEL: ${angVel.x.toFixed(1)}, ${angVel.y.toFixed(1)}, ${angVel.z.toFixed(1)} rad/s</div>
    <div>VCC: ${state.battery_voltage.toFixed(1)}V  CUR: ${(state.battery_current_a || 0).toFixed(1)}A  PWR: ${(state.battery_voltage * (state.battery_current_a || 0)).toFixed(0)}W</div>
    <div>BAT: ${state.battery_remaining_mah.toFixed(0)} mAh</div>
    <div>RPM: ${state.motors.map(m => m.current_rpm.toFixed(0)).join(' | ')}</div>
  `;

  for (let i = 0; i < motorRpmEls.length; i++) {
    const el = motorRpmEls[i];
    const motor = state.motors[i];
    if (el && motor) {
      el.textContent = `${MOTOR_LABELS[i]} ${motor.current_rpm.toFixed(0)}`;
    }
  }

  statusEl.innerHTML = `
    <div>${droneName}</div>
    <div style="color: ${armed ? '#00ff88' : '#ff4444'}">${armed ? 'ARMED' : 'DISARMED'}</div>
    ${paused ? '<div style="color: #ffaa00; font-weight: bold">PAUSED</div>' : ''}
    ${state.crashed ? '<div style="color: #ff2222; font-weight: bold">CRASHED — R to reset or U for turtle</div>' : ''}
    ${state.god_mode ? '<div style="color: #ffd700; font-weight: bold">GOD (G)</div>' : ''}
    ${state.turtle_mode ? '<div style="color: #44ddaa; font-weight: bold">🐢 TURTLE (U) — arm + roll/pitch to flip</div>' : ''}
    <div style="color: #88ccff">${(state.flight_mode || 'acro').toUpperCase()}${state.airmode ? ' + AIR' : ''} (N/B)</div>
    <div style="color: ${audioOn ? '#00ff88' : '#666'}">SOUND ${audioOn ? 'ON' : 'OFF'} (M)</div>
    ${prediction ? `<div style="color: #00e5ff">PREDICT ${(prediction.durationMs / 1000).toFixed(1)}s, +${(prediction.leadMs / 1000).toFixed(1)}s lead (Y)</div>` : ''}
  `;

  const cameraLabels = { fpv: 'FIRST PERSON VIEW', spv: 'THIRD PERSON VIEW', global: 'GLOBAL VIEW', cine: 'CINEMATIC VIEW' };
  // The cine cam is a spectator rig, not the gimbal feed — the angle readout
  // (the radio's commanded tilt) doesn't apply, so drop it in cine mode.
  const label = cameraLabels[cameraMode] || cameraMode.toUpperCase();
  cameraModeEl.textContent = cameraMode === 'cine' ? label : `${label} ${cameraAngle}°`;

  if (debugInfoEl) {
    let totalThrust = 0;
    for (const motor of state.motors) {
      totalThrust += motor.thrust;
    }
    
    // Body frame: x = right (pitch axis), y = forward (roll axis), z = up (yaw axis).
    const q = state.orientation;
    const pitch = Math.atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x * q.x + q.y * q.y)) * 180 / Math.PI;
    const roll = Math.asin(2 * (q.w * q.y - q.z * q.x)) * 180 / Math.PI;
    const yaw = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)) * 180 / Math.PI;
    
    debugInfoEl.innerHTML = `
      <div class="debug-section">
        <div class="debug-title">POSITION (m)</div>
        <div class="debug-row"><span class="axis-x">X:</span> ${pos.x.toFixed(3)}</div>
        <div class="debug-row"><span class="axis-y">Y:</span> ${pos.y.toFixed(3)}</div>
        <div class="debug-row"><span class="axis-z">Z:</span> ${pos.z.toFixed(3)}</div>
      </div>
      <div class="debug-section">
        <div class="debug-title">VELOCITY (m/s)</div>
        <div class="debug-row"><span class="axis-x">X:</span> ${vel.x.toFixed(3)}</div>
        <div class="debug-row"><span class="axis-y">Y:</span> ${vel.y.toFixed(3)}</div>
        <div class="debug-row"><span class="axis-z">Z:</span> ${vel.z.toFixed(3)}</div>
      </div>
      <div class="debug-section">
        <div class="debug-title">ANGULAR VEL (rad/s)</div>
        <div class="debug-row"><span class="axis-x">X:</span> ${angVel.x.toFixed(2)}</div>
        <div class="debug-row"><span class="axis-y">Y:</span> ${angVel.y.toFixed(2)}</div>
        <div class="debug-row"><span class="axis-z">Z:</span> ${angVel.z.toFixed(2)}</div>
      </div>
      <div class="debug-section">
        <div class="debug-title">ORIENTATION (deg)</div>
        <div class="debug-row"><span class="axis-x">Pitch:</span> ${pitch.toFixed(1)}°</div>
        <div class="debug-row"><span class="axis-y">Roll:</span> ${roll.toFixed(1)}°</div>
        <div class="debug-row"><span class="axis-z">Yaw:</span> ${yaw.toFixed(1)}°</div>
      </div>
      <div class="debug-section">
        <div class="debug-title">FORCES</div>
        <div class="debug-row">Thrust: ${totalThrust.toFixed(2)} N</div>
        <div class="debug-row">On Ground: ${state.on_ground ? 'YES' : 'NO'}</div>
      </div>
      <div class="debug-section">
        <div class="debug-title">PERF</div>
        <div class="debug-row">Render: ${perf ? perf.renderFps.toFixed(0) : '—'} fps</div>
        <div class="debug-row">Sim: ${perf ? perf.simStepsPerSec.toFixed(0) : '—'} Hz</div>
        <div class="debug-row">Sim load: ${perf ? perf.simLoadPct.toFixed(1) : '—'}%</div>
        <div class="debug-row">RC upd: ${perf && perf.rcUpdateHz ? perf.rcUpdateHz.toFixed(0) + ' Hz' : '—'}</div>
      </div>
      ${(state.prop_damage && state.prop_damage.some(d => d > 0)) ? `
      <div class="debug-section">
        <div class="debug-title" style="color:#ff6622">PROP DMG</div>
        ${['FR','FL','BL','BR'].map((label, i) => {
          const d = (state.prop_damage[i] || 0);
          if (d <= 0) return '';
          const pct = Math.round(d * 100);
          const col = d < 0.4 ? '#ffcc00' : d < 0.75 ? '#ff8800' : '#ff2222';
          return `<div class="debug-row" style="color:${col}">${label}: ${pct}%</div>`;
        }).join('')}
      </div>` : ''}
    `;
  }
}
