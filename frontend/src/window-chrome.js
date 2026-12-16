// Uniform chrome for every floating window in the sim (panels + HUD readouts).
//
// "Wrap, don't inject": registerWindow(bodyEl, opts) wraps an existing element
// in a `.app-window` frame and prepends a `.win-titlebar` (the drag handle)
// carrying a background-cycle button (◉ solid / ◐ dim / ○ transparent) and a ✕
// close button. The original element becomes `.win-body` and keeps writing its
// own innerHTML — so the panels and the per-frame HUD writers (ui.js) are left
// untouched. Windows are draggable + resizable; position / size / background
// (and, for HUD windows, open/closed) persist in localStorage.
//
// All wrappers are re-parented into one `#window-layer` so they share a single
// stacking context (above the HUD, below the menu bar and help overlay).
//
// The pure helpers (nextBg / clampRect / serializeState / parseState) are
// DOM-free and unit-tested in window-chrome.test.js.

const MENU_H = 26; // top menu-bar height — windows stay below it.
const BG_STATES = ['solid', 'dim', 'transparent'];
const BG_GLYPH = { solid: '◉', dim: '◐', transparent: '○' };
const KEEP_PX = 40; // always leave this much of a window grabbable on-screen.

// --- pure, DOM-free helpers (unit-tested) ----------------------------------

export function nextBg(cur) {
  const i = BG_STATES.indexOf(cur);
  return BG_STATES[(i + 1) % BG_STATES.length];
}

// Clamp a window rect so a grabbable strip always stays on-screen and the
// titlebar never hides under the menu bar.
export function clampRect(rect, vw, vh, menuH = MENU_H) {
  const w = rect.width || 0;
  const left = Math.min(Math.max(rect.left, -(w - KEEP_PX)), vw - KEEP_PX);
  const top = Math.min(Math.max(rect.top, menuH), vh - KEEP_PX);
  return { ...rect, left, top };
}

export function serializeState(state) {
  return JSON.stringify(state);
}

export function parseState(str) {
  if (!str) return null;
  try {
    const v = JSON.parse(str);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

// Decide a window's initial visibility from its opts + persisted state.
//  - Non-persistOpen windows: purely opts.startOpen (default closed).
//  - persistOpen windows: the saved open/closed flag wins when present;
//    otherwise fall back to opts.startOpen, defaulting OPEN for back-compat so
//    HUD windows (persistOpen, no startOpen) still show by default. Eager panels
//    that register at boot pass `startOpen: false` to stay closed until opened.
export function resolveStartOpen(opts = {}, saved = {}) {
  if (!opts.persistOpen) return !!opts.startOpen;
  if (typeof saved.open === 'boolean') return saved.open;
  return opts.startOpen ?? true;
}

// --- persistence (injectable storage, never throws) ------------------------

let storage = typeof window !== 'undefined' ? window.localStorage : null;
export function setWindowStorage(s) { storage = s; } // test seam

const keyFor = (id) => `fpvwin_${id}`;

function loadState(id) {
  try { return parseState(storage && storage.getItem(keyFor(id))); } catch { return null; }
}

function saveState(id, partial) {
  if (!storage) return;
  const next = { ...(loadState(id) || {}), ...partial };
  try { storage.setItem(keyFor(id), serializeState(next)); } catch { /* quota / blocked */ }
}

/** Returns true if `id`'s last-saved state has open === true.
 * Used at boot to decide which tool panels to re-open without requiring the
 * panel to have already registered its window (lazy panels never have). */
export function wasPersistedOpen(id) {
  return loadState(id)?.open === true;
}

// --- registry (survives HMR by living on window) ---------------------------

function registry() {
  if (typeof window === 'undefined') return new Map();
  if (!window.__fpvWindows) window.__fpvWindows = new Map();
  return window.__fpvWindows;
}

function layer() {
  let el = document.getElementById('window-layer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'window-layer';
    document.body.appendChild(el);
  }
  return el;
}

// Current CSS `zoom` applied to the window layer by the a11y UI-scale setting
// (1 when unscaled). getBoundingClientRect()/clientX are in *visual* (zoomed)
// pixels, but values written to style.left/top are in the layer's *pre-zoom*
// space and get multiplied by this factor on render — so drag math must divide
// visual coordinates by it. Returns 1 when no zoom / no layer.
function layerZoom() {
  const el = document.getElementById('window-layer');
  const z = el && parseFloat(el.style.zoom);
  return z && z > 0 ? z : 1;
}

export function isWindowOpen(id) {
  const r = registry().get(id);
  return !!r && r.el.style.display !== 'none';
}
export function openWindow(id) { const r = registry().get(id); if (r) setOpen(r, true); }
export function closeWindow(id) { const r = registry().get(id); if (r) setOpen(r, false); }
export function toggleWindow(id) {
  const r = registry().get(id);
  if (!r) return false;
  setOpen(r, r.el.style.display === 'none');
  return r.el.style.display !== 'none';
}

// --- internal ---------------------------------------------------------------

function setOpen(record, open) {
  // Re-entrancy guard: a misbehaving onOpen/onClose handler that calls
  // open/close/toggleWindow on the same window would recurse infinitely
  // (Maximum call stack size exceeded). Ignore nested setOpen on the same record.
  if (record._setOpenBusy) return;
  record._setOpenBusy = true;
  try {
    record.el.style.display = open ? '' : 'none';
    if (record.opts.persistOpen) saveState(record.id, { open });
    if (open && record.opts.onOpen) record.opts.onOpen();
    if (!open && record.opts.onClose) record.opts.onClose();
  } finally {
    record._setOpenBusy = false;
  }
}

function applyBg(win, bg) {
  for (const s of BG_STATES) win.classList.toggle(`win-bg-${s}`, s === bg);
  const btn = win.querySelector('.win-bg');
  if (btn) { btn.textContent = BG_GLYPH[bg]; btn.title = `Background: ${bg}`; }
}

let cascade = 0;
function applyDefaultPos(win, opts) {
  const dp = opts.defaultPos;
  if (dp) {
    for (const k of ['top', 'left', 'right', 'bottom']) {
      if (dp[k] != null) win.style[k] = typeof dp[k] === 'number' ? `${dp[k]}px` : dp[k];
    }
    if (dp.center) {
      // Centre horizontally once the frame has a measured width.
      requestAnimationFrame(() => {
        win.style.left = `${Math.max(10, (window.innerWidth - win.offsetWidth) / 2)}px`;
        win.style.right = 'auto';
      });
    }
  } else {
    const n = cascade++ % 8;
    win.style.top = `${MENU_H + 24 + n * 26}px`;
    win.style.left = `${Math.max(60, window.innerWidth / 2 - 150) + n * 26}px`;
  }
}

function applyRect(win, opts, saved) {
  win.style.position = 'fixed';
  if (opts.defaultSize) {
    if (opts.defaultSize.width) win.style.width = `${opts.defaultSize.width}px`;
    if (opts.defaultSize.height) win.style.height = `${opts.defaultSize.height}px`;
  }
  if (saved.width) win.style.width = `${saved.width}px`;
  if (saved.height) win.style.height = `${saved.height}px`;
  if (typeof saved.left === 'number' && typeof saved.top === 'number') {
    win.style.left = `${saved.left}px`;
    win.style.top = `${saved.top}px`;
    win.style.right = 'auto';
    win.style.bottom = 'auto';
  } else {
    applyDefaultPos(win, opts);
  }
}

// Freeze a corner-anchored window to explicit left/top so dragging/clamping has
// a single coordinate system to work in.
function freezeToLeftTop(win) {
  const r = win.getBoundingClientRect();
  const z = layerZoom();
  // r is visual; style.left is pre-zoom, so divide to keep the window put.
  win.style.left = `${r.left / z}px`;
  win.style.top = `${r.top / z}px`;
  win.style.right = 'auto';
  win.style.bottom = 'auto';
  return r;
}

function wireDrag(record, handle) {
  const win = record.el;
  let startX = 0, startY = 0, baseL = 0, baseT = 0, dragging = false;
  let menuHeight = MENU_H;
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.win-controls')) return; // buttons aren't drag handles
    dragging = true;
    // Studio shares the frame with the sim and has a taller, responsive menu.
    menuHeight = document.getElementById('menu-bar')?.getBoundingClientRect().bottom || MENU_H;
    const r = freezeToLeftTop(win);
    baseL = r.left; baseT = r.top; startX = e.clientX; startY = e.clientY;
    try { handle.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    e.preventDefault();
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    // baseL/baseT and clientX/Y are visual px; offsetWidth is pre-zoom, so scale
    // it up to visual for the on-screen clamp, then divide the result back to the
    // layer's pre-zoom space before writing style.left/top.
    const z = layerZoom();
    const c = clampRect(
      { left: baseL + (e.clientX - startX), top: baseT + (e.clientY - startY),
        width: win.offsetWidth * z, height: win.offsetHeight * z },
      window.innerWidth, window.innerHeight, menuHeight,
    );
    win.style.left = `${c.left / z}px`;
    win.style.top = `${c.top / z}px`;
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    try { handle.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    saveState(record.id, { left: parseFloat(win.style.left), top: parseFloat(win.style.top) });
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

function wireResize(record) {
  const win = record.el;

  // Keep an inner canvas (debug view) sized to the body. The observer is used
  // ONLY for this callback — never for persistence, so automatic content
  // reflows (the HUD writes innerHTML every frame) don't pollute storage.
  if (typeof ResizeObserver !== 'undefined' && record.opts.onResize) {
    const ro = new ResizeObserver(() => {
      const b = record.body;
      record.opts.onResize(b.clientWidth, b.clientHeight);
    });
    ro.observe(win);
    record._ro = ro;
  }

  // Persist size only on a real user resize: a pointer press that isn't on the
  // titlebar (that's a drag) and whose release left the box a different size.
  let downW = 0, downH = 0, tracking = false;
  win.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.win-titlebar')) return;
    tracking = true; downW = win.offsetWidth; downH = win.offsetHeight;
  });
  const settle = () => {
    if (!tracking) return;
    tracking = false;
    if (win.offsetWidth !== downW || win.offsetHeight !== downH) {
      saveState(record.id, { width: win.offsetWidth, height: win.offsetHeight });
    }
  };
  win.addEventListener('pointerup', settle);
  win.addEventListener('pointercancel', settle);
}

// Wrap `bodyEl` in window chrome. Idempotent: a second call returns the
// existing record (HMR-safe). `opts`:
//   id          stable persistence key (default bodyEl.id)
//   title       titlebar label
//   defaultBg   'solid' | 'dim' | 'transparent' (default 'solid')
//   defaultPos  { top, left, right, bottom, center } in px / css strings
//   defaultSize { width, height } in px
//   persistOpen remember open/closed across reloads (HUD windows)
//   startOpen   initial visibility for non-persisted windows (default false)
//   hud         true → read-only HUD overlay; outer frame is pointer-events:none
//               so clicks pass through to the 3D canvas; titlebar stays
//               draggable/closable via pointer-events:auto on hover
//   onResize    (bodyW, bodyH) => void  (e.g. resize an inner canvas)
//   onClose / onOpen callbacks (keep a panel's own flag in sync)
export function registerWindow(bodyEl, opts = {}) {
  const id = opts.id || bodyEl.id;
  const existing = registry().get(id);
  if (existing) return existing;

  const win = document.createElement('div');
  win.className = 'app-window';
  win.dataset.win = id;
  if (opts.hud) win.dataset.hud = '';

  const bar = document.createElement('div');
  bar.className = 'win-titlebar';
  bar.innerHTML =
    '<span class="win-title"></span>'
    + '<span class="win-controls">'
    + '<button class="win-bg" type="button"></button>'
    + '<button class="win-close" type="button" title="Close">✕</button>'
    + '</span>';
  bar.querySelector('.win-title').textContent = opts.title || id;

  // Wrap the body, then lift the whole frame into the shared window layer.
  win.appendChild(bar);
  win.appendChild(bodyEl);
  bodyEl.classList.add('win-body');
  // Don't force the body's `display` — the wrapper owns visibility, and the
  // body keeps its own layout (e.g. #sticks / #right-stack are flex). Clearing
  // any stale inline display also undoes the old per-panel show/hide.
  bodyEl.style.removeProperty('display');
  layer().appendChild(win);

  const record = { id, el: win, body: bodyEl, opts };
  registry().set(id, record);

  const saved = loadState(id) || {};
  let bg = saved.bg || opts.defaultBg || 'solid';
  applyBg(win, bg);
  bar.querySelector('.win-bg').addEventListener('click', (e) => {
    e.stopPropagation();
    bg = nextBg(bg);
    applyBg(win, bg);
    saveState(id, { bg });
  });
  bar.querySelector('.win-close').addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(record, false);
  });

  applyRect(win, opts, saved);
  wireDrag(record, bar);
  wireResize(record);

  const startOpen = resolveStartOpen(opts, saved);
  win.style.display = startOpen ? '' : 'none';

  return record;
}
