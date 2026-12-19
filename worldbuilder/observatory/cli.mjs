import fs from "node:fs";
const base = process.env.WB_URL || "http://127.0.0.1:4527";
const [command, arg, ...rest] = process.argv.slice(2);
async function api(path = "", body) {
  const r = await fetch(
    base + "/api/observatory/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ author: "Codex", ...body }),
        }
      : {},
  );
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Run npm run dev with Observatory enabled");
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
function print(data) {
  console.log(JSON.stringify(data, null, 2));
}
const nums = (s) => s.split(",").map(Number);
async function check(id, attach) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu"]
        : ["--enable-unsafe-swiftshader"],
  });
  let failures = 0;
  try {
    const group = await api(id);
    const members = group.kind === "issue" ? [group.id] : group.members;
    for (const n of members) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
      });
      try {
        await page.goto(base + "/?replay=" + n);
        await page.waitForSelector("#comparison[data-ready]", {
          timeout: 180000,
        });
        const { image, result } = await page.evaluate(() => ({
          image: document.querySelector("#current").src,
          result: document.querySelector("#comparison").dataset.result,
        }));
        if (attach)
          await api(n, {
            body: "Replay comparison · " + result,
            image,
            revision: (await api("build")).revision,
          });
        print({ id: n, result, attachment: attach });
      } catch (e) {
        failures++;
        console.error("Replay failed", n, e.message);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  if (failures) process.exitCode = 1;
}
try {
  switch (command) {
    case "list":
      print(
        (await api()).items.filter(
          (i) =>
            !arg || JSON.stringify(i).toLowerCase().includes(arg.toLowerCase()),
        ),
      );
      break;
    case "show":
      print(await api(arg));
      break;
    case "download":
      fs.writeFileSync(rest[0], JSON.stringify(await api(arg + "/report")), {
        flag: "wx",
      });
      break;
    case "import":
      print(
        await api("", {
          author: "Fuho",
          report: JSON.parse(fs.readFileSync(arg, "utf8")),
          ...(rest[0] ? { title: rest[0] } : {}),
        }),
      );
      break;
    case "reply":
      print(await api(arg, { body: rest.join(" ") }));
      break;
    case "group":
      print(await api("", { title: arg, members: nums(rest[0]) }));
      break;
    case "update":
      print(await api(arg, JSON.parse(rest[0])));
      break;
    case "review":
      print(
        await api(arg, {
          review: true,
          revision: rest[0],
          body: rest.slice(1).join(" "),
        }),
      );
      break;
    case "check":
      await check(arg, rest.includes("--attach"));
      break;
    default:
      console.log(`npm run issues -- list [search] | show ID | download ID FILE | import FILE [TITLE]
  reply ID TEXT | group TITLE 1,2 | update ID '{"members":[1,2],"topics":["Terrain"],"status":"Analyzing"}'
  review GROUP REVISION TEXT | check ID [--attach]`);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
