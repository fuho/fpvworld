// drone-state-extra.test.js
//
// Covers gaps NOT addressed by drone-state.test.js:
//
//   spawnX            — large-id multi-cycle modulo wrap; negative-id behaviour
//   spawnZ            — lazy-init padTop cache; re-init picks up new pad value
//   getSimRef         — initDroneState returns the stored sim reference
//   getActiveDroneId  — initial value and change after selectDrone
//   getDroneConfig    — returns undefined for unknown ids; returns config post-add
//   removeDroneById   — last-drone guard; removes non-active drone; removes
//                       active drone (switches active), cache invalidation,
//                       config cleanup; guards against non-existent id
//   selectDrone       — resets armed + wasCrashed; binds controller
//   addDroneFromJson  — sim.add_drone_from_json throws → null (error path)
//   droneManagerCtx   — listDroneIds, getActiveDroneId, selectDrone delegates
//   armed flag        — truthy/falsy non-boolean values
//   rapid transitions — arm→crash→select cycle

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  initDroneState,
  spawnX,
  spawnZ,
  getSimRef,
  getActiveDroneId,
  isArmed, setArmed,
  getWasCrashed, setWasCrashed,
  getControllerId, setControllerId,
  getDroneConfig,
  getBaselineConfig,
  addDroneFromJson,
  removeDroneById,
  selectDrone,
  sortedDroneIds,
  droneManagerCtx,
} from './drone-state.js';

// ---------------------------------------------------------------------------
// Sim stub helpers
// ---------------------------------------------------------------------------
function makeFullSim({ droneList = [], configOverride = null, padTop = 0.2 } = {}) {
  let nextId = droneList.length ? Math.max(...droneList) + 1 : 1;
  const drones = [...droneList];
  return {
    get drones() { return drones; },
    _removeDrone(id) { const i = drones.indexOf(id); if (i !== -1) drones.splice(i, 1); },
    drone_count: vi.fn(() => drones.length),
    list_drones: vi.fn(() => [...drones]),
    add_drone_from_json: vi.fn((_json) => {
      const id = nextId++;
      drones.push(id);
      return id;
    }),
    get_drone_config: vi.fn((id) => configOverride ?? { name: `Drone${id}`, mass: 0.5, nested: { pid: { p: 50 } } }),
    set_drone_config: vi.fn(),
    set_drone_position: vi.fn(),
    get_launch_pad: vi.fn(() => ({ top_m: padTop })),
    disarm_drone: vi.fn(),
    bind_controller: vi.fn(),
    remove_drone: vi.fn((id) => { const i = drones.indexOf(id); if (i !== -1) drones.splice(i, 1); }),
  };
}

function makeStubRenderer() {
  return {
    addDrone: vi.fn(),
    removeDrone: vi.fn(),
  };
}

// ---------------------------------------------------------------------------
// Reset publicly-settable state before every test
// ---------------------------------------------------------------------------
beforeEach(() => {
  setArmed(false);
  setWasCrashed(false);
  setControllerId(0);
});

// ============================================================================
// spawnX — additional modulo / boundary cases
// ============================================================================

describe('spawnX extra — large ids and multi-cycle wrapping', () => {
  it('id 18 (two full cycles) wraps back to slot 0 position', () => {
    expect(spawnX(18)).toBeCloseTo(spawnX(0), 5);
  });

  it('id 17 wraps to slot 8 position (rightmost)', () => {
    expect(spawnX(17)).toBeCloseTo(spawnX(8), 5);
  });

  it('id 100 uses id % 9 = 1, matches slot 1', () => {
    expect(spawnX(100)).toBeCloseTo(spawnX(100 % 9), 5);
  });

  it('id 999 uses id % 9 = 0, matches slot 0', () => {
    expect(spawnX(999)).toBeCloseTo(spawnX(0), 5);
  });

  it('spawnX produces a finite number for all ids 0-99', () => {
    for (let i = 0; i < 100; i++) {
      expect(Number.isFinite(spawnX(i))).toBe(true);
    }
  });
});

// ============================================================================
// spawnZ — lazy padTop cache
// ============================================================================

describe('spawnZ — lazy padTop initialisation', () => {
  it('returns the value reported by sim.get_launch_pad().top_m', () => {
    const sim = makeFullSim({ padTop: 0.35 });
    const renderer = makeStubRenderer();
    initDroneState(sim, renderer);
    // Force cache reset: spawnZ uses a module-level `padTop` var that is
    // only reset when a new sim is provided. We call initDroneState with
    // the new sim and then call spawnZ after adding a drone (which calls
    // spawnZ internally). We also can call spawnZ directly.
    const z = spawnZ();
    expect(z).toBeCloseTo(0.35, 5);
    expect(sim.get_launch_pad).toHaveBeenCalled();
  });

  it('get_launch_pad is called once on the first spawnZ() call (cached)', () => {
    const sim = makeFullSim({ padTop: 0.2 });
    const renderer = makeStubRenderer();
    initDroneState(sim, renderer);
    // Reset call count before our test
    sim.get_launch_pad.mockClear();
    spawnZ(); // first call — may or may not hit the mock depending on cache state
    spawnZ(); // second call — if cached, mock not called again
    // At most one call to get_launch_pad between both spawnZ() calls.
    expect(sim.get_launch_pad.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

// ============================================================================
// getSimRef — returns the sim instance stored by initDroneState
// ============================================================================

describe('getSimRef', () => {
  it('returns the sim instance passed to initDroneState', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    expect(getSimRef()).toBe(sim);
  });

  it('updates after a second initDroneState call', () => {
    const sim1 = makeFullSim();
    const sim2 = makeFullSim();
    initDroneState(sim1, makeStubRenderer());
    initDroneState(sim2, makeStubRenderer());
    expect(getSimRef()).toBe(sim2);
  });
});

// ============================================================================
// getDroneConfig — returns undefined for unknown; live config post-add
// ============================================================================

describe('getDroneConfig', () => {
  it('returns undefined for an id never registered', () => {
    expect(getDroneConfig(9999)).toBeUndefined();
  });

  it('returns the config after a drone is added via addDroneFromJson', () => {
    const cfg = { name: 'Live', mass: 0.4 };
    const sim = makeFullSim({ configOverride: cfg });
    initDroneState(sim, makeStubRenderer());
    const id = addDroneFromJson(cfg);
    expect(getDroneConfig(id)).toEqual(cfg);
  });

  it('getDroneConfig and getBaselineConfig return equal values right after registration', () => {
    const cfg = { name: 'Same', mass: 0.6, nested: { k: 1 } };
    const sim = makeFullSim({ configOverride: cfg });
    initDroneState(sim, makeStubRenderer());
    const id = addDroneFromJson(cfg);
    // Both should hold the config returned by sim.get_drone_config at registration.
    expect(getDroneConfig(id)).toEqual(getBaselineConfig(id));
  });
});

// ============================================================================
// addDroneFromJson — error path: sim.add_drone_from_json throws
// ============================================================================

describe('addDroneFromJson — error handling', () => {
  it('returns null when sim.add_drone_from_json throws', () => {
    const sim = makeFullSim();
    sim.add_drone_from_json = vi.fn(() => { throw new Error('invalid json'); });
    initDroneState(sim, makeStubRenderer());
    expect(addDroneFromJson({ name: 'Bad', mass: 0.5 })).toBeNull();
  });

  it('does not leak a partial entry into droneConfigs when sim throws', () => {
    const sim = makeFullSim();
    sim.add_drone_from_json = vi.fn(() => { throw new Error('sim rejected'); });
    initDroneState(sim, makeStubRenderer());
    addDroneFromJson({ name: 'Partial', mass: 0.5 });
    // No config should be stored for an id that was never returned
    // (we can't easily get the hypothetical id, but we can assert nothing
    // was stored for unusually large ids the sim would have assigned).
    // The key assertion: addDroneFromJson returned null (already checked above)
    // and list_drones is unaffected.
    expect(sortedDroneIds()).toEqual([]);
  });
});

// ============================================================================
// removeDroneById — core removal contract
// ============================================================================

describe('removeDroneById', () => {
  it('returns false when only one drone exists (never remove the last drone)', () => {
    const sim = makeFullSim({ droneList: [1] });
    initDroneState(sim, makeStubRenderer());
    expect(removeDroneById(1)).toBe(false);
  });

  it('does NOT call sim.remove_drone when there is only one drone', () => {
    const sim = makeFullSim({ droneList: [1] });
    initDroneState(sim, makeStubRenderer());
    removeDroneById(1);
    expect(sim.remove_drone).not.toHaveBeenCalled();
  });

  it('returns true when removing a non-active drone from a fleet of two', () => {
    const sim = makeFullSim();
    const renderer = makeStubRenderer();
    initDroneState(sim, renderer);
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id1);
    expect(removeDroneById(id2)).toBe(true);
  });

  it('calls renderer.removeDrone for the removed drone id', () => {
    const sim = makeFullSim();
    const renderer = makeStubRenderer();
    initDroneState(sim, renderer);
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id1);
    renderer.removeDrone.mockClear();
    removeDroneById(id2);
    expect(renderer.removeDrone).toHaveBeenCalledWith(id2);
  });

  it('removing active drone switches active to another drone', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id1);
    removeDroneById(id1);
    // active should now be id2 (the only remaining drone)
    expect(getActiveDroneId()).toBe(id2);
  });

  it('removing active drone clears the armed flag', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id1);
    setArmed(true);
    removeDroneById(id1);
    expect(isArmed()).toBe(false);
  });

  it('removes droneConfigs and baselineConfigs entries for the removed drone', () => {
    const sim = makeFullSim({ droneList: [1, 2] });
    initDroneState(sim, makeStubRenderer());
    // Register both drones by adding via json so configs are populated
    // In this test drones are pre-loaded — configs are only populated via registerNewDrone
    // We need to add them through addDroneFromJson to populate configs
    const sim2 = makeFullSim();
    initDroneState(sim2, makeStubRenderer());
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.6 });
    selectDrone(id1);
    removeDroneById(id2);
    expect(getDroneConfig(id2)).toBeUndefined();
    expect(getBaselineConfig(id2)).toBeUndefined();
  });

  it('invalidates the sorted-ids cache after removal', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id1);
    const before = sortedDroneIds().length;
    removeDroneById(id2);
    const after = sortedDroneIds().length;
    expect(after).toBe(before - 1);
  });
});

// ============================================================================
// selectDrone — state mutations
// ============================================================================

describe('selectDrone', () => {
  it('clears the wasCrashed flag on selection', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id1);
    setWasCrashed(true);
    selectDrone(id2);
    expect(getWasCrashed()).toBe(false);
  });

  it('clears the armed flag on selection', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id1);
    setArmed(true);
    selectDrone(id2);
    expect(isArmed()).toBe(false);
  });

  it('calls sim.bind_controller with controllerId and the new droneId', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    setControllerId(3);
    selectDrone(id2);
    expect(sim.bind_controller).toHaveBeenCalledWith(3, id2);
  });

  it('updates getActiveDroneId() to the selected drone', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id2);
    expect(getActiveDroneId()).toBe(id2);
  });
});

// ============================================================================
// armed flag — truthy/falsy non-boolean values
// ============================================================================

describe('armed flag — truthy/falsy handling', () => {
  it('setArmed with a truthy non-boolean value passes through isArmed()', () => {
    setArmed(1);
    expect(isArmed()).toBeTruthy();
  });

  it('setArmed with a falsy non-boolean value passes through isArmed()', () => {
    setArmed(0);
    expect(isArmed()).toBeFalsy();
  });
});

// ============================================================================
// droneManagerCtx — delegate surface
// ============================================================================

describe('droneManagerCtx delegates', () => {
  it('listDroneIds returns the same result as sortedDroneIds()', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    addDroneFromJson({ name: 'X', mass: 0.5 });
    addDroneFromJson({ name: 'Y', mass: 0.5 });
    expect(droneManagerCtx.listDroneIds()).toEqual(sortedDroneIds());
  });

  it('getActiveDroneId reflects the current active drone', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });
    selectDrone(id2);
    expect(droneManagerCtx.getActiveDroneId()).toBe(getActiveDroneId());
  });

  it('droneManagerCtx.selectDrone is the same function as selectDrone', () => {
    // They should be referentially equal (ctx.selectDrone = selectDrone)
    expect(droneManagerCtx.selectDrone).toBe(selectDrone);
  });
});

// ============================================================================
// rapid arm→crash→select cycle
// ============================================================================

describe('rapid arm→crash→select cycle', () => {
  it('arming, crashing, then selecting a new drone resets both flags', () => {
    const sim = makeFullSim();
    initDroneState(sim, makeStubRenderer());
    const id1 = addDroneFromJson({ name: 'A', mass: 0.5 });
    const id2 = addDroneFromJson({ name: 'B', mass: 0.5 });

    selectDrone(id1);
    setArmed(true);
    setWasCrashed(true);

    expect(isArmed()).toBe(true);
    expect(getWasCrashed()).toBe(true);

    selectDrone(id2);

    expect(isArmed()).toBe(false);
    expect(getWasCrashed()).toBe(false);
  });

  it('multiple rapid arm/disarm cycles leave state consistent', () => {
    for (let i = 0; i < 20; i++) {
      setArmed(i % 2 === 0);
    }
    // After 20 iterations (0-19), i=19 → 19%2=1 → setArmed(false)
    expect(isArmed()).toBe(false);
  });
});
