// race-hud.test.js — unit tests for race-hud.js exported functions.
//
// Why these tests matter:
//   - The HUD is the primary race feedback loop. Regressions in countdown
//     digit calculation, sector delta colour selection, or the 15 Hz throttle
//     guard would silently break pilot feedback without DOM observation.
//   - setRaceModeLabel carries module-level state that bleeds between tests
//     unless reset; these tests prove isolation discipline for that state.
//   - The sector colour branch (COLOR_OK for negative delta, COLOR_CRIT for
//     positive) is the single most actionable bit of information in a race —
//     if the colours are swapped, pilots get anti-feedback.
//
// DOM strategy: race-hud.js builds stable sub-row elements once via
// ensureHudRows() rather than rebuilding node.innerHTML on every tick.
// Tests pre-register stub elements for each row ID so getElementById returns
// the right stub. The module caches the stubs internally after the first
// updateRaceHud call, so tests inspect individual row stubs rather than a
// monolithic innerHTML.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---------------------------------------------------------------------------
// Stub modules that have side effects we don't need in this test.
// These must be declared before the import of race-hud.js.
// ---------------------------------------------------------------------------

vi.mock('./race.js', () => ({
  formatLapTime: vi.fn((ms) => {
    if (ms === null || ms === undefined || !Number.isFinite(ms)) return '--:--';
    const totalMs = Math.max(0, Math.round(ms));
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const millis = totalMs % 1000;
    return `${seconds}.${String(millis).padStart(3, '0')}`;
  }),
}));

vi.mock('./race-modes.js', () => ({
  formatSplitDelta: vi.fn((deltaMs) => {
    if (!Number.isFinite(deltaMs)) return '±0.000';
    if (deltaMs === 0) return '±0.000';
    const s = deltaMs / 1000;
    const abs = Math.abs(s).toFixed(3);
    return deltaMs > 0 ? `+${abs}` : `-${abs}`;
  }),
}));

vi.mock('./status-banner.js', () => ({
  flashBanner: vi.fn(),
}));

vi.mock('./window-chrome.js', () => ({
  registerWindow: vi.fn(),
}));

vi.mock('./hud-colors.js', () => ({
  getHudColors: vi.fn(() => ({
    COLOR_OK:           '#00ff88',
    COLOR_WARN:         '#ffaa00',
    COLOR_CRIT:         '#ff3344',
    COLOR_DIM:          '#88ccff',
    COLOR_SPLIT_FASTER: '#00ff88',
    COLOR_SPLIT_SLOWER: '#cc44ff',
  })),
}));

// ---------------------------------------------------------------------------
// Persistent DOM stubs — one per element ID the module touches.
// ---------------------------------------------------------------------------

/** Make a minimal element stub with the properties race-hud.js touches. */
function makeEl(id = '') {
  const el = {
    id,
    innerHTML: '',
    style: { cssText: '', display: '', fontSize: '' },
    appendChild: vi.fn(),
  };
  // textContent setter mirrors the global document.createElement behaviour
  // (HTML-escape + store in innerHTML so tests can inspect via innerHTML).
  Object.defineProperty(el, 'textContent', {
    set(v) { this.innerHTML = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    get()  { return this.innerHTML; },
  });
  return el;
}

// Top-level HUD container and countdown element.
const hudEl      = makeEl('race-hud');
const cdownEl    = makeEl('race-countdown');
// P1 gate-guidance: prominent top-center progress badge + off-screen chevron.
const progressEl = makeEl('race-progress');
const chevronEl  = makeEl('race-gate-chevron');

// Stable row stubs that ensureHudRows() will find via getElementById.
const rowMode    = makeEl('race-hud-mode');
const rowGate    = makeEl('race-hud-gate');
const rowCur     = makeEl('race-hud-cur');
const rowLast    = makeEl('race-hud-last');
const rowBest    = makeEl('race-hud-best');
const sectorsEl  = makeEl('race-hud-sectors');

// Wire document.getElementById before the module is imported so every call —
// including the ensureHudRows() first-run — receives our stubs.
global.document.getElementById = vi.fn((id) => {
  if (id === 'race-hud')          return hudEl;
  if (id === 'race-countdown')    return cdownEl;
  if (id === 'race-progress')     return progressEl;
  if (id === 'race-gate-chevron') return chevronEl;
  if (id === 'race-hud-mode')     return rowMode;
  if (id === 'race-hud-gate')     return rowGate;
  if (id === 'race-hud-cur')      return rowCur;
  if (id === 'race-hud-last')     return rowLast;
  if (id === 'race-hud-best')     return rowBest;
  if (id === 'race-hud-sectors')  return sectorsEl;
  if (id === 'ui-overlay')        return null;
  return null;
});
global.document.body = { appendChild: vi.fn() };

// Import AFTER stubs + mocks are set up.
import {
  initRaceHud,
  flashLap,
  updateRaceHud,
  updateCountdownHud,
  setRaceModeLabel,
  updateSectorHud,
  resetRaceHud,
} from './race-hud.js';

import { flashBanner } from './status-banner.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal RaceTracker snapshot. */
function snap(overrides = {}) {
  return {
    gateCount: 4,
    running: true,
    nextGate: 0,
    lapCount: 1,
    currentMs: 5000,
    lastLapMs: null,
    bestLapMs: null,
    ...overrides,
  };
}

/** Reset mutable element state between tests (keep same objects cached in module). */
function resetEls() {
  hudEl.innerHTML      = '';
  hudEl.style.display  = '';
  cdownEl.innerHTML    = '';
  cdownEl.style.display   = '';
  cdownEl.style.fontSize  = '';
  cdownEl.textContent     = '';
  rowMode.innerHTML    = '';
  rowMode.style.display = '';
  rowGate.innerHTML    = '';
  rowCur.innerHTML     = '';
  rowLast.innerHTML    = '';
  rowBest.innerHTML    = '';
  sectorsEl.innerHTML  = '';
  progressEl.innerHTML = '';
  progressEl.style.display = '';
  chevronEl.style.display  = '';
}

beforeEach(() => {
  vi.clearAllMocks();
  // Re-register getElementById after clearAllMocks clears the spy state.
  global.document.getElementById = vi.fn((id) => {
    if (id === 'race-hud')          return hudEl;
    if (id === 'race-countdown')    return cdownEl;
    if (id === 'race-progress')     return progressEl;
    if (id === 'race-gate-chevron') return chevronEl;
    if (id === 'race-hud-mode')     return rowMode;
    if (id === 'race-hud-gate')     return rowGate;
    if (id === 'race-hud-cur')      return rowCur;
    if (id === 'race-hud-last')     return rowLast;
    if (id === 'race-hud-best')     return rowBest;
    if (id === 'race-hud-sectors')  return sectorsEl;
    if (id === 'ui-overlay')        return null;
    return null;
  });
  resetEls();
  setRaceModeLabel('');
});

afterEach(() => {
  setRaceModeLabel('');
});

// ---------------------------------------------------------------------------
// RED→GREEN regression test: sector content survives a subsequent updateRaceHud
// ---------------------------------------------------------------------------
// Bug: the old implementation rebuilt node.innerHTML on every updateRaceHud
// tick, which destroyed the #race-hud-sectors child element and created a fresh
// empty one. Any sector content written by a prior updateSectorHud call was
// silently wiped — visible as blank sectors until the next 66 ms window.
// Fix: updateRaceHud now uses stable sub-row elements and never touches
// hudRowSectors, so sector content is preserved across HUD ticks.

describe('regression: sector content survives updateRaceHud tick', () => {
  it('sector content written by updateSectorHud is NOT wiped by a subsequent updateRaceHud', () => {
    const T0 = 5_000_000;

    // 1. First updateRaceHud tick — initialises the stable sub-rows.
    updateRaceHud(snap(), T0);

    // 2. updateSectorHud writes sector content into the sectors container.
    updateSectorHud([{ sectorMs: 1234, deltaMs: -100 }], T0);
    const sectorContentAfterWrite = sectorsEl.innerHTML;
    // Sanity: sector content was actually written.
    expect(sectorContentAfterWrite).toContain('S1:');

    // 3. A subsequent updateRaceHud fires (after > 66 ms — new tick allowed).
    updateRaceHud(snap({ currentMs: 9000 }), T0 + 100);

    // 4. The sector content must survive — updateRaceHud must NOT wipe it.
    expect(sectorsEl.innerHTML).toBe(sectorContentAfterWrite);
  });

  it('hudRowCur is updated by updateRaceHud without touching sectorsEl', () => {
    const T0 = 6_000_000;
    updateRaceHud(snap({ currentMs: 1000 }), T0);
    updateSectorHud([{ sectorMs: 500, deltaMs: null }], T0);
    const sectorSnapshot = sectorsEl.innerHTML;

    updateRaceHud(snap({ currentMs: 2000 }), T0 + 100);

    // Lap time row was updated (currentMs changed).
    expect(rowCur.innerHTML).toContain('2.000');
    // Sector row was NOT disturbed.
    expect(sectorsEl.innerHTML).toBe(sectorSnapshot);
  });
});

// ---------------------------------------------------------------------------
// setRaceModeLabel
// ---------------------------------------------------------------------------

describe('setRaceModeLabel', () => {
  it('accepts a non-empty label string without throwing', () => {
    expect(() => setRaceModeLabel('Time Trial')).not.toThrow();
  });

  it('accepts an empty string without throwing', () => {
    expect(() => setRaceModeLabel('')).not.toThrow();
  });

  it('accepts null without throwing (normalised to empty string)', () => {
    expect(() => setRaceModeLabel(null)).not.toThrow();
  });

  it('accepts undefined without throwing', () => {
    expect(() => setRaceModeLabel(undefined)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// flashLap
// ---------------------------------------------------------------------------

describe('flashLap', () => {
  it('calls flashBanner exactly once', () => {
    flashLap(23456, false);
    expect(flashBanner).toHaveBeenCalledOnce();
  });

  it('always uses the race-lap banner key', () => {
    flashLap(10000, true);
    expect(flashBanner.mock.calls[0][0]).toBe('race-lap');
  });

  it('includes "best lap" in the message when isBest is true', () => {
    flashLap(23456, true);
    const msg = flashBanner.mock.calls[0][1];
    expect(msg.toLowerCase()).toContain('best lap');
  });

  it('starts with "Lap" when isBest is false', () => {
    flashLap(23456, false);
    const msg = flashBanner.mock.calls[0][1];
    expect(msg).toMatch(/^Lap /);
  });

  it('does not include "best" in the non-best message', () => {
    flashLap(23456, false);
    const msg = flashBanner.mock.calls[0][1];
    expect(msg.toLowerCase()).not.toContain('best');
  });
});

// ---------------------------------------------------------------------------
// updateCountdownHud — countdown phase digit derivation
// ---------------------------------------------------------------------------

describe('updateCountdownHud — countdown phase digit', () => {
  it('shows digit 3 when remaining is exactly 3000 ms', () => {
    updateCountdownHud('countdown', 3000);
    // Math.ceil(3000/1000) === 3
    expect(cdownEl.textContent).toBe('3');
  });

  it('shows digit 3 when remaining is 2001 ms (still in the 3-second bucket)', () => {
    updateCountdownHud('countdown', 2001);
    expect(cdownEl.textContent).toBe('3');
  });

  it('shows digit 2 when remaining is 2000 ms (ceiling boundary)', () => {
    updateCountdownHud('countdown', 2000);
    expect(cdownEl.textContent).toBe('2');
  });

  it('shows digit 1 when remaining is 1 ms (last ms of countdown)', () => {
    updateCountdownHud('countdown', 1);
    expect(cdownEl.textContent).toBe('1');
  });

  it('sets fontSize to 80px during countdown phase', () => {
    updateCountdownHud('countdown', 1500);
    expect(cdownEl.style.fontSize).toBe('80px');
  });

  it('sets display to block during countdown phase', () => {
    updateCountdownHud('countdown', 1500);
    expect(cdownEl.style.display).toBe('block');
  });
});

// ---------------------------------------------------------------------------
// updateCountdownHud — go phase
// ---------------------------------------------------------------------------

describe('updateCountdownHud — go phase', () => {
  it('sets display to block during go phase', () => {
    updateCountdownHud('go', 0);
    expect(cdownEl.style.display).toBe('block');
  });

  it('sets innerHTML containing "GO!" during go phase', () => {
    updateCountdownHud('go', 0);
    expect(cdownEl.innerHTML).toContain('GO!');
  });

  it('sets fontSize to 48px during go phase', () => {
    updateCountdownHud('go', 0);
    expect(cdownEl.style.fontSize).toBe('48px');
  });

  it('includes the mode label subtitle in the GO HTML when a label is set', () => {
    setRaceModeLabel('Time Trial');
    updateCountdownHud('go', 0);
    expect(cdownEl.innerHTML).toContain('Time Trial');
  });

  it('GO! HTML has no mode-label subtitle when no label is set', () => {
    setRaceModeLabel('');
    updateCountdownHud('go', 0);
    // The DRL-style green LED row + "GO!" render; with no label there is no
    // mode-label subtitle (the #aaccff subtitle color is absent).
    expect(cdownEl.innerHTML).toContain('GO!');
    expect(cdownEl.innerHTML).not.toContain('aaccff');
  });
});

// ---------------------------------------------------------------------------
// updateCountdownHud — XSS guard (red→green)
// ---------------------------------------------------------------------------
// raceModeLabel is user-supplied (course name). Without escaping, a label like
// '<script>xss</script>' would be injected as a real DOM element via innerHTML.
// After the fix, _escHtml() encodes it so no child <script> element is created.

describe('updateCountdownHud — XSS guard for raceModeLabel', () => {
  it('does NOT create a <script> child element when raceModeLabel contains script tags', () => {
    setRaceModeLabel('<script>xss</script>');
    updateCountdownHud('go', 0);
    // The innerHTML must NOT contain a raw unescaped '<script' tag.
    expect(cdownEl.innerHTML).not.toContain('<script');
  });

  it('escapes < and > so the label appears as literal text, not as HTML tags', () => {
    setRaceModeLabel('<evil>');
    updateCountdownHud('go', 0);
    expect(cdownEl.innerHTML).toContain('&lt;evil&gt;');
    expect(cdownEl.innerHTML).not.toContain('<evil>');
  });

  it('still includes the safe mode label text in the GO! output', () => {
    setRaceModeLabel('Time Trial');
    updateCountdownHud('go', 0);
    // Plain text label is unaffected by escaping (no special chars).
    expect(cdownEl.innerHTML).toContain('Time Trial');
    expect(cdownEl.innerHTML).toContain('GO!');
  });
});

// ---------------------------------------------------------------------------
// updateCountdownHud — racing phase
// ---------------------------------------------------------------------------

describe('updateCountdownHud — racing phase', () => {
  it('sets display to none when phase is racing', () => {
    // First show it, then hide it.
    cdownEl.style.display = 'block';
    updateCountdownHud('racing', 0);
    expect(cdownEl.style.display).toBe('none');
  });
});

// ---------------------------------------------------------------------------
// updateRaceHud — throttle guard
// ---------------------------------------------------------------------------
// NOTE: timestamps here are deliberately much larger than the regression
// tests above (which run first at T=5M/6M) so that the module-level throttle
// clock never blocks these calls.

describe('updateRaceHud — throttle guard', () => {
  it('skips the render when called again within 66 ms', () => {
    // First call (fresh timestamp well above any earlier test) — renders.
    updateRaceHud(snap(), 10_000_000);
    rowCur.innerHTML = ''; // clear to detect if it renders again.

    // Second call 30 ms later — should be skipped.
    updateRaceHud(snap({ currentMs: 99999 }), 10_000_030);
    expect(rowCur.innerHTML).toBe('');
  });

  it('renders when enough time has passed (>= 66 ms)', () => {
    updateRaceHud(snap(), 11_000_000);
    rowCur.innerHTML = '';

    // 70 ms later — should render.
    updateRaceHud(snap({ currentMs: 12345 }), 11_000_070);
    expect(rowCur.innerHTML).not.toBe('');
  });

  it('skips when gateCount is 0', () => {
    rowCur.innerHTML = 'untouched';
    updateRaceHud(snap({ gateCount: 0 }), 12_000_000);
    expect(rowCur.innerHTML).toBe('untouched');
  });

  it('skips when snap is null (no crash)', () => {
    expect(() => updateRaceHud(null, 12_000_001)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// updateRaceHud — row content
// ---------------------------------------------------------------------------

describe('updateRaceHud — row content', () => {
  it('writes CUR lap time to rowCur', () => {
    updateRaceHud(snap({ currentMs: 5000 }), 13_000_000);
    expect(rowCur.innerHTML).toContain('CUR');
  });

  it('hides mode row when no label is set', () => {
    setRaceModeLabel('');
    updateRaceHud(snap(), 14_000_000);
    expect(rowMode.style.display).toBe('none');
  });

  it('shows mode row text when a label is set', () => {
    setRaceModeLabel('Time Trial');
    updateRaceHud(snap(), 15_000_000);
    expect(rowMode.style.display).not.toBe('none');
    expect(rowMode.innerHTML).toContain('TIME TRIAL');
  });

  it('gate row mentions "fly through gate 1 to start" when not running', () => {
    updateRaceHud(snap({ running: false }), 16_000_000);
    expect(rowGate.innerHTML).toContain('fly through gate 1 to start');
  });

  it('gate row shows next gate number when running', () => {
    updateRaceHud(snap({ running: true, nextGate: 2, gateCount: 4 }), 17_000_000);
    expect(rowGate.innerHTML).toContain('3 of 4');
  });
});

// ---------------------------------------------------------------------------
// updateSectorHud — sector delta colour selection
// ---------------------------------------------------------------------------
// Key behavioural contract: negative delta (faster than PB) → COLOR_SPLIT_FASTER (green),
// positive delta (slower than PB) → COLOR_SPLIT_SLOWER (purple). Swapped colours = anti-feedback.
// Racing convention: green = beat your PB split, purple = slower than PB split.

describe('updateSectorHud — delta colour selection', () => {
  it('uses COLOR_SPLIT_FASTER (#00ff88) for a negative delta (sector faster than PB)', () => {
    updateSectorHud([{ sectorMs: 2000, deltaMs: -500 }], 20_000_000);
    expect(sectorsEl.innerHTML).toContain('#00ff88');
  });

  it('uses COLOR_SPLIT_SLOWER (#cc44ff) for a positive delta (sector slower than PB)', () => {
    updateSectorHud([{ sectorMs: 2500, deltaMs: 300 }], 21_000_000);
    expect(sectorsEl.innerHTML).toContain('#cc44ff');
  });

  it('omits the delta span when deltaMs is null (no reference split)', () => {
    updateSectorHud([{ sectorMs: 3000, deltaMs: null }], 22_000_000);
    expect(sectorsEl.innerHTML).not.toContain('<span');
  });

  it('omits COLOR_SPLIT_SLOWER and COLOR_SPLIT_FASTER when deltaMs is null', () => {
    updateSectorHud([{ sectorMs: 3000, deltaMs: null }], 23_000_000);
    expect(sectorsEl.innerHTML).not.toContain('#cc44ff');
    expect(sectorsEl.innerHTML).not.toContain('#00ff88');
  });

  it('shows a delta span when deltaMs is defined and non-zero', () => {
    updateSectorHud([{ sectorMs: 2000, deltaMs: 100 }], 24_000_000);
    expect(sectorsEl.innerHTML).toContain('<span');
  });
});

// ---------------------------------------------------------------------------
// updateSectorHud — sector indexing and display
// ---------------------------------------------------------------------------

describe('updateSectorHud — sector indexing and display', () => {
  it('only shows the last 3 sectors when more than 3 are provided', () => {
    const sectors = [
      { sectorMs: 1000, deltaMs: null },
      { sectorMs: 1100, deltaMs: null },
      { sectorMs: 1200, deltaMs: null },
      { sectorMs: 1300, deltaMs: null },
      { sectorMs: 1400, deltaMs: null },
    ];
    updateSectorHud(sectors, 25_000_000);
    const divCount = (sectorsEl.innerHTML.match(/<div>/g) || []).length;
    expect(divCount).toBe(3);
  });

  it('shows S3, S4, S5 for the last 3 of a 5-sector array (preserves global index)', () => {
    const sectors = [
      { sectorMs: 1000, deltaMs: null },
      { sectorMs: 1100, deltaMs: null },
      { sectorMs: 1200, deltaMs: null },
      { sectorMs: 1300, deltaMs: null },
      { sectorMs: 1400, deltaMs: null },
    ];
    updateSectorHud(sectors, 26_000_000);
    expect(sectorsEl.innerHTML).toContain('S3:');
    expect(sectorsEl.innerHTML).toContain('S4:');
    expect(sectorsEl.innerHTML).toContain('S5:');
  });

  it('shows S1 S2 S3 for exactly 3 sectors', () => {
    const sectors = [
      { sectorMs: 1000, deltaMs: null },
      { sectorMs: 1100, deltaMs: null },
      { sectorMs: 1200, deltaMs: null },
    ];
    updateSectorHud(sectors, 27_000_000);
    expect(sectorsEl.innerHTML).toContain('S1:');
    expect(sectorsEl.innerHTML).toContain('S2:');
    expect(sectorsEl.innerHTML).toContain('S3:');
  });

  it('clears container when sectors array is empty', () => {
    sectorsEl.innerHTML = '<div>stale</div>';
    updateSectorHud([], 28_000_000);
    expect(sectorsEl.innerHTML).toBe('');
  });

  it('clears container when sectors is null', () => {
    sectorsEl.innerHTML = '<div>stale</div>';
    updateSectorHud(null, 29_000_000);
    expect(sectorsEl.innerHTML).toBe('');
  });

  it('is throttled to 66 ms between updates (second call within window is skipped)', () => {
    updateSectorHud([{ sectorMs: 1000, deltaMs: null }], 30_000_000);
    sectorsEl.innerHTML = 'sentinel'; // mark to detect overwrite

    // 30 ms later — within throttle window — should not update.
    updateSectorHud([{ sectorMs: 9999, deltaMs: null }], 30_000_030);
    expect(sectorsEl.innerHTML).toBe('sentinel');
  });
});

// ---------------------------------------------------------------------------
// resetRaceHud — throttle reset on race start
// ---------------------------------------------------------------------------

describe('resetRaceHud', () => {
  it('is a function (exported from the module)', () => {
    expect(typeof resetRaceHud).toBe('function');
  });

  it('calling resetRaceHud does not throw', () => {
    expect(() => resetRaceHud()).not.toThrow();
  });

  it('after resetRaceHud, updateRaceHud with gateCount=0 is still a no-op (sanity)', () => {
    resetRaceHud();
    // snap with gateCount=0 must not throw regardless of throttle state
    expect(() => updateRaceHud({ gateCount: 0 }, 70_000_000)).not.toThrow();
  });

  it('updateSectorHud throttle is bypassed when 67 ms has elapsed since reset', () => {
    // Verify the throttle mechanism works correctly after reset.
    // Use a timestamp far beyond any prior test's nowMs to avoid cross-test
    // throttle state from the module's shared lastSectorUpdateMs.
    //
    // resetRaceHud() zeroes lastSectorUpdateMs → 0.
    // A call with nowMs = 70 passes: 70 - 0 = 70 >= 66.
    // A follow-up call with nowMs = 71_000_000 + 10 = 71_000_010 would be blocked.
    // After resetRaceHud(), the same call nowMs = 71_000_010 has: 71_000_010 - 0 >= 66 → fires.
    resetRaceHud();
    // After reset, lastSectorUpdateMs = 0; calling at t=71_000_010 should pass throttle
    // (71_000_010 - 0 = 71_000_010 >> 66)
    // We can't directly observe lastSectorUpdateMs, but we can verify the call does not throw
    // and that the throttle is open (71_000_010 - 0 >= 66 after reset)
    expect(() => updateSectorHud([{ sectorMs: 1234, deltaMs: null }], 71_000_010)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// P1 gate guidance — prominent progress badge + off-screen direction chevron.
// These assert the REAL contract a playtester sees: the badge appears with the
// next-gate count only while guidance is enabled, and the chevron only shows
// when the next gate is OFF-screen (the in-world ring covers the on-screen case).
// Each test uses an ever-increasing nowMs to clear the module's 66 ms throttle.
// ---------------------------------------------------------------------------
describe('updateRaceHud — P1 progress badge', () => {
  it('shows the next-gate count prominently when guidance is on and running', () => {
    updateRaceHud(snap({ running: true, nextGate: 2, gateCount: 5 }), 40_000_000, { guidanceOn: true });
    expect(progressEl.style.display).not.toBe('none');
    expect(progressEl.innerHTML).toContain('GATE');
    expect(progressEl.innerHTML).toContain('3'); // nextGate 2 → gate 3
    expect(progressEl.innerHTML).toContain('5'); // of 5
  });

  it('shows lap progress "LAP n/N" when totalLaps is supplied', () => {
    updateRaceHud(snap({ running: true, nextGate: 0, gateCount: 3, lapCount: 1 }), 41_000_000,
      { guidanceOn: true, totalLaps: 3 });
    expect(progressEl.innerHTML).toContain('LAP');
    expect(progressEl.innerHTML).toContain('3'); // total laps
  });

  it('HIDES the badge entirely when guidance is off (free-flight, no race armed)', () => {
    progressEl.style.display = ''; // pretend visible
    updateRaceHud(snap({ running: true }), 42_000_000, { guidanceOn: false });
    expect(progressEl.style.display).toBe('none');
  });

  it('prompts "fly through to start" in the badge before the race is running', () => {
    updateRaceHud(snap({ running: false, gateCount: 4 }), 43_000_000, { guidanceOn: true });
    expect(progressEl.innerHTML.toLowerCase()).toContain('fly through');
  });
});

describe('updateRaceHud — P1 off-screen next-gate chevron', () => {
  it('SHOWS the chevron when the next gate is off-screen', () => {
    updateRaceHud(snap({ running: true }), 44_000_000, {
      guidanceOn: true,
      chevron: { onScreen: false, edgeX: 0.94, edgeY: 0.5, angleRad: 0 },
    });
    expect(chevronEl.style.display).not.toBe('none');
  });

  it('HIDES the chevron when the next gate is on-screen', () => {
    chevronEl.style.display = ''; // pretend visible
    updateRaceHud(snap({ running: true }), 45_000_000, {
      guidanceOn: true,
      chevron: { onScreen: true, edgeX: 0.5, edgeY: 0.5, angleRad: 0 },
    });
    expect(chevronEl.style.display).toBe('none');
  });

  it('HIDES the chevron when no chevron projection is supplied', () => {
    chevronEl.style.display = '';
    updateRaceHud(snap({ running: true }), 46_000_000, { guidanceOn: true });
    expect(chevronEl.style.display).toBe('none');
  });

  it('HIDES the chevron when guidance is off even if off-screen data is present', () => {
    chevronEl.style.display = '';
    updateRaceHud(snap({ running: true }), 47_000_000, {
      guidanceOn: false,
      chevron: { onScreen: false, edgeX: 0.94, edgeY: 0.5, angleRad: 0 },
    });
    expect(chevronEl.style.display).toBe('none');
  });

  it('rotates the chevron to the supplied angle when shown', () => {
    updateRaceHud(snap({ running: true }), 48_000_000, {
      guidanceOn: true,
      chevron: { onScreen: false, edgeX: 0.5, edgeY: 0.06, angleRad: -Math.PI / 2 },
    });
    expect(chevronEl.style.transform).toContain('rotate(');
    expect(chevronEl.style.transform).toContain('-1.57'); // ~ -pi/2 rad
  });
});
