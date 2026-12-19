import { app, full, view } from "../state/workbook";
import { $ } from "../view";
import { icon, icons, round, text, input, check } from "./common";
import { fill } from "./panels";

import { resetFor, refreshReset } from "../reset";
const opacityDefaults = [...full.opacity];
export function views() {
  const options =
    app.step === 1
      ? [
          ["Surface", "earth"],
          ["Interior", "shell"],
          ["Cutaway", "slice"],
        ]
      : app.step === 2
        ? [
            ["Weather", "cloud-sun"],
            ["Rivers", "waves"],
          ]
        : [
            ["Terrain", "mountain"],
            ["Cutaway", "slice"],
          ];
  $("views").innerHTML = options
    .map(
      ([label, i], k) =>
        '<button class="' +
        (app.mode === k ? "active" : "") +
        '">' +
        icon(i) +
        label +
        "</button>",
    )
    .join("");
  $("views")
    .querySelectorAll("button")
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          app.mode = i;
          if (app.step === 1) full.setMode(i, view.camera);
          if (app.step === 2) {
            full.clouds = full.wind = i === 0;
            app.layer = i === 1 ? 7 : 0;
            full.u.layer.value = app.layer;
            layers();
          }
          view.cut = app.step >= 3 && app.mode === 1;
          views();
          icons();
        }),
    );
  $("views")
    .querySelectorAll("button")
    .forEach((b, i) => b.setAttribute("aria-pressed", String(i === app.mode)));
  const pane = $("inspect");
  pane.hidden = app.mode === 0 || app.step === 2;
  pane.innerHTML = "";
  function range(
    id: string,
    label: string,
    v: number,
    on: (v: number) => void,
  ) {
    const el = document.createElement("label");
    el.textContent = label;
    const control = document.createElement("input");
    control.type = "range";
    control.min = id === "slice" ? ".06" : "0";
    control.max = "1";
    control.step = ".01";
    control.value = String(v);
    control.id = id;
    control.oninput = () => {
      fill(control);
      on(+control.value);
    };
    fill(control);
    el.append(control);
    pane.append(el);
    resetFor(
      control,
      id === "slice" ? 0.72 : opacityDefaults[+id.slice(-1)],
      label,
    );
  }
  if (app.step === 1 && app.mode === 1)
    [
      "Atmosphere & clouds",
      "Oceans & crust",
      "Upper mantle",
      "Outer core",
    ].forEach((s, i) =>
      range("opacity" + i, s, full.opacity[i], (v) => (full.opacity[i] = v)),
    );
  if (app.step === 1 && app.mode === 2 && app.info) {
    const c = app.info.constants;
    pane.innerHTML =
      "<small>Interior profile</small>" +
      [
        ["Crust & roots", "#95654b", ""],
        ["Transition", "#c4552d", round(c.transition_km, 0) + " km"],
        ["Outer core", "#ff9c45", round(c.outer_core * c.radius_km, 0) + " km"],
        ["Inner core", "#fff2b5", round(c.inner_core * c.radius_km, 0) + " km"],
      ]
        .map(
          ([s, col, v]) =>
            '<div class="row"><i style="background:' +
            col +
            ';height:8px;width:8px;border-radius:50%"></i>' +
            s +
            " " +
            v +
            "</div>",
        )
        .join("");
  }
  if (app.step >= 3 && view.cut)
    range("slice", "Section position", view.slice, (v) => (view.slice = v));
}
export function layers() {
  const names =
    app.step === 1
      ? [
          "Surface",
          "Elevation & bathymetry",
          "Plates & subduction",
          "Crust thickness",
        ]
      : app.step === 2
        ? [
            "Surface",
            "Elevation & bathymetry",
            "Precipitation",
            "Temperature",
            "Glacial ice",
            "Drainage & salt basins",
          ]
        : [
            "Surface",
            "Elevation & bathymetry",
            "Rivers & flow",
            "Fertility",
            "Humus depth",
            "Groundwater depth",
            "Insolation",
            "Slope",
            "Flood & hazards",
            "Biomass",
            "Soil moisture",
            "Surface material",
            "Sediment depth",
          ];
  const ids = app.step === 2 ? [0, 1, 4, 5, 6, 7] : names.map((_, i) => i);
  if (app.step >= 3 && app.step < 6) {
    for (let i = ids.length - 1; i >= 0; i--) {
      if (![0, 1, 2, 7, 11, 12].includes(ids[i])) {
        ids.splice(i, 1);
        names.splice(i, 1);
      }
    }
  }
  const legend = () => {
    $("legend").hidden = app.layer === 0;
    const keys =
      app.step === 1
        ? [
            "",
            "Blue depths · Green lowlands · White peaks",
            "Plate colors · Orange subduction",
            "Thin 5 km → Thick 58 km",
          ]
        : app.step === 2
          ? [
              "",
              "Blue depths · Green lowlands · White peaks",
              "",
              "",
              "Dry → 1,000 → 3,700 mm/yr",
              "Cold −24 → Warm 38 °C",
              "Ice · cyan at 1,200 m",
              "Cyan rivers ≥1,100 m³/s · Thicker lines carry more flow · Blue lakes · Amber salt basins",
            ]
          : [
              "",
              "Lowest → Highest in view",
              "Cyan · water and strong flow",
              "Low → High fertility",
              "0 → 33 cm humus",
              "Surface → 10 m deep",
              "Shade → Full sun",
              "Level → 48° or steeper",
              "Blue flood · Mint spring · Red unstable",
              "Bare → Dense cover",
              "Dry → Saturated",
              "Gray resistant · Rust erodible",
              "Bare → 3 m sediment",
            ];
    const ramps =
      app.step === 1
        ? ["", "", "", "#192e45,#ffa151"]
        : app.step === 2
          ? ["", "", "", "", "#bf7d36,#29b599,#173bbf", "#0a2663,#fc6629"]
          : [
              "",
              "#1f455e,#f0c469",
              "",
              "#70381c,#82e864",
              "#bd8552,#291008",
              "#21b8eb,#a35c26",
              "#2b2466,#ffca36",
              "#38995c,#eb3d1f",
              "",
              "#9e7146,#36d496",
              "#aa693b,#38bcff",
              "#7b8998,#ef7950",
              "#604a3d,#f9dc89",
            ];
    text("legend", keys[app.layer] ?? "");
    if (ramps[app.layer])
      $("legend").style.setProperty(
        "--ramp",
        "linear-gradient(90deg," + ramps[app.layer] + ")",
      );
    $("legend").classList.toggle("ramp", !!ramps[app.layer]);
  };
  legend();
  const pop = $("popover");
  pop.innerHTML =
    '<small>Map layer</small><select id="layer" aria-label="Map layer">' +
    names
      .map((n, i) => '<option value="' + ids[i] + '">' + n + "</option>")
      .join("") +
    "</select>";
  input("layer").value = String(app.layer);
  input("layer").onchange = () => {
    app.layer = +input("layer").value;
    legend();
    (app.step < 3 ? full : view.terrain).u.layer.value = app.layer;
    if (app.step === 2) {
      app.mode = app.layer === 7 ? 1 : 0;
      full.clouds = full.wind = app.layer === 0;
      input("wind").checked = full.wind;
      input("clouds").checked = full.clouds;
      refreshReset(input("wind"));
      refreshReset(input("clouds"));
      views();
      icons();
    }
  };
  resetFor(input("layer"), "0", "map layer");
  function toggle(
    id: string,
    label: string,
    v: boolean,
    change: (b: boolean) => void,
  ) {
    pop.insertAdjacentHTML(
      "beforeend",
      '<label class="row"><input type="checkbox" id="' +
        id +
        '" ' +
        (v ? "checked" : "") +
        ">" +
        label +
        "</label>",
    );
    input(id).onchange = () => change(check(id));
    resetFor(input(id), ["clouds", "wind", "ghost"].includes(id), label);
  }
  if (app.step < 3) {
    toggle(
      "grid",
      "Graticule",
      full.u.grid.value,
      (v) => (full.u.grid.value = v),
    );
    toggle("clouds", "Cloud layers", full.clouds, (v) => (full.clouds = v));
  }
  if (app.step === 2) {
    toggle("wind", "Wind streamlines", full.wind, (v) => (full.wind = v));
    pop.insertAdjacentHTML(
      "beforeend",
      '<select id="windLayer" aria-label="Wind layer"><option value="0">Surface · 0–2 km</option><option value="1">Clouds · 2–7 km</option><option value="2">Jets · 7–14 km</option></select>',
    );
    input("windLayer").value = String(full.windLayer);
    resetFor(input("windLayer"), "0", "wind layer");
    input("windLayer").onchange = () =>
      (full.windLayer = +input("windLayer").value);
    toggle("rain", "Rain", full.rain, (v) => (full.rain = v));
    pop.insertAdjacentHTML(
      "beforeend",
      '<label>Season · winter to summer<input type="range" id="season" min="-1" max="1" step=".01" value="' +
        full.u.season.value +
        '"></label>',
    );
    resetFor(input("season"), 0, "season");
    input("season").oninput = () => {
      full.u.season.value = +input("season").value;
      fill(input("season"));
    };
    fill(input("season"));
  }
  if (app.step >= 3) {
    pop.insertAdjacentHTML(
      "beforeend",
      '<label>Vertical exaggeration<input id="relief" type="range" min="0.1" max="6" step=".05" value="' +
        view.terrain.relief +
        '"></label>',
    );
    resetFor(input("relief"), 1, "vertical exaggeration");
    input("relief").oninput = () => {
      view.terrain.relief = +input("relief").value;
      fill(input("relief"));
      input("relief").title =
        "Vertical scale " +
        round(view.terrain.relief, 2) +
        "×. Set to 1 for true proportions.";
    };
    fill(input("relief"));
  }
  toggle("ghost", "Ghost shoreline", full.u.ghost.value, (v) => {
    full.u.ghost.value = view.terrain.u.ghost.value = v;
  });
}
