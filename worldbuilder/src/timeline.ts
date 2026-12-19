import { refreshReset } from "./reset";
import { $ } from "./view";
import { app, full, view } from "./state/workbook";
import { text, round, input, icon, icons } from "./ui/common";
import { value, invalidate, go } from "./main";
import { fill } from "./ui/panels";

export function displayBudget() {
  const box = $("budget");
  const b =
    app.step <= 2 && full.genesis < 0
      ? full.budget(app.step, modelTime())
      : undefined;
  box.hidden = !b;
  const early = app.step === 1 && app.t < 1 && b;
  $("pastEnergy").hidden = !early;
  if (early) {
    full.u.meanTemp.value = early.mean;
    text(
      "pastEnergy",
      Math.round(early.flux).toLocaleString("en-US") +
        " W/m² · " +
        round(early.mean, 1) +
        " °C",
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
    " · Land ice " +
    Math.round(b.ice / 1e9).toLocaleString() +
    " · Snow " +
    Math.round(b.snow / 1e9).toLocaleString() +
    "\nTotal " +
    Math.round(b.total / 1e9).toLocaleString();
}

// One segment per change of process. Spend more of each segment near
// its recent end, while retaining the actual model fraction for locking.
const position = (t: number) => -Math.log10(1 - 0.9 * t);
const fraction = (x: number) => Math.min(1, Math.max(0, (1 - 10 ** -x) / 0.9));
const era = () => (full.genesis >= 0 ? 0 : app.step);
const cursor = () => era() + position(full.genesis >= 0 ? full.genesis : app.t);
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
const seasons = ["Winter", "Spring", "Summer", "Autumn"];
export function modelTime() {
  if (app.liveHistory && app.step === 1) return 1;
  // Advance from modern ice to the LGM at 21 ka, then retreat. Both
  // directions use the same solved ice fields at equal forcing.
  if (app.step === 2)
    return Math.min(1, app.t < 0.79 ? 1 - app.t / 0.79 : (app.t - 0.79) / 0.21);
  if (app.step === 6) return Math.min(1, app.t / 0.9);
  return app.t;
}
function labels() {
  const root = $("labels");
  const values = [
    Math.min(100, 1000 * value("planet.age_gyr")) + " Myr",
    value("tectonics.age_myr") + " Myr",
    "100 kyr",
    "10 kyr",
    "10 kyr",
    "1 kyr",
    value("detail.ecology_sim_years") + " yr",
  ];
  if (root.dataset.signature !== values.join()) {
    root.dataset.signature = values.join();
    root.replaceChildren(
      ...names.map((name, i) => {
        const el = document.createElement("button");
        el.title = "Jump to " + name + " · " + values[i];
        el.innerHTML = name + "<span>" + values[i] + "</span>";
        el.onclick = () => seek(i + 1e-7);
        return el;
      }),
    );
  }
  if (root.dataset.era !== String(era())) {
    root.dataset.era = String(era());
    Array.from(root.children).forEach((el, i) =>
      el.classList.toggle("current", era() === i),
    );
  }
}
function readout() {
  if (era() === 0)
    return (
      round(full.genesis * Math.min(100, 1000 * value("planet.age_gyr")), 1) +
      " Myr"
    );
  if (app.step === 6)
    return app.t >= 0.9 && app.t < 1
      ? seasons[Math.min(3, Math.floor((app.t - 0.9) * 40))]
      : round(modelTime() * value("detail.ecology_sim_years"), 1) + " yr";
  const elapsed = round(
    (1 - app.t) * [0, value("tectonics.age_myr"), 100, 10, 10, 1][app.step],
    3,
  );
  return !elapsed
    ? "Present"
    : "−" + elapsed + (app.step === 1 ? " Myr" : " kyr");
}
export function time() {
  labels();
  displayBudget();
  const read = readout();
  $("now").title =
    app.step === 2
      ? (app.t === 1
          ? "Present ice"
          : app.t < 0.79
            ? "Ice advance"
            : "Ice retreat") + " · 100 kyr cycle · maximum 21 kyr ago"
      : app.step === 1
        ? full.genesis >= 0
          ? "Accretion · elapsed time since formation started"
          : "Plate history · time before present"
        : "Time in this stage";
  const handoff = $("handoff");
  handoff.hidden = app.step === 1;
  text(
    "handoff",
    app.step === 6 ? "↺  Formation" : "Next · " + names[app.step + 1],
  );
  text("now", crossing ? "Next · " + names[app.step + 1] : read);
  const el = input("time");
  el.value = String(cursor());
  el.setAttribute("aria-valuetext", names[era()] + " · " + read);
  fill(el);
  refreshReset(el);
  $("viewport").dataset.era = String(era());
  $<HTMLButtonElement>("lock").disabled =
    app.playing || full.genesis >= 0 || app.t === 1 || !$("progress").hidden;
  view.terrain.u.season.value =
    app.step === 6 && app.t >= 0.9
      ? Math.sin((app.t - 0.9) * 20 * Math.PI - Math.PI / 2) *
        Math.sin((app.t - 0.9) * 10 * Math.PI)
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
function setPosition(x: number) {
  const next = x <= 1 ? 1 : Math.min(6, Math.ceil(x) - 1);
  const pre = x < 1;
  const t = pre ? 0 : fraction(x - next);
  if (next !== app.step) go(next, false, t);
  full.genesis = pre ? fraction(x) : -1;
  app.t = t;
  app.redraw = true;
  time();
}
function seek(x: number) {
  if (app.playing) stop();
  setPosition(x);
}
async function advance() {
  if (era() === 0) {
    full.genesis = -1;
    app.t = 0;
    return;
  }
  if (app.step === 6) {
    stop();
    app.redraw = true;
    return;
  }
  const ticket = ++flight,
    next = app.step + 1;
  crossing = true;
  time();
  const ok = await view.align(next, modelTime());
  if (ticket !== flight) return;
  crossing = false;
  if (ok && app.playing) go(next, true, 0);
  else stop();
}
export function draw(ms: number) {
  if (
    app.playing &&
    !crossing &&
    $("viewport").dataset.ready === String(app.step)
  ) {
    const delta =
      (Math.min(ms - app.stamp, 100) * +input("speed").value) / 12000;
    const value = full.genesis >= 0 ? full.genesis : app.t;
    const t = fraction(position(value) + delta);
    if (full.genesis >= 0) full.genesis = t;
    else app.t = t;
    if (t >= 1) void advance();
    time();
  }
  app.stamp = ms;
  if (!crossing && (app.redraw || app.playing || app.step !== 1 || view.drag)) {
    app.redraw = false;
    view.draw(modelTime(), ms / 1000);
  }
  requestAnimationFrame(draw);
}
export function bindTimeline() {
  $("handoff").onclick = () => seek(app.step === 6 ? 0 : app.step + 1.0000001);
  $("play").onclick = () => {
    if (app.playing) {
      stop();
      time();
      return;
    }
    if (app.t >= 1) {
      if (app.step === 1) full.genesis = 0;
      app.t = 0;
    }
    app.playing = true;
    $("play").innerHTML = icon("pause");
    $("play").setAttribute("aria-label", "Pause");
    icons();
    time();
  };
  input("time").oninput = () => seek(+input("time").value);
  $("lock").onclick = () => {
    app.world.overrides["tectonics.age_myr"] = round(
      value("tectonics.age_myr") * app.t,
      3,
    );
    invalidate(1);
    go(1);
  };
}
