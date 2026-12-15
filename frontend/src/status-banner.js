// Tiny non-blocking banner stack for transient/sticky status messages, e.g.
// "Controller disconnected — keyboard active" or a one-time "mappings not
// saved" toast. Framework-free DOM, mounted in #ui-overlay, styled to match
// the existing panels (dark translucent pill, monospace).
//
// Two modes per id:
//   showBanner(id, msg)      sticky until clearBanner(id) — used for state
//                            (gamepad disconnected) that resolves on its own.
//   flashBanner(id, msg, ms) auto-dismissing toast — used for one-off events
//                            (a failed localStorage save).

let containerEl = null;
const banners = new Map(); // id -> { el, timer }

function ensureContainer() {
  if (containerEl) return containerEl;
  containerEl = document.createElement('div');
  containerEl.id = 'status-banner-stack';
  Object.assign(containerEl.style, {
    position: 'fixed',
    bottom: '94px',
    width: 'min(460px, calc(100vw - 32px))',
    textAlign: 'center',
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '6px',
    zIndex: '60',
    pointerEvents: 'none',
  });
  const overlay = document.getElementById('ui-overlay') || document.body;
  overlay.appendChild(containerEl);
  return containerEl;
}

function makeEl(msg) {
  const el = document.createElement('div');
  el.textContent = msg;
  Object.assign(el.style, {
    background: 'rgba(40, 24, 16, 0.92)',
    border: '1px solid rgba(255, 170, 0, 0.5)',
    borderRadius: '6px',
    padding: '5px 12px',
    color: '#ffcc66',
    fontFamily: 'var(--ui-font-sans, system-ui)',
    fontSize: '13px',
    boxShadow: '0 2px 12px rgba(0,0,0,0.5)',
    pointerEvents: 'none',
  });
  return el;
}

// Show (or update) a sticky banner identified by `id`. Re-showing the same id
// just updates the text rather than stacking duplicates.
export function showBanner(id, msg) {
  ensureContainer();
  let entry = banners.get(id);
  if (entry) {
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    entry.el.textContent = msg;
    return;
  }
  const el = makeEl(msg);
  containerEl.appendChild(el);
  banners.set(id, { el, timer: null });
}

export function clearBanner(id) {
  const entry = banners.get(id);
  if (!entry) return;
  if (entry.timer) clearTimeout(entry.timer);
  entry.el.remove();
  banners.delete(id);
}

// Show a banner that auto-dismisses after `ms`. Reuses the same id slot, so a
// repeated event refreshes the timer instead of stacking.
export function flashBanner(id, msg, ms = 5000) {
  showBanner(id, msg);
  const entry = banners.get(id);
  if (entry) {
    entry.timer = setTimeout(() => clearBanner(id), ms);
  }
}
