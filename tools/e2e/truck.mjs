#!/usr/bin/env node
// End-to-end verification for Milestone 1 (Blender Pickup Truck + 4-wheel
// raycast suspension + Drive ↔ Park & Fly tailgate launch) and Milestone 2
// (Deterministic 64×64 m sliding micro-terrain).
//
// Starts its own ephemeral `vite preview` server on a free port — never touches :3000.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = resolve(__dirname, '../../frontend');
const ARTIFACT_DIR = resolve(__dirname, 'artifacts');

async function loadChromium() {
  const req = createRequire(resolve(FRONTEND_DIR, 'package.json'));
  const resolved = req.resolve('playwright');
  const mod = await import(pathToFileURL(resolved).href);
  return mod.chromium ?? mod.default?.chromium;
}

async function getFreePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

async function startPreviewServer(port) {
  const viteBin = resolve(FRONTEND_DIR, 'node_modules/.bin/vite');
  const child = spawn(viteBin, ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: FRONTEND_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const url = `http://127.0.0.1:${port}/?scene=island&flight=free&debug=1`;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/`);
      if (r.ok) return { child, url };
    } catch { /* wait */ }
    await sleep(150);
  }
  child.kill('SIGTERM');
  throw new Error('Vite preview server failed to start');
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log('[truck-e2e] PASS:', msg);
}

async function run() {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  const port = await getFreePort();
  const { child, url } = await startPreviewServer(port);
  const chromium = await loadChromium();
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(
      () => Boolean(window.fpvSim && window.fpvTruckCtrl?.loaded && window.fpvMicroTerrain),
      null,
      { timeout: 25000 },
    );

    const bootInfo = await page.evaluate(() => ({
      truckLoaded: window.fpvTruckCtrl.loaded,
      truckState: window.fpvTruckCtrl.state,
      microStats: window.fpvMicroTerrain.getStats(),
    }));
    assert(bootInfo.truckLoaded === true, 'Blender pickup_truck.glb loaded cleanly');
    assert(bootInfo.truckState.grounded_wheels === 4, 'Truck settled on all 4 wheels');
    assert(bootInfo.microStats.side === 129, `Micro-terrain patch is 129x129 (got ${bootInfo.microStats.side})`);
    assert(bootInfo.microStats.visible === true, 'Micro-terrain mesh is visible');

    // Dismiss quick guide if present so screenshots stay crystal clear
    await page.evaluate(() => {
      document.getElementById('gm-guide-close')?.click();
    });

    // 1. Press Tab to enter Drive Mode (engine starts OFF in Park!)
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.fpvTruckCtrl?.driving === true, null, { timeout: 5000 });
    assert(true, 'Tab entered Drive Mode');

    const parkLocked = await page.evaluate(() => ({
      running: window.fpvTruckCtrl.state.engine_running,
      gear: window.fpvTruckCtrl.state.gear,
      parkBrake: window.fpvTruckCtrl.state.park_brake,
    }));
    assert(parkLocked.running === false && parkLocked.gear === 'P' && parkLocked.parkBrake === true,
      'Engine starts disarmed in P with automatic parking brake');

    // Press Space (same Arm key as drone!) -> enters realistic starter cranking (undrivable until catch!)
    await page.keyboard.press('Space');
    const crankCheck = await page.evaluate(() => {
      const ctrl = window.fpvTruckCtrl;
      const before = {
        cranking: ctrl.state.engine_cranking,
        running: ctrl.state.engine_running,
        parkBrake: ctrl.state.park_brake,
      };
      // Step 80 x 1/60s frames (1.33 s) so F-350's 1.18 s starter finishes cranking and catches!
      for (let i = 0; i < 80; i++) ctrl.update(1 / 60, null);
      return {
        before,
        afterRunning: ctrl.state.engine_running,
        afterCranking: ctrl.state.engine_cranking,
        clusterOpen: !!document.querySelector('#truck-cluster')?.closest('.app-window'),
        controlsOpen: !!document.querySelector('#truck-controls')?.closest('.app-window'),
      };
    });
    assert(crankCheck.before.cranking === true && crankCheck.before.running === false && crankCheck.before.parkBrake === true,
      'Space starts cranking in P before allowing driving');
    assert(crankCheck.afterRunning === true && crankCheck.afterCranking === false,
      'Engine caught cleanly after starter cranking finished');
    assert(crankCheck.clusterOpen && crankCheck.controlsOpen,
      'Truck Cluster and Drive Controls mounted as standard movable windows');

    // Drive forward + gentle right steer deterministically across micro-terrain
    const driveStats = await page.evaluate(() => {
      const ctrl = window.fpvTruckCtrl;
      const micro = window.fpvMicroTerrain;
      const sim = window.fpvSim;
      const start = [...ctrl.state.position];
      const pad = {
        axes: [-0.18, 0, 0, 0],
        buttons: Array.from({ length: 8 }, (_, idx) => ({
          pressed: idx === 7,
          value: idx === 7 ? 0.92 : 0,
        })),
      };
      for (let i = 0; i < 160; i++) {
        const st = ctrl.update(1 / 60, pad);
        if (st) {
          const stow = st.bed_stow_pos;
          sim.set_drone_position(0, stow[0], stow[1], stow[2]);
          const dst = sim.get_drone_state(0);
          window.fpvRenderer.updateDrone(0, {
            ...dst,
            position: { x: stow[0], y: stow[1], z: stow[2] },
            orientation: { x: st.orientation[0], y: st.orientation[1], z: st.orientation[2], w: st.orientation[3] },
          }, sim.get_drone_config(0));
          micro.update(st.position[0], st.position[1], { active: true });
        }
      }
      window.fpvRenderer.render();
      const end = ctrl.state.position;
      return {
        dist: Math.hypot(end[0] - start[0], end[1] - start[1]),
        speedKmh: Math.round(ctrl.state.speed_m_s * 3.6),
        gear: ctrl.state.gear,
        rpm: Math.round(ctrl.state.engine_rpm),
        grounded: ctrl.state.grounded_wheels,
        tailgateOpen: ctrl.state.tailgate_open,
        anemAngle: ctrl._anemAngle,
        whipDeflect: ctrl._whips[0] ? Math.hypot(ctrl._whips[0].tipX, ctrl._whips[0].tipZ) : 0,
        microStats: micro.getStats(),
        sampleMicro: sim.sample_micro_height_full(end[0], end[1]),
      };
    });
    assert(driveStats.dist > 10, `Truck drove ${driveStats.dist.toFixed(1)} m over micro-terrain (${driveStats.gear}, ${driveStats.rpm} RPM)`);
    assert(driveStats.grounded >= 3, `Suspension stayed planted (${driveStats.grounded}/4 wheels)`);
    assert(driveStats.tailgateOpen < 0.05, 'Tailgate closed while driving');
    assert(Math.abs(driveStats.anemAngle) > 0.1, `Roof anemometer spinning live (angle=${driveStats.anemAngle.toFixed(2)})`);
    assert(driveStats.whipDeflect > 0.02, `Rear corner whip flags swaying dynamically (${driveStats.whipDeflect.toFixed(2)} m)`);
    assert(driveStats.microStats.rebuildCount >= 4, `Micro-terrain slid ${driveStats.microStats.rebuildCount} times (last ${driveStats.microStats.lastBuildMs.toFixed(2)} ms)`);

    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'truck_drive_chase.png') });
    console.log('[truck-e2e] Saved truck_drive_chase.png');

    // Cycle camera using unified V key (same switchCamera key as drone!) -> Driver FPV -> Orbit
    await page.keyboard.press('KeyV'); // Driver FPV (50% horizon stabilized, per-truck head pos)
    const camAfterV1 = await page.evaluate(() => window.fpvTruckCtrl.getCameraMode());
    assert(camAfterV1 === 'hood', `KeyV cycled to Driver FPV (got ${camAfterV1})`);
    // Wait for smooth camera transition (~420ms) to finish settling into driver's seat before snapping screenshot
    await page.waitForFunction(() => !window.fpvRenderer?._camTransition?.active, null, { timeout: 5000 });
    await page.evaluate(() => {
      window.fpvTruckCtrl.update(1 / 60, null);
      window.fpvRenderer.render();
    });
    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'truck_driver_fpv.png') });
    console.log('[truck-e2e] Saved truck_driver_fpv.png');
    await page.keyboard.press('KeyV'); // orbit
    const camAfterV2 = await page.evaluate(() => window.fpvTruckCtrl.getCameraMode());
    assert(camAfterV2 === 'orbit', `KeyV cycled to Orbit Cam (got ${camAfterV2})`);
    await page.waitForFunction(() => !window.fpvRenderer?._camTransition?.active, null, { timeout: 5000 });
    await page.evaluate(() => {
      window.fpvTruckCtrl.update(1 / 60, null);
      window.fpvRenderer.render();
    });
    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'truck_drive_orbit.png') });
    console.log('[truck-e2e] Saved truck_drive_orbit.png');

    // Switch through all 3 fleet trucks via keys 2 (88 Hardbody) & 3 (03 GMC Sierra) & back to 1 (78 F-350)
    await page.keyboard.press('Digit2');
    await page.waitForFunction(
      () => window.fpvTruckCtrl?.presetId === 'nissan_hardbody_88' && window.fpvTruckCtrl?.loaded === true,
      null,
      { timeout: 6000 },
    );
    assert(true, 'Digit2 switched to 1988 Nissan Hardbody GLB');
    const tgAfterSwitch = await page.evaluate(() => window.fpvTruckCtrl.state?.tailgate_open ?? 1);
    assert(tgAfterSwitch < 0.05, `Tailgate stayed closed on truck switch (got ${tgAfterSwitch.toFixed(2)})`);
    await page.evaluate(() => {
      window.fpvTruckCtrl.update(1 / 60, null);
      window.fpvRenderer.render();
    });
    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'truck_hardbody_orbit.png') });

    await page.keyboard.press('Digit3');
    await page.waitForFunction(
      () => window.fpvTruckCtrl?.presetId === 'gmc_sierra_gmt800' && window.fpvTruckCtrl?.loaded === true,
      null,
      { timeout: 6000 },
    );
    assert(true, 'Digit3 switched to 2003 GMT800 GMC Sierra 1500 GLB');

    await page.keyboard.press('Digit1');
    await page.waitForFunction(
      () => window.fpvTruckCtrl?.presetId === 'ford_f350_70s' && window.fpvTruckCtrl?.loaded === true,
      null,
      { timeout: 6000 },
    );
    assert(true, 'Digit1 switched back to 1978 Ford F-350 Highboy GLB');

    // 2. Brake smoothly before parking, then press Tab to Park & Fly — tailgate opens flat & drone stages on tailgate!
    await page.evaluate(() => {
      const ctrl = window.fpvTruckCtrl;
      const brakePad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 8 }, (_, idx) => ({ pressed: idx === 0, value: idx === 6 ? 1 : 0 })) };
      for (let i = 0; i < 65; i++) ctrl.update(1 / 60, brakePad);
    });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.fpvTruckCtrl?.driving === false, null, { timeout: 5000 });
    const parkInfo = await page.evaluate(() => {
      const ctrl = window.fpvTruckCtrl;
      const sim = window.fpvSim;
      for (let i = 0; i < 45; i++) ctrl.update(1 / 60, null);
      const pose = ctrl.getTailgateLaunchPose();
      // Keep drone synced on settled tailgate (mirrors runFrame's droneRidingTailgate)
      sim.set_drone_position(0, pose.x, pose.y, pose.z + 0.04);
      sim.set_drone_yaw(0, pose.yaw_rad);
      const drone = sim.get_drone_state(0);
      // Switch to SPV chase cam for an external shot of drone perched on open tailgate
      window.fpvRenderer.setCameraMode('spv');
      window.fpvRenderer.updateDrone(0, drone, sim.get_drone_config(0));
      window.fpvRenderer.render();
      return {
        tailgateOpen: ctrl.state.tailgate_open,
        pose,
        dronePos: drone.position,
        distToTailgate: Math.hypot(drone.position.x - pose.x, drone.position.y - pose.y),
      };
    });
    assert(parkInfo.tailgateOpen > 0.9, `Tailgate folded open flat (${parkInfo.tailgateOpen.toFixed(2)})`);
    assert(parkInfo.distToTailgate < 0.35, `Drone staged right on open tailgate (d=${parkInfo.distToTailgate.toFixed(2)} m)`);

    await page.screenshot({ path: resolve(ARTIFACT_DIR, 'truck_parked_tailgate.png') });
    console.log('[truck-e2e] Saved truck_parked_tailgate.png');

    // 3. Arm & Launch right off the parked pickup truck's tailgate!
    const launchInfo = await page.evaluate(() => {
      const sim = window.fpvSim;
      const startZ = sim.get_drone_state(0).position.z;
      sim.arm_drone(0);
      sim.set_controller_input(0, 0.78, 0, 0, 0, true, 0, 0);
      for (let i = 0; i < 850; i++) sim.step(0.001);
      const endState = sim.get_drone_state(0);
      window.fpvRenderer.setCameraMode('fpv');
      window.fpvRenderer.updateDrone(0, endState, sim.get_drone_config(0));
      window.fpvRenderer.render();
      return {
        startZ,
        endZ: endState.position.z,
        climbM: endState.position.z - startZ,
        crashed: endState.crashed,
      };
    });
    assert(!launchInfo.crashed, 'Clean takeoff off tailgate with zero collision crash');
    assert(launchInfo.climbM > 3.0, `Launched ${launchInfo.climbM.toFixed(2)} m above parked tailgate`);

    assert(errors.length === 0, `Zero console/page errors (got ${errors.length}: ${errors.join('; ')})`);
    console.log('[truck-e2e] ALL CHECKS PASSED!');
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }
}

run().catch((e) => {
  console.error('[truck-e2e] FAILED:', e);
  process.exit(1);
});
