import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
mkdirSync("artifacts", { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
  viewport: { width: 1300, height: 860 },
  permissions: ["clipboard-read", "clipboard-write"],
  reducedMotion: "reduce",
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (e) => {
  if (e.type() === "error") errors.push(e.text());
});
page.setDefaultTimeout(90000);
const ready = (n) => page.waitForSelector('[data-ready="' + n + '"]');
const drag = async (x, y, u, v) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(u, v, { steps: 10 });
  await page.mouse.up();
};
const center = async (sel) => {
  const { x, y, width, height } = await page.locator(sel).boundingBox();
  return [x + width / 2, y + height / 2];
};
try {
  await page.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  await ready(1);
  await page.fill("#seed", "interaction");
  await page.click("#applySeed");
  await page.waitForFunction(
    () =>
      document
        .querySelector("#message")
        .textContent.startsWith("Plate history") &&
      Number(document.querySelector("#time").value) > 1 &&
      Number(document.querySelector("#time").value) < 2,
  );
  const sample = () =>
    page.evaluate(() => Number(document.querySelector("#time").value));
  const first = await sample();
  await page.waitForFunction(
    (v) => Number(document.querySelector("#time").value) > v,
    first,
  );
  await ready(1);
  assert.equal(await sample(), 2);
  console.log("Streamed seed change");
  await page.click("#section-star");
  assert.equal(await page.isVisible('[id="star.mass_solar"]'), false);
  await page.click("#jump button:first-of-type");
  const star = page.locator('[id="star.mass_solar"]');
  await star.hover();
  await page.waitForSelector("#hint", { timeout: 3000 });
  const reset = page.locator(".slider").filter({ has: star }).locator("button");
  await star.fill("1.3");
  assert.equal(await reset.isEnabled(), true);
  await reset.click();
  assert.equal(await star.inputValue(), "1");
  assert.equal(await reset.isEnabled(), false);
  await star.dblclick();
  assert.equal(await star.inputValue(), "1");
  await page.waitForTimeout(350);
  await ready(1);
  console.log("Section, tooltip and resets");
  const [x, y] = await center("#canvas");
  for (let zoom = 0; zoom < 2; zoom++) {
    if (zoom) for (let i = 0; i < 4; i++) await page.click("#plus");
    await page.mouse.move(x, y);
    const start = await page.innerText("#location");
    await drag(x, y, x + 96, y - 57);
    await page.mouse.move(x + 96, y - 57);
    assert.equal(await page.innerText("#location"), start);
  }
  console.log("Grab stays anchored at two zoom levels");
  await page.click("#wand");
  await page.uncheck("#autoPost");
  await drag(x, y, x + 80, y + 50);
  await page.waitForFunction(
    () => document.querySelector("#report p").textContent.startsWith("Copied"),
    undefined,
    { timeout: 3000 },
  );
  const capture = JSON.parse(
    await page.evaluate(() => navigator.clipboard.readText()),
  );
  assert.equal(capture.world.master_seed, "interaction");
  assert.equal(capture.layerName, "Surface");
  assert.ok(capture.highlight.length > 3 && capture.highlight[1].location);
  assert.match(capture.image, /^data:image\/jpeg/);
  await page.fill("#report textarea", "Example note");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.click("#report button[title^=Save]"),
  ]);
  assert.equal(
    JSON.parse(readFileSync(await file.path(), "utf8")).notes,
    "Example note",
  );
  await page.keyboard.press("Escape");
  console.log("Report clipboard and file");
  await page.click('[data-step="2"]');
  await ready(2);
  await page.click("#previousFrame");
  await ready(1);
  await page.click('[data-step="5"]');
  await ready(5);
  await page.screenshot({ path: "artifacts/selector.png" });
  const [a, b] = await center("#corners rect:nth-child(3)");
  await drag(a, b, a + 9, b + 11);
  const w = Number(await page.inputValue("#width_m")),
    h = Number(await page.inputValue("#height_m"));
  assert.notEqual(w, 1000);
  assert.notEqual(h, 1000);
  const [u, v] = await center("#handle");
  await drag(u, v, u + 32, v);
  const angle = Number(await page.inputValue("#heading_deg"));
  assert.ok(angle > 0);
  await page.click("#nextFrame");
  await ready(6);
  assert.equal(Number(await page.inputValue("#width_m")), w);
  assert.equal(Number(await page.inputValue("#height_m")), h);
  assert.equal(Number(await page.inputValue("#heading_deg")), angle);
  console.log("Selected footprint", w, h, angle);
  assert.deepEqual(errors, []);
} finally {
  console.log(errors);
  await browser.close();
}
