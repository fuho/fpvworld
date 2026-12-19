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
p.setDefaultTimeout(45000);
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
async function drag(i, d) {
  const [x, y, dx, dy] = await p.evaluate(
    async ([i, d]) => {
      const { view, full } = window.wb;
      const s = full.section;
      const point = s.edges[(i + 1) % 3]
        .clone()
        .add(s.edges[(i + 2) % 3])
        .normalize()
        .multiplyScalar(0.62);
      const v = view.project(point);
      const delta = view
        .project(point.applyAxisAngle(s.hinges[i], (d * Math.PI) / 180))
        .sub(v);
      const { left, top } = view.canvas.getBoundingClientRect();
      return [left + v.x, top + v.y, delta.x, delta.y];
    },
    [i, d],
  );
  const prev = Number(await p.inputValue("#plane" + i));
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + dx, y + dy, { steps: 5 });
  await p.mouse.up();
  const change = Number(await p.inputValue("#plane" + i)) - prev;
  assert.ok(
    Math.abs(change - d) < 1.2,
    "face " + i + " moved " + change + " expected " + d,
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
  await seek(0.12);
  await shot("hot");
  const bare = await pixels();
  assert.match(await p.innerText("#now"), /Myr/);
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
  await seek(1 - Math.log10(1 - (0.9 * 1000) / 1200));
  await p.waitForFunction(
    () =>
      Math.abs(
        Number(document.querySelector("#viewport").dataset.decoded) -
          1000 / 1200,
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
  await seek(2);
  await click("cutaway");
  await shot("cut");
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
  await p.fill("#plane0", "16");
  await p.fill("#plane1", "-18");
  await pixels();
  assert.ok(
    await p.evaluate(() => {
      const s = window.wb.full.section;
      return s.walls.children.every((wall, i) => {
        const pos = wall.geometry.getAttribute("position");
        const point = s.axes[0].clone();
        for (let k = 0; k < pos.count; k++) {
          point.fromBufferAttribute(pos, k);
          if (k % 2 === 0 && point.length() > 1e-7) return false;
          if (k % 2 === 1 && Math.abs(point.length() - 1) > 1e-6) return false;
          if (
            Math.abs(s.axes[i].dot(point)) > 1e-6 ||
            s.axes.some((n) => n.dot(point) < -1e-6)
          )
            return false;
        }
        return (
          Math.abs(
            Math.cos((s.angles.getComponent(i) * Math.PI) / 180) -
              s.rest[i].dot(s.axes[i]),
          ) < 1e-6
        );
      });
    }),
    "all planes contain the center and meet on shared radii",
  );
  await shot("cut2");
  await click("interior");
  await shot("inside");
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
  for (const [age, ice] of [
    [0.001, 0],
    [0.79, 1],
    [1, 0],
  ]) {
    await seek(2 - Math.log10(1 - 0.9 * age));
    const value = await p.evaluate(async () => window.wb.full.u.ice.value);
    assert.ok(
      Math.abs(value - ice) < 0.002,
      "glacial phase " + age + " got " + value,
    );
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
