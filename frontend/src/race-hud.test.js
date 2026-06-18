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
// DOM strategy: race-hud.js caches element references in module-level vars
// (let el, let countdownEl). We pre-create stub elements, return them via
// document.getElementById on the FIRST call, and let the module cache them.
// The same stubs are then inspected across all tests. Between tests we
// manually reset the mutable properties (innerHTML, style.display etc.)
// on those stubs so test state doesn't bleed.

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
    COLOR_OK:   '#00ff88',
    COLOR_WARN: '#ffaa00',
    COLOR_CRIT: '#ff3344',
    COLOR_DIM:  '#88ccff',
  })),
}));

// ---------------------------------------------------------------------------
// Persistent DOM stubs — created once; the module caches them after first use.
// ---------------------------------------------------------------------------

/** Make a minimal element stub. */
function makeEl(id = '') {
  return {
    id,
    innerHTML: '',
    textContent: '',
    style: { cssText: '', display: '', fontSize: '' },
    appendChild: vi.fn(),
  };
}

// These are the elements that race-hud.js will cache internally.
const hudEl      = makeEl('race-hud');
const cdownEl    = makeEl('race-countdown');
const sectorsEl  = makeEl('race-hud-sectors');

// Wire document stubs before the module is imported so the first call to
// ensureEl() / ensureCountdownEl() finds our stubs via getElementById.
global.document.getElementById = vi.fn((id) => {
  if (id === 'race-hud')        return hudEl;
  if (id === 'race-countdown')  return cdownEl;
  if (id === 'race-hud-sectors') return sectorsEl;
  if (id === 'ui-overlay')      return null;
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

/** Reset mutable element state between tests (but keep the same objects cached in the module). */
function resetEls() {
  hudEl.innerHTML     = '';
  hudEl.style.display = '';
  cdownEl.innerHTML   = '';
  cdownEl.style.display  = '';
  cdownEl.style.fontSize = '';
  cdownEl.textContent    = '';
  sectorsEl.innerHTML = '';
}

beforeEach(() => {
  vi.clearAllMocks();
  resetEls();
  setRaceModeLabel('');
});

afterEach(() => {
  setRaceModeLabel('');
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

  it('GO! HTML has no subtitle div when no label is set', () => {
    setRaceModeLabel('');
    updateCountdownHud('go', 0);
    // No subtitle → just the literal "GO!" string with no extra content.
    expect(cdownEl.innerHTML).toBe('GO!');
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

describe('updateRaceHud — throttle guard', () => {
  it('skips the render when called again within 66 ms', () => {
    // First call (fresh timestamp) — renders.
    updateRaceHud(snap(), 10000);
    hudEl.innerHTML = ''; // clear to detect if it renders again.

    // Second call 30 ms later — should be skipped.
    updateRaceHud(snap({ currentMs: 99999 }), 10030);
    expect(hudEl.innerHTML).toBe('');
  });

  it('renders when enough time has passed (>= 66 ms)', () => {
    updateRaceHud(snap(), 20000);
    hudEl.innerHTML = '';

    // 70 ms later — should render.
    updateRaceHud(snap({ currentMs: 12345 }), 20070);
    expect(hudEl.innerHTML).not.toBe('');
  });

  it('skips when gateCount is 0', () => {
    hudEl.innerHTML = 'untouched';
    // Use a very large nowMs to skip throttle
    updateRaceHud(snap({ gateCount: 0 }), 999999);
    expect(hudEl.innerHTML).toBe('untouched');
  });

  it('skips when snap is null (no crash)', () => {
    expect(() => updateRaceHud(null, 999998)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// updateSectorHud — sector delta colour selection
// ---------------------------------------------------------------------------
// Key behavioural contract: negative delta (faster) → COLOR_OK (green),
// positive delta (slower) → COLOR_CRIT (red). Swapped colours = anti-feedback.

describe('updateSectorHud — delta colour selection', () => {
  it('uses COLOR_OK (#00ff88) for a negative delta (sector faster than best)', () => {
    updateSectorHud([{ sectorMs: 2000, deltaMs: -500 }], 2000000);
    expect(sectorsEl.innerHTML).toContain('#00ff88');
  });

  it('uses COLOR_CRIT (#ff3344) for a positive delta (sector slower than best)', () => {
    updateSectorHud([{ sectorMs: 2500, deltaMs: 300 }], 2100000);
    expect(sectorsEl.innerHTML).toContain('#ff3344');
  });

  it('omits the delta span when deltaMs is null (no reference split)', () => {
    updateSectorHud([{ sectorMs: 3000, deltaMs: null }], 2200000);
    expect(sectorsEl.innerHTML).not.toContain('<span');
  });

  it('omits COLOR_CRIT and COLOR_OK when deltaMs is null', () => {
    updateSectorHud([{ sectorMs: 3000, deltaMs: null }], 2300000);
    expect(sectorsEl.innerHTML).not.toContain('#ff3344');
    expect(sectorsEl.innerHTML).not.toContain('#00ff88');
  });

  it('shows a delta span when deltaMs is defined and non-zero', () => {
    updateSectorHud([{ sectorMs: 2000, deltaMs: 100 }], 2400000);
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
    updateSectorHud(sectors, 2500000);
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
    updateSectorHud(sectors, 2600000);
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
    updateSectorHud(sectors, 2700000);
    expect(sectorsEl.innerHTML).toContain('S1:');
    expect(sectorsEl.innerHTML).toContain('S2:');
    expect(sectorsEl.innerHTML).toContain('S3:');
  });

  it('clears container when sectors array is empty', () => {
    sectorsEl.innerHTML = '<div>stale</div>';
    updateSectorHud([], 2800000);
    expect(sectorsEl.innerHTML).toBe('');
  });

  it('clears container when sectors is null', () => {
    sectorsEl.innerHTML = '<div>stale</div>';
    updateSectorHud(null, 2900000);
    expect(sectorsEl.innerHTML).toBe('');
  });

  it('is throttled to 66 ms between updates (second call within window is skipped)', () => {
    updateSectorHud([{ sectorMs: 1000, deltaMs: null }], 3000000);
    sectorsEl.innerHTML = 'sentinel'; // mark to detect overwrite

    // 30 ms later — within throttle window — should not update.
    updateSectorHud([{ sectorMs: 9999, deltaMs: null }], 3000030);
    expect(sectorsEl.innerHTML).toBe('sentinel');
  });
});
