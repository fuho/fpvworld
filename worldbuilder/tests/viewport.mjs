import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync("artifacts", { recursive: true });
const b = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const p = await b.newPage({
  viewport: { width: 1366, height: 850 },
  reducedMotion: "reduce",
});
p.setDefaultTimeout(150000);
const errors = [];
p.on("console", (m) => {
  if (m.type() === "error") {
    console.error(m.text());
    errors.push(m.text());
  }
});
p.on("pageerror", (e) => {
  console.error(e);
  errors.push(e.message);
});
const shot = async (n) => {
  await p.waitForTimeout(300);
  await p.screenshot({ path: "artifacts/ui-" + n + ".png" });
  console.log(n);
};
const seek = async (x) => {
  await p.fill("#time", String(+x.toFixed(7)));
  await p.waitForTimeout(220);
};
const click = (id) => p.click("#" + id);
// Read the actual framebuffer at a fixed cloud clock, independent of DOM labels.
async function pixels() {
  return p.evaluate(async () => {
    const { view } = window.wb;
    const { modelTime } = window.timelineApi;
    view.draw(modelTime(), 0);
    const gl = view.canvas.getContext("webgl2"),
      size = 320;
    const rgba = new Uint8Array(size * size * 4);
    gl.readPixels(
      (gl.drawingBufferWidth - size) >> 1,
      (gl.drawingBufferHeight - size) >> 1,
      size,
      size,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    );
    return Array.from(rgba.filter((_, i) => i % 4 !== 3 && (i >> 2) % 3 === 0));
  });
}
const diff = (a, b) =>
  a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
const opening = () => p.evaluate(() => window.wb.full.section.opening);
async function drag(i, d) {
  const [x, y, dx, dy] = await p.evaluate(
    ([i, d]) => {
      const { view, full } = window.wb;
      const s = full.section;
      const point = s.edges[(i + 1) % 3]
        .clone()
        .add(s.edges[(i + 2) % 3])
        .normalize()
        .multiplyScalar(0.6);
      const v = view.project(point);
      const { left, top, width, height } = view.canvas.getBoundingClientRect();
      const delta = v
        .clone()
        .sub(view.project(point.set(0, 0, 0)))
        .normalize()
        .multiplyScalar((d * Math.min(width, height)) / 300);
      return [left + v.x, top + v.y, delta.x, delta.y];
    },
    [i, d],
  );
  const prev = await opening();
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + dx, y + dy, { steps: 6 });
  await p.mouse.up();
  const after = await opening();
  assert.ok(
    Math.abs(after - Math.max(15, Math.min(165, prev + d))) < 1.2,
    "face " + i + " opened to " + after + " from " + prev + " with delta " + d,
  );
}
try {
  await p.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  await p.waitForSelector('[data-ready="1"]');
  // Use the very module instances Vite served, including any HMR query.
  await p.evaluate(async () => {
    const module = (name) =>
      import(
        performance
          .getEntriesByType("resource")
          .find((e) => new URL(e.name).pathname === name).name
      );
    window.wb = await module("/src/state/workbook.ts");
    window.timelineApi = await module("/src/timeline.ts");
  });
  await shot("home");
  const impact = await p.evaluate(() => {
    const { full } = window.wb;
    return full.strikes[0].at / (full.cooling.length - 1);
  });
  const { clock } = await import("../src/clock.ts");
  const axis = clock(4.54);
  const originCursor = (x) => axis.position(axis.age - 1e8 * x);
  await seek(originCursor(impact - 0.001));
  assert.match(await p.innerText("#impactStatus"), /^0 \/ 28 impacts/);
  const eventStats = () =>
    p.evaluate(() => {
      const { full } = window.wb;
      return [
        full.impactCount,
        full.impactHeight[full.strikes[0].point],
        full.u.shock.value,
      ];
    });
  assert.deepEqual(await eventStats(), [0, 0, 0]);
  await seek(originCursor(impact + 0.001));
  const firstHit = await eventStats();
  assert.ok(firstHit[0] === 1 && firstHit[1] < 0 && firstHit[2] > 0.9);
  await shot("strike");
  await seek(originCursor(0.96));
  assert.ok((await eventStats())[0] > 20);
  await seek(originCursor(impact + 0.001));
  assert.deepEqual(await eventStats(), firstHit);
  console.log(
    "First impact fraction and center displacement",
    impact,
    firstHit,
  );
  await seek(0.12);
  await shot("hot");
  const bare = await pixels();
  assert.match(await p.innerText("#now"), /Gyr/);
  await click("layers");
  await click("grid");
  await shot("grid");
  const grid = await pixels();
  assert.ok(diff(bare, grid) > 0.1, "graticule changes Origin");
  await click("map2");
  await click("layers");
  await shot("formation");
  assert.match(await p.innerText("#plateRate"), /Initial plates/);
  const originChange = diff(grid, await pixels());
  console.log(
    "Origin grid, field mean RGB delta",
    diff(bare, grid),
    originChange,
  );
  assert.ok(originChange > 10, "Origin plates render");
  assert.equal(await p.locator("#layer :checked").count(), 1);
  await click("layers");
  await click("map0");
  await click("grid");
  await click("layers");
  await seek(0.99999);
  await shot("before");
  const before = await pixels();
  await seek(1);
  await shot("after");
  const jump = diff(before, await pixels());
  console.log("Handoff mean RGB delta", jump);
  assert.ok(jump < 0.5);
  const first = await p.evaluate(async () => {
    const { full } = window.wb;
    const a = full.surface.getAttribute("eraB");
    return Array.from({ length: a.count }, (_, i) => [a.getZ(i), a.getX(i)]);
  });
  await seek(axis.position(axis.solid - 1e9));
  await p.waitForFunction(
    () =>
      Math.abs(
        Number(document.querySelector("#viewport").dataset.decoded) -
          1000 / 4440,
      ) < 1e-5,
  );
  const motion = await p.evaluate(async (ids) => {
    const { full } = window.wb;
    const a = full.surface.getAttribute("eraA"),
      b = full.surface.getAttribute("eraB"),
      t = full.u.timeMix.value;

    let changed = 0,
      wet = 0;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i][0] !== (t < 0.5 ? a : b).getZ(i)) changed++;
      if (ids[i][1] > 0 !== a.getX(i) * (1 - t) + b.getX(i) * t > 0) wet++;
    }
    return { changed, wet, n: ids.length };
  }, first);
  console.log("atlas first billion years", motion);
  assert.ok(motion.changed > motion.n * 0.3 && motion.wet > motion.n * 0.1);
  const ordinary = await pixels();
  await click("layers");
  await click("map8");
  await click("layers");
  await shot("ages");
  assert.ok(diff(ordinary, await pixels()) > 0.1);
  await click("layers");
  await click("map0");
  await click("layers");
  await seek(1.05);
  await shot("early");
  await seek(1.79);
  await shot("late");
  await click("layers");
  await click("map2");
  await click("layers");
  await shot("arrows");
  assert.match(await p.innerText("#plateRate"), /[1-9]\d*\.\d mm\/yr/);
  const volumes = await p.evaluate(() =>
    window.wb.full.frames.map((f) => f.budget.continental_km3),
  );
  assert.ok(volumes.length === 100 && volumes[0] > 0);
  assert.ok(volumes.every((v) => Math.abs(v / volumes[0] - 1) < 1e-10));
  const arrows = await pixels();
  await click("layers");
  await click("vectors");
  await click("layers");
  assert.ok(diff(arrows, await pixels()) > 0.05, "motion overlay");
  await click("layers");
  await click("map0");
  await click("layers");
  await seek(1.95);
  await click("cutaway");
  await shot("cut");
  assert.ok(await p.isChecked("#followCut"));
  assert.equal(await p.locator("#plane0,#plane1,#plane2").count(), 0);
  const centered = () =>
    p.evaluate(() => {
      const { full, view } = window.wb;
      return full.section.direction.dot(
        view.camera.position.clone().normalize(),
      );
    });
  assert.ok((await centered()) > 0.99999);
  for (let i = 0; i < 3; i++) {
    await drag(i, 7);
    await drag(i, -7);
  }
  assert.ok(
    await p.evaluate(async () => {
      const { full } = window.wb;
      return (
        full.interior.visible &&
        full.interior.children.length > 3 &&
        full.slabs.visible &&
        full.slabs.children[0].geometry.getAttribute("position").count > 0
      );
    }),
  );
  await drag(0, -50);
  await shot("narrow");
  const narrow = await p.evaluate(() => {
    const s = window.wb.full.section;
    return Array.from({ length: 200 }, (_, i) =>
      s.removed(window.wb.full.at(i * 43)),
    );
  });
  await drag(1, 159);
  await shot("cut2");
  assert.equal(await opening(), 165);
  assert.ok(
    await p.evaluate((before) => {
      const { full } = window.wb;
      const s = full.section;
      if (
        !full.u.wideCut.value ||
        !before.every(
          (x, i) => x !== s.removed(full.at(i * 43).reflect(s.direction)),
        )
      )
        return false;
      for (const angle of [15, 89.999, 90, 90.001, 165]) {
        s.setOpening(angle);
        window.wb.view.draw(1, 0);
        for (const [i, wall] of s.walls.children.entries()) {
          const pos = wall.geometry.getAttribute("position");
          const point = s.axes[0].clone();
          for (let k = 0; k < pos.count; k++) {
            point.fromBufferAttribute(pos, k);
            const length = point.length();
            if (
              !Number.isFinite(length) ||
              Math.abs(length - (k % 2)) > 1e-6 ||
              Math.abs(s.axes[i].dot(point)) > 1e-6 ||
              s.axes.some((axis) => axis.dot(point) * (s.wide ? -1 : 1) < -1e-6)
            )
              return false;
          }
        }
      }
      return true;
    }, narrow),
    "complementary cuts and shared radii across hemisphere",
  );
  await drag(2, -80);
  await click("resetCut");
  const orbit = async () => {
    const r = await p.locator("#canvas").boundingBox();
    await p.mouse.move(r.x + r.width * 0.73, r.y + r.height * 0.66);
    await p.mouse.down();
    await p.mouse.move(r.x + r.width * 0.61, r.y + r.height * 0.61, {
      steps: 10,
    });
    await p.mouse.up();
    await p.waitForTimeout(600);
  };
  await orbit();
  assert.ok((await centered()) < 0.99);
  await click("followCut");
  await orbit();
  assert.ok((await centered()) > 0.99999);
  await click("followCut");
  await orbit();
  await click("cutaway");
  await click("cutaway");
  assert.ok((await centered()) > 0.99999);
  await click("interior");
  await shot("inside");
  await seek(1.3);
  const mantleState = () =>
    p.evaluate(() => {
      const { full } = window.wb;
      return [
        full.conduits.map((c) => c.phase.toArray()),
        full.conduits.map((c) => c.a.toArray()),
        Array.from(full.u.thermalA.value.image.data),
      ];
    });
  const mantle = await mantleState();
  assert.ok(mantle[1].length > 0);
  assert.ok(new Set(mantle[0].map(([a]) => a)).size > 1);
  await seek(1.6);
  assert.notDeepEqual((await mantleState())[1], mantle[1]);
  assert.notDeepEqual((await mantleState())[2], mantle[2]);
  await seek(1.3);
  assert.deepEqual(await mantleState(), mantle);
  await seek(1.95);
  await click("surface");
  await p.click('[data-step="2"]');
  await p.waitForSelector('[data-ready="2"]');
  await click("layers");
  await click("wind1");
  await click("wind2");
  await click("map5");
  await shot("weather");
  const bands = () =>
    p.evaluate(async () => {
      const { full } = window.wb;
      return full.air.children.slice(0, 3).map((v) => v.visible);
    });
  assert.deepEqual(await bands(), [true, true, true]);
  await click("wind1");
  await click("map7");
  await shot("drainage");
  assert.deepEqual(await bands(), [true, false, true]);
  assert.ok(await p.locator("#wind").evaluate((e) => e.indeterminate));
  assert.equal(await p.locator("#layer :checked").count(), 1);
  await click("layers");
  const records = await p.evaluate(() => window.wb.full.recent);
  assert.ok(records.length >= 1000);
  assert.equal(records.at(-1).before_yr, 0);
  const peaks = records.filter(
    (r, i) =>
      r.ice > 0.35 &&
      r.ice > records[i - 1]?.ice &&
      r.ice >= records[i + 1]?.ice,
  );
  console.log("Ice peaks in final Myr", peaks.length);
  assert.ok(peaks.length > 1);
  await p.uncheck("#autoScale");
  for (const { before_yr, ice } of [
    peaks[0],
    peaks.at(-1),
    records.at(-1),
    peaks[0],
  ]) {
    await seek(axis.position(before_yr));
    const value = await p.evaluate(() => window.wb.full.u.ice.value);
    assert.ok(
      Math.abs(value - ice) < 0.002,
      "glacial phase at " + before_yr + " got " + value,
    );
    assert.equal(await p.getAttribute("#viewport", "data-ready"), "2");
  }
  const cooling = () => p.evaluate(() => window.wb.full.u.coolingC.value);
  const c = await cooling();
  assert.ok(c > 5.9 && c < 6.2);
  await p.fill('[id="climate.glacial_intensity"]', "0");
  await p.waitForFunction(
    () =>
      window.wb.full.u.coolingC.value === 0 &&
      document.querySelector("#viewport").dataset.ready === "2",
  );
  await seek(2 - Math.log10(1 - 0.9 * 0.79));
  assert.equal(await cooling(), 0);
  assert.equal(await p.evaluate(() => window.wb.full.u.ice.value), 0);
  await click("layers");
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("phone");
  for (const sel of ["#tools", "#popover", "#windBands", "#layer"]) {
    const rect = await p.locator(sel).boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= 390, sel);
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
