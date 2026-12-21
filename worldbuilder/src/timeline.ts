import { living } from "./living/session";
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
    app.step <= 2
      ? recent
        ? full.budget(2, 1 - full.iceAt(app.before))
        : full.budget(app.step, modelTime())
      : undefined;
  box.hidden = !b;
  const early = app.step === 1 && app.before > 0 && !recent && b;
  $("pastEnergy").hidden = !early;
  if (early) {
    full.u.meanTemp.value = early.mean;
    const tempVal =
      typeof early.surfaceTemp === "number" ? early.surfaceTemp : early.mean;
    text(
      "pastEnergy",
      Math.round(early.flux).toLocaleString("en-US") +
        " W/m² · " +
        round(tempVal, 1) +
        " °C · Mantle " +
        round(early.speed, 1) +
        " mm/yr",
    );
  } else if (app.info)
    full.u.meanTemp.value = app.info.constants.mean_temp_c;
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
  const steamLine =
    b.steam > 1e6
      ? " · Steam " + Math.round(b.steam / 1e9).toLocaleString()
      : "";
  box.title =
    "Sea level relative to the present. Liquid equivalent in km³\nOcean " +
    Math.round(b.ocean / 1e9).toLocaleString() +
    " · Lakes " +
    Math.round(b.lakes / 1e9).toLocaleString() +
    " · Land ice " +
    Math.round(b.ice / 1e9).toLocaleString() +
    " · Snow " +
    Math.round(b.snow / 1e9).toLocaleString() +
    steamLine +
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
const era = () => (app.step === 1 && full.liveRegime === 0 ? 0 : app.step);
export const axis = () =>
  clock(
    value("planet.age_gyr") || (app.params.length ? 0 : 4.54),
    app.world.overrides["tectonics.age_myr"],
  );
export function setDate(before: number) {
  const c = axis();
  app.before = Math.max(0, Math.min(before, c.age));
  full.genesis = -1;
}
export function modelTime() {
  if (app.step === 7) return 1;
  if (app.liveHistory && app.step === 1) {
    if (!app.replay && full.frames.length >= 2) {
      const top = full.frames[full.frames.length - 1].year;
      return top > 0 ? Math.max(0, Math.min(1, liveDisplayYear / top)) : 1;
    }
    return 1;
  }
  const c = axis();
  const t = app.before;
  if (app.step === 1) return c.age > 0 ? Math.max(0, (c.age - t) / c.age) : 1;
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
let livingCursor = 0;
function livingTime() {
  const el = input("time"),
    tick = $("ticks"),
    root = $("labels");
  const { summary, curve, index } = living;
  const disabled = !living.ready || app.layer === 6;
  el.max = String((summary?.frame_count ?? 239) - 1);
  el.step = "1";
  el.value = String(index);
  el.disabled = input("play").disabled = disabled;
  $("handoff").hidden = true;
  if (!app.playing) livingCursor = index;
  const key = "living-" + (summary?.state_blake3 ?? "");
  if (root.dataset.signature !== key) {
    tick.dataset.key = root.dataset.signature = key;
    delete root.dataset.era;
    root.replaceChildren();
    tick.replaceChildren();
    tick.title = "Grounded ice above the present baseline";
    if (curve && summary) {
      const points = summary.frame_years
        .map((_, i) => i + "," + (10 - curve[3 * i + 2] * 9).toFixed(2))
        .join(" ");
      tick.innerHTML = `<svg width="100%" height="100%" aria-hidden="true"
        viewBox="0 0 ${el.max} 11" preserveAspectRatio="none">
        <polyline points="${points}" stroke="#8bd4ff" fill="none" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
    }
    const marks = summary?.band_boundaries_yr ?? [50000, 12000, 2000, 0];
    marks.forEach((yr, i) => {
      const b = document.createElement("button");
      const at = summary?.frame_years.indexOf(yr) ?? [0, 38, 138, 238][i];
      b.style.left = (100 * at) / +el.max + "%";
      b.innerHTML = yr
        ? yr / 1000 +
          " ka<span>" +
          ["LGM", "Neolithic", "Classical"][i] +
          "</span>"
        : "Present";
      b.onclick = () => {
        stop();
        living.seek(at);
      };
      root.append(b);
    });
  }
  Array.from(root.children).forEach((el, i) => {
    (el as HTMLButtonElement).disabled = disabled;
    el.classList.toggle(
      "current",
      i ===
        (summary?.band_boundaries_yr.filter((y) => y >= app.before).length ??
          4) -
          1,
    );
  });
  const read = app.before
    ? app.before >= 1000
      ? app.before / 1000 + " ka"
      : app.before + " yr BP"
    : "Present";
  text("now", read);
  el.title = $("now").title =
    read + " · Frame " + (index + 1) + " / " + (+el.max + 1);
  el.setAttribute("aria-valuetext", el.title);
  fill(el);
  refreshReset(el);
  const data = $("viewport").dataset;
  data.era = "7";
  data.beforeYears = String(app.before);
  data.ageYears = String(axis().age - app.before);
  full.beforeYears = app.before;
  text(
    "scale",
    curve ? "Sea level " + round(curve[3 * index + 1], 1) + " m" : "",
  );
}

export function time() {
  if (app.step === 7) return livingTime();
  const scrubber = input("time");
  if (scrubber.max !== "7") {
    scrubber.max = "7";
    scrubber.step = "0.0000001";
    scrubber.disabled = input("play").disabled = false;
    $("ticks").replaceChildren();
    delete $("ticks").dataset.key;
    delete $("viewport").dataset.livingState;
  }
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
    app.playing || !app.before || !$("progress").hidden;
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
let nextAmbientDraw = 0;
let liveDisplayYear = 0;
let liveFromYear = 0;
let liveTargetYear = 0;
let liveTweenStart = 0;
let liveTweenDurMs = 450;
let lastEraArrivalMs = 0;
let avgEraGapMs = 450;
let nextLiveDraw = 0;
let lastLiveTimeUiMs = 0;
export function notifyLiveEra(yearMyr: number, prevYearMyr: number) {
  const now = performance.now();
  if (yearMyr <= 0 || prevYearMyr < 0) {
    liveDisplayYear = liveFromYear = liveTargetYear = yearMyr;
    lastEraArrivalMs = now;
    liveTweenStart = now;
    nextLiveDraw = 0;
    return;
  }
  const gap = lastEraArrivalMs > 0 ? Math.min(2000, Math.max(80, now - lastEraArrivalMs)) : 450;
  avgEraGapMs = avgEraGapMs * 0.65 + gap * 0.35;
  lastEraArrivalMs = now;
  liveFromYear = Math.max(liveDisplayYear, prevYearMyr);
  liveTargetYear = yearMyr;
  liveTweenStart = now;
  liveTweenDurMs = Math.max(180, Math.min(850, avgEraGapMs * 0.92));
}
export function resetLiveEra() {
  liveDisplayYear = 0;
  liveFromYear = 0;
  liveTargetYear = 0;
  lastEraArrivalMs = 0;
  nextLiveDraw = 0;
  lastLiveTimeUiMs = 0;
}
export function draw(ms: number) {
  if (document.hidden) {
    app.stamp = ms;
    requestAnimationFrame(draw);
    return;
  }
  if (
    app.playing &&
    !crossing &&
    $("viewport").dataset.ready === String(app.step)
  ) {
    if (app.step === 7) {
      const last = Number(input("time").max);
      livingCursor = Math.min(
        last,
        livingCursor +
          (Math.max(0, Math.min(ms - app.stamp, 100)) * +input("speed").value) /
            100,
      );
      if (livingCursor === last) stop();
      if (Math.floor(livingCursor) !== living.index)
        living.seek(Math.floor(livingCursor));
    } else {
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
  } else if (!crossing) {
    const liveTweening =
      app.liveHistory &&
      app.step === 1 &&
      !app.replay &&
      !view.reducedMotion &&
      full.frames.length >= 2 &&
      liveDisplayYear < liveTargetYear - 1e-4;
    if (liveTweening && ms >= nextLiveDraw) {
      const u = Math.min(1, (ms - liveTweenStart) / Math.max(1, liveTweenDurMs));
      liveDisplayYear = liveFromYear + (liveTargetYear - liveFromYear) * u;
      nextLiveDraw = ms + 33;
      if (ms - lastLiveTimeUiMs >= 100) {
        lastLiveTimeUiMs = ms;
        setDate(Math.max(0, value("tectonics.age_myr") - liveDisplayYear) * 1e6);
        time();
      }
      app.redraw = false;
      view.draw(modelTime(), ms / 1000);
    } else {
      const urgent = app.redraw || app.playing || view.drag;
      const ambient =
        !urgent &&
        app.step >= 2 &&
        app.step <= 6 &&
        !view.reducedMotion &&
        ms >= nextAmbientDraw;
      if (urgent || ambient) {
        app.redraw = false;
        const windActive = app.step === 2 && view.globe.wind;
        nextAmbientDraw = ms + (windActive ? 33 : 50);
        view.draw(modelTime(), ms / 1000);
      }
    }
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
    if (app.step === 7) {
      if (!app.before) living.seek(0);
      livingCursor = living.index;
    } else if (!app.before) {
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
  input("time").oninput = () => {
    const x = +input("time").value;
    if (app.step !== 7) return seek(x);
    if (app.playing) stop();
    living.seek(x);
  };
  $("lock").onclick = () => {
    app.world.overrides["planet.age_gyr"] = (axis().age - app.before) / 1e9;
    delete app.world.overrides["tectonics.age_myr"];
    invalidate(1);
    go(1);
  };
}
