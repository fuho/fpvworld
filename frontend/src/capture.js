// Screenshot & clip recorder for the FPV canvas.
//
// PNG screenshots: the WebGLRenderer is created WITHOUT preserveDrawingBuffer,
// so the drawing buffer is cleared after each composite. Reading it back has to
// happen in the same task that drew it. We therefore force one fresh render and
// call toBlob immediately, inside the same synchronous block, before the
// browser composites and discards the buffer.
//
// WEBM clips: canvas.captureStream() keeps a live MediaStream of the canvas
// regardless of preserveDrawingBuffer, so MediaRecorder can record the running
// render loop without any per-frame readback.
//
// A tiny REC indicator is mounted in #ui-overlay (matching status-banner's
// dark-pill idiom) and pulses while a clip is recording.

// Build a filesystem-safe timestamp like 2026-06-13_14-09-33 from a Date.
// Mirrors the blackbox export stamp (ISO, ':'/'.' swapped for '-') but local
// and split date_time so screenshots sort next to each other by day.
export function timestamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const d = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  const t = `${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
  return `${d}_${t}`;
}

// Compose a download filename: fpvsim_<label>_<stamp>.<ext>. The label is
// slugged (spaces -> '_', anything non-filename stripped) so a drone name like
// "Mini Freestyle" lands as Mini_Freestyle; empty labels collapse to 'capture'.
export function captureFilename(label, ext, date = new Date()) {
  const slug = String(label || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '');
  return `fpvsim_${slug || 'capture'}_${timestamp(date)}.${ext}`;
}

// Pick the first webm codec the browser will actually record. Chrome prefers
// vp9, Safari (17.4+) only exposes plain video/webm or mp4; returning '' lets
// MediaRecorder choose its default, and we fall back to .webm naming.
export function pickClipMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const t of candidates) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

// Trigger a browser download of a Blob without leaking the object URL.
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  // Revoke on the next tick so the click's navigation has grabbed the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- REC indicator (dark pill + pulsing dot, matches status-banner) ---------

let indicatorEl = null;

function ensureIndicator() {
  if (indicatorEl) return indicatorEl;
  if (typeof document === 'undefined') return null;

  // Keyframes for the pulsing dot, injected once.
  if (!document.getElementById('capture-rec-style')) {
    const style = document.createElement('style');
    style.id = 'capture-rec-style';
    style.textContent =
      '@keyframes fpvsim-rec-pulse{0%,100%{opacity:1}50%{opacity:0.25}}';
    document.head.appendChild(style);
  }

  const el = document.createElement('div');
  el.id = 'capture-rec-indicator';
  Object.assign(el.style, {
    position: 'fixed',
    top: '10px',
    right: '12px',
    display: 'none',
    alignItems: 'center',
    gap: '6px',
    background: 'rgba(40, 16, 16, 0.92)',
    border: '1px solid rgba(255, 60, 60, 0.6)',
    borderRadius: '6px',
    padding: '5px 12px',
    color: '#ff8c8c',
    fontFamily: "'Courier New', monospace",
    fontSize: '12px',
    boxShadow: '0 2px 12px rgba(0,0,0,0.5)',
    zIndex: '61',
    pointerEvents: 'none',
  });

  const dot = document.createElement('span');
  Object.assign(dot.style, {
    width: '9px',
    height: '9px',
    borderRadius: '50%',
    background: '#ff3030',
    animation: 'fpvsim-rec-pulse 1s ease-in-out infinite',
  });

  const label = document.createElement('span');
  label.textContent = 'REC';

  el.appendChild(dot);
  el.appendChild(label);

  const overlay = document.getElementById('ui-overlay') || document.body;
  overlay.appendChild(el);
  indicatorEl = el;
  return el;
}

function showIndicator() {
  const el = ensureIndicator();
  if (el) el.style.display = 'flex';
}

function hideIndicator() {
  if (indicatorEl) indicatorEl.style.display = 'none';
}

// --- Recorder ----------------------------------------------------------------

// One module-level recorder; the sim only has one canvas, so a single
// start/stop toggle is all the role needs.
let mediaRecorder = null;
let recordedChunks = [];
let clipLabelFn = null;

export function isRecording() {
  return !!mediaRecorder && mediaRecorder.state === 'recording';
}

// Grab a PNG of the current frame. `ctx` supplies the live canvas + a label
// (typically the active drone name) and an optional render() to force a fresh
// frame so the readback isn't a cleared buffer.
//
//   captureScreenshot({ canvas, getLabel, render })
//
// Returns true if a capture was kicked off, false if prerequisites are missing.
export function captureScreenshot(ctx) {
  const { canvas, getLabel, render } = ctx || {};
  if (!canvas) return false;

  // Redraw this instant so the WebGL backbuffer holds a complete frame, then
  // read it back synchronously in the same task (no preserveDrawingBuffer).
  if (typeof render === 'function') {
    try {
      render();
    } catch (e) {
      console.error('Screenshot: render before capture failed:', e);
    }
  }

  const label = getLabel ? getLabel() : '';
  const filename = captureFilename(label, 'png');

  canvas.toBlob((blob) => {
    if (!blob) {
      console.error('Screenshot: canvas.toBlob returned null');
      return;
    }
    downloadBlob(blob, filename);
  }, 'image/png');

  return true;
}

// Toggle clip recording. First call starts; second stops, assembles the chunks
// into one blob, and downloads it. `ctx` supplies the canvas + a label getter.
//
//   toggleClipRecording({ canvas, getLabel })
//
// Returns the new recording state (true = now recording, false = now stopped /
// could not start).
export function toggleClipRecording(ctx) {
  const { canvas, getLabel } = ctx || {};

  if (isRecording()) {
    stopClipRecording();
    return false;
  }

  if (!canvas || typeof canvas.captureStream !== 'function') {
    console.error('Clip: canvas.captureStream is unavailable');
    return false;
  }
  if (typeof MediaRecorder === 'undefined') {
    console.error('Clip: MediaRecorder is unavailable in this browser');
    return false;
  }

  let stream;
  try {
    stream = canvas.captureStream(60); // 60 fps target; browser may downshift
  } catch (e) {
    console.error('Clip: captureStream failed:', e);
    return false;
  }

  const mimeType = pickClipMimeType();
  try {
    mediaRecorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
  } catch (e) {
    console.error('Clip: MediaRecorder construction failed:', e);
    mediaRecorder = null;
    return false;
  }

  recordedChunks = [];
  clipLabelFn = getLabel || null;

  mediaRecorder.addEventListener('dataavailable', (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  });

  mediaRecorder.addEventListener('stop', () => {
    hideIndicator();
    const type = mediaRecorder?.mimeType || mimeType || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const label = clipLabelFn ? clipLabelFn() : '';
    const blob = new Blob(recordedChunks, { type });
    recordedChunks = [];
    mediaRecorder = null;
    clipLabelFn = null;
    if (blob.size > 0) {
      downloadBlob(blob, captureFilename(label, ext));
    } else {
      console.error('Clip: nothing recorded');
    }
  });

  // Time-slice so a long session doesn't buffer one huge blob in memory, and
  // so a tab crash still leaves usable chunks already flushed.
  mediaRecorder.start(1000);
  showIndicator();
  return true;
}

export function stopClipRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop(); // 'stop' handler assembles + downloads the clip
  }
}
