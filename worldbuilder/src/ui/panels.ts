import { resetFor, refreshReset } from "../reset";
import { app, full, view } from "../state/workbook";
import { displayBudget } from "../timeline";
import { round, text, icon, steps } from "./common";
import { $, Area, Place } from "../view";
import { origins } from "../origins";
import { value, change, notice, place, invalidate } from "../main";
import { Param } from "../state/history";
import { paramHint } from "../hints";
import { render } from "./workbook";

export function stats() {
  if (!app.info) return;
  const c = app.info.constants;
  const tint = c.star_temp_k / 5778;
  full.u.meanTemp.value = c.mean_temp_c;
  full.u.lapse.value = c.gravity_g * 0.0065;
  full.u.thermalGradient.value = c.thermal_gradient;
  displayBudget();
  for (const u of [full.u, view.terrain.u])
    u.tint.value.set(
      Math.min(1.08, 1.43 - 0.43 * tint),
      Math.min(1, 0.7 + 0.3 * tint),
      Math.min(1.1, tint),
    );
  const r = view.terrain.range;
  const sphereCell = (count: number) =>
    c.radius_km * 1000 * Math.sqrt((4 * Math.PI) / count);
  const cells = [sphereCell(163842), sphereCell(655362), ...c.spacing];
  document.querySelectorAll<HTMLElement>(".resolution").forEach((tag, i) => {
    if (i === 6) {
      tag.textContent = "50 ka → Present";
      if (app.step === 7) $("counter").dataset.cell = tag.textContent;
      return;
    }
    const m = cells[i];
    tag.textContent =
      "≈ " + (m >= 1000 ? round(m / 1000, 1) + " km" : round(m, 1) + " m");
    tag.textContent += " / cell";
    if (i + 1 === app.step) $("counter").dataset.cell = tag.textContent;
    tag.title =
      [
        "Plate history",
        "Drainage",
        "Watershed",
        "Landforms",
        "Basin",
        "Full local solve",
      ][i] + " · nominal cell spacing";
  });
  if (app.step === 7) return;
  const metrics =
    app.step === 1
      ? [
          ["Radius", Math.round(c.radius_km).toLocaleString("en-US") + " km"],
          ["Gravity", c.gravity_g.toFixed(2) + " g"],
        ]
      : app.step === 2
        ? [
            ["Mean surface", round(c.mean_temp_c, 1) + " °C"],
            ["Wind cells", c.wind_cells + " / hemi"],
          ]
        : [
            [
              "Elevation",
              view.terrain.domain
                ? Math.round(r[0]) + "–" + Math.round(r[1]) + " m"
                : "Calculating…",
            ],
            [
              view.terrain.reduced ? "Preview cell" : "Model cell",
              round(view.terrain.spacing || c.spacing[app.step - 3], 2) + " m",
            ],
          ];
  $("stats").innerHTML = metrics
    .map(
      ([label, v]) =>
        '<div class="metric">' + label + "<strong>" + v + "</strong></div>",
    )
    .join("");
  if (app.step >= 3 && view.terrain.spacing) {
    const map = view.terrain;
    $("stats").title =
      "Display mesh " +
      map.w +
      " × " +
      map.h +
      " · nominal solver spacing " +
      round(map.spacing, 2) +
      " m";
  } else $("stats").title = "";
  if (app.step < 3)
    text(
      "scale",
      Math.round(c.radius_km * 2).toLocaleString("en-US") + " km diameter",
    );
  if (app.step === 1) {
    $("origins").innerHTML = origins(
      c,
      value,
      app.world.overrides,
      app.info?.active_planet,
    );
    if ($("jumpEnergy")) text("jumpEnergy", round(c.mean_temp_c, 1) + " °C");
  }
}
export function fill(el: HTMLInputElement) {
  el.style.setProperty(
    "--pct",
    (100 * (+el.value - Number(el.min))) / (+el.max - Number(el.min)) + "%",
  );
}
export function slider(p: Param, root: HTMLElement) {
  const el = document.createElement("div");
  el.className = "slider";
  const percent = p.unit === "%";
  const factor = percent ? 100 : 1;
  const special = p.key.startsWith("override.");
  const v = value(p.key);
  el.innerHTML =
    '<div class="field"><label for="' +
    p.key +
    '">' +
    p.label +
    '</label><div class="value"><input aria-label="' +
    p.label +
    ' value" type="number" min="' +
    p.min * factor +
    '" max="' +
    p.max * factor +
    '" step="' +
    p.step * factor +
    '"><span>' +
    p.unit.trim() +
    '</span></div></div><input id="' +
    p.key +
    '" type="range" min="' +
    p.min +
    '" max="' +
    p.max +
    '" step="' +
    p.step +
    '" value="' +
    v +
    '">';
  root.append(el);
  const [num, range] = el.querySelectorAll("input");
  if (p.key === "planet.age_gyr") {
    // A locked date can fall between the ordinary slider ticks.
    range.step = num.step = "any";
    range.value = String(v);
  }
  const hint = paramHint(p.key, p.label);
  range.title = num.title = el.querySelector("label")!.title = hint;
  let startOcean = v;
  let heights: Float32Array | undefined;
  function refresh() {
    refreshReset(range);
    num.value =
      p.key === "planet.age_gyr"
        ? String(round(+range.value, 9))
        : String(round(+range.value * factor, 5));
    num.style.width = Math.max(3, num.value.length + 0.4) + "ch";
    fill(range);
  }
  function edit() {
    if (p.key === "planet.age_gyr" && app.drag)
      range.value = String(round(+range.value, 2));
    const x = +range.value;
    if (p.key === "planet.age_gyr")
      delete app.world.overrides["tectonics.age_myr"];
    if (p.key === "planet.ocean_frac" && heights && app.drag) {
      const sea = (v: number) =>
        heights![Math.round(v * (heights!.length - 1))];
      full.previewSea = sea(x) - sea(startOcean);
    }
    if (!special && !(p.key in (app.info?.derived ?? {})) && x === p.default)
      delete app.world.overrides[p.key];
    else app.world.overrides[p.key] = x;
    refresh();
    change();
  }
  range.onpointerdown = () => {
    app.drag = true;
    if (p.key === "planet.ocean_frac" && full.frames.length) {
      startOcean = +range.value;
      const data = full.frames.at(-1)!.data;
      heights = Float32Array.from(
        { length: data.length / 6 },
        (_, i) => ((data[6 * i] | (data[6 * i + 1] << 8)) << 16) >> 16,
      ).sort();
    }
  };
  range.oninput = edit;
  num.onchange = () => {
    if (!num.value || !Number.isFinite(+num.value)) {
      refresh();
      return;
    }
    range.value = String(+num.value / factor);
    edit();
  };
  const cb = document.createElement("input");
  resetFor(
    range,
    special || p.key in (app.info?.derived ?? {})
      ? "automatic"
      : round(p.default * factor, 5) + p.unit,
    p.label,
    () => {
      if (p.key === "planet.age_gyr")
        delete app.world.overrides["tectonics.age_myr"];
      range.value = String(app.info?.derived?.[p.key] ?? p.default);
      delete app.world.overrides[p.key];
      if (special) {
        cb.checked = false;
        range.disabled = num.disabled = true;
      }
      full.previewSea = 0;
      refresh();
      change();
    },
    () =>
      p.key in app.world.overrides ||
      (p.key === "planet.age_gyr" &&
        "tectonics.age_myr" in app.world.overrides),
  );
  if (special) {
    cb.type = "checkbox";
    cb.title = "Override " + p.label;
    cb.checked = p.key in app.world.overrides;
    el.querySelector("label")!.prepend(cb, " ");
    range.disabled = num.disabled = !cb.checked;
    cb.onchange = () => {
      range.disabled = num.disabled = !cb.checked;
      if (cb.checked) edit();
      else {
        delete app.world.overrides[p.key];
        range.value = String(p.default);
        refresh();
        change();
      }
    };
  }
  refresh();
}
export function scope(p: Param) {
  if (p.stage >= 2) return p.stage + 1;
  return /^(atmo|climate)\.|^override\.(mean|wind|density)/.test(p.key) ? 2 : 1;
}
export const groups: Record<string, string[]> = {
  origins: ["Accretion · Stage −1", "earth"],
  planet: ["Planet", "earth"],
  tectonics: ["Tectonics", "mountain"],
  star: ["Star & orbit", "sun"],
  atmo: ["Atmosphere", "cloud-sun"],
  watershed: ["Watershed", "waves"],
  regional: ["Geomorphology", "mountain"],
  meso: ["Surface processes", "wind"],
  detail: ["Ecology", "sprout"],
};
export function group(k: string) {
  const [label, i] = groups[k] ?? [k, "map-pin"];
  return '<div class="group">' + icon(i) + label + "</div>";
}
export function grid(e: Area) {
  return [e.width_m, e.height_m].map((size) =>
    Math.round(size / e.output_resolution_m),
  );
}
export function outputInfo() {
  if (!$("outputInfo")) return;
  const [cols, rows] = grid(app.world.extract);
  const px = cols * rows;
  $("outputInfo").textContent =
    cols.toLocaleString("en-US") +
    " × " +
    rows.toLocaleString("en-US") +
    " px · " +
    round((px * 35) / 1e6, 3) +
    " MB of rasters";
  $("outputInfo").title =
    "Before vectors and working memory. Export samples the full local model.";
  if ($("bake"))
    $("bake").textContent = app.info
      ? "Bake full model · " +
        round(app.info.constants.spacing[3], 2) +
        " m cells"
      : "Bake full model";
}
const defaultArea = { ...app.world.extract };
export function focusFields() {
  const target = app.step === 6 ? app.world.extract : view.target();
  const html =
    '<div class="coordinates">' +
    Object.entries({
      center_lat: "Latitude (°)",
      center_lon: "Longitude (°)",
      ...(app.step >= 5
        ? {
            width_m: "Width (m)",
            height_m: "Height (m)",
            heading_deg: "Heading (°)",
            output_resolution_m: "Spacing (m)",
          }
        : {}),
    })
      .map(
        ([k, label]) =>
          '<label class="entry">' +
          label +
          '<input type="number" step="any" id="' +
          k +
          '" value="' +
          (k.startsWith("center")
            ? target[k as keyof Place]
            : app.world.extract[k as keyof Area]) +
          '"></label>',
      )
      .join("") +
    "</div>";
  $("controls").innerHTML =
    group(
      app.step >= 5
        ? "Extract"
        : steps[app.step + 1] +
            " focus · " +
            (app.step === 2 ? "625" : app.step === 3 ? "80" : "10") +
            " km",
    ) + html;
  if (app.step >= 5)
    $("controls").insertAdjacentHTML("beforeend", '<p id="outputInfo"></p>');
  outputInfo();
  for (const field of $("controls").querySelectorAll("input")) {
    field.onchange = () => {
      const k = field.id as keyof Area;
      if (!field.value || !Number.isFinite(+field.value)) {
        render();
        return;
      }
      const updated = { ...app.world.extract, [k]: +field.value };
      const [cols, rows] = grid(updated);
      if (
        Math.abs(updated.center_lat) > 90 ||
        Math.abs(updated.center_lon) > 180 ||
        Math.min(updated.width_m, updated.height_m) <= 0 ||
        updated.output_resolution_m < 0.25 ||
        updated.output_resolution_m > 5000 ||
        Math.max(updated.width_m, updated.height_m) > 2e6 ||
        Math.min(cols, rows) < 1 ||
        Math.max(cols, rows) > 65536 ||
        cols * rows > 32e6
      ) {
        notice(
          "Use valid coordinates, ≤2,000 km per side, 0.25–5,000 m spacing and 1–65,536 px per side (32 MP total).",
        );
        field.value = String(
          k.startsWith("center")
            ? (app.step === 6 ? app.world.extract : view.target())[
                k as keyof Place
              ]
            : app.world.extract[k],
        );
        return;
      }
      if (k === "center_lat" || k === "center_lon")
        place({
          ...(app.step === 6 ? app.world.extract : view.target()),
          [k]: +field.value,
        });
      else {
        app.world.extract[k] = +field.value;
        invalidate(6);
      }
      outputInfo();
      if (app.step === 6) change();
    };
    resetFor(
      field,
      defaultArea[field.id as keyof Area],
      field.parentElement!.textContent!.trim(),
    );
  }
}
