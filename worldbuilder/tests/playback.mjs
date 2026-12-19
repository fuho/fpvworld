import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
// The compositor's presentation timestamp is independent of requestAnimationFrame.
// Record only the display event, not all the per-draw trace data.
async function presentation(page, name, action) {
  const c = await browser.newBrowserCDPSession();
  const frames = [];
  c.on("Tracing.dataCollected", ({ value }) => {
    for (const ev of value)
      if (ev.name === "Display::FrameDisplayed" && ev.ph === "I")
        frames.push(ev.ts);
  });
  const done = new Promise((resolve) =>
    c.once("Tracing.tracingComplete", resolve),
  );
  await c.send("Tracing.start", {
    categories: "benchmark,viz,disabled-by-default-display.framedisplayed",
  });
  try {
    await page.evaluate(() => {
      window.cadence = [];
      const tick = (t) => {
        window.cadence.push(t);
        window.countFrame = requestAnimationFrame(tick);
      };
      tick(performance.now());
    });
    await action();
    const fps = await page.evaluate(() => {
      cancelAnimationFrame(window.countFrame);
      const a = window.cadence;
      return ((a.length - 1) * 1000) / (a.at(-1) - a[0]);
    });
    await c.send("Tracing.end");
    await done;
    frames.sort((a, b) => a - b);
    const intervals = frames
      .slice(1)
      .map((t, i) => (t - frames[i]) / 1000)
      .sort((a, b) => a - b);
    assert.ok(
      intervals.length >= 20,
      "Insufficient compositor presentations for " + name,
    );
    const percentiles = [50, 95, 99].map(
      (q) => intervals[Math.ceil((intervals.length * q) / 100) - 1],
    );
    console.log(
      "Compositor",
      name,
      JSON.stringify({ samples: intervals.length, fps, percentiles }),
    );
  } finally {
    await c.detach();
  }
}
async function continuous(page) {
  await page.selectOption("#speed", "8");
  await page.locator("#time").fill("0");
  await page.click("#play");
  for (let i = 0; i < 7; i++) {
    await page.waitForSelector(
      '[data-era="' + i + '"][data-ready="' + Math.max(i, 1) + '"]',
    );
    assert.equal(await page.getAttribute("#play", "aria-label"), "Pause");
    assert.ok(await page.isVisible("#timeline"));
    if (i === 3)
      assert.ok(+(await page.getAttribute("#viewport", "data-history")) >= 9);
    console.log("Handoff", i, await page.innerText("#now"));
  }
  await page.waitForSelector('#play[aria-label="Play"]');
  assert.equal(await page.inputValue("#time"), "7");
  for (let i = 6; i >= 0; i--) {
    const pos = i + 0.2;
    await page.locator("#time").fill(String(pos));
    await page.waitForSelector(
      '[data-era="' + i + '"][data-ready="' + Math.max(i, 1) + '"]',
    );
    assert.ok(Math.abs(+(await page.inputValue("#time")) - pos) < 1e-5);
    if (i === 3) {
      assert.ok(+(await page.getAttribute("#viewport", "data-history")) >= 9);
      await page.click("#play");
      await page.waitForTimeout(200);
      await page.click("#play");
      const at = await page.inputValue("#time");
      await page.waitForTimeout(200);
      assert.equal(await page.inputValue("#time"), at);
      assert.ok(+at > pos);
    }
  }
  console.log("Continuous playback, pause and reverse seeks passed");
}
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
  });
  page.setDefaultTimeout(120000);
  await page.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  await page.waitForSelector('[data-ready="1"]');
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  console.log(
    "Adapter",
    await page.evaluate(() => {
      const gl = document.querySelector("#canvas").getContext("webgl2");
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return ext
        ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
    }),
  );
  const measure = () =>
    page.evaluate(async () => {
      const click = (id) => document.getElementById(id).click();
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      window.__wbTelemetry.reset();
      click("play");
      await frame();
      const start = performance.now();
      let count = 0;
      while (performance.now() - start < 2250) {
        await frame();
        count++;
      }
      const fps = (count * 1000) / (performance.now() - start);
      click("play");
      await frame();
      const before = performance.now();
      click("water");
      const ms = performance.now() - before;
      const painted = await frame();
      click("water");
      return {
        fps,
        gpu: window.__wbTelemetry.summary(),
        toggleHandlerMs: ms,
        frameIntervalMs: performance.now() - before,
      };
    });
  for (const n of [1, 2, 3, 4, 5, 6]) {
    if (n > 1) await page.click('[data-step="' + n + '"]');
    await page.waitForSelector('[data-ready="' + n + '"]');
    if (n === 1) await page.locator("#time").fill("1");
    console.log("Step", n, await measure());
    if (n === 6) {
      await presentation(page, "water", () =>
        page.evaluate(async () => {
          for (let i = 0; i < 120; i++) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
            document.getElementById("water").click();
          }
        }),
      );
      const rect = await page.locator("#canvas").boundingBox();
      const x = rect.x + rect.width * 0.55,
        y = rect.y + rect.height * 0.5;
      await page.mouse.move(x, y);
      await presentation(page, "orbit", async () => {
        await page.mouse.down();
        for (let i = 0; i < 120; i++) {
          await page.mouse.move(
            x + 92 * Math.sin(i / 17),
            y + 46 * Math.sin(i / 12),
          );
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(r)),
          );
        }
        await page.mouse.up();
      });
      await presentation(page, "ecology", async () => {
        await page.click("#play");
        await page.waitForTimeout(2400);
        await page.click("#play");
      });
    }
  }
  await page.click('[data-step="1"]');
  await page.waitForSelector('[data-ready="1"]');
  await page.waitForTimeout(600);
  assert.equal(await page.getAttribute("#viewport", "data-history"), "100");
  await page.locator("#time").fill("1");
  await presentation(page, "tectonics", async () =>
    console.log("Returned to globe", await measure()),
  );
  await continuous(page);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
