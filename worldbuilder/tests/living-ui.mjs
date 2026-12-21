import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { build } from "vite";

const dir = "artifacts/living-ui";
await mkdir(dir, { recursive: true });
// Serve the production bundle through Playwright so the test also works
// in restricted environments without binding a local port.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
await build({
  logLevel: "error",
  build: { outDir: "artifacts/living-check/build" },
});
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args:
      process.platform === "darwin"
        ? ["--single-process", "--disable-gpu", "--enable-unsafe-swiftshader"]
        : ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(150000);
  const errors = [];
  function error(message) {
    errors.push(message);
    console.error(message);
  }
  page.on("pageerror", (e) => error(e.stack || e.message));
  page.on("console", (m) => {
    if (m.type() === "error") error(m.text());
  });
  const ready = async (step) => {
    await page.waitForSelector(
      `#viewport[data-ready="${step}"], #retry:not([hidden])`,
    );
    assert.ok(await page.isHidden("#retry"), await page.textContent("#toast"));
    console.log("Ready", step);
  };
  const frame = (i) =>
    page.waitForSelector(`#viewport[data-living-frame="${i}"]`);
  const click = (selector) => page.click(selector);
  const set = (id, value) =>
    page.locator("#" + id).evaluate((el, v) => {
      el.value = String(v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  const layer = async (i) => {
    await click("#layers");
    await click(`label:has(#map${i})`);
    await page.keyboard.press("Escape");
    assert.ok(await page.isChecked("#map" + i));
  };
  const rendered = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  const shot = async (name) => {
    await page.mouse.move(1, 1);
    await rendered();
    assert.ok(await page.isVisible("#legend"));
    assert.deepEqual(errors, []);
    await page.screenshot({ path: dir + "/" + name + ".png" });
    console.log(name);
  };
  await page.context().route("http://127.0.0.1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/observatory/events")
      return route.fulfill({ status: 204, headers });
    if (path === "/api/observatory/")
      return route.fulfill({
        json: { items: [], states: [], phases: [] },
        headers,
      });
    await route.fulfill({
      path:
        "artifacts/living-check/build" + (path === "/" ? "/index.html" : path),
      headers,
    });
  });
  await page.goto("http://127.0.0.1/");
  assert.ok(await page.evaluate(() => crossOriginIsolated));
  await ready(1);
  await click('[data-step="2"]');
  await ready(2);
  await click('[data-step="7"]');
  await ready(7);
  await frame(238);
  const hash = () => page.getAttribute("#viewport", "data-living-state");
  const baseline = await hash();
  assert.match(baseline, /^[a-f0-9]{64}$/);
  assert.equal(await page.getAttribute("#time", "max"), "238");
  assert.equal(await page.textContent("#counter"), "Step 07 / 07");
  assert.equal(await page.locator("#labels button").count(), 4);
  assert.equal(await page.inputValue("#time"), "238");
  await shot("01-surface-present");
  await layer(1);
  await shot("02-polities-present");
  await layer(3);
  await set("time", 0);
  await frame(0);
  assert.equal(
    await page.getAttribute("#viewport", "data-before-years"),
    "50000",
  );
  assert.match(await page.textContent("#scale"), /Sea level -[0-9]/);
  await shot("03-thermal-lgm");
  await click("#labels button:nth-child(2)");
  await frame(38);
  assert.equal(
    await page.getAttribute("#viewport", "data-before-years"),
    "12000",
  );
  await click("#labels button:nth-child(3)");
  await frame(138);
  assert.equal(
    await page.getAttribute("#viewport", "data-before-years"),
    "2000",
  );
  await click("#play");
  await page.waitForFunction(
    () => +document.querySelector("#time").value > 138,
  );
  await click("#play");
  await set("time", 18);
  await set("time", 238);
  await frame(238);
  await click("#pinBaseline");
  await page.waitForSelector("#showDiff");
  await set("trade_openness", 0.88);
  await set("stewardship", 0.22);
  await page.waitForFunction(() => {
    return document
      .querySelector("#livingDiff .lwMetrics div:last-child strong")
      ?.textContent.match(/^[1-9]/);
  });
  await layer(6);
  assert.ok(await page.isDisabled("#time"));
  await shot("04-diff-overlay");
  await click("#layers");
  await page.selectOption("#difference", "0");
  assert.match(await page.textContent("#legend"), /furnace/);
  await page.keyboard.press("Escape");
  await click("#clearBaseline");
  await page.waitForSelector("#map0:checked", { state: "attached" });
  await layer(2);
  await layer(4);
  await layer(5);
  await click("#layers");
  await page.selectOption("#material", "4");
  await page.keyboard.press("Escape");
  assert.match(await page.textContent("#legend"), /Iron/);
  const box = await page.locator("#canvas").boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const pin = page.locator(".lwPin");
  await pin.waitFor();
  const coordinates = await pin.locator("code").textContent();
  const [lat, lon] = coordinates.match(/[0-9.]+/g).map(Number);
  const downloads = [];
  page.on("download", (d) => downloads.push(d));
  await pin.getByText("Export FPV").click();
  for (let i = 0; i < 300 && downloads.length < 3; i++)
    await page.waitForTimeout(100);
  assert.deepEqual(downloads.map((d) => d.suggestedFilename()).sort(), [
    "WBLW_V1.bin",
    "colliders.json",
    "mapdoc-v2.json",
  ]);
  for (const d of downloads) {
    const data = await readFile(await d.path());
    if (d.suggestedFilename().endsWith(".json"))
      assert.ok(JSON.parse(data.toString()));
    else assert.equal(data.subarray(0, 7).toString(), "WBLW_V1");
  }
  await pin.getByText("Open in Local Extract").click();
  await ready(6);
  assert.ok(
    Math.abs(
      +(await page.inputValue("#center_lat")) -
        (coordinates.includes("S") ? -lat : lat),
    ) < 0.001,
  );
  assert.ok(
    Math.abs(
      +(await page.inputValue("#center_lon")) -
        (coordinates.includes("W") ? -lon : lon),
    ) < 0.001,
  );
  assert.equal(await page.getAttribute("#time", "max"), "7");
  await click('[data-step="7"]');
  await ready(7);
  await frame(238);
  assert.equal(await hash(), baseline);
  assert.equal(await pin.count(), 1);
  await page.selectOption("#macro_k", "6");
  await click("#runLiving");
  await ready(7);
  await frame(238);
  assert.notEqual(await hash(), baseline);
  assert.equal(await page.inputValue("#macro_k"), "6");
  await set("time", 37);
  await frame(37);
  assert.equal(
    await page.getAttribute("#viewport", "data-before-years"),
    "13000",
  );
  assert.deepEqual(errors, []);
  console.log("Living World UI passed");
} finally {
  await browser?.close();
}
