import * as assets from './world-assets.js';

// --- registry: every generator + its category + how to invoke it -------------
// Most generators are createX(seed, params). A couple need bespoke args; those
// carry a `make(seed)` override. Category drives the sidebar grouping.
const fixed = new Set(['createWireSpan', 'createLaunchSignpost', 'createLakeSurface', 'createStreetlight']);
export const REG = [
  // original 16
  ['createTree', 'nature'],
  ['createRocks', 'nature'],
  ['createRockStrata', 'nature'],
  ['createGrassField', 'nature'],
  ['createHayBales', 'nature'],
  ['createBuilding', 'buildings'],
  ['createContainer', 'buildings'],
  ['createCar', 'vehicles'],
  ['createTractor', 'vehicles'],
  ['createExcavator', 'vehicles'],
  ['createBus', 'vehicles'],
  ['createPowerPole', 'infrastructure'],
  ['createWireSpan', 'infrastructure', () => assets.createWireSpan([-5, 6, 0], [5, 6, 0], { sag: 1.0 })],
  ['createFence', 'infrastructure'],
  ['createWaterTower', 'infrastructure'],
  ['createLaunchSignpost', 'infrastructure'],
  ['createBridge', 'infrastructure'],
  ['createPipeTunnel', 'infrastructure'],
  ['createStreetlight', 'infrastructure'],
  ['createSquareGate', 'race'],
  ['createFlagPylon', 'race'],
  // sprint blitz: race & freestyle
  ['createHoopGate', 'race'],
  ['createLadderGate', 'race'],
  ['createLimboGate', 'race'],
  ['createSlalomFlag', 'race'],
  ['createStartFinishArch', 'race'],
  ['createPylonGate', 'race'],
  ['createCheckpointBanner', 'race'],
  ['createBandoWall', 'freestyle'],
  ['createDiveTube', 'freestyle'],
  // verticality
  ['createChimney', 'verticality'],
  ['createSmokestack', 'verticality'],
  ['createAntennaTower', 'verticality'],
  ['createGantryCrane', 'verticality'],
  ['createCrane', 'verticality'],
  ['createWindTurbine', 'verticality'],
  ['createDutchWindmill', 'verticality'],
  ['createGrainSilo', 'verticality'],
  ['createCoolingTower', 'verticality'],
  // dressing
  ['createCrate', 'dressing'],
  ['createTyreStack', 'dressing'],
  ['createFencePanel', 'infrastructure'],
  ['createLampPost', 'infrastructure'],
  ['createBarrels', 'dressing'],
  ['createPallets', 'dressing'],
  ['createDumpster', 'dressing'],
  ['createBillboard', 'dressing'],
  ['createRoadSign', 'dressing'],
  ['createBush', 'dressing'],
  ['createPicnicTable', 'dressing'],
  ['createTrafficCones', 'dressing'],
  ['createBollards', 'dressing'],
  // island / water
  ['createLakeSurface', 'island', () => assets.createLakeSurface()],
  ['createPalmTree', 'island'],
  ['createDock', 'island'],
  ['createSmallBoat', 'island'],
  ['createLighthouse', 'island'],
  ['createChannelBuoy', 'island'],
  // bando / warehouse
  ['createConcreteColumn', 'bando'],
  ['createMetalGirder', 'bando'],
  ['createWarehouseShell', 'bando',
    (s) => assets.createWarehouseShell(s, { w: 20, d: 30, wallH: 7 })],
  ['createRustedPipe', 'bando'],
  ['createDebrisPile', 'bando'],
].filter(([fn]) => typeof assets[fn] === 'function')
 .map(([fn, category, make]) => ({
   fn, category, seeded: !fixed.has(fn), make: make ?? (seed => assets[fn](seed)),
   label: fn.replace(/^create/, '').replace(/([a-z])([A-Z])/g, '$1 $2'),
 }));

export const CAT_ORDER = ['race', 'freestyle', 'verticality', 'nature', 'buildings',
  'infrastructure', 'vehicles', 'dressing', 'island', 'bando'];
