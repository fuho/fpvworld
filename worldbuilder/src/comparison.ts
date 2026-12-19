import { $, View } from "./view";
import { api } from "./observatory";

export function preview(source: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(800, source.width);
  canvas.height = Math.max(
    1,
    Math.round((source.height * canvas.width) / source.width),
  );
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#08111c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

export async function compare(view: View, id: number, r: any, key: string) {
  const root = document.createElement("section");
  root.id = "comparison";
  root.innerHTML = `<div class="obs-row"><b>Replay #${id}</b>
 <select aria-label="Compare images"><option>Split</option><option>Original</option><option>Current</option><option>Difference</option></select>
 <input aria-label="Split position" type="range" min="0" max="100" value="50">
 <button title="Toggle original highlight">Highlight</button>
 <button title="Post the current frame to this issue" class="primary">Attach current</button>
 <button title="Return to the restored interactive view">Explore</button></div>
 <div class="compare-frame"><img id="current" alt="Current build"><img id="original" alt="Original"><canvas id="diff"></canvas><canvas id="trace"></canvas><div id="divider"></div></div><p></p>`;
  document.body.append(root);
  const msg = root.querySelector("p")!;
  try {
    const { width, height } = r.viewport;
    const frame = root.querySelector<HTMLElement>(".compare-frame")!;
    const resize = () => {
      frame.style.width = "100%";
      frame.style.height = "100%";
      const ratio = Math.min(
        frame.clientWidth / width,
        frame.clientHeight / height,
      );
      frame.style.width = Math.floor(width * ratio) + "px";
      frame.style.height = Math.floor(height * ratio) + "px";
    };
    window.addEventListener("resize", resize);
    const before = $<HTMLImageElement>("original"),
      after = $<HTMLImageElement>("current");
    // Render at the original aspect ratio, regardless of the inbox window.
    const c = view.camera,
      ren = view.renderer;
    const aspect = c.aspect;
    const [w, h] = [view.canvas.width, view.canvas.height];
    const dpr = ren.getPixelRatio();
    const scale = Math.min(
      1.65,
      r.viewport.dpr || 1,
      4096 / Math.max(width, height),
    );
    try {
      ren.setPixelRatio(scale);
      ren.setSize(width, height, false);
      c.aspect = width / height;
      c.updateProjectionMatrix();
      view.draw(r.t, r.clock ?? 0);
      after.src = preview(view.canvas);
    } finally {
      c.aspect = aspect;
      c.updateProjectionMatrix();
      ren.setPixelRatio(dpr);
      ren.setSize(w / dpr, h / dpr, false);
      view.draw(r.t, r.clock ?? 0);
    }
    before.src = r.cleanImage || r.image;
    await Promise.all([before.decode(), after.decode()]);
    const diff = $<HTMLCanvasElement>("diff"),
      trace = $<HTMLCanvasElement>("trace");
    trace.width = diff.width = after.naturalWidth;
    trace.height = diff.height = after.naturalHeight;
    const ctx = diff.getContext("2d", { willReadFrequently: true })!;
    const pixels = (src: HTMLImageElement) => {
      ctx.drawImage(src, 0, 0, diff.width, diff.height);
      return ctx.getImageData(0, 0, diff.width, diff.height);
    };
    const a = pixels(before),
      b = pixels(after);
    let changed = 0;
    for (let k = 0; k < a.data.length; k += 4) {
      let max = 0;
      for (let j = k; j < k + 3; j++) {
        const d = Math.abs(a.data[j] - b.data[j]);
        max = Math.max(d, max);
        a.data[j] = d * 3;
      }
      if (max > 24) changed++;
    }
    ctx.putImageData(a, 0, 0);
    const path = trace.getContext("2d")!;
    path.strokeStyle = "#ff4970";
    path.lineWidth = 3;
    for (const p of r.highlight)
      path.lineTo((p.x * trace.width) / width, (p.y * trace.height) / height);
    if (r.highlight.length === 1) {
      const p = r.highlight[0];
      path.arc(
        (p.x * trace.width) / width,
        (p.y * trace.height) / height,
        7,
        0,
        2 * Math.PI,
      );
    }
    path.stroke();
    const select = root.querySelector("select")!,
      range = root.querySelector("input")!;
    const [mark, attach, explore] = root.querySelectorAll("button");
    const paint = () => {
      const mode = select.value;
      $("divider").hidden = range.hidden = mode !== "Split";
      $("divider").style.left = range.value + "%";
      diff.hidden = mode !== "Difference";
      before.hidden = mode === "Current";
      before.style.clipPath =
        mode === "Split"
          ? "inset(0 " + (100 - Number(range.value)) + "% 0 0)"
          : "";
      range.style.setProperty("--pct", range.value + "%");
      resize();
    };
    select.onchange = range.oninput = paint;
    const slide = (event: PointerEvent) => {
      if (select.value !== "Split") return;
      const box = frame.getBoundingClientRect();
      range.value = String((100 * (event.clientX - box.left)) / box.width);
      paint();
    };
    frame.onpointerdown = (e) => {
      frame.setPointerCapture(e.pointerId);
      slide(e);
    };
    frame.onpointermove = (e) => {
      if (frame.hasPointerCapture(e.pointerId)) slide(e);
    };
    mark.onclick = () => (trace.hidden = !trace.hidden);
    explore.onclick = () => {
      window.removeEventListener("resize", resize);
      root.remove();
      history.replaceState(null, "", location.pathname);
    };
    const result = [
      key === r.stageKey ? "Stage key matched" : "Stage key changed",
      r.cleanImage
        ? ((100 * changed) / (diff.width * diff.height)).toFixed(2) +
          "% of pixels changed by >24/255 in any channel"
        : "Legacy capture includes ink and an unknown cloud time. Compare visually.",
      r.frame?.yearMyr !== undefined
        ? "Live globe frame replayed at its recorded planetary date."
        : r.calculation || r.viewport.transition || r.frame?.terrain
          ? "Captured during calculation. Comparing with the completed solve."
          : "",
    ]
      .filter(Boolean)
      .join(" · ");
    attach.onclick = async () => {
      attach.disabled = true;
      try {
        await api(String(id), {
          body: "Current replay · " + result,
          revision: (await api("build")).revision,
          image: after.src,
        });
        msg.textContent = "Current view attached to #" + id;
      } catch (e) {
        attach.disabled = false;
        msg.textContent = String(e);
      }
    };
    msg.textContent = result;
    paint();
    root.dataset.result = result;
    root.dataset.ready = "true";
  } catch (e) {
    msg.textContent = "Unable to compare. " + String(e);
  }
}
