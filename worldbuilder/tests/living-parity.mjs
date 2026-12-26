import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import assert from "node:assert/strict";

const recipe = process.argv[2] ?? "examples/check-land.json";
const preview = process.argv.includes("--preview");
const world = JSON.parse(readFileSync(recipe, "utf8"));

console.log(`Native parity run on ${recipe} (preview=${preview})...`);
const nativeOut = execFileSync(
  "target/release/examples/living_parity",
  preview ? [recipe, "--preview"] : [recipe],
  { encoding: "utf8" },
);
const native = JSON.parse(nativeOut.trim());
console.log("Native:", native);
assert.equal(native.frame_count, 239, "expected 239 keyframes for [200, 50, 10] schedule");
assert.ok(native.changed_nodes > 0, "expected counterfactual diff to change nodes");

const server = await createServer({
  configFile: false,
  worker: { format: "es" },
  server: {
    host: "127.0.0.1",
    port: 0,
    strictPort: false,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  logLevel: "error",
});
await server.listen();
const addr = server.httpServer.address();
const baseUrl = `http://127.0.0.1:${addr.port}`;

const browser = await chromium.launch({ headless: true });
try {
  const results = {};
  for (const single of [true, false]) {
    const label = single ? "wasm_single" : "wasm_threaded";
    const page = await browser.newPage();
    await page.route("**/living-parity-check", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: {
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
        },
        body: "<!doctype html><title>Living World Parity</title>",
      }),
    );
    await page.goto(`${baseUrl}/living-parity-check`);
    const isolated = await page.evaluate(() => crossOriginIsolated);
    assert.ok(isolated, "expected crossOriginIsolated page for COOP/COEP");

    const t0 = Date.now();
    const res = await page.evaluate(
      async ({ world, single, preview }) => {
        const worker = new Worker("/src/worker.ts?worker_file&type=module", {
          type: "module",
        });
        const call = (msg, expectedType) =>
          new Promise((resolve, reject) => {
            const onMsg = ({ data }) => {
              if (data.type === "error") {
                worker.removeEventListener("message", onMsg);
                reject(new Error(data.message));
              } else if (data.type === expectedType) {
                worker.removeEventListener("message", onMsg);
                resolve(data);
              }
            };
            worker.addEventListener("message", onMsg);
            worker.onerror = (e) => reject(new Error(e.message));
            worker.postMessage(msg);
          });
        try {
          const ready = await call(
            { job: 1, livingAction: "run", world, config: {}, preview, single },
            "living_ready",
          );
          await call({ job: 2, livingAction: "pinBaseline" }, "living_baseline");
          const diff = await call(
            {
              job: 3,
              livingAction: "diff",
              config: { evolution: { ...ready.summary, trade_openness: 0.88, stewardship: 0.22 } },
            },
            "living_diff",
          ).catch(async () => {
            // Pull full default config and patch the two counterfactual sliders.
            const cfgMsg = await call({ job: 4, livingAction: "config" }, "living_config");
            cfgMsg.config.evolution.trade_openness = 0.88;
            cfgMsg.config.evolution.stewardship = 0.22;
            return await call(
              { job: 5, livingAction: "diff", config: cfgMsg.config },
              "living_diff",
            );
          });
          return {
            threads: ready.threads,
            memory: ready.memory,
            summary: ready.summary,
            diff: diff.summary,
          };
        } finally {
          worker.terminate();
        }
      },
      { world, single, preview },
    );
    const ms = Date.now() - t0;
    results[label] = res;
    console.log(label, {
      threads: res.threads,
      ms,
      mem_mib: Math.round((res.memory / (1024 * 1024)) * 10) / 10,
      state_blake3: res.summary.state_blake3,
      diff_blake3: res.diff.diff_blake3,
      n_active: res.summary.n_active,
      frame_count: res.summary.frame_count,
    });
    assert.ok(res.memory < 1.2 * 1024 * 1024 * 1024, `${label} exceeded 1.2 GiB heap`);
    if (!preview) {
      assert.equal(res.threads, single ? 1 : 6, `${label} unexpected thread count`);
    }
    assert.equal(res.summary.state_blake3, native.state_blake3, `${label} state BLAKE3 mismatch`);
    assert.equal(res.diff.diff_blake3, native.diff_blake3, `${label} diff BLAKE3 mismatch`);
    assert.equal(res.summary.frame_count, native.frame_count);
    assert.equal(res.summary.n_active, native.n_active);
    await page.close();
  }
  console.log("3-WAY LIVING WORLD BLAKE3 PARITY PASSED!");
} finally {
  await browser.close();
  await server.close();
}
