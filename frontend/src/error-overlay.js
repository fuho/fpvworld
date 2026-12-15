// Full-screen, framework-free error overlay. Used for fatal failures the
// user would otherwise see only as a blank screen: a wasm init failure or a
// Rust panic (RuntimeError: unreachable) that has stopped the game loop.
//
// Plain DOM on purpose — it must work even when the rest of the app never
// finished booting, so it can't depend on the renderer or any panel module.
import { recordRuntimeError, copyDiagnosticsReport } from './release-ops.js';

let shown = false;

function formatError(err) {
  if (err == null) return 'Unknown error';
  if (err instanceof Error) return `${err.message}\n\n${err.stack || ''}`.trim();
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

// Render the overlay once. Subsequent calls are no-ops so a panic firing at
// 60 Hz can't restack overlays or spam the DOM.
export function showFatalError(title, err) {
  recordRuntimeError(title || 'fatal', err);
  if (shown) return;
  shown = true;

  // The loading splash, if still up, would sit on top — hide it.
  const loading = document.getElementById('loading');
  if (loading) loading.style.display = 'none';

  const overlay = document.createElement('div');
  overlay.id = 'fatal-error-overlay';
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '10000',
    background: 'rgba(15, 10, 20, 0.97)',
    color: '#ffdddd',
    fontFamily: "'Courier New', monospace",
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px',
    textAlign: 'center',
    overflow: 'auto',
  });

  const heading = document.createElement('div');
  heading.textContent = title;
  Object.assign(heading.style, {
    color: '#ff5555',
    fontSize: '22px',
    fontWeight: 'bold',
    marginBottom: '16px',
  });

  const detail = document.createElement('pre');
  detail.textContent = formatError(err);
  Object.assign(detail.style, {
    maxWidth: '800px',
    maxHeight: '50vh',
    overflow: 'auto',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: '12px',
    color: '#ffaaaa',
    background: 'rgba(0,0,0,0.4)',
    border: '1px solid rgba(255, 80, 80, 0.4)',
    borderRadius: '6px',
    padding: '12px',
    textAlign: 'left',
  });

  const actions = document.createElement('div');
  Object.assign(actions.style, {
    display: 'flex',
    gap: '10px',
    marginTop: '18px',
    flexWrap: 'wrap',
    justifyContent: 'center',
  });

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Copy bug report';
  Object.assign(copyBtn.style, {
    padding: '8px 14px',
    borderRadius: '6px',
    border: '1px solid rgba(255, 160, 160, 0.45)',
    background: 'rgba(255, 90, 90, 0.16)',
    color: '#ffecec',
    fontFamily: 'inherit',
    fontSize: '12px',
    cursor: 'pointer',
  });
  copyBtn.addEventListener?.('click', async () => {
    const res = await copyDiagnosticsReport({ extraNote: title });
    copyBtn.textContent = res.copied ? 'Bug report copied' : 'Report logged to console';
    if (!res.copied) console.info(res.text);
  });

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.textContent = 'Reload simulator';
  Object.assign(reloadBtn.style, {
    padding: '8px 14px',
    borderRadius: '6px',
    border: '1px solid rgba(255, 255, 255, 0.25)',
    background: 'rgba(255, 255, 255, 0.08)',
    color: '#fff',
    fontFamily: 'inherit',
    fontSize: '12px',
    cursor: 'pointer',
  });
  reloadBtn.addEventListener?.('click', () => window.location?.reload?.());

  actions.appendChild(copyBtn);
  actions.appendChild(reloadBtn);

  const hint = document.createElement('div');
  hint.textContent = 'Reload the page to try again, or copy the offline bug report to share.';
  Object.assign(hint.style, { marginTop: '14px', color: '#cc9999', fontSize: '13px' });

  overlay.appendChild(heading);
  overlay.appendChild(detail);
  overlay.appendChild(actions);
  overlay.appendChild(hint);
  document.body.appendChild(overlay);

  // Surface it in the console too, but only this once.
  console.error(`${title}:`, err);
}

export function isFatalErrorShown() {
  return shown;
}
