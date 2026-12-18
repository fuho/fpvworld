import { $, format } from "../view";
import { app, view } from "../state/workbook";
import { text, titles, steps, icon, round, icons } from "./common";
import { navigate, change, leaveZoom, value } from "../main";
import {
  focusFields,
  groups,
  scope,
  group,
  slider,
  outputInfo,
  stats,
} from "./panels";
import { run } from "../worker-client";
import { displayBudget, time } from "../timeline";
import { views, layers } from "./layers";

export function render() {
  $("compression").hidden = app.step !== 6;
  $("origins").hidden = app.step !== 1;
  $("sitePanel").hidden = app.step === 1;
  text(
    "guide",
    [
      "",
      "Set the star and orbit, then shape the crust. Scrub time to see the plates move.",
      "Trace rain to rivers. Click the globe to choose a 625 km watershed.",
      "Follow a trunk river or ridge. Place the 80 km frame to study glacial and coastal erosion.",
      "Inspect valley walls in Cutaway. Choose a 10 km basin for sediment transport.",
      "Follow the channel, then drag the dot to rotate your local extract.",
      "Test plant growth against flooding and soil loss. Export always uses the whole footprint.",
    ][app.step],
  );
  text("counter", "Step 0" + app.step + " / 06");
  document.querySelector("h1")!.textContent = titles[app.step];
  $("steps").innerHTML = steps
    .slice(1)
    .map(
      (s, i) =>
        '<button data-step="' +
        (i + 1) +
        '" class="' +
        (app.step === i + 1 ? "current" : i + 1 < app.dirty ? "visited" : "") +
        '"><b>' +
        (i + 1) +
        "</b>" +
        s +
        "</button>",
    )
    .join("");
  $("steps")
    .querySelectorAll("button")
    .forEach((b, i) => {
      b.onclick = () => navigate(i + 1);
      if (i + 1 === app.step) b.setAttribute("aria-current", "step");
      const tag = document.createElement("span");
      tag.className = "resolution";
      b.append(tag);
    });
  $("controls").replaceChildren();
  if (app.step > 1) focusFields();
  else {
    $("controls").innerHTML = '<div id="jump"></div>';
    for (const [k, label] of [
      ["star", "Orbit"],
      ["planet", "Planet"],
      ["tectonics", "Plates"],
    ]) {
      const b = document.createElement("button");
      b.textContent = label;
      b.title = "Jump to " + groups[k][0];
      b.onclick = () => {
        const section = $("section-" + k);
        if (!section) return;
        section.scrollIntoView({ block: "start" });
        section.focus({ preventScroll: true });
      };
      $("jump").append(b);
    }
    $("jump").insertAdjacentHTML(
      "beforeend",
      '<span id="jumpEnergy" title="Estimated mean surface temperature"></span>',
    );
  }
  const list = app.params.filter((p) => scope(p) === app.step);
  for (const tier of [0, 1, 2]) {
    let root = $("controls");
    const subset = list
      .filter((p) => p.tier === tier)
      .sort(
        (a, b) =>
          Number(b.key === "tectonics.age_myr") -
          Number(a.key === "tectonics.age_myr"),
      );
    if (tier === 1 && !subset.length) continue;
    if (tier) {
      const drawer = document.createElement("details");
      drawer.innerHTML =
        "<summary>" +
        (tier === 1 ? "Minor parameters" : "Physics & solver overrides") +
        "</summary>";
      root.append(drawer);
      root = drawer;
    }
    const sections = [
      [],
      ["star", "planet", "tectonics", "origins"],
      ["atmo"],
      ["watershed"],
      ["regional"],
      ["meso"],
      ["detail"],
    ][app.step];
    for (const k of sections) {
      const items = subset.filter(
        (p) =>
          p.key.startsWith(k + ".") ||
          (k === "tectonics" && p.key.startsWith("geology.")) ||
          (k === "star" && p.key.startsWith("orbit.")) ||
          (k === "atmo" && p.key.startsWith("climate.")),
      );
      if ((!tier || k === "origins") && items.length) {
        root.insertAdjacentHTML("beforeend", group(k));
        const heading = root.lastElementChild as HTMLElement;
        heading.id = "section-" + k;
        heading.tabIndex = -1;
      }
      if (k === "star")
        items.sort(
          (a, b) =>
            Number(b.key === "star.mass_solar") -
            Number(a.key === "star.mass_solar"),
        );
      for (const p of items) {
        slider(p, root);
      }
    }
    for (const p of subset.filter((p) =>
      /^(override|fluvial|topology)\./.test(p.key),
    ))
      slider(p, root);
    if (tier === 2 && app.info) {
      for (const i of [[], [9, 0, 1, 2], [3, 4], [5], [6], [7], [8]][
        app.step
      ]) {
        const sel = document.createElement("select"),
          k = app.info.names[i];
        sel.setAttribute("aria-label", k);
        for (const v of [app.info.ids[i], app.info.alternates[i]].filter(
          Boolean,
        ))
          sel.add(new Option(v, v));
        sel.value = app.world.solvers[k] ?? app.info.ids[i];
        sel.disabled = !app.info.alternates[i];
        sel.onchange = () => {
          app.world.solvers[k] = sel.value;
          change();
        };
        root.append(sel);
      }
    }
  }
  $("back").hidden = app.step === 1;
  $("next").innerHTML =
    app.step === 6
      ? icon("download") + "Export bundle"
      : "Next · " + steps[app.step + 1] + icon("arrow-right");
  if (app.step === 6) {
    const b = document.createElement("button");
    b.id = "bake";
    b.className = "primary";
    b.style.cssText = "width:100%;margin-top:16px;height:38px";
    b.onclick = () => {
      if (app.zoomArea) leaveZoom(false);
      app.baked = true;
      run();
    };
    $("outputInfo").after(b);
    outputInfo();
  }
  $("timeline").hidden = app.step === 3;
  $("lock").hidden = app.step !== 1;
  displayBudget();
  text(
    "help",
    app.step === 1
      ? "Drag to orbit  ·  Scroll to zoom"
      : app.step === 5
        ? "Drag the box to move  ·  Drag the dot to rotate"
        : app.step === 6
          ? "Drag to orbit  ·  Scroll to zoom"
          : "Click to place focus  ·  Drag to orbit",
  );
  text("location", format(app.step < 3 ? view.focus[3] : view.focus[app.step]));
  const labels = [
    [],
    [
      "−" + value("tectonics.age_myr") + " Myr",
      "−" + round(value("tectonics.age_myr") * 0.75, 1),
      "−" + round(value("tectonics.age_myr") * 0.5, 1),
      "−" + round(value("tectonics.age_myr") * 0.25, 1),
      "Present",
    ],
    ["LGM", "−15 kyr", "−10 kyr", "−5 kyr", "Present"],
    [],
    ["−2 Myr", "−1.5", "−1", "−0.5", "Present"],
    ["−50 kyr", "−37.5", "−25", "−12.5", "Present"],
    [
      "0 yr",
      "25%",
      "50%",
      "75%",
      value("detail.ecology_sim_years") / 1000 + " kyr",
    ],
  ][app.step];
  $("labels").innerHTML = labels.map((v) => "<span>" + v + "</span>").join("");
  stats();
  views();
  layers();
  icons();
  time();
}
