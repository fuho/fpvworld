// Barrel for the procedural world-asset library. The generators are organised
// into category modules under ./assets/; this file preserves the original
// public import surface ( import { createTree, ... } from './world-assets.js' ).

export { makeRng, placeColliders } from './assets/_kit.js';
export * from './assets/nature.js';
export * from './assets/structures.js';
export * from './assets/infrastructure.js';
export * from './assets/race.js';
export * from './assets/freestyle.js';
export * from './assets/verticality.js';
export * from './assets/dressing.js';
export * from './assets/island.js';
export * from './assets/bando.js';
export * from './assets/props.js';
