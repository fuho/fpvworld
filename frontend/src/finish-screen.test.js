// Characterization tests for finish-screen.js — the post-race results overlay.
//
// finish-screen.js has zero prior coverage. It is the main post-race UX, so a
// silent regression here breaks the whole race-completion flow. These tests pin
// CURRENT behaviour (they do not assert what the screen *should* do, only what
// it *does* today): mode labels, the DNF render branch, the courseCtx-gated
// Retry/Next buttons, auto-dismiss timer wiring, keydown cleanup, and the
// idempotent hide path.
//
// The repo's vitest environment is `node` (no jsdom/happy-dom installed — see
// test-setup.js), so we hand-roll a minimal DOM. The stub records the tree that
// _buildOverlay constructs, which lets us characterize the internal helpers
// (_modeLabel, _buildOverlay) through the public showFinishScreen() API without
// any production-code seam changes.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal DOM / window stub
// ---------------------------------------------------------------------------
//
// Supports exactly the surface finish-screen.js touches:
//   document.createElement / getElementById / body / head
//   element: id, style (Object.assign target), textContent, childNodes,
//            appendChild, removeChild, parentNode, addEventListener (records
//            listeners so we can fire clicks), and a test-only dispatch().
//   window.addEventListener / removeEventListener (keydown).

function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    style: {},
    childNodes: [],
    parentNode: null,
    _listeners: {},
    _text: '',
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text; },
    set(v) { this._text = v == null ? '' : String(v); },
  });
  el.appendChild = (child) => {
    child.parentNode = el;
    el.childNodes.push(child);
    return child;
  };
  el.removeChild = (child) => {
    const i = el.childNodes.indexOf(child);
    if (i >= 0) el.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  };
  el.addEventListener = (type, fn) => {
    (el._listeners[type] = el._listeners[type] || []).push(fn);
  };
  el.removeEventListener = (type, fn) => {
    const list = el._listeners[type];
    if (list) el._listeners[type] = list.filter((f) => f !== fn);
  };
  // Test-only: fire a recorded listener with an event object.
  el._fire = (type, ev = {}) => {
    (el._listeners[type] || []).forEach((fn) => fn(ev));
  };
  return el;
}

let installedById; // map for getElementById

function installDom() {
  installedById = new Map();
  const body = makeEl('body');
  const head = makeEl('head');
  const winListeners = {};

  global.document = {
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => installedById.get(id) || null,
    body,
    head,
  };
  global.window = {
    _listeners: winListeners,
    addEventListener: (type, fn) => {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    removeEventListener: (type, fn) => {
      const list = winListeners[type];
      if (list) winListeners[type] = list.filter((f) => f !== fn);
    },
    _fire: (type, ev = {}) => {
      // Snapshot so `{ once: true }`-style removal during dispatch is safe.
      (winListeners[type] || []).slice().forEach((fn) => fn(ev));
    },
  };
}

// Recursively collect textContent from a node tree (depth-first).
function allText(el) {
  let out = el._text || '';
  for (const c of el.childNodes) out += '\n' + allText(c);
  return out;
}

// Find descendant buttons by their textContent.
function findButtons(el, acc = []) {
  if (el.tagName === 'BUTTON') acc.push(el);
  for (const c of el.childNodes) findButtons(c, acc);
  return acc;
}

// ---------------------------------------------------------------------------
// Module under test (imported fresh per test so module-level overlay/timer
// state does not leak between cases).
// ---------------------------------------------------------------------------

let showFinishScreen;
let hideFinishScreen;
let computeSectorDeltas;
let formatSectorDeltaRow;

// Snapshot the globals installed by test-setup.js so we can restore them and
// not leak our richer stubs into sibling test files.
const _origDocument = global.document;
const _origWindow = global.window;

async function loadModule() {
  vi.resetModules();
  const mod = await import('./finish-screen.js');
  showFinishScreen = mod.showFinishScreen;
  hideFinishScreen = mod.hideFinishScreen;
  computeSectorDeltas = mod.computeSectorDeltas;
  formatSectorDeltaRow = mod.formatSectorDeltaRow;
}

const baseResult = {
  lapMs: 12345,
  isBest: false,
  deltaMs: null,
  mode: 'time_trial',
  lapCount: 1,
  leaderboard: [],
};

beforeEach(async () => {
  vi.useFakeTimers();
  installDom();
  await loadModule();
});

afterEach(() => {
  // Programmatic hide should be safe even if a test already dismissed.
  try { hideFinishScreen(); } catch { /* ignore */ }
  vi.clearAllTimers();
  vi.useRealTimers();
  // Restore the globals test-setup.js installed so sibling files are unaffected.
  global.document = _origDocument;
  if (_origWindow === undefined) delete global.window;
  else global.window = _origWindow;
});

// ---------------------------------------------------------------------------
// _modeLabel (exercised via the rendered MODE header)
// ---------------------------------------------------------------------------

describe('_modeLabel (via rendered header)', () => {
  it('renders "TIME TRIAL" for time_trial', () => {
    showFinishScreen({ ...baseResult, mode: 'time_trial' }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[0].textContent).toBe('TIME TRIAL');
  });

  it('renders "GATE RUSH" for gate_rush', () => {
    showFinishScreen({ ...baseResult, mode: 'gate_rush' }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[0].textContent).toBe('GATE RUSH');
  });

  it('renders "<n>-LAP RACE" for n_laps using lapCount', () => {
    showFinishScreen({ ...baseResult, mode: 'n_laps', lapCount: 5 }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[0].textContent).toBe('5-LAP RACE');
  });

  it('falls back to "TIME TRIAL" for an unknown mode', () => {
    showFinishScreen({ ...baseResult, mode: 'something_else' }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[0].textContent).toBe('TIME TRIAL');
  });
});

// ---------------------------------------------------------------------------
// Big-time vs DNF render branch
// ---------------------------------------------------------------------------

describe('time / DNF render branch', () => {
  it('shows the formatted lap time on a normal finish', () => {
    showFinishScreen({ ...baseResult, lapMs: 12345 }, () => {});
    const el = document.body.childNodes[0];
    // formatLapTime(12345) === '12.345'
    expect(el.childNodes[1].textContent).toBe('12.345');
    expect(el.childNodes[1].style.color).toBe('#f1f8ff');
  });

  it('shows the DNF reason and the red colour on a DNF', () => {
    showFinishScreen({ ...baseResult, dnf: true, dnfReason: 'TIMED OUT' }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[1].textContent).toBe('TIMED OUT');
    expect(el.childNodes[1].style.color).toBe('#ff4455');
    // Delta line reads "Race invalidated" on the DNF branch.
    expect(el.childNodes[2].textContent).toBe('Race invalidated');
  });

  it('defaults the DNF label to "DNF" when no reason is given', () => {
    showFinishScreen({ ...baseResult, dnf: true }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[1].textContent).toBe('DNF');
  });
});

// ---------------------------------------------------------------------------
// Delta / record badge
// ---------------------------------------------------------------------------

describe('delta badge', () => {
  it('shows "NEW RECORD!" when isBest', () => {
    showFinishScreen({ ...baseResult, isBest: true }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('NEW RECORD!');
  });

  it('shows the first-run message when deltaMs is null and not best', () => {
    showFinishScreen({ ...baseResult, isBest: false, deltaMs: null }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('First run — no comparison yet');
  });

  it('shows a positive (slower) delta in red', () => {
    showFinishScreen({ ...baseResult, deltaMs: 1500 }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[2].textContent).toBe('+1.500');
    expect(el.childNodes[2].style.color).toBe('#ff4455');
  });

  it('shows a negative (faster) non-best delta in green', () => {
    showFinishScreen({ ...baseResult, deltaMs: -750 }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[2].textContent).toBe('-0.750');
    expect(el.childNodes[2].style.color).toBe('#00ff88');
  });

  // BUG: a dead-heat tie (deltaMs === 0, not flagged isBest) was rendered with
  // the green "improvement" colour (#00ff88) — the same colour as NEW RECORD!
  // and faster sectors. A tie is not an improvement; it should read as neutral,
  // matching this file's own sector-split convention (#7a9cc2 for a 0 delta).
  // The previous `positive = deltaMs > 0` split lumped 0 in with the faster case.
  it('shows a tie (deltaMs === 0) in neutral colour, not green', () => {
    showFinishScreen({ ...baseResult, isBest: false, deltaMs: 0 }, () => {});
    const el = document.body.childNodes[0];
    expect(el.childNodes[2].textContent).toBe('±0.000');
    expect(el.childNodes[2].style.color).toBe('#7a9cc2');
  });
});

// ---------------------------------------------------------------------------
// courseCtx-gated Retry / Next buttons
// ---------------------------------------------------------------------------

describe('action buttons (courseCtx gating)', () => {
  it('renders only Continue when courseCtx is undefined', () => {
    showFinishScreen({ ...baseResult }, () => {});
    const buttons = findButtons(document.body.childNodes[0]).map((b) => b.textContent);
    expect(buttons).toEqual(['Continue']);
  });

  it('renders Retry + Next + Continue when courseCtx present (normal finish)', () => {
    const courseCtx = { courseName: 'C1', gates: [], modeConfig: {}, tiers: null };
    showFinishScreen({ ...baseResult, courseCtx }, () => {});
    const buttons = findButtons(document.body.childNodes[0]).map((b) => b.textContent);
    expect(buttons).toEqual(['Retry this course', 'Next course…', 'Continue']);
  });

  it('renders Retry + Continue but NOT Next on a DNF with courseCtx', () => {
    const courseCtx = { courseName: 'C1', gates: [], modeConfig: {}, tiers: null };
    showFinishScreen({ ...baseResult, dnf: true, courseCtx }, () => {});
    const buttons = findButtons(document.body.childNodes[0]).map((b) => b.textContent);
    expect(buttons).toEqual(['Retry this course', 'Continue']);
  });

  it('Continue button fires onDismiss', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    const [continueBtn] = findButtons(document.body.childNodes[0]);
    continueBtn._fire('click', { stopPropagation() {} });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('Retry button calls window.fpvArmRace with the course context and does NOT call onDismiss', () => {
    const onDismiss = vi.fn();
    const armRace = vi.fn();
    window.fpvArmRace = armRace;
    const courseCtx = { courseName: 'Loop', gates: [1, 2], modeConfig: { mode: 'n_laps' }, tiers: { gold: 1 }, theme: 0x33aaff };
    showFinishScreen({ ...baseResult, courseCtx }, onDismiss);
    const retryBtn = findButtons(document.body.childNodes[0]).find((b) => b.textContent === 'Retry this course');
    retryBtn._fire('click', { stopPropagation() {} });
    expect(armRace).toHaveBeenCalledWith('Loop', [1, 2], { mode: 'n_laps' }, { gold: 1 }, 0x33aaff);
    expect(onDismiss).not.toHaveBeenCalled();
    // Overlay was removed (re-armed, not freed).
    expect(document.body.childNodes.length).toBe(0);
  });

  it('Retry keeps the editor terrain and infrastructure after a crash', () => {
    window.fpvArmRace = vi.fn();
    const world = { terrain: {}, infrastructure: {} };
    const courseCtx = { courseName: 'Valley', gates: [], modeConfig: {}, world };
    showFinishScreen({ ...baseResult, courseCtx, dnf: true }, vi.fn());
    const retry = findButtons(document.body.childNodes[0]).find(b => b.textContent === 'Retry this course');
    retry._fire('click', { stopPropagation() {} });
    expect(window.fpvArmRace.mock.calls[0][5]).toBe(world);
  });

  it('Next button ends the previous race before opening the picker', () => {
    const onDismiss = vi.fn();
    const openPicker = vi.fn();
    window.fpvOpenCoursePicker = openPicker;
    const courseCtx = { courseName: 'C', gates: [], modeConfig: {}, tiers: null };
    showFinishScreen({ ...baseResult, courseCtx }, onDismiss);
    const nextBtn = findButtons(document.body.childNodes[0]).find((b) => b.textContent === 'Next course…');
    nextBtn._fire('click', { stopPropagation() {} });
    expect(openPicker).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss.mock.invocationCallOrder[0]).toBeLessThan(openPicker.mock.invocationCallOrder[0]);
  });
});

// ---------------------------------------------------------------------------
// Auto-dismiss timer + keydown wiring/cleanup
// ---------------------------------------------------------------------------

describe('auto-dismiss timer', () => {
  it('keeps actionable results visible through Tab and idle time until Escape', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult, courseCtx: { courseName: 'Valley', gates: [] } }, onDismiss);
    window._fire('keydown', { key: 'Tab' });
    vi.advanceTimersByTime(60000);
    expect(onDismiss).not.toHaveBeenCalled();
    window._fire('keydown', { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('calls onDismiss after 8000ms', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(7999);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    // Overlay removed after auto-dismiss.
    expect(document.body.childNodes.length).toBe(0);
  });

  it('does not fire onDismiss again after a manual dismiss clears the timer', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    const [continueBtn] = findButtons(document.body.childNodes[0]);
    continueBtn._fire('click', { stopPropagation() {} });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(8000);
    expect(onDismiss).toHaveBeenCalledTimes(1); // timer was cleared on dismiss
  });
});

describe('keydown handler', () => {
  it('a non-modifier keypress dismisses and calls onDismiss', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    window._fire('keydown', { key: 'a' });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('ignores bare modifier keys (Shift/Control/Alt/Meta)', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    window._fire('keydown', { key: 'Shift' });
    window._fire('keydown', { key: 'Control' });
    window._fire('keydown', { key: 'Alt' });
    window._fire('keydown', { key: 'Meta' });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(document.body.childNodes.length).toBe(1); // still showing
  });

  it('removes the keydown listener on hide', () => {
    showFinishScreen({ ...baseResult }, () => {});
    expect((window._listeners.keydown || []).length).toBe(1);
    hideFinishScreen();
    expect((window._listeners.keydown || []).length).toBe(0);
  });

  // BUG: the keydown listener was registered with { once: true }. The handler
  // returns early on bare modifier keys (Shift/Ctrl/Alt/Meta) WITHOUT dismissing,
  // but { once: true } removes the listener after the very first keydown event —
  // including an ignored modifier tap. Result: after a stray Shift/Ctrl press,
  // the "press any key to continue" keyboard path is silently dead.
  //
  // The hand-rolled stub above does not honor { once: true }, so it masks this.
  // Use a real EventTarget as `window` to exercise the actual browser semantics.
  it('still dismisses on a real key after an ignored modifier tap (once:true regression)', () => {
    const realWindow = new EventTarget();
    // Preserve the few non-event-listener props finish-screen reads off window.
    realWindow.fpvArmRace = undefined;
    realWindow.fpvOpenCoursePicker = undefined;
    global.window = realWindow;

    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);

    // User taps Shift (must be ignored, no dismiss)…
    realWindow.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Shift' }));
    expect(onDismiss).not.toHaveBeenCalled();

    // …then presses a real key — this MUST dismiss.
    realWindow.dispatchEvent(Object.assign(new Event('keydown'), { key: 'a' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Backdrop click
// ---------------------------------------------------------------------------

describe('backdrop click', () => {
  it('dismisses when the click target is the overlay itself', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    const el = document.body.childNodes[0];
    el._fire('click', { target: el });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does not dismiss when the click target is a child', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    const el = document.body.childNodes[0];
    el._fire('click', { target: el.childNodes[0] });
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// hideFinishScreen idempotency + showFinishScreen replacing a prior instance
// ---------------------------------------------------------------------------

describe('hideFinishScreen', () => {
  it('is safe to call twice (idempotent) and does not call onDismiss', () => {
    const onDismiss = vi.fn();
    showFinishScreen({ ...baseResult }, onDismiss);
    expect(() => {
      hideFinishScreen();
      hideFinishScreen();
    }).not.toThrow();
    // hideFinishScreen passes null — onDismiss must NOT fire.
    expect(onDismiss).not.toHaveBeenCalled();
    expect(document.body.childNodes.length).toBe(0);
  });

  it('is safe to call when nothing is shown', () => {
    expect(() => hideFinishScreen()).not.toThrow();
  });
});

describe('showFinishScreen replaces a prior instance', () => {
  it('cleans up the previous overlay before mounting a new one', () => {
    showFinishScreen({ ...baseResult, mode: 'gate_rush' }, () => {});
    showFinishScreen({ ...baseResult, mode: 'time_trial' }, () => {});
    // Only one overlay present, and it is the second one.
    expect(document.body.childNodes.length).toBe(1);
    expect(document.body.childNodes[0].childNodes[0].textContent).toBe('TIME TRIAL');
  });
});

// ---------------------------------------------------------------------------
// Container selection: prefers #ui-overlay over document.body
// ---------------------------------------------------------------------------

describe('container selection', () => {
  it('mounts into #ui-overlay when present', () => {
    const uiOverlay = makeEl('div');
    uiOverlay.id = 'ui-overlay';
    installedById.set('ui-overlay', uiOverlay);
    showFinishScreen({ ...baseResult }, () => {});
    expect(uiOverlay.childNodes.length).toBe(1);
    expect(document.body.childNodes.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Leaderboard rendering (caps at MAX_LB_ROWS = 3)
// ---------------------------------------------------------------------------

describe('leaderboard', () => {
  it('renders at most 3 rows and pads names/ranks', () => {
    const leaderboard = [
      { name: 'Ada', lapMs: 1000 },
      { name: 'Bob', lapMs: 2000 },
      { name: 'Cy', lapMs: 3000 },
      { name: 'Dee', lapMs: 4000 }, // should be dropped (cap 3)
    ];
    showFinishScreen({ ...baseResult, leaderboard }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('LEADERBOARD');
    expect(text).toContain('Ada');
    expect(text).toContain('Bob');
    expect(text).toContain('Cy');
    expect(text).not.toContain('Dee');
  });

  it('omits the leaderboard section when empty', () => {
    showFinishScreen({ ...baseResult, leaderboard: [] }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).not.toContain('LEADERBOARD');
  });
});

// ---------------------------------------------------------------------------
// computeSectorDeltas — pure helper
// ---------------------------------------------------------------------------

describe('computeSectorDeltas', () => {
  it('returns empty array for non-array inputs', () => {
    expect(computeSectorDeltas(null, [1000])).toEqual([]);
    expect(computeSectorDeltas([1000], null)).toEqual([]);
    expect(computeSectorDeltas(undefined, undefined)).toEqual([]);
  });

  it('returns empty array when either input is empty', () => {
    expect(computeSectorDeltas([], [1000])).toEqual([]);
    expect(computeSectorDeltas([1000], [])).toEqual([]);
  });

  it('returns empty array when arrays have different lengths', () => {
    expect(computeSectorDeltas([1000, 2000], [1000])).toEqual([]);
  });

  it('computes sector times from cumulative splits (3 sectors)', () => {
    // current: 1.0s, 2.0s (1.0s sector), 3.0s (1.0s sector)
    // pb:      1.1s, 2.2s (1.1s sector), 3.3s (1.1s sector)
    const current = [1000, 2000, 3000];
    const pb      = [1100, 2200, 3300];
    const result  = computeSectorDeltas(current, pb);
    expect(result.length).toBe(3);
    // Sector 1: 1000 vs 1100 → sectorMs=1000, deltaMs=-100, faster=true
    expect(result[0]).toEqual({ sector: 1, sectorMs: 1000, deltaMs: -100, faster: true });
    // Sector 2: 1000 vs 1100 → sectorMs=1000, deltaMs=-100, faster=true
    expect(result[1]).toEqual({ sector: 2, sectorMs: 1000, deltaMs: -100, faster: true });
    // Sector 3: 1000 vs 1100 → sectorMs=1000, deltaMs=-100, faster=true
    expect(result[2]).toEqual({ sector: 3, sectorMs: 1000, deltaMs: -100, faster: true });
  });

  it('marks sectors slower than PB as faster=false and positive deltaMs', () => {
    // current[0]=1200 vs pb[0]=1000 → slower by 200ms
    const result = computeSectorDeltas([1200], [1000]);
    expect(result[0].faster).toBe(false);
    expect(result[0].deltaMs).toBe(200);
  });

  it('marks sectors equal to PB as faster=false and deltaMs=0', () => {
    const result = computeSectorDeltas([1000], [1000]);
    expect(result[0].faster).toBe(false);
    expect(result[0].deltaMs).toBe(0);
  });

  it('handles single-sector course (1 gate)', () => {
    const result = computeSectorDeltas([5000], [5500]);
    expect(result.length).toBe(1);
    expect(result[0]).toEqual({ sector: 1, sectorMs: 5000, deltaMs: -500, faster: true });
  });

  it('sector numbers are 1-based', () => {
    const result = computeSectorDeltas([1000, 2000], [1000, 2000]);
    expect(result.map((r) => r.sector)).toEqual([1, 2]);
  });
});

// ---------------------------------------------------------------------------
// formatSectorDeltaRow — pure helper
// ---------------------------------------------------------------------------

describe('formatSectorDeltaRow', () => {
  it('formats a faster sector correctly', () => {
    const row = { sector: 2, sectorMs: 1000, deltaMs: -500, faster: true };
    const str = formatSectorDeltaRow(row);
    // Must mention sector number, formatted time, and negative delta
    expect(str).toContain('S2:');
    expect(str).toContain('-0.500');
  });

  it('formats a slower sector correctly', () => {
    const row = { sector: 1, sectorMs: 1500, deltaMs: 300, faster: false };
    const str = formatSectorDeltaRow(row);
    expect(str).toContain('S1:');
    expect(str).toContain('+0.300');
  });

  it('formats a zero-delta sector with ±0.000 (no change vs PB)', () => {
    // Equal to PB — neither faster nor slower, shows ±0.000.
    const row = { sector: 3, sectorMs: 2000, deltaMs: 0, faster: false };
    const str = formatSectorDeltaRow(row);
    expect(str).toContain('S3:');
    expect(str).toContain('±0.000');
  });

  it('includes the formatted lap time in the output', () => {
    // 1234 ms → "1.234"
    const row = { sector: 1, sectorMs: 1234, deltaMs: -100, faster: true };
    const str = formatSectorDeltaRow(row);
    expect(str).toContain('1.234');
  });
});

// ---------------------------------------------------------------------------
// Sector splits DOM rendering
// ---------------------------------------------------------------------------

describe('sector splits section', () => {
  it('renders SECTOR SPLITS header and rows when both current and pb splits present', () => {
    const splits = { current: [1000, 2000, 3000], pb: [1100, 2200, 3300] };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('SECTOR SPLITS');
    expect(text).toContain('S1:');
    expect(text).toContain('S2:');
    expect(text).toContain('S3:');
  });

  it('omits SECTOR SPLITS when splits is not provided', () => {
    showFinishScreen({ ...baseResult }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).not.toContain('SECTOR SPLITS');
  });

  it('omits SECTOR SPLITS when splits.pb is empty (no prior PB)', () => {
    const splits = { current: [1000, 2000], pb: [] };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).not.toContain('SECTOR SPLITS');
  });

  it('omits SECTOR SPLITS when current and pb have different lengths (layout mismatch)', () => {
    const splits = { current: [1000, 2000, 3000], pb: [1000, 2000] };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).not.toContain('SECTOR SPLITS');
  });

  it('omits SECTOR SPLITS on a DNF even if splits are provided', () => {
    const splits = { current: [1000, 2000], pb: [1100, 2200] };
    showFinishScreen({ ...baseResult, dnf: true, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).not.toContain('SECTOR SPLITS');
  });

  it('shows faster sector delta in green (#00ff88) and slower in red (#ff4455)', () => {
    // Sector 1: current faster (sectorMs=900 vs pb=1000 → delta=-100, green)
    // Sector 2: current slower (sectorMs=1200 vs pb=1000 → delta=+200, red)
    const splits = { current: [900, 2100], pb: [1000, 2000] };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const overlay = document.body.childNodes[0];
    // Walk the tree to find the delta spans inside the sector section.
    function findSpansWithColor(el, acc = []) {
      if (el.tagName === 'SPAN' && el.style && el.style.color) acc.push(el);
      for (const c of el.childNodes) findSpansWithColor(c, acc);
      return acc;
    }
    const spans = findSpansWithColor(overlay);
    // Filter to the two sector delta spans (the only color-coded spans in the tree).
    const sectorDeltaSpans = spans.filter(
      (s) => s.style.color === '#00ff88' || s.style.color === '#ff4455',
    );
    // At least one green span (faster S1) and one red span (slower S2).
    expect(sectorDeltaSpans.some((s) => s.style.color === '#00ff88')).toBe(true);
    expect(sectorDeltaSpans.some((s) => s.style.color === '#ff4455')).toBe(true);
  });

  it('renders the correct number of sector rows for a 5-sector course', () => {
    // 5 cumulative splits → 5 sector rows (S1 through S5).
    const splits = {
      current: [1000, 2000, 3000, 4000, 5000],
      pb:      [1050, 2100, 3150, 4200, 5250],
    };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('S1:');
    expect(text).toContain('S2:');
    expect(text).toContain('S3:');
    expect(text).toContain('S4:');
    expect(text).toContain('S5:');
    // Sector 6 must NOT appear — we only have 5 sectors.
    expect(text).not.toContain('S6:');
  });

  it('sector time labels contain the formatted lap time for each sector', () => {
    // Single sector: 1234 ms → "1.234" should appear in the DOM label.
    const splits = { current: [1234], pb: [1300] };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('1.234');
  });
});

// ---------------------------------------------------------------------------
// End-to-end behavioral scenario: realistic race finish with existing PB
// ---------------------------------------------------------------------------

describe('sector splits — realistic race finish with PB', () => {
  // Simulates a 4-gate course where the pilot beats sectors 1 and 3 but loses
  // sectors 2 and 4 vs their PB. The net delta is negative (new PB overall)
  // but individual sector comparisons must show green/red correctly.
  //
  // current cumulative:  1000, 2200, 3100, 4400  (total 4.400s)
  // pb cumulative:       1050, 2100, 3200, 4350  (total 4.350s) → not a new PB overall
  //
  // Sector times:
  //   S1: current=1000  pb=1050 → delta=-50  (faster, green)
  //   S2: current=1200  pb=1050 → delta=+150 (slower, red)
  //   S3: current=900   pb=1100 → delta=-200 (faster, green)
  //   S4: current=1300  pb=1150 → delta=+150 (slower, red)

  const CURRENT = [1000, 2200, 3100, 4400];
  const PB      = [1050, 2150, 3250, 4400];

  it('computeSectorDeltas produces correct deltas for a mixed-sector run', () => {
    const rows = computeSectorDeltas(CURRENT, PB);
    expect(rows.length).toBe(4);

    // S1: 1000 − 1050 = −50, faster
    expect(rows[0]).toMatchObject({ sector: 1, sectorMs: 1000, deltaMs: -50, faster: true });
    // S2: (2200−1000) − (2150−1050) = 1200 − 1100 = +100, slower
    expect(rows[1]).toMatchObject({ sector: 2, sectorMs: 1200, deltaMs: 100, faster: false });
    // S3: (3100−2200) − (3250−2150) = 900 − 1100 = −200, faster
    expect(rows[2]).toMatchObject({ sector: 3, sectorMs: 900, deltaMs: -200, faster: true });
    // S4: (4400−3100) − (4400−3250) = 1300 − 1150 = +150, slower
    expect(rows[3]).toMatchObject({ sector: 4, sectorMs: 1300, deltaMs: 150, faster: false });
  });

  it('all four sector labels appear in the finish screen DOM', () => {
    const splits = { current: CURRENT, pb: PB };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('SECTOR SPLITS');
    expect(text).toContain('S1:');
    expect(text).toContain('S2:');
    expect(text).toContain('S3:');
    expect(text).toContain('S4:');
  });

  it('faster sectors show green color and slower show red in the DOM', () => {
    const splits = { current: CURRENT, pb: PB };
    showFinishScreen({ ...baseResult, splits }, () => {});
    const overlay = document.body.childNodes[0];

    function collectColoredSpans(el, acc = []) {
      if (el.tagName === 'SPAN' && el.style && el.style.color) acc.push(el);
      for (const c of el.childNodes) collectColoredSpans(c, acc);
      return acc;
    }
    const spans = collectColoredSpans(overlay).filter(
      (s) => s.style.color === '#00ff88' || s.style.color === '#ff4455',
    );
    // S1 and S3 are faster → green; S2 and S4 are slower → red.
    const greens = spans.filter((s) => s.style.color === '#00ff88');
    const reds   = spans.filter((s) => s.style.color === '#ff4455');
    expect(greens.length).toBeGreaterThanOrEqual(2);
    expect(reds.length).toBeGreaterThanOrEqual(2);
  });

  it('zero-delta sector (equal to PB) shows neutral color (#7a9cc2)', () => {
    // Both arrays identical → all sectors delta=0, all neutral.
    const same = [1000, 2000, 3000];
    showFinishScreen({ ...baseResult, splits: { current: same, pb: same } }, () => {});
    const overlay = document.body.childNodes[0];

    function collectColoredSpans(el, acc = []) {
      if (el.tagName === 'SPAN' && el.style && el.style.color) acc.push(el);
      for (const c of el.childNodes) collectColoredSpans(c, acc);
      return acc;
    }
    const neutralSpans = collectColoredSpans(overlay).filter(
      (s) => s.style.color === '#7a9cc2',
    );
    // All 3 delta spans must be neutral (equal to PB).
    expect(neutralSpans.length).toBeGreaterThanOrEqual(3);
  });

  it('finish screen sector splits survive a hide/show cycle without leaking state', () => {
    const splits = { current: CURRENT, pb: PB };
    // Show, then hide, then show again — the second show must still work.
    showFinishScreen({ ...baseResult, splits }, () => {});
    hideFinishScreen();
    showFinishScreen({ ...baseResult, splits }, () => {});
    const text = allText(document.body.childNodes[0]);
    expect(text).toContain('SECTOR SPLITS');
    expect(text).toContain('S4:');
  });
});
