import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initDroneState, flightChoices, prepareFlightDrone, saveFlightRoster, takeFlightRoster,
  addDroneFromLibrary, addDroneFromJson, applyActiveConfig, getBaselineConfig, getDroneConfig,
  selectDrone, removeDroneById, getActiveDroneId,
} from './drone-state.js';
import { listJsonDrones } from './drone-library.js';

function fresh() {
  const slots = new Map();
  let nextId = 0;
  const sim = {
    add_drone_from_json: json => { slots.set(nextId, JSON.parse(json)); return nextId++; },
    get_drone_config: id => structuredClone(slots.get(id)),
    set_drone_config: vi.fn((id, json) => slots.set(id, JSON.parse(json))),
    remove_drone: id => slots.delete(id),
    drone_count: () => slots.size,
    list_drones: () => [...slots.keys()],
    reset_drone: vi.fn(), disarm_drone: vi.fn(), bind_controller: vi.fn(),
    set_drone_position: vi.fn(), get_launch_pad: () => ({ top_m: .2 }),
  };
  initDroneState(sim, { addDrone: vi.fn(), removeDrone: vi.fn() });
  return sim;
}
function makeStore() {
  const map = new Map();
  return { setItem: (key, value) => map.set(key, value), getItem: key => map.get(key), removeItem: key => map.delete(key) };
}

const keys = listJsonDrones();
describe('Fly aircraft choices', () => {
  let sim;
  beforeEach(() => {
    sim = fresh();
    for (const key of keys.slice(0, 9)) addDroneFromLibrary(key, { stock: true });
  });
  it('previews every preset without running additional physics until selected', () => {
    const choices = flightChoices();
    expect(choices.map(c => c.key)).toEqual(keys);
    expect(choices[9].slot).toBe(9);
    expect(sim.set_drone_config).not.toHaveBeenCalled();
    const id = prepareFlightDrone(choices[9].id);
    expect(sim.reset_drone).toHaveBeenCalledWith(id);
    expect(sim.drone_count()).toBe(9);
    expect(getBaselineConfig(id).name).toBe(choices[9].config.name);
    expect(flightChoices().length).toBe(keys.length);
    expect(prepareFlightDrone(choices[9].id)).toBe(id);
    expect(sim.set_drone_config).toHaveBeenCalledTimes(1);
  });

  it('fills a free slot first and protects the active, tuned, builder and manager slots', () => {
    removeDroneById(8);
    removeDroneById(7);
    removeDroneById(6);
    addDroneFromJson({ name: 'Custom' });
    addDroneFromLibrary(keys[7]);
    expect(prepareFlightDrone(keys[9])).toBe(11);
    selectDrone(11);
    applyActiveConfig({ ...getDroneConfig(11), total_mass_g: 546 });
    selectDrone(5);
    expect(prepareFlightDrone(keys[10])).toBe(4);
    expect(getDroneConfig(11).total_mass_g).toBe(546);
    expect(getDroneConfig(9).name).toBe('Custom');
    expect(prepareFlightDrone('missing')).toBeNull();
  });

  it('never evicts custom slots if nothing can be replaced', () => {
    fresh();
    for (let i = 0; i < 9; i++) addDroneFromJson({ name: 'User ' + i });
    const previews = flightChoices().slice(9);
    expect(previews.map(c => c.key)).toEqual(keys);
    expect(previews.every(c => c.slot === null)).toBe(true);
    expect(prepareFlightDrone(keys[0])).toBeNull();
    expect(saveFlightRoster(keys[0], makeStore())).toBeNull();
    expect(prepareFlightDrone(8)).toBe(8);
  });

  it('distinguishes a factory preset from tuned or Builder quads with the same name', () => {
    const factory = getDroneConfig(0);
    applyActiveConfig({ ...factory, total_mass_g: 455 });
    removeDroneById(8);
    addDroneFromJson(factory);
    const matches = flightChoices().filter(c => c.config.name === factory.name);
    expect(matches.map(c => c.id)).toEqual([0, 9, keys[0]]);
    expect(matches.map(c => c.key)).toEqual([undefined, undefined, keys[0]]);
    expect(prepareFlightDrone(keys[0])).toBe(7);
    expect(getDroneConfig(7)).toEqual(factory);
    expect(getDroneConfig(0).total_mass_g).toBe(455);
  });

  it('applies a library pick only at the destination and retains Manager protection', () => {
    removeDroneById(8);
    addDroneFromLibrary(keys[8]);
    const before = flightChoices();
    const store = makeStore();
    const token = saveFlightRoster(keys[9], store);
    expect(flightChoices()).toEqual(before);
    expect(sim.set_drone_config).not.toHaveBeenCalled();
    fresh();
    expect(takeFlightRoster(token, store)).toBe(7);
    selectDrone(7);
    expect(flightChoices().slice(0, 9).map(c => c.key)).toEqual([...keys.slice(0, 7), keys[9], keys[8]]);
    expect(prepareFlightDrone(keys[10])).toBe(6);
  });

  it('can append a new preset to a short roster without repopulating removed slots', () => {
    removeDroneById(2);
    removeDroneById(3);
    const store = makeStore();
    const token = saveFlightRoster(keys[9], store);
    expect(sim.drone_count()).toBe(7);
    const destination = fresh();
    expect(takeFlightRoster(token, store)).toBe(7);
    expect(destination.drone_count()).toBe(8);
    expect(flightChoices()[7].key).toBe(keys[9]);
  });

  it('discards a partial transfer when the simulator rejects a config', () => {
    const store = makeStore();
    const token = saveFlightRoster(0, store);
    const destination = fresh();
    const add = destination.add_drone_from_json;
    destination.add_drone_from_json = vi.fn(add).mockImplementationOnce(add)
      .mockImplementationOnce(() => { throw new Error('Rejected'); });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(takeFlightRoster(token, store)).toBeNull();
      expect(destination.drone_count()).toBe(0);
      expect(takeFlightRoster(token, store)).toBeNull();
      const id = addDroneFromLibrary(keys[0], { stock: true });
      expect(getActiveDroneId()).toBe(id);
    } finally {
      log.mockRestore();
    }
  });

  it('transfers sparse slots, duplicate names, edits and the original reset value once', () => {
    removeDroneById(2);
    const id = addDroneFromJson(getDroneConfig(0));
    const baseline = getBaselineConfig(id);
    selectDrone(id);
    applyActiveConfig({ ...baseline, total_mass_g: 455 });
    const store = makeStore();
    const token = saveFlightRoster(id, store);
    fresh();
    expect(takeFlightRoster('other', store)).toBeNull();
    expect(takeFlightRoster(token, store)).toBe(8);
    expect(getDroneConfig(8).total_mass_g).toBe(455);
    expect(getBaselineConfig(8)).toEqual(baseline);
    expect(takeFlightRoster(token, store)).toBeNull();
  });

  it('permits a name fallback for stock quads and protects edits if storage is unavailable', () => {
    const blocked = { setItem() { throw new Error('full'); } };
    expect(saveFlightRoster(0, blocked)).toBe('');
    applyActiveConfig({ ...getDroneConfig(0), total_mass_g: 43 });
    expect(saveFlightRoster(0, blocked)).toBeNull();
    const before = flightChoices();
    expect(saveFlightRoster(keys[9], blocked)).toBeNull();
    expect(flightChoices()).toEqual(before);
    expect(takeFlightRoster('test', { getItem: () => 'garbled' })).toBeNull();
  });
});
