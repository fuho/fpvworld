import "./statistics.css";
import { app, view } from "./state/workbook";
import { download, go, place } from "./main";
import { $ } from "./view";
import { roughness } from "./roughness";

const dialog = $<HTMLDialogElement>("planetReport");
const tabs = dialog.querySelector<HTMLElement>(".pr-tabs")!;
const content = dialog.querySelector<HTMLElement>(".pr-content")!;
const launch = $<HTMLButtonElement>("planetStats");
const categories = [
  "Overview",
  "Rankings",
  "Water",
  "Plates & climate",
  "Terrain",
];
const lists = {
  summits: ["Highest peaks", "Elevation", "Prominence"],
  trenches: ["Deepest trench candidates", "Elevation", "Rise to sill"],
  depths: ["Deepest ocean lows", "Elevation", "Rise to sill"],
  lakes: ["Largest inland lakes", "Area", "Max depth"],
  landmasses: ["Largest landmasses", "Area", "High point"],
};
type List = keyof typeof lists;
type Site = {
  at: { lat: number; lon: number };
  height: number;
  prominence: number;
  area: number;
  depth: number;
};
type Report = Record<List, Site[]> & {
  land: number;
  land_pct: number;
  sea: number;
  seas: number;
  cell_km: number;
  continents: number;
  islands: number;
  single_cell_islands: number;
  island_pct: number;
  largest_pct: number;
  main_sea_pct: number;
  shelf_pct: number;
  abyss_pct: number;
  mean_depth: number | null;
  coast_km: number;
  coastal_pct: number;
  cliff_pct: number;
  peak_bins: number[];
  peak_count: number;
  major_peaks: number;
  depressions: number;
  median: number | null;
  p10: number | null;
  p90: number | null;
  mean_height: number | null;
  high_pct: number;
  low_pct: number;
  mean_grade: number;
  rugged_pct: number;
  climate: Record<string, number | null>;
  tectonics: Record<string, number>;
  water: Record<string, number | null>;
};
let category = 0;
let list: List = "summits";
let local: ReturnType<typeof roughness> | undefined;
const num = (x: number | null | undefined, unit = "", digits = 0) =>
  x == null
    ? "—"
    : x.toLocaleString("en-US", { maximumFractionDigits: digits }) + unit;
const pct = (x?: number | null) => num(x, "%", 2);
const m = (x?: number | null) => num(x, " m");
const area = (x?: number | null) => num(x, " km²");
const fraction = (s: Report) =>
  s.land ? (100 * (s.water.lake_area ?? 0)) / s.land : null;
const note = (s: string) => `<p>${s}</p>`;
const group = (title: string, rows: [string, string][]) =>
  `<div class="pr-group"><h3>${title}</h3><dl>${rows
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("")}</dl></div>`;
const columns = (...blocks: string[]) =>
  `<div class="pr-grid">${blocks.join("")}</div>`;

function overview(s: Report) {
  // Native k8 mesh, GMT Earth Relief 10m. See docs/diagnostics.
  const comparisons: [string, number | null, number][] = [
    ["Land / planet", s.land_pct, 29.14],
    ["Largest mass / land", s.largest_pct, 53.6],
    ["Land under 500 m", s.low_pct, 55.75],
    ["Ocean ≤200 m deep", s.shelf_pct, 6.72],
    ["Ocean ≥6 km deep", s.abyss_pct, 0.76],
    ["Coast jumps >1.5 km", s.cliff_pct, 1.69],
  ];
  const bins = ["0–500", "500–1k", "1–2k", "2–3k", "3–4k", "4–6k", "≥6k"];
  const flags = [
    (s.largest_pct ?? 0) > 85 && "One mass holds over 85% of land",
    (s.tectonics.largest_thick_pct ?? 0) > 90 &&
      "Over 90% of thick crust is connected, including submerged crust",
    s.land > 0 &&
      (s.low_pct ?? 0) < 20 &&
      "Less than 20% of land lies below 500 m",
    s.sea > 0 &&
      (s.shelf_pct ?? 0) < 3 &&
      "Less than 3% of the sea is within 200 m of the surface",
    (s.abyss_pct ?? 0) > 20 && "Over 20% of ocean is ≥6 km deep",
    (fraction(s) ?? 0) > 10 && "Lakes cover over 10% of land",
    (s.cliff_pct ?? 0) > 10 && "Over 10% of coast jumps >1.5 km",
  ].filter(Boolean);
  return `<div class="pr-hero">${[
    ["Continents", num(s.continents)],
    ["Islands", num(s.islands)],
    ["Highest peak", m(s.summits[0]?.height)],
    ["Largest lake", area(s.lakes[0]?.area)],
  ]
    .map(([k, v]) => `<div>${k}<strong>${v}</strong></div>`)
    .join("")}</div>
  <div class="pr-grid"><div><h3>Surface comparison</h3>
  <div class="pr-bar pr-label"><span>Area or length</span><i></i><b>World</b><span>Earth</span></div>
  ${comparisons
    .map(
      ([label, value, ref]) => `<div class="pr-bar"><span>${label}</span>
    <i><i style="width:${value ?? 0}%"></i><em style="left:${ref}%"></em></i>
    <b>${pct(value)}</b><span>${pct(ref)}</span></div>`,
    )
    .join("")}
  ${note("Earth uses filtered GMT Earth Relief on a 28 km mesh. White marks show reference values. Counts depend on resolution.")}
  </div><div><h3>Peak elevation · metres</h3>
  ${s.peak_bins.map((count, i) => `<div class="pr-bar pr-bin">${bins[i]}<i><i style="width:${(100 * count) / Math.max(1, ...s.peak_bins)}%"></i></i><b>${num(count)}</b></div>`).join("")}
  ${note(`${num(s.peak_count)} peaks with ≥100 m prominence, including ${num(s.major_peaks)} with ≥1 km. Each bin includes its lower bound.`)}
  </div></div>
  ${flags.length ? `<div class="pr-flags"><h3>Review flags · heuristic</h3>${flags.map((x) => `<div>${x}</div>`).join("")}</div>` : ""}
  ${columns(
    group("Land & coastline", [
      ["Land above sea level", area(s.land)],
      ["All islands / land", pct(s.island_pct)],
      ["Single-cell islands", num(s.single_cell_islands)],
      ["Coast length ≈", num(s.coast_km, " km")],
      ["Land within ≈200 km", pct(s.coastal_pct)],
      ["Land above 3 km", pct(s.high_pct)],
    ]),
    group("Land relief", [
      ["Mean elevation", m(s.mean_height)],
      ["10th percentile", m(s.p10)],
      ["Median elevation", m(s.median)],
      ["90th percentile", m(s.p90)],
      ["Mean edge grade", pct(s.mean_grade)],
      ["Edges steeper than 2%", pct(s.rugged_pct)],
    ]),
  )}
  ${note("Land includes lakes above sea level. Connected land covering ≥1% of the planet counts as a continent. Smaller masses count as islands. Coast jumps measure the height change across one land–sea edge.")}`;
}

function rankings(s: Report) {
  const [title, first, second] = lists[list];
  const rows = s[list];
  const descriptions = {
    summits: "At least 100 m of prominence above the connecting saddle.",
    trenches:
      "Ocean lows at or next to a slab marker ≥1 km. A remnant slab can qualify. This is a proxy for a trench.",
    depths:
      "All seafloor lows with ≥100 m rise to a connecting sill, including lows far from slabs.",
    lakes:
      "Connected flooded land cells at the same water level (within 2 mm per edge). Locations mark the deepest cell.",
    landmasses:
      "Connected land above sea level, including lake footprints. Locations mark the highest cell.",
  };
  return `<div class="pr-rank"><h3>Top 10</h3>
    <select aria-label="Rank features" title="Choose a ranking">${Object.entries(
      lists,
    )
      .map(
        ([k, v]) =>
          `<option value="${k}" ${k === list ? "selected" : ""}>${v[0]}</option>`,
      )
      .join("")}</select></div>
    ${note(descriptions[list])}
    <table aria-label="${title}"><thead><tr><th>#</th><th>${first}</th><th>${second}</th><th>Lat, lon</th><th></th></tr></thead>
    <tbody>${rows
      .map(
        (r, i) => `<tr><td>${i + 1}</td>
      <td>${list === "lakes" || list === "landmasses" ? area(r.area) : m(r.height)}</td>
      <td>${m(list === "lakes" ? r.depth : list === "landmasses" ? r.height : r.prominence)}</td>
      <td>${r.at.lat.toFixed(2)}°, ${r.at.lon.toFixed(2)}°</td>
      <td><button data-rank="${i}" title="Set extract location and return to the climate globe">Set focus</button></td></tr>`,
      )
      .join("")}</tbody></table>
    ${note(rows.length ? "Set focus changes the extract coordinates and opens the present-day climate globe." : "No qualifying features on this mesh.")}`;
}

function water(s: Report) {
  const w = s.water;
  return (
    columns(
      group("Ocean & enclosed seas", [
        ["Ocean area", area(s.sea)],
        ["Connected bodies", num(s.seas)],
        ["Largest / sea area", pct(s.main_sea_pct)],
        ["Enclosed / ocean volume", pct(w.isolated_pct)],
        ["Planet water", num(w.total_km3, " km³")],
        ["Ocean volume", num(w.ocean_km3, " km³")],
        ["Ocean volume error / water", num(w.geometry_error_pct, "%", 8)],
        ["Mean depth", m(s.mean_depth)],
        ["Deepest cell", m(s.depths[0]?.height)],
        ["Seafloor lows", num(s.depressions)],
        ["Peak glacial drawdown", m(w.drawdown)],
        ["Ice & snow / water", pct(w.ice_pct)],
      ]),
      group("Inland water", [
        ["Inland lakes", num(w.lake_count)],
        ["Closed lakes", num(w.closed)],
        ["Lake area", area(w.lake_area)],
        ["Lakes / land", pct(fraction(s))],
        ["Lake volume", num(w.lake_volume, " km³")],
        ["Lakes / water", pct(w.lake_pct)],
        ["Deepest lake", m(w.deepest_lake)],
        ["Largest lake", area(s.lakes[0]?.area)],
        ["Channels >100 m³/s", num(w.channel_km, " km")],
        ["Maximum flow", num(w.peak_flow, " m³/s")],
      ]),
    ) +
    note(
      "Ocean includes enclosed cells at or below sea level. Lake volume sums simulated depths over above-sea-level cells. Error compares the ocean budget with the integrated map depth. River lengths exclude lakes.",
    )
  );
}

function geology(s: Report) {
  const t = s.tectonics,
    c = s.climate;
  return columns(
    group("Plate motion & crust", [
      ["Active plates", num(t.plates)],
      ["Largest plate", pct(t.dominant_pct)],
      ["Mean speed", num(t.speed, " mm/yr", 2)],
      ["Splits", num(t.splits)],
      ["Mergers", num(t.mergers)],
      ["Crust >19 km", pct(t.thick_pct)],
      ["Largest block / thick crust", pct(t.largest_thick_pct)],
      ["Basin age (cap 200 Myr)", num(t.basin_age_myr, " Myr", 1)],
      ["Land with crust >40 km", pct(t.mountain_pct)],
      ["Max root", num(t.max_root, " km", 1)],
      ["Deep / continental crust", pct(t.deep_pct)],
      ["Hotspots", num(t.plumes)],
      ["Impacts", num(t.impacts)],
    ]),
    group("Climate", [
      ["Global mean", num(c.mean_temp, " °C", 1)],
      ["Mean land rain", num(c.rain, " mm/yr")],
      ["Land below 0 °C", pct(c.cold_pct)],
      ["Land <250 mm/yr", pct(c.arid_pct)],
      ["Land >2,000 mm/yr", pct(c.humid_pct)],
      ["Glacial ice >1 m / land", pct(c.icy_pct)],
    ]) +
      group("Transport", [
        ["Steps", num(t.steps)],
        ["Remap correction", m(t.correction)],
        ["Mean surface change", m(t.surface_change)],
      ]),
  );
}

function terrain() {
  const r = local;
  if (!r)
    return note(
      "Open a regional, mesoscale or local terrain view to inspect its final height samples.",
    );
  return (
    columns(
      group("Displayed sample grid", [
        ["Grid", `${r.w} × ${r.h}`],
        ["Solver spacing", num(view.terrain.spacing, " m", 3)],
        ["Sample width", num(r.dx, " m", 3)],
        ["Sample height", num(r.dy, " m", 3)],
        ["Dry samples", num(r.count)],
        ["Excluded wet / sea", num(r.wet)],
        ["Strict local highs", num(r.peaks)],
        ["Highs per 10,000", num(r.peakRate, "", 2)],
      ]),
      group("Dry terrain", [
        ["95th percentile grade", pct(r.grade95)],
        ["99th percentile grade", pct(r.grade99)],
        ["Grade >50%", pct(r.steep)],
        ["Mean residual", num(r.mean, " m", 5)],
        ["95th percentile residual", num(r.bump95, " m", 5)],
        ["99th percentile residual", num(r.bump99, " m", 5)],
        ["Maximum residual", num(r.max, " m", 5)],
      ]),
    ) +
    note(
      "Final heights before visual exaggeration. Grade uses the steepest of four edges. Residual measures the absolute difference from the four-neighbour mean. Highs must beat all eight neighbours. Dry centres exclude sea, ≥5 cm water and the outer rim. Compare matching sample spacings.",
    ) +
    `<label><input type="checkbox" id="prPlain" ${view.terrain.u.plainSlope.value ? "checked" : ""}> Use unamplified slope lighting</label>` +
    note(
      "Removes the extra slope and rock detail from lighting. Geometry, relief scale and exports stay unchanged.",
    )
  );
}

function render() {
  const s: Report = app.info.statistics;
  $("prSeed").textContent =
    `${app.world.master_seed} · Present · ${num(s.tectonics.age, " Myr")} · ≈${num(s.cell_km, " km")} grid`;
  tabs
    .querySelectorAll("button")
    .forEach((b, i) => b.setAttribute("aria-pressed", String(i === category)));
  content.innerHTML = [overview, rankings, water, geology, terrain][category](
    s,
  );
  content.scrollTop = 0;
}

categories.forEach((name, i) => {
  const button = document.createElement("button");
  button.title = button.textContent = name;
  button.onclick = () => {
    category = i;
    render();
  };
  tabs.append(button);
});
content.onchange = (e) => {
  const el = e.target;
  if (el instanceof HTMLSelectElement) {
    list = el.value as List;
    render();
    content.querySelector("select")!.focus();
  } else if (el instanceof HTMLInputElement && el.id === "prPlain") {
    view.terrain.u.plainSlope.value = el.checked;
    app.redraw = true;
  }
};
content.onclick = (e) => {
  const rank = (e.target as HTMLElement).closest("button")?.dataset.rank;
  if (rank == null) return;
  const { lat, lon } = app.info.statistics[list][Number(rank)].at;
  dialog.close();
  go(2);
  place({ center_lat: lat, center_lon: lon });
  view.home();
  app.redraw = true;
};
$("prClose").onclick = () => dialog.close();
$("prSave").onclick = () => {
  const report = {
    recipe: app.world,
    statistics: app.info.statistics,
    local,
    domain: local && view.terrain.domain,
    solver_spacing_m: local && view.terrain.spacing,
    stage: app.step,
  };
  download(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    "planet-statistics.json",
  );
};
launch.onclick = () => {
  const g = view.terrain;
  local =
    app.step >= 3 && app.step <= 6 && g.domain
      ? roughness(g.data, g.w, g.h, g.domain.width_m, g.domain.height_m)
      : undefined;
  category = local ? 4 : 0;
  render();
  dialog.showModal();
};
function sync() {
  launch.disabled =
    !app.info?.statistics || $("viewport").dataset.ready !== String(app.step);
  launch.title = launch.disabled
    ? "Statistics available after the full solve"
    : "Planet statistics · Present-day globe and terrain diagnostics";
  if (dialog.open && launch.disabled) dialog.close();
}
new MutationObserver(sync).observe($("viewport"), {
  attributes: true,
  attributeFilter: ["data-ready"],
});
sync();
