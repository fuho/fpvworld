// Minimal UI refresh bus.
//
// The problem it solves: state lives in the engines (audio enabled, god mode,
// flight mode, …) and can be changed from several places — a hotkey, a gamepad
// switch, a menu click, a panel button. Any open menu dropdown or panel that
// *displays* that state needs to re-read it when it changes from elsewhere, or
// its checkmarks/sliders go stale (e.g. press "M" while the Audio menu + mixer
// are open and neither updates).
//
// Rather than wire every producer to every consumer, producers emit a single
// "something toggled" tick after a discrete action is handled, and any view
// that shows live state subscribes and re-syncs itself. Views stay the owners
// of *what* to refresh; the bus only says *when*. Cheap: it only fires on real
// discrete events (button/key/switch), never per render frame.

const listeners = new Set();

/// Subscribe a view's re-sync function. Returns an unsubscribe handle.
export function onUiRefresh(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/// Notify every subscriber that displayed state may have changed. A throwing
/// listener never blocks the others (a broken panel shouldn't freeze the menu).
export function emitUiRefresh() {
  for (const fn of listeners) {
    try { fn(); } catch (_) { /* a stale/broken view shouldn't break the rest */ }
  }
}
