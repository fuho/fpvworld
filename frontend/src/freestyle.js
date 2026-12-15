// Free Flight presentation and clearance queries. All three freestyle
// activities import the same detector, scoring thresholds and point table.
export {
  createFreestyleScorer as createFreestyleFlowDetector, TRICK_DEFS as FLOW_TRICKS, computeBodyUpZ,
} from './freestyle-score.js';

export const LS_KEY_FREESTYLE_FLOW = 'fpvsim.freestyleFlowEnabled';

/**
 * Compute approximate minimum clearance (in metres) from a physics-frame
 * point { x, y, z } to an array of world collider primitives (box, sphere,
 * cylinder, capsule). Returns Infinity when colliders are empty or beyond
 * maxSearchM. Pure & allocation-free in the hot loop.
 */
export function minDistanceToColliders(pos, colliders, maxSearchM = 10) {
  if (!pos || !Array.isArray(colliders) || colliders.length === 0) return Infinity;
  const px = pos.x ?? pos[0] ?? 0;
  const py = pos.y ?? pos[1] ?? 0;
  const pz = pos.z ?? pos[2] ?? 0;
  let best = maxSearchM;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c) continue;
    let d = Infinity;

    if (c.type === 'sphere' && c.center) {
      const dx = px - c.center[0];
      const dy = py - c.center[1];
      const dz = pz - c.center[2];
      const maxR = (c.radius || 0) + best;
      if (Math.abs(dx) > maxR || Math.abs(dy) > maxR || Math.abs(dz) > maxR) continue;
      d = Math.hypot(dx, dy, dz) - (c.radius || 0);
    } else if (c.type === 'box' && c.center && c.half) {
      const dx = px - c.center[0];
      const dy = py - c.center[1];
      const dz = pz - c.center[2];
      const hx = c.half[0] || 0, hy = c.half[1] || 0, hz = c.half[2] || 0;
      const bound = Math.max(hx, hy) * 1.42 + best;
      if (Math.abs(dx) > bound || Math.abs(dy) > bound || Math.abs(dz) > hz + best) continue;
      const yaw = c.yaw || 0;
      let lx = dx, ly = dy;
      if (yaw !== 0) {
        const cos = Math.cos(-yaw), sin = Math.sin(-yaw);
        lx = dx * cos - dy * sin;
        ly = dx * sin + dy * cos;
      }
      const qx = Math.max(Math.abs(lx) - hx, 0);
      const qy = Math.max(Math.abs(ly) - hy, 0);
      const qz = Math.max(Math.abs(dz) - hz, 0);
      d = Math.hypot(qx, qy, qz);
    } else if ((c.type === 'capsule' || c.type === 'cylinder') && c.a && c.b) {
      const ax = c.a[0], ay = c.a[1], az = c.a[2];
      const bx = c.b[0], by = c.b[1], bz = c.b[2];
      const r = c.radius || 0;
      const margin = r + best;
      if (px < Math.min(ax, bx) - margin || px > Math.max(ax, bx) + margin) continue;
      if (py < Math.min(ay, by) - margin || py > Math.max(ay, by) + margin) continue;
      if (pz < Math.min(az, bz) - margin || pz > Math.max(az, bz) + margin) continue;
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const abLen2 = abx * abx + aby * aby + abz * abz;
      let t = 0;
      if (abLen2 > 1e-8) {
        t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLen2;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const cx = ax + abx * t, cy = ay + aby * t, cz = az + abz * t;
      d = Math.hypot(px - cx, py - cy, pz - cz) - r;
    }

    if (d < best) best = Math.max(0, d);
  }
  return best < maxSearchM ? best : Infinity;
}

/**
 * Pure gating helper: Freestyle Flow HUD is shown only when enabled and
 * NOT in a race, training drill, or timed Freestyle Trickline run.
 */
export function shouldShowFreestyleFlow({
  enabled = true,
  raceActive = false,
  trainingActive = false,
  tricklineActive = false,
} = {}) {
  return !!enabled && !raceActive && !trainingActive && !tricklineActive;
}

// ---------------------------------------------------------------------------
// Unobtrusive toggleable HUD pill (Free Flight only; hidden during races)
// ---------------------------------------------------------------------------

let _pillEl = null;
let _stylesInjected = false;
let _enabled = true;

function loadEnabledPref(storage) {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return true;
  try {
    const v = s.getItem(LS_KEY_FREESTYLE_FLOW);
    return v === null ? true : v !== '0';
  } catch {
    return true;
  }
}

function saveEnabledPref(val, storage) {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!s) return;
  try { s.setItem(LS_KEY_FREESTYLE_FLOW, val ? '1' : '0'); } catch { /* quota */ }
}

export function isFreestyleFlowEnabled() {
  return _enabled;
}

export function setFreestyleFlowEnabled(val) {
  _enabled = !!val;
  saveEnabledPref(_enabled);
  if (!_enabled && _pillEl) _pillEl.style.display = 'none';
  return _enabled;
}

export function toggleFreestyleFlow() {
  return setFreestyleFlowEnabled(!_enabled);
}

function _injectFlowStyles() {
  if (_stylesInjected || typeof document === 'undefined') return;
  _stylesInjected = true;
  const style = document.createElement('style');
  style.id = 'freestyle-flow-styles';
  style.textContent = `
    #freestyle-flow-pill {
      position: fixed;
      top: 38px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 40;
      display: none;
      align-items: center;
      gap: 10px;
      padding: 5px 12px;
      background: rgba(15, 19, 26, 0.80);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(94, 234, 212, 0.28);
      border-radius: 999px;
      font-family: var(--ui-font-sans, system-ui, sans-serif);
      font-size: 11.5px;
      color: #e2e8f0;
      pointer-events: none;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      transition: opacity 0.18s ease, border-color 0.18s ease;
    }
    #freestyle-flow-pill .ff-trick {
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #5eead4;
    }
    #freestyle-flow-pill .ff-mult {
      font-family: var(--ui-font-mono, monospace);
      font-weight: 700;
      font-size: 11px;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(94, 234, 212, 0.16);
      color: #5eead4;
    }
    #freestyle-flow-pill .ff-score {
      font-family: var(--ui-font-mono, monospace);
      color: #cbd5e1;
      font-size: 11px;
    }
    #freestyle-flow-pill .ff-prox-track {
      width: 34px;
      height: 4px;
      border-radius: 2px;
      background: rgba(148, 163, 184, 0.22);
      overflow: hidden;
    }
    #freestyle-flow-pill .ff-prox-fill {
      height: 100%;
      width: 0%;
      background: #34d399;
      transition: width 0.08s linear;
    }
    body.hud-hidden #freestyle-flow-pill { display: none !important; }
  `;
  document.head.appendChild(style);
}

export function initFreestyleFlowHud() {
  _enabled = loadEnabledPref();
  if (typeof document === 'undefined' || _pillEl) return _pillEl;
  _injectFlowStyles();
  const el = document.createElement('div');
  el.id = 'freestyle-flow-pill';
  el.innerHTML = `
    <span class="ff-trick">FLOW</span>
    <span class="ff-mult">1×</span>
    <span class="ff-score">0 pts</span>
    <span class="ff-prox-track" title="Proximity flow"><span class="ff-prox-fill"></span></span>
  `;
  const container = document.getElementById('ui-overlay') || document.body;
  container.appendChild(el);
  _pillEl = el;
  return _pillEl;
}

export function updateFreestyleFlowHud(flowState, { visible = false } = {}) {
  if (!_pillEl) return;
  if (!visible || !_enabled || !flowState) {
    _pillEl.style.display = 'none';
    return;
  }
  const hasActivity = flowState.score > 0 || flowState.lastTrick || flowState.proximityProgress > 0.18;
  if (!hasActivity) {
    _pillEl.style.display = 'none';
    return;
  }
  _pillEl.style.display = 'flex';
  const trickEl = _pillEl.querySelector('.ff-trick');
  const multEl = _pillEl.querySelector('.ff-mult');
  const scoreEl = _pillEl.querySelector('.ff-score');
  const proxEl = _pillEl.querySelector('.ff-prox-fill');

  if (flowState.lastTrick) {
    trickEl.textContent = `${flowState.lastTrick.label} +${flowState.lastTrick.points}`;
    trickEl.style.color = flowState.lastTrick.accent || '#5eead4';
    _pillEl.style.borderColor = `${flowState.lastTrick.accent || '#5eead4'}66`;
  } else if (flowState.proximityProgress > 0.18) {
    trickEl.textContent = 'PROXIMITY';
    trickEl.style.color = '#34d399';
    _pillEl.style.borderColor = 'rgba(52, 211, 153, 0.45)';
  } else {
    trickEl.textContent = 'FLOW';
    trickEl.style.color = '#94a3b8';
    _pillEl.style.borderColor = 'rgba(148, 163, 184, 0.24)';
  }
  multEl.textContent = `${flowState.multiplier}×`;
  multEl.style.display = flowState.combo > 1 ? '' : 'none';
  scoreEl.textContent = `${flowState.score} pts`;
  proxEl.style.width = `${Math.round(flowState.proximityProgress * 100)}%`;
}
