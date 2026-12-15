// Release operations & offline diagnostics helper.
// - Versioned localStorage hygiene/migration (quarantines corrupt JSON keys
//   without wiping valid user tunes, courses, or controller mappings).
// - Local-only runtime error ring buffer + copy-to-clipboard bug report
//   (zero external network calls or telemetry).

export const APP_VERSION = '0.10.0';
export const STORAGE_SCHEMA_KEY = 'fpvsim_storage_schema_v';
export const STORAGE_SCHEMA_VERSION = 1;

const JSON_STORAGE_KEYS = [
  'fpvsim_tunes_v1',
  'fpvsim_courses_v1',
  'fpvsim_leaderboard_v1',
  'fpvsim_controller_mappings_v1',
  'fpvsim_custom_drones_v1',
  'fpvsim_window_state_v1',
  'fpvsim_freestyle_lb_v1',
  'fpvsim_render_quality_v1',
];

const MAX_ERRORS = 12;
const _recentErrors = [];
let _captureInstalled = false;

export function recordRuntimeError(source, err) {
  const message = err instanceof Error
    ? `${err.name}: ${err.message}`
    : (typeof err === 'string' ? err : String(err ?? 'Unknown error'));
  const stack = err instanceof Error && err.stack
    ? err.stack.split('\n').slice(0, 4).join('\n')
    : '';
  _recentErrors.push({
    at: new Date().toISOString(),
    source: String(source || 'runtime'),
    message,
    stack,
  });
  if (_recentErrors.length > MAX_ERRORS) _recentErrors.shift();
}

export function getRecentErrors() {
  return _recentErrors.slice();
}

export function clearRecentErrors() {
  _recentErrors.length = 0;
}

export function installGlobalErrorCapture() {
  if (_captureInstalled || typeof window === 'undefined' || !window.addEventListener) return;
  _captureInstalled = true;
  window.addEventListener('error', (ev) => {
    recordRuntimeError('window.error', ev?.error || ev?.message || 'Script error');
  });
  window.addEventListener('unhandledrejection', (ev) => {
    recordRuntimeError('unhandledrejection', ev?.reason || 'Promise rejected');
  });
}

/**
 * Inspect known JSON storage keys and quarantine any corrupt/unparseable value
 * so a bad persisted record can never crash-loop startup. Stamps the schema
 * version once checked.
 */
export function runStorageMigrations(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const result = {
    previousVersion: 0,
    currentVersion: STORAGE_SCHEMA_VERSION,
    quarantined: [],
  };
  if (!storage || typeof storage.getItem !== 'function') return result;

  try {
    const rawVer = storage.getItem(STORAGE_SCHEMA_KEY);
    result.previousVersion = rawVer ? Number(rawVer) || 0 : 0;
  } catch {
    return result;
  }

  for (const key of JSON_STORAGE_KEYS) {
    let raw = null;
    try {
      raw = storage.getItem(key);
    } catch {
      continue;
    }
    if (raw === null || raw === undefined || raw === '') continue;
    try {
      JSON.parse(raw);
    } catch {
      try {
        storage.setItem(`fpvsim_corrupt_backup_${key}`, raw.slice(0, 4096));
        storage.removeItem(key);
        result.quarantined.push(key);
      } catch { /* storage quota or private mode */ }
    }
  }

  try {
    storage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
  } catch { /* ignore */ }

  return result;
}

function detectWebGLInfo(renderer) {
  try {
    const gl = renderer?.renderer?.getContext?.();
    if (!gl) return 'unknown';
    const ext = gl.getExtension?.('WEBGL_debug_renderer_info');
    if (ext) {
      const vendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL);
      const gpu = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      return `${vendor} / ${gpu}`;
    }
    return String(gl.getParameter(gl.RENDERER) || 'WebGL');
  } catch {
    return 'unknown';
  }
}

function summarizeGamepads() {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    const pads = navigator.getGamepads() || [];
    const out = [];
    for (const p of pads) {
      if (!p) continue;
      out.push({
        id: p.id,
        mapping: p.mapping || 'raw',
        axes: p.axes?.length ?? 0,
        buttons: p.buttons?.length ?? 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Build a clean, privacy-safe markdown bug report for local copy/paste.
 */
export function buildDiagnosticsReport(ctx = {}) {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const win = typeof window !== 'undefined' ? window : {};
  const pads = summarizeGamepads();
  const errors = getRecentErrors();
  const lines = [
    '### FPV Simulator Bug Report',
    `- **App version**: ${APP_VERSION}`,
    `- **UI mode**: ${ctx.uiMode || 'unknown'}`,
    `- **Venue / Map**: ${ctx.venue || 'unknown'}`,
    `- **Active drone**: ${ctx.droneName || 'unknown'}`,
    `- **Viewport**: ${win.innerWidth || '?'}×${win.innerHeight || '?'} @ ${win.devicePixelRatio || 1}x`,
    `- **GPU**: ${detectWebGLInfo(ctx.renderer)}`,
    `- **Browser**: ${nav.userAgent || 'unknown'}`,
    `- **Controllers**: ${pads.length ? pads.map(p => `${p.id} (${p.axes}a/${p.buttons}b, ${p.mapping})`).join('; ') : 'None (keyboard)'}`,
  ];
  if (ctx.extraNote) lines.push(`- **Context**: ${ctx.extraNote}`);
  if (errors.length) {
    lines.push('', '#### Recent errors');
    for (const e of errors.slice(-5)) {
      lines.push(`- \`[${e.at}] ${e.source}\`: ${e.message}`);
      if (e.stack) lines.push('  ```', ...e.stack.split('\n').map(l => `  ${l}`), '  ```');
    }
  } else {
    lines.push('- **Recent errors**: none');
  }
  return lines.join('\n');
}

export async function copyDiagnosticsReport(ctx = {}) {
  const text = buildDiagnosticsReport(ctx);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return { copied: true, text };
    } catch { /* fall through */ }
  }
  if (typeof document !== 'undefined' && document.body?.appendChild) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select?.();
      const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      ta.remove?.();
      return { copied: !!ok, text };
    } catch { /* ignore */ }
  }
  return { copied: false, text };
}
