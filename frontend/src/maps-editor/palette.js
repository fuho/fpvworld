/**
 * palette.js — Object palette panel for the Map Editor.
 *
 * Renders a list of generator buttons in a floating panel.
 * Tracks which generator is currently active.
 */

import { createTree, createRocks, createRockStrata } from '../assets/nature.js';
import { createBuilding, createContainer } from '../assets/structures.js';
import { createSquareGate, createHoopGate, createFlagPylon } from '../assets/race.js';
import { createCrate, createFencePanel, createLampPost, createTyreStack } from '../assets/props.js';

import {
  createBarrels, createBandoWall, createCar, createTractor, createExcavator, createBus,
  createConcreteColumn, createDebrisPile, createDiveTube, createDock, createDumpster,
  createFence, createHayBales, createLaunchSignpost, createLighthouse, createMetalGirder,
  createPalmTree, createPallets, createPipeTunnel, createRustedPipe, createSmallBoat,
  createTrafficCones, createWarehouseShell, createWaterTower, createBridge,
  createAntennaTower, createSmokestack, createCrane, createGantryCrane,
} from '../world-assets.js';
import { applyGateOrientation, createGateMesh } from '../gate-mesh-factory.js';
import {
  createLivingWorldBuilding,
  createLivingWorldBridge,
  createLivingWorldRiver,
  createLivingWorldRoad,
  createLivingWorldPlaza,
} from '../assets/living-world.js';

function raceFrame(seed, params) {
  const mesh = createGateMesh(params, { index: seed, themeColor: params.theme });
  // Parent applies the object's placement yaw. Retain the local bank and tilt.
  applyGateOrientation(mesh, params);
  return { group: mesh, colliders: [] };
}

const builtIns = {
  race_frame: raceFrame, car: createCar, tractor: createTractor, excavator: createExcavator,
  bus: createBus, launch_signpost: createLaunchSignpost, water_tower: createWaterTower,
  pipe_tunnel: createPipeTunnel, dive_tube: createDiveTube, bando_wall: createBandoWall,
  concrete_column: createConcreteColumn, warehouse_shell: createWarehouseShell,
  debris_pile: createDebrisPile, metal_girder: createMetalGirder, rusted_pipe: createRustedPipe,
  barrels: createBarrels, pallets: createPallets, dumpster: createDumpster,
  traffic_cones: createTrafficCones, perimeter_fence: createFence, lighthouse: createLighthouse,
  dock: createDock, small_boat: createSmallBoat, palm_tree: createPalmTree,
  hay_bales: createHayBales, bridge: createBridge, antenna_tower: createAntennaTower,
  smokestack: createSmokestack, crane: createCrane, gantry_crane: createGantryCrane,
  rock_strata: createRockStrata,
  living_world_building: createLivingWorldBuilding,
  living_world_bridge: createLivingWorldBridge,
  living_world_river: createLivingWorldRiver,
  living_world_road: createLivingWorldRoad,
  living_world_plaza: createLivingWorldPlaza,
};

// ---------------------------------------------------------------------------
// Generator registry
// ---------------------------------------------------------------------------

const GENERATORS = [
  { id: 'tree',          fn: createTree,          label: 'Tree'          },
  { id: 'palm_tree',     fn: createPalmTree,      label: 'Palm Tree'     },
  { id: 'rocks',         fn: createRocks,         label: 'Rocks'         },
  { id: 'hay_bales',     fn: createHayBales,      label: 'Hay Bales'     },
  { id: 'building',      fn: createBuilding,      label: 'Building'      },
  { id: 'container',     fn: createContainer,     label: 'Container'     },
  { id: 'car',           fn: createCar,           label: 'Car'           },
  { id: 'tractor',       fn: createTractor,       label: 'Tractor'       },
  { id: 'excavator',     fn: createExcavator,     label: 'Excavator'     },
  { id: 'bus',           fn: createBus,           label: 'Bus'           },
  { id: 'lighthouse',    fn: createLighthouse,    label: 'Lighthouse'    },
  { id: 'dock',          fn: createDock,          label: 'Wooden Pier'   },
  { id: 'small_boat',    fn: createSmallBoat,     label: 'Boat'          },
  { id: 'water_tower',   fn: createWaterTower,    label: 'Water Tower'   },
  { id: 'bridge',        fn: createBridge,        label: 'Bridge'        },
  { id: 'smokestack',    fn: createSmokestack,    label: 'Smokestack'    },
  { id: 'crane',         fn: createCrane,         label: 'Tower Crane'   },
  { id: 'gantry_crane',  fn: createGantryCrane,   label: 'Gantry Crane'  },
  { id: 'square_gate',   fn: createSquareGate,    label: 'Square Gate'   },
  { id: 'hoop_gate',     fn: createHoopGate,      label: 'Hoop Gate'     },
  { id: 'flag_pylon',    fn: createFlagPylon,     label: 'Flag Pylon'    },
  { id: 'crate',         fn: createCrate,         label: 'Crate'         },
  { id: 'fence',         fn: createFencePanel,    label: 'Fence'         },
  { id: 'lamp_post',     fn: createLampPost,      label: 'Lamp Post'     },
  { id: 'tyre_stack',    fn: createTyreStack,     label: 'Tyre Stack'    },
  { id: 'living_world_building', fn: createLivingWorldBuilding, label: 'LW Building' },
  { id: 'living_world_bridge',   fn: createLivingWorldBridge,   label: 'LW Bridge'   },
];

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let _panel = null;
let _activeIndex = -1;   // index into GENERATORS, or -1 for none

// ---------------------------------------------------------------------------
// Public: buildPalette
// ---------------------------------------------------------------------------

/**
 * Inject the palette panel into `container`.
 * @param {HTMLElement} container
 */
export function buildPalette(container) {
  if (_panel) dispose();

  _panel = document.createElement('div');
  _panel.id = 'object-palette';
  _panel.dataset.editorUi = '1';  // hidden during Test Fly with the rest of the chrome
  Object.assign(_panel.style, {
    position: 'absolute',
    right: '8px',
    top: '8px',
    background: 'rgba(20,23,28,0.92)',
    border: '1px solid #2a2f38',
    borderRadius: '6px',
    padding: '8px',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    zIndex: '10',
    minWidth: '132px',
    maxHeight: 'calc(100vh - 100px)',
    overflowY: 'auto',
    fontFamily: "'SF Mono', 'Menlo', monospace",
    fontSize: '12px',
    color: '#c9d1d9',
  });

  const title = document.createElement('div');
  Object.assign(title.style, {
    fontSize: '10px',
    color: '#6e7681',
    textTransform: 'uppercase',
    letterSpacing: '1.5px',
    paddingBottom: '4px',
    borderBottom: '1px solid #2a2f38',
    marginBottom: '2px',
  });
  title.textContent = 'Objects';
  _panel.appendChild(title);

  GENERATORS.forEach((gen, i) => {
    const btn = document.createElement('button');
    Object.assign(btn.style, {
      background: 'transparent',
      border: '1px solid #2a2f38',
      borderRadius: '4px',
      color: '#c9d1d9',
      padding: '4px 8px',
      cursor: 'pointer',
      textAlign: 'left',
      fontFamily: 'inherit',
      fontSize: 'inherit',
      transition: 'background 0.1s',
    });
    btn.textContent = gen.label;
    btn.dataset.genIndex = String(i);

    btn.addEventListener('click', () => {
      _activeIndex = i;
      _updateButtonStyles();
    });

    btn.addEventListener('mouseenter', () => {
      if (_activeIndex !== i) btn.style.borderColor = '#19f0a5';
    });
    btn.addEventListener('mouseleave', () => {
      if (_activeIndex !== i) btn.style.borderColor = '#2a2f38';
    });

    _panel.appendChild(btn);
  });

  container.appendChild(_panel);
}

// ---------------------------------------------------------------------------
// Public: getActiveGenerator
// ---------------------------------------------------------------------------

/**
 * @returns {{ id: string, fn: Function } | null}
 */
export function getActiveGenerator() {
  if (_activeIndex < 0 || _activeIndex >= GENERATORS.length) return null;
  return GENERATORS[_activeIndex];
}

/**
 * Human-readable label for a generator id (e.g. 'square_gate' → 'Square Gate').
 * Falls back to the raw id for unknown generators.
 * @param {string} id
 * @returns {string}
 */
export function generatorLabel(id) {
  const g = GENERATORS.find(x => x.id === id);
  return g ? g.label : (id ?? 'Object');
}

/**
 * Generator function for an id (used to re-spawn saved objects on load).
 * @param {string} id
 * @returns {Function | null}
 */
export function generatorFn(id) {
  const g = GENERATORS.find(x => x.id === id);
  return g ? g.fn : (builtIns[id] ?? null);
}

// ---------------------------------------------------------------------------
// Public: dispose
// ---------------------------------------------------------------------------

export function dispose() {
  if (_panel && _panel.parentElement) {
    _panel.parentElement.removeChild(_panel);
  }
  _panel = null;
  _activeIndex = -1;
}

// ---------------------------------------------------------------------------
// Private: update button styles to reflect active selection
// ---------------------------------------------------------------------------

function _updateButtonStyles() {
  if (!_panel) return;
  const buttons = _panel.querySelectorAll('button[data-gen-index]');
  buttons.forEach(btn => {
    const i = Number(btn.dataset.genIndex);
    if (i === _activeIndex) {
      btn.style.background = '#19f0a5';
      btn.style.color = '#07140f';
      btn.style.borderColor = '#19f0a5';
    } else {
      btn.style.background = 'transparent';
      btn.style.color = '#c9d1d9';
      btn.style.borderColor = '#2a2f38';
    }
  });
}
