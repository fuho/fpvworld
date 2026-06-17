/**
 * maps-editor/main.js — Map Editor page bootstrap
 *
 * URL: /maps/editor
 * HTML: frontend/maps/editor.html
 *
 * Modes:
 *   '2d'  — TopDown paint mode (heightmap, zone, object select via topdown.js)
 *   '3d'  — Objects3D orbit mode (place/select/transform objects via objects-3d.js)
 */

import * as THREE from 'three';
import { rebuild, updateRegion } from './terrain-mesh.js';
import * as TopDown from './topdown.js';
import * as Objects3D from './objects-3d.js';
import * as Palette from './palette.js';
import { startTestFly, stopTestFly } from './test-fly.js';
import { createMap, toFile, fromFile, saveLocal, loadLocal } from './map-doc.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let scene, renderer;
let activeDoc = null;
let mode = '2d';    // '2d' | '3d'
let raf = null;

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
  const grid = new THREE.GridHelper(512, 64, 0x19f0a5, 0x2a2f38);
  scene.add(grid);

  // -- Default map document --
  activeDoc = createMap({ name: 'New Map', width_m: 512, height_m: 512, spacing_m: 2 });

  // -- Build initial terrain mesh --
  rebuild(activeDoc, scene);

  // -- Mount TopDown (initial mode) --
  TopDown.mount(container, activeDoc, scene, _onDocChanged);

  // -- Build palette (shows in both modes) --
  Palette.buildPalette(container);

  // -- Wire toolbar --
  _wireToolbar(container);

  // -- Resize handler --
  window.addEventListener('resize', () => _onResize(container));

  // -- Render loop --
  _animate();

  console.info('[maps-editor] initialised — doc:', activeDoc.name);
}

// ---------------------------------------------------------------------------
// Doc change callback from TopDown
// ---------------------------------------------------------------------------

function _onDocChanged(doc, dirtyBounds) {
  if (dirtyBounds) {
    updateRegion(doc, scene, dirtyBounds);
  } else {
    rebuild(doc, scene);
  }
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

  if (mode === '2d') {
    TopDown.mount(container, activeDoc, scene, _onDocChanged);
  } else {
    Objects3D.mount(container, activeDoc, scene, null, renderer);
  }

  const btn = document.getElementById('btn-toggle-mode');
  if (btn) btn.textContent = mode === '2d' ? '3D View' : '2D View';

  _updateStatus();
}

// ---------------------------------------------------------------------------
// Toolbar wiring
// ---------------------------------------------------------------------------

function _wireToolbar(container) {
  // Existing tool buttons (data-tool)
  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-tool]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // New
  document.getElementById('btn-new')?.addEventListener('click', () => {
    activeDoc = createMap({ name: 'New Map', width_m: 512, height_m: 512, spacing_m: 2 });
    rebuild(activeDoc, scene);
    Objects3D.clearObjects(scene);
    if (mode === '2d') {
      TopDown.unmount(container);
      TopDown.mount(container, activeDoc, scene, _onDocChanged);
    }
    _updateStatus();
  });

  // Save (download)
  document.getElementById('btn-save')?.addEventListener('click', () => {
    saveLocal(activeDoc);
    toFile(activeDoc);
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
      if (mode === '2d') {
        TopDown.unmount(container);
        TopDown.mount(container, activeDoc, scene, _onDocChanged);
      }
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
  if (toolbar) toolbar.style.display = display;
  if (sidebar) sidebar.style.display = display;
}

// ---------------------------------------------------------------------------
// Status bar update
// ---------------------------------------------------------------------------

function _updateStatus() {
  const el = document.getElementById('status-line');
  if (el) {
    el.textContent = `doc: ${activeDoc?.name ?? '—'}  mode: ${mode}`;
  }
  const objCount = activeDoc?.objects?.length ?? 0;
  const elObj = document.getElementById('status-objects');
  if (elObj) elObj.textContent = `objects: ${objCount}`;
}

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------

function _onResize(container) {
  const w = container.clientWidth;
  const h = container.clientHeight;
  renderer.setSize(w, h);

  // Both modes keep their own camera; inform whichever is active
  if (mode === '2d') {
    const cam = TopDown.getCamera?.();
    if (cam && cam.isOrthographicCamera) {
      // TopDown's orthographic camera — let topdown.js handle it
    }
  } else {
    const cam = Objects3D.getCamera?.();
    if (cam && cam.isPerspectiveCamera) {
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
