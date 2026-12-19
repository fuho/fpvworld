// The same inputs must give identical lake and Continental arrays in
// independent worker heaps. No OPFS sharing between the two runs.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
const world = {
  schema_version: 2,
  master_seed: "55153f910514e59c",
  overrides: { "planet.ocean_frac": 0.4 },
  extract: {
    center_lat: 7.8759285,
    center_lon: -105.11393,
    width_m: 625000,
    height_m: 625000,
    heading_deg: 0,
    output_resolution_m: 1220.703125,
  },
};
try {
  let reference;
  for (const single of [true, false]) {
    const page = await browser.newPage();
    await page.route("**/shore-check", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: {
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
        },
        body: "<title>Lake and watershed parity</title>",
      }),
    );
    await page.goto(
      (process.env.WB_URL || "http://127.0.0.1:4527") + "/shore-check",
    );
    const result = await page.evaluate(
      async ({ world, single }) => {
        const worker = new Worker("/src/worker.ts?worker_file&type=module", {
          type: "module",
        });
        const digest = async (data) => {
          if (!data.length) throw Error("Empty geometry");
          const hash = new Uint8Array(
            await crypto.subtle.digest("SHA-256", data),
          );
          return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(
            "",
          );
        };
        try {
          return await new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(Error("Shore timeout")),
              180000,
            );
            let lake, indices, terrain;
            worker.onerror = (e) => reject(Error(e.message));
            worker.onmessage = ({ data }) => {
              if (data.type === "error") reject(Error(data.message));
              if (data.type === "climate") {
                lake = digest(data.lakes);
                indices = digest(data.lakeIndices);
              }
              if (data.type === "terrain") terrain = digest(data.vertices);
              if (data.type !== "done") return;
              if (data.job === 1) {
                worker.postMessage({ job: 2, world, single, stage: 2 });
                return;
              }
              clearTimeout(timer);
              Promise.all([lake, indices, terrain]).then(
                (hashes) => resolve({ hashes, threads: data.threads }),
                reject,
              );
            };
            worker.postMessage({
              job: 1,
              world,
              single,
              stage: 1,
              drainage: true,
            });
          });
        } finally {
          worker.terminate();
        }
      },
      { world, single },
    );
    console.log(result);
    assert.ok(result.hashes.every((h) => h?.length === 64));
    if (single) {
      assert.equal(result.threads, 1);
      reference = result.hashes;
    } else {
      assert.ok(result.threads > 1, "Threaded worker unavailable");
      assert.deepEqual(result.hashes, reference);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
