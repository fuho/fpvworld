import { livingLayers } from "../living/overlay";
import { living } from "../living/session";
import { livingLegend, livingOptions } from "../living/panel";
import { app, full, view } from "../state/workbook";
import { $ } from "../view";
import { icon, icons, round, text, input, check } from "./common";
import { fill } from "./panels";

import { resetFor, refreshReset } from "../reset";
const opacityDefaults = [...full.opacity];
export function views() {
  const planet = app.step === 1,
    sky = app.step === 2 || app.step === 7;
  const section = planet ? app.mode === 2 : view.cut;
  const interior = $("interior");
  interior.hidden = !planet;
  const select = (next: number) => {
    app.mode = next;
    if (planet) full.setMode(next, view.camera);
    else view.cut = next === 1;
    $("popover").hidden = true;
    $("layers").setAttribute("aria-expanded", "false");
    views();
    icons();
    app.redraw = true;
  };
  interior.setAttribute("aria-pressed", String(app.mode === 1 && planet));
  interior.onclick = () => select(app.mode === 1 ? 0 : 1);
  const group = $("views");
  group.hidden = sky;
  group.innerHTML = sky
    ? ""
    : `<button id="surface" aria-label="${planet ? "Surface" : "Terrain"}" aria-pressed="${planet ? app.mode !== 1 : true}" title="Return to the intact surface">${icon(planet ? "earth" : "mountain")}<span>${planet ? "Surface" : "Terrain"}</span></button>
    <button id="cutaway" aria-label="Cutaway" aria-pressed="${section}" title="Cut away part of the surface">${icon("slice")}<span>Cutaway</span></button>`;
  if (!sky) {
    $("surface").onclick = () => select(0);
    $("cutaway").onclick = () => select(section ? 0 : planet ? 2 : 1);
  }
  const pane = $("inspect");
  pane.hidden = sky || app.mode === 0;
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
    control.title = label;
    control.step = ".01";
    control.value = String(v);
    control.id = id;
    control.setAttribute("aria-label", label);
    control.oninput = () => {
      fill(control);
      on(+control.value);
    };
    fill(control);
    el.append(control);
    pane.append(el);
    resetFor(
      control,
      id === "wallOpacity"
        ? 0.76
        : id === "slice"
          ? 0.72
          : opacityDefaults[+id.slice(-1)],
      label,
    );
  }
  if (app.step === 1 && app.mode === 1) {
    pane.innerHTML =
      "<small>Interior</small><p>Gold and blue show mantle warmer and cooler than its surroundings at the same depth. Plumes illustrate eruption cycles.</p>";
    [
      "Atmosphere & clouds",
      "Oceans & crust",
      "Upper mantle",
      "Outer core",
    ].forEach((s, i) =>
      range("opacity" + i, s, full.opacity[i], (v) => (full.opacity[i] = v)),
    );
  }
  if (planet && section) {
    const c = app.info?.constants;
    const cut = full.section;
    pane.innerHTML = `
      <small>Cutaway</small>
      <p>Drag any face outward to open the cut or inward to close it.</p>
      <div class="aperture">
        <button id="narrowCut" title="Close the cut by one step">Narrow</button>
        <button id="widenCut" title="Open the cut by one step">Widen</button>
      </div>
      <label class="followCut" title="Keep the cut attached to the planet. Uncheck to keep the opening centered on screen.">
        <input id="followCut" type="checkbox">Follow planet
      </label>`;
    input("followCut").checked = cut.follow;
    input("followCut").onchange = () => {
      cut.follow = input("followCut").checked;
      if (!cut.follow) cut.orient(view.camera);
      app.redraw = true;
    };
    for (const [id, delta] of [
      ["narrowCut", -10],
      ["widenCut", 10],
    ] as const)
      $(id).onclick = () => {
        cut.setOpening(cut.opening + delta);
        app.redraw = true;
      };
    range(
      "wallOpacity",
      "Section opacity",
      full.section.strength.value,
      (v) => (full.section.strength.value = v),
    );
    const reset = document.createElement("button");
    reset.textContent = "Reset to this view";
    reset.id = "resetCut";
    reset.title = "Center all three planes on this view";
    reset.onclick = () => {
      cut.reset(view.camera);
      app.redraw = true;
    };
    pane.append(reset);
    if (c)
      pane.insertAdjacentHTML(
        "beforeend",
        '<div class="profile">' +
          [
            ["Crust", "#95654b", ""],
            ["Transition", "#e4673a", round(c.transition_km, 0) + " km"],
            [
              "Outer core",
              "#ff9c45",
              round(c.outer_core * c.radius_km, 0) + " km",
            ],
            [
              "Inner core",
              "#fff2b5",
              round(c.inner_core * c.radius_km, 0) + " km",
            ],
            ["Cool mantle", "#2061ac", ""],
            ["Hot mantle", "#ffcb41", ""],
            ["Slabs", "#379aff", ""],
            ["Plumes", "#ffb33e", ""],
          ]
            .map(
              ([label, color, measure]) =>
                `<div><i style="background:${color}"></i>${label}<b>${measure}</b></div>`,
            )
            .join("") +
          "</div>",
      );
  }
  if (app.step >= 3 && view.cut)
    range("slice", "Section position", view.slice, (v) => (view.slice = v));
  if (!pane.hidden && planet) {
    const fold = document.createElement("button");
    fold.id = "foldSection";
    fold.title = "Show or hide section controls";
    const expand = (v: boolean) => {
      pane.classList.toggle("folded", !v);
      fold.setAttribute("aria-expanded", String(v));
      fold.textContent = v ? "Hide controls ↑" : "Section controls ↓";
    };
    fold.onclick = () => expand(pane.classList.contains("folded"));
    expand(!matchMedia("(max-width:699px)").matches);
    pane.prepend(fold);
  }
}
export function layers() {
  const names =
    app.step === 7 ? livingLayers : app.step === 1
      ? [
          "Surface",
          "Elevation & bathymetry",
          "Plates & subduction",
          "Crust thickness",
          "Seafloor age",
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
  const ids =
    app.step === 1
      ? [0, 1, 2, 3, 8]
      : app.step === 2
        ? [0, 1, 4, 5, 6, 7]
        : names.map((_, i) => i);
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
            "",
            "",
            "",
            "",
            "Young ridges · 75 Myr · 180+ Myr · Gray continental crust",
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
        ? [
            "",
            "",
            "",
            "#192e45,#ffa151",
            "",
            "",
            "",
            "",
            "#ff571f,#1cc4b5,#122969",
          ]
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
    if (app.step === 1 && app.layer === 2) {
      const rate = document.createElement("span");
      rate.id = "plateRate";
      rate.title =
        "Mean speed at sampled points on the globe, including slow points with hidden arrows. Each arrow shows 10 Myr at the current velocity.";
      $("legend").append(rate);
    }
    if (ramps[app.layer])
      $("legend").style.setProperty(
        "--ramp",
        "linear-gradient(90deg," + ramps[app.layer] + ")",
      );
    $("legend").classList.toggle("ramp", !!ramps[app.layer]);
  };
  const pop = $("popover");
  pop.innerHTML =
    '<small>Map layer</small><div id="layer" role="radiogroup" aria-label="Map layer">' +
    names
      .map(
        (n, i) =>
          `<label class="mapChoice"><input name="field" id="map${ids[i]}" type="radio" value="${ids[i]}" title="${n}" ${ids[i] === app.layer ? "checked" : ""}><span>${n}</span></label>`,
      )
      .join("") +
    "</div>";
  const apply = () => {
    if (app.step === 7) {
      living.layer();
      livingLegend();
    } else {
      legend();
      (app.step < 3 ? full : view.terrain).u.layer.value = app.layer;
    }
    $("layers").classList.toggle("mapped", app.layer !== 0);
    $("layers").setAttribute(
      "aria-label",
      "Map layers · " + names[ids.indexOf(app.layer)],
    );
    $("layers").querySelector("span")!.textContent =
      app.layer === 0 ? "Layers" : names[ids.indexOf(app.layer)];
    app.redraw = true;
  };
  $("layer").onchange = (event) => {
    app.layer = Number((event.target as HTMLInputElement).value);
    if (app.step === 2) app.mode = app.layer === 7 ? 1 : 0;
    apply();
  };
  if (app.step === 7) livingOptions(pop);
  apply();
  pop.insertAdjacentHTML("beforeend", "<small>Overlays</small>");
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
    resetFor(
      input(id),
      ["clouds", "wind", "ghost", "vectors"].includes(id),
      label,
    );
  }
  if (view.orbital) {
    toggle(
      "grid",
      "Graticule",
      full.u.grid.value,
      (v) => (full.u.grid.value = v),
    );
    toggle(
      "clouds",
      "Clouds · Surface map",
      full.clouds,
      (v) => (full.clouds = v),
    );
  }
  if (app.step === 1) {
    toggle(
      "vectors",
      "Motion arrows · Plates map",
      full.vectors,
      (v) => (full.vectors = v),
    );
    input("vectors").title =
      "On the Plates map, arrows show the direction and relative speed at the current epoch.";
    pop.insertAdjacentHTML(
      "beforeend",
      "<p>Origin shows elapsed time. Plates shows time before today. The two simulations can be billions of years apart. The plate, crust and seafloor maps preview the first tectonic state during Origin.</p>",
    );
  }
  if (app.step === 2) {
    pop.insertAdjacentHTML(
      "beforeend",
      `<fieldset id="windBands"><legend><label><input id="wind" type="checkbox" title="Toggle all wind altitudes"> Wind streamlines</label></legend>
      ${["Surface · 0–2 km", "Clouds · 2–7 km", "Jets · 7–14 km"].map((n, i) => `<label><input type="checkbox" id="wind${i}" title="${n}"><i style="background:${["#b8fcf7", "#ffbf47", "#d997ff"][i]}"></i>${n}</label>`).join("")}</fieldset>`,
    );
    const sync = () => {
      const active = full.wind ? full.windBands : 0;
      input("wind").checked = active === 7;
      input("wind").indeterminate = active > 0 && active !== 7;
      for (let i = 0; i < 3; i++)
        input("wind" + i).checked = !!(active & (1 << i));
    };
    input("wind").onchange = () => {
      full.wind = input("wind").checked;
      full.windBands = full.wind ? 7 : 0;
      sync();
    };
    for (let i = 0; i < 3; i++)
      input("wind" + i).onchange = () => {
        full.windBands = (full.wind ? full.windBands : 0) ^ (1 << i);
        full.wind = full.windBands !== 0;
        sync();
      };
    sync();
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
    pop.insertAdjacentHTML(
      "beforeend",
      "<p>The blue trace shows changing ice volume. Turn off Auto zoom to stay on the globe through the last million years. The drainage network shows the present.</p>",
    );
  }
  if (!view.orbital) {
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
  toggle("ghost", "Ghost shoreline · Water off", full.u.ghost.value, (v) => {
    full.u.ghost.value = view.terrain.u.ghost.value = v;
  });
}
