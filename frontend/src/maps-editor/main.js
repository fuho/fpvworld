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
import { initWasm } from '../wasm-bridge.js';
import { rebuild, updateRegion, getTerrainMesh } from './terrain-mesh.js';
import * as TopDown from './topdown.js';
import * as Objects3D from './objects-3d.js';
import * as Palette from './palette.js';
import { startTestFly, registerRenderer } from './test-fly.js';
import { sendToRace } from './send-to-race.js';
import { createMap, toFile, fromFile, saveLocal, loadLocal, savedMapNames, updateObject } from './map-doc.js';
import { loadBuiltInWorld } from './procedural-to-mapdoc.js';
import { getState, setState, subscribe } from './editor-state.js';
import { mountLandPanel } from './land-panel.js';
import { mountRail } from './tool-rail.js';
import { mountInteraction, unmountInteraction } from './interaction.js';
import { createBrushCursor } from './brush-cursor.js';
import { resetMemory } from './camera-memory.js';
import { initEditorMenuBar } from './editor-menu-bar.js';
import { mountMapProperties, refreshMapProperties } from './map-properties.js';
import { mountProcGenPanel, refreshProcGenPanel } from './proc-gen-panel.js';
import { mountHelpPanel, toggleHelpPanel } from './help-panel.js';
import { mountOutliner, refreshOutliner, setSelectedRow, objectDisplayName } from './object-outliner.js';
import { generatorLabel } from './palette.js';
import { showEditorToast } from './editor-toast.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let scene, renderer;
let activeDoc = null;
let landPanel;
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

  // Register renderer with test-fly so it can borrow the canvas/renderer
  registerRenderer(renderer);

  // -- Ground grid (visual reference) --
  // renderOrder 999 + depthTest:false ensures the grid always renders over terrain.
  _grid = new THREE.GridHelper(512, 64, 0x19f0a5, 0x2a2f38);
  _grid.renderOrder = 999;
  if (_grid.material) {
    const applyGridMat = (mat) => {
      mat.depthTest = false;
      mat.depthWrite = false;
      mat.transparent = true;
      mat.opacity = 0.55;
    };
    if (Array.isArray(_grid.material)) {
      _grid.material.forEach(applyGridMat);
    } else {
      applyGridMat(_grid.material);
    }
  }
  scene.add(_grid);
  // Restore grid visibility preference
  const gridPref = typeof localStorage !== 'undefined' ? localStorage.getItem('fpvsim.editor.grid') : null;
  if (gridPref === '0') _grid.visible = false;

  // -- Default map document --
  activeDoc = createMap({ name: 'New Map', width_m: 512, height_m: 512, spacing_m: 2 });

  // -- Build initial terrain mesh --
  rebuild(activeDoc, scene);
  Objects3D.setTerrainMesh?.(getTerrainMesh());
  Objects3D.setDoc?.(activeDoc);

  // -- Brush cursor (scene-level, works in both modes) --
  _brushCursor = createBrushCursor(scene);

  // -- Tool rail (unified — replaces both old toolbars) --
  mountRail(container);
  landPanel = mountLandPanel(scene, () => activeDoc);

  // -- Mount TopDown (initial mode) --
  TopDown.mount(container, activeDoc, scene, null);

  // -- Wire unified interaction layer --
  _mountInteraction(container);

  // -- Build palette (shows in both modes) --
  Palette.buildPalette(container);

  // Register palette with objects-3d so placeObjectAt can query active generator
  Objects3D.registerPalette?.(Palette);

  // -- Wire HTML toolbar buttons (New/Save/Load/Toggle/TestFly) --
  _wireToolbar(container);

  // -- Mount editor menu bar --
  initEditorMenuBar({
    onNew: () => document.getElementById('btn-new')?.click(),
    onOpen: () => document.getElementById('btn-load')?.click(),
    onOpenSaved: () => showSavedMaps(container),
    onSave: () => document.getElementById('btn-save')?.click(),
    onExport: () => document.getElementById('btn-export')?.click(),
    onTestFly: () => document.getElementById('btn-test-fly')?.click(),
    onSendToRace: () => {
      if (!readyToSave()) return;
      const result = sendToRace(activeDoc);
      if (!result.ok) {
        showEditorToast(`Cannot send to race: ${result.reason}`, { duration: 4000 });
        return;
      }
      // Feedback toast + deep-link hint (terrain, solid objects, and gates are carried over).
      showEditorToast(
        `"${result.courseName}" (terrain + objects + gates) saved to My Courses — launch at /?customCourse=${encodeURIComponent(result.courseName)} or press R in the sim.`,
        { duration: 5000 },
      );
    },
    onUndo: landPanel.undo,
    onRedo: landPanel.redo,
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
        // Re-frame: set the 2D camera frustum to fit the full map with 10% margin
        const cam = TopDown.getCamera();
        if (cam && _viewport) {
          const w = _viewport.clientWidth  || window.innerWidth;
          const h = _viewport.clientHeight || window.innerHeight;
          const aspect = w / h;
          const halfH = Math.max(activeDoc.height_m, activeDoc.width_m / aspect) * 0.55;
          const halfW = halfH * aspect;
          cam.left   = -halfW;
          cam.right  =  halfW;
          cam.top    =  halfH;
          cam.bottom = -halfH;
          cam.position.set(0, 1000, 0);
          cam.lookAt(0, 0, 0);
          cam.updateProjectionMatrix();
        }
      } else {
        // 3D mode: orbit to a sensible position above the map centre
        const cam = Objects3D.getCamera();
        if (cam) {
          const d = Math.max(activeDoc.width_m, activeDoc.height_m) * 0.8;
          cam.position.set(0, d * 0.6, d * 0.8);
          cam.lookAt(0, 0, 0);
          cam.updateProjectionMatrix?.();
        }
      }
    },
    onMapProperties: () => {
      setState({ tool: 'select' });
      const el = document.getElementById('map-props');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    },
    // Terrain/Object menus forward tool selection to editor-state via this hook.
    onSelectTool: (toolId) => setState({ tool: toolId }),
    onProcGen: () => {
      setState({ tool: 'select' });
      const el = document.getElementById('proc-gen');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    },
    onHelp: () => toggleHelpPanel(),
    onLoadBuiltIn: async (worldId) => {
      // Test Fly replaces its own terrain. Use a fresh world for island
      // imports even if a different venue was just flown.
      let doc;
      if (worldId === 'alder') {
        const { alderValley } = await import('./alder-valley.js');
        doc = alderValley();
      } else if (worldId === 'world') {
        const { initWasm } = await import('../wasm-bridge.js');
        await initWasm();
        const { WasmSimulation } = await import('@wasm/fpv_physics.js');
        const sim = new WasmSimulation();
        try { doc = loadBuiltInWorld(worldId, sim); }
        finally { sim.free(); }
      } else {
        doc = loadBuiltInWorld(worldId);
      }
      openMap(doc, container);
      if (worldId === 'alder') setState({ tool: 'land' });
      showEditorToast(`Loaded: ${doc.name}`);
    },
  });

  // -- Mount map properties panel --
  mountMapProperties(
    document.getElementById('map-props'),
    () => activeDoc,
    (doc, needsFullRebuild) => {
      activeDoc = doc;
      Objects3D.setDoc?.(activeDoc);
      if (needsFullRebuild) {
        rebuild(doc, scene);
        landPanel.terrainChanged();
        Objects3D.setTerrainMesh?.(getTerrainMesh());
        _interaction?.updateDoc(doc);
        _interaction?.updateTerrain(getTerrainMesh());
      }
      _updateStatus();
    },
  );

  // -- Mount procedural generation panel --
  mountProcGenPanel(
    document.getElementById('proc-gen'),
    () => activeDoc,
    (doc, needsFullRebuild) => {
      activeDoc = doc;
      Objects3D.setDoc?.(activeDoc);
      if (needsFullRebuild) {
        rebuild(doc, scene);
        landPanel.terrainChanged();
        Objects3D.setTerrainMesh?.(getTerrainMesh());
        _interaction?.updateDoc(doc);
        _interaction?.updateTerrain(getTerrainMesh());
      }
      refreshMapProperties(activeDoc);  // keep water_level_m readout in sync
      _updateStatus();
    },
  );

  // -- Mount object outliner + wire selection/focus --
  mountOutliner(
    document.getElementById('object-outliner'),
    () => activeDoc,
    {
      onSelect: (i) => Objects3D.selectObject?.(i),
      onFocus:  (i) => _focusObject(i),
      onRename: (i, name) => { updateObject(activeDoc, i, { name }); },
      onDelete: (i) => { Objects3D.deleteObject?.(i); _updateStatus(); },
    },
  );
  // Keep the outliner + sidebar in sync when selection changes from any source
  // (3D canvas click, outliner row click, delete).
  Objects3D.setSelectionCallback?.(_onObjectSelectionChange);

  // -- Mount help panel --
  mountHelpPanel(document.body);

  // -- Subscribe to state for status bar + cursor visibility --
  subscribe(state => {
    _updateCursorVisibility(state);
    _updateStatus();
    _applyOrbitMode();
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

/**
 * Keep 3D orbit behaviour in sync with the active tool: paint tools
 * (height/water/zone) free the LEFT button for painting; select/object tools
 * restore left-drag orbit. No-op in 2D.
 */
function _applyOrbitMode() {
  if (mode !== '3d') return;
  const { tool } = getState();
  const allowLeftOrbit = tool === 'select' || tool === 'object' || tool === 'scatter';
  Objects3D.setLeftDragOrbit?.(allowLeftOrbit);
}

/**
 * Fired by objects-3d whenever the selected object changes (3D click, outliner
 * row click, delete). Re-render the outliner (the doc may have gained/lost a
 * row), highlight the selected row, and refresh the Selected Object sidebar.
 */
function _onObjectSelectionChange(index) {
  refreshOutliner();
  setSelectedRow(index);
  _updateObjectProps(index);
}

/** Re-create the 3D visuals for every object in the doc (after Load). */
function _respawnObjects() {
  Objects3D.spawnFromDoc?.(activeDoc, scene);
  Objects3D.setTerrainMesh?.(getTerrainMesh());
}

/** Frame the active camera on the object at `index`. */
function _focusObject(index) {
  const obj = activeDoc?.objects?.[index];
  if (!obj) return;
  // MapDoc → Three.js: x=east, y(up)=obj.z, z(north)=-obj.y
  const wx = obj.x, wy = obj.z, wz = -obj.y;
  if (mode === '2d') {
    const cam = TopDown.getCamera?.();
    if (cam) {
      cam.position.x = wx;
      cam.position.z = wz;
      cam.lookAt(wx, 0, wz);
      cam.updateProjectionMatrix();
    }
  } else {
    Objects3D.focusOn?.(new THREE.Vector3(wx, wy, wz));
  }
}

/** Populate the Selected Object sidebar with the object's type + position. */
function _updateObjectProps(index) {
  const el = document.getElementById('object-props');
  if (!el) return;
  const obj = activeDoc?.objects?.[index];
  if (!obj) { el.textContent = '—'; return; }
  el.innerHTML = '';
  const lines = [
    objectDisplayName(obj, index),
    `type: ${generatorLabel(obj.generator)}`,
    `pos: ${obj.x.toFixed(1)}, ${obj.y.toFixed(1)}, ${obj.z.toFixed(1)}`,
    `yaw: ${(obj.yaw ?? 0).toFixed(2)} · scale: ${(obj.scale ?? 1).toFixed(2)}`,
  ];
  lines.forEach((t, i) => {
    const d = document.createElement('div');
    d.style.cssText = i === 0
      ? 'color:#c9d1d9;font-size:12px;'
      : 'color:#6e7681;font-size:11px;';
    d.textContent = t;
    el.appendChild(d);
  });
}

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
      onLandPaint: landPanel.stamp,
      onCursor: (col, row, worldPt) => {
        _updateCursorStatus(col, row);
        const { tool, brushRadius, scatterRadius } = getState();
        const showCursor = tool !== 'select' && tool !== 'object';
        // For the scatter tool, size the cursor ring to scatterRadius (world
        // metres). brushRadius is in grid cells; convert scatterRadius to grid
        // cells for the cursor helper by dividing by spacing_m.
        const cursorRadius = tool === 'land' ? landPanel.radius() : tool === 'scatter'
          ? scatterRadius / activeDoc.spacing_m
          : brushRadius;
        // Colour-code the ring: red = destructive (lower), blue = set-height
        // (plateau), cyan = scatter, green = additive/neutral (raise/flatten/smooth/zone).
        const color = tool === 'land' ? landPanel.color() : tool === 'lower'   ? 0xf04a4a
                    : tool === 'plateau' ? 0x4a9cf0
                    : tool === 'scatter' ? 0xff9500
                    : 0x19f0a5;
        _brushCursor?.update(worldPt, cursorRadius, activeDoc.spacing_m, showCursor && !!worldPt, color);
      },
      // 3D orbit-vs-paint is gated by the active tool (see _applyOrbitMode),
      // not per-pointer — that avoids racing OrbitControls' own pointerdown.
      // Object tool: place an object at the clicked terrain point (2D mode only).
      // In 3D mode, objects-3d.js handles clicks via its own listener.
      onObjectPlace: mode === '2d' ? (worldPt) => {
        const index = Objects3D.placeObjectAt?.(worldPt, activeDoc, scene);
        if (index !== undefined && index >= 0) {
          // Select the new object → fires the selection callback which
          // refreshes the outliner, highlights the row, and updates the sidebar.
          Objects3D.selectObject?.(index);
          _updateStatus();  // refresh object count in status bar
        }
      } : null,
      onScatterPlace: (worldPt, scatterPts) => {
        const groundY = worldPt.y;  // terrain height at stamp centre
        const newIndices = Objects3D.scatterObjectsAt?.(scatterPts, groundY, activeDoc, scene);
        if (newIndices && newIndices.length > 0) {
          refreshOutliner();
          _updateStatus();
        }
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
  landPanel.terrainChanged();
  // Keep interaction layer and objects-3d pointing at the current terrain mesh
  const mesh = getTerrainMesh();
  _interaction?.updateTerrain(mesh);
  Objects3D.setTerrainMesh?.(mesh);
}

// ---------------------------------------------------------------------------
// Mode switching
// ---------------------------------------------------------------------------

function _setMode(container, newMode) {
  if (mode === newMode) return;

  if (mode === '2d') {
    TopDown.unmount(container);
  } else {
    Objects3D.dispose();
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

  // Set initial 3D orbit behaviour to match the current tool.
  _applyOrbitMode();

  const btn = document.getElementById('btn-toggle-mode');
  if (btn) btn.textContent = mode === '2d' ? '3D View' : '2D View';

  _updateStatus();
}

// ---------------------------------------------------------------------------
// Toolbar wiring (HTML buttons: New/Save/Export/Load/ToggleMode/TestFly)
// Dead [data-tool] buttons in the HTML are intentionally ignored — tool-rail
// is the single tool selector now.
// ---------------------------------------------------------------------------

function openMap(doc, container) {
  unmountInteraction();
  if (mode === '2d') TopDown.unmount(container);
  else Objects3D.dispose();
  resetMemory();
  activeDoc = doc;
  rebuild(doc, scene);
  Objects3D.setDoc(doc);
  landPanel.reset();
  if (mode === '2d') TopDown.mount(container, doc, scene, null);
  else Objects3D.mount(container, doc, scene, null, renderer);
  _mountInteraction(container);
  _applyOrbitMode();
  _respawnObjects();
  refreshMapProperties(doc);
  refreshProcGenPanel();
  refreshOutliner();
  setSelectedRow(-1);
  _updateObjectProps(-1);
  _updateStatus();
}

function showSavedMaps(container) {
  const dialog = document.getElementById('saved-maps');
  const list = dialog.querySelector('select');
  let names;
  try { names = savedMapNames(); } catch { return showEditorToast('Browser storage is unavailable.'); }
  if (!names.length) return showEditorToast('No maps saved in this browser yet.');
  list.replaceChildren(...names.map(name => new Option(name || 'Untitled', name)));
  dialog.onclose = () => {
    if (dialog.returnValue !== 'open') return;
    const doc = loadLocal(list.value);
    if (!doc) return showEditorToast('Could not read this map.');
    openMap(doc, container);
    if (doc.landUse.some(Boolean)) setState({ tool: 'land' });
    showEditorToast('Opened ' + doc.name);
  };
  dialog.returnValue = '';
  dialog.showModal();
}

function readyToSave() {
  if (!landPanel.hasPreview()) return true;
  showEditorToast('Apply or discard the infrastructure preview first.');
  return false;
}

function _wireToolbar(container) {
  // New
  document.getElementById('btn-new')?.addEventListener('click', () => {
    openMap(createMap({ name: 'New Map', width_m: 512, height_m: 512, spacing_m: 2 }), container);
  });

  // Save (localStorage only — no download)
  document.getElementById('btn-save')?.addEventListener('click', () => {
    if (!readyToSave()) return;
    showEditorToast(saveLocal(activeDoc) ? 'Saved in this browser. Reopen via File → Open saved map.' : 'Storage full. Export JSON to save the map.');
  });

  // Export JSON alias
  document.getElementById('btn-export')?.addEventListener('click', () => {
    if (readyToSave()) toFile(activeDoc);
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
      openMap(doc, container);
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
    if (landPanel.hasPreview()) {
      showEditorToast('Apply or discard the preview before Test Fly.');
      return;
    }
    landPanel.setFlying(true);
    Objects3D.setActive(false);
    _brushCursor?.setVisible(false);
    unmountInteraction();
    _setEditUIVisible(false);
    _onResize(container);
    // Pause the editor render loop so test-fly can own the canvas
    if (raf !== null) {
      cancelAnimationFrame(raf);
      raf = null;
    }
    const gridVisible = _grid.visible;
    _grid.visible = false;
    startTestFly(activeDoc, scene, container, () => {
      _grid.visible = gridVisible;
      // Restore edit UI after test-fly ends
      _setEditUIVisible(true);
      landPanel.setFlying(false);
      Objects3D.setActive(mode === '3d');
      _mountInteraction(container);
      _onResize(container);
      // Restart the editor render loop
      _animate();
    }, renderer);
  });
}

// ---------------------------------------------------------------------------
// Hide/show toolbar+sidebar during test-fly
// ---------------------------------------------------------------------------

function _setEditUIVisible(visible) {

  // Hide every piece of editor chrome during Test Fly: the static panels plus
  // the dynamically-injected tool rail and object palette ([data-editor-ui]).
  const els = document.querySelectorAll(
    '#toolbar, #sidebar, #editor-menu-bar, [data-editor-ui]',
  );
  els.forEach(el => {
    if (!visible) {
      el.dataset.beforeFly = el.style.display;
      el.style.display = 'none';
    } else {
      el.style.display = el.dataset.beforeFly ?? '';
      delete el.dataset.beforeFly;
    }
  });
}

// ---------------------------------------------------------------------------
// Brush cursor visibility
// ---------------------------------------------------------------------------

function _updateCursorVisibility(state) {
  if (!_brushCursor) return;
  if (state.tool === 'select' || state.tool === 'object') {
    _brushCursor.setVisible(false);
  }
  // Scatter tool: show the brush cursor sized to scatterRadius (in world metres).
  // The onCursor handler in mountInteraction uses brushRadius (grid cells), so we
  // call _brushCursor directly only when the tool changes; live sizing is handled
  // by the scatter radius slider changing state.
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
    if (cam) {
      landPanel.updateRoute(cam);
      renderer.render(scene, cam);
    }
  } else {
    Objects3D.update();
    const cam = Objects3D.getCamera?.();
    if (cam) renderer.render(scene, cam);
  }
}

// ---------------------------------------------------------------------------
// Auto-init when loaded as a module directly from HTML
// ---------------------------------------------------------------------------

initWasm().then(() => init());
