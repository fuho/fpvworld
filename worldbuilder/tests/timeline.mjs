import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const scratchDir =
  process.env.WB_SHOT_DIR ||
  "/Users/fuho/.gemini/antigravity/brain/3ced45eb-7dec-41eb-b46b-ce5fddf16124/scratch";
mkdirSync(scratchDir, { recursive: true });

const url = process.env.WB_URL || "http://127.0.0.1:4537/";
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
  viewport: { width: 1366, height: 850 },
});
page.setDefaultTimeout(180000);
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push(String(e)));

async function seekMyr(myrSinceFormation) {
  await page.evaluate((myr) => {
    const { axis, setDate, time } = window.wbTimeline;
    const { app, view } = window.wbState;
    const c = axis();
    setDate(Math.max(0, c.age - myr * 1e6));
    time();
    app.redraw = true;
    view.draw(window.wbTimeline.modelTime(), 0);
  }, myrSinceFormation);
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

async function seekAndRead(myrSinceFormation) {
  return page.evaluate((myr) => {
    const { axis, setDate, time } = window.wbTimeline;
    const { app, view } = window.wbState;
    const c = axis();
    setDate(Math.max(0, c.age - myr * 1e6));
    time();
    app.redraw = true;
    view.draw(window.wbTimeline.modelTime(), 0);
    const canvas = document.querySelector("#viewport canvas");
    const tmp = document.createElement("canvas");
    tmp.width = 256;
    tmp.height = 160;
    const ctx = tmp.getContext("2d");
    ctx.drawImage(canvas, 0, 0, tmp.width, tmp.height);
    const g = window.wbState.full;
    return {
      pixels: Array.from(ctx.getImageData(0, 0, tmp.width, tmp.height).data),
      snap: {
        ageMyr: g.liveAgeMyr,
        melt: g.liveMelt,
        liquid: g.liveLiquid,
        core: g.liveCore,
        mobility: g.liveMobility,
        regime: g.liveRegime,
        temp: g.liveTemp,
        impactCount: g.impactCount,
        strikesTotal: g.strikes.length,
        frames: g.frames.length,
        statusHidden: document.getElementById("impactStatus").hidden,
        statusText: document.getElementById("impactStatus").textContent,
        pastEnergy: document.getElementById("pastEnergy").textContent,
        waterRes: g.history?.water_residual ?? null,
      },
    };
  }, myrSinceFormation);
}

function meanRgbDelta(a, b) {
  let sum = 0;
  const px = a.length / 4;
  for (let i = 0; i < a.length; i += 4) {
    sum +=
      (Math.abs(a[i] - b[i]) +
        Math.abs(a[i + 1] - b[i + 1]) +
        Math.abs(a[i + 2] - b[i + 2])) /
      3;
  }
  return sum / px;
}

async function snap() {
  return page.evaluate(() => {
    const g = window.wbState.full;
    return {
      ageMyr: g.liveAgeMyr,
      melt: g.liveMelt,
      liquid: g.liveLiquid,
      core: g.liveCore,
      mobility: g.liveMobility,
      regime: g.liveRegime,
      temp: g.liveTemp,
      impactCount: g.impactCount,
      strikesTotal: g.strikes.length,
      frames: g.frames.length,
      statusHidden: document.getElementById("impactStatus").hidden,
      statusText: document.getElementById("impactStatus").textContent,
      pastEnergy: document.getElementById("pastEnergy").textContent,
      waterRes: g.history?.water_residual ?? null,
    };
  });
}

try {
  await page.goto(url);
  await page.waitForSelector("#system:not([hidden])");
  await page.click("#leaveSystem");
  await page.waitForSelector("#system", { state: "hidden", timeout: 20000 });
  await page.waitForFunction(
    () =>
      document.getElementById("viewport")?.dataset.ready === "1",
    null,
    { timeout: 180000 },
  );

  // Expose live modules for assertions.
  await page.evaluate(async () => {
    const mod = (p) =>
      import(
        performance
          .getEntriesByType("resource")
          .find((e) => new URL(e.name).pathname === p)?.name || p
      );
    window.wbState = await mod("/src/state/workbook.ts");
    window.wbTimeline = await mod("/src/timeline.ts");
  });

  await page.waitForFunction(
    () =>
      window.wbState.full.frames.length >= 40 &&
      window.wbState.full.strikes.length >= 10,
  );

  const lateCount = await page.evaluate(() =>
    window.wbState.full.strikes.filter((s) => (s.time_myr ?? s.at) > 100).length,
  );
  console.log("Late strikes after 100 Myr:", lateCount);
  assert.ok(lateCount > 0, "Expected late bombardment strikes after 100 Myr");

  // 1. Early Magma Ocean (5 Myr)
  await seekMyr(5);
  const s5 = await snap();
  console.log("t=5 Myr:", s5);
  assert.ok(s5.melt > 0.4, `Expected melt > 0.4 at 5 Myr, got ${s5.melt}`);
  assert.ok(
    s5.liquid < 0.2,
    `Expected liquid < 0.2 at 5 Myr, got ${s5.liquid}`,
  );
  assert.equal(s5.regime, 0, `Expected MagmaOcean (0) at 5 Myr, got ${s5.regime}`);
  assert.match(s5.statusText, /Magma ocean/);
  await page.screenshot({ path: `${scratchDir}/v8-m2-magma-5myr.png` });

  // 2. Cooling crust & steam rainout transition (95 Myr)
  await seekMyr(95);
  const s95 = await snap();
  console.log("t=95 Myr:", s95);
  await page.screenshot({ path: `${scratchDir}/v8-m2-rainout-95myr.png` });

  // 3. Continuity across the former 100 Myr wall (99 Myr -> 101 Myr)
  const r99 = await seekAndRead(99);
  const r101 = await seekAndRead(101);
  const s99 = r99.snap;
  const s101 = r101.snap;
  const delta100 = meanRgbDelta(r99.pixels, r101.pixels);
  console.log("100 Myr seam check:", {
    dMelt: Math.abs(s101.melt - s99.melt),
    dLiquid: Math.abs(s101.liquid - s99.liquid),
    dMobility: Math.abs(s101.mobility - s99.mobility),
    meanRgbDelta: delta100,
    s99,
    s101,
  });
  assert.ok(Math.abs(s101.melt - s99.melt) < 0.15);
  assert.ok(Math.abs(s101.liquid - s99.liquid) < 0.35);
  assert.ok(Math.abs(s101.mobility - s99.mobility) < 0.15);
  assert.ok(
    delta100 > 0 && delta100 < 6.0,
    `Expected smooth non-empty 99->101 Myr transition, got RGB delta ${delta100}`,
  );

  // 4. Archean cratons / plume-lid / early plate onset (260 Myr)
  await seekMyr(260);
  const s260 = await snap();
  console.log("t=260 Myr:", s260);
  await page.screenshot({ path: `${scratchDir}/v8-m2-plume-260myr.png` });

  // 5. Present day (4540 Myr)
  await seekMyr(4540);
  const sEnd = await snap();
  console.log("t=4540 Myr:", sEnd);
  assert.equal(sEnd.melt, 0, `Expected melt=0 at present, got ${sEnd.melt}`);
  assert.ok(
    sEnd.liquid > 0.99,
    `Expected liquid > 0.99 at present, got ${sEnd.liquid}`,
  );
  assert.equal(sEnd.regime, 3, `Expected MobileLid (3) at present, got ${sEnd.regime}`);
  assert.ok(sEnd.core > 0.98, `Expected core > 0.98 at present, got ${sEnd.core}`);
  assert.ok(
    sEnd.waterRes !== null && sEnd.waterRes < 1e-9,
    `Expected water_residual < 1e-9, got ${sEnd.waterRes}`,
  );
  await page.screenshot({ path: `${scratchDir}/v8-m2-present-4540myr.png` });

  assert.deepEqual(errors, [], `Console/page errors: ${errors.join("; ")}`);
  console.log("Milestone 2 continuous timeline Playwright test PASSED!");
} finally {
  await browser.close();
}
