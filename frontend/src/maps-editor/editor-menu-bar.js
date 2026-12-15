/**
 * editor-menu-bar.js — Self-contained menu bar for the Map Editor.
 *
 * Mirrors the pattern from menu-bar.js but is completely independent:
 * no input.js, no triggerAction, no sim modules. All actions come from
 * the `actions` parameter passed to initEditorMenuBar().
 *
 * Usage:
 *   import { initEditorMenuBar } from './editor-menu-bar.js';
 *   const { dispose } = initEditorMenuBar({ onNew, onSave, ... });
 *
 * Menu structure (IA-reviewed 2026-06-17):
 *   File    — document lifecycle (new / open / save / export / test-fly)
 *   Edit    — undo/redo (future) + brush parameter focus shortcuts
 *   View    — viewport toggles (2D/3D, grid, frame, outliner)
 *   Map     — map-level settings + procedural generation
 *             ↑ PROC-GEN INSERTION POINT: add items/separator after Map Properties
 *   Terrain — sculpt tools + zone paint + scatter
 *             ↑ SCATTER INSERTION POINT: add items/separator after Zone Paint
 *   Object  — object tool + palette + future placement helpers
 *   Help    — keyboard shortcuts reference
 */

// ---------------------------------------------------------------------------
// CSS injection — these class names match the sim's menu bar so the editor
// looks consistent. The sim's styles live in index.html (not a shared CSS
// file), so we inject our own <style> block here.
// ---------------------------------------------------------------------------

const STYLE_ID = 'editor-menu-bar-style';

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #editor-menu-bar {
      display: flex;
      align-items: stretch;
      background: #14171c;
      border-bottom: 1px solid #2a2f38;
      font-size: 12px;
      font-family: 'SF Mono', 'Menlo', monospace;
      user-select: none;
      flex-shrink: 0;
      z-index: 100;
    }
    #editor-menu-bar .menu-group-wrap {
      position: relative;
      display: flex;
    }
    #editor-menu-bar .menu-group {
      background: none;
      border: none;
      color: #c9d1d9;
      cursor: pointer;
      padding: 0 12px;
      font-size: 12px;
      font-family: inherit;
      height: 28px;
      display: flex;
      align-items: center;
    }
    #editor-menu-bar .menu-group:hover,
    #editor-menu-bar .menu-group.active {
      background: rgba(25, 240, 165, 0.16);
      color: #fff;
    }
    #editor-menu-bar .menu-dropdown {
      display: none;
      position: absolute;
      top: 28px;
      left: 0;
      min-width: 240px;
      background: rgba(20, 23, 28, 0.98);
      border: 1px solid #2a2f38;
      border-top: none;
      border-radius: 0 0 6px 6px;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
      padding: 4px 0;
      z-index: 200;
    }
    #editor-menu-bar .menu-dropdown.open { display: block; }
    #editor-menu-bar .menu-item {
      display: grid;
      grid-template-columns: 16px 1fr auto;
      align-items: center;
      gap: 8px;
      width: 100%;
      background: none;
      border: none;
      color: #c9d1d9;
      cursor: pointer;
      padding: 5px 12px;
      font-size: 12px;
      font-family: inherit;
      text-align: left;
    }
    #editor-menu-bar .menu-item:hover:not([data-disabled="1"]) {
      background: rgba(25, 240, 165, 0.16);
      color: #fff;
    }
    #editor-menu-bar .menu-item[data-disabled="1"] {
      opacity: 0.38;
      cursor: default;
    }
    #editor-menu-bar .menu-separator {
      border: none;
      border-top: 1px solid #2a2f38;
      margin: 4px 0;
    }
    #editor-menu-bar .menu-section-header {
      padding: 4px 12px 2px;
      font-size: 9px;
      letter-spacing: 0.8px;
      color: #4e5560;
      text-transform: uppercase;
      cursor: default;
      user-select: none;
    }
    #editor-menu-bar .mi-check { color: #19f0a5; text-align: center; font-size: 11px; }
    #editor-menu-bar .mi-label { flex: 1; }
    #editor-menu-bar .mi-key {
      color: #f0a519;
      font-family: monospace;
      font-size: 10px;
      opacity: 0.85;
      white-space: nowrap;
    }
  `;
  document.head.appendChild(style);
}

// ---------------------------------------------------------------------------
// Menu definition
// ---------------------------------------------------------------------------

function buildMenuDef(actions) {
  return [
    // ── FILE ──────────────────────────────────────────────────────────────────
    // Document lifecycle: create → load → save/export → test.
    {
      title: 'File',
      items: [
        { label: 'New Map',      key: 'Ctrl+N', onClick: () => actions.onNew?.() },
        { label: 'Open / Load',  key: 'Ctrl+O', onClick: () => actions.onOpen?.() },
        { label: 'Open saved map…', onClick: () => actions.onOpenSaved?.() },
        { separator: true },
        { label: 'Load built-in map ▸ Island World', key: '', onClick: () => actions.onLoadBuiltIn?.('world') },
        { label: 'Load built-in map ▸ Bando',        key: '', onClick: () => actions.onLoadBuiltIn?.('bando') },
        { label: 'Load built-in map ▸ Alder Valley', key: '', onClick: () => actions.onLoadBuiltIn?.('alder') },
        { label: 'Load built-in map ▸ Canyon',       key: '', onClick: () => actions.onLoadBuiltIn?.('canyon') },
        { separator: true },
        { label: 'Save',        key: 'Ctrl+S', onClick: () => actions.onSave?.() },
        { label: 'Export JSON', key: 'Ctrl+E', onClick: () => actions.onExport?.() },
        { separator: true },
        { label: 'Test Fly',     key: 'Ctrl+T', onClick: () => actions.onTestFly?.() },
        { separator: true },
        { label: 'Send to Race', key: 'Ctrl+R', onClick: () => actions.onSendToRace?.() },
      ],
    },

    // ── EDIT ──────────────────────────────────────────────────────────────────
    // Land-use undo/redo + quick-focus brush controls.
    {
      title: 'Edit',
      items: [
        { label: 'Undo land use',         key: 'Ctrl+Z', onClick: () => actions.onUndo?.() },
        { label: 'Redo land use',         key: 'Ctrl+Y', onClick: () => actions.onRedo?.() },
        { separator: true },
        // These focus the brush sliders in the tool rail so keyboard-only
        // users can reach them without mousing over the rail.
        { label: 'Focus Brush Radius',   key: '', onClick: () => { document.querySelector('[data-rail-param="radius"]')?.focus(); } },
        { label: 'Focus Brush Strength', key: '', onClick: () => { document.querySelector('[data-rail-param="strength"]')?.focus(); } },
        { label: 'Focus Brush Falloff',  key: '', onClick: () => { document.querySelector('[data-rail-param="falloff"]')?.focus(); } },
      ],
    },

    // ── VIEW ──────────────────────────────────────────────────────────────────
    // Viewport / display toggles: mode switch, overlays, camera framing.
    {
      title: 'View',
      items: [
        { label: 'Toggle 2D / 3D',  key: 'Tab',  onClick: () => actions.onToggleMode?.() },
        { separator: true },
        { label: 'Grid',            key: 'G',    onClick: () => actions.onToggleGrid?.() },
        { label: 'Frame Map',       key: 'Home', onClick: () => actions.onFrameMap?.() },
        { separator: true },
        {
          label: 'Object Outliner',
          key: '',
          onClick: () => {
            const el = document.getElementById('object-outliner');
            if (el) el.scrollIntoView({ behavior: 'smooth' });
          },
        },
      ],
    },

    // ── MAP ───────────────────────────────────────────────────────────────────
    // Map-level settings and procedural generation of the terrain/world.
    //
    // PROC-GEN INSERTION POINT — add a separator + "Procedural Generation…"
    // item here (e.g. after Map Properties) when the proc-gen workstream lands.
    {
      title: 'Map',
      items: [
        { label: 'Map Properties',      key: 'M', onClick: () => actions.onMapProperties?.() },
        // key intentionally blank: 'P' is the Plateau sculpt tool; the proc-gen
        // panel is always visible in the sidebar, so the menu item is a shortcut-less jump.
        { label: 'Procedural Gen…',     key: '',  onClick: () => actions.onProcGen?.() },
      ],
    },

    // ── TERRAIN ───────────────────────────────────────────────────────────────
    // Sculpt tools activate the corresponding tool in the rail (same as
    // pressing the keyboard shortcut). Grouped: sculpt brushes → zone → scatter.
    //
    // SCATTER INSERTION POINT — add a separator + "Scatter Objects…" item
    // after Zone Paint when the scatter workstream lands.
    {
      title: 'Terrain',
      items: [
        { sectionHeader: 'Sculpt Brushes' },
        { label: 'Raise',   key: 'H', onClick: () => actions.onSelectTool?.('raise') },
        { label: 'Lower',   key: 'L', onClick: () => actions.onSelectTool?.('lower') },
        { label: 'Flatten', key: 'F', onClick: () => actions.onSelectTool?.('flatten') },
        { label: 'Smooth',  key: 'S', onClick: () => actions.onSelectTool?.('smooth') },
        { label: 'Plateau', key: 'P', onClick: () => actions.onSelectTool?.('plateau') },
        { separator: true },
        { sectionHeader: 'Paint' },
        { label: 'Land use', key: 'U', onClick: () => actions.onSelectTool?.('land') },
        { label: 'Zone Paint', key: 'Z', onClick: () => actions.onSelectTool?.('zone') },
        // ↓ SCATTER INSERTION POINT
        // { separator: true },
        // { label: 'Scatter Objects…', key: '', onClick: () => actions.onSelectTool?.('scatter') },
      ],
    },

    // ── OBJECT ────────────────────────────────────────────────────────────────
    // Object placement and the object palette.
    {
      title: 'Object',
      items: [
        { label: 'Objects Tool', key: 'O', onClick: () => actions.onSelectTool?.('object') },
        { separator: true },
        {
          label: 'Object Palette',
          key: '',
          onClick: () => {
            const palette = document.getElementById('palette');
            if (palette) palette.scrollIntoView({ behavior: 'smooth' });
            else console.info('[editor-menu-bar] Object Palette — Phase 3');
          },
        },
      ],
    },

    // ── HELP ──────────────────────────────────────────────────────────────────
    {
      title: 'Help',
      items: [
        { label: 'Keyboard Shortcuts', key: '?', onClick: () => actions.onHelp?.() },
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// DOM builder
// ---------------------------------------------------------------------------

function buildDropdown(items) {
  const dropdown = document.createElement('div');
  dropdown.className = 'menu-dropdown';

  for (const item of items) {
    if (item.separator) {
      const hr = document.createElement('hr');
      hr.className = 'menu-separator';
      dropdown.appendChild(hr);
      continue;
    }

    if (item.sectionHeader) {
      const hdr = document.createElement('div');
      hdr.className = 'menu-section-header';
      hdr.textContent = item.sectionHeader;
      dropdown.appendChild(hdr);
      continue;
    }

    const row = document.createElement('button');
    row.className = 'menu-item';
    if (item.disabled) row.dataset.disabled = '1';

    const check = document.createElement('span');
    check.className = 'mi-check';

    const label = document.createElement('span');
    label.className = 'mi-label';
    label.textContent = item.label;

    const key = document.createElement('span');
    key.className = 'mi-key';
    key.textContent = item.key || '';

    row.appendChild(check);
    row.appendChild(label);
    row.appendChild(key);

    if (!item.disabled) {
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAll(bar);
        item.onClick?.();
      });
    } else {
      row.addEventListener('click', (e) => e.stopPropagation());
    }

    dropdown.appendChild(row);
  }

  return dropdown;
}

// ---------------------------------------------------------------------------
// Close helper (scoped to the bar element)
// ---------------------------------------------------------------------------

function closeAll(bar) {
  bar.querySelectorAll('.menu-dropdown.open').forEach(d => d.classList.remove('open'));
  bar.querySelectorAll('.menu-group.active').forEach(b => b.classList.remove('active'));
}

// Keep a reference to the bar for close-all from global handlers
let bar;

// ---------------------------------------------------------------------------
// initEditorMenuBar
// ---------------------------------------------------------------------------

/**
 * Build and mount the editor menu bar.
 *
 * @param {Object} [actions]   Map of handler functions (all optional):
 *   onNew, onOpen, onSave, onExport, onTestFly,
 *   onUndo, onRedo,
 *   onToggleMode, onToggleGrid, onFrameMap,
 *   onMapProperties,
 *   onSelectTool(toolId),   — activates a tool in the rail (Terrain/Object menus)
 *   onHelp
 * @returns {{ dispose(): void }}
 */
export function initEditorMenuBar(actions = {}) {
  // Idempotent
  if (document.getElementById('editor-menu-bar')) {
    return { dispose: () => {} };
  }

  injectStyles();

  bar = document.createElement('div');
  bar.id = 'editor-menu-bar';
  bar.setAttribute('data-editor-ui', '1');

  const menuDef = buildMenuDef(actions);

  for (const group of menuDef) {
    const wrap = document.createElement('div');
    wrap.className = 'menu-group-wrap';

    const btn = document.createElement('button');
    btn.className = 'menu-group';
    btn.textContent = group.title;

    const dropdown = buildDropdown(group.items);

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = dropdown.classList.contains('open');
      closeAll(bar);
      if (!wasOpen) {
        dropdown.classList.add('open');
        btn.classList.add('active');
      }
    });

    wrap.appendChild(btn);
    wrap.appendChild(dropdown);
    bar.appendChild(wrap);
  }

  // Insert between header and #toolbar (or #main if toolbar is hidden)
  const toolbar = document.getElementById('toolbar');
  const mainEl = document.querySelector('main');
  const insertBefore = toolbar || mainEl;
  if (insertBefore && insertBefore.parentNode) {
    insertBefore.parentNode.insertBefore(bar, insertBefore);
  } else {
    document.body.appendChild(bar);
  }

  // Global close on outside click
  const onDocClick = () => closeAll(bar);
  document.addEventListener('click', onDocClick);

  // Escape closes all
  const onDocKeydown = (e) => {
    if (e.key === 'Escape') closeAll(bar);
  };
  document.addEventListener('keydown', onDocKeydown);

  // Global keyboard shortcuts
  const onWinKeydown = (e) => {
    // Don't fire shortcuts when typing in inputs
    const tag = document.activeElement?.tagName;
    if ((tag === 'INPUT' && !['checkbox', 'range'].includes(document.activeElement.type)) ||
        tag === 'TEXTAREA' || tag === 'SELECT') return;

    const ctrl = e.ctrlKey || e.metaKey;

    if (ctrl && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) actions.onRedo?.();
      else actions.onUndo?.();
      return;
    }
    if (ctrl && e.key === 'y') { e.preventDefault(); actions.onRedo?.(); return; }
    if (ctrl && e.key === 'n') { e.preventDefault(); actions.onNew?.();      return; }
    if (ctrl && e.key === 'o') { e.preventDefault(); actions.onOpen?.();     return; }
    if (ctrl && e.key === 's') { e.preventDefault(); actions.onSave?.();     return; }
    if (ctrl && e.key === 'e') { e.preventDefault(); actions.onExport?.();   return; }
    if (ctrl && e.key === 't') { e.preventDefault(); actions.onTestFly?.();    return; }
    if (ctrl && e.key === 'r') { e.preventDefault(); actions.onSendToRace?.(); return; }

    if (!ctrl) {
      if (e.key === 'Tab')  { e.preventDefault(); actions.onToggleMode?.(); return; }
      if (e.key === 'g' || e.key === 'G') { actions.onToggleGrid?.();       return; }
      // Frame Map / Map Properties moved off F/P — those are sculpt-tool
      // shortcuts (Flatten / Plateau) owned by tool-rail.js.
      if (e.key === 'Home') { actions.onFrameMap?.();                        return; }
      if (e.key === 'm' || e.key === 'M') { actions.onMapProperties?.();    return; }
      if (e.key === '?') { actions.onHelp?.();                               return; }
    }
  };
  window.addEventListener('keydown', onWinKeydown);

  function dispose() {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onDocKeydown);
    window.removeEventListener('keydown', onWinKeydown);
    bar?.remove();
    document.getElementById(STYLE_ID)?.remove();
  }

  return { dispose };
}
