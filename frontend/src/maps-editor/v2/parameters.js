import { limits, defaults, siteDefaults } from './recipe.js';

export const tools = {
  brushSize: [1, 96, 1, 18],
  strength: [0.05, 4, 0.05, 1],
  falloff: [0.25, 4, 0.25, 1],
};

// One record per control. The first sentence doubles as the hover hint.
// The inspector and the reference read the same bounds and reset values.
const topics = `
@Terrain
frame|Landform|Select the base terrain model.|Valley follows a winding trough, island slopes into open sea and continental builds rolling inland relief.|Change this before placing towns. Check existing gates and the start pad after changing the underlying heights.
seed|Seed|Choose a repeatable landscape.|This drives terrain noise, local weather patterns and vegetation. Matching recipes reproduce the same world.|Shuffle tries another seed. Pin a result before exploring more variations.
width|Width|Set the east–west extent.|The world extends half this distance to either side of its center.|Use automatic spacing to fit the sample budget. Check the rounded dimensions before applying.|m
depth|Depth|Set the north–south extent.|Increasing depth adds more land along the valley axis.|Resize with an edge anchor to keep landmarks near that edge in place.|m
shape|Shape|Choose the map proportions.|Presets set width and depth together. Custom unlocks independent dimensions.|A square at twice the width has four times the terrain cells at fixed spacing.
spacing|Spacing|Set the distance between ground samples.|Smaller samples resolve narrower ridges and banks and cost more memory.|Choose Auto for a large map. The two sides must fit whole cells and at most 1,100,000 samples.|m
grid|Grid overlay|Display distance guides.|Use fixed metre intervals to measure features or show chunk seams to inspect terrain tiles.|The grid is an editor overlay and does not change placement or collisions.
uplift|Uplift|Scale the height of raised terrain.|Increasing uplift makes hills and ridges taller before erosion.|Compare Elevation and Slope. A fixed Drop can rescale much of this effect.|×
scale|Feature scale|Change the horizontal size of terrain features.|Larger values stretch the noise pattern into broader hills.|This preserves the map dimensions. Change Width and Depth to expand the actual flight area.|×
ridge|Ridge intensity|Emphasize folded ridges.|More prominent folds create sharper divides between neighboring catchments.|Inspect the Flow overlay after each change because ridge crests redirect runoff.
relief|Drop · m|Set the initial elevation span.|Auto keeps natural relief. Turn Auto off to set the difference between the highest and lowest bed elevations from 1 to 1,000 metres.|Erosion, sediment, sculpting and roads can change the final measured drop.|m
floor|Half floor|Widen the flat part of the valley.|This measures from the winding centerline to the start of the main side slope.|Increase it for more room to build. The central stream and small hills remain.|m
wall|Wall run|Spread the valley walls horizontally.|Longer runs make the rise from valley floor to ridge more gradual.|A short run combined with high uplift can leave little buildable ground on the slopes.|m
gradient|Rise / m|Tilt the valley along its length.|Positive values raise the northern end. Negative values reverse the tilt.|A value of 0.03 adds 30 m of height per kilometre north. Local ridges still divert streams.|m/m
basin|Basin depth|Excavate a depression in the valley.|Depth controls the peak bed lowering before erosion. Water fills only up to the lowest escape route.|Move the depression with Basin north and Basin east offset. Raise a downstream sill or paint a ridge if the depression drains away.|m
basin_east|Basin east offset|Shift the basin across the valley.|Positive moves east relative to the bent valley axis. Negative moves west.|The center follows 60% of the valley bend. Try small offsets first to keep the lake on the floor.|m
basin_north|Basin north|Move the depression along the valley.|Positive moves north from the terrain origin. Values beyond the map may move the basin off screen.|On a fresh 1024 m map try −250 for a southern basin or 250 for a northern one.|m
basin_size|Basin size ×|Scale both basin radii.|The original footprint extends about 115 m east and 112 m north of its center.|Doubling the size quadruples the footprint. Depth and downstream sill height remain separate.|×
sill|Sill lift|Raise a rock lip across the valley.|This barrier sits 55 m north of the terrain origin and can retain water upstream.|Lower it to open a spillway. It stays in place when you move the basin.|m
aspect|Aspect ×|Change island proportions.|The coastline stretches along one axis without resizing the map.|Check the shoreline at the edges after changing the aspect.|×
coast|Shore noise|Break up the coastline.|Higher values carve irregular coves and headlands into the island outline.|Combine with sea level to reveal low islands or join shallow bays.
shelf|Shelf ×|Change offshore slope.|Increasing the shelf spreads the descent beneath sea level.|Compare Water depth close to the coast while keeping sea level fixed.|×
band|Band · m|Set geological layer spacing.|Thicker strata produce broader bands of similar hardness.|Use Hardness to inspect the pattern before running more erosion.|m
dip|Dip · m/m|Tilt the rock layers.|This changes where resistant beds intersect the surface.|Reverse the sign to tilt the bands in the opposite direction.|m/m
resistance|Rock resistance|Limit erosion of hard bedrock.|Higher resistance reduces the amount streams can cut through hard layers.|Loose sediment can still move. Use more erosion passes to reveal resistant shelves.
wind|Wind strength|Move loose sediment downwind.|The terrain simulation transfers soil in the selected wind direction during erosion.|At zero erosion passes there is no wind transport. Flight weather has separate settings.
direction|Wind direction °|Rotate the prevailing wind.|This direction affects soil drift, slope exposure and rainfall shadows.|Compare the Wind exposure overlay on opposite sides of a ridge.|°
@Rendering
chunk|Chunk · m|Size the terrain rendering tiles.|Smaller tiles allow finer detail selection but add drawing overhead.|Use Chunk seams in Grid overlay to see where detail changes.|m
detail|Detail · m|Set the close terrain detail distance.|A longer distance keeps more terrain at full resolution near the camera.|Reduce this on large maps if moving the camera feels slow.|m
texture|Texture ×|Adjust terrain texture scale.|Changes the size of visible ground texture features.|Inspect from Grove or Launch height. Geometry and tire contact stay fixed.|×
brushResolution|Target paint px/m|Choose paint pixels per metre.|Higher densities sharpen narrow painted marks and increase texture memory.|Large maps cap the actual atlas size. Check the displayed pixel dimensions.|px/m
@Water
age|Erosion passes|Run more erosion steps.|Each pass cuts channels, moves sediment and relaxes steep slopes.|Start at zero to see the initial bed. Increase gradually to compare how watersheds develop.|passes
rain|Erosion rain ×|Set rainfall during erosion.|More rainfall moves more sediment and increases soil moisture.|Streamflow sets the final channel network independently of past erosion.|×
flow|Streamflow ×|Change present-day runoff.|Accumulated discharge determines where streams begin and how wide they become.|Each terrain cell has one downstream receiver. Tributaries converge independently in each catchment. Flow arrows show the paths.|×
sea|Sea level · m|Set the ocean surface elevation.|Low ground below this elevation can flood and become unavailable for development.|Recheck start pads and crossings after raising sea level.|m
outlet|Outlets|Choose which edges can drain.|All allows separate drainage systems to exit on different sides. One edge forces runoff toward that side.|Interior depressions fill to their spillways. Restricting exits can create a large lake.
infiltration|Infiltration|Absorb rainfall into soil.|The local soil and cover determine what fraction of incoming rainfall is retained.|Higher absorption reduces runoff and may remove small tributaries.
evaporation|Lake drawdown · m|Lower lakes below their spill levels.|This subtracts depth from retained inland water up to the exposed bed.|The underlying receiver network still describes overflow at full storage.|m
shadow|Rain shadow|Vary rainfall across windward and sheltered slopes.|A stronger effect concentrates runoff on slopes facing incoming weather.|Zero degrees blows east and 90 degrees blows north. Rotate wind direction to change the sheltered side of a ridge.
flood_bias|Flood avoidance|Favor less exposed building sites.|Higher values penalize high-risk cells during suitability scoring.|Compare Flood risk with Suitability and regenerate unlocked sites to see the change.
high_flow|High flow ×|Model elevated discharge for flood risk.|The risk overlay expands around active and potential channels in this scenario.|Streamflow controls the water you see. High flow estimates how far a flood could spread.|×
meander|Bend erosion|Redistribute material across river bends.|Outer banks lose material and inner banks receive deposits.|Check curved sections from above. Straight sections respond very little.
@Flora
forest|Tree density|Change the chance of tree establishment.|Patch noise, species, altitude and local masks control where trees can grow.|Trees keep space between trunks and avoid roads and wet ground. Dense sites eventually run out of room.|×
temperature|Temperature Δ °C|Shift vegetation zones with temperature.|Warming moves the alpine cutoff uphill by about 2.08 m per degree. Each location uses its own elevation.|The bare-ground boundary starts near 119 m. Species mixing softens the transition. Local building materials also depend on town temperature.|°C
regrowth|Regrowth|Scale returning canopy cover.|This multiplier applies after local forest painting and density calculations.|At zero even painted forest stays empty. Clearing masks continue to exclude trunks.
transition|Species mixing|Soften boundaries between plant communities.|Seeded variation shifts local elevation, moisture and fertility thresholds.|Increase for mixed stands near a boundary. Zero produces sharper ecological bands.
@Towns
placement|Placement|Choose how town centers are selected.|Automatic finds sites on suitable land. Manual keeps editable positions. Wilderness suppresses settlements.|Editing an automatic site copies the current centers into manual mode. Lock sites you want to keep before using Suggest sites.
connection|Inter-town roads|Choose the road class between settlements.|Highway, major, minor, dirt and track use different speeds, widths, grades, curve targets, surfaces and bridges.|The wider road takes priority at a junction. Narrow arms flare into it. Protected areas and water can split networks. See Access and earthworks for the built classes.
count|Site count|Request up to twelve settlements.|The generator stops when it reaches the target or runs out of suitable separated sites.|In manual mode choose Suggest sites. Locked sites count toward the target and are kept even when the target is lower.|sites
settlement_seed|Settlement seed|Vary sites without changing terrain.|Zero ranks by suitability alone. A nonzero seed varies that ranking repeatably.|Keep the terrain seed fixed to compare layouts. Use Suggest sites to apply the seed in manual mode.
site_density|Site density ×|Adjust spacing between automatic centers.|Higher density allows towns closer together. It does not change the target population.|At twice the density the required separation falls to about 71%. Increase it if suitable sites are scarce.|×
population_total|Total · 0 auto|Share a population target across generated sites.|Zero uses the ordinary per-site target. Existing sites consume their share first.|The remainder is split among new sites up to the per-site limit. Housing capacity can fall short.|people
household|People / home|Estimate residents per occupied home.|Larger households need fewer dwellings for the same population.|Vacancy increases required stock. Units per building then converts homes to building demand.|people
vacancy|Vacancy ratio|Reserve a share of homes as empty.|A higher fraction increases construction demand at fixed population.|A quarter vacant requires roughly four homes for every three occupied.
growth|Growth timeline|Set development across the whole map.|At zero, settlement roads and homes are inactive. Higher values allow more demand to be built.|Per-site growth rate and suitability change the speed at which each center fills.
agriculture|Fields · 0 off|Enable agricultural parcels.|One adds fields around suitable developed land. Zero leaves it unallocated.|Look for pasture, crop, orchard and woodland in the settlement report.
service_range|Service reach · m|Set the distance served by civic buildings.|Coverage follows road connections between buildings and hubs.|Increase reach for dispersed towns. Disconnected roads can still leave homes unserved.|m
selected|Center|Select the town to edit.|The numbered pins and this list select the same center.|Use Focus to move the camera there. Check locks before moving a site.
name|Name|Set a readable name.|Names identify projects or individual settlements in the editor.|Renaming a site preserves its identity and location.
kind|Archetype|Choose the role of the town.|Harbors need water within 60 m. Outposts use tracks and yards use dirt streets.|Check the settlement report for unsuitable centers after changing type.
population|Target population|Set the desired residents for this town.|Zero deactivates the site. The slider uses a logarithmic scale for precise small populations.|Use the exact field for large values. Demand can exceed the available frontage.|people
speed|Growth rate|Scale development at this site.|Higher rates realize more of the site's demand at the same global timeline.|Compare houses and unmet demand after changing the timeline.|×
style|Style|Choose local building finishes.|Local picks materials according to temperature and elevation. Other choices override the family.|Choose a fixed finish to maintain the same facade palette while changing climate.
units|Units / building|Set homes per building.|Additional units allow the same demand to fit into fewer buildings.|Higher values also increase storeys. Inspect the flight path above roofs.|homes
priority|Priority|Control planning order.|Larger values plan this center earlier and give it earlier access to roads and land.|For equal priority the generator uses stable identifiers to keep results repeatable.
prosperity|Prosperity|Adjust building wealth.|This influences the wealth assigned to new buildings and their detailing.|Inspect houses close up after a change. Use population to control demand.
radius|Town radius · m|Limit the reach of new development.|Lots outside this distance from the center are rejected.|Increase it when the settlement report shows radius rejections. Slopes and water still limit frontage.|m
reuse|Road reuse|Favor existing corridors.|Higher values discount already used cells in inter-town route search.|Increase to share approaches between towns. Waypoints can guide a particular route.
@Paint
brushSize|Radius · m|Set brush reach.|The cursor ring shows how far a dab extends from its center.|Use a broad stroke for regional masks or a narrow stroke to touch up one road edge.|m
strength|Strength ×|Scale the effect of a stroke.|For raise and lower, one unit changes the center height by six metres.|Use low strength for fine adjustments. Separate strokes accumulate.|×
falloff|Falloff|Control how a brush fades toward its edge.|A larger exponent concentrates the change near the center.|Use a low value for a wider plateau or a high value for a ridge.
@Race
flight|Fly in main sim|Open this world with full flight physics.|Use the top toolbar for free flight with your usual drone, controls and truck. Flight → Assisted preview opens a keyboard-only check in the editor.|For a timed run choose Race, add at least two gates, clear conflicts and use Send to Race. For free flight you only need a valid start pad. In the simulator use Bring truck to drone or Shift + Tab to call your pickup.
gate|Gate|Choose a course gate.|The number determines its place in the flight sequence.|Use Earlier and Later to change order. Focus frames the selected gate.
padYaw|Pad heading|Turn the start direction.|This angle sets where the drone faces at a custom pad.|Check Launch view before flying. Zero points north.|°
elevation|Elevation|Set the gate center height.|This absolute height replaces relative anchoring.|Use a terrain or water anchor to keep clearance when rebuilding the map.|m
heading|Heading|Rotate the gate direction.|This sets the direction of travel through the gate.|Align the opening with the incoming leg and review the outgoing turn.|°
size|Radius|Set the gate opening radius.|Larger rings are easier to aim through but need more clearance.|Review conflicts after changing size, especially near trees and bridges.|m
anchor|Anchor|Choose a gate height reference.|An anchored gate keeps its offset above terrain, water, bridge or bore. Absolute keeps a fixed elevation.|Moving or removing the reference can create a conflict. Review the course before racing.
@Workspace
resizeAnchor|Resize anchor|Hold one edge or the center fixed.|Existing landmarks move with the chosen anchor as boundaries change.|Check the list of cropped edits before applying. Branch keeps a separate version when landmarks would be lost.
inspect|Terrain inspection|Measure and inspect the generated ground.|Measure reads the distance between two clicks. Cross Section draws a terrain profile. Inspect reports the sampled layers.|Switch the viewport overlay to compare individual values against the surrounding terrain.
geology|Geology and weathering|Control how rock layers resist erosion.|Band and dip set the strata. Resistance and wind change how exposed bedrock and sediment evolve.|Compare a low pass count with the mature landscape using Hardness and Elevation.
render|Rendering|Balance terrain detail and memory use.|Chunk size and detail distance affect terrain drawing. Texture scale and paint resolution change surface appearance.|For a large landscape try lowering detail distance before reducing terrain resolution.
surface|Surface paint|Paint color and optional physical effects.|Select a surface and drag on terrain. Clear cover removes vegetation. Traction changes grip for supported materials.|Erase removes color only. Hide or remove an earlier stroke to undo its physical effects.
sculpt|Sculpting|Reshape local terrain or edit geology.|Raise and lower shift heights. Flatten matches the starting height, Grade connects endpoints and Smooth softens bumps.|Uplift, erosion and rainfall feed earlier generation stages. Recheck channels after reshaping a ridge.
ecology|Habitat masks|Guide local vegetation.|Moisture changes soil conditions. Forest encourages new trees and Clearing removes them.|Use subtract to reduce an existing mask. Water and road exclusions still apply.
planning|Planning masks|Reserve land or influence roads.|No-build prevents development, no-roads blocks routes and corridor favors them. Preserve protects land and Exclude also suppresses trees.|Combine these masks with road waypoints. If a site becomes isolated, inspect Access and earthworks.
strokes|Stroke order|Review the edits applied to the world.|Move strokes up or down to change the order. Hide a stroke to preview its removal.|Flattening after raising changes a different surface than raising after flattening. Solo isolates a stroke.
locks|District locks|Track changes to a town across regeneration.|Lock Center keeps a site during suggestions. Plan and building locks record geometry for comparison.|Check Diagnostics after edits. If a locked layout changes, undo the edit or release that lock.
pad|Start pad|Choose where free flight starts.|Place a custom pad on clear dry terrain or use the automatic choice. Set heading to point toward your route.|Launch view previews the starting direction. Remove conflicts in Diagnostics before launching.
course|Course|Arrange a timed route through the world.|Create a scenic route or add gates one at a time. Use the pins to select gates and edit their order.|Choose Send to Race once at least two gates and the race start pass the flight checks.
preset|Island tunnel preset|Replace the landscape with the tunnel example.|This loads island seed 1 and clears the current edits.|Save a checkpoint before trying the example to keep your current map available.
layers|Map layers|Inspect one property of the generated map.|Choose an overlay for the ground. The viewport switches control which features are generated and saved. Disabling roads also disables buildings that require road frontage.|Disabled features have no collisions in flight. Enable them again to restore their settings.
navigation|Navigation|Choose a preset under View → Navigation.|Trackpad uses drag to orbit, two fingers to pan and pinch to zoom. Maps uses drag to pan and middle drag to orbit. Blender uses left or middle drag to orbit and Shift to pan. CAD reverses these actions.|Mouse presets use scroll to zoom. While editing, Alt + drag orbits and right drag pans. In Map view orbit rotates the plan.
`;
export const parameters = {};
let group;
for (const line of topics.trim().split('\n')) {
  if (line.startsWith('@')) {
    group = line.slice(1);
    continue;
  }
  const [key, title, hint, paragraph, docs, units = ''] = line.split('|');
  const bounds =
    tools[key] ??
    limits[key] ??
    {
      seed: [0, 4294967295, 1],
      width: [4, 262080, 1],
      depth: [4, 262080, 1],
      spacing: [1, 64, 1],
      size: [0.5, 6, 0.1],
      heading: [-360, 360, 1],
      elevation: [-500, 1000, 0.1],
    }[key];
  parameters[key] = {
    key,
    title,
    hint,
    help: hint + ' ' + paragraph,
    docs,
    units,
    group,
    bounds,
    initial: key === 'relief' ? 100 : (tools[key]?.[3] ?? defaults[key] ?? siteDefaults[key]),
  };
}
