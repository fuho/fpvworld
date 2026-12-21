type Constants = {
  star_temp_k: number;
  star_radius: number;
  luminosity: number;
  flux: number;
  main_sequence_gyr: number;
  apo_flux: number;
  peri_flux: number;
  mean_temp_c: number;
  equilibrium_c: number;
  year_days: number;
  mantle_activity: number;
  thermal_gradient: number;
};
const fmt = (n: number) =>
  n.toLocaleString("en-US", { maximumSignificantDigits: 4 });

export function origins(
  c: Constants,
  value: (key: string) => number,
  overrides: Record<string, number>,
  activePlanet?: { label: string; kind: string; semi_major_au: number; in_habitable_zone?: boolean } | null,
) {
  const e = value("orbit.eccentricity"),
    a = value("orbit.distance_au");
  const warnings: string[] = [];
  if (a * (1 - e) <= c.star_radius * 0.00465047)
    warnings.push(
      "Periapsis crosses the star. Increase distance or reduce eccentricity.",
    );
  if (value("planet.age_gyr") > c.main_sequence_gyr)
    warnings.push(
      "Planet age exceeds the estimated main sequence. Try a lower stellar mass.",
    );

  if (c.mean_temp_c < -40 || c.mean_temp_c > 65)
    warnings.push(
      "Extreme temperature. The water and vegetation models assume Earth-like conditions.",
    );
  if (value("planet.ocean_frac") === 0)
    warnings.push(
      "No water inventory. Rivers and terrestrial growth are disabled.",
    );
  if (c.thermal_gradient < 0)
    warnings.push(
      "High tilt gives the poles more annual sunlight than the equator.",
    );
  if ("override.mean_temp_c" in overrides)
    warnings.push("Mean temperature is fixed by an override.");
  if ("override.flux" in overrides)
    warnings.push("Present flux is fixed by an override.");
  const radius = 30,
    x = 40 + radius * e;
  const desc =
    "Orbit from " +
    fmt(a * (1 - e)) +
    " to " +
    fmt(a * (1 + e)) +
    " AU. Body sizes are schematic.";
  const pins = [
    ["planet.core_iron_fraction", "iron"],
    ["planet.ocean_frac", "ocean"],
    ["orbit.axial_tilt_deg", "tilt"],
    ["orbit.rotation_period_hr", "day"],
    ["planet.mantle_heat_mult", "heat"],
    ["tectonics.plate_count", "plates"],
  ]
    .filter(([key]) => key in overrides)
    .map(([, label]) => label);
  const activeLine = activePlanet
    ? `<p><b>Active planet · ${activePlanet.label}</b> (${activePlanet.kind.replace("_", " ")}${activePlanet.in_habitable_zone ? " ★" : ""}, ${activePlanet.semi_major_au.toFixed(2)} AU)</p>`
    : "";
  return `<button id="openSystem" aria-controls="system">Solar system &amp; formation ↗</button>${activeLine}
  <details class="formation"><summary>Accretion · initial conditions</summary>
  <p>Iron ${fmt(100 * value("planet.core_iron_fraction"))}% · ocean ${fmt(100 * value("planet.ocean_frac"))}% · tilt ${fmt(value("orbit.axial_tilt_deg"))}° · day ${fmt(value("orbit.rotation_period_hr"))} h · heat ${fmt(value("planet.mantle_heat_mult"))}× · ${fmt(value("tectonics.plate_count"))} plates</p>
  <p>${pins.length ? "Pinned outputs · " + pins.join(", ") : "All six outputs follow Origin."}</p>
  <p>Planetary evolution runs continuously from t = 0 through iron core segregation, magma ocean solidification, decaying bombardment, steam-to-ocean rainout, Archean craton nucleation, and emergent plate-tectonics onset. Use Jump to → Origin to edit these inputs. Editing a result pins it. Double-click its slider to derive it again.</p></details><div class="orbit-readout">
    <svg viewBox="0 0 80 74" width="80" height="74" role="img" aria-label="${desc}">
      <title>${desc}</title>
      <ellipse cx="40" cy="37" rx="30" ry="${radius * Math.sqrt(1 - e * e)}" fill="none" stroke="#648199" stroke-width="1.2"/>
      <path d="M10 37H70" stroke="#648199" stroke-dasharray="2 3"/>
      <circle cx="${x}" cy="37" r="10" fill="#ffb24c" opacity=".14"/>
      <circle cx="${x}" cy="37" r="5" fill="#ffd38a"/>
      <circle cx="10" cy="37" r="3.7" fill="#6fe5cb"/>
    </svg>
    <div><small>Present flux</small><strong>${fmt(c.flux)} W/m²</strong><span>${fmt(c.year_days)} d orbit · ${fmt(c.mean_temp_c)} °C</span></div>
  </div>
  <div class="dataRows">
    <span>Min / max W/m²</span><b>${fmt(c.apo_flux)} / ${fmt(c.peri_flux)}</b>
    <span>Equilibrium</span><b>${fmt(c.equilibrium_c)} °C</b>
    <span>Star</span><b>${fmt(c.star_temp_k)} K · ${fmt(c.luminosity)} L☉</b>
    <span>Main sequence</span><b>~${fmt(c.main_sequence_gyr)} Gyr</b>
    <span>Reference heat</span><b>${fmt(c.mantle_activity)}×</b>
  </div>${warnings.map((s) => '<p class="caution">' + s + "</p>").join("")}`;
}
