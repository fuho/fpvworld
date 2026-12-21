// Exercise the actual production shell and the preview server plugin together.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";

mkdirSync("artifacts", { recursive: true });
const root = mkdtempSync(resolve("artifacts/preview-"));
process.env.WB_OBSERVATORY_DIR = root;
const server = await preview();
let browser;
try {
  browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu"]
        : ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector('#leaveSystem, [data-ready="1"]', {
    timeout: 150000,
  });
  if (await page.isVisible("#leaveSystem")) await page.click("#leaveSystem");
  await page.waitForSelector('[data-ready="1"]', { timeout: 150000 });
  assert.equal(await page.title(), "WorldBuilder V8.0");
  assert.equal(await page.innerText(".brand span"), "V8.0");
  const inbox = page.getByRole("button", { name: "Observatory", exact: true });
  await page.click("#layers");
  await page.click("#map1");
  await page.click("#layers");
  for (const width of [
    1440, 1200, 1181, 1180, 1100, 1051, 1001, 1000, 980, 840, 768, 681, 680,
    440, 390, 360, 320,
  ]) {
    await page.setViewportSize({ width, height: 830 });
    const scroll = await page
      .locator("header")
      .evaluate((node) => node.scrollWidth);
    console.log("Header width", width, "content", scroll);
    assert.ok(scroll <= width);
    assert.ok(
      await page.locator("#tools").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.right <= innerWidth &&
          el.scrollWidth <= el.clientWidth + 1 &&
          Array.from(el.querySelectorAll("button")).every(
            (b) => b.getBoundingClientRect().right <= r.right + 1,
          )
        );
      }),
      "toolbar at " + width,
    );
    assert.ok(await page.isVisible(".brand span"));
    assert.ok(await inbox.isVisible());
    if (width >= 840) assert.ok(await page.isVisible("#issues span"));
  }
  await page.setViewportSize({ width: 1366, height: 850 });
  await inbox.click();
  await page.waitForSelector("#observatory[open] #obsFind");
  await page.waitForSelector("#obsDetail h2");
  assert.ok(await page.isHidden("#obsError"));
  assert.equal(await page.locator("#obsItems [data-show]").count(), 0);
  await page.screenshot({ path: "artifacts/preview-inbox.png" });
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
