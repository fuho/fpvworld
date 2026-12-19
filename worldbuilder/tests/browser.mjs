import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { execFileSync } from "node:child_process";
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } });
const errors = [];
const dir = "artifacts/session-" + Date.now();
mkdirSync(dir, { recursive: true });
page.on("pageerror", (err) => errors.push(String(err)));
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(msg.text());
});
page.setDefaultTimeout(120000);
const ready = async (n) => {
  await page.locator('[data-ready="' + n + '"]').waitFor();
  const state = await page
    .locator("#viewport")
    .evaluate((el) => ({ ...el.dataset }));
  assert.ok(+state.memory < 1.2e9);
  console.log("Step", n, state);
  return state;
};
const range = async (selector, value) =>
  page.locator(selector).evaluate((el, val) => {
    el.value = String(val);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
const go = async (n) => {
  await page.locator('[data-step="' + n + '"]').click();
  return ready(n);
};
const save = async (selector) => {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click(selector),
  ]);
  return readFileSync(await download.path());
};
try {
  await page.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  assert.equal((await ready(1)).history, "100");
  for (const id of ["interior", "cutaway", "surface"])
    await page.click("#" + id);
  await page.keyboard.press("w");
  assert.equal(await page.getAttribute("#water", "aria-pressed"), "false");
  await page.keyboard.press("w");
  await range("#time", 1.25);
  const age =
    Number(await page.getAttribute("#viewport", "data-age-years")) / 1e9;
  await page.click("#lock");
  await ready(1);
  const recipe = JSON.parse(await save("#save"));
  assert.equal(recipe.schema_version, 3);
  assert.equal(recipe.overrides["planet.age_gyr"], age);
  const fixture = JSON.parse(readFileSync("examples/check-land.json"));
  await page.setInputFiles("#file", "examples/check-land.json");
  await page.waitForFunction(
    () =>
      document.querySelector("#time")?.value === "7" &&
      document.querySelector("#labels")?.innerText.includes("4.44 Gyr"),
  );
  await ready(1);
  await go(2);
  await page.click("#layers");
  await page.click("#wind");
  await page.click("#layers");
  const box = await page.locator("#box").boundingBox();
  assert.ok(box.width > 0);
  const old = await page.inputValue("#center_lon");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  assert.notEqual(await page.inputValue("#center_lon"), old);
  // A screen-space drag can land in deep ocean, which skips land erosion.
  // Keep the drag assertion, then exercise the full histories on known land.
  for (const key of ["center_lat", "center_lon"]) {
    await page.fill("#" + key, String(fixture.extract[key]));
    await page.locator("#" + key).blur();
    assert.equal(
      Number(await page.inputValue("#" + key)),
      fixture.extract[key],
    );
  }
  assert.ok(+(await go(3)).history >= 9);
  assert.equal(await page.locator("#timeline").isVisible(), true);
  for (const step of [4, 5]) {
    assert.ok(+(await go(step)).history >= 12);
    await range("#time", step - Math.log10(1 - 0.9 * 0.35));
    await page.locator("#views button").nth(1).click();
    await range("#slice", 0.45);
  }
  await page.locator("#views button").first().click();
  await page.locator("#height_m").fill("10000");
  await page.locator("#height_m").blur();
  await page.locator("#width_m").fill("1000");
  await page.locator("#width_m").blur();
  await go(6);
  assert.match(await page.innerText("#scale"), /Strip preview/);
  for (let i = 0; i < 13; i++) await page.click("#plus");
  await page.waitForSelector("#whole:visible");
  await ready(6);
  assert.match(await page.innerText("#scale"), /Local detail/);
  await page.click("#whole");
  await ready(6);
  assert.match(await page.innerText("#scale"), /Strip preview/);
  await page.setInputFiles("#file", "examples/check-land.json");
  await ready(1);
  await go(6);
  await page.click("#bake");
  assert.ok(+(await ready(6)).history >= 25);
  const files = unzipSync(await save("#next"));
  assert.equal(Object.keys(files).length, 6);
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  assert.equal(manifest.frame.grid_h, 64);
  execFileSync(
    "target/release/planet-cli",
    ["examples/check-land.json", dir + "/native"],
    { stdio: "inherit" },
  );
  for (const name of Object.keys(manifest.blake3))
    assert.ok(readFileSync(dir + "/native/" + name).equals(files[name]), name);
  for (const name of [
    "manifest.json",
    "hydrology_vectors.geojson",
    "sparse_3d_volumes.json",
  ])
    assert.deepEqual(
      JSON.parse(strFromU8(files[name])),
      JSON.parse(readFileSync(dir + "/native/" + name)),
    );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click("#panel");
  assert.ok(await page.locator("aside").isVisible());
  await page.screenshot({ path: dir + "/mobile.png" });
  assert.deepEqual(errors, []);
  console.log("All workbook checks passed");
} finally {
  console.log(errors);
  await browser.close();
}
