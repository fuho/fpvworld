// Browser regressions for the pilot experience. Run after building frontend/dist.
// Optional arguments select groups, e.g. node tools/e2e/pilot.mjs menu courses.
import assert from 'node:assert/strict';
import { DRILL_STAGES } from '../../frontend/src/training-eval.js';
import { gateNormal, isTurnMarker, leftVector, normalizeSide } from '../../frontend/src/gate-types.js';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const root = fileURLToPath(new URL('../../frontend/', import.meta.url));
const artifacts = fileURLToPath(new URL('./artifacts/pilot/', import.meta.url));
mkdirSync(artifacts, { recursive: true });

const groups = { controls, lessons, timing, scoring, ghosts, sectors, heats, menu, radio, calibration, clearance, campaign, fleet, courses, lines, gamemode };
const selected = process.argv[2] ? process.argv.slice(2) : Object.keys(groups);
for (const name of selected) assert.ok(Object.hasOwn(groups, name), 'Unknown pilot test group ' + name);
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: process.platform === 'darwin' ? ['--enable-gpu', '--use-angle=metal'] : ['--enable-gpu'],
});
try {
  const server = await preview({ root, preview: { host: '127.0.0.1', port: 0, open: false } });
  try {
    for (const name of selected) {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
      page.setDefaultTimeout(7500);
      // Keep local USB devices out of keyboard runs. Radio groups supply their own gamepads.
      if (name !== 'radio' && name !== 'calibration') {
        await page.addInitScript(() => localStorage.setItem('fpv_input_device', 'keyboard'));
      }
      // `fleet` and `courses` exercise Advanced Mode menu-bar dropdowns (Tools / World).
      if (name === 'fleet' || name === 'courses') {
        await page.addInitScript(() => localStorage.setItem('fpvsim_ui_mode', 'advanced'));
      }
      const failures = [];
      page.on('pageerror', err => failures.push(err.message));
      page.on('console', msg => { if (msg.type() === 'error') failures.push(msg.text()); });
      const go = async (query = '') => {
        await page.goto(server.resolvedUrls.local[0] + query);
        await page.waitForFunction(() => window.fpvSim && window.fpvRenderer &&
          document.getElementById('loading')?.style.display === 'none', null, { timeout: 30000 });
        await frames(page, 4);
      };
      try {
        await groups[name](page, go);
        assert.deepEqual(failures, []);
        console.log('PASS', name);
      } catch (e) {
        console.error('FAIL', name, failures, (await page.locator('body').innerText()).slice(0, 900));
        await shot(page, name + '-failed');
        throw e;
      } finally {
        await page.close();
      }
    }
  } finally {
    await server.close();
  }
} finally {
  await browser.close();
}

async function frames(page, count = 3) {
  await page.evaluate(async n => {
    for (let i = 0; i < n; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  }, count);
}
async function press(page, key) {
  await page.keyboard.press(key);
  await frames(page);
}
async function shot(page, name) {
  await page.screenshot({ path: artifacts + name + '.jpg', quality: 87 });
}
function state(page, id = 0) {
  return page.evaluate(i => window.fpvSim.get_drone_state(i), id);
}

async function controls(page, go) {
  await go('?scene=canyon');
  await page.locator('#landing-card-overlay').waitFor();
  await press(page, 'Space');
  assert.equal((await state(page)).armed, false, 'welcome cannot arm');
  await page.locator('#lc-free').click();
  await press(page, 'Shift+Slash');
  await page.locator('#help-overlay').waitFor();
  assert.equal(await page.locator('#keymap-view:visible, [data-win="spectral-view"]:visible').count(), 0);
  await shot(page, 'help');
  await press(page, 'Escape');
  await press(page, 'e');
  await page.locator('#course-picker-panel').waitFor();
  await press(page, 'Space');
  assert.equal((await state(page)).armed, false, 'course selection cannot arm');
  await press(page, 'Escape');
  await press(page, 'k');
  await page.locator('.km-key[data-action="toggleArm"]').click();
  await press(page, 'F2');
  await page.locator('.km-key.custom[data-action="toggleArm"]').waitFor();
  await press(page, 'Escape');
  await press(page, 'Space');
  assert.equal((await state(page)).armed, false, 'old key released');
  await press(page, 'F2');
  assert.equal((await state(page)).armed, true, 'binding works without reload');
  await go('?scene=canyon');
  await press(page, 'F2');
  assert.equal((await state(page)).armed, true, 'binding survives reload');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.fpvSim.get_drone_state(0).position.z > 3);
  await press(page, 'r');
  await page.keyboard.down('w'); // auto-repeat, still physically held
  await page.keyboard.up('w');
  await press(page, 'F2');
  await page.waitForTimeout(1400);
  const reset = await state(page);
  assert.equal(reset.armed, true);
  assert.ok(reset.position.z < 0.6, 're-arm stays on the launch pad');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.fpvSim.get_drone_state(0).position.z > 3);
  await page.keyboard.up('w');
  await press(page, '2');
  await press(page, 'F2');
  await page.waitForTimeout(900);
  const other = await state(page, 1);
  assert.equal(other.armed, true);
  assert.ok(other.position.z < 0.6, 'drone selection clears throttle');
}

// Close the feedback loop using only key presses and the actual physics.
// Read the outgoing throttle so the test doesn't depend on a particular
// machine's frame rate or keyboard polling interval.
async function flyHover(page) {
  await page.evaluate(async () => {
    const sim = window.fpvSim;
    const origin = sim.get_drone_state(0).position;
    const send = sim.set_controller_input;
    let throttle = 0;
    sim.set_controller_input = function (...args) {
      throttle = args[1];
      return send.apply(sim, args);
    };
    const held = new Set();
    function key(code, down) {
      if (held.has(code) === down) return;
      if (down) held.add(code); else held.delete(code);
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code }));
    }
    const start = performance.now();
    try {
      while (performance.now() - start < 16000) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const { position: p, linear_velocity: v } = sim.get_drone_state(0);
        const climb = Math.min(1.6, 1.5 * (origin.z + 2 - p.z));
        const target = 0.404 + 0.085 * (climb - v.z);
        key('KeyW', throttle < target - 0.006);
        key('KeyS', throttle > target + 0.006);
        const roll = v.x + 0.54 * (p.x - origin.x);
        const pitch = v.y + 0.54 * (p.y - origin.y);
        key('ArrowLeft', roll > 0.17);
        key('ArrowRight', roll < -0.17);
        key('ArrowDown', pitch > 0.17);
        key('ArrowUp', pitch < -0.17);
        if (document.querySelector('.tr-result-badge')) break;
      }
    } finally {
      for (const code of held) key(code, false);
      sim.set_controller_input = send;
    }
  });
}

async function lessons(page, go) {
  await go();
  const camera = () => page.evaluate(() => window.fpvRenderer.getCameraAngle());
  const originalAngle = await camera();
  const start = (await state(page)).position;
  await page.locator('#lc-learn').click();
  await frames(page, 8);
  assert.equal((await state(page)).flight_mode, 'angle');
  assert.equal(await camera(), 10);
  await page.waitForTimeout(5400);
  assert.equal(await page.locator('#tr-meter-label').innerText(), '0.0 / 5.0 s');
  assert.equal(await page.locator('#tr-time').innerText(), '60 s');
  await shot(page, 'takeoff');
  await press(page, 'Space');
  await press(page, 'p');
  await assertFrozen(page, '#tr-time');
  await press(page, 'p');
  await press(page, 'r');
  assert.equal((await state(page)).armed, false);
  await press(page, 'Space');
  await flyHover(page);
  await page.locator('.tr-pass').waitFor();
  await shot(page, 'hover-pass');
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.fpvsim_training_hover_hold_1).bestMs >= 5000));

  // Exercise the remaining scoring paths with controlled telemetry. Keep
  // arming, camera changes, session transitions and all clocks live.
  await page.evaluate(() => {
    const sim = window.fpvSim;
    const read = sim.get_drone_state.bind(sim);
    sim.get_drone_state = id => {
      const current = read(id);
      if (id !== 0 || !current.armed || !window.testPose) return current;
      return { ...current, ...window.testPose, on_ground: false };
    };
  });
  const inject = async data => {
    await page.evaluate(pose => { window.testPose = pose; }, data);
    await frames(page);
  };
  for (const stage of DRILL_STAGES.slice(1)) {
    await inject(null);
    await page.locator('#tr-next').click();
    await frames(page, 4);
    assert.equal(await page.locator('#tr-title').innerText(), stage.title);
    assert.equal((await state(page)).armed, false);
    await press(page, 'Space');
    assert.equal((await state(page)).armed, true);
    const position = { ...start, z: start.z + 2 };
    const { requiredGates, waypoints, requiredRotations, minSpeedMs } = stage.params;
    if (requiredGates) {
      const gates = await page.evaluate(() => window.fpvRace.gates);
      assert.ok(gates.length > 0);
      for (const gate of gates.slice(0, requiredGates)) {
        const axis = gateNormal(gate);
        for (const side of [-0.5, 0.5]) {
          const [x, y, z] = gate.center.map((value, i) => value + side * axis[i]);
          await inject({ position: { x, y, z } });
        }
      }
    } else if (waypoints) {
      for (const wp of waypoints) {
        const x = start.x + wp.x, y = start.y + wp.y;
        const z = wp.z + await page.evaluate(([x, y]) => window.fpvSim.sample_height(x, y), [x, y]);
        await inject({ position: { x, y, z } });
      }
    } else if (requiredRotations) {
      const angular_velocity = { x: 0, y: 0, z: 2 * Math.PI };
      await inject({ position: { ...position, x: start.x + 8 }, angular_velocity });
      await page.waitForTimeout(450);
      assert.equal(await page.locator('#tr-meter-label').innerText(), '0° / 720°');
      await inject({ position, angular_velocity });
      await page.waitForTimeout(700);
      await shot(page, 'spin');
    } else if (minSpeedMs) {
      await inject({ position, linear_velocity: { x: 0, y: minSpeedMs + 1, z: 0 } });
    } else {
      await inject({ position });
      await page.waitForTimeout(650);
      await press(page, 'p');
      await assertFrozen(page, '#tr-meter-label');
      await press(page, 'p');
    }
    await page.locator('.tr-pass').waitFor({ timeout: 18000 });
    assert.ok(await page.evaluate(id => !!localStorage.getItem('fpvsim_training_' + id), stage.id));
    console.log('  passed', stage.title);
  }
  await page.locator('#tr-quit-result').click();
  await frames(page, 7);
  assert.equal(await camera(), originalAngle);
  assert.equal((await state(page)).flight_mode, 'acro');
}

async function assertFrozen(page, selector, ms = 1300) {
  const snapshot = () => page.evaluate(selector => ({
    time: window.fpvLoopState.flightMs, label: document.querySelector(selector)?.textContent,
  }), selector);
  const initial = await snapshot();
  assert.ok(initial.label);
  await page.waitForTimeout(ms);
  assert.deepEqual(await snapshot(), initial);
}

async function timing(page, go) {
  await go('?scene=alder');
  const start = (await state(page)).position;
  await page.locator('#lc-learn').click();
  await frames(page, 10);
  const staged = (await state(page)).position;
  assert.ok(Math.hypot(staged.x - start.x, staged.y - start.y) < 0.25, 'lesson uses venue launch');
  await press(page, 'Space');
  await page.waitForTimeout(800);
  assert.equal(await page.locator('#tr-meter-label').innerText(), '0.0 / 5.0 s');
  await press(page, 'Space');
  await page.locator('.tr-fail').waitFor();
  await page.locator('#tr-quit-result').click();
  await press(page, 'r');
  const reset = (await state(page)).position;
  assert.ok(Math.hypot(reset.x - start.x, reset.y - start.y) < 0.25, 'reset uses venue launch');
  await page.evaluate(() => window.fpvFreestyle.start());
  const hud = page.locator('#freestyle-hud');
  await page.waitForTimeout(1300);
  assert.match(await hud.innerText(), /Arm to start.*120s/i);
  await press(page, 'Space');
  await page.waitForFunction(() => /119s/.test(document.querySelector('#freestyle-hud').textContent));
  await press(page, 'p');
  await shot(page, 'paused');
  await assertFrozen(page, '#freestyle-hud', 10000);
  await press(page, 'p');
  await page.waitForFunction(() => /118s/.test(document.querySelector('#freestyle-hud').textContent));
}

async function startCountdown(page) {
  await page.locator('#race-countdown').waitFor();
  await press(page, 'Space');
  assert.equal((await state(page)).armed, true, 'arm at the start line');
  await page.locator('#race-countdown').waitFor({ state: 'hidden' });
}

async function racePoses(page) {
  // Isolate gate crossings from vehicle dynamics, without stubbing the armed
  // state, the simulator clock, any score functions or the ghost controller.
  await page.evaluate(() => {
    const sim = window.fpvSim;
    const read = sim.get_drone_state.bind(sim);
    sim.get_drone_state = id => {
      const current = read(id);
      if (id !== 0 || !current.armed || !window.testPosition) return current;
      return { ...current, position: window.testPosition, on_ground: false };
    };
  });
}
async function positionAt(page, x, y, z) {
  await page.evaluate(p => { window.testPosition = p; }, { x, y, z });
  await frames(page, 4);
}
async function crossGate(page, gate) {
  const axis = gateNormal(gate);
  // A turn marker is rounded with the flag on the specified side.
  const offset = isTurnMarker(gate) ? (normalizeSide(gate.side) === 'left' ? -2 : 2) : 0;
  const left = leftVector(gate.yaw_rad);
  for (const side of [-0.5, 0.5]) {
    await positionAt(page, ...gate.center.map((value, i) => value + offset * left[i] + side * axis[i]));
  }
}

async function scoring(page, go) {
  await go('?scene=canyon');
  await page.locator('#lc-free').click();
  await racePoses(page);
  await page.evaluate(() => window.fpvArmRace('Audit', [[0, 0, 3], [8, 3, 3], [0, 6, 3]]
    .map(center => ({ center, yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 })),
  { mode: 'time_trial', laps: 1, ruleset: '+5s', category: 'beginner' },
  { gold: 3000, silver: 9000, bronze: 15000 }));
  await frames(page, 8);
  await shot(page, 'audit-staging');
  await startCountdown(page);
  await positionAt(page, 0, -1, 3);
  await positionAt(page, 0, 1, 3);
  assert.equal(await page.evaluate(() => window.fpvRace.running), true);
  await press(page, 'p');
  const current = () => page.evaluate(() => window.fpvRace.currentLapMs(window.fpvLoopState.flightMs));
  const paused = await current();
  await page.waitForTimeout(1200);
  assert.equal(await current(), paused);
  await press(page, 'p');
  await positionAt(page, 0, 7, 3);
  const finish = page.locator('#finish-screen');
  await finish.waitFor();
  await shot(page, 'audit-finish');
  const result = await finish.innerText();
  const saved = () => page.evaluate(() => {
    const entry = Object.values(JSON.parse(localStorage.fpvsim_leaderboard_v1).entries)[0][0];
    const best = JSON.parse(localStorage['fpvsim_best_lap_Audit_' + entry.droneName]);
    const profile = JSON.parse(localStorage.fpvsim_player_profile_v1).records.Audit;
    return { entry, best, profile };
  });
  const { entry, best, profile } = await saved();
  assert.equal(entry.timePenaltyMs, 5000);
  assert.equal(entry.lapMs, entry.rawMs + 5000);
  assert.equal(entry.missedGates, 1);
  assert.equal(profile.bestMs, entry.lapMs);
  assert.equal(profile.medal, 'silver');
  assert.equal(best.bestLapMs, entry.lapMs);
  assert.equal(entry.ghost, undefined);
  assert.match(result, /Silver/i);
  assert.ok(result.includes(entry.droneName));
  assert.ok(result.includes((entry.lapMs / 1000).toFixed(3)));
  const flight = () => page.evaluate(() => window.fpvLoopState.flightMs);
  const stopped = await flight();
  await press(page, 'Tab');
  assert.equal(await finish.isVisible(), true);
  assert.equal(await flight(), stopped);
  await press(page, 'r');
  assert.equal((await state(page)).armed, false);
  assert.equal(await finish.isVisible(), false);
  assert.equal(await page.locator('#race-countdown').isVisible(), true);
  console.log('  persisted', entry.rawMs, '+', entry.timePenaltyMs, '=', entry.lapMs, profile.medal);
  await go('?scene=canyon');
  assert.deepEqual(await saved(), { entry, best, profile });
}

async function ghosts(page, go) {
  await go();
  await page.locator('#lc-free').click();
  await racePoses(page);
  await press(page, 'e');
  const start = page.locator('.cp-challenge-start[data-id="shoreline-sprint"]');
  await start.click();
  await frames(page, 6);
  const gateList = () => page.evaluate(() => window.fpvRace.gates);
  const gates = await gateList();
  const staged = (await state(page)).position;
  await shot(page, 'shoreline-staging');
  assert.match(await page.locator('#race-countdown').innerText(), /Space/);
  assert.equal(await page.locator('#race-progress').isVisible(), false);
  await startCountdown(page);
  for (const gate of gates) {
    await crossGate(page, gate);
    await page.waitForTimeout(250);
  }
  await page.locator('#finish-screen').waitFor();
  const row = await page.evaluate(() => Object.values(JSON.parse(localStorage.fpvsim_leaderboard_v1).entries)[0][0]);
  assert.equal(row.courseName, 'Shoreline Sprint');
  assert.equal(row.ghost[0].t, 0);
  assert.equal(Math.round(row.ghost.at(-1).t * 1000), row.rawMs, 'ghost includes both gate crossings');
  for (const [i, gate] of gates.entries()) {
    const ms = i ? row.splits[i - 1] : 0;
    const pose = row.ghost.find(s => Math.round(s.t * 1000) === ms);
    assert.ok(pose, 'recorded gate ' + (i + 1));
    const { x, y, z } = pose.position;
    const distance = gateNormal(gate).reduce((d, n, j) => d + n * ([x, y, z][j] - gate.center[j]), 0);
    assert.ok(Math.abs(distance) < 0.0001, 'ghost is on gate plane at split ' + i);
  }
  await go();
  await racePoses(page);
  await press(page, 'e');
  await page.locator('.cp-race-ghost[data-id="shoreline-sprint"]').click();
  await frames(page, 6);
  const playing = () => page.evaluate(() => window.fpvGhost.playing);
  const checkStaged = async () => {
    assert.equal(await playing(), false, 'no ghost on the pad');
    const current = await state(page);
    assert.equal(current.armed, false);
    assert.ok(Math.hypot(current.position.x - staged.x, current.position.y - staged.y) < 0.25);
    assert.deepEqual(await gateList(), gates);
  };
  await checkStaged();
  for (const reset of ['r', 'Backspace']) {
    await page.evaluate(() => { window.testPosition = null; });
    await startCountdown(page);
    assert.equal(await playing(), false, 'ghost waits through countdown');
    await crossGate(page, gates[0]);
    assert.equal(await playing(), true);
    assert.equal(await page.evaluate(() => window.fpvGhost.playStartMs - window.fpvRace.lapStartMs), 0);
    await press(page, 'p');
    await assertFrozen(page, '#race-progress', 1400);
    await press(page, 'p');
    await press(page, reset);
    await checkStaged();
  }
  await page.evaluate(() => window.fpvLeaveRace());
  assert.equal(await playing(), false);
}

async function heats(page, go) {
  await go('?scene=island&flight=free');
  await racePoses(page);
  const gates = await page.evaluate(() => {
    const { gates } = window.fpvRace;
    window.fpvArmRace('Home heat', gates, { mode: 'n_laps', laps: 3, ruleset: 'strict' });
    return gates;
  });
  assert.equal(await page.evaluate(() => window.fpvRace.separateStart), true);
  await startCountdown(page);
  for (let lap = 0; lap < 3; lap++) {
    for (const gate of gates) await crossGate(page, gate);
    assert.equal(await page.evaluate(() => window.fpvRace.lapCount), lap + 1);
    await page.waitForTimeout(300);
  }
  await page.locator('#finish-screen').waitFor();
  assert.equal(await page.locator('#practice-sector').count(), 0, 'a whole heat has no single-lap target');
  const row = await page.evaluate(() => Object.values(JSON.parse(localStorage.fpvsim_leaderboard_v1).entries)[0][0]);
  assert.equal(row.mode, 'n_laps-3');
  assert.equal(Math.round(row.ghost.at(-1).t * 1000), row.rawMs, 'heat ghost excludes transit');
  assert.equal(row.ghost.filter((pose, i, all) => i && pose.t === all[i - 1].t).length, 2);
  await page.evaluate(() => { window.testPosition = null; });
  await press(page, 'r');
  assert.equal(await page.evaluate(() => window.fpvRace.separateStart), true, 'retry keeps the original course rules');
  await startCountdown(page);
  await crossGate(page, gates[0]);
  assert.equal(await page.evaluate(() => window.fpvGhost.playing), true);
  await page.evaluate(() => window.fpvOnGateCollisionModeChange());
  assert.equal(await page.evaluate(() => window.fpvRace.running), true, 'updating gate materials keeps the running lap');
  for (const gate of gates.slice(1)) await crossGate(page, gate);
  assert.equal(await page.evaluate(() => window.fpvGhost.playing), false, 'heat ghost waits between laps');
  await page.waitForTimeout(450);
  await crossGate(page, gates[0]);
  assert.equal(await page.evaluate(() => window.fpvGhost.playing), true);
  assert.equal(await page.evaluate(() => window.fpvRace.lapStartMs - window.fpvGhost.playStartMs - window.fpvRace.rawTotalMs), 0);
}

async function sectors(page, go) {
  await go('?scene=island&flight=race&challenge=shoreline-sprint');
  await racePoses(page);
  const gates = await page.evaluate(() => window.fpvRace.gates);
  const stored = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
    .filter(([key]) => /^fpvsim_(leaderboard|best_lap|player_profile|campaign)/.test(key))));
  const clearPose = () => page.evaluate(() => { window.testPosition = null; });
  const held = async () => {
    const clock = () => page.evaluate(() => window.fpvLoopState.flightMs);
    const time = await clock();
    const before = (await state(page)).position;
    await frames(page, 8);
    assert.deepEqual((await state(page)).position, before);
    assert.equal(await clock(), time);
    assert.equal(await page.evaluate(() => window.fpvGhost.playing), false);
  };
  const launch = async () => {
    await press(page, 'Space');
    assert.equal((await state(page)).armed, true);
    await held();
    await page.keyboard.down('w');
    await page.waitForFunction(() => /to start/.test(document.querySelector('.sector-hud')?.innerText));
    await page.keyboard.up('w');
  };
  for (const delay of [380, 1250]) {
    await startCountdown(page);
    for (const [i, gate] of gates.entries()) {
      if (i === 2) await page.waitForTimeout(delay);
      await crossGate(page, gate);
    }
    await page.locator('#practice-sector').waitFor();
    await clearPose();
    assert.match(await page.locator('#practice-sector').innerText(), /G2 → G3/);
    if (delay === 380) {
      assert.match(await page.locator('.sector-picker').innerText(), /Longest sector/);
      await press(page, 'r');
    }
  }
  assert.match(await page.locator('.sector-picker').innerText(), /Most time lost/);
  const records = await stored();
  assert.ok(records.fpvsim_leaderboard_v1);
  await shot(page, 'sector-summary');
  for (const [width, height] of [[390,844],[844,390],[320,550],[1366,768]]) {
    await page.setViewportSize({ width, height });
    await page.locator('#sector-0').click();
    assert.match(await page.locator('#practice-sector').innerText(), /G1 → G2/);
    await page.locator('#sector-1').click();
    await page.locator('#practice-sector').scrollIntoViewIfNeeded();
    const card = page.locator('.sector-summary');
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (width === 390) await shot(page, 'sector-mobile');
  }
  await page.locator('#practice-sector').click();
  await frames(page);
  await held();
  await shot(page, 'sector-start');
  const launchHeight = (await state(page)).position.z;
  await launch();
  // Exercise an actual WASM release with no position overrides or stick
  // corrections. The first W press stops at the quad's own launch setting.
  const start = await page.evaluate(() => window.fpvLoopState.flightMs);
  await page.waitForFunction(t => window.fpvLoopState.flightMs >= t + 550, start);
  assert.ok(Math.abs((await state(page)).position.z - launchHeight) < 0.6, 'air start holds altitude');
  await crossGate(page, gates[1]);
  assert.equal(await page.evaluate(() => window.fpvGhost.playing), true);
  assert.equal(await page.evaluate(() => window.fpvRace.running), false, 'full lap tracker bypassed');
  await press(page, 'p');
  await shot(page, 'sector-flying');
  await press(page, 'p');
  await crossGate(page, gates[2]);
  await page.locator('#sector-retry').waitFor();
  await clearPose();
  await held();
  await shot(page, 'sector-result');
  assert.match(await page.locator('.sector-stats').innerText(), /Clean streak\s+1/);
  assert.deepEqual(await stored(), records);
  await press(page, 'r');
  await held();
  await launch();
  await press(page, 'Space');
  await page.locator('#sector-next').waitFor();
  assert.match(await page.locator('.sector-result').innerText(), /Disarmed/);
  await page.locator('#sector-next').click();
  await frames(page);
  await held();
  assert.match(await page.locator('.sector-hud').innerText(), /G3 → G4/);
  await press(page, 'Escape');
  await page.locator('#lc-resume').click();
  await held();
  await press(page, 'Backspace');
  await page.locator('#race-countdown').waitFor();
  assert.equal(await page.locator('.sector-hud').count(), 0);
  assert.equal(await page.evaluate(() => window.fpvRace.practiceReason), null);
  assert.deepEqual(await stored(), records);
  await startCountdown(page);
  await crossGate(page, gates[0]);
  assert.equal(await page.evaluate(() => window.fpvGhost.playing), true, 'full PB ghost restored');
}

async function menu(page, go) {
  await go();
  const menuRoot = page.locator('#landing-card-overlay');
  const preview = page.locator('#fm-preview');
  await page.waitForFunction(() => document.getElementById('fm-preview')?.width > 350);
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  await frames(page, 8);
  await shot(page, 'fly-menu');
  assert.equal(await page.locator('.fm-site[aria-pressed=true]').getAttribute('data-site'), 'island');
  await page.locator('#fm-next').click();
  await frames(page, 3);
  assert.match(await page.locator('#fm-craft-name').innerText(), /CineLog/i);
  await preview.focus();
  await press(page, 'ArrowRight');
  await shot(page, 'fly-cine');
  await page.locator('[data-site=bando]').click();
  await page.locator('#lc-controls').click();
  assert.ok(await page.locator('#fm-controls-panel').isVisible());
  await press(page, 'Escape');
  assert.ok(await menuRoot.isVisible());
  await page.setViewportSize({ width: 980, height: 556 });
  await frames(page, 6);
  assert.ok(await menuRoot.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1));
  await shot(page, 'fly-short');
  await page.setViewportSize({ width: 390, height: 844 });
  await frames(page, 5);
  assert.ok(await menuRoot.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator('#lc-free').click();
  await page.waitForURL(/scene=bando/);
  await page.waitForFunction(() => window.fpvSim && window.fpvActiveDrone && document.querySelector('#loading')?.style.display === 'none');
  await frames(page, 12);
  assert.match(await page.evaluate(() => window.fpvActiveDrone().name), /CineLog/i);
  assert.equal(await menuRoot.count(), 0, 'venue change opens the chosen flight mode');
  await press(page, 'Space');
  assert.equal((await state(page, 1)).armed, true);
  await press(page, 'Escape');
  await menuRoot.waitFor();
  const frozen = await state(page, 1);
  const clock = () => page.evaluate(() => window.fpvLoopState.flightMs);
  const tick = await clock();
  await page.locator('#fm-next').click();
  await page.locator('[data-site=alder]').click();
  await page.waitForTimeout(500);
  assert.deepEqual(await state(page, 1), frozen);
  assert.equal(await clock(), tick);
  await page.locator('#lc-resume').click();
  await frames(page, 8);
  assert.ok((await clock()) > tick, 'flight continues after Resume');
  assert.match(page.url(), /scene=bando/);
  assert.match(await page.evaluate(() => window.fpvActiveDrone().name), /CineLog/i);
  assert.equal((await state(page, 1)).armed, true);
  await page.locator('#gm-menu-btn').click();
  await page.locator('#lc-freestyle').click();
  await frames(page, 8);
  assert.match(await page.locator('#freestyle-hud').innerText(), /Arm to start/);
  await press(page, 'Escape');
  await page.locator('#lc-race').click();
  await page.locator('#course-picker-panel').waitFor();
  assert.equal(await page.evaluate(() => window.fpvFreestyle.isActive()), false);
  await press(page, 'Escape');
  assert.equal(await menuRoot.count(), 0, 'Escape closes only the picker');

  // Change to a second quad and launch a guided lesson on the same frame.
  const angles = () => page.evaluate(() => Array.from(window.fpvRenderer.droneMeshes,
    ([, mesh]) => mesh.userData.targetCameraAngle));
  const baseline = await angles();
  await press(page, 'Escape');
  await page.locator('#fm-next').click();
  await page.locator('#lc-learn').click();
  await frames(page);
  assert.deepEqual(await angles(), baseline.with(2, 10));
  await press(page, '1');
  assert.deepEqual(await angles(), baseline.with(0, 10), 'new lesson follows the selected quad');
  await press(page, 'Escape');
  await page.locator('#lc-free').click();
  await frames(page);
  assert.deepEqual(await angles(), baseline, 'every quad recovers its own tilt');
}

async function radio(page, go) {
  await page.addInitScript(() => {
    const device = {
      connected: true, index: 0, timestamp: 1,
      id: 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)',
      axes: [0, 0, 0.6, 0, -1, 1, -1, 0],
      buttons: Array.from({ length: 10 }, () => ({ pressed: false })),
    };
    window.testRadio = device;
    Object.defineProperty(navigator, 'getGamepads', { value: () => [device] });
  });
  await go('?scene=canyon');
  await page.locator('#lc-controls').click();
  await page.locator('#fm-calibrate').click();
  await page.locator('#calibration-wizard').waitFor();
  const axis = async (index, value) => {
    await page.evaluate(([i, v]) => { window.testRadio.axes[i] = v; }, [index, value]);
    await frames(page, 4);
  };
  await axis(2, -1);
  await axis(2, 0.8);
  await page.locator('.cal-next:enabled').waitFor();
  await page.locator('.cal-next').click();
  assert.equal(await page.locator('.cal-prog').innerText(), '2 / 5');
  await axis(4, 1);
  assert.equal(await page.evaluate(() => localStorage.getItem('controller_mapping_' + window.testRadio.id)), null);
  await press(page, 'Escape');
  assert.ok(await page.locator('#fm-controls-panel').isVisible());
  await press(page, 'Escape');
  await page.locator('#lc-learn').click();
  await frames(page, 6);
  const initial = await state(page);
  assert.equal(initial.armed, false, 'no held arm edge from menu');
  assert.equal(initial.flight_mode, 'acro', 'guide leaves radio switch in control');
  await axis(4, -1);
  assert.equal((await state(page)).armed, false, 'radio refuses to arm at high throttle');
  await page.locator('text=Lower throttle to zero, then arm again').first().waitFor();
  await axis(2, -1);
  await axis(4, 1);
  assert.equal((await state(page)).armed, true, 'low throttle + fresh switch edge arms');
  await page.evaluate(() => { window.testRadio.connected = false; });
  await frames(page, 4);
  const stopped = await state(page);
  assert.ok(await page.evaluate(() => window.fpvLoopState.paused));
  await page.evaluate(() => { window.testRadio.connected = true; });
  await frames(page, 5);
  assert.deepEqual(await state(page), stopped, 'resume is explicit after a lost radio');
  await press(page, 'p');
  assert.equal((await state(page)).armed, true);
}

async function clearance(page, go) {
  await page.addInitScript(() => localStorage.setItem('fpv_tutorial_seen', '1'));
  await go('?scene=bando');
  const lens = () => page.evaluate(() => {
    const cam = window.fpvRenderer.activeCamera;
    const pos = cam.getWorldPosition(cam.position.clone());
    const top = [-1, 1].flatMap(x => [-1, 1].map(y => pos.clone().set(x, y, -1).unproject(cam).y));
    return { lens: pos.y, nearTop: Math.max(...top) };
  });
  // Wait for the contact solver to settle after asynchronous scene loading.
  await page.waitForFunction(() => {
    const s = window.fpvSim.get_drone_state(0);
    return s.on_ground && Math.abs(s.position.z - window.fpvSim.get_launch_pad().top_m - 0.01643) < 0.001;
  });
  const start = await state(page);
  const height = () => page.evaluate(() => window.fpvRenderer.droneMeshes.get(0).position.y);
  assert.ok(Math.abs(await height() - start.position.z) < 0.001, 'pad contact uses physics centre without a second offset');
  await shot(page, 'bando-launch');
  await press(page, 'Space');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.fpvSim.get_drone_state(0).position.z > 8.95);
  await frames(page, 24);
  const contact = await lens();
  console.log('Solid roof, altitude and camera (m)', (await state(page)).position.z, contact);
  assert.ok(contact.lens < 9 && contact.nearTop < 9, 'entire near plane is under the roof');
  await shot(page, 'bando-ceiling');
  await page.keyboard.up('w');
  await press(page, 'r');
  // Stage under the real roof opening. Flight and collisions use WASM.
  await page.evaluate(() => {
    const { x, y } = window.fpvWorldDebug.roofOpening;
    window.fpvSim.set_drone_position(0, x, y, 0.02);
  });
  await frames(page, 12);
  await press(page, 'Space');
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.fpvSim.get_drone_state(0).position.z > 11.5);
  await page.keyboard.up('w');
  const clear = await state(page);
  console.log('Roof exit (m)', clear.position);
  assert.equal(clear.crashed, false);
  await press(page, 'p');
  await shot(page, 'bando-exit');
  await go('?scene=island');
  await page.evaluate(() => {
    const sim = window.fpvSim;
    sim.set_drone_position(0, 80, 14, sim.sample_height(80, 14) + 4);
  });
  await frames(page, 3);
  const sampleGrass = () => page.evaluate(() => {
    const r = window.fpvRenderer;
    const grass = r.scene.getObjectByName('NearFieldGrass');
    const eye = r.activeCamera.getWorldPosition(r.activeCamera.position.clone());
    const sky = r.scene.getObjectByName('AtmosphericSkyDome');
    const distances = [];
    for (let i = 0; i < grass.count; i++) {
      const buf = grass.instanceMatrix.array;
      distances.push(Math.hypot(buf[16*i + 12] - eye.x, buf[16*i + 14] - eye.z));
    }
    return { count: grass.count, visible: grass.visible, distance: Math.max(...distances), sky: sky.position.distanceTo(eye) };
  });
  const low = await sampleGrass();
  console.log('Island near field', low);
  assert.ok(low.visible && low.count > 0 && low.distance < 39, 'grass follows the parented FPV camera');
  assert.ok(low.sky < 0.001, 'sky follows the parented FPV camera');
  await page.evaluate(() => window.fpvSim.set_drone_position(0, 80, 14, 130));
  await frames(page, 3);
  assert.equal((await sampleGrass()).visible, false, 'skip grass at altitude');
}

async function calibration(page, go) {
  await page.addInitScript(() => {
    window.testRadio = {
      connected: true, index: 0, timestamp: 1, id: 'Stick lab',
      axes: [0.86, 0.02, 0.01, 0, -1, 1, -1, 0],
      buttons: Array.from({ length: 8 }, () => ({ pressed: false })),
    };
    window.sparePad = { ...window.testRadio, index: 1, id: 'Other radio', connected: false };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.testRadio, window.sparePad] });
  });
  const axis = async (index, value) => {
    await page.evaluate(([i, v]) => { window.testRadio.axes[i] = v; }, [index, value]);
    await frames(page);
  };
  const button = async pressed => {
    await page.evaluate(pressed => { window.testRadio.buttons[0].pressed = pressed; }, pressed);
    await frames(page, 4);
  };
  const next = () => page.locator('.cal-next').click();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('controller_mapping_Stick lab')));
  const setup = async () => {
    await page.locator('#lc-controls').click();
    await page.locator('#fm-calibrate').click();
    await page.locator('#calibration-wizard').waitFor();
  };
  await go('?scene=canyon');
  await setup();
  // Inverted throttle with limited hardware travel.
  await axis(0, -0.81);
  await axis(0, 0.86);
  assert.match(await page.locator('#cal-status').innerText(), /Reversed/);
  await next();
  await axis(0, -0.76);
  assert.ok(await page.locator('.cal-next').isDisabled());
  assert.match(await page.locator('#cal-status').innerText(), /already controls throttle/);
  await axis(0, 0.86);
  await page.locator('.cal-again').click();
  await page.evaluate(() => {
    window.testRadio.connected = false;
    window.sparePad.connected = true;
  });
  await page.getByText('Radio disconnected', { exact: true }).waitFor();
  assert.ok(await page.locator('.cal-next').isDisabled());
  await page.evaluate(() => {
    window.testRadio.connected = true;
  });
  await page.locator('#cal-title').getByText('Yaw').waitFor();
  for (const [index, direction] of [[3, 1], [2, -1], [1, 1]]) {
    await axis(index, direction * 0.91);
    await axis(index, direction * -0.89);
    await axis(index, 0);
    if (index === 2) await shot(page, 'radio-detect');
    await next();
  }
  await axis(4, 1);
  assert.match(await page.locator('#cal-status').innerText(), /Axis 4 · Arm/);
  await next();
  await page.locator('[data-reverse=pitch]').waitFor();
  assert.ok(await page.locator('[data-reverse=pitch]').isChecked());
  assert.equal(await saved(), null, 'review is still a draft');
  await axis(0, -0.81);
  assert.ok(await page.locator('.cal-next').isDisabled(), 'idle required');
  await axis(0, 0.86);
  await axis(2, -0.62);
  await axis(3, 0.34);
  await shot(page, 'radio-review');
  await axis(2, 0);
  await axis(3, 0);
  await next();
  const mapping = await saved();
  assert.deepEqual(mapping.axes.slice(0,5).map(a => a.role), ['throttle', 'roll', 'pitch', 'yaw', 'arm']);
  assert.ok(mapping.axes[0].inverted);
  assert.equal(await page.locator('.axis-role[data-axis="0"]').inputValue(), 'throttle');
  assert.equal(await page.evaluate(() => localStorage.getItem('controller_mapping_Other radio')), null);
  await press(page, 'Escape');
  await page.locator('#lc-free').click();
  assert.equal((await state(page)).armed, false);
  await axis(4, -1);
  assert.equal((await state(page)).armed, true, 'calibrated idle arms at a raw value of +0.86');
  await press(page, 'r');
  await press(page, 'Escape');
  await setup();
  for (let j = 0; j < 4; j++) await page.locator('.cal-skip').click();
  await button(true);
  await next();
  assert.match(await page.locator('.cal-summary').innerText(), /Button 0/);
  await next();
  const remap = await saved();
  assert.equal(remap.axes[4].role, 'none', 'switch removed when replaced by button');
  assert.deepEqual(remap.axes.slice(0,4), mapping.axes.slice(0,4), 'skipped roles preserved');
  assert.equal(remap.buttons[0].role, 'arm');
  await press(page, 'Escape');
  await page.locator('#lc-free').click();
  await frames(page);
  assert.equal((await state(page)).armed, false, 'held button ignored on apply');
  await button(false);
  await button(true);
  assert.equal((await state(page)).armed, true);
  await go('?scene=canyon');
  assert.deepEqual(await saved(), remap);
  await button(true);
  assert.equal((await state(page)).armed, true, 'button arms after a fresh load');
  await press(page, 'r');
  await press(page, 'Escape');
  await page.locator('#lc-controls').click();
  const select = page.locator('#fm-input-device');
  await select.selectOption('Stick lab');
  await page.locator('#fm-radio-values output').first().getByText('0%').waitFor();
  await shot(page, 'input-device');
  await select.selectOption('keyboard');
  assert.ok(await page.locator('#fm-control-keys').isVisible());
  await press(page, 'Escape');
  await page.locator('#lc-learn').click();
  await frames(page, 5);
  assert.equal((await state(page)).flight_mode, 'angle');
  await button(false);
  await button(true);
  assert.equal((await state(page)).armed, false, 'keyboard-only ignores a connected controller');
  await go('?scene=canyon');
  await press(page, 'Escape');
  await page.locator('#lc-controls').click();
  assert.equal(await select.inputValue(), 'keyboard', 'device choice persists across venue reload');
  await select.selectOption('auto');
  assert.ok(await page.locator('#fm-calibrate').isVisible());
}

async function campaign(page, go) {
  await go();
  await page.locator('#lc-campaign').click();
  const start = page.locator('#cs-start');
  const stage = n => page.locator(`.cs-row[data-stage="campaign_stage_${String(n).padStart(2, '0')}"]`);
  assert.equal(await page.locator('.cs-row').count(), 12);
  await stage(5).click();
  assert.ok(await start.isDisabled(), 'preview locked stages without bypassing bronze');
  await page.locator('#cs-details svg').waitFor();
  await shot(page, 'circuit-preview');
  await stage(1).click();
  await press(page, 'Enter');
  assert.equal(await page.locator('.tr-badge').innerText(), '1 / 12');
  await racePoses(page);
  const p = (await state(page)).position;
  await press(page, 'Space');
  await positionAt(page, p.x, p.y, p.z + 2);
  await page.locator('#tr-next').waitFor({ timeout: 12000 });
  await page.locator('#tr-next').click();
  assert.equal(await page.locator('.tr-badge').innerText(), '2 / 12');
  await press(page, 'r');
  assert.equal(await page.locator('.tr-badge').innerText(), '2 / 12', 'retry retains circuit');
  await go('?scene=island&flight=campaign');
  assert.ok(await stage(2).evaluate(el => el.classList.contains('next')));
  await shot(page, 'circuit');
  // Set up an existing training record and launch from a different venue.
  const key = 'fpvsim_player_profile_v1';
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key));
    for (const id of ['hover_hold_2', 'gate_pass_1', 'speed_burst_1']) {
      data.records[id] = { bestMs: 14150, medal: 'bronze' };
    }
    localStorage.setItem(key, JSON.stringify(data));
  }, key);
  await go('?scene=bando&flight=campaign');
  assert.ok(await stage(5).evaluate(el => el.classList.contains('next')));
  await stage(4).click();
  assert.match(await page.locator('.cs-record').innerText(), /Earned/i);
  await stage(5).click();
  await shot(page, 'circuit-race');
  await start.click();
  await page.waitForURL(/scene=island/, { timeout: 20000 });
  await page.locator('#race-countdown').waitFor({ timeout: 22000 });
  assert.equal(new URL(page.url()).searchParams.get('stage'), null);
  await racePoses(page);
  await startCountdown(page);
  for (const gate of await page.evaluate(() => window.fpvRace.gates)) await crossGate(page, gate);
  const next = page.locator('#finish-next-stage');
  assert.match(await next.innerText(), /Flag Chicane/);
  const best = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records['Shoreline Sprint'], key);
  assert.equal(best.medal, 'gold');
  await shot(page, 'circuit-finish');
  await page.evaluate(() => { window.testPosition = null; });
  await next.click();
  await page.locator('#race-countdown').waitFor();
  await press(page, 'r');
  await startCountdown(page);
  for (const gate of await page.evaluate(() => window.fpvRace.gates)) await crossGate(page, gate);
  assert.match(await next.innerText(), /Power Loop Pier/);
  await page.locator('#finish-circuit').click();
  assert.ok(await stage(7).evaluate(el => el.classList.contains('next')));
  await page.setViewportSize({ width: 844, height: 390 });
  await shot(page, 'circuit-small');
  for (const [width, height] of [[844,390],[390,844],[980,556]]) {
    await page.setViewportSize({ width, height });
    const button = await start.boundingBox();
    assert.ok(button.y >= 0 && button.y + button.height <= height, 'start stays within the viewport');
  }
  await press(page, 'Escape');
  await page.locator('#campaign-screen-panel').waitFor({ state: 'detached' });
}

async function fleet(page, go) {
  await go();
  const options = page.locator('#fm-choose option');
  const pick = async pattern => {
    const n = (await options.allTextContents()).findIndex(name => pattern.test(name));
    assert.ok(n >= 0, 'quad available in Fly');
    await page.locator('#fm-choose').selectOption({ index: n });
    await frames(page);
  };
  const config = () => page.evaluate(() => window.fpvActiveDrone());
  const slot = id => page.evaluate(id => window.fpvSim.get_drone_config(id), id);
  const loaded = () => page.evaluate(() => window.fpvSim.drone_count());
  const mass = page.locator('#cfg-total_mass_g');
  const edit = async () => {
    if (await mass.isVisible()) return;
    await page.getByText('Tools', { exact: true }).click();
    await page.locator('.mi-label').filter({ hasText: /^Configurator$/ }).click();
    await mass.waitFor();
  };
  assert.equal(await options.count(), 11);
  assert.equal(await loaded(), 9);
  assert.ok((await options.allTextContents()).every(text => !text.includes('★')));
  const original = await slot(8);
  await pick(/Nazgul5 V3/);
  assert.match(await page.locator('#fm-slot').innerText(), /slot 9/i);
  assert.deepEqual(await slot(8), original, 'preview leaves the aircraft intact');
  await shot(page, 'fly-nazgul');
  await page.locator('#lc-free').click();
  assert.equal(await loaded(), 9);
  assert.equal((await config()).name, 'iFlight Nazgul5 V3');
  assert.equal((await state(page, 8)).armed, false);
  await edit();
  const factory = (await config()).total_mass_g;
  await mass.fill('695');
  await mass.press('Tab');
  await frames(page);
  assert.equal((await config()).total_mass_g, 695);
  await page.evaluate(() => localStorage.setItem('fpvsim_campaign_v1', JSON.stringify({
    unlockedDrones: ['toothpick_3in'],
  })));
  await page.locator('#menu-fly').click();
  assert.equal((await options.allTextContents()).filter(name => name.includes('Nazgul5 V3')).length, 2);
  await pick(/Toothpick.*★ Circuit/);
  assert.match(await page.locator('#fm-slot').innerText(), /★ Circuit.*slot 8/i);
  await page.locator('[data-site=canyon]').click();
  const before = await slot(7);
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key !== 'fpvsim_site_transfer_v1') return setItem.call(this, key, value);
      Storage.prototype.setItem = setItem;
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
  });
  await page.locator('#lc-free').click();
  assert.match(await page.locator('#fm-error').innerText(), /storage/);
  assert.deepEqual(await slot(7), before, 'failed transfer leaves original slot intact');
  assert.equal((await config()).total_mass_g, 695);
  await shot(page, 'fly-transfer-error');
  await page.locator('#lc-free').click();
  await page.waitForURL(/scene=canyon/);
  await page.waitForFunction(() => window.fpvActiveDrone?.() && document.querySelector('#loading')?.style.display === 'none');
  assert.match((await config()).name, /Toothpick/);
  assert.equal((await slot(8)).total_mass_g, 695, 'edits on inactive slot travel');
  assert.equal(await loaded(), 9);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('fpvsim_site_transfer_v1')), null);
  assert.equal(new URL(page.url()).searchParams.has('roster'), false);
  await press(page, 'Escape');
  assert.match(await page.locator('#fm-slot').innerText(), /★ Circuit.*Slot 8/);
  await pick(/Helion/);
  assert.match(await page.locator('#fm-slot').innerText(), /slot 7/i, 'tuned and active quads protected');
  await page.locator('#lc-free').click();
  await press(page, '9');
  assert.equal((await config()).total_mass_g, 695);
  await edit();
  await page.locator('.config-row-reset[data-field="cfg-total_mass_g"]').click();
  assert.equal((await config()).total_mass_g, factory, 'factory baseline travelled separately');
  await go('?scene=alder&flight=free&craft=' + encodeURIComponent('iFlight Nazgul5 V3'));
  assert.equal((await config()).name, 'iFlight Nazgul5 V3', 'direct link resolves presets outside initial nine');

  // Give a Builder quad the same name as a preset, then fill every other
  // slot via the Manager. No library launch should displace this roster.
  await page.evaluate(() => sessionStorage.setItem('builder_test_drone',
    JSON.stringify({ ...window.fpvActiveDrone(), total_mass_g: 700 })));
  await go('?builder_test=1');
  await page.getByText('Tools', { exact: true }).click();
  await page.locator('.mi-label').filter({ hasText: /^Drone manager$/ }).click();
  for (let id = 1; id < 9; id++) {
    await page.locator(`.drone-remove[data-drone-id="${id}"]`).click();
    await page.locator('.drone-add[data-key="air65"]').click();
  }
  await page.locator('#menu-fly').click();
  await pick(/Library.*Nazgul5 V3/);
  assert.match(await page.locator('#fm-slot').innerText(), /Free a slot/);
  assert.ok(await page.locator('#lc-free').isDisabled());
  assert.equal(await loaded(), 9);
  await pick(/Slot 1 .*Nazgul5 V3/);
  await page.locator('[data-site=bando]').click();
  await page.locator('#lc-free').click();
  await page.waitForURL(/scene=bando/);
  await page.waitForFunction(() => window.fpvActiveDrone?.() && document.querySelector('#loading')?.style.display === 'none');
  assert.equal((await config()).total_mass_g, 700, 'selected Builder copy survives a duplicate name');
  await page.locator('#menu-fly').click();
  await pick(/Library.*Nazgul5 V3/);
  assert.ok(await page.locator('#lc-free').isDisabled(), 'Manager slots remain protected at the new venue');
}

async function courses(page, go) {
  const panel = page.locator('#course-picker-panel');
  const start = panel.locator('.cp-challenge-start');
  const site = id => panel.locator(`[data-venue="${id}"]`).click();
  const select = id => panel.locator(`.cp-route[data-id="${id}"]`).click();
  const craft = 'iFlight Nazgul5 V3';
  await go('?scene=island&flight=race&craft=' + encodeURIComponent(craft));
  assert.equal(await panel.locator('.cp-route').count(), 11);
  await shot(page, 'courses');
  for (const [width, height] of [[980,556], [390,844], [844,390], [320,550]]) {
    await page.setViewportSize({ width, height });
    await frames(page);
    for (const button of [start, panel.locator('#cp-cancel')]) {
      const b = await button.boundingBox();
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, 'race actions stay visible');
    }
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (width === 390) await shot(page, 'courses-mobile');
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await site('alder');
  await panel.locator('.cp-alder-start').waitFor();
  assert.match(await panel.locator('.cp-stats').innerText(), /13 gates/);
  await site('canyon');
  await select('overpass-loop');
  await press(page, 'ArrowDown');
  assert.equal(await start.getAttribute('data-id'), 'rim-dive');
  await panel.locator('.cp-chart-toggle').click();
  await panel.locator('svg[aria-label*="relative to start"]').waitFor();
  await shot(page, 'courses-dive');
  await panel.locator('#cp-gate-collision').selectOption('virtual');
  await panel.locator('#cp-tab-mycourses').click();
  assert.match(await panel.innerText(), /Tools.*Gate/);
  await press(page, 'Escape');
  assert.equal(await panel.count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('fpvsim.gateCollisionMode')), null);
  assert.match(page.url(), /scene=island/);
  assert.equal((await page.evaluate(() => window.fpvActiveDrone())).name, craft);
  await press(page, 'e');
  await site('canyon');
  await select('rim-dive');
  await panel.locator('#cp-gate-collision').selectOption('virtual');
  await panel.locator('#cp-ruleset').selectOption('+5s');
  await panel.locator('#cp-spec-class').selectOption('All');
  await start.click();
  await page.waitForURL(/scene=canyon/);
  await page.locator('#race-countdown').waitFor({ timeout: 20000 });
  assert.match(await page.locator('#race-countdown').innerText(), /Rim Dive/);
  assert.equal(new URL(page.url()).search, '?scene=canyon');
  assert.equal(await page.evaluate(() => window.fpvActiveDrone().name), craft);
  assert.equal(await page.evaluate(() => window.fpvRace.gates.length), 8);
  assert.equal(await page.evaluate(() => localStorage.getItem('fpvsim.gateCollisionMode')), 'virtual');
  await page.getByText('World', { exact: true }).click();
  await page.locator('.mi-label').filter({ hasText: 'Scene: Warehouse Bando' }).click();
  await page.waitForURL(/scene=bando/);
  await page.waitForFunction(() => window.fpvActiveDrone?.() && document.querySelector('#loading')?.style.display === 'none');
  assert.equal(await page.evaluate(() => window.fpvActiveDrone().name), craft);
  await page.evaluate(() => {
    const gates = window.fpvRace.gates;
    const name = 'Test <hill> & "yard"';
    localStorage.setItem('fpvsim_courses', JSON.stringify({
      [name]: { name, schema: 1, gates }, 'Unreadable': { schema: -1 },
    }));
  });
  await press(page, 'e');
  await panel.locator('#cp-tab-mycourses').click();
  assert.equal(await panel.locator('h2').innerText(), 'Test <hill> & "yard"');
  await panel.locator('#cp-course').selectOption('Unreadable');
  assert.ok(await panel.locator('#cp-start').isDisabled());
  assert.match(await panel.locator('#cp-error').innerText(), /Load failed/);
  await panel.locator('#cp-course').selectOption({ index: 0 });
  await panel.getByText('3-lap race', { exact: true }).click();
  await shot(page, 'courses-custom');
  await panel.locator('#cp-start').click();
  await page.locator('#race-countdown').waitFor();
  assert.match(await page.locator('#race-countdown').innerText(), /Test <hill>/);
}

async function lines(page, go) {
  // 1. Flight menu shows each venue's signature freestyle line when switching sites.
  await go();
  await page.locator('#landing-card-overlay').waitFor();
  const expectLine = async (site, pattern) => {
    await page.locator(`[data-site="${site}"]`).click();
    assert.match(await page.locator('#fm-line-name').innerText(), pattern);
  };
  await expectLine('island', /Cove pier.*Power loop/i);
  await expectLine('bando', /Roof gap.*Power loop/i);
  await expectLine('canyon', /Bridge dive.*Low pass/i);
  await expectLine('alder', /River dive.*Bank skim/i);

  // 2. Launch Bando Roof Gap -> Power Loop from the Flight Menu.
  await page.locator('[data-site="bando"]').click();
  await page.locator('#lc-line').click();
  await page.waitForURL(/scene=bando/);
  await page.waitForFunction(() => window.fpvFreestyleLine?.isActive?.() && document.querySelector('#loading')?.style.display === 'none');
  await page.locator('#freestyle-line-playback').waitFor({ state: 'visible' });
  await frames(page, 18);
  await shot(page, 'line-bando-demo-chase');

  // Toggle demonstration view to FPV to inspect the Bando roof gap sightline.
  await page.locator('#fline-pb-cam').click();
  assert.match(await page.locator('#fline-pb-cam').innerText(), /FPV/);
  await frames(page, 8);
  await shot(page, 'line-bando-demo-fpv');

  // Transition into live air-start flight, inspect trick list and retry with R.
  await page.locator('#fline-pb-fly').click();
  await page.locator('#freestyle-line-hud').waitFor({ state: 'visible' });
  assert.match(await page.locator('#freestyle-line-hud').innerText(), /Roof Gap to Power Loop/);
  assert.match(await page.locator('#freestyle-line-hud').innerText(), /to arm/i);
  await page.locator('#fline-tricks-btn').click();
  assert.equal(await page.locator('#fline-tricks-panel .fline-trick-item').count(), 7);
  await shot(page, 'line-bando-hud');
  await page.locator('#fline-tricks-btn').click();

  // Arm and lift throttle past air-start target, then verify clean-line save & replay UI.
  await press(page, 'Space');
  assert.equal((await state(page)).armed, true);
  assert.match(await page.locator('#freestyle-line-hud').innerText(), /Hold W to \d+% to launch/);
  await press(page, 'r');
  assert.equal((await state(page)).armed, false, 'R resets freestyle line to air-start');

  // Seed a clean line completion and verify Replay best clean line works across reload.
  await page.evaluate(() => {
    const sess = window.fpvFreestyleLine.getSession();
    const demo = sess.line.demo;
    localStorage.setItem('fpvsim_freestyle_line_v1:' + sess.line.id, JSON.stringify({
      score: 460, durationMs: 5400, tricks: ['POWER LOOP'], droneName: 'Nazgul5 V3', samples: demo,
    }));
  });
  await go('?scene=bando&flight=line&craft=' + encodeURIComponent('iFlight Nazgul5 V3'));
  await page.locator('#fline-pb-fly').click();
  await page.locator('#fline-replay-btn').waitFor({ state: 'visible' });
  await page.locator('#fline-replay-btn').click();
  assert.match(await page.locator('#freestyle-line-playback').innerText(), /BEST CLEAN LINE/);
  assert.match(await page.locator('#freestyle-line-playback').innerText(), /460 pts/);
  await frames(page, 10);
  await page.locator('#fline-pb-exit').click();
  assert.equal(await page.evaluate(() => window.fpvFreestyleLine.isActive()), false);

  // 3. Visual FPV-at-speed inspection of Canyon strata, Island lighthouse/pier/buoys, and Alder Valley crossing.
  for (const [site, tag, steps] of [
    ['canyon', 'fpv-canyon-strata', 36],
    ['island', 'fpv-island-cove', 24],
    ['alder', 'fpv-alder-bridge', 28],
  ]) {
    await go(`?scene=${site}&flight=line&craft=` + encodeURIComponent('iFlight Nazgul5 V3'));
    await page.locator('#freestyle-line-playback').waitFor({ state: 'visible' });
    await page.locator('#fline-pb-cam').click();
    await frames(page, steps);
    await shot(page, tag);
  }
}

async function gamemode(page, go) {
  await go('?scene=island');
  await page.locator('#landing-card-overlay').waitFor();
  // Default boot is Game Mode (no top menu bar, Game selected in Flight Menu).
  assert.equal(await page.evaluate(() => document.body.classList.contains('game-mode')), true, 'default boot is game mode');
  assert.equal(await page.locator('#lc-mode-game').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#menu-bar').isVisible(), false, 'menu bar hidden in game mode');
  await shot(page, 'gamemode-landing');

  // Enter Free Flight in Game Mode: full-bleed canvas, minimal corner bar, quick guide & hints.
  await page.locator('#lc-free').click();
  await frames(page, 6);
  assert.equal(await page.locator('#game-mode-chrome').isVisible(), true);
  assert.equal(await page.locator('#gm-quick-guide').isVisible(), true);
  assert.equal(await page.locator('#gm-hint-strip').isVisible(), true);
  const canvasTop = await page.evaluate(() => document.getElementById('canvas').getBoundingClientRect().top);
  assert.equal(canvasTop, 0, 'canvas is full-bleed in game mode');
  // Arming ticks off step 1 of the quick-start guide live.
  await press(page, 'Space');
  await frames(page, 6);
  assert.equal(await page.locator('#gm-step-arm').evaluate(el => el.classList.contains('done')), true);
  await shot(page, 'gamemode-flight');

  // Open the interactive 5-controller visual SVG diagram modal.
  await page.locator('#gm-controller-btn').click();
  await page.locator('#controller-diagram-modal').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#controller-diagram-modal .cd-tab').count(), 5, '5 featured controllers shown');
  assert.equal(await page.locator('#controller-diagram-modal .cd-svg').isVisible(), true);
  await shot(page, 'controller-pocket');

  // Switch across Xbox Gamepad and DualSense to verify centered-stick hint + SVG shapes.
  await page.locator('#controller-diagram-modal .cd-tab[data-shape="xbox"]').click();
  await frames(page, 4);
  assert.match(await page.locator('#controller-diagram-modal').innerText(), /Centered \(Xbox\/PlayStation\)/);
  await shot(page, 'controller-xbox');

  await page.locator('#controller-diagram-modal .cd-tab[data-shape="playstation"]').click();
  await frames(page, 4);
  await page.locator('#controller-diagram-modal .cd-tab[data-shape="dji"]').click();
  await frames(page, 4);
  await page.locator('#controller-diagram-modal .cd-tab[data-shape="boxer"]').click();
  await frames(page, 4);
  await page.locator('#controller-diagram-modal .cd-modal-close').click();
  assert.equal(await page.locator('#controller-diagram-modal').count(), 0);

  // Switch to Advanced Mode via Flight Menu and confirm #menu-bar appears immediately.
  await page.locator('#gm-menu-btn').click();
  await page.locator('#lc-mode-advanced').click();
  await page.locator('#lc-resume').click();
  await frames(page, 6);
  assert.equal(await page.evaluate(() => document.body.classList.contains('advanced-mode')), true);
  assert.equal(await page.locator('#menu-bar').isVisible(), true, 'menu bar visible in advanced mode');
  assert.equal(await page.locator('#game-mode-chrome').isVisible(), false, 'game chrome hidden in advanced mode');
  await shot(page, 'advanced-mode');
}
