const fields: Record<string, string> = {
  "tectonics.hotspot_count":
    "Number of fixed mantle sources. Each has its own eruption schedule, strength and width.",
  "geology.folding":
    "How strongly tectonic stress bends the rock layers visible in cutaways.",
  "climate.evapotranspiration_recycle":
    "Fraction of precipitation returned to the air for transport inland.",
  "watershed.bias":
    "Scale the upstream river flow inherited from global drainage.",
  "watershed.evaporation":
    "Increase evaporation to reduce water retained in basins.",
  "watershed.refinement":
    "Strength of the smaller ridges added between planetary elevation samples.",
  "regional.uplift":
    "Increase the rate of mountain uplift during regional erosion.",
  "regional.wave_energy":
    "Increase the erosion of coastlines exposed to wind and waves.",
  "regional.lowstand":
    "Share of the erosion period with sea level at its glacial minimum.",
  "meso.hydraulics": "How much sediment moving water can carry.",
  "meso.wind": "Adjust sand transport in dry areas.",
  "detail.colonization":
    "Availability of terrestrial plants. Zero simulates bare ground with mineral weathering and no new litter.",
  "detail.flood_tolerance_m":
    "Standing water depth that stops terrestrial growth. Shallower water limits root aeration.",
  "detail.recharge": "Amount of rainfall that replenishes groundwater.",
  "override.transition_km": "Depth below the surface where subduction ends.",
  "override.wind_cells": "Set atmospheric circulation bands per hemisphere.",
  "override.outer_core": "Outer core radius as a fraction of planet radius.",
  "override.inner_core":
    "Inner core radius as a fraction of planet radius, limited by the outer core.",
  "override.year_days": "Length of one orbit in Earth days.",
  "override.density":
    "Air density at the surface, affecting seasonal heating and wind transport.",
  "override.flux":
    "Set annual mean irradiance. The orbital extremes still depend on eccentricity.",
  "override.luminosity": "Total stellar power relative to the Sun.",
  "override.star_radius":
    "Stellar radius in solar radii. Influences the star’s color temperature.",
  "planet.age_gyr":
    "Total age since formation in billions of years. Sets the shared clock for cooling, crustal motion and surface processes.",
  "planet.mass_earth":
    "Planet mass in Earth masses. Changes gravity, radius and terrain spacing.",
  "planet.ocean_frac":
    "Sets water supply from the starting basins before freezing. Actual coverage evolves with the terrain, ice and snow.",
  "orbit.distance_au":
    "Semi-major axis in astronomical units. Increasing distance reduces energy as the inverse square.",
  "orbit.axial_tilt_deg":
    "Tilt of the rotation axis. Changes seasonal extremes, ice and sunlight.",
  "tectonics.vigor": "Scales plate motion, collisions and subduction.",
  "regional.glacial_strength": "Amount of rock excavated by moving glaciers.",
  "detail.ecology_sim_years":
    "Total years of coupled vegetation, groundwater, soil and erosion.",
  "detail.erosion_ecology_ratio":
    "Share of erosion active during ecological growth. Zero preserves bedrock.",
  "planet.core_iron_fraction": "Fraction of planetary mass in the iron core.",
  "planet.mantle_heat_mult":
    "Internal heating relative to Earth. Affects plate motion and core cooling.",
  "star.early_fraction":
    "Starlight at formation relative to today. The history interpolates linearly. Use 100% for a constant star. A flux override fixes every era.",
  "star.mass_solar":
    "Star mass relative to the Sun. Changes luminosity, temperature and year length.",
  "orbit.rotation_period_hr":
    "Length of a planetary day in hours. Faster rotation produces more wind bands.",
  "orbit.eccentricity":
    "Departure from a circular orbit. Higher values raise annual mean flux and widen the range between nearest and farthest approach.",
  "atmo.surface_pressure_bar":
    "Surface pressure in bars. Changes atmospheric density.",
  "atmo.greenhouse_warming_c":
    "Extra surface warming from the atmosphere in degrees Celsius.",
  "atmo.base_albedo": "Fraction of incoming starlight reflected into space.",
  "tectonics.plate_count": "Starting number of plates. The seed selects 14–24 unless pinned. Double-click to restore the seed value.",
  "tectonics.age_myr":
    "Millions of years of plate motion. 10,000 Myr = 10 billion years. Type up to 1,000,000 Myr. Longer runs take proportionally longer.",
  "climate.glacial_intensity":
    "Response to orbital forcing. Ice accumulates and melts with a lag that varies with temperature and precipitation.",
  "regional.erosion_k": "Controls how quickly rivers cut through bedrock.",
  "meso.strata_contrast":
    "Strength of local relief from differences between rock layers.",
  "meso.talus_angle_deg":
    "Angle above which loose material moves downhill. Steeper angles retain cliffs.",
  "meso.catastrophe_freq":
    "Chance of floods and landslides during the hydraulic simulation.",
  "detail.fertility_wash_rate":
    "Fraction of eroded organic material transported downstream.",
  "detail.root_armor_strength":
    "Strength of protection against erosion by plant roots.",
  "detail.wildfire_freq":
    "Chance of fire per 4,000 years in dry vegetated patches.",
  "override.radius_km":
    "Set planet radius directly. Changes gravity and surface cell sizes.",
  "override.gravity_g": "Surface gravity in multiples of Earth gravity.",
  "override.mean_temp_c":
    "Set mean surface temperature in degrees Celsius before latitude and elevation corrections.",
  "override.star_temp_k":
    "Star surface temperature in kelvin. Affects the light tint.",
  "fluvial.stream_m":
    "Sensitivity of incision to discharge. Larger values favor major rivers.",
  "fluvial.stream_n":
    "Sensitivity of incision to slope. Larger values favor steep streams.",
  "meso.river_noise_floor":
    "Fraction of small-scale roughness retained inside channels.",
  "detail.epoch_count":
    "Number of ecological updates over the selected duration. More updates take longer.",
  "detail.humus_decay_halflife_yr":
    "Years for half of the organic soil to decompose under reference conditions.",
  "topology.apron_radius_px":
    "Extra cells solved beyond each tile edge to account for neighboring terrain.",
};
export const paramHint = (key: string, label: string) =>
  (fields[key] ?? label) + " Double-click the slider to reset.";
const actions: Record<string, string> = {
  seed: "Enter text or a number. The same seed and parameters reproduce the world. Press Enter to apply.",
  applySeed:
    "Regenerate with the entered seed and current parameters. Replaces imported stage seeds.",
  random: "Generate and apply a random world seed.",
  open: "Open saved world JSON or a bundle manifest.",
  save: "Download the current seed, parameters and extract as JSON.",
  export: "Go to Local extract, or download the full ZIP if already there.",
  reset: "Restore this step’s default parameters and solvers.",
  back: "Return to the previous scale.",
  panel: "Show or hide the parameters for this step.",
  whole: "Leave the detailed zoom and show the whole extract.",
  water: "Show or hide oceans, lakes and rivers without recalculating (W).",
  layers: "Choose a diagnostic map and adjust visible layers.",
  north: "Center the focus and restore the camera orientation.",
  home: "Fit the current world or terrain in view.",
  plus: "Zoom in toward the current camera target.",
  minus: "Zoom out from the current camera target.",
  cancel: "Stop the active calculation.",
  speed: "Change playback speed without changing the simulated duration.",
  time: "Drag to scrub through the simulated history.",
  lock: "Set planet age to the selected date and recompute from formation.",
  bake: "Run all requested epochs on the detailed terrain for the whole extract.",
  layer: "Choose which physical field colors the surface.",
  grid: "Show longitude and latitude lines.",
  clouds: "Show modeled clouds on the Surface map.",
  wind: "Trace the direction of atmospheric circulation.",
  vectors: "On the Plates map, arrows show direction and relative speed.",
  rain: "Show rain over areas of high precipitation.",
  season: "Preview seasonal surface temperature between winter and summer.",
  ghost: "Trace the shoreline when water is hidden.",
  slice:
    "Move the exposed cross-section through the terrain. You can also drag the gold dot.",
  relief: "Adjust display height only. 1× shows true proportions.",
  center_lat: "Latitude of the selection center. Positive is north.",
  center_lon: "Longitude of the selection center. Positive is east.",
  width_m: "Width of the exported rectangle in metres.",
  height_m: "Length of the exported rectangle in metres.",
  heading_deg: "Rotate the rectangle clockwise from north in degrees.",
  output_resolution_m:
    "Metres per output pixel. Smaller values make larger files.",
  Surface: "Inspect continents, oceans and mountain belts.",
  Interior: "Adjust shell opacity to reveal the mantle, slabs and core.",
  Cutaway: "Expose a section through the planet or terrain.",
  Weather: "Inspect clouds, winds and precipitation.",
  Rivers: "Show drainage over elevation and bathymetry.",
  Terrain: "Return to the complete terrain surface.",
};
const steps = [
  "",
  "Explore the planet’s interior and plate history.",
  "Trace weather and rivers, then place the continental focus.",
  "Inspect the 625 km watershed and choose a region.",
  "Inspect 80 km of glacial and coastal landforms.",
  "Explore a 10 km basin and rotate the extract.",
  "Simulate local ecology and export the selected area.",
  "Explore settlements, trade and cultural change over 50,000 years.",
];
function describe(el: HTMLElement) {
  const name = el.textContent?.trim() || el.getAttribute("aria-label") || "";
  if (el.closest(".slider") || el.closest(".living #controls")) return;
  if (el.id === "next" && document.body.classList.contains("living")) {
    el.title = "Return to Local Extract";
    return;
  }
  if (el.closest("#observatory,#report,#comparison")) {
    el.title ||=
      el.getAttribute("aria-label") ||
      el.getAttribute("placeholder") ||
      (el.matches("input") ? el.parentElement?.textContent?.trim() : name) ||
      "Select case";
    return;
  }
  const action = actions[el.id] ?? actions[name];
  if (action) el.title = action;
  else if (el.dataset.step) el.title = steps[+el.dataset.step];
  else if (el.id === "play")
    el.title = el.getAttribute("aria-label") + " history (Space)";
  else if (el.id === "next")
    el.title = name.includes("Export")
      ? "Download the six-file ZIP at full resolution."
      : "Align the camera and continue to " +
        name.split("·").at(-1)?.trim() +
        ".";
  else if (el.id.startsWith("opacity"))
    el.title =
      "Change the opacity of " +
      el.parentElement?.textContent?.trim().toLowerCase() +
      ".";
  else if (el.matches("summary"))
    el.title = "Expand or collapse " + name.toLowerCase() + ".";
  else if (el.matches("select"))
    el.title = el.matches(":disabled")
      ? "Only one solver is registered for this stage."
      : "Choose a solver for " + name + ".";
  if (el.matches("input") && el.parentElement?.matches("label"))
    el.parentElement.title = el.title;
}
export function hints() {
  dwell();
  const controls = "button, input:not([type=file]), select, summary";
  document.querySelectorAll<HTMLElement>(controls).forEach(describe);
  // Dynamic views and drawers replace their controls. Only visit inserted
  // controls, never the changing timeline text on each playback frame.
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.target instanceof HTMLButtonElement) describe(r.target);
      for (const node of r.addedNodes)
        if (node instanceof HTMLElement) {
          if (node.matches(controls)) describe(node);
          node.querySelectorAll<HTMLElement>(controls).forEach(describe);
        }
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-label"],
  });
}

// Resolve on dwell so live readouts and dynamically replaced controls
// describe the current frame, including truncated and icon-only labels.
function dwell() {
  const hint = document.createElement("div");
  hint.id = "hint";
  hint.hidden = true;
  hint.setAttribute("role", "tooltip");
  document.body.append(hint);
  let timer = 0;
  function hide() {
    clearTimeout(timer);
    hint.hidden = true;
  }
  for (const event of [
    "pointerdown",
    "pointerout",
    "keydown",
    "scroll",
    "blur",
  ])
    window.addEventListener(event, hide, true);
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    const el = (e.target as Element).closest<HTMLElement>(
      "[title],label,button,summary,select,.entry,.metric,.value,small,h1,#guide,#outputInfo,#site,#mesh,#bottom>*,#legend,#now,#labels span,.dataRows>*,.orbit-readout,.brand,#message",
    );
    if (!el) return;
    hide();
    timer = window.setTimeout(() => {
      if (!el.isConnected || !el.matches(":hover")) return;
      const msg =
        el.title ||
        el.querySelector<HTMLInputElement>("input")?.title ||
        el.getAttribute("aria-label") ||
        el.innerText;
      if (!msg) return;
      hint.textContent = msg.trim();
      hint.hidden = false;
      const box = el.getBoundingClientRect();
      hint.style.left =
        Math.max(6, Math.min(box.left, innerWidth - hint.offsetWidth - 6)) +
        "px";
      hint.style.top =
        (box.bottom + hint.offsetHeight + 10 < innerHeight
          ? box.bottom + 6
          : Math.max(5, box.top - hint.offsetHeight - 6)) + "px";
    }, 520);
  });
}
