import * as T from 'three';
import { terrain } from './terrain.js';
import { scenery } from './scenery.js';
import { readRecipe, flightDoc } from './recipe.js';
import { street } from './views.js';
import { toTerrainSpec } from '../map-doc.js';

export function buildScene(bake, recipe) {
  const view = terrain(bake, recipe);
  const objects = scenery(bake, recipe, view.brushTexture, view.grain, view.streets);
  return { view, objects };
}
// Hash actual GPU inputs and collider transforms in browser parity checks.
export function fingerprint(bake, view, objects) {
  let hash = 2166136261;
  const feed = (buffer) => {
    for (const v of new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength))
      hash = Math.imul(hash ^ v, 16777619);
  };
  feed(bake.water);
  for (const root of [view.land, view.lake, objects.group])
    root.traverse((o) => {
      if (!o.geometry) return;
      for (const a of Object.values(o.geometry.attributes)) feed(a.array);
      if (o.geometry.index) feed(o.geometry.index.array);
      if (o.instanceMatrix) feed(o.instanceMatrix.array);
      if (o.instanceColor) feed(o.instanceColor.array);
    });
  const geometry = hash;
  feed(new TextEncoder().encode(JSON.stringify(objects.colliders)));
  return { geometry, contacts: hash, count: objects.colliders.length };
}
export async function loadStudio() {
  const json = sessionStorage.getItem('fpv.studio.v2');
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
  view.land.onBeforeRender = () => {
    view.time.value = performance.now() * 0.001;
    objects.breeze.value.z = view.time.value * 1.9;
  };
  if (navigator.webdriver)
    document.body.dataset.studio = JSON.stringify(fingerprint(bake, view, objects));
  const spawn = street(bake);
  let key = 0;
  for (let i = 0; i < json.length; i++) key = Math.imul(key ^ json.charCodeAt(i), 16777619);
  return {
    name: 'Studio ' + recipe.seed + ' · ' + (key >>> 0).toString(36),
    gates: recipe.gates ?? [],
    spawn,
    terrain: toTerrainSpec(flightDoc(bake)),
    layout: { group, colliders: objects.colliders },
    dispose: view.dispose,
  };
}
