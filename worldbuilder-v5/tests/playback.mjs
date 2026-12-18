import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
  });
  page.setDefaultTimeout(120000);
  await page.goto("http://127.0.0.1:4525/");
  await page.waitForSelector('[data-ready="1"]');
  const measure = () =>
    page.evaluate(async () => {
      const click = (id) => document.getElementById(id).click();
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      click("play");
      await frame();
      const start = performance.now();
      let count = 0;
      while (performance.now() - start < 2250) {
        await frame();
        count++;
      }
      const fps = (count * 1000) / (performance.now() - start);
      click("play");
      await frame();
      const before = performance.now();
      click("water");
      const ms = performance.now() - before;
      const painted = await frame();
      click("water");
      return {
        fps,
        toggleHandlerMs: ms,
        frameIntervalMs: performance.now() - before,
      };
    });
  for (const n of [1, 2, 4, 5, 6]) {
    if (n > 1) await page.click('[data-step="' + n + '"]');
    await page.waitForSelector('[data-ready="' + n + '"]');
    console.log("Step", n, await measure());
  }
  await page.click('[data-step="1"]');
  await page.waitForSelector('[data-ready="1"]');
  await page.waitForTimeout(600);
  assert.equal(await page.getAttribute("#viewport", "data-history"), "100");
  console.log("Returned to globe", await measure());
} finally {
  await browser.close();
}
