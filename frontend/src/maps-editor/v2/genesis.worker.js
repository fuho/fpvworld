import init, { Genesis } from '@wasm/fpv_physics.js';
import url from '@wasm/fpv_physics_bg.wasm?url';
import { keyForTerrain, keyForBake } from './recipe.js';

const ready = init({ module_or_path: url });
let cached, erosionKey, cacheKey, latest;
self.onmessage = async ({ data: { id, recipe, cancel } }) => {
  latest = id;
  if (cancel) return;
  let work, bake;
  try {
    await ready;
    if (id !== latest) return;
    const start = performance.now();
    const key = keyForTerrain(recipe);
    const json = keyForBake(recipe);
    const fresh = key !== cacheKey;
    const upstream = keyForTerrain(recipe, true);
    if (fresh && upstream === erosionKey) {
      cached.resculpt(json);
      cacheKey = key;
    } else if (fresh) {
      work = new Genesis(json);
      for (let i = 0; i < recipe.age; i += 4) {
        work.advance(Math.min(4, recipe.age - i));
        const preview = work.heights();
        self.postMessage({ id, preview, age: Math.min(i + 4, recipe.age) }, [preview.buffer]);
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (id !== latest) return;
      }
      work.finish();
      cached?.free();
      cached = work;
      erosionKey = upstream;
      work = null;
      cacheKey = key;
    }
    const geology = performance.now() - start;
    bake = cached.settle(json);
    const ground = bake.graded(),
      water = cached.surface(),
      lakes = cached.lakes(),
      original = cached.heights();
    // Carry dry margins with graded banks, keeping all wet heights fixed.
    for (let i = 0; i < water.length; i++) {
      if (lakes[i] <= original[i]) lakes[i] = Math.min(lakes[i], ground[i] - 0.05);
      if (water[i] <= original[i]) water[i] = Math.min(water[i], ground[i] - 0.01);
    }
    const result = {
      id,
      fresh,
      geology,
      ground,
      balance: cached.balance(),
      original: cached.original(),
      bed: original,
      receivers: cached.receivers(),
      risk: bake.risk(),
      reasons: bake.reasons(),
      water,
      lakes,
      flow: cached.runoff(),
      hardness: cached.hardness(),
      layers: bake.layers(),
      trees: bake.trees(),
      cover: bake.cover(),
      plan: JSON.parse(bake.layout()),
    };
    result.ms = performance.now() - start;
    self.postMessage(
      result,
      Object.values(result)
        .filter(ArrayBuffer.isView)
        .map((a) => a.buffer),
    );
  } catch (error) {
    cacheKey = erosionKey = undefined;
    self.postMessage({ id, error: String(error) });
  } finally {
    work?.free();
    bake?.free();
  }
};
