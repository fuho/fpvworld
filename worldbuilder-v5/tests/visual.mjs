import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
mkdirSync("artifacts", { recursive: true });
const errors = [];
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1300, height: 860 } });
p.on("pageerror", (e) => errors.push(String(e)));
p.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text().slice(0, 2000));
});
p.setDefaultTimeout(120000);
const start = Date.now();
await p.goto("http://127.0.0.1:4515/");
async function shot(name) {
  await p.waitForTimeout(600);
  await p.screenshot({ path: "artifacts/" + name + ".png", timeout: 10000 });
  console.log(
    name,
    Date.now() - start,
    await p.locator("#viewport").evaluate((el) => ({ ...el.dataset })),
  );
}
try {
  await shot("loading");
  for (const i of [1, 2, 3, 4, 5, 6]) {
    if (i > 1) await p.locator('[data-step="' + i + '"]').click();
    await p.waitForSelector('[data-ready="' + i + '"]');
    await shot("view" + i);
    if (i === 1) {
      for (const [k, name] of [
        [1, "core"],
        [2, "wedge"],
        [0, "orbit"],
      ]) {
        await p.locator("#views button").nth(k).click();
        await shot(name);
      }
      await p.keyboard.press("w");
      await shot("dry");
      await p.keyboard.press("w");
    }
    if (i > 2) {
      await p.locator("#views button").nth(1).click();
      await shot("block" + i);
    }
  }
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(e);
  await shot("fail");
  throw e;
} finally {
  await browser.close();
}
