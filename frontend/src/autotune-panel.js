// Autotune panel (O key): step-response analysis -> suggested PIDF gains.
//
// Two data sources, one analyzer: "Analyze last flight" reads the recorder's
// raw buffer from normal flying; "Run active test" scripts a clean stick
// program (autotune-runner) and analyzes that. Output is a per-axis report with
// before/after gains and a fit-quality readout; nothing is applied until the
// user clicks Apply (or saves the suggestion as a tune).

import { analyzeFrames, AXES } from './autotune.js';
import { saveNewTune } from './tune-store.js';
import { flashBanner } from './status-banner.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

let panelEl = null;
let visible = false;
let ctx = null;
let report = null;
let busy = false;
let statusMsg = '';
let autoApply = false;

export function toggleAutotunePanel(context) {
  visible = !visible;
  ctx = context;
  if (!visible) {
    closeWindow('autotune-panel');
    return;
  }
  if (!panelEl) {
    panelEl = document.createElement('div');
    panelEl.id = 'autotune-panel';
    document.getElementById('right-stack').appendChild(panelEl);
    registerWindow(panelEl, {
      id: 'autotune-panel', title: 'Autotune', defaultSize: { width: 340 },
      persistOpen: true,
      onClose: () => { visible = false; },
    });
  }
  render();
  openWindow('autotune-panel');
}

export function isAutotunePanelVisible() { return visible; }

function setStatus(msg) { statusMsg = msg; render(); }

function fmt(x, d = 0, suffix = '') {
  return Number.isFinite(x) ? `${x.toFixed(d)}${suffix}` : '—';
}

function arrow(cur, sug) {
  if (sug > cur) return `<span class="at-up">${cur}→${sug}</span>`;
  if (sug < cur) return `<span class="at-down">${cur}→${sug}</span>`;
  return `<span class="at-same">${cur}</span>`;
}

function render() {
  if (!panelEl) return;
  let html = `<div class="panel-header">Autotune</div>`;

  // Action toolbar — all buttons live here permanently; the ones that need a
  // result (Apply / Save) are disabled until there is one, rather than appearing
  // and shifting the layout. Run buttons disable while a test is in flight.
  const noReport = !report;
  html += '<div class="panel-section at-toolbar">';
  html += `<button id="at-analyze" class="tuning-btn"${busy ? ' disabled' : ''}>Analyze last flight</button> `;
  html += `<button id="at-active" class="tuning-btn"${busy ? ' disabled' : ''}>Run active test</button> `;
  html += `<button id="at-apply" class="tuning-btn"${busy || noReport ? ' disabled' : ''}>Apply suggestion</button> `;
  html += `<button id="at-save" class="tuning-btn"${busy || noReport ? ' disabled' : ''}>Save as tune</button>`;
  html += `<label class="at-autoapply" style="display:block;margin-top:6px;font-size:12px;"><input type="checkbox" id="at-autoapply"${autoApply ? ' checked' : ''}> Auto-apply after tune</label>`;
  html += `<div class="at-status">${statusMsg ? escapeHtml(statusMsg) : 'Fly sharp stick moves then Analyze, or run the active test (hover first; god mode is forced on during it).'}</div>`;
  html += '</div>';

  // Q9: before any test is run (report == null), show the live config's current
  // rates + PIDs so the panel isn't just buttons + an instruction string. Gives
  // a baseline to compare the eventual suggestion against. Guarded — getConfig
  // may be absent in tests / partial contexts.
  if (!report) {
    html += renderCurrentConfig();
  }

  if (report) {
    const q = Math.round(report.fitQuality * 100);
    html += '<div class="panel-section">';
    html += `<div class="panel-section-title">RESULT — fit ${q}%</div>`;
    html += `<div class="at-status">${report.frameCount} frames · ${fmt(report.durationS, 1, ' s')} · ${q < 40 ? 'low confidence, treat as a hint' : 'usable'}</div>`;

    for (const name of AXES) {
      const a = report.axes[name];
      const m = a.metrics;
      const c = a.current, s = a.suggestion;
      html += `<div class="at-axis"><div class="at-axis-name">${name}${m.stepCount ? '' : ' (no steps)'}</div>`;
      if (m.stepCount) {
        html += `<div class="at-metrics">steps ${m.stepCount} · rise ${fmt(m.riseMs, 0, ' ms')} · OS ${fmt(m.overshootPct, 0, '%')} · settle ${fmt(m.settleMs, 0, ' ms')} · ssErr ${fmt(m.ssErrPct, 0, '%')}</div>`;
      }
      html += `<table class="tuning-table"><tr><th>P</th><th>I</th><th>D</th><th>FF</th></tr><tr>`;
      html += `<td>${arrow(c.p, s.p)}</td><td>${arrow(c.i, s.i)}</td><td>${arrow(c.d, s.d)}</td><td>${arrow(c.ff, s.ff)}</td>`;
      html += '</tr></table>';
      if (s.notes && s.notes.length) {
        html += `<div class="at-notes">${s.notes.map(escapeHtml).join('<br>')}</div>`;
      }
      html += '</div>';
    }
  }

  panelEl.innerHTML = html;
  wire();
}

// Apply the current suggestion to the live drone. Returns true on success.
function applySuggestion() {
  if (!report) return false;
  const cfg = ctx.getConfig();
  cfg.fc = report.suggestedFc;
  try {
    ctx.applyConfig(cfg);
    flashBanner('autotune', 'Applied autotune suggestion');
    return true;
  } catch (e) {
    console.error('Apply failed:', e);
    setStatus('Apply rejected by sim (see console).');
    return false;
  }
}

function analyze(frames) {
  if (!frames || frames.length < 50) {
    report = null;
    setStatus('Not enough recorded data — arm and fly (or run the active test).');
    return;
  }
  const fc = ctx.getConfig().fc;
  report = analyzeFrames(frames, fc);
  const total = AXES.reduce((n, a) => n + report.axes[a].metrics.stepCount, 0);
  if (total === 0) {
    statusMsg = 'No clean step transitions found — fly sharper flicks or run the active test.';
    render();
    return;
  }
  statusMsg = `Analyzed ${report.frameCount} frames, ${total} steps.`;
  // Auto-apply when the pilot opted in and we have a usable result.
  if (autoApply && applySuggestion()) statusMsg += ' Auto-applied.';
  render();
}

function wire() {
  const analyzeBtn = panelEl.querySelector('#at-analyze');
  if (analyzeBtn) analyzeBtn.addEventListener('click', () => {
    try { analyze(ctx.getFrames()); }
    catch (e) { console.error('Analyze failed:', e); setStatus('Analyze failed (see console).'); }
  });

  const activeBtn = panelEl.querySelector('#at-active');
  if (activeBtn) activeBtn.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    setStatus('Running active test… level/punch, then yaw, roll, pitch steps.');
    try {
      const frames = await ctx.runActiveTest();
      busy = false;
      analyze(frames);
    } catch (e) {
      console.error('Active test failed:', e);
      busy = false;
      setStatus('Active test failed (see console).');
    }
  });

  const applyBtn = panelEl.querySelector('#at-apply');
  if (applyBtn) applyBtn.addEventListener('click', () => { applySuggestion(); });

  const autoCb = panelEl.querySelector('#at-autoapply');
  if (autoCb) autoCb.addEventListener('change', (e) => { autoApply = !!e.target.checked; });

  const saveBtn = panelEl.querySelector('#at-save');
  if (saveBtn) saveBtn.addEventListener('click', () => {
    if (!report) return;
    const name = window.prompt('Save suggestion as tune named:', 'Autotune');
    if (name === null) return;
    saveNewTune(ctx.getDroneName(), name, report.suggestedFc);
    flashBanner('autotune', `Saved tune: ${name || 'Autotune'}`);
  });
}

// Q9: render the live config's current rates + PIDs as a static read-only table.
// Returns '' if no usable config is reachable (e.g. context lacks getConfig, or
// the call throws) so the panel still renders its toolbar.
function renderCurrentConfig() {
  let fc;
  try {
    if (!ctx || typeof ctx.getConfig !== 'function') return '';
    const config = ctx.getConfig();
    fc = config && config.fc;
  } catch (e) {
    console.error('Autotune: could not read current config:', e);
    return '';
  }
  if (!fc || !fc.rates || !fc.pid) return '';

  const axes = ['roll', 'pitch', 'yaw'];
  let html = '<div class="panel-section">';
  html += '<div class="panel-section-title">CURRENT RATES / PIDS</div>';
  html += '<div class="at-status">Live config — run a test to get suggestions.</div>';

  // Rates table (raw Betaflight integers, as stored).
  const curve = fc.rates.roll && fc.rates.roll.curve ? fc.rates.roll.curve : '—';
  html += `<div class="at-axis-name" style="margin-top:4px;">Rates <span style="opacity:0.6;">(${escapeHtml(curve)})</span></div>`;
  html += '<table class="tuning-table"><tr><th></th><th>RC Rate</th><th>Expo</th><th>Rate</th></tr>';
  for (const axis of axes) {
    const r = fc.rates[axis] || {};
    html += `<tr><td class="tuning-axis">${axis}</td>`;
    html += `<td>${fmtCell(r.rc_rate)}</td><td>${fmtCell(r.rc_expo)}</td><td>${fmtCell(r.super_rate)}</td></tr>`;
  }
  html += '</table>';

  // PID table.
  html += '<div class="at-axis-name" style="margin-top:4px;">PIDs</div>';
  html += '<table class="tuning-table"><tr><th></th><th>P</th><th>I</th><th>D</th><th>FF</th></tr>';
  for (const axis of axes) {
    const p = fc.pid[axis] || {};
    html += `<tr><td class="tuning-axis">${axis}</td>`;
    html += `<td>${fmtCell(p.p)}</td><td>${fmtCell(p.i)}</td><td>${fmtCell(p.d)}</td><td>${fmtCell(p.ff)}</td></tr>`;
  }
  html += '</table></div>';
  return html;
}

function fmtCell(v) {
  return (v === undefined || v === null || Number.isNaN(v)) ? '—' : escapeHtml(String(v));
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = String(str);
  return div.innerHTML;
}
