import { $ } from "./view";
import { app, full, view } from "./state/workbook";
import { text, round, input, icon, icons } from "./ui/common";
import { value, invalidate, go } from "./main";
import { fill } from "./ui/panels";

export function displayBudget() {
  const box = $("budget");
  const b = app.step <= 2 ? full.budget(app.step, app.t) : undefined;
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
  } else if (app.info) full.u.meanTemp.value = app.info.constants.mean_temp_c;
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
export function time() {
  displayBudget();
  const elapsed = round(
    (1 - app.t) * [0, value("tectonics.age_myr"), 21, 0, 2000, 50][app.step],
    2,
  );
  text(
    "now",
    app.step === 6
      ? round((app.t * value("detail.ecology_sim_years")) / 1000, 1) + " kyr"
      : !elapsed
        ? "Present"
        : "−" + elapsed + (app.step === 1 ? " Myr" : " kyr"),
  );
  input("time").value = String(app.t);
  fill(input("time"));
  $<HTMLButtonElement>("lock").disabled =
    app.playing || app.t === 1 || !$("progress").hidden;
}
export function stop() {
  app.playing = false;
  $("play").innerHTML = icon("play");
  icons();
  $("play").setAttribute("aria-label", "Play");
}
export function draw(ms: number) {
  if (app.playing) {
    app.t = Math.min(
      1,
      app.t + (Math.min(ms - app.stamp, 100) * +input("speed").value) / 24000,
    );
    if (app.t === 1) {
      stop();
      app.redraw = true;
    }
    time();
  }
  app.stamp = ms;
  if (app.redraw || app.playing || app.step !== 1 || view.drag) {
    app.redraw = false;
    view.draw(app.parked ? 1 : app.t, ms / 1000);
  }
  requestAnimationFrame(draw);
}
export function bindTimeline() {
  $("play").onclick = () => {
    if (app.playing) {
      stop();
      time();
      return;
    }
    if (app.t >= 1) app.t = 0;
    app.playing = true;
    $("play").innerHTML = icon("pause");
    $("play").setAttribute("aria-label", "Pause");
    icons();
  };
  input("time").oninput = () => {
    if (app.playing) stop();
    app.t = +input("time").value;
    time();
  };
  $("lock").onclick = () => {
    app.world.overrides["tectonics.age_myr"] = round(
      value("tectonics.age_myr") * app.t,
      3,
    );
    invalidate(1);
    go(1);
  };
}
