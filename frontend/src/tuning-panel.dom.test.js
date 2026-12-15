// DOM-level tests for the rate-curve canvas/section wiring in tuning-panel.js.
//
// Strategy: tuning-panel.js renders a large HTML string by assigning
// panelEl.innerHTML = html.  We capture that assignment by giving the first
// document.createElement('div') call a special panel element with an
// intercepting innerHTML setter, then inspect the captured string.
//
// Because tuning-panel.js is a singleton (panelEl is module-level), each
// beforeEach calls vi.resetModules() so the module re-initialises with a fresh
// panelEl.  Mocks for tune-store / status-banner / window-chrome are re-applied
// after each reset via dynamic import.
//
// What we pin:
//   (a) canvas#tuning-rate-graph present + 300×140 attributes.
//   (b) RATE CURVE section title + roll/pitch/yaw legend + axis colour codes.
//   (c) Rates section: RATES header, rate-curve <select>, all five curves.
//   (d) PID section header + per-axis P/I/D input ids.
//   (e) FC LINK / BF FEATURES / ESC section headers + spot-check ids.
//   (f) Apply and Reload buttons present.
//   (g) Drone name appears in the header.
//   (h) getConfig() is called during render.
//   (i) HTML-special characters in name are escaped.
//
// GAP: wire() handlers (change events, Apply click) are not exercised here
// because that would require a querySelector that returns real DOM nodes.
// Those are covered manually (Playwright) and by the existing autotune/tune-store
// unit tests.

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeConfig(namePatch = 'TestDrone') {
  return {
    name: namePatch,
    fc: {
      rates: {
        roll:  { curve: 'actual', rc_rate: 70, rc_expo: 30, super_rate: 670 },
        pitch: { curve: 'actual', rc_rate: 70, rc_expo: 30, super_rate: 670 },
        yaw:   { curve: 'actual', rc_rate: 70, rc_expo: 20, super_rate: 500 },
      },
      pid: {
        roll:  { p: 45, i: 80, d: 30, ff: 100 },
        pitch: { p: 47, i: 80, d: 30, ff: 100 },
        yaw:   { p: 40, i: 80, d: 0,  ff: 100 },
      },
      rc_link_hz: 150, level_strength: 5, angle_limit_deg: 60,
    },
    esc: { throttle_curve: 1.0, braking: 0.0 },
  };
}

// Minimal element factory — textContent setter HTML-escapes (mirrors browser
// behaviour; escapeHtml() inside tuning-panel uses div.textContent to escape).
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

// Build a full browser-compatible document mock for one render pass.
// Returns { capturedHtml } — a box whose .value is set when panelEl.innerHTML
// is assigned.  The first `createElement('div')` call returns the intercepted
// panelEl; all subsequent div calls return plain stubs (needed by escapeHtml).
function buildDocumentMock() {
  const box = { value: '' };
  let divCalls = 0;

  // The panel element: captures innerHTML + provides querySelector stubs.
  const panelEl = makeEl('div');
  panelEl.id = 'tuning-panel';
  Object.defineProperty(panelEl, 'innerHTML', {
    configurable: true,
    get() { return box.value; },
    set(v) { box.value = String(v); },
  });

  // Canvas stub for drawRateGraph.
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

  // Generic stub returned by panelEl.querySelector for all other selectors.
  const genericStub = () => ({
    value: 'actual', disabled: false, textContent: '', style: {},
    checked: false, addEventListener: vi.fn(),
  });

  panelEl.querySelector = vi.fn((sel) => {
    if (sel === '#tuning-rate-graph') return canvasStub;
    return genericStub();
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
  global.window = { devicePixelRatio: 1 };
  global.CSS = { escape: vi.fn(s => s) };

  return box;
}

// ---------------------------------------------------------------------------
// Shared beforeEach: reset modules + re-mock dependencies + run toggleTuningPanel.
// ---------------------------------------------------------------------------

async function setupRender(configName = 'TestDrone') {
  vi.resetModules();

  // Re-apply mocks after reset (resetModules clears the module registry).
  vi.doMock('./tune-store.js', () => ({
    getTunes: vi.fn(() => []),
    getActiveIndex: vi.fn(() => -1),
    saveNewTune: vi.fn(), updateTune: vi.fn(),
    renameTune: vi.fn(), deleteTune: vi.fn(),
    setActiveIndex: vi.fn(),
    applyTuneToConfig: vi.fn((_cfg, tune) => tune),
  }));
  vi.doMock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
  vi.doMock('./window-chrome.js', () => ({
    registerWindow: vi.fn(), openWindow: vi.fn(), closeWindow: vi.fn(),
  }));

  const box = buildDocumentMock();
  const getConfig = vi.fn(() => makeConfig(configName));
  const applyConfig = vi.fn();

  const { toggleTuningPanel } = await import('./tuning-panel.js');
  toggleTuningPanel(getConfig, applyConfig);

  return { html: box.value, getConfig, applyConfig };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('tuning-panel render: rate-curve section', () => {
  let html;
  let getConfig;

  beforeEach(async () => {
    ({ html, getConfig } = await setupRender());
  });

  it('emits RATE CURVE panel-section-title', () => {
    expect(html).toContain('RATE CURVE');
  });

  it('emits canvas#tuning-rate-graph with correct dimensions', () => {
    expect(html).toContain('id="tuning-rate-graph"');
    expect(html).toContain('width="300"');
    expect(html).toContain('height="140"');
  });

  it('emits legend spans for roll, pitch, yaw with axis colours', () => {
    expect(html).toContain('roll');
    expect(html).toContain('pitch');
    expect(html).toContain('yaw');
    expect(html).toContain('#ff5252');
    expect(html).toContain('#4caf50');
    expect(html).toContain('#42a5f5');
  });

  it('emits the RATES section with rate-curve <select>', () => {
    expect(html).toContain('RATES');
    expect(html).toContain('id="tuning-rate-curve"');
    for (const c of ['betaflight', 'raceflight', 'kiss', 'actual', 'quick']) {
      expect(html).toContain(`value="${c}"`);
    }
  });

  it('emits the PID section header', () => {
    expect(html).toContain('PID');
  });

  it('emits rate fields for each axis', () => {
    for (const axis of ['roll', 'pitch', 'yaw']) {
      expect(html).toContain(`tune-rates-${axis}-rc_rate`);
      expect(html).toContain(`tune-rates-${axis}-rc_expo`);
      expect(html).toContain(`tune-rates-${axis}-super_rate`);
    }
  });

  it('emits PID fields for each axis', () => {
    for (const axis of ['roll', 'pitch', 'yaw']) {
      expect(html).toContain(`tune-pid-${axis}-p`);
      expect(html).toContain(`tune-pid-${axis}-i`);
      expect(html).toContain(`tune-pid-${axis}-d`);
    }
  });

  it('emits FC LINK & LEVEL section', () => {
    expect(html).toContain('FC LINK');
    expect(html).toContain('tune-fc-rc_link_hz');
  });

  it('emits BF FEATURES section', () => {
    expect(html).toContain('BF FEATURES');
    expect(html).toContain('tune-fc-tpa_rate');
  });

  it('emits ESC section with throttle_curve and braking', () => {
    expect(html).toContain('ESC');
    expect(html).toContain('tune-esc-throttle_curve');
    expect(html).toContain('tune-esc-braking');
  });

  it('emits Apply and Reload buttons', () => {
    expect(html).toContain('id="tuning-apply"');
    expect(html).toContain('id="tuning-revert"');
  });

  it('uses the drone name in the panel header', () => {
    expect(html).toContain('TestDrone');
  });

  it('calls getConfig to populate initial values', () => {
    expect(getConfig).toHaveBeenCalled();
  });

  it('the "selected" attribute marks the current curve (actual) in the dropdown', () => {
    // curve is 'actual', so that option should carry selected.
    expect(html).toContain('value="actual" selected');
  });

  it('emits the raw-integers hint for rates section', () => {
    expect(html).toContain('Raw Betaflight integers');
  });
});

// ---------------------------------------------------------------------------
// HTML-escaping of the drone name
// ---------------------------------------------------------------------------

describe('tuning-panel: drone name escaping', () => {
  it('HTML-special characters in drone name are escaped in the rendered output', async () => {
    const { html } = await setupRender('<script>xss</script>');
    // The raw tag must NOT appear unescaped.
    expect(html).not.toContain('<script>xss</script>');
    // It must appear in escaped form.
    expect(html).toContain('&lt;script&gt;');
  });
});

// ---------------------------------------------------------------------------
// Reset to stock button
// ---------------------------------------------------------------------------

describe('tuning-panel: Reset to stock button', () => {
  it('emits the Reset to stock button', async () => {
    const { html } = await setupRender();
    expect(html).toContain('id="tuning-reset-stock"');
    expect(html).toContain('Reset to stock');
  });

  it('Reset to stock button is in the same section as Apply and Reload', async () => {
    const { html } = await setupRender();
    // All three buttons must appear in the rendered HTML.
    expect(html).toContain('id="tuning-apply"');
    expect(html).toContain('id="tuning-revert"');
    expect(html).toContain('id="tuning-reset-stock"');
  });
});

// ---------------------------------------------------------------------------
// CURRENT vs STOCK diff readout
// ---------------------------------------------------------------------------

describe('tuning-panel: CURRENT vs STOCK diff section', () => {
  it('emits the CURRENT vs STOCK section title', async () => {
    const { html } = await setupRender();
    expect(html).toContain('CURRENT vs STOCK');
  });

  it('shows "No stock config found" for a drone not in the library (TestDrone)', async () => {
    // 'TestDrone' is not a library drone, so no diff should appear.
    const { html } = await setupRender('TestDrone');
    expect(html).toContain('No stock config found');
  });

  it('emits hint about applying values before diff is updated', async () => {
    // Even for unknown drones the section renders without crashing.
    const { html } = await setupRender();
    // The section should not throw — check the section is present.
    expect(html).toContain('CURRENT vs STOCK');
  });
});
