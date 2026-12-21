import { livingPanel } from "../living/panel";
import { refreshReset, resetFor } from "../reset";
import { input } from "./common";
import { $, format } from "../view";
import { app, view } from "../state/workbook";
import { text, titles, steps, icon, icons } from "./common";
import { navigate, change, leaveZoom } from "../main";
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

const folded = new Map<string, boolean>();
function folds() {
  const controls = $("controls");
  for (const heading of controls.querySelectorAll<HTMLElement>(
    ":scope > .group",
  )) {
    const drawer = document.createElement("details");
    const summary = document.createElement("summary");
    summary.className = "group";
    summary.id = heading.id;
    summary.append(...heading.childNodes);
    drawer.append(summary);
    heading.replaceWith(drawer);
    while (
      drawer.nextElementSibling &&
      !drawer.nextElementSibling.matches(".group,details")
    )
      drawer.append(drawer.nextElementSibling);
    drawer.open = true;
  }
  controls.querySelectorAll("details").forEach((drawer, i) => {
    const id = app.step + "-" + i;
    if (folded.has(id)) drawer.open = !folded.get(id);
    drawer.ontoggle = () => folded.set(id, !drawer.open);
  });
}
export function render() {
  refreshReset(input("seed"));
  $("compression").hidden = app.step !== 6;
  $("origins").hidden = app.step !== 1;
  const living = app.step === 7;
  document.body.classList.toggle("living", living);
  $("stats").hidden = living;
  $("sitePanel").hidden = app.step === 1 || living;
  text(
    "guide",
    [
      "",
      "Play through Plates to follow moving crust. In Layers, compare plate motion and seafloor age.",
      "Explore repeated advances and retreats over the last million years. Click the globe to choose a 625 km watershed.",
      "Follow a trunk river or ridge. Place the 80 km frame to study glacial and coastal erosion.",
      "Inspect valley walls in Cutaway. Choose a 10 km basin for sediment transport.",
      "Drag the gold corners to resize the local map. Drag the round handle to rotate it.",
      "Test plant growth against flooding and soil loss. Export always uses the whole footprint.",
      "Trace 50,000 years of settlement and trade. Click the globe to pin a center of detail.",
    ][app.step],
  );
  text("counter", "Step 0" + app.step + " / 07");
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
  if (living) livingPanel();
  else workbookControls();
  $("back").hidden = app.step === 1 || living;
  $("next").innerHTML = living
    ? icon("arrow-left") + "Local extract"
    : app.step === 6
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

  if (!living) folds();
  $("previousFrame").title = "Previous · " + steps[app.step - 1];
  $("nextFrame").title =
    "Open " + steps[app.step + 1] + " at the selected footprint";
  $("frameSize").title =
    app.step === 5
      ? "Drag corners to resize the map and the round handle to rotate."
      : "Drag the rectangle to move the map.";
  $("lock").hidden = app.step !== 1;
  displayBudget();
  text(
    "help",
    living
      ? "Click to pin  ·  Drag to orbit  ·  Scroll to zoom"
      : app.step === 1
        ? "Drag to orbit  ·  Scroll to zoom"
        : app.step === 5
          ? "Corners resize  ·  Circle rotates"
          : app.step === 6
            ? "Drag to orbit  ·  Scroll to zoom"
            : "Click to place focus  ·  Drag to orbit",
  );
  text(
    "location",
    format(
      living
        ? (view.livingFocus ?? view.focus[3])
        : app.step < 3
          ? view.focus[3]
          : view.focus[app.step],
    ),
  );
  stats();
  views();
  layers();
  icons();
  time();
}

function workbookControls() {
  if (app.step > 1) focusFields();
  else {
    $("controls").innerHTML = '<div id="jump"><small>Jump to</small></div>';
    for (const [k, label] of [
      ["star", "Orbit"],
      ["planet", "Planet"],
      ["tectonics", "Plates"],
      ["origins", "Origin"],
    ]) {
      const b = document.createElement("button");
      b.textContent = label;
      b.title = "Jump to " + groups[k][0];
      b.onclick = () => {
        const section = $("section-" + k);
        if (!section) return;
        (section.parentElement as HTMLDetailsElement).open = true;
        $("jump")
          .querySelectorAll("button")
          .forEach((other) => other.classList.toggle("active", other === b));
        section.scrollIntoView({ block: "start" });
        section.focus({ preventScroll: true });
      };
      $("jump").append(b);
    }
  }
  const list = app.params.filter(
    (p) => p.key !== "tectonics.age_myr" && scope(p) === app.step,
  );
  for (const tier of [0, 1, 2]) {
    let root = $("controls");
    const subset = list.filter((p) => p.tier === tier);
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
          if (sel.value === app.info.ids[i]) delete app.world.solvers[k];
          else app.world.solvers[k] = sel.value;
          change();
        };
        const label = document.createElement("label");
        label.textContent = k.replaceAll("_", " ");
        label.append(sel);
        root.append(label);
        if (!sel.disabled) resetFor(sel, app.info.ids[i], k);
      }
    }
  }
}
