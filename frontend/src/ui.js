import { getStickPositions } from './input.js';

const stickLeft = document.getElementById('stick-left');
const stickRight = document.getElementById('stick-right');
const telemetryEl = document.getElementById('telemetry');
const statusEl = document.getElementById('status');

export function updateUI(state, droneName, cameraMode, armed) {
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

  const pos = state.position;
  const vel = state.linear_velocity;
  const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);

  telemetryEl.innerHTML = `
    <div>POS: ${pos.x.toFixed(2)}, ${pos.y.toFixed(2)}, ${pos.z.toFixed(2)}m</div>
    <div>VEL: ${speed.toFixed(2)} m/s</div>
    <div>VCC: ${state.battery_voltage.toFixed(1)}V</div>
    <div>BAT: ${state.battery_remaining_mah.toFixed(0)} mAh</div>
    <div>RPM: ${state.motors.map(m => m.current_rpm.toFixed(0)).join(' | ')}</div>
  `;

  statusEl.innerHTML = `
    <div>${droneName}</div>
    <div>CAM: ${cameraMode.toUpperCase()}</div>
    <div style="color: ${armed ? '#00ff88' : '#ff4444'}">${armed ? 'ARMED' : 'DISARMED'}</div>
  `;
}
