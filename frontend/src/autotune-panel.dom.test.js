// DOM-level tests for autotune-panel.js wiring (Q9: current-config table).
//
// autotune-panel.js is a singleton: panelEl and module-level state persist
// across calls.  Each beforeEach resets the module registry so we get a fresh
// module instance.
//
// What we pin:
//   1. With report=null and a valid ctx.getConfig(), the panel renders:
//      — the "CURRENT RATES / PIDS" section title,
//      — the rates table with per-axis rc_rate / rc_expo / super_rate cells,
//      — the PID table with per-axis P/I/D/FF cells,
//      — the curve name in the rates table caption.
//   2. With report=null and ctx.getConfig() absent (ctx missing or no fn):
//      — the section is silently omitted (no crash, toolbar still present).
//   3. With ctx.getConfig() throwing:
//      — the section is silently omitted (graceful degradation).
//   4. With ctx.getConfig() returning a config with undefined PID values:
//      — cells show '—' via fmtCell.
//   5. Toolbar buttons are always rendered (Analyze / Run active test / Apply /
//      Save as tune).
//   6. With report=null, Apply/Save buttons are disabled.

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal element factory (same pattern as tuning-panel.dom.test.js)
// ---------------------------------------------------------------------------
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

// Build document mock; returns a box.value that holds the last innerHTML assignment.
function buildDocumentMock() {
  const box = { value: '' };
  let divCalls = 0;
  const panelEl = makeEl('div');
  panelEl.id = 'autotune-panel';
  Object.defineProperty(panelEl, 'innerHTML', {
    configurable: true,
    get() { return box.value; },
    set(v) { box.value = String(v); },
  });
  // querySelector must return stubs so wire() doesn't throw on null.
  panelEl.querySelector = vi.fn(() => ({
    value: '', disabled: false, textContent: '', style: {},
    checked: false, addEventListener: vi.fn(),
  }));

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

  return box;
}

// ---------------------------------------------------------------------------
// Mock heavy deps
// ---------------------------------------------------------------------------

function applyMocks() {
  vi.doMock('./autotune.js', () => ({
    AXES: ['roll', 'pitch', 'yaw'],
    analyzeFrames: vi.fn(() => ({
      fitQuality: 0.8,
      frameCount: 200,
      durationS: 5,
      axes: {
        roll:  { metrics: { stepCount: 3, riseMs: 50, overshootPct: 8, settleMs: 120, ssErrPct: 2 }, current: { p:45,i:80,d:30,ff:100 }, suggestion: { p:47,i:82,d:28,ff:100, notes:[] } },
        pitch: { metrics: { stepCount: 2, riseMs: 55, overshootPct: 9, settleMs: 130, ssErrPct: 3 }, current: { p:47,i:80,d:30,ff:100 }, suggestion: { p:47,i:80,d:30,ff:100, notes:[] } },
        yaw:   { metrics: { stepCount: 1, riseMs: 60, overshootPct: 5, settleMs: 100, ssErrPct: 1 }, current: { p:40,i:80,d:0, ff:100 }, suggestion: { p:40,i:80,d:0, ff:100,  notes:[] } },
      },
      suggestedFc: {},
    })),
  }));
  vi.doMock('./tune-store.js', () => ({
    saveNewTune: vi.fn(),
  }));
  vi.doMock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
  vi.doMock('./window-chrome.js', () => ({
    registerWindow: vi.fn(), openWindow: vi.fn(), closeWindow: vi.fn(),
  }));
}

// Create a standard ctx with getConfig.
function makeCtx(cfgOverrides = {}) {
  return {
    getConfig: vi.fn(() => ({
      name: 'TestDrone',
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
        ...cfgOverrides,
      },
    })),
    applyConfig: vi.fn(),
    getFrames: vi.fn(() => []),
    runActiveTest: vi.fn(() => Promise.resolve([])),
    getDroneName: vi.fn(() => 'TestDrone'),
  };
}

async function setupRender(ctx) {
  vi.resetModules();
  applyMocks();
  const box = buildDocumentMock();
  const { toggleAutotunePanel } = await import('./autotune-panel.js');
  toggleAutotunePanel(ctx);
  return { html: box.value };
}

// ---------------------------------------------------------------------------
// Test suites
// ---------------------------------------------------------------------------

describe('autotune-panel: current-config table when report is null', () => {
  let html;

  beforeEach(async () => {
    ({ html } = await setupRender(makeCtx()));
  });

  it('renders the CURRENT RATES / PIDS section title', () => {
    expect(html).toContain('CURRENT RATES / PIDS');
  });

  it('renders the curve name in the rates caption', () => {
    expect(html).toContain('actual');
  });

  it('renders per-axis rc_rate cells', () => {
    expect(html).toContain('>70<');
  });

  it('renders per-axis rc_expo cells', () => {
    expect(html).toContain('>30<');
  });

  it('renders per-axis super_rate cells', () => {
    expect(html).toContain('>670<');
  });

  it('renders axis labels roll, pitch, yaw', () => {
    expect(html).toContain('roll');
    expect(html).toContain('pitch');
    expect(html).toContain('yaw');
  });

  it('renders PID P values', () => {
    expect(html).toContain('>45<');
    expect(html).toContain('>47<');
    expect(html).toContain('>40<');
  });

  it('renders the rates table headers (RC Rate, Expo, Rate)', () => {
    expect(html).toContain('RC Rate');
    expect(html).toContain('Expo');
  });

  it('renders the pid table headers (P, I, D, FF)', () => {
    expect(html).toContain('>P<');
    expect(html).toContain('>I<');
    expect(html).toContain('>D<');
    expect(html).toContain('>FF<');
  });
});

describe('autotune-panel: toolbar always present', () => {
  let html;

  beforeEach(async () => {
    ({ html } = await setupRender(makeCtx()));
  });

  it('renders the Analyze last flight button', () => {
    expect(html).toContain('id="at-analyze"');
    expect(html).toContain('Analyze last flight');
  });

  it('renders the Run active test button', () => {
    expect(html).toContain('id="at-active"');
    expect(html).toContain('Run active test');
  });

  it('Apply suggestion button is disabled when no report', () => {
    // disabled attribute or disabled value in the markup
    expect(html).toContain('id="at-apply"');
    expect(html).toMatch(/id="at-apply"[^>]* disabled/);
  });

  it('Save as tune button is disabled when no report', () => {
    expect(html).toContain('id="at-save"');
    expect(html).toMatch(/id="at-save"[^>]* disabled/);
  });

  it('auto-apply checkbox is present', () => {
    expect(html).toContain('id="at-autoapply"');
  });
});

describe('autotune-panel: graceful degradation — missing getConfig', () => {
  it('does not crash and omits the rates/PIDs table when ctx has no getConfig', async () => {
    const ctx = {
      // getConfig intentionally absent
      applyConfig: vi.fn(),
      getFrames: vi.fn(() => []),
      runActiveTest: vi.fn(() => Promise.resolve([])),
      getDroneName: vi.fn(() => 'TestDrone'),
    };
    const { html } = await setupRender(ctx);

    // Toolbar must still be present.
    expect(html).toContain('id="at-analyze"');
    // The current-rates section must be absent (ctx.getConfig is not a function).
    expect(html).not.toContain('CURRENT RATES / PIDS');
  });

  it('does not crash and omits the table when ctx is null', async () => {
    // toggleAutotunePanel is called with null ctx (edge case: partial context).
    vi.resetModules();
    applyMocks();
    const box = buildDocumentMock();
    const { toggleAutotunePanel } = await import('./autotune-panel.js');
    // Should not throw.
    expect(() => toggleAutotunePanel(null)).not.toThrow();
    expect(box.value).toContain('id="at-analyze"');
    expect(box.value).not.toContain('CURRENT RATES / PIDS');
  });
});

describe('autotune-panel: graceful degradation — getConfig throws', () => {
  it('omits the table when getConfig throws and still renders the toolbar', async () => {
    const ctx = {
      getConfig: vi.fn(() => { throw new Error('sim not ready'); }),
      applyConfig: vi.fn(),
      getFrames: vi.fn(() => []),
      runActiveTest: vi.fn(() => Promise.resolve([])),
      getDroneName: vi.fn(() => 'TestDrone'),
    };
    const { html } = await setupRender(ctx);

    expect(html).toContain('id="at-analyze"');
    expect(html).not.toContain('CURRENT RATES / PIDS');
  });
});

describe('autotune-panel: fmtCell — undefined / null PID values render as em-dash', () => {
  it('shows — for undefined PID fields', async () => {
    const ctx = makeCtx();
    ctx.getConfig = vi.fn(() => ({
      name: 'TestDrone',
      fc: {
        rates: {
          roll:  { curve: 'actual', rc_rate: 70, rc_expo: 30, super_rate: 670 },
          pitch: { curve: 'actual', rc_rate: 70, rc_expo: 30, super_rate: 670 },
          yaw:   { curve: 'actual', rc_rate: 70, rc_expo: 20, super_rate: 500 },
        },
        pid: {
          roll:  { p: undefined, i: null, d: NaN, ff: 100 },
          pitch: { p: 47, i: 80, d: 30, ff: 100 },
          yaw:   { p: 40, i: 80, d: 0,  ff: 100 },
        },
      },
    }));
    const { html } = await setupRender(ctx);

    // fmtCell returns '—' for undefined, null, and NaN.
    expect(html).toContain('—');
  });
});

describe('autotune-panel: graceful degradation — fc.rates or fc.pid missing', () => {
  it('omits the rates/PIDs table when fc.rates is absent', async () => {
    const ctx = makeCtx();
    ctx.getConfig = vi.fn(() => ({
      name: 'TestDrone',
      fc: { pid: { roll: { p:45,i:80,d:30,ff:100 }, pitch:{p:47,i:80,d:30,ff:100}, yaw:{p:40,i:80,d:0,ff:100} } },
    }));
    const { html } = await setupRender(ctx);
    expect(html).not.toContain('CURRENT RATES / PIDS');
    expect(html).toContain('id="at-analyze"');
  });

  it('omits the rates/PIDs table when fc itself is absent', async () => {
    const ctx = makeCtx();
    ctx.getConfig = vi.fn(() => ({ name: 'TestDrone' }));
    const { html } = await setupRender(ctx);
    expect(html).not.toContain('CURRENT RATES / PIDS');
    expect(html).toContain('id="at-analyze"');
  });
});
