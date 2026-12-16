import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { initWasm } from './wasm-bridge.js';
import {
  TruckController,
  physQuatToGlbThree,
  defaultTruckSpawnForVenue,
} from './truck-controller.js';

describe('truck-controller', () => {
  it('maps physics quaternions to glTF Y-up Three.js orientation cleanly', () => {
    const s = Math.sin(-Math.PI / 4);
    const c = Math.cos(-Math.PI / 4);
    const qThree = physQuatToGlbThree([0, 0, s, c], new THREE.Quaternion());
    const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(qThree);
    expect(nose.x).toBeCloseTo(1, 5);
    expect(nose.y).toBeCloseTo(0, 5);
    expect(nose.z).toBeCloseTo(0, 5);
  });

  it('provides clean venue defaults', () => {
    for (const v of ['island', 'bando', 'canyon', 'custom']) {
      const p = defaultTruckSpawnForVenue(v);
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(Number.isFinite(p.yawRad)).toBe(true);
    }
  });

  it('enforces engine arm/disarm with automatic Park brake, drives 4-speed auto, animates anemometer/whips, and stages tailgate', async () => {
    const sim = await initWasm();
    const setExternalCamera = vi.fn();
    const renderer = {
      scene: new THREE.Scene(),
      _gltfLoader: null,
      _vw: () => 1280,
      _vh: () => 720,
      setExternalCamera,
    };

    const ctrl = new TruckController({ sim, renderer });
    const spawnState = ctrl.spawnForVenue('island');
    expect(spawnState).toBeTruthy();
    expect(spawnState.grounded_wheels).toBe(4);
    expect(spawnState.parked).toBe(true);
    expect(spawnState.engine_running).toBe(false);
    expect(spawnState.park_brake).toBe(true);
    expect(spawnState.gear).toBe('P');

    // Enter Drive Mode (engine starts OFF / disarmed with automatic parking brake)
    expect(ctrl.setDriving(true)).toBe(true);
    expect(setExternalCamera).toHaveBeenLastCalledWith(ctrl.camera);

    const throttlePad = {
      axes: [0.35, 0, 0, 0],
      buttons: Array.from({ length: 8 }, (_, idx) => ({
        pressed: idx === 7,
        value: idx === 7 ? 1.0 : 0.0,
      })),
    };
    const startPos = [...spawnState.position];
    for (let i = 0; i < 30; i++) ctrl.update(1 / 60, throttlePad);
    const heldDist = Math.hypot(
      ctrl.state.position[0] - startPos[0],
      ctrl.state.position[1] - startPos[1],
    );
    expect(heldDist).toBeLessThan(0.15);
    expect(ctrl.state.park_brake).toBe(true);

    // Start (arm) the engine -> enters starter cranking first (undrivable until catch!)
    ctrl.setEngineRunning(true);
    expect(ctrl.state.engine_cranking).toBe(true);
    expect(ctrl.isEngineRunning()).toBe(false);
    // Step through starter cranking (~1.25 s) so engine catches cleanly
    for (let i = 0; i < 80; i++) ctrl.update(1 / 60, null);
    expect(ctrl.isEngineRunning()).toBe(true);
    expect(ctrl.state.engine_cranking).toBe(false);

    // Cycle through chase -> hood (50% horizon stabilized) -> orbit -> chase
    expect(ctrl.getCameraMode()).toBe('chase');
    expect(ctrl.cycleCamera()).toBe('hood');
    ctrl.update(1 / 60, throttlePad);
    expect(ctrl.cycleCamera()).toBe('orbit');
    expect(ctrl.cycleCamera()).toBe('chase');

    // Drive forward for 1.5 s
    for (let i = 0; i < 90; i++) {
      ctrl.update(1 / 60, throttlePad);
    }
    const moved = ctrl.state;
    const dist = Math.hypot(moved.position[0] - startPos[0], moved.position[1] - startPos[1]);
    expect(dist).toBeGreaterThan(2.5);
    expect(moved.engine_rpm).toBeGreaterThan(700);
    expect(moved.gear.startsWith('D')).toBe(true);
    expect(moved.tailgate_open).toBeLessThan(0.1);
    expect(moved.bed_stow_pos.length).toBe(3);

    // Anemometer should have spun from apparent airflow
    expect(Math.abs(ctrl._anemAngle)).toBeGreaterThan(0.05);
    // Rear corner whip flags should exist and bend under acceleration/airflow
    expect(ctrl._whips.length).toBe(2);
    expect(Math.hypot(ctrl._whips[0].tipX, ctrl._whips[0].tipZ)).toBeGreaterThan(0.01);

    // Disarming engine stops & locks Park brake automatically
    ctrl.setEngineRunning(false);
    ctrl.update(1 / 60, null);
    expect(ctrl.state.park_brake).toBe(true);
    expect(ctrl.state.gear).toBe('P');

    // Switch through all 3 fleet trucks (78 F-350 -> 88 Hardbody -> 03 GMC Sierra)
    ctrl.selectPreset('ford_f350_70s');
    expect(ctrl.state.preset_id).toBe('ford_f350_70s');
    ctrl.selectPreset('nissan_hardbody_88');
    expect(ctrl.state.preset_id).toBe('nissan_hardbody_88');
    ctrl.selectPreset('gmc_sierra_gmt800');
    expect(ctrl.state.preset_id).toBe('gmc_sierra_gmt800');

    // Single R = upright in place; double R within 480 ms = teleport home
    expect(ctrl.handleResetPress(1000)).toBe('upright');
    expect(ctrl.handleResetPress(1250)).toBe('home');
    expect(Math.hypot(ctrl.state.position[0] - startPos[0], ctrl.state.position[1] - startPos[1])).toBeLessThan(0.2);

    // Calibrated RC radio input (pitch = throttle, roll = steer, armed switch edge)
    const rcDrive = ctrl.readDriveInput(
      { axes: [0, 0, 0, 0], buttons: [] },
      { pitch: 0.75, roll: -0.5, yaw: 0, armed: true },
      null,
    );
    expect(rcDrive.throttle).toBeGreaterThan(0.6);
    expect(rcDrive.steer).toBeLessThan(-0.3);

    // Park & Fly handoff
    expect(ctrl.setDriving(false)).toBe(false);
    expect(setExternalCamera).toHaveBeenLastCalledWith(null);
    for (let i = 0; i < 45; i++) ctrl.update(1 / 60, null);
    expect(ctrl.state.tailgate_open).toBeGreaterThan(0.9);
    expect(ctrl.getTailgateLaunchPose()).toBeTruthy();
    expect(ctrl.getAntennaPosition()).toBeTruthy();

    ctrl.dispose();
  });
});
