import { strict as assert } from "node:assert";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { store } from "../observatory/server.mjs";

const root = mkdtempSync(join(tmpdir(), "observatory-test-"));
process.env.WB_OBSERVATORY_DIR = root;
mkdirSync("artifacts", { recursive: true });
const server = await createServer({
  server: { port: 0, strictPort: false },
  cacheDir: join(root, "vite"),
});
await server.listen();
const base = server.resolvedUrls.local[0],
  url = base + "api/observatory/";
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
const errors = [];
p.setDefaultTimeout(150000);
p.on("pageerror", (err) => {
  errors.push(err.message);
  console.error(err);
});
p.on("console", (msg) => {
  if (msg.type() === "error") console.error(msg.text());
});
const get = async (path = "") => (await fetch(url + path)).json();
async function post(path, data, status = 200) {
  const res = await fetch(url + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  assert.equal(res.status, status, JSON.stringify(result).slice(0, 200));
  return result;
}
// Check the actual framebuffer while the report is still computing. This
// page loads the same Vite module as the app, including its HMR query.
async function replayWithUpdates(id, local = false) {
  await p.goto(base + "?replay=" + id);
  await p.evaluate(async () => {
    const source = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === "/src/state/workbook.ts");
    const { view, app } = await import(source.name);
    const log = (window.replayFrames = {
      dates: [],
      times: [],
      samples: [],
      tiles: 0,
    });
    const ctx = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    ctx.canvas.width = 64;
    ctx.canvas.height = 48;
    const draw = view.drawHistory.bind(view);
    view.drawHistory = (...args) => {
      draw(...args);
      if (!app.replay || document.querySelector("#comparison")) return;
      log.dates.push(app.before);
      log.times.push(performance.now());
      if (log.samples.length < 10) {
        ctx.drawImage(view.canvas, 0, 0, 64, 48);
        log.samples.push(ctx.canvas.toDataURL());
      }
    };
    const show = view.terrain.show.bind(view.terrain);
    view.terrain.show = (data, ...args) => {
      if (data.w <= 128 && app.replay) log.tiles++;
      return show(data, ...args);
    };
  });
  await p.waitForSelector("#comparison[data-ready]", { timeout: 150000 });
  const { dates, times, distinct, tiles } = await p.evaluate(() => {
    const { samples, ...rest } = window.replayFrames;
    return { ...rest, distinct: new Set(samples).size };
  });
  assert.ok(
    times.length >= 5 && distinct >= 3,
    "Expected changing live globe frames",
  );
  assert.ok(
    dates.at(-1) < dates[0] && dates.every((d, i) => !i || d <= dates[i - 1]),
  );
  const rate = ((times.length - 1) * 1000) / (times.at(-1) - times[0]);
  console.log(
    "Replay",
    id,
    times.length,
    "globe frames",
    rate.toFixed(2),
    "Hz",
    tiles,
    "terrain previews",
  );
  assert.ok(rate <= 4.25);
  if (local) assert.ok(tiles > 0);
}
try {
  assert.equal(
    (await fetch(url, { headers: { Origin: "https://example.com" } })).status,
    403,
  );
  await post("", { report: {} }, 400);
  await p.goto(base);
  await p.waitForSelector('[data-ready="1"]');
  await p.click("#layers");
  await p.click("#map3");
  await p.click("#layers");
  await p.click("#cutaway");
  await p.click("#widenCut");
  await p.click("#followCut");
  await p.fill("#wallOpacity", "0.61");
  await p.click("#wand");
  await p.mouse.move(640, 400);
  await p.mouse.down();
  await p.mouse.move(800, 520, { steps: 6 });
  await p.mouse.up();
  await p.waitForSelector("#posted", { timeout: 5000 });
  const r = await get("1/report");
  assert.equal(r.model, "8.0.0");
  assert.equal(r.frame.complete, true);
  assert.equal(r.layerName, "Crust thickness");
  assert.ok(Math.abs(r.display.opening - 64.73561) < 0.0001);
  assert.equal(r.display.cutFrame.length, 2);
  assert.equal(r.display.followPlanet, false);
  assert.equal(r.world.schema_version, 3);
  assert.ok(
    r.samples.some((s) => s.mesh === "plate" && Number.isFinite(s.plate)),
  );
  assert.ok(r.cleanImage.length > 2000 && r.image !== r.cleanImage);
  assert.equal((await post("", { report: r })).id, 1);
  await p.fill("#report textarea", "Compare this shape with the next seed");
  await p.click("#obsSend");
  await p.waitForFunction(
    () => document.querySelector("#report textarea").value === "",
  );
  await p.click("#posted");
  await p
    .locator("#obsThread")
    .getByText("Compare this shape with the next seed", { exact: true })
    .waitFor();
  await post("1", { author: "Codex", body: "Looking for repeated geometry." });
  await p
    .getByText("Looking for repeated geometry.", { exact: true })
    .waitFor();
  await post("", {
    report: {
      ...r,
      world: { ...r.world, master_seed: "other" },
      stageKey: "other",
      notes: "Another example",
    },
  });
  await p.waitForSelector('[data-choose="2"]');
  await p.check('[data-choose="1"]');
  await p.check('[data-choose="2"]');
  await p.click("#obsGroup");
  await p.fill("#obsName", "Mesh boundaries");
  await p.fill("#obsHypothesis", "Compare stages");
  await p.click("#obsCreate button");
  await p.waitForSelector("#obsMembers");
  await p.screenshot({ path: "artifacts/obs-group.png" });
  assert.deepEqual((await get("3")).members, [1, 2]);
  await p.fill("#obsBody", "Collect more examples.");
  await p.click("#obsReply button.primary");
  await p.getByText("Collect more examples.", { exact: true }).waitFor();
  await post("3", { members: [1, 3] }, 400);
  assert.deepEqual((await get("3")).members, [1, 2]);
  await post("3", { status: "Resolved" }, 400);
  await post("3", {
    author: "Codex",
    review: true,
    revision: "test-build",
    body: "Review both coastlines",
  });
  for (const id of ["1", "2"]) assert.equal((await get(id)).status, "Verify");
  await post("1", { author: "Codex", status: "Resolved" }, 400);
  await p.click('#obsItems [data-show="1"]');
  await p.waitForSelector("#obsLink");
  await p.click("#obsResolve");
  await p.waitForFunction(
    () => document.querySelector("#obsResolve")?.textContent === "Reopen",
  );
  await post("2", { status: "Resolved" });
  await post("3", { status: "Resolved" });
  await post("1", { status: "Regression" });
  assert.equal((await get("3")).status, "Reopened");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.screenshot({ path: "artifacts/obs-mobile.png" });
  assert.ok(
    await p.evaluate(
      () => document.querySelector("header").scrollWidth <= innerWidth,
    ),
  );
  await p.setViewportSize({ width: 1280, height: 820 });
  await replayWithUpdates(1);
  const result = await p.getAttribute("#comparison", "data-result");
  console.log(result);
  assert.match(result, /Stage key matched/);
  assert.equal(await p.isChecked("#followCut"), false);
  assert.match(result, /0\.00% of pixels/);
  assert.equal(await p.inputValue("#wallOpacity"), "0.61");
  assert.ok(await p.isChecked("#map3"));
  await p.screenshot({ path: "artifacts/obs-replay.png" });
  await p.selectOption("#comparison select", "Difference");
  await p.waitForSelector("#diff");
  await p.getByText("Attach current", { exact: true }).click();
  await p.waitForFunction(() =>
    document.querySelector("#comparison p").innerText.includes("attached"),
  );
  assert.ok((await get("1")).events.at(-1).image);
  await p.getByText("Explore", { exact: true }).click();
  await p.click('[data-step="3"]');
  await p.waitForSelector('[data-ready="3"]', { timeout: 150000 });
  await p.getByRole("button", { name: "Observatory", exact: true }).click();
  await p.click('#obsItems [data-show="3"]');
  await p.click("#obsCollect");
  assert.equal(await p.inputValue("#collect"), "3");
  await p.mouse.click(650, 375);
  await p.waitForSelector("#posted");
  assert.deepEqual((await get("3")).members, [1, 2, 4]);
  await replayWithUpdates(4, true);
  assert.equal(await p.getAttribute("#viewport", "data-ready"), "3");
  console.log(await p.getAttribute("#comparison", "data-result"));
  // Synthetic 5.6 report. Remove the new timeline fields and keep the
  // old stage key and original image intact on a cross-version replay.
  const legacy = structuredClone(r);
  legacy.model = "5.6";
  legacy.world.schema_version = 2;
  legacy.stageKey = "legacy-stage";
  delete legacy.beforeYears;
  delete legacy.cursor;
  delete legacy.genesis;
  for (const key of [
    "cutFrame",
    "opening",
    "followPlanet",
    "wallOpacity",
    "windBands",
    "vectors",
    "compareCoast",
  ])
    delete legacy.display[key];
  const old = await post("", { report: legacy });
  await p.goto(base + "?replay=" + old.id);
  await p.waitForSelector("#comparison[data-ready]", { timeout: 150000 });
  assert.match(
    await p.getAttribute("#comparison", "data-result"),
    /Stage key changed/,
  );
  const saved = await get(old.id + "/report");
  assert.equal(saved.world.schema_version, 2);
  assert.equal(saved.cleanImage, legacy.cleanImage);
  // #13. Keep drawing while the solver advances and then submit a new
  // world. An annotation must retain its first rendered frame and date.
  await p.goto(base);
  await p.evaluate(async () => {
    const source = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === "/src/state/workbook.ts");
    window.live = await import(source.name);
  });
  await p.waitForFunction(
    () => window.live.app.liveHistory && window.live.full.frames.length > 3,
  );
  await p.click("#wand");
  await p.uncheck("#autoPost");
  await p.mouse.move(640, 425);
  const started = await p.evaluate(() => window.live.full.frames.at(-1).year);
  await p.mouse.down();
  const after = await p.evaluate(() => window.live.full.frames.at(-1).year);
  await p.waitForFunction(
    (y) => window.live.full.frames.at(-1).year > y,
    after,
  );
  await p.evaluate(() => {
    const seed = document.querySelector("#seed");
    seed.value = "replacement";
    document.querySelector("#applySeed").click();
  });
  await p.mouse.move(710, 450, { steps: 4 });
  await p.mouse.up();
  const [file] = await Promise.all([
    p.waitForEvent("download"),
    p.click('#report button[title^="Save"]'),
  ]);
  const live = JSON.parse(readFileSync(await file.path(), "utf8"));
  assert.equal(live.world.master_seed, "atlas");
  assert.equal(live.stageKey, r.stageKey);
  assert.equal(live.frame.complete, false);
  assert.ok(live.frame.yearMyr > 0 && live.frame.yearMyr <= after);
  assert.ok(live.frame.yearMyr < 4440);
  assert.equal(live.beforeYears, (4440 - live.frame.yearMyr) * 1e6);
  assert.ok(Math.abs(live.t - live.frame.yearMyr / 4440) < 1e-10);
  assert.ok(live.highlight.some((h) => h.location));
  console.log(
    "Frozen report",
    started,
    live.frame.yearMyr,
    after,
    live.beforeYears,
  );
  assert.deepEqual(errors, []);
} catch (e) {
  await p.screenshot({ path: "artifacts/obs-fail.png" });
  throw e;
} finally {
  await browser.close();
  await server.close();
}
const db = store(root);
assert.equal(db.detail(3).status, "Reopened");
assert.equal(db.list().length, 5);
db.close();
console.log("Observatory checks passed");
