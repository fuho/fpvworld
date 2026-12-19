import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";

export const states = [
  "Reported",
  "Reproduced",
  "Investigating",
  "In progress",
  "Verify",
  "Resolved",
  "Reopened",
  "Regression",
];
const phases = [
  "Collecting",
  "Analyzing",
  "In progress",
  "Verify",
  "Resolved",
  "Reopened",
  "Regression",
];
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
function string(s, max = 12000) {
  if (typeof s !== "string" || s.length > max)
    fail("Expected text up to " + max + " characters");
  return s.trim();
}
const sha = (data) => createHash("sha256").update(data).digest("hex");
function build() {
  const git = (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  try {
    return (
      git("rev-parse", "HEAD") +
      (git("status", "--porcelain", "--", ".") ? "-dirty" : "")
    );
  } catch {
    return "unknown";
  }
}
function validReport(r) {
  const vec = (v) =>
    Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const place = (p) =>
    Number.isFinite(p?.center_lat) && Number.isFinite(p?.center_lon);
  if (
    r?.format !== "WorldBuilderV5/debug-1" ||
    !Number.isInteger(r.step) ||
    r.step < 1 ||
    r.step > 6 ||
    typeof r.world?.master_seed !== "string" ||
    !place(r.world.extract) ||
    !Array.isArray(r.focus) ||
    r.focus.length !== 7 ||
    !r.focus.every(place) ||
    !vec(r.camera?.up) ||
    !vec(r.camera.position) ||
    !vec(r.camera.target) ||
    !Number.isFinite(r.camera.fov) ||
    r.camera.fov <= 0 ||
    r.camera.fov >= 180 ||
    !Number.isFinite(r.t) ||
    r.t < 0 ||
    r.t > 1 ||
    !r.display ||
    !Array.isArray(r.highlight) ||
    !r.highlight.every((p) => Number.isFinite(p?.x) && Number.isFinite(p.y)) ||
    ![r.viewport?.width, r.viewport?.height].every(
      (n) => Number.isInteger(n) && n > 0 && n <= 32768,
    ) ||
    !Number.isFinite(Date.parse(r.captured))
  )
    fail("Invalid WorldBuilderV5 report");
}
export function store(root) {
  const files = join(root, "objects");
  mkdirSync(files, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, "issues.sqlite"));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS items(
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
      topics TEXT NOT NULL, summary TEXT NOT NULL, report TEXT UNIQUE, updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS links(
      parent INTEGER REFERENCES items, child INTEGER REFERENCES items, PRIMARY KEY(parent,child));
    CREATE TABLE IF NOT EXISTS events(
      seq INTEGER PRIMARY KEY, item INTEGER REFERENCES items, author TEXT, at TEXT, body TEXT, image TEXT, revision TEXT);
    CREATE INDEX IF NOT EXISTS thread ON events(item,seq);`);
  function put(bytes) {
    const hash = sha(bytes);
    if (!existsSync(join(files, hash)))
      writeFileSync(join(files, hash), bytes, { mode: 0o600 });
    return hash;
  }
  function get(hash) {
    if (!/^[a-f0-9]{64}$/.test(hash) || !existsSync(join(files, hash)))
      fail("Missing object", 404);
    return readFileSync(join(files, hash));
  }
  function image(url) {
    if (typeof url !== "string" || !url.startsWith("data:image/jpeg;base64,"))
      fail("Expected a JPEG");
    const data = Buffer.from(url.slice(23), "base64");
    if (data[0] !== 255 || data[1] !== 216 || data[2] !== 255)
      fail("Invalid JPEG");
    return put(data);
  }
  const decode = (row) => ({
    ...row,
    topics: JSON.parse(row.topics),
    summary: JSON.parse(row.summary),
    members: db
      .prepare("SELECT child FROM links WHERE parent=? ORDER BY child")
      .all(row.id)
      .map((l) => l.child),
  });
  const one = (id) => {
    const row = db.prepare("SELECT * FROM items WHERE id=?").get(id);
    if (!row) fail("Unknown item", 404);
    return decode(row);
  };
  const detail = (id) => ({
    ...one(id),
    events: db
      .prepare("SELECT * FROM events WHERE item=? ORDER BY seq")
      .all(id),
  });
  function report(id) {
    const key = one(id).report;
    if (!key) fail("Choose an individual report");
    return JSON.parse(get(key));
  }
  function mutate(id, data) {
    if (!data || typeof data !== "object") fail("Expected JSON object");
    const author = data.author === "Codex" ? "Codex" : "Fuho",
      at = new Date().toISOString();
    const body = string(data.body ?? ""),
      revision = string(data.revision ?? "", 160);
    const attachment = data.image ? image(data.image) : null;
    const event = (item, text) =>
      db
        .prepare(
          "INSERT INTO events(item,author,at,body,image,revision) VALUES(?,?,?,?,?,?)",
        )
        .run(item, author, at, text, attachment, revision);
    const changes = [];
    const creating = !id;
    if (creating) {
      let key = null,
        summary = {},
        title,
        notes = "";
      const r = data.report;
      if (r) {
        validReport(r);
        key = put(Buffer.from(JSON.stringify(r)));
        const old = db.prepare("SELECT id FROM items WHERE report=?").get(key);
        if (old) return detail(old.id);
        notes = string(r.notes ?? "");
        const { step, stage, mode, layer, t, captured, model, stageKey } = r;
        summary = {
          step,
          stage: string(stage, 100),
          layerName: string(r.layerName ?? "", 80),
          mode,
          layer,
          t,
          captured,
          model,
          stageKey,
          seed: r.world.master_seed,
          overrides: r.world.overrides ?? {},
          position: r.world.extract,
          image: image(r.image),
          clean: r.cleanImage ? image(r.cleanImage) : null,
          build: r.build ?? "unknown",
        };
        title =
          notes.split("\n")[0].slice(0, 100) || stage + " · " + summary.seed;
      } else {
        if (!Array.isArray(data.members) || !data.members.length)
          fail("Select at least one report");
        title = string(data.title, 160);
      }
      const row = db
        .prepare(
          "INSERT INTO items(kind,title,status,topics,summary,report,updated) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          r ? "issue" : "investigation",
          title,
          r ? "Reported" : "Collecting",
          "[]",
          JSON.stringify(summary),
          key,
          at,
        );
      id = Number(row.lastInsertRowid);
      if (r && data.investigation) {
        const parent = one(data.investigation);
        if (parent.kind !== "investigation" || parent.status === "Resolved")
          fail("Select an open investigation");
        db.prepare("INSERT INTO links VALUES(?,?)").run(parent.id, id);
        db.prepare("UPDATE items SET updated=? WHERE id=?").run(at, parent.id);
        event(parent.id, "Collected case #" + id);
        changes.push("Linked to investigation #" + parent.id);
      }
      if (notes) event(id, notes);
      changes.push(r ? "Captured report" : "Started investigation");
    }
    const item = one(id);
    const group = item.kind === "investigation";
    if (
      !group &&
      author === "Fuho" &&
      body &&
      item.title === item.summary.stage + " · " + item.summary.seed
    ) {
      item.title = body.split("\n")[0].slice(0, 100);
    }
    if (data.title !== undefined) {
      item.title = string(data.title, 160);
      if (!item.title) fail("Enter a title");
      if (!creating) changes.push("Renamed to " + item.title);
    }
    if (data.topics !== undefined) {
      if (!Array.isArray(data.topics) || data.topics.length > 30)
        fail("Use at most 30 topics");
      item.topics = [
        ...new Set(data.topics.map((t) => string(t, 64)).filter(Boolean)),
      ];
      changes.push("Topics · " + (item.topics.join(", ") || "None"));
    }
    if (data.addMembers !== undefined) {
      if (!Array.isArray(data.addMembers)) fail("Choose reports to link");
      data.members = [...new Set([...item.members, ...data.addMembers])];
    }
    if (data.members !== undefined) {
      if (item.status === "Resolved")
        fail("Reopen the investigation to change linked cases");
      if (!group || !Array.isArray(data.members) || !data.members.length)
        fail("Investigation needs one or more cases");
      db.prepare("DELETE FROM links WHERE parent=?").run(id);
      for (const member of new Set(data.members)) {
        if (!Number.isSafeInteger(member) || one(member).kind !== "issue")
          fail("Only reports can be grouped");
        db.prepare("INSERT INTO links VALUES(?,?)").run(id, member);
      }
      changes.push("Cases · " + data.members.map((n) => "#" + n).join(", "));
    }
    if (data.status !== undefined && data.status !== item.status) {
      if (!(group ? phases : states).includes(data.status))
        fail("Invalid status");
      if (data.status === "Resolved" && author === "Codex")
        fail("Leave resolution to the reporter");
      if (
        group &&
        data.status === "Resolved" &&
        one(id).members.some((n) => one(n).status !== "Resolved")
      )
        fail("Verify and resolve each member first");
      changes.push(item.status + " → " + data.status);
      item.status = data.status;
    }
    if (data.review) {
      if (!group || !body || !revision || item.status === "Resolved")
        fail("Include a fix summary and revision for group review");
      item.status = "Verify";
      for (const child of one(id).members) {
        if (one(child).status === "Resolved") continue;
        db.prepare("UPDATE items SET status='Verify',updated=? WHERE id=?").run(
          at,
          child,
        );
        event(child, "Ready to verify · Investigation #" + id + "\n" + body);
      }
      changes.push("Sent open cases for verification");
    }
    if (!group && item.status !== "Resolved") {
      for (const link of db
        .prepare("SELECT parent FROM links WHERE child=?")
        .all(id)) {
        if (one(link.parent).status === "Resolved") {
          db.prepare(
            "UPDATE items SET status='Reopened',updated=? WHERE id=?",
          ).run(at, link.parent);
          event(link.parent, "Reopened with case #" + id);
        }
      }
    }
    if (!changes.length && !body && !attachment)
      fail("Write a reply or change a field");
    db.prepare(
      "UPDATE items SET title=?,topics=?,status=?,updated=? WHERE id=?",
    ).run(item.title, JSON.stringify(item.topics), item.status, at, id);
    event(id, [...changes, body].filter(Boolean).join("\n"));
    return detail(id);
  }
  return {
    close: () => db.close(),
    detail,
    report,
    list: () =>
      db
        .prepare(
          "SELECT *, (SELECT group_concat(body) FROM events WHERE item=items.id) AS search FROM items ORDER BY updated DESC,id DESC",
        )
        .all()
        .map(decode),
    image: (key) => {
      const bytes = get(key);
      if (bytes[0] !== 255 || bytes[1] !== 216) fail("Not an image", 404);
      return bytes;
    },
    save(id, data) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = mutate(id, data);
        db.exec("COMMIT");
        return result;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

export function observatory(server) {
  const db = store(
    process.env.WB_OBSERVATORY_DIR ||
      join(homedir(), ".local", "share", "worldbuilder-v5"),
  );
  const streams = new Set();
  const pulse = setInterval(() => {
    for (const s of streams) s.write(": heartbeat\n\n");
  }, 20000);
  pulse.unref();
  // Vite restarts close the HTTP server. End outstanding streams first.
  server.httpServer?.once("close", () => {
    clearInterval(pulse);
    db.close();
  });
  server.middlewares.use("/api/observatory", async (req, res) => {
    const send = (data, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const host = req.headers.host;
      if (
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
          req.socket.remoteAddress,
        ) ||
        !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        (req.headers.origin && req.headers.origin !== "http://" + host) ||
        req.headers["sec-fetch-site"] === "cross-site"
      )
        fail("Local requests only", 403);
      const path = req.url.split("?")[0];
      const match = /^\/(\d+)(\/report)?$/.exec(path);
      if (req.method === "GET") {
        if (path === "/") return send({ items: db.list(), states, phases });
        if (path === "/build") return send({ revision: build() });
        if (path === "/events") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            Connection: "keep-alive",
          });
          res.write("retry: 2500\n\n");
          streams.add(res);
          res.once("close", () => streams.delete(res));
          return;
        }
        if (path.startsWith("/images/")) {
          const bytes = db.image(path.slice(8));
          res.writeHead(200, { "Content-Type": "image/jpeg" });
          res.end(bytes);
          return;
        }
        if (match)
          return send(match[2] ? db.report(+match[1]) : db.detail(+match[1]));
      }
      if (req.method !== "POST" || !(path === "/" || (match && !match[2])))
        fail("Unknown endpoint", 404);
      if (req.headers["content-type"]?.split(";")[0] !== "application/json")
        fail("JSON only", 415);
      let length = 0;
      const chunks = [];
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 12 * 1024 * 1024) fail("Report exceeds 12 MB", 413);
        chunks.push(chunk);
      }
      let data;
      try {
        data = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        fail("Invalid JSON");
      }
      const result = db.save(match ? +match[1] : null, data);
      send(result);
      for (const s of streams) s.write("data: " + result.id + "\n\n");
    } catch (error) {
      if (!error.status) console.error(error);
      send(
        {
          error: error.status
            ? error.message
            : "Local Observatory storage error",
        },
        error.status || 500,
      );
    }
  });
}
