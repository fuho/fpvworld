# MapRecipeV2 and the runtime bake

## Ownership and invalidation

The recipe is the only editable source. A module worker owns a Rust Genesis and its checkpoints. A main-thread renderer owns disposable GPU resources and the current immutable bake. Physics takes a snapshot only at Test Fly. World coordinates are metres east x, north y, up h. Three uses (x,h,−y). The authoring raster starts at (−512,+512), row major, stride 257, pitch 4 m. Use index row × 257 + col. A change of domain or simulation semantics requires a new generator revision.

|Stage|Reads|Writes|First invalidation|
|---|---|---|---|
|A Tectonics|seed, frame, scale, uplift, ridge, uplift strokes|bed, cover, strata|Any A input|
|B Erosion and water|A, age, rain, resistance, wind, erosion mask, final sculpt|eroded bed, flow, lake levels and incised channels|B input, or A. Preview may rebuild cheap A|
|C Ecology|B, moisture, forest, exposure|habitat, fertility, splats, candidate tree sites|Climate masks or B|
|D Growth|C, exclusions, centers, population and growth|suitability peaks, settlement demands|Site edits or C|
|E Infrastructure|D and B|routes, bridge decks, tunnel proposals, graded copy|D or road preferences|
|F Parcels|E and C|buildings, tree exclusions, final instances|E or style|
|G Surface|C, E, ordered material strokes|GPU blend atlas|Affected texels only on stroke|
|H Bake|B through G|TerrainSpec, draw batches, colliders|Only affected artifacts|

Each dirty row invalidates its consumers. B runs in small batches with a transferable height preview. Newer revisions supersede older results. Cache B independently of D through F, which can run together on each placement. Always grade a copy and protect wet cells. G survives every rebuild. A material dab should update within 50 ms, a seed edit within 200 ms at the reference size. These are targets. For the prototype recomputing C–F together is acceptable if measured. Continuous authoring must never accumulate earthworks or couple rainfall to render frame rate.

## Wire contract

MapRecipeV2 example with explicit centers (an empty sites array requests automatic suggestions).

```json
{
  "version":2, "seed":42, "frame":"valley", "scale":1, "uplift":1, "ridge":1,
  "age":8, "rain":1, "resistance":1, "wind":0.3, "direction":45,
  "forest":1, "growth":0.8,
  "sites":[{"x":64,"y":128,"kind":"village","population":80,"speed":1,"locked":true,"style":"local","radius":130,"reuse":0.55}],
  "strokes":[{"layer":"gravel","radius":12,"points":[[12,40],[16,39]]}]
}
```

Seed is u32. Frame is valley, island or continental. Scale is relative wavelength, uplift and ridge are relief multipliers, age an integer iteration count, rain a runoff multiplier, resistance scales weathering resistance, wind is relative entrainment, direction degrees from east toward north. Forest is a density multiplier. Growth is normalized elapsed time. Sites have a target population, local rate and kind (hamlet, village, harbor, yard, outpost). Lock protects a center from movement. Style selects local, timber, brick or limewash. Radius sets a frontage limit in metres. Reuse discounts existing trunk edges. The defaults for older recipes are local, 130 m and 0.55. A transient suggest flag requests additional sites around locked centers and is consumed when the bake returns. Points are ordered metre pairs. Surface layers grass, gravel, sand, meadow, rock, mud, asphalt and erase composite in order. Other strokes are stage inputs (raise/lower, uplift, erosion, moisture, no-build and forest). Bound arrays and validate finite numbers, enums, ranges and version before allocating. Save sparse strokes and explicit controls, never cached fields. Pin the generator alongside saved courses when introducing incompatible changes.

|Field|In-memory type per sample|Invariant|
|---|---|---|
|bedrock_h, sediment_h, graded_h|f32 × 3|Absolute bed plus nonnegative cover gives ground before engineering|
|hardness, moisture, soil_fertility, exposure, insolation, suitability, road_cost|f32 × 7|Unit factors except positive traversal cost|
|surface_h, water_depth, flow_accum|f32 × 3|Physical head, positive depth and rainfall equivalents. Depth can be derived|
|receiver, flood_order|u32 × 2|Edge outlets self-reference, others point earlier|
|biome, tunnel_mask|u8 × 2|Habitat id and portal flags, zero mask until bore support|
|splat_weights|two RGBA8 planes|grass/gravel/sand/meadow and rock/mud/asphalt/reserved, normalized in shader|

The slice derives water depth and splat weights on demand, uses an implicit zero tunnel mask and stores environmental factors as attributes. The worker transfers the following arrays, each with a separate buffer.

|Buffer|Float32 layout|
|---|---|
|ground, water, flow, hardness|One plane each, 66,049 elements in authoring order|
|layers|Eight interleaved components per sample, moisture, fertility, insolation, wind exposure, suitability, cost, slope and biome id|
|trees|Six components per tree, x, y, biome, variation seed in [0,1), exposure and fertility|
|cover|Four components per grass or reed clump, x, y, height and variation seed|

Biome ids 0 through 5 mean bare, meadow, broadleaf, conifer, riparian and scrub. The plan JSON contains sites, roads (width, ordered dry runs and intervening bridges with endpoints a and b and absolute top), houses (center, yaw in radians from east, width, depth, kind, style, seed) and tunnels (pairs of potential portal points). It remains worker output. Only the recipe travels to disk.

The importer accepts scale 0.4–3, uplift 0.1–2, ridge 0–2, age 0–48, rain 0–2, resistance 0–1.5, wind 0–2, direction 0–360, forest 0–2, growth 0–1, up to 12 sites with population 5–220, speed 0.1–2, radius 30–220 m and reuse 0–0.9. The file cap is 4 MB, with at most 1,024 strokes of radius 1–96 m and 50,000 points total. Bounds are inclusive.

For TerrainSpec reverse rows of both ground and the optional water surface once. Existing maps retain bilinear sampling and disk/rectangle splashes. For v2 use the rendered triangle diagonal for contacts. Emit box and capsule shapes in physics coordinates with the same transforms as the instance batches. Send to Race can consume a baked MapDoc via mapDocToWorldPayload after adding two authored gates. Full race parity also needs a versioned recipe in the world envelope, async regeneration before countdown, and dispatch to the same batch builder instead of the legacy object list. Avoid silently exporting an empty village. Test Fly is the first consumer.

## Engineering and runtime target

Use slope-sensitive shortest paths on dry nodes. Consider straight bank-to-bank edges only if dry endpoints, level deck, viable approaches and clearance exist. Keep tunnel proposals separate from built edges. Production bores need two portal polygons, locally retriangulated aprons, watertight rings with inner normals, walls, floor, ceiling, collars and lighting transitions. Keep the hillside over the interior. Store a tile-to-segment index and a signed swept cross section. A z-aware Rust contact query must skip terrain penetration **only** inside the bore and portal approach, checking lining and floor colliders there. Terrain::height_at alone cannot describe stacked surfaces. Test roof landing, side impact, both entrances, swept high-speed passage and adjacent surface contacts before enabling tunnel edges.

At 1280 × 720, DPR capped at 1 for the reference run, target ≤80 visible submissions and ≤600k triangles (terrain and water 170k, vegetation 320k, settlements and structures 90k, margin 20k). Aim for ≤4 ms CPU including physics and ≤12 ms GPU. Track p50/p95 interval and missed frames. Bound resident geometry and textures to 128 MiB plus 96 MiB CPU for a 1–4 km² landscape. Reuse shared geometries and materials, dispose replaced buffers. Prefer static painted contact shading over repeated shadow passes. Blend seven ground colors with fine world-space grain. Weight projections by powered absolute normal. Upgrade to mipmapped texture arrays with only dominant layers sampled per fragment. Beyond 1 km² use 32-cell quadtree patches, matched edges and camera-distance morph, pin full detail near the ground and portals.

Group branches, crowns, house walls, windows and roofs by topology, encode transform and tint per instance. Use a trim atlas when adding shutters, lintels and stone. Target near trees below 65 m, simplified clustered crowns to 220 m, then octahedral atlas with 10% dither overlap and hysteresis per tile. Preserve trunk collision at every distance. Trim far overdraw before sacrificing near-ground detail.

## Workspace

```
World studio    seed / load / save / undo                     Test Fly
Terrain | Water | Ecology | Settlements | Paint     layer ▾
[stage inspector]         orbit, pan, zoom, click to place
  macro controls          aerial / valley / street / grove
  ▸ advanced              pinned site and brush feedback
  selected seed
  growth timeline         generation ms / FPS / counts
```

Keep one small inspector open. Inspect elevation, hardness, flow, fertility, suitability and route cost independently of the current tool. Suggest sites, materialize suggestions on the first direct edit, and allow return to automatic placement. Undo recipes, including entire strokes. Hide authoring controls in flight, show altitude above ground and restore the exact orbit on Escape.
