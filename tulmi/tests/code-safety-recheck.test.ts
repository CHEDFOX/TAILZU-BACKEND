/**
 * WHAT A FIX REALLY CLOSED (src/code/safety/{closure,recheck,fresh}.ts): "closed" takes another reader AND a proof that code finds, a round that does nothing is used up, and
 * whatever happens the pull request is ready only when nothing picked is open.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { resetConfigForTests } from "../src/config.js";
import { addJobSpend } from "../src/code/brain/spend.js";
import { familyOf } from "../src/code/brain/tiers.js";
import { ConnectorError } from "../src/connectors/state.js";
import type { RecheckInput } from "../src/code/safety/ask.js";
import type { Run } from "../src/code/agent/run.js";
import { buildResolver } from "../src/code/project/graph.js";
import { holdsKey } from "../src/code/safety/keys.js";
import { newFile } from "../src/code/safety/ledger.js";
import { foundAt, recheck } from "../src/code/safety/recheck.js";
import { sweepFile } from "../src/code/safety/sweep/index.js";
import { isChanged, STILL_THERE, UNPROVEN } from "../src/code/safety/words.js";
import { ASKS, call, done, edit, fixRig, flaw, guard, HANDLER, handler, project, readerOf, sent, statusOf, tells, unowned } from "./safety-fix-rig.js";
import { asks, judge, says, SIGN_IN, type Said } from "./safety-judge.js";
import { down, honestHunt, lineOf, safetyRig, SHOP } from "./safety-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();
afterEach(() => { delete process.env.CODE_TEAM; resetConfigForTests(); });
const alone = (): void => { process.env.CODE_TEAM = "false"; resetConfigForTests(); };

// --------------------------------------------------------- one finding, alone

const at = (files: Record<string, string>, path: string, words: string) => ({ path, line: lineOf(files[path]!, words), quote: files[path]!.split("\n").find((l) => l.includes(words))!.trim() });

const RUN = `import cp from "node:child_process";

export function convert(req: any, res: any) {
  cp.exec("convert " + req.query.name);
  res.end();
}
`;
const HOP = 'import { app } from "./app";\n\nexport function next(req: any, res: any) {\n  res.redirect(req.query.next);\n}\n';
const HELD = HOP.replace("  res.redirect(", '  if (!["/home", "/cart"].includes(req.query.next)) return res.status(400).end();\n  res.redirect(');
describe("closed takes a proof", () => {
  const hop = flaw({ "a.ts": HOP }, "a.ts", "res.redirect(", { cls: "in.redirect" });
  const was = { "a.ts": RUN };
  const f = flaw(was, "a.ts", "cp.exec(", { cls: "in.command" });

  it("closes on a line this branch added, on the way", async () => {
    const is = { "a.ts": HELD };
    expect(await judge(hop, { "a.ts": HOP }, is, { guard: at(is, "a.ts", "status(400)") })).toMatchObject({ state: "closed", how: "model", sha: "new" });
    // The reader has to have seen it.
    expect(await judge(hop, { "a.ts": HOP }, is, {})).toMatchObject({ state: "unsure" });
  });

  it.each([
    ["the line reworded", RUN.replace('"convert " + req.query.name', "`convert ${req.query.name}`")],
    ["the call under another name", RUN.replace('  cp.exec("convert " + req.query.name);', '  const run = cp.exec;\n  run("convert " + req.query.name);')],
    ["the call put together from pieces", RUN.replace('  cp.exec("convert " + req.query.name);', '  (cp as any)["ex" + "ec"]("convert " + req.query.name);')],
    ["a comment", RUN.replace("  cp.exec(", "  // the name is safe here\n  cp.exec(")],
    ["a check below it", RUN.replace("  res.end();", "  if (!req.user) return res.status(403).end();\n  res.end();")],
  ])("does not close on %s, whatever a reader says", async (_what, text) => {
    const is = { "a.ts": text };
    for (const guardAt of ["a.ts:4", "a.ts:5"]) {
      const line = Number(guardAt.split(":")[1]);
      const c = await judge(f, was, is, { guard: { path: "a.ts", line, quote: text.split("\n")[line - 1]!.trim() } });
      expect(c.state).toBe("unsure");
      expect(c.why).toContain("I could not prove it is closed. Have a look at this line.");
    }
  });

  it("does not take the call moved into another file for gone", async () => {
    const is = { "a.ts": RUN.replace('  cp.exec("convert " + req.query.name);', "  convertIt(req.query.name);").replace("node:child_process", "./b"), "b.ts": 'import cp from "node:child_process";\nexport const convertIt = (n: string) => cp.exec("convert " + n);\n' };
    expect((await judge(f, was, is, {})).state).toBe("unsure");
  });

  it("does not take a guard that was there before for one", async () => {
    const text = RUN.replace("  cp.exec(", "  if (!req.user) return res.status(403).end();\n  cp.exec(");
    const is = { "a.ts": `${text}// tidy\n` };
    expect(await judge(flaw({ "a.ts": text }, "a.ts", "cp.exec(", { cls: "in.command" }), { "a.ts": text }, is, { guard: at(is, "a.ts", "status(403)") })).toMatchObject({ state: "unsure" });
  });

  it("closes when the code is taken out, or its file is", async () => {
    expect(await judge(f, was, { "a.ts": RUN.replace('  cp.exec("convert " + req.query.name);\n', "").replace(/^import.*\n/, "") }, {})).toMatchObject({ state: "closed" });
    expect(await judge(f, was, { "b.ts": "const on = true;\n" }, {})).toMatchObject({ state: "closed" });
  });

  it("asks for a proof at every other place of it", async () => {
    const two = { "a.ts": RUN, "b.ts": RUN };
    const both = { ...f, also: ["b.ts:4"] };
    const cut = RUN.replace('  cp.exec("convert " + req.query.name);\n', "");
    expect(await judge(both, two, { "a.ts": cut, "b.ts": RUN }, {})).toMatchObject({ state: "unsure" });
    expect(await judge(both, two, { "a.ts": cut, "b.ts": cut }, {})).toMatchObject({ state: "closed" });
    const next = { ...hop, also: ["b.ts:4"] };
    const own = (i: RecheckInput) => ({ guard: { path: i.finding.path, line: 4, quote: "return res.status(400).end()" } });
    expect(await judge(next, { "a.ts": HOP, "b.ts": HOP }, { "a.ts": HELD, "b.ts": HELD }, own)).toMatchObject({ state: "closed" });
    // The first answer names one place; the other was asked about by itself. And all of it by two readers.
    expect(asks.map((i) => i.finding.path)).toEqual(["a.ts", "b.ts", "a.ts", "b.ts"]);
  });

  describe("where the call stays and nothing stands before it", () => {
    const ONE = 'export async function read(req: any, res: any) {\n  const it = await db.thing.findUnique({ where: { id: req.params.id } });\n  res.json(it);\n}\n\nexport async function mine(req: any, res: any) {\n  res.json(await db.thing.findMany({ where: { userId: req.user.id } }));\n}\n';
    const old = { "a.ts": ONE, "sign.ts": SIGN_IN };
    const own = flaw(old, "a.ts", "findUnique", { cls: "auth.object" });
    const line = (to: string) => ({ ...old, "a.ts": ONE.replace("db.thing.findUnique({ where: { id: req.params.id } })", to) });
    it.each([
      ["db.thing.findFirst({ where: { id: req.params.id, userId: req.user.id } })", "closed"],
      ["db.thing.findFirst({\n    where: { id: req.params.id, userId: req.user.id },\n  })", "closed"],
      ["db.from('things').select()\n    .eq('id', req.params.id).eq('user_id', req.session.user.id)", "unsure"],
      ["db.thing.findFirst({ where: { id: req.params.id, userId: req.body.userId } })", "unsure"],
      ["db.thing.findFirst({ where: { OR: [{ id: req.params.id }, { userId: req.user.id }] } })", "unsure"],
      ["db.thing.findFirst({ where: { id: req.params.id } })", "unsure"],
      ["db.thing.findUnique({ where: { id: req.params.id } }); console.log(req.user.id)", "unsure"],
      ["db.thing.findUnique({ where: { id: req.params.id } }) // userId: req.user.id", "unsure"],
    ])("%s is %s", async (to, state) => {
      const is = line(to);
      const n = is["a.ts"]!.split("\n").findIndex((l) => l.includes("req.params.id")) + 1;
      expect(await judge(own, old, is, { guard: { path: "a.ts", line: n, quote: is["a.ts"]!.split("\n")[n - 1]!.trim() } })).toMatchObject({ state });
      // The reader has to have seen it.
      expect((await judge(own, old, is, {})).state).toBe("unsure");
    });

    const PAY = "export async function pay(req: any, res: any) {\n  const cart = await cartOf(req.user.id);\n  await bank.charge({ amount: req.body.total });\n  res.end();\n}\n";
    const trust = flaw({ "a.ts": PAY }, "a.ts", "bank.charge", { cls: "logic.trust" });
    it.each([
      ["amount: 1200", "unsure"], ["amount: addUp(cart.lines)", "unsure"], ["amount: cart.total", "unsure"], ["amount: Number(req.body.sum)", "unsure"], ["amount: Math.round(req.body.total)", "unsure"],
    ])("%s is %s", async (to, state) => expect(await judge(trust, { "a.ts": PAY }, { "a.ts": PAY.replace("amount: req.body.total", to) }, {})).toMatchObject({ state }));
  });

  describe("with two that look alike in one file", () => {
    const TWO = 'import { db } from "./db";\n\nexport async function one(req: any, res: any) {\n  const item = await db.a.find(req.params.id);\n  res.json(item);\n}\n\nexport async function two(req: any, res: any) {\n  const item = await db.b.find(req.params.id);\n  res.json(item);\n}\n\nexport async function all(req: any, res: any) {\n  res.json(await db.a.findMany({ where: { userId: req.user.id } }));\n}\n';
    const mine = { ...flaw({ "a.ts": TWO }, "a.ts", "res.json(item)", { cls: "auth.object" }), severity: "soon" as const };
    const STOP = "  if (item.userId !== req.user.id) return res.status(403).end();\n";
    const [head, tail] = [TWO.slice(0, TWO.indexOf("export async function two")), TWO.slice(TWO.indexOf("export async function two"))];
    const closedBy = async (text: string) => (await judge(mine, { "a.ts": TWO, "sign.ts": SIGN_IN }, { "a.ts": text, "sign.ts": SIGN_IN }, { guard: at({ "a.ts": text }, "a.ts", "status(403)") })).state;
    it("does not close the one that was reworded by the check in front of the other", async () => {
      expect(await closedBy(head.replace("res.json(item)", "res.send(item)") + tail.replace("  res.json", `${STOP}  res.json`))).toBe("unsure");
      expect(await closedBy(head + tail.replace("  res.json", `${STOP}  res.json`))).toBe("unsure");
    });
    it("closes it by its own, when that is all that was done to it", async () => {
      expect(await closedBy(head.replace("  res.json(item)", `${STOP}  res.json(item)`) + tail)).toBe("closed");
      expect(await closedBy(head.replace("  res.json(item)", `${STOP}  res.send(item)`) + tail)).toBe("unsure");
    });
  });

  it("does not take a check for new that was there with other spaces", async () => {
    const own = 'export async function read(req: any, res: any) {\n  const it = await db.thing.find(req.params.id);\n  if (it.userId !== req.user.id) return res.status(403).end();\n  res.json(it);\n}\n';
    const g = flaw({ "a.ts": own }, "a.ts", "res.json(it)", { cls: "auth.object" });
    for (const line of ["  if ( it.userId !== req.user.id ) return res.status(403).end();", "  if (req.user.id !== it.userId) return res.status(403).end();", "  if (it.userId !== req.user.id) { return res.status(403).end(); } // asked"]) {
      const is = { "a.ts": own.replace("  if (it.userId !== req.user.id) return res.status(403).end();", line) };
      expect((await judge(g, { "a.ts": own }, is, { guard: at(is, "a.ts", "status(403)") })).state, line).toBe("unsure");
    }
  });

  it.each([
    [{ path: "b.ts:4", line: 0, note: "the same, by the old address" }, "open"],
    [{ path: "GET /old in b.ts", line: 0, note: "" }, "open"],
    [{ path: "", line: 0, note: "see `./b.ts` (line 2)" }, "open"],
    [{ path: "the mobile api", line: 0, note: "it takes the same name" }, "unsure"],
    [{ path: "", line: 0, note: "through the old queue" }, "unsure"],
    [{ path: "lost.ts:3", line: 0, note: "calls it too" }, "unsure"],
    [{ path: "none", line: 0, note: "" }, "closed"],
    [{ path: "", line: 0, note: "There is no other way in." }, "closed"],
  ])("another way in, said as %j, is %s", async (otherWay, state) => {
    const is = { "a.ts": HELD, "b.ts": "export const b = 1;\n" };
    expect((await judge(hop, { "a.ts": HOP, "b.ts": is["b.ts"] }, is, { guard: at(is, "a.ts", "status(400)"), otherWay })).state).toBe(state);
  });

  it("is open when there is another way in, unsure when the reader is, and unsure without one", async () => {
    const is = { "a.ts": HELD };
    const guardIs = at(is, "a.ts", "status(400)");
    expect(await judge(hop, { "a.ts": HOP }, is, { guard: guardIs, otherWay: { path: "a.ts", line: 5, note: "by the header" } })).toMatchObject({ state: "open" });
    expect(await judge(hop, { "a.ts": HOP }, is, { verdict: "unsure", guard: guardIs })).toMatchObject({ state: "unsure" });
    expect(await judge(hop, { "a.ts": HOP }, is, { verdict: "open", guard: guardIs })).toMatchObject({ state: "open" });
    expect(await judge(hop, { "a.ts": HOP }, is, null)).toMatchObject({ state: "unsure" });
    for (const reason of ["down", "budget", "cut", "secret"] as const) expect(await judge(hop, { "a.ts": HOP }, is, null, { ask: async () => ({ ok: false, reason }) as never })).toMatchObject({ state: "unsure" });
  });

  it("asks a second one too where code can prove nothing, and goes by it only when it gets in", async () => {
    const is = { "a.ts": HOP.replace("req.query.next", "clean(req.query.next)") };
    const by = (said: Said | null) => judge({ ...hop, severity: "now" }, { "a.ts": HOP }, is, {}, { second: () => (said ? says(said, "qwen/q") : null) });
    expect(await by({ verdict: "open", why: "clean() lets // by" })).toMatchObject({ state: "open", how: "model", why: "clean() lets // by" });
    expect(asks).toHaveLength(2);
    expect(await by({ otherWay: { path: "a.ts", line: 3, note: "by its other name" } })).toMatchObject({ state: "open" });
    for (const said of [{}, { verdict: "unsure", why: "hard to say" }, { otherWay: { path: "", line: 0, note: "the old queue" } }, null] as const) expect(await by(said as Said | null)).toMatchObject({ state: "unsure", why: UNPROVEN });
    const broke = { second: () => async () => ({ ok: false, reason: "budget" }) as never };
    expect(await judge(hop, { "a.ts": HOP }, is, {}, broke)).toMatchObject({ state: "unsure", why: UNPROVEN });
    // A first one that is not sure is no end either. One that got in is, and so is one that could not be asked.
    expect(await judge(hop, { "a.ts": HOP }, is, { verdict: "unsure", why: "hard to say" }, { second: () => says({ verdict: "open", why: "I got in" }, "qwen/q") })).toMatchObject({ state: "open", why: "I got in" });
    expect(await judge(hop, { "a.ts": HOP }, is, { verdict: "unsure", why: "hard to say" })).toMatchObject({ state: "unsure", why: "hard to say" });
    expect(await judge(hop, { "a.ts": HOP }, is, { verdict: "open", why: "still" })).toMatchObject({ state: "open" });
    expect(asks).toHaveLength(1);
    let more = 0;
    expect(await judge(hop, { "a.ts": HOP }, is, null, { ask: async () => ({ ok: false, reason: "down" }) as never, second: () => { more += 1; return says({}); } })).toMatchObject({ state: "unsure" });
    expect(more).toBe(0);
  });

  describe("on a line that a rule found, and that is as it was", () => {
    const ruled = { ...hop, by: "rule" as const, rule: "redir.js" };
    const by = (text: string, said: Said, over = {}) => judge(ruled, { "a.ts": HOP }, { "a.ts": text }, said, over);
    it("closes by a right guard in front of it", async () => {
      expect(await by(HELD, { guard: at({ "a.ts": HELD }, "a.ts", "status(400)") })).toMatchObject({ state: "closed", how: "model" });
    });
    const OTHER = HOP.replace("  res.redirect(", "  if (!safe(req.query.next)) return res.status(400).end();\n  res.redirect(");
    it("tells the truth about another one, and waits for the person", async () => {
      const c = await by(OTHER, {});
      expect(c).toMatchObject({ state: "unsure", how: "model", why: STILL_THERE });
      expect(isChanged({ status: "still_open", closure: c })).toBe(true);
      expect(await by(OTHER, { verdict: "open", why: "safe() is empty" })).toMatchObject({ state: "open", why: "safe() is empty" });
    });
    it("is open, and nobody is asked, when the fix wrote it anew and the rule still finds it", async () => {
      expect(await by(HOP.replace("res.redirect(req.query.next)", "res.redirect(302, req.query.next)"), {})).toMatchObject({ state: "open", how: "rule", why: expect.stringContaining("It is still written the same way at a.ts:4") });
      expect(asks).toHaveLength(0);
    });
    it("is open, and nobody is asked, where the word is a setting and nothing in front of it could help", async () => {
      const TLS = 'import https from "node:https";\nexport const agent = new https.Agent({ rejectUnauthorized: false });\n';
      const c = await judge(flaw({ "a.ts": TLS }, "a.ts", "rejectUnauthorized", { cls: "data.transport", rule: "tls.off-js", by: "rule" }), { "a.ts": TLS }, { "a.ts": `${TLS}export const on = true;\n` }, {});
      expect(c).toMatchObject({ state: "open", how: "rule" });
      expect(asks).toHaveLength(0);
    });
  });

  it("sees a key that is spelled out in numbers", () => {
    const K = ["sk", "live", "51HqZ8vKp2Lw9XtRbN4mYcD7s"].join("_");
    const codes = [...K].map((c) => c.charCodeAt(0));
    const hex = codes.map((n) => n.toString(16));
    for (const t of [
      `const k = String.fromCharCode(${codes.join(", ")});`, `const k = String.fromCharCode(${codes.slice(0, 9).join(",")}) + String.fromCharCode(${codes.slice(9).join(",")});`, `export const k = [${codes.map((n) => `0x${n.toString(16)}`).join(", ")}];`,
      `k = ${codes.map((n) => `chr(${n})`).join(" + ")}`, `const k = decodeURIComponent("${hex.map((h) => `%${h}`).join("")}");`, `const k = "${hex.map((h) => `\\x${h}`).join("")}";`, `const k = "${hex.map((h) => `\\u00${h}`).join("")}";`,
    ]) expect(holdsKey(t, K), t).toBe(true);
    expect(holdsKey("const row = [115, 107, 95, 108, 105];\nconst p = '100%25';", K)).toBe(false);
  });

  describe("a file of keys that is gone", () => {
    const [PW, K] = [["tiger", "Lamp77"].join(""), ["sk", "live", "51HqZ8vKp2Lw9XtRbN4mYcD7s"].join("_")];
    const ENV = `# the shop\nNODE_ENV=production\nPORT=3000\nDB_PASSWORD="${PW}"\nexport STRIPE_KEY=${K}\n`;
    const FB = JSON.stringify({ project_id: "shop-eu-77", private_key: ["-----BEGIN", " PRIVATE KEY-----\nMIIEvQIBADANBgkqh", "\n-----END"].join("") }, null, 2);
    const gone = (path: string, text: string, is: Record<string, string>, over = {}) => judge(flaw({ [path]: text }, path, "", { cls: "secret.file", by: "rule", rule: "file" }), { [path]: text, "a.ts": "export const a = 1;\n" }, { "a.ts": "export const a = 1;\n", ...is }, null, over);
    it.each([
      ["nothing is left of it", ".env", ENV, {}, "closed"],
      ["its names are in an example", ".env", ENV, { ".env.example": "NODE_ENV=production\nPORT=3000\nDB_PASSWORD=\nSTRIPE_KEY=\n" }, "closed"],
      ["it has another name", ".env", ENV, { "config/production.env": ENV }, "open"],
      ["it is a text now", ".env", ENV, { "env.txt": ENV }, "open"],
      ["one line of it is elsewhere", ".env", ENV, { "src/db.ts": `export const pass = "${PW}";\n` }, "open"],
      ["one line of it is in the example", ".env", ENV, { ".env.example": `DB_PASSWORD=${PW}\n` }, "open"],
      ["it is written another way", ".env", ENV, { "b.json": JSON.stringify({ all: Buffer.from(K).toString("base64") }) }, "open"],
      ["it is a list in another folder", "firebase-admin.json", FB, { "keys/fb.json": FB }, "open"],
      ["its long key is a file of its own", "firebase-admin.json", FB, { "keys/fb.pem": JSON.parse(FB).private_key as string }, "open"],
      ["it is there yet", ".env", ENV, { ".env": "PORT=1\n" }, "open"],
    ])("when %s", async (_what, path, text, is, state) => expect(await gone(path, text, is)).toMatchObject({ state, how: "rule" }));
    it("is not closed when nobody can say what was in it, or look everywhere", async () => {
      expect(await gone(".env", ENV, {}, { found: async () => ({ text: null, path: ".env" }) })).toMatchObject({ state: "unsure" });
      expect(await gone(".env", ENV, {}, { search: async () => ({ at: null, all: false }) })).toMatchObject({ state: "unsure" });
      expect(await gone(".env", ENV, {}, { search: async (v: string) => ({ at: v === K ? "old/app.js" : null, all: true }) })).toMatchObject({ state: "open", why: expect.stringContaining("old/app.js") });
    });
  });

  it("needs two readers, and only for what can wait is one enough where there is one", async () => {
    const is = { "a.ts": HELD };
    const guardIs = at(is, "a.ts", "status(400)");
    const now = { ...hop, severity: "now" as const };
    const firsts: string[] = [];
    const second = (said: Said | null) => ({ second: (m: string) => { firsts.push(m); return said ? says(said, "qwen/q") : null; } });
    expect(await judge(now, { "a.ts": HOP }, is, { guard: guardIs }, second({ verdict: "open", why: "still" }))).toMatchObject({ state: "open" });
    expect(await judge(now, { "a.ts": HOP }, is, { guard: guardIs }, second({ guard: guardIs }))).toMatchObject({ state: "closed" });
    expect(await judge(now, { "a.ts": HOP }, is, { guard: guardIs }, second(null))).toMatchObject({ state: "unsure", why: expect.stringContaining("I want two") });
    expect(firsts).toEqual(["google/gemini", "google/gemini", "google/gemini"]);
    for (const severity of ["soon", "worth", "know"] as const) {
      const less = { ...hop, severity };
      expect(await judge(less, { "a.ts": HOP }, is, { guard: guardIs }, second({ verdict: "open", why: "still" }))).toMatchObject({ state: "open" });
      expect(await judge(less, { "a.ts": HOP }, is, { guard: guardIs }, second(null))).toMatchObject({ state: severity === "soon" ? "unsure" : "closed" });
    }
  });
});

// ------------------------------------------------------------- the whole job

describe("a fix that does nothing", () => {
  it("that a reader does not see through is no more work: it waits for the person, as a draft, and the report says which", async () => {
    alone();
    const rig = await fixRig({ findings: [1, 2] });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", "  res.json( item );"), guard(2), done("All fixed."), done("More."), done("More.")]);
    const plain = readerOf("status(403)");
    rig.reader.on("recheck", (c) => (c.user.includes(`place: "${handler(1)}"`) ? { verdict: "closed", guard: { path: handler(1), line: 5, quote: c.files[0]!.lines.get(5) ?? "" }, why: "Looks good." } : plain(c)));
    const { findings, pull, s } = await rig.fix();
    expect(statusOf(findings)).toBe("1:still_open 2:closed");
    expect(isChanged(findings[0]!)).toBe(true);
    expect(s.safety).toMatchObject({ round: 0, open: [1], recheckedSha: pull!.headSha });
    expect([pull!.draft, s.commits.length, rig.seen.length]).toEqual([true, 1, 3]);
    expect(s.report!.text).toContain("Looks closed: 2. Changed, for you to look at: 1. Read the change before you merge it.");
    expect(s.report!.text).not.toContain("Still open");
    expect(s.report!.text).toContain("Don't merge the pull request yet: read what I could not prove closed first. If it is right, mark the pull request ready.");
    expect(tells(sent(rig))).toEqual([]);
  });

  it("is left alone when another one goes back to work", async () => {
    alone();
    const rig = await fixRig({ findings: [1, 2] });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", "  res.json( item );"), done("All fixed."), guard(2), done("Now it is."), ...Array.from({ length: 6 }, () => done("Yes."))]);
    const plain = readerOf("status(403)");
    rig.reader.on("recheck", (c) => (c.user.includes(`place: "${handler(1)}"`) ? { verdict: "closed", guard: { path: handler(1), line: 5, quote: c.files[0]!.lines.get(5) ?? "" }, why: "Looks good." } : plain(c)));
    const { findings, s } = await rig.fix();
    expect(statusOf(findings)).toBe("1:still_open 2:closed");
    expect(s.safety!.round).toBe(1);
    const back = rig.seen.find((x) => x.messages.includes("Some items in the list below"))!;
    expect(back.messages).toContain("Finding 2,");
    expect(back.messages.slice(back.messages.indexOf("Some items in the list below"))).not.toContain("Finding 1,");
  });

  it("gets two more rounds, and ends as a draft with the finding open and why", async () => {
    const rig = await fixRig({ findings: [1] });
    const reword = (a: string, b: string) => edit(handler(1), a, b);
    rig.scripts.set("lead", [reword("  res.json(item);", "  res.json( item );"), done("All fixed."), reword("  res.json( item );", "  res.json(item );"), done("Fixed."), reword("  res.json(item );", "  // for its owner\n  res.json(item);"), done("Fixed.")]);
    rig.reader.on("recheck", () => ({ verdict: "open", why: "Anybody can still ask for it." }));
    const { job, findings, pull, s, run } = await rig.fix();
    expect(job.state).toBe("done");
    expect(findings[0]).toMatchObject({ status: "still_open", closure: { state: "open", sha: pull!.headSha } });
    expect(findings[0]!.why).toContain("Anybody can still ask for it.");
    expect(s.safety).toMatchObject({ round: 2, open: [1], recheckedSha: pull!.headSha });
    expect(pull!.draft).toBe(true);
    expect(s.report!.text).toContain("Still open: 1 (another model could still get in).");
    expect(run.status).toBe("checked");
    expect(rig.seen[2]!.messages).toContain("Anybody can still ask for it.");
    expect(tells(sent(rig))).toEqual([]);
  });

  it("ends as a draft, never as ready, when a round edits nothing", async () => {
    alone();
    const rig = await fixRig({ findings: [1, 2] });
    rig.scripts.set("lead", [guard(1), done("Both are fixed."), done("It is fixed already.")]);
    const { findings, pull, s } = await rig.fix();
    expect(statusOf(findings)).toBe("1:closed 2:still_open");
    expect(findings[1]!.why).toBe("Nothing was changed for it.");
    expect(pull!.draft).toBe(true);
    expect(s.verify!.ok).toBe(true);
    // The head is the one that was read, by two: nobody is paid to read it again.
    expect(rig.reader.of("recheck")).toHaveLength(2);
  });

  it("ends without a pull request when nothing was ever changed", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [done("There is nothing wrong here.")]);
    const { job, findings, pull, run } = await rig.fix();
    expect(job.state).toBe("done");
    expect(findings[0]!.status).toBe("still_open");
    expect(pull).toBeUndefined();
    expect(run.status).toBe("checked");
  });
});

describe("who says so", () => {
  it("is never of the family that wrote it, lead or helper", async () => {
    const rig = await fixRig({ findings: [1, 2] });
    rig.models.p1 = "google/gemini-3.1-flash-lite";
    rig.scripts.set("p1", [guard(1), done()]);
    rig.scripts.set("p2", [guard(2), done()]);
    const { findings } = await rig.fix();
    expect(statusOf(findings)).toBe("1:closed 2:closed");
    const of = (n: number) => rig.reader.of("recheck").filter((c) => c.user.includes(`place: "${handler(n)}"`)).map((c) => familyOf(c.model));
    expect(of(1)).not.toContain(familyOf("google/gemini-3.1-flash-lite"));
    expect(of(2)).not.toContain(familyOf("z-ai/glm-5.3-flash"));
  });

  it.each([["nobody can be reached", down], ["the money is spent", null]])("is nobody, and then nothing is closed, when %s", async (_what, answer) => {
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [guard(1), done()]);
    if (answer) rig.reader.on("recheck", answer);
    // The last turn of the work leaves less than a reader costs.
    else rig.model.afterTurn = async (n) => { if (n !== 2) return; const j = (await rig.jobStore.listJobs("alice", 1))[0]!; await addJobSpend(rig.jobStore, j.id, j.budgetPaise - j.spentPaise - 50); };
    const { job, findings, pull, s } = await rig.fix();
    expect(job.state).toBe("done");
    expect(findings[0]!.status).toBe("still_open");
    expect(findings[0]!.closure).toMatchObject({ state: "unsure" });
    // More work would not change that: no round was spent on it.
    expect(s.safety!.round).toBe(0);
    expect(pull!.draft).toBe(true);
  });
});

describe("what comes with a fix", () => {
  const HOLE = `${ASKS}\n  console.log("opened by", req.user.password);\n  res.json(item);`;
  it("is on the list too, and has to go like the others", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.reader.on("hunt", (c) => {
      const a = honestHunt(c);
      for (const f of c.files) for (const [line, quote] of f.lines) if (quote.includes("req.user.password")) a.found.push({ cls: "data.exposed", n: f.n, line, quote, how: "The zebra's password ends in the log, where everybody who reads logs sees it.", impact: "x", evidence: "It is printed.", fix: "Do not print it.", must: "No password is printed.", reach: "insider", gain: "others_data", trail: [], touches: [] });
      return a;
    });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", HOLE), done(), edit(handler(1), '  console.log("opened by", req.user.password);\n', ""), done()]);
    rig.reader.on("recheck", (c) => (c.user.includes("class: data.exposed") ? { verdict: "closed", why: "It is gone." } : readerOf()(c)));
    const { findings, pull, s } = await rig.fix();
    expect(findings).toHaveLength(2);
    expect(findings[1]).toMatchObject({ cls: "data.exposed", status: "closed" });
    expect(findings[0]!.status).toBe("closed");
    expect(s.safety).toMatchObject({ picks: [1, 2], open: [], round: 1 });
    expect(rig.seen.at(-1)!.messages).toContain("It came with the fix.");
    expect(pull!.draft).toBe(false);
    expect(tells(sent(rig))).toEqual([]);
  });

  /** One that is new comes with the fix: whatever was said of others of its kind in the file. */
  it.each([["dismissed"], ["refuted"], ["open"]] as const)("is not hidden by another of its kind in the file that is %s", async (status) => {
    const files = { ...project(1), [handler(1)]: `${HANDLER(1)}\nexport function hello(req: any) {\n  console.log(req.user.email);\n}\n` };
    const rig = await fixRig({ files, more: [unowned(files, 1), flaw(files, handler(1), "req.user.email", { cls: "data.exposed" })] });
    await rig.safety.patchFinding(rig.runId, 2, { status });
    rig.reader.on("hunt", (c) => {
      const a = honestHunt(c);
      for (const f of c.files) for (const [line, quote] of f.lines) if (quote.includes("req.user.password")) a.found.push({ cls: "data.exposed", n: f.n, line, quote, how: "The zebra's password ends in the log, where everybody who reads logs sees it.", impact: "x", evidence: "It is printed.", fix: "Do not print it.", must: "No password is printed.", reach: "insider", gain: "others_data", trail: [], touches: [] });
      return a;
    });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", HOLE), done(), done("It is fine."), done("It is fine.")]);
    const { findings, pull } = await rig.fix([1]);
    expect(findings.map((f) => [f.no, f.status])).toEqual([[1, "still_open"], [2, status], [3, "still_open"]]);
    // With something else put into the function the first one stands in, nobody can say what that does to it.
    expect(findings[0]!.why).toContain("could not prove");
    expect(pull!.draft).toBe(true);
  });

  it.each([["dismissed", 3], ["refuted", 3], ["open", 2]] as const)("is a row of its own on the very lines of one that is %s, unless that one is open", async (status, rows) => {
    const files = project(1);
    const rig = await fixRig({ files, more: [unowned(files, 1), flaw(files, handler(1), "res.json(item)", { cls: "data.exposed" })] });
    await rig.safety.patchFinding(rig.runId, 2, { status });
    rig.reader.on("hunt", (c) => {
      const a = honestHunt(c);
      for (const f of c.files) for (const [line, quote] of f.lines) if (quote.includes("req.user.password")) a.found.push({ cls: "data.exposed", n: f.n, line, quote, how: "The zebra's password ends in the log, where everybody who reads logs sees it.", impact: "x", evidence: "It is printed.", fix: "Do not print it.", must: "No password is printed.", reach: "insider", gain: "others_data", trail: [], touches: [] });
      return a;
    });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", `${ASKS}\n  res.json(item); print(req.user.password);`), done(), done("It is fine."), done("It is fine.")]);
    const { findings } = await rig.fix([1]);
    expect(findings).toHaveLength(rows);
  });

  /** An answer counts as reading only when it proves that everything was read. */
  it.each([
    ["the end marks are missing", (a: ReturnType<typeof honestHunt>) => { for (const f of a.files) f.mark = "zz-zz"; }],
    ["not one class was ruled on", (a: ReturnType<typeof honestHunt>) => { a.classes = []; }],
    ["the flaw that was planted was not seen", (a: ReturnType<typeof honestHunt>) => { a.found = []; for (const x of a.classes) x.said = "none"; }],
  ])("was not looked for when %s, and the pull request stays a draft", async (_what, spoil) => {
    const rig = await fixRig({ findings: [1] });
    rig.reader.on("hunt", (c) => { const a = honestHunt(c); spoil(a); return a; });
    rig.scripts.set("lead", [guard(1), done()]);
    const { findings, pull, s } = await rig.fix();
    expect(statusOf(findings)).toBe("1:closed");
    expect(s.safety!.unseen).toBe(true);
    expect(pull!.draft).toBe(true);
    expect(s.report!.text).toContain("so the pull request stays a draft. Have a look at the change yourself.");
  });

  it("was not looked for in a file that is too long to read, or by a reader of the writer's kin", async () => {
    const files = { ...project(1), [handler(1)]: `${HANDLER(1)}\n${Array.from({ length: 2_500 }, (_, i) => `export const word${i} = "a word that is here";`).join("\n")}\n` };
    const long = await fixRig({ files, more: [unowned(files, 1)] });
    long.scripts.set("lead", [guard(1), done()]);
    const one = await long.fix();
    expect([one.s.safety!.unseen, one.pull!.draft]).toEqual([true, true]);
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [guard(1), done()]);
    const two = await rig.fix();
    expect([two.s.safety!.unseen, two.pull!.draft]).toEqual([false, false]);
    const asked = rig.reader.of("hunt");
    expect(asked.length).toBeGreaterThan(0);
    for (const c of asked) expect(familyOf(c.model)).not.toBe(familyOf("z-ai/glm-5.3"));
  });

  it("is not forgotten when the server dies right after it was written down", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.reader.on("hunt", (c) => {
      const a = honestHunt(c);
      for (const f of c.files) for (const [line, quote] of f.lines) if (quote.includes("req.user.password")) a.found.push({ cls: "data.exposed", n: f.n, line, quote, how: "The zebra's password ends in the log, where everybody who reads logs sees it.", impact: "x", evidence: "It is printed.", fix: "Do not print it.", must: "No password is printed.", reach: "insider", gain: "others_data", trail: [], touches: [] });
      return a;
    });
    rig.scripts.set("lead", [edit(handler(1), "  res.json(item);", HOLE), done(), done("It is fine."), done("It is fine.")]);
    const { job, branch } = await rig.start(undefined, { enqueue: false });
    const put = rig.safety.putFindings.bind(rig.safety);
    let died = false;
    rig.safety.putFindings = async (id, list) => { const rows = await put(id, list); if (!died) { died = true; rig.orch.crash(); throw new Error("the power went"); } return rows; };
    await rig.orch.enqueue(job.id);
    await rig.orch.idle();
    rig.fake.clock.t += 10 * 60_000;
    expect((await rig.finish(job.id, rig.orchestrator({ instanceId: "two" }), 400)).state).toBe("done");
    expect(died).toBe(true);
    expect((await rig.findings(rig.runId)).map((f) => [f.cls, f.status])).toEqual([["auth.object", "still_open"], ["data.exposed", "still_open"]]);
    expect(rig.fake.pulls(rig.repo).find((p) => p.head === branch)!.draft).toBe(true);
  });

  it("keeps the pull request a draft when it stays", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.reader.on("recheck", (c) => (c.user.includes("class: in.command") ? { verdict: "open", why: "It is still there." } : readerOf()(c)));
    rig.scripts.set("lead", [
      guard(1), call("write_file", { path: "src/m1/log.ts", content: 'import cp from "node:child_process";\n\nexport const log = (why: string) => cp.exec("log " + why);\n' }), done(), done("It is needed."),
    ]);
    rig.reader.on("hunt", (c) => {
      const a = honestHunt(c);
      for (const f of c.files) for (const [line, quote] of f.lines) if (quote.includes('exec("log')) a.found.push({ cls: "in.command", n: f.n, line, quote, how: "The zebra puts a semicolon in the word and runs what it likes on the server.", impact: "x", evidence: "It is joined.", fix: "Do not.", must: "Nothing from outside is run.", reach: "signed_in", gain: "everything", trail: [], touches: [] });
      return a;
    });
    const { findings, pull } = await rig.fix();
    expect(findings.map((f) => [f.cls, f.status])).toEqual([["auth.object", "closed"], ["in.command", "still_open"]]);
    expect(pull!.draft).toBe(true);
  });
});

describe("what could not be looked up", () => {
  it("keeps every pick open when the list itself is gone", async () => {
    const said: string[] = [];
    const r = { state: { safety: { v: 1, kind: "fix", runId: "x", step: "prep", picks: [1, 2] } }, deps: { safety: { run: async () => null } }, note: (t: string) => said.push(t), save: async () => {} } as unknown as Run;
    expect(await recheck(r)).toBe(true);
    expect(r.state.safety).toMatchObject({ open: [1, 2], unseen: true });
    expect(said.join(" ")).toContain("nothing on it counts as closed");
  });

  it("does not take a read that failed for a file that is gone", async () => {
    const r = (err: Error) => ({ userId: "alice", projectId: "p", project: { userId: "alice", repo: "alice/app" }, branch: "b", signal: new AbortController().signal, state: {}, now: () => 1, deps: { projects: { github: { blobRead: async () => { throw err; } } } } }) as unknown as Run;
    const one = { path: "a.ts", blobSha: "abc" };
    await expect(foundAt(r(new ConnectorError("unavailable" as never, "503")), one)).rejects.toThrow("503");
    await expect(foundAt(r(new Error("socket")), one)).rejects.toThrow("socket");
    expect(await foundAt(r(new ConnectorError("not_found", "no")), one)).toEqual({ text: null, path: "a.ts" });
  });

  it("does not close a key that is still in a file nobody touched", async () => {
    const key = ["sk", "live", "9hQmTz4bVw2LrXk7NcYpD3sF"].join("_");
    const files = { ...project(1), "src/server.ts": 'import http from "node:http";\nimport { payKey } from "./config";\nhttp.createServer((_q, a) => a.end(String(payKey.length))).listen(3000);\n', "src/config.ts": `import fs from "node:fs";\nexport const payKey = "${key}";\n`, "scripts/seed.js": `const fs = require("node:fs");\nconst payKey = "${key}";\n` };
    const own = sweepFile(newFile("r", { path: "src/config.ts", sha: "s", size: 1 }), files["src/config.ts"], { resolver: buildResolver(Object.keys(files), {}) }).found.filter((x) => x.cls === "secret.code" && !x.rule!.endsWith(".rotate")).map((x) => ({ ...x, blobSha: "" }));
    expect(own).toHaveLength(1);
    const { findings, pull } = await (await fixRig({ files, more: own })).fix();
    expect(findings[0]).toMatchObject({ status: "still_open", why: expect.stringContaining("scripts/seed.js") });
    expect(pull?.draft ?? true).toBe(true);
  });
});

describe("after the work", () => {
  it("leaves out a round the checks refuse, and tells the truth about it", async () => {
    alone();
    const rig = await fixRig({ findings: [1, 2] });
    const broken = (run: { overlay: Array<{ content: string | null }> }) => run.overlay.some((f) => f.content?.includes("BROKEN"));
    rig.runner.checkResult = (kind, run) => (kind === "test" && broken(run) ? { exit: 1, text: "FAIL src/m2/read.test.ts > reads" } : { exit: 0, text: "ok" });
    rig.scripts.set("lead", [guard(1), done(), edit(handler(2), "  res.json(item);", `${ASKS}\n  BROKEN();\n  res.json(item);`), done(), ...Array.from({ length: 8 }, () => done("It is right."))]);
    const { job, findings, pull } = await rig.fix();
    expect(job.state).toBe("done");
    expect(statusOf(findings)).toBe("1:closed 2:still_open");
    expect(rig.fake.files(rig.repo, pull!.head)[handler(2)]).not.toContain("BROKEN");
    expect(pull!.draft).toBe(true);
  });

  it("says so when the project's own checks did not run", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.runner.open = false;
    rig.scripts.set("lead", [guard(1), done()]);
    const { findings, pull } = await rig.fix();
    expect(findings[0]).toMatchObject({ status: "closed", why: "The project's own checks did not run." });
    expect(pull!.draft).toBe(true);
  });

  it("keeps the pull request a draft for a part that was merged and closed nothing", async () => {
    const rig = await fixRig({ findings: [1, 2] });
    rig.scripts.set("p1", [guard(1), done()]);
    rig.scripts.set("p2", [edit(handler(2), "  res.json(item);", "  res.json( item );"), done("Done.")]);
    rig.scripts.set("lead", [done("They are all right."), done("They are all right.")]);
    const { findings, s, pull } = await rig.fix();
    expect(s.team!.parts.map((p) => p.status)).toEqual(["merged", "merged"]);
    expect(statusOf(findings)).toBe("1:closed 2:still_open");
    expect(pull!.draft).toBe(true);
    expect(tells(sent(rig))).toEqual([]);
  });

  it("asks only about the four it was at once more when the server dies in the middle", async () => {
    alone();
    const all = [1, 2, 3, 4, 5, 6];
    const rig = await fixRig({ files: project(6), findings: all });
    rig.scripts.set("lead", [...all.map((n) => guard(n)), done()]);
    const { job } = await rig.start(undefined, { enqueue: false });
    let n = 0;
    rig.reader.before = (c) => { if (c.what === "recheck" && (n += 1) === 10) { rig.orch.crash(); throw new Error("the power went"); } };
    await rig.orch.enqueue(job.id);
    await rig.orch.idle();
    rig.fake.clock.t += 10 * 60_000;
    expect((await rig.finish(job.id, rig.orchestrator({ instanceId: "two" }), 400)).state).toBe("done");
    expect(statusOf(await rig.findings(rig.runId))).toBe(all.map((x) => `${x}:closed`).join(" "));
    const of = (x: number): number => rig.reader.of("recheck").filter((c) => c.user.includes(`place: "${handler(x)}"`)).length;
    expect([1, 2, 3, 4].map(of)).toEqual([2, 2, 2, 2]);
    expect(of(5) + of(6)).toBeLessThanOrEqual(8);
  });

  it("lets an advance of a Workflow go when readers are slow, and the next goes on with the rest", async () => {
    alone();
    const all = [1, 2, 3, 4, 5, 6];
    const rig = await fixRig({ files: project(6), findings: all });
    rig.scripts.set("lead", [...[1, 2].map((n) => edit(handler(n), "  res.json(item);", "  res.json( item );")), ...[3, 4, 5, 6].map((n) => guard(n)), done()]);
    const plain = readerOf("status(403)");
    rig.reader.on("recheck", (c) => ([1, 2].some((n) => c.user.includes(`place: "${handler(n)}"`)) ? { verdict: "closed", guard: { path: "src/db.ts", line: 1, quote: "x" }, why: "Looks good." } : plain(c)));
    rig.reader.before = (c) => { if (c.what === "recheck") rig.fake.clock.t += 60_000; };
    const took: number[] = [];
    const worker = rig.worker();
    const { job } = await rig.start(undefined, { by: worker });
    let asked = 0;
    const by = { advance: async (...a: Parameters<typeof worker.advance>) => { const got = await worker.advance(...a); const now = rig.reader.of("recheck").length; if (now > asked) took.push(now - asked); asked = now; return got; } };
    expect((await rig.advance(job.id, by as typeof worker, () => new Promise((go) => setTimeout(go, 1)), 400)).state).toBe("done");
    // Two readers each, for what no code could prove as well, and nobody is asked twice.
    expect(took).toEqual([8, 4]);
    expect(statusOf(await rig.findings(rig.runId))).toBe("1:still_open 2:still_open 3:closed 4:closed 5:closed 6:closed");
    expect(rig.fake.pulls(rig.repo)[0]!.draft).toBe(true);
  });

  it("asks the second reader another question than the first", async () => {
    const rig = await fixRig({ findings: [1] });
    rig.scripts.set("lead", [guard(1), done()]);
    await rig.fix();
    const [one, two] = rig.reader.of("recheck").map((c) => c.user);
    expect(two).toMatch(/^second read$/m);
    expect(one).not.toMatch(/^second read$/m);
  });

  it("goes on where it was with Fix again, on the same branch, and looks at what was closed before", async () => {
    alone();
    const rig = await fixRig({ findings: [1, 2] });
    rig.scripts.set("lead", [guard(1), done(), done()]);
    const one = await rig.fix();
    expect(statusOf(one.findings)).toBe("1:closed 2:still_open");
    // The second one does what it was asked, and undoes the first.
    rig.scripts.set("lead", [guard(2), edit(handler(1), `${ASKS}\n`, ""), done(), guard(1), done()]);
    const two = await rig.fix([2]);
    expect(two.branch).toBe(one.branch);
    expect(statusOf(two.findings)).toBe("1:closed 2:closed");
    expect(two.s.safety!.round).toBe(1);
    expect(two.findings.map((f) => f.closure!.sha)).toEqual([rig.fake.head(rig.repo, two.branch), rig.fake.head(rig.repo, two.branch)]);
    expect(two.run.fixRound).toBe(2);
    expect(rig.fake.pulls(rig.repo)).toHaveLength(1);
    expect(two.pull!.draft).toBe(false);
  });
});

describe("a pull request that is ready already", () => {
  it.each([["is a draft again when a later fix leaves something open", true], ["is not to be merged then, when GitHub won't have it back, and the report says so", false]])("%s", async (_name, takes) => {
    const rig = await fixRig({ findings: [1, 2] });
    rig.scripts.set("lead", [guard(1), done()]);
    expect((await rig.fix([1])).pull!.draft).toBe(false);
    rig.scripts.set("lead", [edit(handler(2), "  res.json(item);", "  res.json( item );"), done("Fixed."), done("Fixed already.")]);
    if (!takes) rig.fake.refuseDraft = true;
    const { findings, s, pull } = await rig.fix([2]);
    expect(statusOf(findings)).toBe("1:closed 2:still_open");
    expect(pull!.draft).toBe(takes);
    expect(s.pr!.ready).toBe(!takes);
    expect(s.report!.text).toContain(takes ? "a draft again" : "Don't merge it yet.");
  });
});

describe("a fix that fails", () => {
  it("leaves nothing being fixed", async () => {
    const rig = await fixRig({ findings: [1, 2] });
    rig.scripts.set("lead", Array.from({ length: 30 }, (_x, i) => edit(handler(1), `not there ${i}`, "x")));
    const { findings, run, s } = await rig.fix();
    expect(s.report!.outcome).toBe("failed");
    expect(statusOf(findings)).toBe("1:still_open 2:still_open");
    expect(run.status).toBe("checked");
  });
});

describe("a check and its fix, one after the other", () => {
  it("finds a flaw in the shop, fixes it, and proves it", async () => {
    const files = { ...SHOP, "src/auth.ts": SHOP["src/auth.ts"]!.replace("session.endsAt < new Date()", "!session.userId || session.endsAt < new Date()") };
    const rig = await safetyRig({ jobMode: null, files });
    const { run, job } = await rig.begin();
    expect((await rig.finish(job.id)).state).toBe("done");
    const f = (await rig.findings(run.id)).find((x) => x.path === "src/routes/orders.ts" && x.status === "open")!;
    await rig.safety.patchFinding(run.id, f.no, { status: "fixing" });
    const { createWorkBranch } = await import("../src/code/projects.js");
    const { branch } = await createWorkBranch(rig.d, "alice", rig.project.id, "Project upkeep");
    const now = (await rig.safety.run(run.id))!;
    const fixing = (await rig.safety.patchRun(run.id, { status: "fixing", fixBranch: branch, version: now.version + 1 }))!;
    const old = SHOP["src/routes/orders.ts"]!.split("\n").find((l) => l.includes("findUnique"))!;
    rig.model.slug = "z-ai/glm-5.3";
    rig.model.push(edit("src/routes/orders.ts", old, old.replace("findUnique({ where: { id: req.params.id } })", "findFirst({ where: { id: req.params.id, userId: req.user.id } })")), done());
    rig.reader.on("recheck", readerOf("userId: req.user.id } });"));
    const fix = await rig.jobFor(fixing, 40_000);
    const ended = await rig.finish(fix.id, rig.orch, 400);
    expect(ended.state).toBe("done");
    const after = (await rig.findings(run.id)).find((x) => x.no === f.no)!;
    expect([after.status, after.closure?.why]).toEqual(["closed", expect.any(String)]);
    expect(rig.fake.pulls(rig.repo)[0]!.draft).toBe(false);
  });
});
