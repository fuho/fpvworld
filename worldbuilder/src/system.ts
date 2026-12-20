import "./system.css";
import { app, full } from "./state/workbook";
import { value } from "./main";
import { $ } from "./view";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const panel = document.createElement("section");
panel.id = "system";
panel.hidden = true;
panel.setAttribute("aria-label", "Star and orbit");
panel.innerHTML = `<div class="system-head"><div><small>ORIGIN &nbsp; / &nbsp; STELLAR SYSTEM</small>
<strong></strong></div><button id="leaveSystem"></button></div>
<canvas aria-label="Illustrative orbit with the star at one focus"></canvas>
<div class="system-bottom"><div id="orbitalFacts"></div>
<div><button id="orbitMotion"></button> <span>24 s per orbit · body sizes exaggerated</span></div></div>`;
$("viewport").append(panel);
const drawing = panel.querySelector("canvas")!;
const ctx = drawing.getContext("2d")!;
const heading = panel.querySelector("strong")!;
const leave = $("leaveSystem");
const play = $("orbitMotion");
const facts = $("orbitalFacts");
let automatic = false,
  paused = false,
  phase = 0,
  last = 0,
  frame = 0;
let target = "";
let zoom: Animation | undefined;
const fmt = (v: number) =>
  v.toLocaleString("en-US", { maximumSignificantDigits: 4 });
const tau = Math.PI * 2;
const stars = Array.from({ length: 360 }, (_, i) => [
  (i * 0.754877666) % 1,
  (i * 0.569840296) % 1,
  0.35 + (i % 13) / 20,
]);

// Mean anomaly advances uniformly. The clock here illustrates a single
// orbit, independent of the geological timeline and the simulation state.
function draw(now: number) {
  if (app.step !== 1 || app.replay || (automatic && $("progress").hidden)) {
    close(false);
    return;
  }
  if (!paused) phase = (phase + Math.max(0, now - last) / 24000) % 1;
  last = now;
  const c = app.info.constants;
  const a = value("orbit.distance_au"),
    e = value("orbit.eccentricity");
  const w = drawing.clientWidth,
    h = drawing.clientHeight;
  const pixel = Math.min(2, devicePixelRatio);
  if (
    drawing.width !== Math.round(w * pixel) ||
    drawing.height !== Math.round(h * pixel)
  ) {
    drawing.width = Math.round(w * pixel);
    drawing.height = Math.round(h * pixel);
  }
  ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#a5cbef77";
  for (const [x, y, size] of stars) ctx.fillRect(x * w, y * h, size, size);
  const mean = phase * tau;
  let angle = mean;
  for (let i = 0; i < 8; i++)
    angle -= (angle - e * Math.sin(angle) - mean) / (1 - e * Math.cos(angle));
  const radius = Math.max(1, Math.min(w * 0.38, h * 0.41));
  const minor = radius * Math.sqrt(1 - e * e);
  const cx = w / 2,
    cy = h / 2,
    x = cx + radius * Math.cos(angle),
    y = cy + minor * Math.sin(angle),
    star = cx + radius * e;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#648aa7";
  ctx.beginPath();
  ctx.ellipse(cx, cy, radius, minor, 0, 0, tau);
  ctx.stroke();
  ctx.strokeStyle = "#688da986";
  ctx.setLineDash([3, 5]);
  ctx.beginPath();
  ctx.moveTo(star, cy);
  ctx.lineTo(x, y);
  ctx.stroke();
  ctx.setLineDash([]);
  const disk = (
    u: number,
    v: number,
    r: number,
    fill: string | CanvasGradient,
  ) => {
    ctx.beginPath();
    ctx.arc(u, v, r, 0, tau);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  target = `scale(15) translate(${panel.clientWidth / 2 - drawing.offsetLeft - x}px,${panel.clientHeight / 2 - drawing.offsetTop - y}px)`;
  const sun = Math.max(
    6,
    Math.min(radius * 0.18, 23 * Math.sqrt(c.star_radius)),
  );
  const hot = c.star_temp_k > 6700,
    cool = c.star_temp_k < 4500;
  const tint = hot ? "#8bcbff" : cool ? "#ff814f" : "#ffc26b";
  const halo = ctx.createRadialGradient(star, cy, 0, star, cy, sun * 5);
  halo.addColorStop(0, tint);
  halo.addColorStop(0.24, tint + "55");
  halo.addColorStop(1, tint + "00");
  disk(star, cy, sun * 5, halo);
  const light = ctx.createRadialGradient(star, cy, 0, star, cy, sun);
  light.addColorStop(0, "#ffffff");
  light.addColorStop(0.78, hot ? "#e1f4ff" : "#fff2c4");
  light.addColorStop(1, tint);
  disk(star, cy, sun, light);
  const r = Math.max(
    5,
    Math.min(radius * 0.085, 11 * Math.sqrt(c.radius_km / 6371)),
  );
  const sunward = Math.atan2(cy - y, star - x);
  const ux = r * Math.cos(sunward),
    uy = r * Math.sin(sunward);
  const shade = ctx.createRadialGradient(
    x + ux,
    y + uy,
    0,
    x + ux,
    y + uy,
    2 * r,
  );
  shade.addColorStop(0, "#deffff");
  shade.addColorStop(0.38, "#59b8c5");
  shade.addColorStop(0.84, "#13283f");
  disk(x, y, r, shade);
  ctx.strokeStyle = "#71d5ed";
  ctx.stroke();
  ctx.fillStyle = "#d7efff";
  ctx.font = "12px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(fmt(a * (1 - e * Math.cos(angle))) + " AU", x, y - r - 10);
  ctx.fillStyle = tint;
  ctx.fillText(fmt(c.star_temp_k) + " K", star, cy + sun + 19);
  const title = app.world.master_seed;
  if (heading.textContent !== title) heading.textContent = title;
  const data = `${fmt(a * (1 - e))} – ${fmt(a * (1 + e))} AU   ·   ${fmt(c.year_days)} d   ·   ${fmt(c.flux)} W/m²`;
  if (facts.textContent !== data) facts.textContent = data;
  if (automatic && full.frames.length) {
    close(true);
    return;
  }
  if (!paused) frame = requestAnimationFrame(draw);
}

function close(fly: boolean) {
  cancelAnimationFrame(frame);
  zoom?.cancel();
  const finish = () => {
    if (panel.contains(document.activeElement))
      $("openSystem")?.focus({ preventScroll: true });
    panel.hidden = true;
    zoom = undefined;
  };
  if (!fly || reduced.matches || zoom) {
    finish();
    return;
  }
  zoom = panel.animate(
    [
      { transform: "scale(1)", opacity: 1 },
      { transform: target, opacity: 0 },
    ],
    { duration: 540, easing: "cubic-bezier(.58,.04,.57,1)", fill: "forwards" },
  );
  zoom.onfinish = () => {
    zoom?.cancel();
    finish();
  };
}
function refresh() {
  if (panel.hidden || zoom) return;
  cancelAnimationFrame(frame);
  draw(performance.now());
}
function open(auto: boolean) {
  if (!app.info || app.step !== 1 || app.replay || !panel.hidden) return;
  opening = false;
  automatic = auto;
  paused = reduced.matches;
  phase = 0.89;
  last = performance.now();
  panel.hidden = false;
  play.textContent = paused ? "Play" : "Pause";
  leave.textContent = auto ? "Skip" : "Zoom to planet";
  if (!auto) leave.focus({ preventScroll: true });
  refresh();
}
play.onclick = () => {
  paused = !paused;
  last = performance.now();
  play.textContent = paused ? "Play" : "Pause";
  refresh();
};
leave.onclick = () => close(!automatic);
$("origins").addEventListener("click", (event) => {
  if ((event.target as Element).closest("#openSystem")) open(false);
});
window.addEventListener("keydown", (event) => {
  if (!panel.hidden && event.key === "Escape") close(false);
});
new ResizeObserver(refresh).observe(drawing);
// Slow startup can also delay the constants. Wait for them only during
// the first solve. Never hold a streamed frame or reopen after an edit.
let opening = !reduced.matches;
let slow = false;
function changed() {
  if (full.frames.length || app.step !== 1 || $("progress").hidden)
    opening = false;
  if (opening && slow && app.info) open(true);
  else refresh();
}
const observer = new MutationObserver(changed);
observer.observe($("origins"), { attributes: true, childList: true });
observer.observe($("viewport"), { attributes: true });
observer.observe($("progress"), {
  childList: true,
  attributes: true,
  subtree: true,
});
setTimeout(() => {
  slow = true;
  changed();
}, 750);
