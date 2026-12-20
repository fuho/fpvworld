import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";

mkdirSync("artifacts", { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({
  viewport: { width: 1366, height: 850 },
  reducedMotion: "reduce",
});
p.setDefaultTimeout(180000);
const errors = [];
p.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e);
});
p.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
const shot = (name) =>
  p.screenshot({ path: "artifacts/stats-" + name + ".png" });
const tab = (name) =>
  p.locator(".pr-tabs").getByRole("button", { name }).click();
const save = async () => {
  const wait = p.waitForEvent("download");
  await p.click("#prSave");
  const file = await wait;
  return JSON.parse(readFileSync(await file.path(), "utf8"));
};
try {
  await p.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  await p.waitForSelector('[data-ready="1"]');
  console.log("Ready");
  await p.locator("#jump button", { hasText: "Origin" }).click();
  assert.ok(await p.isVisible("#section-origins"));
  await p.locator("#jump button", { hasText: "Orbit" }).click();
  await p.click("#openSystem");
  await p.waitForSelector("#system:not([hidden])");
  assert.match(await p.innerText("#orbitalFacts"), /AU.*W/);
  assert.equal(await p.innerText("#orbitMotion"), "Play");
  await shot("system");
  await p.click("#orbitMotion");
  assert.equal(await p.innerText("#orbitMotion"), "Pause");
  await p.keyboard.press("Escape");
  assert.ok(await p.isHidden("#system"));
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await p.click("#openSystem");
  await p.click("#leaveSystem");
  await p.waitForSelector("#system", { state: "hidden", timeout: 3000 });
  assert.equal(await p.isEnabled("#planetStats"), true);
  await p.click("#planetStats");
  await shot("overview");
  const { statistics: s, recipe } = await save();
  assert.equal(recipe.master_seed, "atlas");
  assert.equal(
    s.peak_bins.reduce((a, b) => a + b),
    s.peak_count,
  );
  assert.equal(s.cells, 655362);
  assert.ok(s.water.lake_pct > 0 && s.water.geometry_error_pct < 0.0001);
  assert.ok(
    Math.abs(
      s.water.lake_pct - (100 * s.water.lake_volume) / s.water.total_km3,
    ) < 1e-6,
  );
  assert.ok(
    s.tectonics.largest_thick_pct > 0 &&
      s.tectonics.largest_thick_pct <= 100.00001,
  );
  const { roughness } = await p.evaluate(async () => {
    const { roughness } = await import("/src/roughness.ts");
    const data = new Float32Array(25 * 16);
    for (let i = 0; i < 25; i++) data[i * 16 + 15] = 4;
    data[12 * 16 + 15] = 6;
    const one = roughness(data, 5, 5, 10, 5);
    data[12 * 16 + 3] = 1;
    const wet = roughness(data, 5, 5, 10, 5);
    return {
      roughness: [
        one.count,
        one.peaks,
        one.max,
        one.grade95,
        wet.peaks,
        wet.wet,
      ],
    };
  });
  assert.deepEqual(roughness, [9, 1, 2, 200, 0, 1]);
  assert.equal(await p.locator(".pr-bin").count(), 7);
  console.log("Overview", s.land_pct, s.summits.length, s.lakes.length);
  for (const name of ["Water", "Plates & climate", "Rankings"]) await tab(name);
  for (const list of ["summits", "depths", "lakes", "landmasses", "trenches"]) {
    await p.selectOption(".pr-content select", list);
    assert.equal(await p.locator("tbody tr").count(), s[list].length);
    assert.ok(s[list].length <= 10);
  }
  await p.setViewportSize({ width: 375, height: 730 });
  await shot("mobile");
  for (const name of ["Rankings", "Overview", "Water", "Plates & climate"]) {
    await tab(name);
    assert.ok(
      await p
        .locator(".pr-content")
        .evaluate((e) => e.scrollWidth <= e.clientWidth),
      name,
    );
  }
  await p.keyboard.press("Escape");
  await shot("toolbar");
  await p.setViewportSize({ width: 1366, height: 850 });
  await p.click("#planetStats");
  await tab("Rankings");
  await p.selectOption(".pr-content select", "summits");
  await p.click('[data-rank="0"]');
  await p.waitForSelector('[data-ready="2"]');
  await p.click("#planetStats");
  const { recipe: changed } = await save();
  assert.ok(Math.abs(changed.extract.center_lat - s.summits[0].at.lat) < 1e-6);
  assert.ok(Math.abs(changed.extract.center_lon - s.summits[0].at.lon) < 1e-6);
  await p.click("#prClose");
  console.log("Focus", s.summits[0].at);
  await p.click('[data-step="5"]');
  await p.waitForSelector('[data-ready="5"]');
  await p.click("#planetStats");
  const { local } = await save();
  assert.equal(local.count + local.wet, (local.w - 2) * (local.h - 2));
  assert.ok(local.count > 0 && local.bump99 >= local.bump95);
  console.log("Terrain", local);
  await p.check("#prPlain");
  await shot("terrain");
  await p.click("#prClose");
  await p.click("#planetStats");
  assert.ok(await p.isChecked("#prPlain"));
  assert.deepEqual((await save()).local, local);
  await p.click("#prClose");
  await p.click('[data-step="6"]');
  await p.waitForSelector('[data-ready="6"]');
  await p.click("#planetStats");
  const extract = (await save()).local;
  assert.ok(extract.count > 0 && extract.dx < local.dx);
  assert.equal(extract.count + extract.wet, (extract.w - 2) * (extract.h - 2));
  console.log("Local", extract);
  assert.deepEqual(errors, []);
} finally {
  console.log(errors);
  await browser.close();
}
