import { clock, stamp } from "./clock";
import { refreshReset } from "./reset";
import { $ } from "./view";
import { app, full, view } from "./state/workbook";
import { text, round, input, icon, icons } from "./ui/common";
import { value, invalidate, go } from "./main";
import { fill } from "./ui/panels";

export function displayBudget() {
  const box = $("budget");
  full.beforeYears = app.before;
  const recent = app.before <= 1e6 && full.budgets.length > 0;
  const b =
    app.step <= 2 && full.genesis < 0
      ? recent
        ? full.budget(2, 1 - full.iceAt(app.before))
        : full.budget(app.step, modelTime())
      : undefined;
  box.hidden = !b;
  const early = app.step === 1 && app.before > 0 && !recent && b;
  $("pastEnergy").hidden = !early;
  if (early) {
    full.u.meanTemp.value = early.mean;
    text(
      "pastEnergy",
      Math.round(early.flux).toLocaleString("en-US") +
        " W/m² · " +
        round(early.mean, 1) +
        " °C · Mantle " +
        round(early.speed, 1) +
        " mm/yr",
    );
  } else if (app.info)
    full.u.meanTemp.value =
      full.genesis >= 0
        ? (full.frames[0]?.budget.mean_temp_c ?? app.info.constants.mean_temp_c)
        : app.info.constants.mean_temp_c;
  if (!b) return;
  const html =
    "<span>Ocean <b>" +
    round(b.coverage * 100, 1) +
    "%</b></span><span>Sea level <b>" +
    (b.level >= 0 ? "+" : "") +
    round(b.level, 1) +
    " m</b></span><span>Frozen <b>" +
    round((100 * (b.ice + b.snow)) / Math.max(1, b.total), 2) +
    "%</b></span>";
  if (box.innerHTML !== html) box.innerHTML = html;
  box.title =
    "Sea level relative to the present. Liquid equivalent in km³\nOcean " +
    Math.round(b.ocean / 1e9).toLocaleString() +
    " · Lakes " +
    Math.round(b.lakes / 1e9).toLocaleString() +
    " · Land ice " +
    Math.round(b.ice / 1e9).toLocaleString() +
    " · Snow " +
    Math.round(b.snow / 1e9).toLocaleString() +
    "\nTotal " +
    Math.round(b.total / 1e9).toLocaleString();
}

let flight = 0,
  crossing = false;
const names = [
  "Origin",
  "Plates",
  "Ice",
  "Basins",
  "Valleys",
  "Floods",
  "Life",
];
const era = () => (full.genesis >= 0 ? 0 : app.step);
export const axis = () =>
  clock(
    value("planet.age_gyr") || (app.params.length ? 0 : 4.54),
    app.world.overrides["tectonics.age_myr"],
  );
export function setDate(before: number) {
  const c = axis();
  app.before = Math.max(0, Math.min(before, c.age));
  full.genesis =
    app.before > c.solid
      ? (c.age - app.before) / (c.age - c.solid)
      : app.step === 1 && c.solid === 0 && c.age < 1e8
        ? 1
        : -1;
}
export function modelTime() {
  if (app.liveHistory && app.step === 1) return 1;
  const c = axis();
  const t = app.before;
  if (app.step === 1) return c.solid ? Math.max(0, 1 - t / c.solid) : 1;
  if (app.step === 2) return 1 - full.iceAt(t);
  const years =
    app.step === 6
      ? Math.min(c.solid, value("detail.ecology_sim_years"))
      : c.marks[app.step];
  return years ? Math.max(0, 1 - t / years) : 1;
}
function labels() {
  const root = $("labels"),
    c = axis();
  const signature = c.marks.join();
  if (root.dataset.signature !== signature) {
    root.dataset.signature = signature;
    root.replaceChildren(
      ...names.map((name, i) => {
        const b = document.createElement("button");
        b.title =
          name +
          " · " +
          stamp(c.marks[i]) +
          " before present · " +
          stamp(c.age - c.marks[i]) +
          " since formation";
        b.innerHTML =
          name +
          "<span>" +
          (i === 0 ? "Formation" : "−" + stamp(c.marks[i])) +
          "</span>";
        b.onclick = () => seek(i);
        return b;
      }),
    );
  }
  const active = Math.min(6, Math.floor(c.position(app.before)));
  if (root.dataset.era !== String(active)) {
    root.dataset.era = String(active);
    Array.from(root.children).forEach((el, i) =>
      el.classList.toggle("current", active === i),
    );
  }
}
export function time() {
  labels();
  displayBudget();
  const c = axis(),
    x = c.position(app.before);
  const read = app.before > 0 ? "−" + stamp(app.before) : "Present";
  const elapsed = c.age - app.before;
  const info =
    stamp(elapsed) +
    " since formation · " +
    stamp(app.before) +
    " before present";
  const recent = app.step > 2 ? " · Local refinement of the recent record" : "";
  const tick = $("ticks");
  if (
    full.recent.length > 1 &&
    tick.dataset.key !== app.orbitKey &&
    full.climateReady
  ) {
    tick.dataset.key = app.orbitKey;
    // The thin profile shows changes in grounded ice at the same dates as
    // the scrubber. Uniform pixel sampling avoids vertical lines near today.
    const trace = Array.from({ length: 601 }, (_, i) => {
      const x = 2 + i / 120;
      return (
        (x * 100).toFixed(2) + "," + (9 - 9 * full.iceAt(c.date(x))).toFixed(2)
      );
    }).join(" ");
    tick.innerHTML =
      '<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 700 10" preserveAspectRatio="none"><polyline points="' +
      trace +
      '" stroke="#8bd4ff" fill="none" stroke-width="1.25"/></svg>';
    tick.title =
      "Grounded ice above the present baseline · final million years";
  }
  $("now").title = info + recent;
  const handoff = $("handoff");
  handoff.hidden = app.step === 1;
  text(
    "handoff",
    app.step === 6 ? "↺  Formation" : "Next · " + names[app.step + 1],
  );
  text("now", read);
  const el = input("time");
  el.value = String(x);
  el.setAttribute("aria-valuetext", names[era()] + " · " + info);
  el.title = info;
  fill(el);
  refreshReset(el);
  const viewport = $("viewport");
  viewport.dataset.era = String(era());
  viewport.dataset.beforeYears = String(app.before);
  viewport.dataset.ageYears = String(elapsed);
  $<HTMLButtonElement>("lock").disabled =
    app.playing || full.genesis >= 0 || !app.before || !$("progress").hidden;
  view.terrain.u.season.value =
    app.step === 6
      ? Math.sin(
          (-2 * Math.PI * app.before * 365.25) /
            (app.info?.constants.year_days ?? 365.25),
        )
      : 0;
}
export function stop() {
  if (crossing) {
    flight++;
    crossing = false;
    view.interrupt();
  }
  app.playing = false;
  $("play").innerHTML = icon("play");
  icons();
  $("play").setAttribute("aria-label", "Play");
}
function stageAt(x: number) {
  const follow = Math.max(1, Math.min(6, Math.floor(x)));
  if (input("autoScale").checked) return follow;
  const oldest =
    app.step === 1
      ? axis().age
      : app.step === 6
        ? value("detail.ecology_sim_years")
        : axis().marks[app.step];
  return axis().date(x) <= oldest ? app.step : follow;
}
function seek(x: number) {
  if (app.playing) stop();
  const next = stageAt(x);
  const before = axis().date(x);
  if (next !== app.step) go(next, false, before);
  setDate(before);
  app.redraw = true;
  time();
}
async function advance(next: number, before: number) {
  const ticket = ++flight;
  crossing = true;
  const ok = await view.align(next, modelTime());
  if (ticket !== flight) return;
  crossing = false;
  if (ok && app.playing) go(next, true, before);
  else stop();
}
let previewJob = -1;
let nextPreview = 0;
export function draw(ms: number) {
  if (
    app.playing &&
    !crossing &&
    $("viewport").dataset.ready === String(app.step)
  ) {
    const c = axis(),
      delta =
        (Math.max(0, Math.min(ms - app.stamp, 100)) * +input("speed").value) /
        12000;
    const x = Math.min(7, c.position(app.before) + delta);
    const next = stageAt(x);
    if (next !== app.step && !(app.step === 6 && x >= 3))
      void advance(next, c.date(x));
    else {
      setDate(c.date(x));
      if (x === 7) {
        stop();
        app.redraw = true;
      }
      time();
    }
  }
  app.stamp = ms;
  if (app.replay && app.liveHistory) {
    // Always archive every epoch. Only upload the newest complete mesh to
    // the GPU at each display interval. No callbacks survive cancel/retry.
    if (app.redraw && (previewJob !== app.job || ms >= nextPreview)) {
      app.redraw = false;
      previewJob = app.job;
      nextPreview = ms + 250;
      time();
      view.drawHistory(ms / 1000, app.step > 2 ? app.selectedArea : undefined);
    }
  } else if (
    !crossing &&
    (app.redraw || app.playing || app.step !== 1 || view.drag)
  ) {
    app.redraw = false;
    view.draw(modelTime(), ms / 1000);
  }
  requestAnimationFrame(draw);
}
export function bindTimeline() {
  $("handoff").onclick = () => seek(app.step === 6 ? 0 : app.step + 1);
  $("play").onclick = () => {
    if (app.playing) {
      stop();
      time();
      return;
    }
    if (!app.before) {
      const c = axis();
      setDate(
        app.step === 6
          ? Math.min(c.solid, value("detail.ecology_sim_years"))
          : c.marks[app.step === 1 ? 0 : app.step],
      );
    }
    app.playing = true;
    $("play").innerHTML = icon("pause");
    icons();
    $("play").setAttribute("aria-label", "Pause");
    time();
  };
  input("time").oninput = () => seek(+input("time").value);
  $("lock").onclick = () => {
    app.world.overrides["planet.age_gyr"] = (axis().age - app.before) / 1e9;
    delete app.world.overrides["tectonics.age_myr"];
    invalidate(1);
    go(1);
  };
}
