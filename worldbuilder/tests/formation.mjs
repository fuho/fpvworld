import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu"]
      : ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  reducedMotion: "no-preference",
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(90000);
try {
  // Stall the first surface message until we have observed the loading
  // camera. Keep the actual worker and all orbital constants unchanged.
  await page.addInitScript(() => {
    const held = [];
    let hold = true;
    window.Worker = class extends Worker {
      set onmessage(receive) {
        super.onmessage = (event) => {
          if (hold && (held.length || event.data.type === "era"))
            held.push(() => receive(event));
          else receive(event);
        };
      }
    };
    window.releaseFrame = () => {
      hold = false;
      for (const send of held) send();
      held.length = 0;
    };
  });
  await page.goto(process.env.WB_URL || "http://127.0.0.1:4527/");
  await page.waitForSelector("#system:not([hidden])", { timeout: 12000 });
  assert.equal(await page.innerText("#leaveSystem"), "Skip");
  assert.ok(await page.isVisible("#cancel"));
  await page.evaluate(() => window.releaseFrame());
  await page.waitForSelector("#system", { state: "hidden", timeout: 10000 });
  console.log("First frame handed over");
  await page.click("#cancel");
  await page.waitForSelector("#retry");
  for (const [age, count] of [
    [0.02, 2],
    [0, 0],
    [0.1, 28],
  ]) {
    await page.setInputFiles("#file", {
      name: "young.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          schema_version: 3,
          master_seed: "atlas",
          overrides: { "planet.age_gyr": age },
        }),
      ),
    });
    await page.waitForFunction((age) => {
      const v = document.getElementById("viewport");
      return v.dataset.ready === "1" && +v.dataset.ageYears === age * 1e9;
    }, age);
    const result = await page.evaluate(async () => {
      const { full } = await import("/src/state/workbook.ts");
      return [full.strikes.length, full.formationFraction, full.genesis];
    });
    console.log(age, result);
    assert.deepEqual(result, [count, age * 10, age < 0.1 ? 1 : -1]);
    if (age < 0.1) {
      await page.waitForSelector("#impactStatus");
      assert.ok(
        (await page.innerText("#impactStatus")).startsWith(
          count + " / " + count + " impacts",
        ),
      );
    } else await page.waitForSelector("#impactStatus", { state: "hidden" });
    assert.ok(await page.isHidden("#system"));
  }
  assert.deepEqual(errors, []);
} finally {
  console.log(errors);
  await browser.close();
}
