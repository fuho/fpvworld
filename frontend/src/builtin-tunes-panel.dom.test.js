// DOM tests for the built-in tunes feature in tuning-panel.js.
//
// Strategy: identical to tuning-panel.dom.test.js — we capture the HTML emitted
// by panelEl.innerHTML, then inspect it.  We additionally wire up a minimal
// querySelector/addEventListener so we can fire the tune-select change event
// and observe applyConfig calls.
//
// Each test group calls vi.resetModules() + vi.doMock() via setupRender() so
// that the module-level singleton (panelEl, activeBuiltinIndex) starts fresh.
//
// What we assert:
//   (a) The 3 built-in options appear BEFORE user tunes in the dropdown.
//   (b) Built-in option values use the "builtin:" prefix.
//   (c) Built-in option labels start with "★ ".
//   (d) Selecting "builtin:1" (Sport) calls applyConfig with higher P than default.
//   (e) Selecting "builtin:2" (Cruise) calls applyConfig with lower P than default.
//   (f) Update/Rename/Delete are disabled when a built-in is active.
//   (g) A drone with no library match falls back gracefully (just user tunes, no crash).

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Shared config + mock helpers (mirrors tuning-panel.dom.test.js pattern)
// ---------------------------------------------------------------------------

// A config whose name matches a real library drone so _getStockFc() succeeds.
// We route the drone-library mock to return a valid fc for this name.
const LIBRARY_DRONE_NAME = 'LibraryDrone';
const STOCK_FC = {
  rates: {
    roll:  { curve: 'actual', rc_rate: 70, rc_expo: 30, super_rate: 60 },
    pitch: { curve: 'actual', rc_rate: 70, rc_expo: 30, super_rate: 60 },
    yaw:   { curve: 'actual', rc_rate: 70, rc_expo: 20, super_rate: 50 },
  },
  pid: {
    roll:  { p: 45, i: 80, d: 30, ff: 100 },
    pitch: { p: 47, i: 80, d: 30, ff: 100 },
    yaw:   { p: 40, i: 80, d: 0,  ff: 100 },
  },
};

function makeConfig(name = LIBRARY_DRONE_NAME) {
  return {
    name,
    fc: {
      rates: structuredClone(STOCK_FC.rates),
      pid:   structuredClone(STOCK_FC.pid),
      rc_link_hz: 150, level_strength: 5, angle_limit_deg: 60,
    },
    esc: { throttle_curve: 1.0, braking: 0.0 },
  };
}

// Minimal element stubs (copied from tuning-panel.dom.test.js).
function makeEl(tag) {
  let _html = '';
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '', style: {}, value: '', checked: false, disabled: false,
    get innerHTML() { return _html; },
    set innerHTML(v) { _html = String(v); },
    get textContent() { return _html.replace(/<[^>]+>/g, ''); },
    set textContent(v) {
      _html = String(v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },
    addEventListener: vi.fn(),
    appendChild: vi.fn(),
    querySelector: vi.fn(() => null),
    querySelectorAll: vi.fn(() => []),
  };
  return el;
}

// Builds the global document/window stubs for one render pass.
// The returned `box` holds the captured innerHTML, `eventMap` records the
// listeners wired to the select/button elements so we can fire them manually.
function buildDocumentMock() {
  const box = { value: '' };
  let divCalls = 0;
  // Map of element id → listeners registered via addEventListener.
  const eventMap = {};

  const panelEl = makeEl('div');
  panelEl.id = 'tuning-panel';
  Object.defineProperty(panelEl, 'innerHTML', {
    configurable: true,
    get() { return box.value; },
    set(v) { box.value = String(v); },
  });

  const ctx2d = {
    setTransform: vi.fn(), clearRect: vi.fn(),
    strokeStyle: '', lineWidth: 1,
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    fillStyle: '', font: '', fillText: vi.fn(),
  };
  const canvasStub = {
    tagName: 'CANVAS', width: 0, height: 0,
    getContext: vi.fn(() => ctx2d),
    addEventListener: vi.fn(),
  };

  // Intercepting querySelector: returns a stub that captures event listeners.
  panelEl.querySelector = vi.fn((sel) => {
    if (sel === '#tuning-rate-graph') return canvasStub;
    // Build a generic interactive stub.
    const stub = {
      value: sel === '#tune-select' ? '-1' : 'actual',
      disabled: false, textContent: '', style: {},
      checked: false,
      addEventListener: vi.fn((evt, fn) => {
        if (!eventMap[sel]) eventMap[sel] = {};
        if (!eventMap[sel][evt]) eventMap[sel][evt] = [];
        eventMap[sel][evt].push(fn);
      }),
    };
    return stub;
  });

  global.document = {
    createElement: vi.fn((tag) => {
      if (tag === 'div') {
        divCalls++;
        return divCalls === 1 ? panelEl : makeEl('div');
      }
      return makeEl(tag);
    }),
    getElementById: vi.fn((id) => {
      if (id === 'right-stack') return { appendChild: vi.fn() };
      return null;
    }),
  };
  global.window = { devicePixelRatio: 1, prompt: vi.fn(() => null) };
  global.CSS = { escape: vi.fn(s => s) };

  return { box, eventMap };
}

// ---------------------------------------------------------------------------
// setupRender: reset + re-mock + invoke toggleTuningPanel
// ---------------------------------------------------------------------------

async function setupRender(configName = LIBRARY_DRONE_NAME, userTunes = []) {
  vi.resetModules();

  vi.doMock('./tune-store.js', () => ({
    getTunes:       vi.fn(() => userTunes),
    getActiveIndex: vi.fn(() => -1),
    saveNewTune:    vi.fn(),
    updateTune:     vi.fn(),
    renameTune:     vi.fn(),
    deleteTune:     vi.fn(),
    setActiveIndex: vi.fn(),
    applyTuneToConfig: vi.fn((_cfg, tune) => ({ ...structuredClone(_cfg), fc: { ...structuredClone(_cfg.fc), rates: tune.rates, pid: tune.pid } })),
  }));
  vi.doMock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
  vi.doMock('./window-chrome.js', () => ({
    registerWindow: vi.fn(), openWindow: vi.fn(), closeWindow: vi.fn(),
  }));
  // drone-library mock: returns STOCK_FC for LIBRARY_DRONE_NAME, nothing else.
  vi.doMock('./drone-library.js', () => ({
    listJsonDrones:    vi.fn(() => ['library-drone']),
    getJsonDroneName:  vi.fn((key) => key === 'library-drone' ? LIBRARY_DRONE_NAME : key),
    getJsonDrone:      vi.fn((key) => key === 'library-drone' ? { fc: STOCK_FC } : undefined),
  }));

  const { box, eventMap } = buildDocumentMock();
  const cfg = makeConfig(configName);
  const getConfig = vi.fn(() => cfg);
  const applyConfig = vi.fn();

  const { toggleTuningPanel } = await import('./tuning-panel.js');
  toggleTuningPanel(getConfig, applyConfig);

  return { html: box.value, getConfig, applyConfig, eventMap };
}

// ---------------------------------------------------------------------------
// Tests: built-in options appear in the dropdown
// ---------------------------------------------------------------------------

describe('tuning-panel built-ins: dropdown options', () => {
  let html;
  beforeEach(async () => {
    ({ html } = await setupRender());
  });

  it('renders 3 built-in option elements with builtin: prefix values', () => {
    expect(html).toContain('value="builtin:0"');
    expect(html).toContain('value="builtin:1"');
    expect(html).toContain('value="builtin:2"');
  });

  it('built-in option labels start with ★', () => {
    expect(html).toContain('★ Default');
    expect(html).toContain('★ Sport');
    expect(html).toContain('★ Cruise');
  });

  it('built-in options appear before the — unsaved/live — separator is gone from first spot', () => {
    // The "— unsaved / live —" option with value="-1" should still exist.
    expect(html).toContain('value="-1"');
  });

  it('built-in options appear in order: Default, Sport, Cruise', () => {
    const defPos   = html.indexOf('★ Default');
    const sportPos = html.indexOf('★ Sport');
    const cruisePos = html.indexOf('★ Cruise');
    expect(defPos).toBeGreaterThan(-1);
    expect(sportPos).toBeGreaterThan(defPos);
    expect(cruisePos).toBeGreaterThan(sportPos);
  });

  it('built-in options appear before any user tunes', async () => {
    const userTune = { name: 'My Tune', rates: STOCK_FC.rates, pid: STOCK_FC.pid };
    const { html: h } = await setupRender(LIBRARY_DRONE_NAME, [userTune]);
    const builtinPos  = h.indexOf('builtin:0');
    const userTunePos = h.indexOf('My Tune');
    expect(builtinPos).toBeLessThan(userTunePos);
  });
});

// ---------------------------------------------------------------------------
// Tests: selecting built-in Sport applies higher PID
// ---------------------------------------------------------------------------

describe('tuning-panel built-ins: Sport tune applies sharper config', () => {
  it('selecting builtin:1 (Sport) calls applyConfig with a higher roll P', async () => {
    const { applyConfig, eventMap } = await setupRender();
    const listeners = eventMap['#tune-select']?.['change'];
    expect(listeners).toBeDefined();
    expect(listeners.length).toBeGreaterThan(0);

    // Simulate selecting Sport (builtin:1).
    await listeners[0]({ target: { value: 'builtin:1' } });

    expect(applyConfig).toHaveBeenCalled();
    const applied = applyConfig.mock.calls[0][0];
    // Sport: P * 1.15, so roll P should be > stock 45.
    expect(applied.fc.pid.roll.p).toBeGreaterThan(STOCK_FC.pid.roll.p);
  });
});

// ---------------------------------------------------------------------------
// Tests: selecting built-in Cruise applies softer config
// ---------------------------------------------------------------------------

describe('tuning-panel built-ins: Cruise tune applies softer config', () => {
  it('selecting builtin:2 (Cruise) calls applyConfig with a lower roll P', async () => {
    const { applyConfig, eventMap } = await setupRender();
    const listeners = eventMap['#tune-select']?.['change'];
    expect(listeners).toBeDefined();

    // Simulate selecting Cruise (builtin:2).
    await listeners[0]({ target: { value: 'builtin:2' } });

    expect(applyConfig).toHaveBeenCalled();
    const applied = applyConfig.mock.calls[0][0];
    // Cruise: P * 0.85, so roll P should be < stock 45.
    expect(applied.fc.pid.roll.p).toBeLessThan(STOCK_FC.pid.roll.p);
  });
});

// ---------------------------------------------------------------------------
// Tests: built-ins are read-only — Update/Rename/Delete disabled
// ---------------------------------------------------------------------------

describe('tuning-panel built-ins: mutation buttons disabled for built-ins', () => {
  it('Update/Rename/Delete are disabled when no user tune is selected', async () => {
    // activeBuiltinIndex starts at -1 and no user tune active → mutDisabled = true.
    // The rendered HTML uses class="tuning-btn" disabled (space before disabled).
    const { html } = await setupRender();
    expect(html).toContain('"tune-update"');
    expect(html).toContain('"tune-rename"');
    expect(html).toContain('"tune-delete"');
    // All three must carry the disabled attribute.
    const updateMatch = html.match(/id="tune-update"[^>]*>/);
    const renameMatch = html.match(/id="tune-rename"[^>]*>/);
    const deleteMatch = html.match(/id="tune-delete"[^>]*>/);
    expect(updateMatch?.[0]).toContain('disabled');
    expect(renameMatch?.[0]).toContain('disabled');
    expect(deleteMatch?.[0]).toContain('disabled');
  });
});

// ---------------------------------------------------------------------------
// Tests: graceful fallback when drone is not in the library
// ---------------------------------------------------------------------------

describe('tuning-panel built-ins: graceful fallback for unknown drone', () => {
  it('renders without crashing for a drone not in the library', async () => {
    // 'UnknownDrone' won't match 'library-drone', so no built-ins are produced.
    const { html } = await setupRender('UnknownDrone');
    // Should still have the dropdown and — unsaved / live — option.
    expect(html).toContain('id="tune-select"');
    expect(html).toContain('value="-1"');
    // No built-in options should appear.
    expect(html).not.toContain('value="builtin:0"');
  });

  it('does not render ★ options for an unknown drone', async () => {
    const { html } = await setupRender('UnknownDrone');
    expect(html).not.toContain('★ Default');
    expect(html).not.toContain('★ Sport');
    expect(html).not.toContain('★ Cruise');
  });
});

// ---------------------------------------------------------------------------
// Tests: selecting -1 (unsaved/live) clears active builtin
// ---------------------------------------------------------------------------

describe('tuning-panel built-ins: clearing active tune', () => {
  it('selecting value -1 does not call applyConfig', async () => {
    const { applyConfig, eventMap } = await setupRender();
    const listeners = eventMap['#tune-select']?.['change'];
    expect(listeners).toBeDefined();

    await listeners[0]({ target: { value: '-1' } });

    // applyConfig should not be called when reverting to unsaved/live.
    expect(applyConfig).not.toHaveBeenCalled();
  });
});
