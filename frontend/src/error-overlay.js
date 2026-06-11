// Full-screen, framework-free error overlay. Used for fatal failures the
// user would otherwise see only as a blank screen: a wasm init failure or a
// Rust panic (RuntimeError: unreachable) that has stopped the game loop.
//
// Plain DOM on purpose — it must work even when the rest of the app never
// finished booting, so it can't depend on the renderer or any panel module.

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

  const hint = document.createElement('div');
  hint.textContent = 'Reload the page to try again.';
  Object.assign(hint.style, { marginTop: '16px', color: '#cc9999', fontSize: '13px' });

  overlay.appendChild(heading);
  overlay.appendChild(detail);
  overlay.appendChild(hint);
  document.body.appendChild(overlay);

  // Surface it in the console too, but only this once.
  console.error(`${title}:`, err);
}

export function isFatalErrorShown() {
  return shown;
}
