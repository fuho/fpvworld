// signal-vfx.js
// Canvas-2D overlay that fires a sync-loss visual over the FPV feed when
// the video link is critically weak. Drawn directly on a 2D canvas that sits
// above the WebGL canvas (same pattern as osd.js).
//
// initSignalVfx()   — call once from main.js init
// updateSignalVfx(signal, cameraMode, dt) — call each frame; no-op unless fpv mode + weak signal

let canvas = null;
let ctx2d = null;
let _blinkT = 0;

export function initSignalVfx() {
  // guard: only in browser
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  canvas = document.getElementById('signal-vfx-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'signal-vfx-canvas';
    Object.assign(canvas.style, {
      position: 'absolute',
      top: '26px',
      left: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '14',  // below OSD (15) but above WebGL
    });
    const overlay = document.getElementById('ui-overlay') || document.body;
    overlay.appendChild(canvas);
  }
  ctx2d = canvas.getContext('2d');
  _resizeVfx();
  window.addEventListener('resize', _resizeVfx);
}

function _resizeVfx() {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round((window.innerHeight - 26) * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight - 26}px`;
}

// Signal thresholds for the visual.
// >0.3: clean (clear overlay)
// 0.15–0.3: mild static — faint scanlines/grain overlay
// <0.15: heavy breakup — blink to static, brief blue flash, black bars
export function updateSignalVfx(signal, cameraMode, dt) {
  if (!ctx2d || !canvas) return;
  _blinkT += dt || 0;

  // Only show in FPV mode (or no-filter pass — still show if fpv camera)
  if (cameraMode !== 'fpv') {
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }

  const w = canvas.width;
  const h = canvas.height;
  ctx2d.clearRect(0, 0, w, h);

  const s = Math.max(0, Math.min(1, signal ?? 1));

  if (s >= 0.30) return; // link is fine, no overlay

  // Mild degradation: faint horizontal scanlines + subtle grain
  if (s >= 0.15) {
    const alpha = (0.30 - s) / 0.15 * 0.25; // 0..0.25
    ctx2d.fillStyle = `rgba(0,0,0,${alpha.toFixed(3)})`;
    // Every 4px a dark scanline
    for (let y = 0; y < h; y += 4) {
      ctx2d.fillRect(0, y, w, 1);
    }
    return;
  }

  // Heavy breakup (s < 0.15): use a blink at ~4 Hz
  // Phase: 0=static, 1=black, briefly flash blue on the way to static
  const phase = (_blinkT * 4.0) % 1.0; // 0..1 cycle at 4 Hz
  if (phase < 0.35) {
    // Static frame: fill with grey noise pattern via a few random horizontal bars
    ctx2d.fillStyle = `rgba(180,180,180,0.55)`;
    ctx2d.fillRect(0, 0, w, h);
    // Dark horizontal tears
    const N = 8 + Math.floor(s * 5);
    for (let i = 0; i < N; i++) {
      const ty = Math.floor(((Math.sin(_blinkT * 17.3 + i * 2.7) * 0.5 + 0.5)) * h);
      const th = 2 + Math.floor(Math.abs(Math.sin(_blinkT * 5 + i)) * 8);
      ctx2d.fillStyle = `rgba(0,0,0,0.8)`;
      ctx2d.fillRect(0, ty, w, th);
    }
  } else if (phase < 0.50) {
    // Momentary blue tint (analog "going to blue" on loss)
    const a = (0.50 - phase) / 0.15 * 0.4;
    ctx2d.fillStyle = `rgba(20,20,180,${a.toFixed(3)})`;
    ctx2d.fillRect(0, 0, w, h);
  }
  // else: show through (black/clear) — the underlying WebGL already went dark
}
