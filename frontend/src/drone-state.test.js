// Unit tests for drone-state.js
//
// Covers the pure-function and lightweight-state surface of drone-state.js.
// Functions tested here either require no sim (pure math, simple flags) or
// accept a minimal mock sim. We deliberately stay away from the full
// selectDrone / applyActiveConfig paths that lean on DOM panels.
//
//   spawnX              — deterministic spawn-slab geometry (pure math)
//   armed flag          — setArmed/isArmed; fundamental flight safety flag
//   wasCrashed flag     — setWasCrashed/getWasCrashed; one-shot crash flash
//   controllerId        — setControllerId/getControllerId; TX-to-drone binding
//   getBaselineConfig   — deep-clone isolation: panel edits must not corrupt
//                         the stored factory reset baseline
//   addDroneFromJson    — registers a config and exposes it via getBaselineConfig;
//                         returns null when the drone cap is reached
//   sortedDroneIds      — returns ids sorted ascending (not HashMap order);
//                         result is cached until membership changes
//   droneManagerCtx     — getDroneName falls back to "Drone {id}" gracefully

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  initDroneState,
  spawnX,
  isArmed, setArmed,
  getWasCrashed, setWasCrashed,
  getControllerId, setControllerId,
  getBaselineConfig,
  addDroneFromJson,
  sortedDroneIds,
  droneManagerCtx,
} from './drone-state.js';

// ---------------------------------------------------------------------------
// Sim stub factory — provide exactly the methods each test needs.
// ---------------------------------------------------------------------------
function makeFullSim({ droneList = [], configOverride = null } = {}) {
  let nextId = droneList.length ? Math.max(...droneList) + 1 : 1;
  const drones = [...droneList];
  return {
    get drones() { return drones; },
    drone_count: vi.fn(() => drones.length),
    list_drones: vi.fn(() => [...drones]),
    add_drone_from_json: vi.fn((_json) => {
      const id = nextId++;
      drones.push(id);
      return id;
    }),
    get_drone_config: vi.fn((id) => configOverride ?? { name: `Drone${id}`, mass: 0.5, nested: { pid: { p: 50 } } }),
    set_drone_position: vi.fn(),
    get_launch_pad: vi.fn(() => ({ top_m: 0.2 })),
    disarm_drone: vi.fn(),
    bind_controller: vi.fn(),
  };
}

const stubRenderer = {
  addDrone: vi.fn(),
  removeDrone: vi.fn(),
};

// ---------------------------------------------------------------------------
// Reset the publicly-settable module-level state before every test so tests
// don't bleed into each other.
// ---------------------------------------------------------------------------
beforeEach(() => {
  setArmed(false);
  setWasCrashed(false);
  setControllerId(0);
});

// ============================================================================
// spawnX — spawn slab geometry
// ============================================================================

describe('spawnX', () => {
  it('drone 0 spawns at the leftmost slab position (-3.5 m)', () => {
    expect(spawnX(0)).toBeCloseTo(-3.5, 5);
  });

  it('drone 8 spawns at the rightmost slab position (+3.5 m)', () => {
    // -3.5 + 8 * 0.875 = 3.5
    expect(spawnX(8)).toBeCloseTo(3.5, 5);
  });

  it('adjacent slots are exactly 0.875 m apart', () => {
    expect(spawnX(1) - spawnX(0)).toBeCloseTo(0.875, 5);
    expect(spawnX(5) - spawnX(4)).toBeCloseTo(0.875, 5);
  });

  it('9-slot row fits ids 0-8 without any positions overlapping', () => {
    const positions = Array.from({ length: 9 }, (_, i) => spawnX(i));
    for (let i = 0; i < positions.length - 1; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        expect(Math.abs(positions[i] - positions[j])).toBeGreaterThan(0.5);
      }
    }
  });

  it('id 9 wraps via modulo back to slot 0', () => {
    expect(spawnX(9)).toBeCloseTo(spawnX(0), 5);
  });

  it('id 10 wraps via modulo back to slot 1', () => {
    expect(spawnX(10)).toBeCloseTo(spawnX(1), 5);
  });
});

// ============================================================================
// armed flag — fundamental flight safety flag
// ============================================================================

describe('armed flag', () => {
  it('starts false (beforeEach resets it)', () => {
    expect(isArmed()).toBe(false);
  });

  it('setArmed(true) → isArmed() true', () => {
    setArmed(true);
    expect(isArmed()).toBe(true);
  });

  it('setArmed(false) → isArmed() false', () => {
    setArmed(true);
    setArmed(false);
    expect(isArmed()).toBe(false);
  });

  it('alternating set/clear tracks correctly', () => {
    setArmed(true);
    expect(isArmed()).toBe(true);
    setArmed(false);
    expect(isArmed()).toBe(false);
    setArmed(true);
    expect(isArmed()).toBe(true);
  });
});

// ============================================================================
// wasCrashed flag — one-shot crash flash, cleared on drone selection
// ============================================================================

describe('wasCrashed flag', () => {
  it('starts false (beforeEach resets it)', () => {
    expect(getWasCrashed()).toBe(false);
  });

  it('setWasCrashed(true) → getWasCrashed() true', () => {
    setWasCrashed(true);
    expect(getWasCrashed()).toBe(true);
  });

  it('can be cleared back to false (simulates per-drone re-arm on selection)', () => {
    setWasCrashed(true);
    setWasCrashed(false);
    expect(getWasCrashed()).toBe(false);
  });

  it('survives a disarm: wasCrashed is independent of the armed flag', () => {
    setArmed(true);
    setWasCrashed(true);
    setArmed(false);
    // The crash-flash flag must persist even after disarming.
    expect(getWasCrashed()).toBe(true);
  });
});

// ============================================================================
// controllerId — maps the TX gamepad to the active drone
// ============================================================================

describe('controllerId', () => {
  it('starts at 0 (beforeEach resets it)', () => {
    expect(getControllerId()).toBe(0);
  });

  it('setControllerId / getControllerId round-trips', () => {
    setControllerId(3);
    expect(getControllerId()).toBe(3);
  });

  it('overwriting the id takes effect immediately', () => {
    setControllerId(1);
    setControllerId(7);
    expect(getControllerId()).toBe(7);
  });
});

// ============================================================================
// getBaselineConfig — deep-clone isolation
// ============================================================================

describe('getBaselineConfig', () => {
  it('returns undefined for an id that was never registered', () => {
    expect(getBaselineConfig(9999)).toBeUndefined();
  });

  it('mutating the returned clone does NOT corrupt the stored baseline', () => {
    // Register a drone so the baseline is stored via addDroneFromJson.
    const originalConfig = { name: 'TestDrone', mass: 0.5, nested: { pid: { p: 50 } } };
    const sim = makeFullSim({ configOverride: originalConfig });
    initDroneState(sim, stubRenderer);

    const droneId = addDroneFromJson({ name: 'TestDrone', mass: 0.5, nested: { pid: { p: 50 } } });
    expect(droneId).not.toBeNull();

    // First read: mutate the returned copy aggressively.
    const copy1 = getBaselineConfig(droneId);
    copy1.mass = 9999;
    copy1.nested.pid.p = 0;

    // Second read: the baseline must be unaffected.
    const copy2 = getBaselineConfig(droneId);
    expect(copy2.mass).toBe(0.5);
    expect(copy2.nested.pid.p).toBe(50);
  });

  it('each getBaselineConfig call returns a new object (no aliasing)', () => {
    const sim = makeFullSim({ configOverride: { name: 'Alias', mass: 1 } });
    initDroneState(sim, stubRenderer);
    const droneId = addDroneFromJson({ name: 'Alias', mass: 1 });

    const a = getBaselineConfig(droneId);
    const b = getBaselineConfig(droneId);
    expect(a).not.toBe(b); // different object references
  });
});

// ============================================================================
// addDroneFromJson — registers config; enforces MAX_DRONES cap
// ============================================================================

describe('addDroneFromJson', () => {
  it('returns a numeric droneId on success', () => {
    const sim = makeFullSim();
    initDroneState(sim, stubRenderer);
    const id = addDroneFromJson({ name: 'TestDrone', mass: 0.5 });
    expect(typeof id).toBe('number');
  });

  it('returns null when the drone cap (MAX_DRONES) is already reached', () => {
    // MAX_DRONES is imported by drone-manager-panel; expose it via a
    // saturated sim (drone_count returns a large number).
    const sim = makeFullSim();
    sim.drone_count = vi.fn(() => 9); // MAX_DRONES = 9 per drone-manager-panel.js
    initDroneState(sim, stubRenderer);
    expect(addDroneFromJson({ name: 'ExtraDrone', mass: 0.5 })).toBeNull();
  });

  it('stores the config in the baseline so getBaselineConfig returns it', () => {
    const cfg = { name: 'Stored', mass: 0.75, nested: { pid: { p: 30 } } };
    const sim = makeFullSim({ configOverride: cfg });
    initDroneState(sim, stubRenderer);
    const id = addDroneFromJson(cfg);
    const baseline = getBaselineConfig(id);
    expect(baseline).not.toBeUndefined();
    expect(baseline.name).toBe('Stored');
    expect(baseline.mass).toBe(0.75);
  });
});

// ============================================================================
// sortedDroneIds — ascending sort over HashMap-unordered list_drones()
//
// The module caches the sorted result in sortedIdsCache (module-level) and
// only invalidates it via the internal invalidateSortedIds(), which is called
// by registerNewDrone and removeDroneById. initDroneState does NOT invalidate
// the cache — real usage calls it once at startup, then drones are added/removed
// through the public API which invalidates automatically.
//
// Test strategy: call initDroneState once for this describe block, verify the
// sort on the cold-cache first call, then verify cache stability on subsequent
// calls — both without and with an added drone that triggers invalidation.
// ============================================================================

describe('sortedDroneIds', () => {
  let sim;

  // Each test in this block needs its own fresh sim so addDroneFromJson can
  // invalidate the cache through the real code path. We call initDroneState
  // inside each test rather than in beforeEach to make the ordering explicit.

  it('sorts an unsorted list_drones() result into ascending order', () => {
    sim = makeFullSim({ droneList: [3, 1, 2] });
    initDroneState(sim, stubRenderer);
    expect(sortedDroneIds()).toEqual([1, 2, 3]);
  });

  it('is stable: two consecutive calls return the same array reference', () => {
    // Same sim as previous test — cache is warm from the first call.
    const first = sortedDroneIds();
    const second = sortedDroneIds();
    expect(first).toBe(second); // same reference = cached
  });

  it('returns only the ids that list_drones() reports, sorted', () => {
    sim = makeFullSim({ droneList: [3, 1, 2] });
    initDroneState(sim, stubRenderer);
    // Force a cold cache read on the new sim by adding a drone — this calls
    // invalidateSortedIds() internally so the next sortedDroneIds() re-queries.
    addDroneFromJson({ name: 'X', mass: 0.5 }); // registers id=4 → drones=[3,1,2,4]
    const ids = sortedDroneIds();
    // The sorted result must equal list_drones() sorted ascending.
    const expected = [...sim.drones].sort((a, b) => a - b);
    expect(ids).toEqual(expected);
  });

  it('adding a drone invalidates the cache (result grows by one)', () => {
    // The sim here is the same module-level instance as the previous tests; the
    // cache may hold a result from the previous test's addDroneFromJson call.
    // What we can reliably verify: after one more addDroneFromJson the cache is
    // invalidated and the new call returns a larger set than before.
    const countBefore = sortedDroneIds().length;
    addDroneFromJson({ name: 'Extra', mass: 0.5 }); // invalidates cache
    const after = sortedDroneIds(); // re-queries list_drones()
    expect(after.length).toBeGreaterThan(countBefore);
  });
});

// ============================================================================
// droneManagerCtx.getDroneName — fallback naming contract
// ============================================================================

describe('droneManagerCtx.getDroneName', () => {
  it('falls back to "Drone {id}" when no config is registered for that id', () => {
    expect(droneManagerCtx.getDroneName(42)).toBe('Drone 42');
  });

  it('falls back for id 0 (default active drone before any registration)', () => {
    expect(droneManagerCtx.getDroneName(0)).toBe('Drone 0');
  });

  it('returns the registered name when a drone has been added', () => {
    const sim = makeFullSim({ configOverride: { name: 'MyQuad', mass: 0.3 } });
    initDroneState(sim, stubRenderer);
    const id = addDroneFromJson({ name: 'MyQuad', mass: 0.3 });
    // droneConfigs.get(id)?.name is 'MyQuad' after registerNewDrone stores it.
    expect(droneManagerCtx.getDroneName(id)).toBe('MyQuad');
  });
});
