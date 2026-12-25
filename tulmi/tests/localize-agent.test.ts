/** A job that translates the software, end to end over the agent's own rig: the brief, the tool, the staged catalogs, the commit (docs/localize.md). */
import { describe, expect, it, vi } from "vitest";
import "./no-network.js";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });
const { agentRig, call, done } = await import("./agent-rig.js");
const { commitToBranch } = await import("../src/code/projects.js");
const { BudgetExceeded } = await import("../src/code/brain/gateway.js");

const FILES = {
  "package.json": '{"name":"app","scripts":{"test":"vitest run"},"dependencies":{"i18next":"1"}}\n',
  "src/locales/en.json": '{\n  "title": "Settings",\n  "hello": "Hello, {{name}}"\n}\n', "src/locales/fr.json": '{\n  "title": "Réglages"\n}\n', "src/App.tsx": "export const App = () => <h1>Hi</h1>;\n",
};
const rig = async (task: string) => {
  const r = await agentRig({ files: FILES, rows: [{ path: "src/App.tsx" }, { path: "src/locales/en.json" }] , jobMode: "freeform", jobReview: false });
  r.model.json.on("localize", (_i, s) => ({
    items: s.user.split("\n").filter((l) => l.startsWith('{"n":')).map((l) => JSON.parse(l) as { n: number; text: string }).map((x) => ({ n: x.n, text: x.text.replace("Settings", "Ajustes").replace("Hello", "Salut") })),
  }));
  return { r, ...(await r.start(task)) };
};

describe("a localize job", () => {
  it("is told how, given the tool, and commits what it staged", async () => {
    const { r, job, branch } = await rig("Localize into Spanish and French");
    r.model.push(call("localize", { action: "survey" }), call("localize", { action: "translate", languages: ["es", "fr"] }), done("Added Spanish and finished French."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    const results = s.work.exchanges.flatMap((e) => e.results);
    expect(results[0]!.data).toContain("French (fr): 1 of 2 translated, 1 to do");
    expect(results[1]).toMatchObject({ ok: true });
    expect(r.fake.files(r.repo, branch)["src/locales/es.json"]).toBe('{\n  "title": "Ajustes",\n  "hello": "Salut, {{name}}"\n}\n');
    expect(r.fake.files(r.repo, branch)["src/locales/fr.json"]).toBe('{\n  "title": "Réglages",\n  "hello": "Salut, {{name}}"\n}\n');
    const first = r.model.seen[0]!;
    expect(first.tools).toContain("localize");
    expect(first.messages).toContain("This job puts the software into other languages.");
  });
  it("any other job has neither", async () => {
    const { r, job } = await rig("Make the title bigger");
    r.model.push(call("localize", { action: "survey" }), done("Nothing to do."));
    await r.orch.idle();
    expect((await r.stateNow(job.id)).work.exchanges[0]!.results[0]!.content).toContain("There is no tool called localize");
    expect(r.model.seen[0]!.tools).not.toContain("localize");
    expect(r.model.seen[0]!.messages).not.toContain("into other languages");
  });
});

const words = (n: number, d: string) => JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, `Sentence ${i} of the ${d} screen, which says what to do next in a few words`])), null, 2);
const AREAS = ["cart", "home", "help"];
const LANGS = ["es", "fr", "de", "it", "pt", "nl", "sv", "da"];
const BIG = { "package.json": FILES["package.json"], ...Object.fromEntries(AREAS.map((a) => [`src/${a}/locales/en.json`, words(150, a)])) };
const CHECKS = { commands: [{ kind: "install", cmd: "npm install", cwd: "", source: "package.json" }, { kind: "test", cmd: "npm test", cwd: "", source: "package.json" }] };
const bigRig = async (o: { task?: string; files?: Record<string, string>; enqueue?: boolean } = {}) => {
  const files = o.files ?? BIG;
  const r = await agentRig({ files, rows: Object.keys(files).slice(0, 5).map((path) => ({ path })), jobMode: "freeform", jobReview: false, structure: CHECKS });
  let asked = 0;
  /** How many times the models answer before the money is out. */
  const money = { calls: Infinity };
  r.model.json.on("localize", (_i, s) => {
    if ((money.calls -= 1) < 0) throw new BudgetExceeded({ needPaise: 10, spentPaise: 90, budgetPaise: 95, scope: "job", purpose: "localize" });
    const tag = /Into: .* \(([\w-]+)\)/.exec(s.user)![1]!;
    const rows = s.user.split("\n").filter((l) => l.startsWith('{"n":')).map((l) => JSON.parse(l) as { n: number; text: string });
    asked += rows.length;
    return { items: rows.map((x) => ({ n: x.n, text: `${tag}: ${x.text.replace("Sentence", "Frase").replace("screen", "ecran").replace("which says what to do next in a few words", "que dit quoi faire")}` })) };
  });
  const started = await r.start(o.task ?? `Localize into ${LANGS.join(", ")}`, o.enqueue === false ? { enqueue: false } : {});
  return { r, ...started, money, asked: () => asked, checks: () => r.runner.runs.filter((x) => x.wrapped).length };
};
const allThere = (files: Record<string, string>) => {
  for (const a of AREAS) for (const l of LANGS) {
    const at = `src/${a}/locales/${l}.json`;
    expect(Object.keys(JSON.parse(files[at] ?? "{}") as object), at).toHaveLength(150);
  }
};
const TRANSLATE = call("localize", { action: "translate", languages: LANGS });

describe("a project too big for one change", () => {
  it("is translated in one go: commits as it fills up, the checks once at the end, one pull request", async () => {
    const { r, job, branch, asked, checks } = await bigRig();
    r.model.push(TRANSLATE, done("Everything is in eight more languages."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect(s.report!.outcome).toBe("done");
    allThere(r.fake.files(r.repo, branch));
    expect(asked()).toBe(AREAS.length * LANGS.length * 150);
    expect(s.layers!.length).toBeGreaterThan(0);
    expect(s.commits).toEqual(s.layers!.map((l) => l.sha));
    expect(s.work.staged).toEqual([]);
    expect(checks()).toBe(2); // before anything, and on the whole branch
    expect(s.verify).toMatchObject({ ran: true, ok: true });
    expect(s.unchecked).toBeUndefined();
    expect(s.pr).toMatchObject({ ready: true });
    expect(s.report!.text).toContain("src/cart/locales/es.json");
  });
  it("opens nothing when the checks fail on what was committed on the way", async () => {
    const { r, job } = await bigRig();
    r.runner.checkResult = (_k, run) => (run.stepIdx === 0 ? { exit: 0 } : { exit: 1, text: "FAIL locales.test.ts" });
    r.model.push(TRANSLATE, done("Done."), done("Still done."), done("Still done."), done("Still done."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect(s.report!.outcome).toBe("failed");
    expect(s.report!.text).toContain("The parts committed before this are on the branch");
    expect(s.pr).toBeUndefined();
  });
  it("waits for money and goes on with the same call", async () => {
    const { r, job, branch, asked, money } = await bigRig();
    money.calls = 30;
    r.model.push(TRANSLATE, done("All of it."));
    await r.orch.idle();
    expect((await r.jobNow(job.id)).waitingOn).toBe("budget");
    const before = asked();
    expect(before).toBeGreaterThan(0);
    money.calls = Infinity;
    await r.orch.addBudget("alice", job.id, 5000);
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect(s.report!.outcome).toBe("done");
    allThere(r.fake.files(r.repo, branch));
    expect(asked()).toBe(AREAS.length * LANGS.length * 150);
  });
  it("opens its pull request when all it did was committed before the money came", async () => {
    const { r, job, branch, money } = await bigRig({ files: FILES, task: "Localize into Spanish, French" });
    money.calls = 1;
    r.model.push(call("localize", { action: "translate", languages: ["fr", "es"] }), done("Both are in."));
    await r.orch.idle();
    const first = await r.jobNow(job.id);
    expect(first.waitingOn).toBe("budget");
    expect((await r.stateNow(job.id)).commits).toHaveLength(1);
    // Someone finished the other language on the branch meanwhile: nothing is left to stage.
    money.calls = Infinity;
    const rest = { "src/locales/es.json": '{\n  "title": "Ajustes",\n  "hello": "Hola, {{name}}"\n}\n', "src/locales/fr.json": '{\n  "title": "Réglages",\n  "hello": "Salut, {{name}}"\n}\n' };
    await commitToBranch(r.d, "alice", r.project.id, branch, Object.entries(rest).map(([path, content]) => ({ path, content })), "Finish the words", {});
    await r.orch.addBudget("alice", job.id, 5000);
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect(s.report!.outcome).toBe("done");
    expect(s.pr).toBeDefined();
  });
  it("finds a layer again that was committed and not written down", async () => {
    const { r, job, branch, asked } = await bigRig({ enqueue: false });
    const commit = r.d.github.commit.bind(r.d.github);
    let once = true;
    r.d.github.commit = async (...a: Parameters<typeof commit>) => { const made = await commit(...a); if (once) { once = false; throw new Error("the lights went out"); } return made; };
    await r.orch.enqueue(job.id, job.task, {});
    r.model.push(TRANSLATE, done("All of it."));
    await r.orch.idle();
    for (let i = 0; i < 3 && !(await r.stateNow(job.id)).report; i += 1) { r.fake.clock.t += 60_000; await r.orch.poll(); await r.orch.idle(); }
    const s = await r.stateNow(job.id);
    expect(once).toBe(false);
    expect(s.report!.outcome).toBe("done");
    allThere(r.fake.files(r.repo, branch));
    expect(asked()).toBe(AREAS.length * LANGS.length * 150);
    expect(s.commits).toHaveLength(r.fake.commitCount(r.repo) - 1);
  });
  it("gives way between slices where the work is done in short advances", async () => {
    const { r, job, branch, asked } = await bigRig({ enqueue: false });
    // Each answer takes most of a minute.
    const ask = r.model.call;
    r.model.call = (async (i: Parameters<typeof ask>[0]) => { if (i.purpose === "localize") r.fake.clock.t += 50_000; return ask(i); }) as typeof ask;
    const w = r.orchestrator({ passive: true, instanceId: "worker" });
    await w.enqueue(job.id, job.task, {});
    r.model.push(TRANSLATE, done("All of it."));
    let open = 0;
    for (let i = 0; i < 80; i += 1) {
      const a = await w.advance(job.id, { holder: `wf-${i}`, turns: 1 });
      if ((await r.stateNow(job.id)).work.localize) open += 1;
      if (a.next === "end") break;
      if (a.next === "wait") { r.fake.clock.t += a.waitMs ?? 1000; await new Promise((go) => setImmediate(go)); }
    }
    expect((await r.stateNow(job.id)).report!.outcome).toBe("done");
    expect(open).toBeGreaterThan(0);
    allThere(r.fake.files(r.repo, branch));
    expect(asked()).toBe(AREAS.length * LANGS.length * 150);
  });
  it("moves the texts out of more files than one change holds, each part checked before it is committed", async () => {
    const n = 160;
    const code = Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/s${i}.tsx`, `export const S${i} = () => <h1>Hello ${i}</h1>;\n`]));
    const { r, job, branch, checks } = await bigRig({ files: { ...FILES, ...code }, task: "Localize the whole app into French" });
    for (let i = 0; i < n; i += 8) r.model.push({ calls: Array.from({ length: 8 }, (_, k) => ({ name: "write_file", args: { path: `src/s${i + k}.tsx`, content: `export const S${i + k} = () => <h1>{t("s${i + k}")}</h1>;\n` } })) });
    r.model.push(done("Every screen reads from the catalog."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect(s.report!.outcome).toBe("done");
    const files = r.fake.files(r.repo, branch);
    for (let i = 0; i < n; i += 1) expect(files[`src/s${i}.tsx`]).toContain(`t("s${i}")`);
    expect(s.commits).toHaveLength(3);
    expect(checks()).toBe(4);
    expect(r.runner.runs.filter((x) => x.wrapped).slice(1).map((x) => x.overlay.length)).toEqual([64, 64, 32]);
    expect(s.pr).toMatchObject({ ready: true });
    expect(r.model.seen.at(-1)!.messages).toContain("Already committed to this job's branch, in 2 parts");
  });
  it("never commits a catalog with something like a secret in it on the way: that is the person's to say yes to", async () => {
    // Put together here, so that this file holds none whole.
    const key = ["sk", "live", "x4eC39HqLyjWDarjtT1zdp7dc"].join("_");
    const files = { ...BIG, "src/cart/locales/fr.json": JSON.stringify({ k0: `Phrase ${key}` }, null, 2) };
    const { r, job, branch } = await bigRig({ files });
    r.model.push(TRANSLATE, done("All of it."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect((await r.jobNow(job.id)).waitingOn).toBe("approval");
    expect(s.work.staged.map((f) => f.path)).toEqual(["src/cart/locales/fr.json"]);
    expect(Object.keys(JSON.parse(r.fake.files(r.repo, branch)["src/cart/locales/es.json"]!) as object)).toHaveLength(150);
  });
  it("goes back to a step after a part was committed, and keeps that part", async () => {
    const code = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`src/s${i}.tsx`, `export const S${i} = () => <h1>Hello ${i}</h1>;\n`]));
    const { r, job, branch } = await bigRig({ files: { ...FILES, ...code }, task: "Localize the whole app into French" });
    for (let i = 0; i < 80; i += 8) r.model.push({ calls: Array.from({ length: 8 }, (_, k) => ({ name: "write_file", args: { path: `src/s${i + k}.tsx`, content: `export const S${i + k} = () => t("s${i + k}");\n` } })) });
    r.model.push(done("All of it."));
    await r.orch.idle();
    expect((await r.stateNow(job.id)).commits).toHaveLength(2);
    expect(await r.orch.rewind("alice", job.id, 9)).toMatchObject({ kind: "reverted", step: 9 });
    const files = r.fake.files(r.repo, branch);
    const moved = Array.from({ length: 80 }, (_, i) => files[`src/s${i}.tsx`]!.includes('t("s'));
    expect(moved.indexOf(false)).toBe(72);
    expect(moved.filter(Boolean)).toHaveLength(72);
  });
  it("mends a part the checks refuse before it goes on", async () => {
    const code = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`src/s${i}.tsx`, `export const S${i} = () => <h1>Hello ${i}</h1>;\n`]));
    const { r, job } = await bigRig({ files: { ...FILES, ...code }, task: "Localize the whole app into French" });
    const put = (i: number, to: string) => ({ name: "write_file", args: { path: `src/s${i}.tsx`, content: to } });
    for (let i = 0; i < 64; i += 8) r.model.push({ calls: Array.from({ length: 8 }, (_, k) => put(i + k, `export const S${i + k} = () => "ok";\n`)) });
    r.runner.checkResult = (_k, run) => (run.overlay.some((f) => f.path === "src/s3.tsx" && f.content!.includes("ok")) ? { exit: 1, text: "s3 is wrong" } : { exit: 0 });
    r.model.push({ calls: [put(3, "export const S3 = () => \"mended\";\n")] }, done("Mended."), { calls: [put(70, "export const S70 = () => \"last\";\n")] }, done("All of it."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect(s.report!.outcome).toBe("done");
    expect(s.commits).toHaveLength(2);
    expect(r.model.left).toBe(0);
  });
  it("carries an Apple catalog that is over a megabyte", async () => {
    const strings = Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`Sentence ${i} of the app ${"with a long line of help ".repeat(6)}`, { localizations: Object.fromEntries(["ja", "ko", "pl"].map((l) => [l, { stringUnit: { state: "translated", value: `${l} ${i} ${"ż".repeat(90)}` } }])) }]));
    const file = `${JSON.stringify({ sourceLanguage: "en", strings, version: "1.0" }, null, 2)}\n`;
    expect(Buffer.byteLength(file)).toBeGreaterThan(1024 * 1024);
    const { r, job, branch } = await bigRig({ files: { "App/Localizable.xcstrings": file, "App/App.swift": "import SwiftUI\n" }, task: "Localize into Spanish" });
    r.model.push(call("localize", { action: "translate", languages: ["es"] }), done("In Spanish too."));
    await r.orch.idle();
    const s = await r.stateNow(job.id);
    expect(s.work.exchanges[0]!.results[0]!.content).toContain("Translated 1500 strings");
    const got = JSON.parse(r.fake.files(r.repo, branch)["App/Localizable.xcstrings"]!) as { strings: Record<string, { localizations: Record<string, unknown> }> };
    expect(Object.values(got.strings).every((x) => Object.keys(x.localizations).length === 4)).toBe(true);
    expect(s.report!.outcome).toBe("done");
  });
});
