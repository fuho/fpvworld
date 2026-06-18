// Pure math/geometry helpers extracted from the procedural world-asset library.
//
// All exports in this module are THREE-free: they depend only on numbers and
// plain arrays so they can be imported in any context — physics workers, tests,
// server-side generation — without pulling in a WebGL runtime.
//
// The same functions are used internally by the asset generators via
// ./assets/_kit.js; this file provides a stable, named public surface for
// callers who only need the math layer.

export {
  // Seeded pseudo-random number generator (mulberry32).
  // makeRng(seed) → () → float in [0, 1)
  makeRng,

  // Uniform random value in [lo, hi).
  // range(rng, lo, hi) → float
  range,

  // Coordinate-frame conversion: three.js local (y-up) → physics local (z-up).
  // threeToPhys(x, y, z) → [x, -z, y]
  threeToPhys,

  // Transform an array of asset-local physics-frame colliders by a world
  // placement (position, yaw, uniform scale).
  // placeColliders(colliders, pos, yaw?, scale?) → colliders[]
  placeColliders,

  // Hyperboloid radius profile for cooling-tower silhouettes.
  // hyperboloidR(t, waistFrac, waistR, topR, radius) → float
  // t ∈ [0,1]: 0 = base, 1 = crown.
  hyperboloidR,

  // Parabolic catenary sag interpolation for wire / cable spans.
  // catenaryY(from, to, sag, t) → y (three.js height at parameter t)
  catenaryY,
} from './assets/_kit.js';
