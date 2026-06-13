// Fullscreen toggle. The Fullscreen API requires the request to run inside a
// user gesture (a keypress or a click) — deferring it through the per-frame
// action loop loses the transient activation, so this is wired DIRECTLY into a
// keydown listener and the menu item's click handler instead.

export function isFullscreen() {
  return !!document.fullscreenElement;
}

export function toggleFullscreen() {
  const p = document.fullscreenElement
    ? document.exitFullscreen?.()
    : document.documentElement.requestFullscreen?.();
  // A denied request rejects async; swallow it so it can't surface as a fatal.
  if (p && typeof p.catch === 'function') p.catch(() => {});
}

// Bind the F key straight to the toggle so the request fires within the gesture.
// Idempotent (HMR-safe). Mirrors input.js's "don't act while typing" guard.
export function initFullscreen() {
  if (window.__fpvFullscreenInit) return;
  window.__fpvFullscreenInit = true;
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.code === 'KeyF' && !e.repeat) {
      e.preventDefault();
      toggleFullscreen();
    }
  });
}
