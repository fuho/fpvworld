import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
const server = await preview({
  preview: { host: "127.0.0.1", port: 4528, strictPort: true },
});
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 768 },
  });
  page.setDefaultTimeout(480000);
  page.on("pageerror", (e) => console.error(e));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.goto("http://127.0.0.1:4528/");
  await page.waitForSelector('[data-ready="1"]');
  await page.click('[data-step="5"]');
  await page.waitForSelector('[data-ready="5"]');
  for (const [k, v] of Object.entries({
    // Retain the offshore fixture and exercise the new V7 floodplain by default.
    center_lat: process.env.WB_OFFSHORE ? 21.9977109 : -2.31527428,
    center_lon: process.env.WB_OFFSHORE ? -49.1371855 : -26.51270002,
    width_m: 3000,
    height_m: 10000,
    heading_deg: 37.5,
  })) {
    await page.fill("#" + k, "" + v);
    await page.locator("#" + k).blur();
  }
  let start = performance.now();
  await page.click('[data-step="6"]');
  await page.waitForSelector('[data-ready="6"]');
  console.log(
    "Preview",
    performance.now() - start,
    await page.innerText("#scale"),
  );
  start = performance.now();
  // A worker can report a failed export without triggering pageerror.
  // Show the reason even after the toast has faded.
  const ticker = setInterval(async () => {
    console.log(
      await page.evaluate(
        () =>
          document.querySelector("#message").textContent ||
          document.querySelector("#toast").textContent,
      ),
      await page.getAttribute("#viewport", "data-memory"),
    );
  }, 10000);
  try {
    const compressed = process.env.DEFLATE === "1";
    if (compressed) await page.check("#compress");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#next"),
    ]);
    const path = await download.path();
    await page.waitForSelector('[data-ready="6"]');
    const state = await page
      .locator("#viewport")
      .evaluate((el) => ({ ...el.dataset }));
    console.log(
      "Export ms",
      performance.now() - start,
      statSync(path).size,
      state,
    );
    const json = JSON.parse(
      execFileSync("unzip", ["-p", path, "manifest.json"], {
        encoding: "utf8",
      }),
    );
    console.log(json.blake3);
    assert.equal(json.frame.grid_w, 3000);
    assert.equal(json.frame.grid_h, 10000);
    assert.equal(json.frame.heading_deg, 37.5);
    if (compressed) assert.ok(statSync(path).size < 950000000);
    else assert.ok(statSync(path).size >= 1050000000);
    const [loads, cold] = JSON.parse(state.windowLoads);
    assert.ok(loads < cold);
    execFileSync("unzip", ["-tq", path]);
    assert.ok(+state.memory < 1.2e9);
  } finally {
    clearInterval(ticker);
  }
} finally {
  await browser.close();
  await server.close();
}
