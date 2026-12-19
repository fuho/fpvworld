import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("artifacts", { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({
  viewport: { width: 1300, height: 860 },
  reducedMotion: "reduce",
});
p.setDefaultTimeout(90000);
const errors = [];
p.on("pageerror", (err) => errors.push(String(err)));
p.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
const ready = async (n) => p.waitForSelector('[data-ready="' + n + '"]');
const screenshot = async (name) =>
  p.screenshot({ path: "artifacts/" + name + ".png" });
const enter = async (id, v) => {
  await p.fill("#" + id, String(v));
  await p.locator("#" + id).blur();
};
try {
  await p.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  await ready(1);
  assert.equal(await p.getAttribute("#viewport", "data-globe"), "655362");
  await screenshot("origins");
  await p.fill("#seed", "cancel-check");
  await p.click("#applySeed");
  await p.click("#cancel");
  await p.waitForSelector("#retry");
  await p.click("#undo");
  await ready(1);
  assert.equal(await p.inputValue("#seed"), "atlas");
  assert.equal(await p.isVisible("#retry"), false);
  assert.match(await p.innerText("#origins"), /1,361/);
  await p.locator("#time").fill("1");
  assert.match(await p.innerText("#pastEnergy"), /962/);
  await p.locator("#time").fill("1.9");
  await p.click("#rail .resetValue");
  assert.equal(await p.isVisible("#pastEnergy"), false);
  const spacing = await p.locator(".resolution").allTextContents();
  assert.equal(spacing.length, 6);
  const cells = spacing.map(
    (v) => parseFloat(v.slice(2)) * (v.includes("km") ? 1000 : 1),
  );
  assert.ok(cells.every((m, i) => i === 0 || m < cells[i - 1]));
  let last = 0;
  for (let n = 2; n <= 6; n++) {
    await p.click('[data-step="' + n + '"]');
    await ready(n);
    const mesh = await p.innerText("#mesh");
    console.log("Step", n, mesh, await p.innerText("#site"));
    if (n === 2) {
      await enter("center_lat", 24);
      await enter("center_lon", -48);
      assert.equal(Number(await p.inputValue("#center_lat")), 24);
      await p.click("#undo");
      await ready(2);
      assert.equal(Number(await p.inputValue("#center_lat")), 24);
      assert.notEqual(Number(await p.inputValue("#center_lon")), -48);
      await p.keyboard.press("Control+Shift+z");
      await ready(2);
      assert.equal(Number(await p.inputValue("#center_lon")), -48);
      await p.click("#findRiver");
      await p.waitForSelector("#legend");
      await screenshot("drainage");
      assert.match(await p.innerText("#legend"), /salt/);
    } else {
      const width = parseInt(mesh);
      assert.ok(width > last);
      last = width;
      await p.click("#layers");
      assert.equal(
        await p.locator('#layer input[value="9"]').count(),
        n === 6 ? 1 : 0,
      );
      await p.click(n === 6 ? "#map9" : "#map11");
      assert.ok(await p.isChecked(n === 6 ? "#map9" : "#map11"));
      await p.click("#layers");
      await p.waitForSelector("#legend");
      if (n === 3) await screenshot("material");
      if (n < 6) await p.click("#findRiver");
      if (n === 5) {
        await enter("width_m", 0.1);
        assert.equal(await p.inputValue("#width_m"), "1000");
        assert.match(await p.innerText("#outputInfo"), /35 MB/);
      }
      if (n === 6) await screenshot("growth");
    }
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click("#panel");
  assert.match(await p.getAttribute("#counter", "data-cell"), /1.2 m/);
  assert.ok(
    await p
      .locator("#scroll")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
