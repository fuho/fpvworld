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
