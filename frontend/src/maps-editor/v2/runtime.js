import * as T from 'three';
import { districts } from './districts.js';
import { terrain } from './terrain.js';
import { scenery } from './scenery.js';
import { readRecipe, flightDoc } from './recipe.js';
import { preflight } from './preflight.js';
import { revision } from './projects.js';
import { attachGrid, surfaceZones } from './recipe.js';
import { toTerrainSpec } from '../map-doc.js';

export function buildScene(bake, recipe) {
  attachGrid(bake, recipe);
  for (const h of bake.plan.houses) {
    const site = recipe.sites.find((s) => s.id === h.owner);
    if (site) {
      h.style = site.style;
      h.floors = Math.ceil((site.units ?? 2) / 2);
    }
  }
  districts(bake, recipe);
  const view = terrain(bake, recipe);
  view.surfaceZones = surfaceZones(recipe.strokes, bake.plan.roads);
  const objects = scenery(bake, recipe, view.coverTexture, view.grain, view.streets);
  return { view, objects };
}
// Hash actual GPU inputs and collider transforms in browser parity checks.
export function fingerprint(bake, view, objects, spawn) {
  let hash = 2166136261;
  const feed = (buffer) => {
    for (const v of new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength))
      hash = Math.imul(hash ^ v, 16777619);
  };
  feed(bake.water);
  feed(view.surfaceZones);
  feed(bake.ground);
  const canvas = view.brushTexture.image;
  feed(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data);
  const visited = new Set();
  for (const root of [view.land, view.lake, objects.group])
    root.traverse((o) => {
      if (!o.geometry) return;
      for (const a of Object.values(o.geometry.attributes))
        if (!visited.has(a.array)) {
          feed(a.array);
          visited.add(a.array);
        }
      if (o.geometry.index) feed(o.geometry.index.array);
      if (o.instanceMatrix) feed(o.instanceMatrix.array);
      if (o.instanceColor) feed(o.instanceColor.array);
    });
  const geometry = hash;
  feed(new TextEncoder().encode(JSON.stringify(objects.colliders)));
  return { geometry, contacts: hash, count: objects.colliders.length, spawn };
}
export async function loadStudio() {
  const query = new URLSearchParams(location.search);
  const id = query.get('revision');
  const json = id ? JSON.stringify(await revision(id)) : sessionStorage.getItem('fpv.studio.v2');
  if (!json || json.length > 4000000) throw Error('World Studio recipe missing or too large');
  const recipe = readRecipe(json);
  const worker = new Worker(new URL('./genesis.worker.js', import.meta.url), { type: 'module' });
  let bake;
  try {
    bake = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error));
        else if (!data.preview) resolve(data);
      };
      worker.onerror = (e) => reject(Error(e.message));
      worker.postMessage({ id: 1, recipe });
    });
  } finally {
    worker.terminate();
  }
  const { view, objects } = buildScene(bake, recipe);
  const group = new T.Group();
  group.add(view.land, view.lake, objects.group);
  const tick = () => {
    view.time.value = performance.now() * 0.001;
    objects.breeze.value.z = view.time.value * 1.9;
  };
  for (const tile of view.land.children) {
    const selectDetail = tile.onBeforeRender;
    tile.onBeforeRender = function (...args) {
      selectDetail.apply(this, args);
      tick();
    };
  }
  const report = preflight(bake, objects.colliders, recipe);
  const race = query.get('studio') === 'race';
  const pad = race ? report.raceSpawn : report.spawn;
  if (navigator.webdriver)
    document.body.dataset.studio = JSON.stringify(fingerprint(bake, view, objects, pad));
  if (race ? !report.canRace : report.blocked)
    throw Error(
      'Preflight failed · ' +
        ((race ? report.raceBlocked : report.blocked) ||
          report.issues.find(Boolean) ||
          'two gates required'),
    );
  const spawn = { ...pad, studioPad: true };
  let key = 0;
  for (let i = 0; i < json.length; i++) key = Math.imul(key ^ json.charCodeAt(i), 16777619);
  return {
    name: 'Studio ' + recipe.seed + ' · ' + (key >>> 0).toString(36),
    roads: bake.plan.roads,
    gates: report.gates,
    spawn,
    surfaceZones: view.surfaceZones,
    terrain: toTerrainSpec(flightDoc(bake)),
    layout: { group, colliders: objects.colliders },
    dispose: view.dispose,
  };
}
