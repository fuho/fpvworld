// #37. Test the returned pose using the position, scale and orientation
// of all four projected Continental corners. No Observatory DB required.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  args: process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu"]
    : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (m.type() === "error") errors.push(m.text());
  });
  const ready = n => page.waitForSelector('#viewport[data-ready="' + n + '"]');
  const box = () => page.locator("#box").evaluate(el =>
    el.getAttribute("points").split(/[ ,]+/).map(Number));
  await page.goto(process.env.WB_URL || "http://127.0.0.1:4515/");
  await ready(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.click('[data-step="2"]');
  await ready(2);
  for (const motion of ["reduce", "no-preference"]) {
    await page.emulateMedia({ reducedMotion: motion });
    for (let i = 0; i < (motion === "reduce" ? 5 : 1); i++)
      await page.click("#plus");
    const { x, y, width, height } = await page.locator("#canvas").boundingBox();
    await page.mouse.move(x + width * 0.78, y + height * 0.54);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.81, y + height * 0.5, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const before = await box();
    assert.equal(before.length, 8);
    await page.click('[data-step="3"]');
    await ready(3);
    await page.click(motion === "reduce" ? "#previousFrame" : '[data-step="2"]');
    await ready(2);
    await page.waitForTimeout(1150);
    const after = await box();
    const drift = Math.max(...before.map((a, i) => Math.abs(a - after[i])));
    console.log(motion, "maximum corner displacement in pixels", drift);
    assert.ok(drift < 0.25);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
