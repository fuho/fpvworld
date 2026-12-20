import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
const page = await browser.newPage();
try {
  await page.route("**/benchmark", (r) =>
    r.fulfill({
      contentType: "text/html",
      headers: {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      },
      body: "<title>Strip benchmark</title>",
    }),
  );
  await page.goto("http://127.0.0.1:4527/benchmark");
  const times = await page.evaluate(async () => {
    const worker = new Worker("/src/worker.ts?worker_file&type=module", {
      type: "module",
    });
    let job = 0;
    const run = (stage, area, overrides = {}) =>
      new Promise((resolve, reject) => {
        const start = performance.now(),
          events = [];
        let frames = 0;
        worker.onerror = (e) => reject(new Error(e.message));
        worker.onmessage = ({ data }) => {
          if (data.type === "error") reject(new Error(data.message));
          if (data.type === "snapshot") {
            if (data.step >= 1000) frames++;
            else events.push(performance.now() - start);
          }
          if (data.type === "done")
            resolve({
              ms: performance.now() - start,
              frames,
              events,
              threads: data.threads,
              bytes: data.memory,
              tiles: data.info.misses,
            });
        };
        const extract = {
          center_lat: -2.31527428,
          center_lon: -26.51270002,
          width_m: 10000,
          height_m: 1000,
          heading_deg: 37.5,
          output_resolution_m: 1,
          ...area,
        };
        worker.postMessage({
          job: ++job,
          stage,
          preview: false,
          world: {
            schema_version: 2,
            master_seed: "atlas",
            extract,
            overrides,
          },
        });
      });
    try {
      const parent = await run(4, {
        height_m: 10000,
        heading_deg: 0,
        output_resolution_m: 20,
      });
      const first = await run(5, {});
      const edit = await run(5, {}, { "detail.fertility_wash_rate": 0.47 });
      return { parent, first, edit };
    } finally {
      worker.terminate();
    }
  });
  console.log(JSON.stringify(times, null, 2));
  assert.deepEqual(times.first.tiles.slice(0, 5), times.edit.tiles.slice(0, 5));
  assert.ok(times.edit.bytes < 1.2e9);
  assert.ok(times.edit.frames >= 8);
  // Include the 16-pixel apron on each side of the default preview tile.
  assert.ok(times.first.tiles[5] * 160 ** 2 <= 2e6);
  assert.ok(times.first.ms < 2500);
  assert.ok(times.edit.ms < 2500);
  assert.ok(times.first.events.length >= 2);
} finally {
  await browser.close();
}
