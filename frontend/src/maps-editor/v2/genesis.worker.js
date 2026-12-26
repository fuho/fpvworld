import init, { Genesis } from '@wasm/fpv_physics.js';
import url from '@wasm/fpv_physics_bg.wasm?url';
import { keyForTerrain, keyForBake } from './recipe.js';

const ready = init({ module_or_path: url });
let cached, erosionKey, cacheKey, latest;
self.onmessage = async ({ data: { id, recipe, cancel, previewStage, silent } }) => {
  latest = id;
  if (cancel) return;
  let work, bake;
  try {
    await ready;
    if (id !== latest) return;
    const start = performance.now();
    const key = keyForTerrain(recipe);
    const json = keyForBake(recipe);
    function partial(ground, extra = {}) {
      const result = { id, previewStage, ground, ...extra, ms: performance.now() - start };
      self.postMessage(
        result,
        Object.values(result)
          .filter(ArrayBuffer.isView)
          .map((a) => a.buffer),
      );
    }
    // Leave the completed hydrology checkpoint alone for relief-only sketches.
    if (previewStage === 'relief') {
      work = new Genesis(json);
      return partial(work.heights(), { hardness: work.hardness() });
    }
    const fresh = key !== cacheKey;
    const upstream = keyForTerrain(recipe, true);
    if (fresh && upstream === erosionKey) {
      cached.resculpt(json);
      cacheKey = key;
    } else if (fresh) {
      work = new Genesis(json);
      for (let i = 0; recipe.features.water && i < recipe.age; i += 4) {
        work.advance(Math.min(4, recipe.age - i));
        if (!previewStage && !silent && recipe.age > 12) {
          const preview = work.heights();
          self.postMessage({ id, preview, age: Math.min(i + 4, recipe.age) }, [preview.buffer]);
        }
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
    if (previewStage === 'water')
      return partial(cached.heights(), { water: cached.surface(), flow: cached.runoff() });
    if (['habitat', 'flood', 'suitability'].includes(previewStage))
      return partial(cached.heights(), {
        water: cached.surface(),
        [previewStage]: cached.preview_ecology(json, previewStage),
      });
    if (previewStage === 'towns') {
      bake = cached.preview_towns(json);
      return partial(bake.graded(), { water: cached.surface(), plan: JSON.parse(bake.layout()) });
    }
    const geology = performance.now() - start;
    bake = cached.settle(json);
    const ground = bake.graded(),
      water = cached.surface(),
      lakes = cached.lakes(),
      original = cached.heights();
    // Carry dry margins with graded banks, keeping all wet heights fixed.
    for (let i = 0; i < water.length; i++) {
      if (!recipe.features.water) {
        water[i] = lakes[i] = ground[i] - 1;
        continue;
      }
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
