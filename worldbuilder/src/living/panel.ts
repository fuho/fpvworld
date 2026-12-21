import { $, type Place } from "../view";
import { app, view } from "../state/workbook";
import { go, invalidate } from "../main";
import { input, text, round } from "../ui/common";
import { fill } from "../ui/panels";
import { LIVING_MATERIALS, type LivingWorldConfig } from "./contract";
import { ramps, diffFields } from "./overlay";
import { living } from "./session";

const priors = {
  innovation: "Innovation",
  trade_openness: "Trade openness",
  stewardship: "Stewardship",
  expansionism: "Expansionism",
  drift_rate: "Cultural drift",
};
const count = (n: number) => Math.round(n).toLocaleString("en-US");
const signed = (n: number) =>
  (n > 0 ? "+" : "") + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const metric = (label: string, value: string) =>
  `<div>${label}<strong>${value}</strong></div>`;

export function livingPanel() {
  const root = $("controls"),
    cfg = living.config;
  if (!cfg) {
    root.textContent = "Preparing the global climate…";
    return;
  }
  const open = Array.from(root.querySelectorAll("details"), (el) => el.open);
  const e = cfg.evolution,
    summary = living.summary,
    t = summary?.totals;
  root.innerHTML = `
    <div class="lwRun">
      <select id="macro_k" aria-label="Macro resolution">
        <option value="5">k=5 · Fast</option><option value="6">k=6 · Detailed</option>
      </select>
      <button class="primary" id="runLiving">Run evolution</button>
    </div>
    <div id="livingResults">
      <div class="lwHeading"><small>Present</small>
        ${summary ? `<code title="${summary.state_blake3}">BLAKE3 · ${summary.state_blake3.slice(0, 8)}</code>` : ""}
      </div>
      ${
        t
          ? `<div class="lwMetrics">
        ${metric("Final pop", count(t.final_pop_density_sum))}
        ${metric("Polities", count(t.polity_count))}
        ${metric("Active hubs", count(t.active_hubs))}
        ${metric("Ruins", count(t.ruin_sites))}
        ${metric("Max furnace", count(t.max_t_furnace_c) + " °C")}
        ${metric("Deposits", count(t.deposit_count))}
      </div>`
          : "Computing evolution…"
      }
    </div>
    <div class="lwHeading"><small>Cultural priors</small></div>
    ${(Object.keys(priors) as (keyof typeof priors)[])
      .map(
        (key) =>
          `<label class="lwPrior">${priors[key]}
        <input type="range" min="0" max="1" step=".01" id="${key}" aria-label="${priors[key]}" value="${e[key]}">
        <output for="${key}">${e[key].toFixed(2)}</output>
      </label>`,
      )
      .join("")}
    <section class="lwSection">
      <div class="lwHeading"><small>Counterfactual</small><code id="livingA"></code></div>
      <div class="lwActions"><button id="pinBaseline">Pin Baseline A</button>
      <button id="clearBaseline">Clear</button></div>
      <div id="livingDiff" aria-live="polite"></div>
    </section>
    <section class="lwSection" id="livingPins">
      <div class="lwHeading"><small>Centers of detail</small><code>960 m</code></div>
      <div id="livingPinList"></div>
    </section>`;
  const resolution = $<HTMLSelectElement>("macro_k");
  resolution.title = "Macro resolution · Clear Baseline A to change the grid";
  resolution.value = String(e.macro_k);
  resolution.onchange = () => (e.macro_k = Number(resolution.value));
  $("runLiving").onclick = () => living.run();
  $("pinBaseline").onclick = () => living.pinBaseline(false);
  $("clearBaseline").onclick = () => living.pinBaseline(true);
  for (const key of Object.keys(priors) as (keyof typeof priors)[]) {
    const control = input(key);
    fill(control);
    control.oninput = () => {
      fill(control);
      e[key] = +control.value;
      control.nextElementSibling!.textContent = e[key].toFixed(2);
      living.compare();
    };
  }
  drawers(root, cfg);
  root
    .querySelectorAll("details")
    .forEach((el, i) => (el.open = open[i] ?? false));
  updatePins();
  if (!living.ready)
    root
      .querySelectorAll<HTMLInputElement>("button,input,select")
      .forEach((el) => (el.disabled = true));
  updateComparison();
}

function drawers(root: HTMLElement, cfg: LivingWorldConfig) {
  const e = cfg.evolution;
  function drawer(name: string) {
    const el = document.createElement("details");
    el.innerHTML = `<summary>${name}</summary>`;
    root.append(el);
    return el;
  }
  const schedule = drawer("Substep schedule");
  for (const band of e.schedule) {
    schedule.insertAdjacentHTML(
      "beforeend",
      `<p>${band.name}<br>
      ${band.start_before_yr / 1000}–${band.end_before_yr / 1000} ka · ${band.dt_yr} yr steps · every ${band.dt_yr * band.keyframe_stride} yr</p>`,
    );
  }
  // Keep the three bands fixed. Bind scalar overrides directly to the
  // worker-supplied records so omitted model defaults round-trip unchanged.
  function fields(
    parent: HTMLElement,
    group: string,
    record: object,
    keys = Object.keys(record),
  ) {
    const values = record as Record<string, number>;
    if (group) parent.insertAdjacentHTML("beforeend", `<h4>${group}</h4>`);
    for (const key of keys) {
      const row = document.createElement("label");
      row.className = "lwField";
      row.textContent = key.replaceAll("_", " ");
      const el = document.createElement("input");
      el.type = "number";
      const integer = /(_tiles|_neighbors|_size|_per_frame|seed_salt)$/.test(
        key,
      );
      el.step = integer ? "1" : "any";
      if (!["frost_threshold_c", "coarse_delta_q_exp"].includes(key))
        el.min = "0";
      if (integer && key !== "seed_salt") {
        el.min = "1";
        el.max = String(Math.max(32, values[key] * 4));
      }
      if (key === "ref_dt_yr" || key === "pop_log_cap") el.min = "0.001";
      el.value = String(values[key]);
      el.onchange = () => {
        if (el.value && el.checkValidity()) {
          values[key] = +el.value;
          living.compare();
        } else el.value = String(values[key]);
      };
      row.append(el);
      parent.append(row);
    }
  }
  fields(schedule, "", cfg, ["seed_salt"]);
  fields(schedule, "", e, ["ref_dt_yr", "pop_log_cap", "ice_barrier_m"]);
  const bio = drawer("Biosphere & energy");
  fields(bio, "", e, [
    "seed_pop_density",
    "pop_growth_rate",
    "hub_pop_threshold",
  ]);
  fields(bio, "Biosphere", cfg.biosphere);
  fields(bio, "Materials", cfg.materials);
  const politics = drawer("Polities & collapse");
  fields(politics, "", e, [
    "shock_strength",
    "inundation_ruin_bump",
    "ruin_decay_rate",
    "ruin_flag_threshold",
  ]);
  fields(politics, "Polities", e.polity);
  fields(politics, "Connections", e.graph);
  fields(politics, "Transport", cfg.transport);
  const details = drawer("Local realization");
  fields(details, "Earthworks", cfg.earthworks);
  fields(details, "Morphology", cfg.morphology);
  fields(details, "Grammars", cfg.grammars);
  fields(details, "Realization", cfg.realization);
}

export function updateComparison() {
  const a = living.baseline,
    diff = living.diff?.summary;
  if (!$("livingDiff")) return;
  input("macro_k").disabled = !!a || !living.ready;
  if (a) input("macro_k").value = String(a.macro_k);
  input("pinBaseline").disabled = !!a || !living.ready;
  input("clearBaseline").disabled = !a || !living.ready;
  if ($("map6")) input("map6").disabled = !a || !living.ready;
  text("livingA", a ? "A · " + a.state_blake3.slice(0, 8) : "");
  $("livingA").title = a?.state_blake3 ?? "";
  $("livingDiff").innerHTML = !a
    ? "Pin this run, then adjust the priors to compare outcomes."
    : !diff
      ? "Comparing with A…"
      : `<div class="lwMetrics">
      ${metric("Δ Pop", signed(diff.delta_pop_sum))}
      ${metric("Δ Polities", signed(diff.delta_polities))}
      ${metric("Δ Ruins", signed(diff.delta_ruin_sites))}
      ${metric("Mean |Δ furnace|", round(diff.mean_abs_delta_t_furnace_c, 1) + " °C")}
      ${metric("Changed nodes", count(diff.changed_nodes) + " / " + count(diff.total_nodes))}
    </div><button id="showDiff">View B − A at Present</button>`;
  if ($("showDiff")) $("showDiff").onclick = () => $("map6").click();
}

export function updatePins() {
  const root = $("livingPinList");
  root.textContent = living.pins.length
    ? ""
    : "Click the globe to pin a location.";
  for (const pin of living.pins) {
    const row = document.createElement("div");
    row.className = "lwPin";
    row.innerHTML = `<div class="lwHeading"><code>${pin.label}</code>
      <button aria-label="Remove center">×</button></div>
      <div class="lwActions"><button>Open in Local Extract</button><button>Export FPV</button></div>`;
    const [remove, local, fpv] = row.querySelectorAll("button");
    remove.onclick = () => {
      living.pins = living.pins.filter((p) => p.id !== pin.id);
      living.refreshPins();
    };
    local.onclick = () => {
      const place: Place = { center_lat: pin.lat, center_lon: pin.lon };
      Object.assign(app.world.extract, place);
      for (let i = 3; i <= 6; i++) view.focus[i] = { ...place };
      view.forgetWeather();
      invalidate(3);
      go(6);
    };
    fpv.onclick = () => living.export(pin);
    root.append(row);
  }
}

export function livingOptions(pop: HTMLElement) {
  pop.insertAdjacentHTML(
    "beforeend",
    `<label id="priceMaterial" class="row">Material
    <select aria-label="Material" id="material">${LIVING_MATERIALS.map(
      (m) => `<option value="${m.id}">${m.label}</option>`,
    ).join("")}</select></label>`,
  );
  pop.insertAdjacentHTML(
    "beforeend",
    `<label id="diffField" class="row">Compare
    <select aria-label="Comparison field" id="difference">${diffFields
      .map((f, i) => `<option value="${i}">${f.label}</option>`)
      .join("")}</select></label>`,
  );
  const difference = $<HTMLSelectElement>("difference");
  difference.value = String(living.diffField);
  difference.onchange = () => {
    living.diffField = +difference.value;
    living.layer();
    livingLegend();
  };
  const select = $<HTMLSelectElement>("material");
  select.value = String(living.material);
  select.onchange = () => {
    living.material = +select.value;
    living.layer();
    livingLegend();
  };
  input("map6").disabled = !living.baseline;
  input("map6").title = "Compare Present outcomes against pinned Baseline A";
}

export function livingLegend() {
  const layer = app.layer,
    el = $("legend");
  $("priceMaterial").hidden = layer !== 5;
  $("diffField").hidden = layer !== 6;
  el.hidden = false;
  const ramp =
    layer === 6 && living.diffField === 2
      ? ramps[layer].slice(1)
      : ramps[layer];
  el.classList.toggle("ramp", !!ramp.length);
  if (ramp.length)
    el.style.setProperty("--ramp", `linear-gradient(90deg,${ramp.join(",")})`);
  if (layer === 0) {
    el.innerHTML =
      '<i style="--key:#ffd282"></i>Overland <i style="--key:#61eaff"></i>Maritime <b style="--key:#fffcc6"></b>Hub <b style="--key:#ffc161"></b>Ruin';
  } else
    text(
      "legend",
      [
        "",
        "Polity colors · Dark borders · Gray unclaimed",
        "Population density · Log scale · 0 – " +
          count(living.summary?.pop_log_cap ?? 1200),
        "Furnace temperature · 250 – 1,900 °C",
        "Ruin intensity · 0 – 1 · Gold sites",
        LIVING_MATERIALS[living.material].label + " price · Low 0 – 1 High",
        living.diff
          ? diffFields[living.diffField].legend
          : "Computing Present differences…",
      ][layer],
    );
}
