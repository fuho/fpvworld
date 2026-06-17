/**
 * maps-editor/main.js — Map Editor page bootstrap
 *
 * URL: /maps/editor
 * HTML: frontend/maps/editor.html
 *
 * Modes:
 *   '2d'  — TopDown orthographic paint mode (topdown.js handles pan/zoom)
 *   '3d'  — Objects3D orbit mode (objects-3d.js handles orbit)
 *
 * PHASE 2a changes:
 *   - editor-state.js is the single source of truth for tool/brush params
 *   - tool-rail.js replaces the dead [data-tool] buttons AND topdown's floating toolbar
 *   - interaction.js handles all terrain-raycast painting in both modes
 *   - brush-cursor.js renders a ring at the hit point
 *   - topdown.js / objects-3d.js both save/restore camera via camera-memory.js
 */

import * as THREE from 'three';
import { rebuild, updateRegion, getTerrainMesh } from './terrain-mesh.js';
import * as TopDown from './topdown.js';
import * as Objects3D from './objects-3d.js';
import * as Palette from './palette.js';
import { startTestFly, stopTestFly } from './test-fly.js';
import { createMap, toFile, fromFile, saveLocal, loadLocal } from './map-doc.js';
import { getState, setState, subscribe } from './editor-state.js';
import { mountRail, unmountRail } from './tool-rail.js';
import { mountInteraction, unmountInteraction } from './interaction.js';
import { createBrushCursor } from './brush-cursor.js';
import { resetMemory } from './camera-memory.js';
import { initEditorMenuBar } from './editor-menu-bar.js';
import { mountMapProperties, refreshMapProperties } from './map-properties.js';
import { mountHelpPanel, toggleHelpPanel } from './help-panel.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let scene, renderer;
let activeDoc = null;
let mode = '2d';    // '2d' | '3d'
let raf = null;
let _interaction = null;   // interaction handle from mountInteraction
let _brushCursor = null;   // brush cursor instance
let _viewport = null;      // the #viewport div
let _grid = null;          // GridHelper instance for show/hide toggle

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------

export function init(opts = {}) {
  const containerId = opts.viewportId ?? 'viewport';
  const container = document.getElementById(containerId);
  if (!container) {
    console.error(`[maps-editor] container #${containerId} not found`);
    return;
  }
  _viewport = container;

  // -- Scene --
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050709);
  scene.fog = new THREE.Fog(0x050709, 800, 2000);

  // -- Lights --
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(200, 400, 200);
  sun.castShadow = true;
  scene.add(sun);

  // -- Renderer --
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  // -- Ground grid (visual reference) --
  _grid = new THREE.GridHelper(512, 64, 0x19f0a5, 0x2a2f38);
  scene.add(_grid);
  // Restore grid visibility preference
  const gridPref = typeof localStorage !== 'undefined' ? localStorage.getItem('fpvsim.editor.grid') : null;
  if (gridPref === '0') _grid.visible = false;

  // -- Default map document --
  activeDoc = createMap({ name: 'New Map', width_m: 512, height_m: 512, spacing_m: 2 });

  // -- Build initial terrain mesh --
  rebuild(activeDoc, scene);

  // -- Brush cursor (scene-level, works in both modes) --
  _brushCursor = createBrushCursor(scene);

  // -- Tool rail (unified — replaces both old toolbars) --
  mountRail(container);

  // -- Mount TopDown (initial mode) --
  TopDown.mount(container, activeDoc, scene, null);

  // -- Wire unified interaction layer --
  _mountInteraction(container);

  // -- Build palette (shows in both modes) --
  Palette.buildPalette(container);

  // -- Wire HTML toolbar buttons (New/Save/Load/Toggle/TestFly) --
  _wireToolbar(container);

  // -- Mount editor menu bar --
  initEditorMenuBar({
    onNew: () => document.getElementById('btn-new')?.click(),
    onOpen: () => document.getElementById('btn-load')?.click(),
    onSave: () => {
      saveLocal(activeDoc);
      _showToast('Saved to localStorage');
    },
    onExport: () => toFile(activeDoc),
    onTestFly: () => document.getElementById('btn-test-fly')?.click(),
    onUndo: null,
    onRedo: null,
    onToggleMode: () => _setMode(_viewport, mode === '2d' ? '3d' : '2d'),
    onToggleGrid: () => {
      if (_grid) {
        _grid.visible = !_grid.visible;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('fpvsim.editor.grid', _grid.visible ? '1' : '0');
        }
      }
    },
    onFrameMap: () => {
      resetMemory();
      if (mode === '2d') {
        TopDown.unmount(_viewport);
        TopDown.mount(_viewport, activeDoc, scene, null);
        _mountInteraction(_viewport);
      }
    },
    onMapProperties: () => {
      const el = document.getElementById('map-props');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    },
    onHelp: () => toggleHelpPanel(),
  });

  // -- Mount map properties panel --
  mountMapProperties(
    document.getElementById('map-props'),
    () => activeDoc,
    (doc, needsFullRebuild) => {
      activeDoc = doc;
      if (needsFullRebuild) {
        rebuild(doc, scene);
        _interaction?.updateDoc(doc);
        _interaction?.updateTerrain(getTerrainMesh());
      }
      _updateStatus();
    },
  );

  // -- Mount help panel --
  mountHelpPanel(document.body);

  // -- Subscribe to state for status bar + cursor visibility --
  subscribe(state => {
    _updateCursorVisibility(state);
    _updateStatus();
  });

  // -- Resize handler --
  window.addEventListener('resize', () => _onResize(container));

  // -- Render loop --
  _animate();

  console.info('[maps-editor] initialised — doc:', activeDoc.name);
}

// ---------------------------------------------------------------------------
// Interaction layer
// ---------------------------------------------------------------------------

function _mountInteraction(container) {
  unmountInteraction();
  const cam = mode === '2d' ? TopDown.getCamera() : Objects3D.getCamera();
  _interaction = mountInteraction(
    container,
    activeDoc,
    scene,
    getTerrainMesh(),
    cam,
    _onDocChanged,
    {
      onCursor: (col, row, worldPt) => {
        _updateCursorStatus(col, row);
        const { tool, brushRadius } = getState();
        const showCursor = tool !== 'select' && tool !== 'object';
        _brushCursor?.update(worldPt, brushRadius, activeDoc.spacing_m, showCursor && !!worldPt);
      },
    },
  );
}

// ---------------------------------------------------------------------------
// Doc change callback
// ---------------------------------------------------------------------------

function _onDocChanged(doc, dirtyBounds) {
  if (dirtyBounds) {
    updateRegion(doc, scene, dirtyBounds);
  } else {
    rebuild(doc, scene);
  }
  // Keep interaction layer pointing at the current terrain mesh
  _interaction?.updateTerrain(getTerrainMesh());
}

// ---------------------------------------------------------------------------
// Mode switching
// ---------------------------------------------------------------------------

function _setMode(container, newMode) {
  if (mode === newMode) return;

  if (mode === '2d') {
    TopDown.unmount(container);
  } else {
    Objects3D.unmount();
  }

  mode = newMode;
  setState({ mode });

  if (mode === '2d') {
    TopDown.mount(container, activeDoc, scene, null);
  } else {
    Objects3D.mount(container, activeDoc, scene, null, renderer);
  }

  // Rebind the interaction layer to the new camera
  _mountInteraction(container);

  const btn = document.getElementById('btn-toggle-mode');
  if (btn) btn.textContent = mode === '2d' ? '3D View' : '2D View';

  _updateStatus();
}

// ---------------------------------------------------------------------------
// Toolbar wiring (HTML buttons: New/Save/Export/Load/ToggleMode/TestFly)
// Dead [data-tool] buttons in the HTML are intentionally ignored — tool-rail
// is the single tool selector now.
// ---------------------------------------------------------------------------

function _wireToolbar(container) {
  // New
  document.getElementById('btn-new')?.addEventListener('click', () => {
    activeDoc = createMap({ name: 'New Map', width_m: 512, height_m: 512, spacing_m: 2 });
    resetMemory();
    rebuild(activeDoc, scene);
    Objects3D.clearObjects(scene);
    _interaction?.updateDoc(activeDoc);
    _interaction?.updateTerrain(getTerrainMesh());
    if (mode === '2d') {
      TopDown.unmount(container);
      TopDown.mount(container, activeDoc, scene, null);
      _mountInteraction(container);
    }
    refreshMapProperties(activeDoc);
    _updateStatus();
  });

  // Save (localStorage only — no download)
  document.getElementById('btn-save')?.addEventListener('click', () => {
    saveLocal(activeDoc);
    _showToast('Saved to localStorage');
  });

  // Export JSON alias
  document.getElementById('btn-export')?.addEventListener('click', () => {
    toFile(activeDoc);
  });

  // Load
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,.map.json';
  fileInput.style.display = 'none';
  document.body.appendChild(fileInput);

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    fromFile(file).then(doc => {
      activeDoc = doc;
      rebuild(activeDoc, scene);
      Objects3D.clearObjects(scene);
      _interaction?.updateDoc(activeDoc);
      _interaction?.updateTerrain(getTerrainMesh());
      if (mode === '2d') {
        TopDown.unmount(container);
        TopDown.mount(container, activeDoc, scene, null);
        _mountInteraction(container);
      }
      refreshMapProperties(activeDoc);
      _updateStatus();
    }).catch(err => {
      console.error('[maps-editor] load failed:', err);
    });
    fileInput.value = '';
  });

  document.getElementById('btn-load')?.addEventListener('click', () => {
    fileInput.click();
  });

  // Toggle 2D / 3D
  document.getElementById('btn-toggle-mode')?.addEventListener('click', () => {
    _setMode(container, mode === '2d' ? '3d' : '2d');
  });

  // Test Fly
  document.getElementById('btn-test-fly')?.addEventListener('click', () => {
    startTestFly(activeDoc, scene, container, () => {
      // Restore edit UI after test-fly ends
      _setMode(container, '2d');
      _setEditUIVisible(true);
    });
    _setEditUIVisible(false);
  });
}

// ---------------------------------------------------------------------------
// Hide/show toolbar+sidebar during test-fly
// ---------------------------------------------------------------------------

function _setEditUIVisible(visible) {
  const display = visible ? '' : 'none';
  const toolbar = document.getElementById('toolbar');
  const sidebar = document.getElementById('sidebar');
  const menuBar = document.getElementById('editor-menu-bar');
  if (toolbar) toolbar.style.display = display;
  if (sidebar) sidebar.style.display = display;
  if (menuBar) menuBar.style.display = display;
}

// ---------------------------------------------------------------------------
// Brush cursor visibility
// ---------------------------------------------------------------------------

function _updateCursorVisibility(state) {
  if (!_brushCursor) return;
  if (state.tool === 'select' || state.tool === 'object') {
    _brushCursor.setVisible(false);
  }
}

// ---------------------------------------------------------------------------
// Status bar update
// ---------------------------------------------------------------------------

function _updateStatus() {
  const el = document.getElementById('status-line');
  if (el) {
    el.textContent = `doc: ${activeDoc?.name ?? '—'}  mode: ${mode}  tool: ${getState().tool}`;
  }
  const objCount = activeDoc?.objects?.length ?? 0;
  const elObj = document.getElementById('status-objects');
  if (elObj) elObj.textContent = `objects: ${objCount}`;
}

function _updateCursorStatus(col, row) {
  const elCursor = document.getElementById('status-cursor');
  if (elCursor) {
    elCursor.textContent = col != null
      ? `cursor: ${col}, ${row}`
      : 'cursor: —';
  }
  if (col != null && activeDoc) {
    const i = row * activeDoc.cols + col;
    const h = activeDoc.heights[i] ?? 0;
    const z = activeDoc.zones[i] ?? 0;
    const ZONE_NAMES = ['Grass', 'Sand', 'Water', 'Gravel', 'Rocks'];
    const elH = document.getElementById('status-height');
    if (elH) elH.textContent = `height: ${h.toFixed(2)}m`;
    const elZ = document.getElementById('status-zone');
    if (elZ) elZ.textContent = `zone: ${ZONE_NAMES[z] ?? z}`;
  }
}

// ---------------------------------------------------------------------------
// Toast notification
// ---------------------------------------------------------------------------

function _showToast(msg) {
  const toast = document.createElement('div');
  toast.style.cssText = [
    'position:fixed', 'bottom:40px', 'left:50%', 'transform:translateX(-50%)',
    'background:#19f0a5', 'color:#07140f', 'padding:6px 16px',
    'border-radius:4px', 'font-size:12px', 'z-index:999', 'pointer-events:none',
  ].join(';');
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2000);
}

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------

function _onResize(container) {
  const w = container.clientWidth;
  const h = container.clientHeight;
  renderer.setSize(w, h);

  if (mode === '2d') {
    const cam = TopDown.getCamera?.();
    if (cam?.isOrthographicCamera) {
      // Re-frame the aspect ratio while keeping the frustum height
      const aspect = w / h;
      const halfH = (cam.top - cam.bottom) / 2;
      const halfW = halfH * aspect;
      cam.left   = -halfW;
      cam.right  =  halfW;
      cam.updateProjectionMatrix();
    }
  } else {
    const cam = Objects3D.getCamera?.();
    if (cam?.isPerspectiveCamera) {
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
  }
}

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------

function _animate() {
  raf = requestAnimationFrame(_animate);

  if (mode === '2d') {
    const cam = TopDown.getCamera?.();
    if (cam) renderer.render(scene, cam);
  } else {
    Objects3D.update();
    const cam = Objects3D.getCamera?.();
    if (cam) renderer.render(scene, cam);
  }
}

// ---------------------------------------------------------------------------
// Auto-init when loaded as a module directly from HTML
// ---------------------------------------------------------------------------

init();
