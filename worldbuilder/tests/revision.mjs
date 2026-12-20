import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { mkdirSync, readFileSync } from "node:fs";
mkdirSync("artifacts", { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1366, height: 840 } });
const errors = [];
p.setDefaultTimeout(180000);
p.on("pageerror", (e) => errors.push(String(e)));
p.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
const ready = async (n) => p.waitForSelector('[data-ready="' + n + '"]');
const screenshot = async (name) =>
  p.screenshot({ path: "artifacts/" + name + ".png" });
const hints = async () => {
  const missing = await p.evaluate(() =>
    Array.from(
      document.querySelectorAll("button,input:not([type=file]),select,summary"),
    )
      .filter((el) => !el.title)
      .map((el) => el.outerHTML.slice(0, 100)),
  );
  assert.deepEqual(missing, []);
};
async function save() {
  const [dl] = await Promise.all([
    p.waitForEvent("download"),
    p.click("#save"),
  ]);
  return JSON.parse(readFileSync(await dl.path(), "utf8"));
}
try {
  await p.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  await ready(1);
  await hints();
  assert.equal(await p.locator('[id="tectonics.age_myr"]').count(), 0);
  assert.equal(await p.inputValue('[id="planet.age_gyr"]'), "4.54");
  await p.fill("#seed", "ten-billion");
  await p.click("#applySeed");
  await ready(1);
  assert.equal((await save()).master_seed, "ten-billion");
  console.log("Seed applied");
  await p.click("#interior");
  await hints();
  await p.click("#surface");
  const slider = p.locator('[id="planet.mass_earth"]');
  await slider.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await p.mouse.move(box.x + 22, y);
  await p.mouse.down();
  for (let i = 0; i < 5; i++) {
    await p.mouse.move(box.x + 30 + 40 * i, y, { steps: 5 });
    await p.waitForTimeout(140);
    assert.equal(await p.getAttribute("#viewport", "data-history"), "100");
    await screenshot("drag" + i);
  }
  await p.mouse.up();
  await p.waitForSelector("#progress:visible");
  await ready(1);
  console.log("Drag finished");
  await p.click("#reset");
  await ready(1);
  const age = p.getByLabel("Planet age value");
  await age.fill("10");
  await age.blur();
  await p.waitForSelector("#progress:visible");
  const start = Date.now();
  await ready(1);
  console.log("10 Gyr in", Date.now() - start, "ms");
  assert.equal(await p.getAttribute("#viewport", "data-history"), "256");
  await p.waitForFunction(
    () => +document.getElementById("viewport").dataset.archive > 0,
  );
  const bytes = await p
    .locator("#viewport")
    .evaluate((el) => [+el.dataset.archive, +el.dataset.resident]);
  console.log("OPFS, resident geological bytes", bytes);
  assert.ok(bytes[1] > 0 && bytes[1] < 120000000);
  const axis = (await import("../src/clock.ts")).clock(10);
  for (const pos of [0.15, 0.86, 0.32, 0.9998]) {
    await p
      .locator("#time")
      .fill(String(+axis.position(axis.solid * (1 - pos)).toFixed(7)));
    await p.waitForFunction(
      (x) =>
        Math.abs(+document.getElementById("viewport").dataset.decoded - x) <
        0.001,
      pos,
    );
  }
  assert.equal((await save()).overrides["planet.age_gyr"], 10);
  await screenshot("ten-gyr");
  const water = async () => p.getAttribute("#budget", "title");
  const now = await water();
  await p.locator("#time").fill("1");
  const early = await water();
  console.log(now, early);
  assert.notEqual(now, early);
  assert.equal(now.split("Total ")[1], early.split("Total ")[1]);
  await p.click('[data-step="2"]');
  await ready(2);
  await hints();
  await p.click("#rail .resetValue");
  const present = await water();
  await p
    .locator("#time")
    .fill(String(+(2 - Math.log10(1 - 0.9 * 0.79)).toFixed(7)));
  const lgm = await water();
  console.log(present, lgm);
  assert.equal(present.split("Total ")[1], lgm.split("Total ")[1]);
  assert.notEqual(present, lgm);
  await p.fill("#center_lon", "110");
  await p.locator("#center_lon").blur();
  await p.click('[data-step="3"]');
  await p.waitForTimeout(420);
  await screenshot("aligning");
  await p.waitForTimeout(700);
  await screenshot("aligned");
  await ready(3);
  await hints();
  await p.waitForTimeout(720);
  await screenshot("after-flight");
  for (const step of [4, 5, 6]) {
    await p.click('[data-step="' + step + '"]');
    await ready(step);
    await p.click("#views button:nth-child(2)");
    await hints();
    await p.waitForTimeout(600);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await screenshot("seed-mobile");
  assert.ok(await p.isVisible(".brand span"));
  assert.equal(await p.innerText(".brand span"), "V7.2.0");
  assert.ok(
    await p.evaluate(
      () => document.querySelector("header").scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log("All revision checks passed");
} finally {
  console.log(errors);
  await browser.close();
}
