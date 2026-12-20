import { inspectPoint } from "./site";
import { api } from "./observatory";
import { preview as cleanPreview } from "./comparison";
import { $, View } from "./view";
import { Vector2 } from "three";

export function debugWand(
  view: View,
  state: (camera: View["camera"]) =>
    | {
        step: number;
        beforeYears: number;
        frame: { job: number; complete: boolean };
      }
    | undefined,
  download: (b: Blob, n: string) => void,
  openIssues: (id: number) => void,
) {
  // Save the descriptor when the renderer presents a frame, never when
  // a pending worker request changes the controls. A navigation cover
  // retains the last rendered view. Other unbound draws cannot be saved.
  const camera = view.camera.clone();
  let presented: ReturnType<typeof state>;
  let layerName: string | null | undefined;
  view.onPresented = (active) => {
    const frame = state(active);
    if (!frame) {
      if (!view.cover) presented = undefined;
      return;
    }
    camera.copy(active);
    presented = structuredClone(frame);
    layerName = document.querySelector(
      "#layer input:checked + span",
    )?.textContent;
  };
  const still = document.createElement("canvas");
  const frozen = view.camera.clone();
  let capture: typeof presented;
  let header: object;
  const tool = $("wand");
  const paper = document.createElement("canvas");
  paper.id = "markup";
  paper.hidden = true;
  $("viewport").append(paper);
  const ctx = paper.getContext("2d")!;
  const panel = document.createElement("div");
  panel.id = "report";
  panel.hidden = true;
  panel.innerHTML = `<div class="row"><strong>Debug report</strong><button title="Close debug wand">×</button></div>
    <label><input type="checkbox" id="autoPost" title="Send each capture to the local issue inbox"> Automatically post to Observatory</label>
    <select id="collect" title="File new reports directly in an investigation" aria-label="Investigation for new reports"><option value="">Inbox · Ungrouped</option></select>
    <p role="status"></p>
    <button id="posted" hidden title="Open this report"></button>
    <textarea rows="3" placeholder="Describe what looks wrong…" aria-label="Report notes" title="Notes included when copying or saving"></textarea>
    <button id="obsSend" title="Post a note to the local inbox">Post note</button>
    <div class="row"><button title="Draw a new highlight">Redraw</button><button title="Save JSON with image and state">Save</button><button title="Copy JSON with image and state" class="primary">Copy</button></div>`;
  $("viewport").append(panel);
  const [close, redraw, save, copy] = panel.querySelectorAll(
    ".row button",
  ) as NodeListOf<HTMLButtonElement>;
  const auto = $<HTMLInputElement>("autoPost"),
    send = $<HTMLButtonElement>("obsSend"),
    posted = $<HTMLButtonElement>("posted");
  const collect = $<HTMLSelectElement>("collect");
  const key = "wb-observatory-auto";
  auto.disabled = !["127.0.0.1", "localhost"].includes(location.hostname);
  auto.checked = !auto.disabled && localStorage.getItem(key) !== "off";
  auto.onchange = () => localStorage.setItem(key, auto.checked ? "on" : "off");
  let issue = 0,
    revision = "unknown";
  async function post() {
    const captured = report,
      note = notes.value.trim();
    if (!captured) return;
    send.disabled = true;
    try {
      const saved = issue
        ? await api(String(issue), { body: note })
        : await api("", {
            report: { ...captured, notes: note },
            investigation: Number(collect.value),
          });
      if (captured !== report) return;
      issue = saved.id;
      collect.disabled = true;
      posted.hidden = false;
      posted.textContent = "Open issue #" + issue + " ↗";
      if (note && notes.value.trim() === note) notes.value = "";
      send.textContent = "Post note";
    } catch (e) {
      if (captured === report) {
        status.textContent =
          "Local save failed. Copy or save JSON. " + String(e);
        send.textContent = "Retry post";
      }
    } finally {
      if (captured === report) send.disabled = !!issue && !notes.value.trim();
    }
  }
  send.onclick = post;
  posted.onclick = () => {
    const id = issue;
    toggle(false);
    openIssues(id);
  };
  const notes = panel.querySelector("textarea")!;
  const status = panel.querySelector("p")!;
  let points: Vector2[] = [];
  let pointer = -1;
  let report: object | undefined;
  const json = () => JSON.stringify({ ...report, notes: notes.value });
  const reset = () => {
    capture = undefined;
    still.width = still.height = 0;
    report = undefined;
    collect.disabled = false;
    issue = 0;
    posted.hidden = true;
    send.disabled = auto.disabled;
    send.textContent = "Post report";
    panel.classList.remove("captured");
    pointer = -1;
    paper.width = paper.clientWidth;
    paper.height = paper.clientHeight;
    copy.disabled = save.disabled = true;
    status.textContent =
      "Draw around the issue to capture the map and settings. Reports stay on this computer.";
  };
  function toggle(open: boolean) {
    tool.setAttribute("aria-pressed", String(open));
    tool.classList.toggle("on", open);
    panel.hidden = paper.hidden = !open;
    if (!open) notes.value = "";
    else
      void api("build")
        .then((r) => (revision = r.revision))
        .catch(() => {});
    reset();
  }
  tool.onclick = () => toggle(panel.hidden);
  close.onclick = () => toggle(false);
  redraw.onclick = reset;
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) toggle(false);
  });
  document.querySelector("nav")!.addEventListener("click", () => toggle(false));
  notes.oninput = () => {
    if (issue) send.disabled = !notes.value.trim();
  };
  copy.onclick = async () => {
    const captured = report,
      content = json();
    try {
      await navigator.clipboard.writeText(content);
      if (report === captured && content === json())
        status.textContent =
          "Copied image and settings as JSON. Paste into chat or save a file.";
    } catch {
      status.textContent =
        "Clipboard unavailable. Save the report as JSON instead.";
    }
  };
  save.onclick = () =>
    download(
      new Blob([json()], { type: "application/json" }),
      "worldbuilder-debug.json",
    );
  paper.onpointerdown = (e) => {
    if (e.button !== 0 || pointer !== -1) return;
    reset();
    if (!presented) {
      status.textContent =
        "Waiting for the first map frame. Draw when the map appears.";
      return;
    }
    // Freeze the photograph and its camera before the first stroke. The
    // worker may finish several other epochs before pointerup.
    capture = presented;
    frozen.copy(camera);
    if (!view.cover) view.renderer.render(view.scene, frozen);
    const source = view.cover ?? view.canvas;
    still.width = source.width;
    still.height = source.height;
    const photo = still.getContext("2d")!;
    photo.drawImage(source, 0, 0);
    header = {
      cleanImage: cleanPreview(still),
      layerName,
      captured: new Date().toISOString(),
      viewport: {
        width: paper.width,
        height: paper.height,
        dpr: devicePixelRatio,
        transition: !!view.cover,
      },
    };
    ctx.fillStyle = "#08111c";
    ctx.fillRect(0, 0, paper.width, paper.height);
    ctx.drawImage(still, 0, 0, paper.width, paper.height);
    if (view.polygon.length && !view.cover) {
      ctx.beginPath();
      for (const p of view.polygon) ctx.lineTo(p.x, p.y);
      ctx.closePath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffdd91";
      ctx.stroke();
    }
    still.width = still.height = 0;
    pointer = e.pointerId;
    paper.setPointerCapture(pointer);
    points = [new Vector2(e.offsetX, e.offsetY)];
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = "#ff4970";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(e.offsetX, e.offsetY);
  };
  paper.onpointermove = (e) => {
    if (pointer !== e.pointerId) return;
    const p = new Vector2(e.offsetX, e.offsetY);
    if (p.distanceTo(points.at(-1)!) < 3) return;
    points.push(p);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  paper.onpointercancel = reset;
  paper.onpointerup = (e) => {
    if (pointer !== e.pointerId) return;
    pointer = -1;
    if (points.length === 1) {
      ctx.arc(points[0].x, points[0].y, 10, 0, Math.PI * 2);
      ctx.stroke();
    }
    const { width, height } = paper;
    if (!capture) return;
    const same =
      presented?.frame.job === capture.frame.job &&
      presented.beforeYears === capture.beforeYears &&
      presented.step === capture.step &&
      presented.frame.complete &&
      capture.frame.complete &&
      !view.cover;
    const pick = (p: Vector2) =>
      capture!.step <= 2 || same ? view.pick(p, frozen, capture!.step) : null;
    const preview = document.createElement("canvas");
    preview.width = Math.min(800, width);
    preview.height = Math.round((height * preview.width) / width);
    preview
      .getContext("2d")!
      .drawImage(paper, 0, 0, preview.width, preview.height);
    const highlight = points.map((p) => ({
      x: p.x,
      y: p.y,
      location: pick(p),
    }));
    const samples = [];
    if (same && $("viewport").dataset.ready === String(capture.step)) {
      const center = points
        .reduce((v, p) => v.add(p), new Vector2())
        .divideScalar(points.length);
      const locations = [
        pick(center),
        ...highlight
          .filter((_, i) => i % Math.ceil(points.length / 6) === 0)
          .map((p) => p.location),
      ];
      for (const location of locations)
        if (location)
          samples.push({ location, ...inspectPoint(view, location) });
    }
    report = structuredClone({
      format: "WorldBuilderV5/debug-1",
      model: "7.3.1",
      build: revision,
      ...header,
      environment: {
        browser: navigator.userAgent,
        cores: navigator.hardwareConcurrency,
        isolated: crossOriginIsolated,
      },
      ...capture,
      highlight,
      samples,
      image: preview.toDataURL("image/jpeg", 0.72),
    });
    panel.classList.add("captured");
    save.disabled = copy.disabled = false;
    copy.click();
    if (auto.checked) void post();
  };
}
