import { $ } from "./view";
import "./observatory.css";

export const endpoint = "/api/observatory/";
export async function api(path = "", data?: object) {
  if (!["127.0.0.1", "localhost"].includes(location.hostname))
    throw Error("Observatory is available on the local WorldBuilder server.");
  const res = await fetch(
    endpoint + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("Start the local WorldBuilder server to use Observatory.");
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
type Case = {
  id: number;
  kind: "issue" | "investigation";
  title: string;
  status: string;
  members: number[];
  topics: string[];
  updated: string;
  search: string;
  summary: {
    image: string;
    clean?: string;
    stage: string;
    seed: string;
    layer: number;
    layerName: string;
    mode: number;
    t: number;
    model: string;
    captured: string;
    build: string;
    overrides: Record<string, number>;
    stageKey: string;
  };
  events: {
    author: string;
    at: string;
    body: string;
    image?: string;
    revision: string;
  }[];
};
const esc = (s: unknown) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const date = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const image = (key: string) => endpoint + "images/" + encodeURIComponent(key);
const options = (items: string[], current: string) =>
  items
    .map(
      (name) =>
        "<option " +
        (name === current ? "selected" : "") +
        ">" +
        esc(name) +
        "</option>",
    )
    .join("");
const label = (i: Case) =>
  (i.kind === "issue" ? "#" : "Investigation #") + i.id;
const replay = (id: number) =>
  '<a class="obs-action" target="_blank" rel="noopener" href="?replay=' +
  id +
  '">Replay & compare ↗</a>';

function evidence(cases: Case[]) {
  const count = (key: "stage" | "seed" | "model") =>
    new Set(cases.map((c) => c.summary[key])).size;
  const common = cases[0].topics.filter((topic) =>
    cases.every((i) => i.topics.includes(topic)),
  );
  const first = cases[0].summary;
  const shared = Object.entries(first.overrides).filter(([key, val]) =>
    cases.every((i) => i.summary.overrides[key] === val),
  );
  const summary = [
    cases.length + (cases.length === 1 ? " report" : " reports"),
    count("seed") + (count("seed") === 1 ? " seed" : " seeds"),
    count("stage") + (count("stage") === 1 ? " stage" : " stages"),
    cases.filter((i) => i.status === "Resolved").length + " resolved",
  ].join(" · ");
  const signals =
    cases.length > 1
      ? [
          ...common,
          ...shared.map(([k, v]) => k + " = " + v),
          ...(cases.every((i) => i.summary.stageKey === first.stageKey)
            ? ["Same model inputs for this stage"]
            : []),
        ]
      : [];
  return (
    "<p>" +
    summary +
    "</p>" +
    (signals.length
      ? '<p class="obs-common">Shared · ' + esc(signals.join(" · ")) + "</p>"
      : "") +
    '<div class="obs-evidence">' +
    cases
      .map((i) => {
        const s = i.summary;
        return (
          '<article><button data-show="' +
          i.id +
          '"><img alt="" src="' +
          image(s.image) +
          '"><b>#' +
          i.id +
          " " +
          esc(i.title) +
          "</b></button><p>" +
          esc(s.stage) +
          " · " +
          esc(i.status) +
          "<br>Seed " +
          esc(s.seed) +
          "<br>Model " +
          esc(s.model) +
          " · " +
          esc(s.layerName || (s.layer === 0 ? "Surface" : "Layer " + s.layer)) +
          " · " +
          Math.round(s.t * 100) +
          "%<br>" +
          esc(
            Object.entries(s.overrides)
              .map(([k, v]) => k + " " + v)
              .join(", ") || "Default parameters",
          ) +
          "</p>" +
          replay(i.id) +
          "</article>"
        );
      })
      .join("") +
    "</div>"
  );
}

export function observatory() {
  const modal = document.createElement("dialog");
  modal.id = "observatory";
  modal.innerHTML = `<div class="obs-head"><strong>Observatory</strong><span>Local workspace</span><button id="obsClose" title="Close Observatory">×</button></div>
   <div id="obsError" role="status" hidden></div>
   <div class="obs-main">
    <div id="obsList">
      <input type="search" title="Search by note, seed, topic or ID" id="obsFind" placeholder="Search reports, notes, seeds…" aria-label="Search reports">
      <div class="obs-row"><select id="obsFilter" aria-label="View"><option>Open</option><option>Investigations</option><option>Reports</option><option>Verify</option><option>Resolved</option><option>All</option></select><select id="obsTopics" aria-label="Topic"></select></div>
      <div id="obsItems"></div>
      <div class="obs-row obs-foot"><button class="primary" id="obsGroup" title="Check reports to start or update an investigation" disabled>Group reports</button><button id="obsClear" title="Clear selection">Clear</button></div>
    </div>
    <div id="obsDetail"></div>
   </div>`;
  document.body.append(modal);
  const input = (id: string) => $<HTMLInputElement>(id);
  const find = input("obsFind"),
    filter = input("obsFilter"),
    topic = input("obsTopics"),
    detail = $("obsDetail"),
    error = $("obsError");
  const selected = new Set<number>();
  const drafts = new Map<number, string>();
  let items: Case[] = [],
    states: string[] = [],
    phases: string[] = [],
    active = 0,
    version = 0;
  const cases = () => items.filter((i) => selected.has(i.id));
  function message(s = "") {
    error.hidden = !s;
    error.textContent = s;
  }
  function fail(e: unknown) {
    message(e instanceof Error ? e.message : String(e));
  }
  function rows() {
    const chosen = topic.value;
    topic.innerHTML = options(
      ["All topics", ...new Set(items.flatMap((i) => i.topics).sort())],
      chosen,
    );
    const q = find.value.trim().toLowerCase();
    const visible = items.filter(
      (i) =>
        (topic.value === "All topics" || i.topics.includes(topic.value)) &&
        (filter.value === "All" ||
          (filter.value === "Open" && i.status !== "Resolved") ||
          (filter.value === "Reports" && i.kind === "issue") ||
          (filter.value === "Investigations" && i.kind === "investigation") ||
          filter.value === i.status) &&
        [
          label(i),
          i.title,
          i.status,
          i.search,
          i.topics.join(" "),
          i.summary.seed,
          i.summary.stage,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
    $("obsItems").innerHTML =
      visible
        .map(
          (i) => `<div class="obs-entry ${i.id === active ? "chosen" : ""}">
      ${i.kind === "issue" ? '<input type="checkbox" aria-label="Select #' + i.id + '" data-choose="' + i.id + '" ' + (selected.has(i.id) ? "checked" : "") + ">" : "<span>◈</span>"}
      <button data-show="${i.id}"><small>${label(i)} · ${esc(i.status)}</small><b>${esc(i.title)}</b><span>${esc(i.kind === "issue" ? i.summary.stage : i.members.length + (i.members.length === 1 ? " linked report" : " linked reports"))} · ${date(i.updated)}</span></button></div>`,
        )
        .join("") || "<p>No matching reports.</p>";
    $<HTMLButtonElement>("obsGroup").disabled = !selected.size;
    $("obsGroup").textContent = selected.size
      ? "Group selected (" + selected.size + ")"
      : "Group reports";
  }
  function select(id: number) {
    if (input("obsBody")) drafts.set(active, input("obsBody").value);
    active = id;
    version++;
    message();
    rows();
    detail.scrollTop = 0;
    modal.classList.toggle("reading", !!id);
  }
  const back = '<button id="obsBack" title="Back to list">← Inbox</button>';
  function groupForm() {
    select(-1);
    const groups = items.filter(
      (i) => i.kind === "investigation" && i.status !== "Resolved",
    );
    detail.innerHTML =
      back +
      `<small>Compare evidence</small><h2>Group selected reports</h2>
      <form id="obsCreate"><select id="obsParent" aria-label="Investigation"><option value="">New investigation</option>${groups.map((g) => '<option value="' + g.id + '">' + esc(g.title) + "</option>").join("")}</select>
      <input id="obsName" maxlength="160" placeholder="What might link these observations?" required>
      <textarea id="obsHypothesis" rows="3" placeholder="Hypothesis, counterexamples, next cases to collect…"></textarea>
      <button class="primary" type="submit">Link reports</button></form>` +
      evidence(cases());
    input("obsParent").onchange = () =>
      (input("obsName").disabled = !!input("obsParent").value);
    $("obsCreate").onsubmit = (e) => {
      e.preventDefault();
      const parent = items.find((i) => i.id === +input("obsParent").value);
      const data = parent
        ? { addMembers: [...selected] }
        : { title: input("obsName").value, members: [...selected] };
      void save(
        parent?.id,
        { ...data, body: input("obsHypothesis").value },
        true,
      );
    };
  }
  function related(i: Case) {
    const score = (other: Case) => {
      const matches = i.topics.filter((t) => other.topics.includes(t));
      if (other.summary.seed === i.summary.seed) matches.push("same seed");
      if (other.summary.stage === i.summary.stage) matches.push("same stage");
      for (const [key, v] of Object.entries(i.summary.overrides))
        if (other.summary.overrides[key] === v) matches.push(key);
      return matches;
    };
    const suggestions = items
      .filter((o) => o.kind === "issue" && o.id !== i.id)
      .map((o) => ({ o, reasons: score(o) }))
      .filter((s) => s.reasons.length)
      .sort((a, b) => b.reasons.length - a.reasons.length)
      .slice(0, 4);
    return suggestions.length
      ? "<h3>Other cases to compare</h3>" +
          suggestions
            .map(
              ({ o, reasons }) =>
                '<button class="obs-link" data-show="' +
                o.id +
                '">#' +
                o.id +
                " " +
                esc(o.title) +
                " · " +
                esc(reasons.join(", ")) +
                "</button>",
            )
            .join("")
      : "";
  }
  async function show(id: number, keepScroll = false) {
    const scroll = detail.scrollTop;
    select(id);
    if (!id) {
      detail.innerHTML =
        "<h2>Collect observations</h2><p>Use Debug in the viewport to capture a case. Check related reports in the inbox to start a shared investigation.</p>";
      return;
    }
    const v = version;
    try {
      const i: Case = await api("" + id);
      if (v !== version) return;
      const group = i.kind === "investigation",
        s = i.summary;
      const parents = items.filter((o) => o.members.includes(id));
      const members = items.filter((o) => i.members.includes(o.id));
      detail.innerHTML =
        back +
        `<div class="obs-row"><small>${label(i)}</small><select id="obsStatus" title="Change status" aria-label="Status">${options(group ? phases : states, i.status)}</select></div>
        <h2>${esc(i.title)}</h2><div class="obs-tags">${i.topics.map((t) => "<span>" + esc(t) + "</span>").join("")}</div>
        <details id="obsEdit"><summary>Edit title & topics</summary><form><input id="obsTitle" value="${esc(i.title)}" maxlength="160" required aria-label="Title"><input id="obsTags" value="${esc(i.topics.join(", "))}" placeholder="Topics, separated by commas"><button>Save changes</button></form></details>
        ${
          group
            ? (i.status !== "Resolved"
                ? '<button id="obsCollect" class="primary" title="File new wand reports directly in this investigation">Collect more</button>'
                : "") +
              '<button id="obsMembers" title="Edit the linked case list">Edit linked reports</button>' +
              (members.length ? evidence(members) : "")
            : `
          <p>${esc(s.stage)} · ${esc(s.seed)} · ${date(s.captured)}<br>Model ${esc(s.model)} · Build ${esc(s.build).slice(0, 10)}${String(s.build).endsWith("-dirty") ? " + local edits" : ""}</p>
          <a target="_blank" rel="noopener" href="${image(s.image)}"><img class="obs-photo" src="${image(s.image)}" alt="Annotated observation"></a>
          <div class="obs-row">${replay(id)}<a href="${endpoint + id}/report" download="WB-${id}.json">Download JSON</a></div>
          ${parents.map((g) => '<button class="obs-link" data-show="' + g.id + '">◈ ' + esc(g.title) + "</button>").join("")}
          <button id="obsLink" title="Add to a new or existing investigation">+ Link to investigation</button>`
        }
        <h3>Discussion & activity</h3>
        <div id="obsThread">${i.events.map((e) => `<article><small>${esc(e.author)} · ${date(e.at)}</small><p>${esc(e.body)}</p>${e.revision ? "<code>" + esc(e.revision) + "</code>" : ""}${e.image ? '<a target="_blank" rel="noopener" href="' + image(e.image) + '"><img class="obs-photo" src="' + image(e.image) + '" alt="Attached evidence"></a>' : ""}</article>`).join("")}</div>
        <form id="obsReply"><textarea rows="3" required id="obsBody" placeholder="${group ? "Add findings, a hypothesis or a test…" : "Reply or describe what is still wrong…"}"></textarea>
        <div class="obs-row"><button class="primary">Reply</button><button id="obsResolve" type="button">${i.status === "Resolved" ? "Reopen" : "Mark resolved"}</button></div></form>
        ${group ? "" : related(i)}`;
      input("obsBody").value = drafts.get(id) ?? "";
      input("obsStatus").onchange = () =>
        void save(id, { status: input("obsStatus").value });
      $("obsEdit").querySelector("form")!.onsubmit = (e) => {
        e.preventDefault();
        void save(id, {
          title: input("obsTitle").value,
          topics: input("obsTags").value.split(","),
        });
      };
      $("obsReply").onsubmit = (e) => {
        e.preventDefault();
        void save(id, { body: input("obsBody").value });
      };
      $("obsResolve").onclick = () =>
        void save(id, {
          status: i.status === "Resolved" ? "Reopened" : "Resolved",
          body: input("obsBody").value,
        });
      if ($("obsCollect"))
        $("obsCollect").onclick = () => {
          modal.close();
          const collect = $<HTMLSelectElement>("collect");
          collect.value = String(id);
          if (!$("markup").hidden)
            $("report")
              .querySelector<HTMLButtonElement>(".row button")!
              .click();
          $("wand").click();
        };
      if (group)
        $("obsMembers").onclick = () => {
          const f = document.createElement("form");
          f.innerHTML =
            items
              .filter((o) => o.kind === "issue")
              .map(
                (o) =>
                  '<label><input type="checkbox" value="' +
                  o.id +
                  '" ' +
                  (i.members.includes(o.id) ? "checked" : "") +
                  "> #" +
                  o.id +
                  " " +
                  esc(o.title) +
                  "</label>",
              )
              .join("") + "<button>Save linked reports</button>";
          $("obsMembers").replaceWith(f);
          f.onsubmit = (e) => {
            e.preventDefault();
            void save(id, {
              members: Array.from(
                f.querySelectorAll<HTMLInputElement>(":checked"),
                (el) => +el.value,
              ),
            });
          };
        };
      else
        $("obsLink").onclick = () => {
          selected.add(id);
          groupForm();
        };
      if (keepScroll) detail.scrollTop = scroll;
    } catch (e) {
      fail(e);
    }
  }
  async function refresh() {
    const result = await api();
    items = result.items;
    const collect = $<HTMLSelectElement>("collect");
    if (collect) {
      const current = collect.value;
      collect.replaceChildren(new Option("Inbox · Ungrouped", ""));
      for (const i of items)
        if (i.kind === "investigation" && i.status !== "Resolved")
          collect.add(new Option("◈ #" + i.id + " · " + i.title, String(i.id)));
      if ([...collect.options].some((o) => o.value === current))
        collect.value = current;
    }
    states = result.states;
    phases = result.phases;
    $("issueCount").textContent = String(
      items.filter((i) => i.kind === "issue" && i.status !== "Resolved").length,
    );
    rows();
  }
  async function save(
    id: number | undefined,
    data: Record<string, unknown>,
    group = false,
  ) {
    try {
      const saved = await api(id ? String(id) : "", data);
      if (group) selected.clear();
      if (data.body && input("obsBody") && active === id)
        input("obsBody").value = "";
      await refresh();
      await show(saved.id, !group);
      if (data.body && !group)
        $("obsReply")?.scrollIntoView({ block: "nearest" });
    } catch (e) {
      fail(e);
      if (input("obsStatus"))
        input("obsStatus").value =
          items.find((i) => i.id === active)?.status ?? "";
    }
  }
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLElement>("[data-show]");
    if (button) void show(+button.dataset.show!);
    if (target.id === "obsBack") modal.classList.remove("reading");
  });
  $("obsItems").onchange = (e) => {
    const el = e.target as HTMLInputElement;
    if (el.checked) selected.add(+el.dataset.choose!);
    else selected.delete(+el.dataset.choose!);
    rows();
    if (active === -1) {
      if (selected.size) {
        const name = input("obsName").value,
          hypothesis = input("obsHypothesis").value,
          parent = input("obsParent").value;
        groupForm();
        input("obsName").value = name;
        input("obsHypothesis").value = hypothesis;
        input("obsParent").value = parent;
        input("obsName").disabled = !!parent;
      } else void show(0);
    }
  };
  find.oninput = rows;
  topic.onchange = filter.onchange = rows;
  $("obsGroup").onclick = groupForm;
  $("obsClear").onclick = () => {
    selected.clear();
    rows();
    if (active === -1) void show(0);
  };
  $("obsClose").onclick = () => modal.close();
  modal.onkeydown = (e) => e.stopPropagation();
  async function open(id = 0) {
    modal.showModal();
    message();
    try {
      await refresh();
      await show(
        id ||
          items.find((i) => i.status !== "Resolved")?.id ||
          items[0]?.id ||
          0,
      );
      if (!id) modal.classList.remove("reading");
    } catch (e) {
      fail(e);
    }
  }
  $("issues").onclick = () => void open();
  const requested = Number(new URLSearchParams(location.search).get("issue"));
  if (requested > 0 && Number.isSafeInteger(requested)) void open(requested);
  void refresh()
    .then(() => {
      const events = new EventSource(endpoint + "events");
      events.onopen = () => void refresh().catch(fail);
      events.onmessage = async () => {
        try {
          await refresh();
          if (!modal.open || active < 1) return;
          if (
            detail.contains(document.activeElement) ||
            input("obsBody")?.value ||
            $<HTMLDetailsElement>("obsEdit")?.open
          ) {
            message("Updates available. Select the case again to refresh.");
            return;
          }
          await show(active, true);
        } catch (e) {
          fail(e);
        }
      };
    })
    .catch(() => {
      $("issueCount").textContent = "–";
    });
  return open;
}
