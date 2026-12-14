import { gradedMap } from './road-terrain.js';
import * as THREE from 'three';
import { buildInfrastructure, validInfrastructure } from '../infrastructure-layout.js';
import { LAND, LAND_NAMES, LAND_COLORS, editorGround, planInfrastructure, settingsFor } from './land-plan.js';
import { applyZoneBrush } from './topdown.js';
import { getTerrainMesh } from './terrain-mesh.js';
import { getState, setState, subscribe } from './editor-state.js';
import { mapDocToGates } from './send-to-race.js';
import { computeRacingLine } from '../racing-line.js';
import { showEditorToast } from './editor-toast.js';

const countLabel = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
const byId = id => document.getElementById(id);
const ui = name => byId('land-' + name);

export function mountLandPanel(scene, getDoc) {
  const route = byId('land-guide');
  let lastView, line, gates;
  function prepareRoute() {
    gates = mapDocToGates(getDoc());
    line = gates.length > 1 ? computeRacingLine(gates, {}, { closed: false }) : null;
    ui('route').parentElement.hidden = !line;
    lastView = null;
  }

  // This is the same open guide used by the race. Redraw only on pan/zoom
  // or resize, keeping gate numbers at a legible size in screen pixels.
  function updateRoute(cam) {
    if (!active || !line || !ui('route').checked || flying) return;
    const w = route.clientWidth, h = route.clientHeight;
    const left = cam.position.x + cam.left, top = cam.top - cam.position.z;
    const sx = w / (cam.right - cam.left), sy = h / (cam.top - cam.bottom);
    const view = [left, top, sx, sy];
    if (lastView && view.every((v, i) => lastView[i] === v)) return;
    lastView = view;
    const node = (tag, props) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
      route.append(el);
      return el;
    };
    route.replaceChildren();
    const pos = (x, y) => [(x - left) * sx, (top - y) * sy];
    const points = Array.from({ length: line.count }, (_, i) =>
      pos(line.positions[i * 3], line.positions[i * 3 + 1]).join(',')).join(' ');
    node('polyline', { points, fill: 'none', stroke: '#102127', 'stroke-width': 4, opacity: 0.8 });
    node('polyline', { points, fill: 'none', stroke: '#cefeee', 'stroke-width': 2, 'stroke-dasharray': '7 4' });
    gates.forEach(({ center }, i) => {
      const [x, y] = pos(...center);
      node('circle', { cx: x, cy: y, r: 9, fill: i ? '#132328' : '#19f0a5', stroke: '#cefeee' });
      node('text', { x, y: y + 3.5, 'text-anchor': 'middle', fill: i ? '#fff' : '#07140f' }).textContent = i + 1;
    });
  }
  function showRoute() {
    route.style.display = active && line && !flying && ui('route').checked && getState().mode === '2d' ? 'block' : 'none';
  }
  ui('route').onchange = showRoute;
  let overlay, texture, generated, visiblePlan, preview, flying = false;
  let paint = LAND.VILLAGE, previous = null, active = false;
  const past = [], future = [];
  const brushes = [LAND.VILLAGE, LAND.FARM, LAND.DEPOT, LAND.WOODS, LAND.RESERVE, LAND.CLEAR];
  const colors = LAND_COLORS.map(hex => new THREE.Color(hex).toArray().map(v => Math.round(v * 255)));

  for (const key of brushes) {
    const button = document.createElement('button');
    button.style.setProperty('--swatch', LAND_COLORS[key]);
    button.textContent = LAND_NAMES[key];
    button.dataset.land = String(key);
    button.onclick = () => {
      paint = key;
      ui('overlay').checked = true;
      setState({ tool: 'land' });
      refresh();
    };
    ui('brushes').append(button);
  }

  // Reuse the terrain mesh geometry. Only the overlay texture changes on a
  // brush stroke, so painting a district never recomputes terrain normals.
  function tint(bounds) {
    const doc = getDoc();
    const data = texture.image.data;
    const { colMin, colMax, rowMin, rowMax } = bounds ??
      { colMin: 0, colMax: doc.cols - 1, rowMin: 0, rowMax: doc.rows - 1 };
    for (let row = rowMin; row <= rowMax; row++) {
      for (let col = colMin; col <= colMax; col++) {
        const index = row * doc.cols + col;
        const value = doc.landUse[index];
        const rgb = colors[value];
        if (rgb && value) {
          data.set(rgb, index * 4);
          data[index * 4 + 3] = 175;
        } else data[index * 4 + 3] = 0;
      }
    }
    texture.needsUpdate = true;
  }
  function resetOverlay() {
    if (overlay) {
      scene.remove(overlay);
      texture.dispose();
      overlay.material.dispose();
    }
    const { cols, rows } = getDoc();
    texture = new THREE.DataTexture(new Uint8Array(cols * rows * 4), cols, rows);
    texture.flipY = true;
    const mat = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    overlay = new THREE.Mesh(getTerrainMesh().geometry, mat);
    overlay.renderOrder = 2;
    scene.add(overlay);
    tint();
  }

  function renderPlan(plan) {
    if (plan === visiblePlan) return;
    const display = gradedMap(getDoc(), plan);
    const geo = getTerrainMesh().geometry;
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, display.heights[i]);
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const next = plan ? buildInfrastructure(plan, editorGround(display)).group : null;
    if (generated) {
      scene.remove(generated);
      generated.traverse(o => o.geometry?.dispose());
    }
    visiblePlan = plan;
    generated = next;
    if (generated) scene.add(generated);
  }

  function refresh(note = '') {
    const doc = getDoc();
    const plan = preview ?? doc.infrastructure;
    const populated = !!plan && (plan.sites.length > 0 || plan.roads.length > 0);
    renderPlan(plan);
    for (const btn of ui('brushes').children) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.land) === paint));
    }
    ui('metres').textContent = (radius() * doc.spacing_m).toFixed(0) + ' m';
    ui('factor').textContent = Number(ui('density').value) + '×';
    ui('undo').disabled = past.length === 0;
    ui('redo').disabled = future.length === 0;
    ui('remove').hidden = !doc.infrastructure;
    ui('apply').disabled = !preview || !populated;
    ui('preview').textContent = preview ? 'Discard' : 'Preview';
    ui('sample').hidden = doc.landUse.some(Boolean);
    overlay.visible = active && !flying && ui('overlay').checked;
    const lines = [];
    if (note) lines.push(note);
    if (plan) {
      const bridges = plan.roads.reduce((total, r) => total + r.bridges.length, 0);
      const poles = plan.power.reduce((total, run) => total + run.length, 0);
      lines.push(preview ? 'PREVIEW · apply to save' : 'APPLIED');
      lines.push(countLabel(plan.hubs.length, 'district') + ' · ' + countLabel(plan.roads.length, 'road'));
      lines.push([countLabel(plan.sites.length, 'asset'), countLabel(bridges, 'bridge'), countLabel(poles, 'pole')].join(' · '));
      if (Array.isArray(plan.warnings)) lines.push(...new Set(plan.warnings));
    } else if (!note) {
      lines.push('Paint each village separately. Start with a radius of 20 m or more.');
    }
    ui('summary').textContent = lines.join('\n');
  }

  // Keep land history independent of manual assets, terrain and surface
  // painting. Plans are immutable, so only the painted grid needs a copy.
  function snapshot() {
    const { landUse, infrastructure } = getDoc();
    return { landUse: landUse.slice(), infrastructure };
  }
  function remember() {
    future.length = 0;
    past.push(snapshot());
    const maxEntries = Math.max(1, Math.min(24, Math.floor(16000000 / getDoc().landUse.length)));
    if (past.length > maxEntries) past.shift();
  }
  function restore(from, to) {
    if (flying || !from.length) return;
    to.push(snapshot());
    preview = null;
    Object.assign(getDoc(), from.pop());
    tint();
    setState({ tool: 'land' });
    refresh();
  }
  const undo = () => restore(past, future);
  const redo = () => restore(future, past);
  ui('undo').onclick = undo;
  ui('redo').onclick = redo;

  const radius = () => Number(ui('radius').value);
  const color = () => Number.parseInt(LAND_COLORS[paint].slice(1), 16);
  function stamp(col, row, first) {
    if (flying) return;
    if (first || !previous) {
      remember();
      preview = null;
      previous = [col, row];
    }
    const doc = getDoc();
    const r = radius();
    const [x, y] = previous;
    const n = Math.max(1, Math.ceil(Math.hypot(col - x, row - y) / r * 2));
    const target = { ...doc, zones: doc.landUse };
    for (let i = 1; i <= n; i++) {
      applyZoneBrush(target, Math.round(x + (col - x) * i / n), Math.round(y + (row - y) * i / n), r, paint);
    }
    previous = [col, row];
    tint({
      colMin: Math.max(0, Math.min(col, x) - r), colMax: Math.min(doc.cols - 1, Math.max(col, x) + r),
      rowMin: Math.max(0, Math.min(row, y) - r), rowMax: Math.min(doc.rows - 1, Math.max(row, y) + r),
    });
    ui('overlay').checked = true;
    refresh('Paint updated. Preview to regenerate.');
  }

  function makePreview() {
    const doc = getDoc();
    preview = planInfrastructure(doc);
    ui('overlay').checked = false;
    refresh();
  }
  ui('preview').onclick = () => {
    if (preview) {
      preview = null;
      ui('overlay').checked = true;
      refresh();
    } else makePreview();
  };
  ui('apply').onclick = () => {
    if (!preview) return;
    remember();
    getDoc().infrastructure = preview;
    preview = null;
    refresh();
    showEditorToast('Infrastructure applied. Undo with Ctrl+Z.');
  };
  ui('remove').onclick = () => {
    remember();
    delete getDoc().infrastructure;
    preview = null;
    refresh();
  };
  ui('sample').onclick = () => {
    const doc = getDoc();
    if (doc.landUse.some(Boolean)) return;
    remember();
    const target = { ...doc, zones: doc.landUse };
    for (const [u, v, size, type] of [
      [0.26, 0.32, 0.105, LAND.VILLAGE], [0.72, 0.66, 0.1, LAND.VILLAGE],
      [0.26, 0.69, 0.09, LAND.FARM], [0.73, 0.30, 0.08, LAND.DEPOT],
      [0.47, 0.21, 0.085, LAND.WOODS], [0.5, 0.53, 0.09, LAND.RESERVE],
    ]) {
      applyZoneBrush(target, Math.round(u * doc.cols), Math.round(v * doc.rows),
        Math.round(size * Math.min(doc.cols, doc.rows)), type);
    }
    tint();
    makePreview();
    ui('overlay').checked = true;
    refresh();
  };

  function changeSettings() {
    const doc = getDoc();
    doc.planning = settingsFor({
      seed: Number(ui('seed').value), style: Number(ui('style').value),
      density: Number(ui('density').value), power: ui('power').checked,
    });
    ui('seed').value = doc.planning.seed;
    preview = null;
    refresh('Settings changed. Preview to regenerate.');
  }
  for (const id of ['seed', 'style', 'power']) ui(id).onchange = changeSettings;
  ui('density').oninput = changeSettings;
  ui('radius').oninput = () => refresh();
  ui('overlay').onchange = () => refresh();

  function reset() {
    const doc = getDoc();
    past.length = future.length = 0;
    previous = preview = null;
    if (doc.infrastructure && !validInfrastructure(doc.infrastructure)) {
      delete doc.infrastructure;
      showEditorToast('Could not read generated layer. Rebuild it from Land use.');
    }
    const settings = settingsFor(doc.planning);
    for (const key of ['seed', 'density', 'style']) ui(key).value = settings[key];
    ui('power').checked = settings.power;
    ui('overlay').checked = !doc.infrastructure;
    resetOverlay();
    prepareRoute();
    showRoute();
    refresh();
  }
  function terrainChanged() {
    const doc = getDoc();
    if (getTerrainMesh().geometry !== overlay.geometry) resetOverlay();
    if (!preview && !doc.infrastructure && !past.length && !future.length) return;
    if (doc.infrastructure) showEditorToast('Terrain changed. Preview the land use again to rebuild roads.');
    delete doc.infrastructure;
    preview = null;
    past.length = future.length = 0;
    refresh();
  }
  ui('view').onclick = () => byId('btn-toggle-mode').click();
  function switchTool({ tool, mode }) {
    ui('view').textContent = mode === '2d' ? '3D view' : '2D view';
    if ((tool === 'land') === active) return showRoute();
    active = tool === 'land';
    if (active) prepareRoute();
    showRoute();
    if (!active) preview = null;
    byId('viewport').classList.toggle('planning', active);
    ui('panel').hidden = !active;
    byId('map-panel').hidden = active;
    byId('map-tab').setAttribute('aria-pressed', String(!active));
    ui('tab').setAttribute('aria-pressed', String(active));
    byId('sidebar').scrollTop = 0;
    refresh();
  }
  ui('tab').onclick = () => setState({ tool: 'land' });
  byId('map-tab').onclick = () => setState({ tool: 'select' });
  subscribe(switchTool);
  reset();
  switchTool(getState());

  return {
    updateRoute, stamp, undo, redo, reset, radius, color, terrainChanged,
    hasPreview: () => !!preview,
    setFlying(value) {
      flying = value;
      showRoute();
      overlay.visible = !flying && active && ui('overlay').checked;
    },
  };
}
