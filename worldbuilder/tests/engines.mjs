import { chromium, firefox, webkit } from "playwright";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import assert from "node:assert/strict";
const dir = "artifacts/engines-" + Date.now();
mkdirSync(dir, { recursive: true });
const recipe = process.env.WB_OFFSHORE
  ? "examples/check.json"
  : "examples/check-land.json";
const world = JSON.parse(readFileSync(recipe));
execFileSync("target/release/planet-cli", [recipe, dir + "/native"], {
  stdio: "inherit",
});
const native = JSON.parse(readFileSync(dir + "/native/manifest.json"));
if (!process.env.WB_OFFSHORE) assert.ok(native.frame.elevation_max_m > 0);
for (const engine of [firefox, chromium, webkit]) {
  console.log("Launching", engine.name());
  const local =
    engine === firefox
      ? "artifacts/browsers/firefox-1532/firefox/Nightly.app/Contents/MacOS/firefox"
      : engine === webkit
        ? "artifacts/browsers/webkit-2311/pw_run.sh"
        : "";
  const browser = await engine.launch({
    headless: true,
    executablePath:
      existsSync(engine.executablePath()) || !existsSync(local)
        ? undefined
        : new URL("../" + local, import.meta.url).pathname,
  });
  try {
    await Promise.all(
      [true, false].map(async (single) => {
        const page = await browser.newPage();
        page.on("console", (m) =>
          console.log(engine.name(), m.text().slice(0, 320)),
        );
        await page.route("**/engine-check", (route) =>
          route.fulfill({
            contentType: "text/html",
            headers: {
              "Cross-Origin-Opener-Policy": "same-origin",
              "Cross-Origin-Embedder-Policy": "require-corp",
            },
            body: "<!doctype html><title>WorldBuilder parity</title>",
          }),
        );
        await page.goto("http://127.0.0.1:4527/engine-check");
        console.log(
          engine.name(),
          single,
          "isolated",
          await page.evaluate(() => crossOriginIsolated),
        );
        const start = performance.now();
        const result = await page.evaluate(
          async ({ world, single, timeout }) => {
            const worker = new Worker(
              "/src/worker.ts?worker_file&type=module",
              {
                type: "module",
              },
            );
            try {
              return await new Promise((resolve, reject) => {
                const timer = setTimeout(
                  () => reject(new Error("Export timeout")),
                  timeout,
                );
                worker.onerror = (e) => reject(new Error(e.message));
                worker.onmessage = async ({ data }) => {
                  if (data.type === "progress") console.log(data.message);
                  if (data.type === "error") reject(new Error(data.message));
                  if (data.type !== "download") return;
                  clearTimeout(timer);
                  const bytes = new Uint8Array(await data.blob.arrayBuffer());
                  let binary = "";
                  for (const byte of bytes) binary += String.fromCharCode(byte);
                  resolve({ zip: btoa(binary), threads: data.threads });
                };
                worker.postMessage({
                  job: 1,
                  world,
                  single,
                  stage: 5,
                  exporting: true,
                  compress: !single,
                  preview: false,
                });
              });
            } finally {
              worker.terminate();
            }
          },
          // This is a correctness watchdog. Performance has its own strip and stress gates.
          { world, single, timeout: engine === firefox ? 1800000 : 360000 },
        );
        const files = unzipSync(Buffer.from(result.zip, "base64"));
        const manifest = JSON.parse(strFromU8(files["manifest.json"]));
        assert.equal(result.threads, single ? 1 : 6);
        assert.deepEqual(manifest, native);
        assert.deepEqual(manifest.blake3, native.blake3);
        for (const name of [
          ...Object.keys(native.blake3),
          "manifest.json",
          "sparse_3d_volumes.json",
          "hydrology_vectors.geojson",
        ])
          assert.ok(readFileSync(dir + "/native/" + name).equals(files[name]));
        console.log(
          engine.name(),
          browser.version(),
          single ? "single" : "auto",
          result.threads,
          "threads passed",
          Math.round(performance.now() - start),
          "ms",
        );
        await page.close();
      }),
    );
  } finally {
    await browser.close();
  }
}
