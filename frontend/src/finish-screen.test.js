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
    expect(el.childNodes[1].style.color).toBe('#00e0ff');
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
    const courseCtx = { courseName: 'Loop', gates: [1, 2], modeConfig: { mode: 'n_laps' }, tiers: { gold: 1 } };
    showFinishScreen({ ...baseResult, courseCtx }, onDismiss);
    const retryBtn = findButtons(document.body.childNodes[0]).find((b) => b.textContent === 'Retry this course');
    retryBtn._fire('click', { stopPropagation() {} });
    expect(armRace).toHaveBeenCalledWith('Loop', [1, 2], { mode: 'n_laps' }, { gold: 1 });
    expect(onDismiss).not.toHaveBeenCalled();
    // Overlay was removed (re-armed, not freed).
    expect(document.body.childNodes.length).toBe(0);
  });

  it('Next button calls window.fpvOpenCoursePicker and does NOT call onDismiss', () => {
    const onDismiss = vi.fn();
    const openPicker = vi.fn();
    window.fpvOpenCoursePicker = openPicker;
    const courseCtx = { courseName: 'C', gates: [], modeConfig: {}, tiers: null };
    showFinishScreen({ ...baseResult, courseCtx }, onDismiss);
    const nextBtn = findButtons(document.body.childNodes[0]).find((b) => b.textContent === 'Next course…');
    nextBtn._fire('click', { stopPropagation() {} });
    expect(openPicker).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Auto-dismiss timer + keydown wiring/cleanup
// ---------------------------------------------------------------------------

describe('auto-dismiss timer', () => {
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
});
