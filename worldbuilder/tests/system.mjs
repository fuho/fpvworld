import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

mkdirSync("artifacts", { recursive: true });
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

try {
  await page.goto(url);
  await page.waitForSelector("#system:not([hidden])");
  await page.waitForFunction(
    () => window.wbSystem?.getSummary()?.planets?.length > 0,
  );
  const summary = await page.evaluate(() => window.wbSystem.getSummary());
  assert.equal(summary.start_myr, -100);
  assert.equal(summary.end_myr, 0);
  assert.ok(summary.planets.length >= 1, "Expected formed planets");
  const selectable = summary.planets.filter((p) => p.selectable);
  assert.ok(selectable.length >= 1, "Expected at least one rocky planet");

  // 0. Default selection is the Host Star (-1), card has no redundant overview/inspect buttons,
  // and planet simulation does NOT run in the background before the user clicks Simulate!
  assert.equal(
    await page.evaluate(() => window.wbSystem.getSelected()),
    -1,
    "Expected Star (-1) selected by default",
  );
  const initialStarText = await page.innerText("#sysCard");
  assert.match(initialStarText, /HOST STAR/);
  assert.equal(await page.locator("#sysOverview").count(), 0);
  assert.equal(await page.locator("#sysPickDefault").count(), 0);
  const bgReady = await page.evaluate(
    async () =>
      document.querySelector('[data-ready="1"]') !== null ||
      !!(await import("/src/state/workbook.ts")).app.info,
  );
  assert.equal(
    bgReady,
    false,
    "Background planet solve must wait until the user picks a planet and clicks Simulate",
  );

  // 1. Frame 0 (-100 Myr) is a pure collapsing nebula with ZERO pre-formed planets/embryos.
  const count0 = await page.evaluate(() => window.wbSystem.getBodyCountAt(-100));
  const countMid = await page.evaluate(() => window.wbSystem.getBodyCountAt(-55));
  const countEnd = await page.evaluate(() => window.wbSystem.getBodyCountAt(0));
  assert.equal(count0, 0, `Expected empty collapsing nebula at -100 Myr, got ${count0}`);
  assert.ok(
    countMid >= 15,
    `Expected >=15 nucleated rubble-pile seeds at -55 Myr, got ${countMid}`,
  );
  assert.equal(
    countEnd,
    summary.planets.length,
    "Zero unselectable ghost planets at t=0",
  );

  // 2. Capture -95 Myr (collapsing nebula), -60 Myr (dust rings & rubble), -25 Myr (giant impacts & disks), and 0 Myr (cleared).
  await page.evaluate(() => {
    window.wbSystem.setPaused(true);
    window.wbSystem.seek(-95);
    window.wbSystem.setCamera(0, 14.5, 22.0, 0, 0, 0);
  });
  await page.waitForTimeout(260);
  const bufEarly = await page.locator("#system .sys-canvas").screenshot({
    path: "artifacts/v8-disk-t-95.png",
  });

  await page.evaluate(() => {
    window.wbSystem.seek(-60);
  });
  await page.waitForTimeout(260);
  await page.locator("#system .sys-canvas").screenshot({
    path: "artifacts/v8-disk-t-60.png",
  });

  await page.evaluate(() => {
    window.wbSystem.seek(-25);
  });
  await page.waitForTimeout(260);
  await page.locator("#system .sys-canvas").screenshot({
    path: "artifacts/v8-disk-t-25.png",
  });

  await page.evaluate(() => {
    window.wbSystem.seek(0);
  });
  await page.waitForTimeout(260);
  const bufFinal = await page.locator("#system .sys-canvas").screenshot({
    path: "artifacts/v8-disk-t0.png",
  });
  assert.ok(!bufEarly.equals(bufFinal), "Disk evolved visually from -95 to 0 Myr");

  // 3a. Verify unified C²-smooth log-rate deceleration across s = 16 -> 28 s (Myr/s -> kyr/s -> yr/s -> 1.0 yr/min)
  const rates = await page.evaluate(() =>
    [16, 19, 22, 24, 26, 27.5, 28, 30].map((s) => window.wbSystem.getRateAtS(s)),
  );
  for (let i = 1; i < rates.length; i++) {
    assert.ok(
      rates[i] <= rates[i - 1] + 1e-12,
      `Expected monotonic smooth deceleration at idx ${i}: ${rates.join(", ")}`,
    );
  }
  assert.ok(rates[0] > 1.0, `Expected Myr/s early rate, got ${rates[0]}`);
  assert.ok(
    Math.abs(rates[rates.length - 1] * 60 * 1e6 - 1.0) < 0.01,
    `Expected exact 1.0 yr/min at end, got ${rates[rates.length - 1] * 60 * 1e6}`,
  );

  // 3b. Test strict C⁰ continuity at the exact N-body -> Kepler handoff (joinMyr) AND at t = 0!
  const joinMyr = await page.evaluate(() => window.wbSystem.getJoinMyr());
  for (const [tBefore, tAfter, maxPos, label] of [
    [joinMyr - 1e-5, joinMyr + 1e-5, 0.005, `join(${joinMyr.toFixed(2)} Myr)`],
    [-1e-11, 1e-11, 0.002, "t=0"],
  ]) {
    await page.evaluate((t) => {
      window.wbSystem.setPaused(true);
      window.wbSystem.seek(t);
    }, tBefore);
    const sA = await page.evaluate((n) =>
      Array.from({ length: n }, (_, i) => window.wbSystem.getBodyState(i)),
      summary.planets.length,
    );
    await page.evaluate((t) => {
      window.wbSystem.seek(t);
    }, tAfter);
    const sB = await page.evaluate((n) =>
      Array.from({ length: n }, (_, i) => window.wbSystem.getBodyState(i)),
      summary.planets.length,
    );
    for (let i = 0; i < summary.planets.length; i++) {
      const a = sA[i], b = sB[i];
      assert.ok(a && b, `Missing state for planet ${i} at ${label}`);
      const dPos = Math.hypot(
        a.pos[0] - b.pos[0],
        a.pos[1] - b.pos[1],
        a.pos[2] - b.pos[2],
      );
      assert.ok(dPos < maxPos, `Planet ${summary.planets[i].label} jumped by ${dPos} at ${label}`);
      assert.ok(
        Math.abs(a.tempK - b.tempK) < (label === "t=0" ? 1e-2 : 2.0),
        `Planet ${summary.planets[i].label} tempK jumped (${a.tempK} -> ${b.tempK}) at ${label}`,
      );
      assert.ok(
        Math.abs(a.spin - b.spin) < 0.08,
        `Planet ${summary.planets[i].label} spin jumped (${a.spin} -> ${b.spin}) at ${label}`,
      );
      if (a.ringRot && b.ringRot) {
        const dRot = Math.hypot(
          a.ringRot[0] - b.ringRot[0],
          a.ringRot[1] - b.ringRot[1],
          a.ringRot[2] - b.ringRot[2],
        );
        assert.ok(dRot < 1e-4, `Planet ${summary.planets[i].label} ring jumped by ${dRot} at ${label}`);
      } else {
        assert.equal(a.ringRot, b.ringRot, `Planet ${summary.planets[i].label} ring visibility jumped at ${label}`);
      }
    }
  }

  // Also verify smooth continuous forward coasting past t = 0 at 1 yr/min without stopping!
  await page.evaluate(() => {
    window.wbSystem.seek(-1e-8);
    window.wbSystem.setPaused(false);
  });
  await page.waitForTimeout(1300);
  const tAfter1 = await page.evaluate(() => window.wbSystem.getTimeMyr());
  await page.waitForTimeout(600);
  const tAfter2 = await page.evaluate(() => window.wbSystem.getTimeMyr());
  const rateText = await page.evaluate(() => window.wbSystem.getRateText());
  assert.ok(tAfter1 > 0, `Expected continuous coasting past 0, got ${tAfter1}`);
  assert.ok(tAfter2 > tAfter1, `Expected clock still advancing (${tAfter1} -> ${tAfter2})`);
  assert.match(rateText, /yr\/min/, `Expected 1 yr/min rate near t=0, got ${rateText}`);

  // 4. Test selecting the Star centers & shows Star Inspector info.
  await page.evaluate(() => {
    window.wbSystem.setPaused(true);
    window.wbSystem.seek(0);
    window.wbSystem.selectStar();
  });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.wbSystem.getSelected()), -1);
  const starText = await page.innerText("#sysCard");
  assert.match(starText, /HOST STAR/);
  assert.match(starText, /Gyr/);
  await page.screenshot({ path: "artifacts/v8-star-card.png" });

  // 5. Verify EVERY surviving planet (including outer Ice/Gas giants) is selectable!
  for (const p of summary.planets) {
    await page.evaluate((idx) => window.wbSystem.select(idx, false), p.index);
    const sel = await page.evaluate(() => window.wbSystem.getSelected());
    assert.equal(sel, p.index);
    const txt = await page.innerText("#sysCard");
    assert.ok(txt.includes(`PLANET ${p.label}`), `Missing card for planet ${p.label}`);
  }

  // 6. Close-up screenshot on the most prominently ringed planet!
  const ringed = [...summary.planets]
    .filter((p) => p.ring_opacity > 0.1)
    .sort((a, b) => b.ring_opacity - a.ring_opacity)[0];
  assert.ok(ringed, "Expected at least one ringed planet");
  await page.evaluate((idx) => {
    window.wbSystem.setPaused(true);
    window.wbSystem.seek(0);
    window.wbSystem.select(idx, false);
    window.wbSystem.focusSelectedClose();
  }, ringed.index);
  await page.waitForTimeout(350);
  await page.screenshot({ path: "artifacts/v8-disk-ring-closeup.png" });

  // 6b. Test animated Scale: Not to scale <-> True 1:1 toggle!
  assert.equal(await page.getAttribute("#sysScale", "aria-pressed"), "false");
  assert.match(await page.innerText("#sysScale"), /Not to scale/);
  assert.equal(await page.evaluate(() => window.wbSystem.getScaleBlend()), 0);
  const visState = await page.evaluate(
    (idx) => window.wbSystem.getBodyState(idx),
    ringed.index,
  );
  await page.click("#sysScale");
  await page.waitForTimeout(350);
  const midBlend = await page.evaluate(() => window.wbSystem.getScaleBlend());
  assert.ok(
    midBlend > 0.01 && midBlend < 0.99,
    `Expected smooth mid-transition scaleBlend in (0, 1), got ${midBlend}`,
  );
  await page.waitForTimeout(1400);
  assert.equal(await page.getAttribute("#sysScale", "aria-pressed"), "true");
  assert.match(await page.innerText("#sysScale"), /True 1:1/);
  assert.equal(await page.evaluate(() => window.wbSystem.getScaleBlend()), 1);
  const trueState = await page.evaluate(
    (idx) => window.wbSystem.getBodyState(idx),
    ringed.index,
  );
  assert.ok(
    trueState.radius < visState.radius / 100,
    `Expected true 1:1 radius (${trueState.radius}) << visual radius (${visState.radius})`,
  );
  const expectedA = 2.8 * ringed.semi_major_au;
  const actualOrbit = Math.hypot(
    trueState.pos[0],
    trueState.pos[1],
    trueState.pos[2],
  );
  const minR = expectedA * (1 - ringed.eccentricity) - 0.05;
  const maxR = expectedA * (1 + ringed.eccentricity) + 0.05;
  assert.ok(
    actualOrbit >= minR && actualOrbit <= maxR,
    `Expected linear 1:1 orbit in [${minR.toFixed(2)}, ${maxR.toFixed(2)}], got ${actualOrbit.toFixed(2)}`,
  );
  await page.evaluate(() => {
    window.wbSystem.selectStar();
    window.wbSystem.setCamera(0, 26.0, 42.0, 0, 0, 0);
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "artifacts/v8-disk-true-scale.png" });
  await page.evaluate((idx) => {
    window.wbSystem.select(idx, false);
    window.wbSystem.focusSelectedClose();
  }, ringed.index);
  await page.waitForTimeout(300);
  await page.screenshot({ path: "artifacts/v8-disk-true-scale-closeup.png" });
  await page.evaluate(() => window.wbSystem.setTrueScale(false, true, true));
  assert.equal(await page.getAttribute("#sysScale", "aria-pressed"), "false");

  // 7. Select default rocky planet and simulate it into planet-centric globe view.
  const chosen = summary.planets[summary.default_planet];
  await page.evaluate((idx) => window.wbSystem.select(idx, false), chosen.index);
  await page.click("#sysSimulate");
  await page.waitForSelector("#system", { state: "hidden", timeout: 10000 });
  await page.waitForSelector('[data-ready="1"]');
  const info = await page.evaluate(async () => {
    const entry = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === "/src/state/workbook.ts");
    const mod = await import(entry?.name || "/src/state/workbook.ts");
    return mod.app?.info ?? null;
  });
  assert.ok(info, "Expected app.info to be populated after simulating planet");
  assert.equal(info.active_planet?.index, chosen.index);
  await page.waitForTimeout(400);
  await page.screenshot({ path: "artifacts/v8-planet-globe.png" });

  assert.deepEqual(errors, []);
  console.log(
    `system.mjs passed: ${count0} rubble seeds -> ${summary.planets.length} planets (${selectable.length} rocky, ringed=${ringed.label}), rate=${rateText}`,
  );
} finally {
  await browser.close();
}
