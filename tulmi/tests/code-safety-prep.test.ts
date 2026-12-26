/**
 * WHAT CODE PUTS RIGHT BEFORE ANY MODEL STARTS (src/code/safety/{prep,bump,keys}.ts): packages by the project's own tool, keys by code that shows them to nobody, and
 * everything it cannot do given to the person with the steps. And that it can die in the middle and go on.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { ConnectorError } from "../src/connectors/state.js";
import { buildResolver } from "../src/code/project/graph.js";
import { bumpCommand, bumpRequirement, handSteps, isUp, notOurs, packageOf } from "../src/code/safety/bump.js";
import { diffOf } from "../src/code/safety/changed.js";
import { holdsKey, keyOf, keySeen, takeOut, withNames, type Around } from "../src/code/safety/keys.js";
import { fpOf } from "../src/code/safety/ledger.js";
import { sweepFile } from "../src/code/safety/sweep/index.js";
import { whereRuns } from "../src/code/safety/serves.js";
import type { NewFinding } from "../src/code/safety/types.js";
import { done, fixRig, flaw, guard, handler, project, sent, statusOf, tells, unowned, type FixRig } from "./safety-fix-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();

// Made when they run, so that this file holds no key.
const KEY = ["sk", "live", "9hQmTz4bVw2LrXk7NcYpD3sF"].join("_");
const OTHER = ["ghp", "Ab3dE6gH9jK2mN5pQ8rS1tU4vW7xY0zA3bC6"].join("_");

const lockOf = (v: Record<string, string>): string => `${JSON.stringify({ name: "desk", lockfileVersion: 3, packages: { "": { name: "desk" }, ...Object.fromEntries(Object.entries(v).map(([n, x]) => [`node_modules/${n}`, { version: x }])) } }, null, 2)}\n`;
const pack = (name = "left-pad", from = "1.0.0", to = "1.3.1", path = "package-lock.json", eco = "npm"): NewFinding => ({
  ...flaw({ [path]: "x" }, path, "x"), fp: fpOf({ cls: "dep.known", path, hash: `${eco}:${name}` }), cls: "dep.known", severity: "now", spanHash: "", title: `A package with a known hole: ${name}`, how: "zebra", by: "rule", rule: `${eco}:${name}`,
  evidence: `${from} is the version of ${name}. Known holes: X-1.`, fix: `Bring it up to ${to} or later.`, must: "No version of this package with a known hole is installed.",
});
const keysIn = (files: Record<string, string>, path: string): NewFinding[] => sweepFile({ path, kind: "source", blobSha: "" }, files[path]!, { resolver: buildResolver(Object.keys(files), {}) }).found.filter((f) => f.cls === "secret.code" && f.who === "xode");
/** npm, as far as a lockfile goes. */
const npm = (rig: FixRig, v: Record<string, string>, over: Array<{ path: string; content: string | null }> = []) => {
  rig.runner.changesFor = (run) => (run.commands.some((c) => /npm/.test(c)) && !run.wrapped ? [{ path: "package-lock.json", content: lockOf(v) }, { path: "node_modules/.cache", content: "x" }, ...over] : undefined);
};
/** What makes src/config.ts a file that runs under Node: something that listens imports it. */
const SERVER = { "src/server.ts": 'import http from "node:http";\nimport { config } from "./config";\nhttp.createServer((_q, a) => a.end(String(config.port))).listen(config.port);\n' };
const config = (key: string): string => `export const config = {\n  port: 3000,\n  stripeKey: "${key}",\n};\n`;

describe("a package", () => {
  const p = packageOf(pack())!;
  it("is read from its finding", () => {
    expect(p).toEqual({ eco: "npm", name: "left-pad", from: "1.0.0", to: "1.3.1" });
    expect(packageOf({ rule: "npm:@scope/log4js-1.2", evidence: "2.0.0 is the version of @scope/log4js-1.2", fix: "Bring it up to 2.0.4 or later." })).toEqual({ eco: "npm", name: "@scope/log4js-1.2", from: "2.0.0", to: "2.0.4" });
    expect(packageOf({ rule: "x", evidence: "", fix: "" })).toBeNull();
  });
  it("is the person's when the new version may work another way, or when there is none", () => {
    expect(notOurs(p)).toBeNull();
    expect(notOurs({ ...p, to: "2.0.0" })).toContain("may work differently");
    expect(notOurs({ ...p, from: "0.1.0", to: "0.2.0" })).toContain("may work differently");
    expect(notOurs({ ...p, to: "" })).toContain("no version yet");
    expect(notOurs({ ...p, name: "--global" })).not.toBeNull();
    expect(notOurs({ ...p, name: "a;rm -rf /" })).not.toBeNull();
  });
  it("is brought up in its own folder, by the project's own tool, and only the lockfile", () => {
    const own = JSON.stringify({ dependencies: { "left-pad": "1.0.0" } });
    expect(bumpCommand("package-lock.json", own, p)).toBe("npm install --package-lock-only --ignore-scripts left-pad@1.3.1");
    expect(bumpCommand("web/package-lock.json", "{}", p)).toBe("(cd 'web' && npm update left-pad --package-lock-only --ignore-scripts)");
    expect(bumpCommand("pnpm-lock.yaml", JSON.stringify({ devDependencies: { "left-pad": "1" } }), p)).toBe("pnpm add --lockfile-only --ignore-scripts --save-dev left-pad@1.3.1");
    expect(bumpCommand("yarn.lock", own, p)).toBeNull();
    expect(bumpCommand("a';rm -rf ~;'/package-lock.json", own, p)).toBeNull();
    expect(handSteps(p, "web/yarn.lock")[0]).toBe("In web: yarn add left-pad@1.3.1");
  });
  it("is done when every copy of it is up, by the lockfile and nobody's word", () => {
    expect(isUp("package-lock.json", lockOf({ "left-pad": "1.3.1" }), p)).toBe(true);
    expect(isUp("package-lock.json", lockOf({ "left-pad": "1.3.1", "a/node_modules/left-pad": "1.0.0" }), p)).toBe(false);
    expect(isUp("package-lock.json", lockOf({ other: "9.0.0" }), p)).toBe(false);
  });
  it("is changed in a requirements file where it is pinned", () => {
    const q = { eco: "pypi" as const, name: "Flask", from: "2.0.0", to: "2.3.2" };
    expect(bumpRequirement("# web\nflask==2.0.0 ; python_version > '3'\nx==1\n", q)).toBe("# web\nflask==2.3.2 ; python_version > '3'\nx==1\n");
    expect(bumpRequirement("flask>=2.0.0\n", q)).toBeNull();
    expect(bumpRequirement("flask==2.0.0 --hash=sha256:abc\n", q)).toBeNull();
  });
});

describe("a key", () => {
  const files = { "src/config.ts": config(KEY) };
  const f = keysIn(files, "src/config.ts")[0]!;
  const key = keyOf(f, files["src/config.ts"])!;
  it("is found again, and read from a setting in its place", () => {
    expect(key.value).toBe(KEY);
    const got = takeOut("src/config.ts", files["src/config.ts"], key, { taken: new Map(), onNode: true }) as { text: string; name: string };
    expect(got.name).toBe("STRIPE_KEY");
    expect(got.text).toContain('stripeKey: (process.env.STRIPE_KEY || (() => { throw new Error("STRIPE_KEY is not set"); })()),');
    expect(got.text).not.toContain(KEY);
  });
  it("is read in Python with the import it needs", () => {
    const text = `import json\n\nSTRIPE = "${KEY}"\n`;
    const k = keyOf(keysIn({ "a.py": text }, "a.py")[0]!, text)!;
    expect(takeOut("a.py", text, k, { taken: new Map(), onNode: true })).toMatchObject({ text: expect.stringMatching(/^import os\nimport json\n\nSTRIPE = os\.environ\["\w+"\]\n$/) });
  });
  it.each([
    ["in the middle of an address", `const a = "https://x/${KEY}/y";\n`],
    ["in a page the browser runs", `"use client";\nexport const k = "${KEY}";\n`],
  ])("stays the person's %s", (_what, text) => {
    const from = text.indexOf(KEY);
    expect(takeOut("a.ts", text, { value: KEY, from, to: from + KEY.length, kind: "a key" }, { taken: new Map(), onNode: true })).toHaveProperty("cannot");
  });
  it("is gone only when it is nowhere: not in pieces, not in base64, not in a file nobody touched, not another key", async () => {
    const was = files["src/config.ts"];
    /** The state, by the file as it is, the other files of the branch, one that nobody touched, and the text it was found in. */
    const seen = async (text: string | null, others: Record<string, string> = {}, old: Record<string, string> = {}, found: string | null = was) => {
      const changed = new Map([["src/config.ts", diffOf(was, text).added], ...Object.keys(others).map((p) => [p, diffOf(null, others[p]!).added] as const)]);
      const tree: Record<string, string> = { ...old, ...others, ...(text === null ? {} : { "src/config.ts": text }) };
      return (await keySeen({ ...f, path: "src/config.ts" }, { text: found, path: "src/config.ts" }, { path: "src/config.ts", text }, { texts: new Map(Object.entries(others)), changed },
        async (v) => ({ at: Object.keys(tree).find((p) => holdsKey(tree[p]!, v)) ?? null, all: true }))).state;
    };
    expect(await seen(null)).toBe("gone");
    expect(await seen(config("").replace('""', "process.env.K"))).toBe("gone");
    expect(await seen(was)).toBe("here");
    expect(await seen(was.replace(KEY, `${KEY.slice(0, 12)}" + "${KEY.slice(12)}`))).toBe("here");
    expect(await seen(was.replace(KEY, Buffer.from(KEY).toString("base64")))).toBe("here");
    expect(await seen(config(OTHER))).toBe("here");
    expect(await seen(null, { "src/k.ts": was })).toBe("here");
    // Two halves under two names, in a file that is new.
    expect(await seen(null, { "src/k.ts": `export const a = "${KEY.slice(0, 12)}";\nexport const n = 1;\nexport const b = "${KEY.slice(12)}";\n` })).toBe("here");
    // A good piece of it alone, the rest coming from who knows where. Less than that may be any word.
    expect(await seen(null, { "src/k.ts": `export const a = "${KEY.slice(8, 18)}";\n` })).toBe("here");
    expect(await seen(null, { "src/k.ts": `export const a = "${KEY.slice(0, 5)}";\n` })).toBe("gone");
    // In a file this branch never touched.
    expect(await seen(null, {}, { "docs/old.md": `the key was ${KEY}\n` })).toBe("here");
    // Nobody has the value any more: nobody can say.
    expect(await seen(null, {}, {}, null)).toBe("unknown");
  });
  it("is unknown while a file that could hold it was not read", async () => {
    const got = await keySeen({ ...f, path: "src/config.ts" }, { text: files["src/config.ts"], path: "src/config.ts" }, { path: "src/config.ts", text: null }, { texts: new Map(), changed: new Map() }, async () => ({ at: null, all: false }));
    expect(got.state).toBe("unknown");
  });
  const out = (path: string, text: string, around: Partial<Around> = {}) => { const from = text.indexOf(KEY); return takeOut(path, text, { value: KEY, from, to: from + KEY.length, kind: "a key" }, { taken: new Map(), onNode: true, ...around }); };
  it.each([
    ["a page of React", "src/pay.ts", `import { useState } from "react";\nexport const payKey = "${KEY}";\n`],
    ["a component", "src/Pay.tsx", `export const payKey = "${KEY}";\n`],
    ["a page of Vue", "src/pay.js", `import { ref } from "vue";\nexport const payKey = "${KEY}";\n`],
    ["what Vite builds", "src/pay.ts", `export const base = import.meta.env.BASE_URL;\nexport const payKey = "${KEY}";\n`],
    ["a file that goes out as it is", "public/app.js", `const payKey = "${KEY}";\n`],
    ["an enum", "src/k.ts", `import fs from "node:fs";\nexport enum Keys {\n  Pay = "${KEY}",\n}\n`],
    ["a type", "src/k.ts", `import fs from "node:fs";\nexport type Keys = { pay: "${KEY}" };\n`],
    ["a text that stays as it is", "src/k.ts", `import fs from "node:fs";\nexport const keys = { pay: "${KEY}" as const };\n`],
    ["Python where os is another thing", "k.py", `import json\nos = "linux"\nPAY = "${KEY}"\n`],
  ])("is not taken out of %s", (_what, path, text) => expect(out(path, text)).toHaveProperty("cannot"));
  it("is not taken out of a file that is not proven to run on a server, whatever stands in it", () => {
    const text = `export const payKey = "${KEY}";\n`;
    for (const x of [text, `import fs from "node:fs";\n${text}`, `const port = process.env.PORT;\n${text}`]) expect(out("src/pay.ts", x, { onNode: false })).toHaveProperty("cannot", expect.stringContaining("couldn't tell for sure"));
    expect(out("k.py", `import json\nPAY = "${KEY}"\n`, { onNode: false })).toHaveProperty("name", "PAY");
  });
  it("is read below the import in Python, wherever the import stood", () => {
    const got = out("k.py", `import json\nPAY = "${KEY}"\nimport os\n`) as { text: string };
    expect(got.text.indexOf("import os")).toBeLessThan(got.text.indexOf("os.environ"));
  });
  it("does not take a name the project has for something else", () => {
    expect(out("src/pay.ts", `export const payKey = "${KEY}";\n`, { used: new Set(["PAY_KEY"]) })).toHaveProperty("name", "PAY_KEY_2");
    expect(out("src/pay.ts", `const other = process.env.PAY_KEY;\nexport const payKey = "${KEY}";\n`)).toHaveProperty("name", "PAY_KEY_2");
    // The code said itself which one it is.
    expect(out("src/pay.ts", `export const k = process.env.PAY_KEY || "${KEY}";\n`)).toHaveProperty("name", "PAY_KEY");
  });
  it("has its name written down where people look for it, once", () => {
    expect(withNames("A=\n", ["A", "B"])).toBe("A=\nB=\n");
    expect(withNames(null, ["B"])).toBe("B=\n");
  });
});

describe("where a file runs", () => {
  const K = "src/config.ts";
  const PKG = { "package.json": JSON.stringify({ name: "a", scripts: { start: "node dist/server.js", seed: "tsx scripts/seed.ts" } }) };
  const on = (files: Record<string, string>, path = K): boolean => {
    const where = whereRuns(Object.keys(files));
    for (const [p, text] of Object.entries(files)) if (where.wants(p)) where.take(p, text);
    return where.onNode(path);
  };
  const base = { ...PKG, ...SERVER, [K]: "export const config = { port: 1 };\n" };
  it("is a server when something that listens imports it, however far off", () => {
    expect(on(base)).toBe(true);
    expect(on({ ...base, "src/server.ts": SERVER["src/server.ts"].replace("./config", "./deep"), "src/deep.ts": 'export { config } from "./config.js";\n' })).toBe(true);
    expect(on(base, "src/server.ts")).toBe(true);
    // By another name for the folder, which tsconfig.json explains.
    expect(on({ ...base, "tsconfig.json": '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["src/*"]}}}', "src/server.ts": SERVER["src/server.ts"].replace("./config", "@/config") })).toBe(true);
  });
  it("is a server for a script that package.json gives to node, and for a route of Next", () => {
    expect(on({ ...PKG, "scripts/seed.ts": "export {};\n" }, "scripts/seed.ts")).toBe(true);
    expect(on({ ...PKG, "scripts/other.ts": "export {};\n" }, "scripts/other.ts")).toBe(false);
    const next = { "package.json": '{"dependencies":{"next":"15.0.0"}}', "app/api/pay/route.ts": 'import { config } from "../../../src/config";\nexport const GET = () => new Response(String(config.port));\n', [K]: base[K] };
    expect(on(next)).toBe(true);
    expect(on({ ...next, "package.json": "{}" })).toBe(false);
  });
  it.each<[string, Record<string, string | null>]>([
    ["nothing that serves imports it", { "src/server.ts": null }],
    ["only a test starts a server with it", { "src/server.ts": null, "tests/a.test.ts": SERVER["src/server.ts"].replace("./config", "../src/config") }],
    ["there is no package.json", { "package.json": null }],
    ["a component imports it too", { "src/Pay.tsx": 'import { config } from "./config";\nexport const Pay = () => config.port;\n' }],
    ["a page imports it by a name nobody can follow", { "web/main.ts": 'import { config } from "~shared/config";\ndocument.title = String(config.port);\n' }],
    ["a page loads what imports it", { "web/index.html": '<script type="module" src="./main.js"></script>\n', "web/main.js": 'import { config } from "../src/config";\nconsole.log(config.port);\n' }],
    ["a page names it", { "public.html": '<script type="module">import { config } from "./src/config.ts";</script>\n' }],
    ["a component of Vue imports it", { "src/Pay.vue": '<script setup>\nimport { config } from "./config";\n</script>\n' }],
    ["it is a Worker's", { "wrangler.toml": 'name = "a"\n' }],
    ["a Worker of its own imports it", { "edge/wrangler.jsonc": "{}", "edge/index.ts": 'import { config } from "../src/config";\nexport default { fetch: () => new Response(String(config.port)) };\n' }],
    ["it is an extension's", { "manifest.json": '{"manifest_version":3}' }],
    ["it is Deno's", { "deno.json": "{}" }],
  ])("is not proven when %s", (_what, more) => {
    expect(on(Object.fromEntries(Object.entries({ ...base, ...more }).filter((x): x is [string, string] => x[1] !== null)))).toBe(false);
  });
  it("is not taken for a page's because a page has a file of that name", () => {
    expect(on({ ...base, "public/index.html": '<script src="config.js"></script>\n', "public/config.js": "const a = 1;\n" })).toBe(true);
  });
});

describe("packages only", () => {
  it("are brought up in one step, committed without a word, and proven by asking again", async () => {
    const files = { ...project(1), "package-lock.json": lockOf({ "left-pad": "1.0.0" }) };
    const rig = await fixRig({ files, more: [pack()] });
    npm(rig, { "left-pad": "1.3.1" });
    const { findings, pull, s } = await rig.fix();
    expect(statusOf(findings)).toBe("1:closed");
    expect(rig.seen).toEqual([]);
    expect(rig.reader.of("recheck")).toEqual([]);
    expect(rig.runner.runs.filter((x) => !x.wrapped)).toHaveLength(1);
    expect(Object.keys(rig.fake.files(rig.repo, pull!.head)).sort()).toEqual(Object.keys(files).sort());
    expect(rig.fake.headMessage(rig.repo, pull!.head)).toMatch(/^Project upkeep\n/);
    expect(pull!.draft).toBe(false);
    expect(s.verify).toMatchObject({ ran: true, ok: true });
    expect(tells(sent(rig))).toEqual([]);
  });

  it("stay open when the list says the new version has a hole too", async () => {
    const rig = await fixRig({ files: { ...project(1), "package-lock.json": lockOf({ "left-pad": "1.0.0" }) }, more: [pack()] });
    npm(rig, { "left-pad": "1.3.1" });
    rig.holes["npm:left-pad"] = { id: "GHSA-zzzz-zzzz-zzzz", summary: "x", severity: "HIGH", fixed: "9.0.0" };
    const { findings, pull } = await rig.fix();
    expect(findings[0]!.status).toBe("still_open");
    expect(findings[0]!.why).toContain("known hole");
    expect(pull!.draft).toBe(true);
  });

  it("are never called mended while the list of known holes does not answer", async () => {
    const rig = await fixRig({ files: { ...project(1), "package-lock.json": lockOf({ "left-pad": "1.0.0" }) }, more: [pack()] });
    npm(rig, { "left-pad": "1.3.1" });
    // It says there is something, and then has nothing to say about what.
    Object.defineProperty(rig.holes, "npm:left-pad", { enumerable: true, get() { throw new Error("503"); } });
    const { findings, pull } = await rig.fix();
    expect(findings[0]).toMatchObject({ status: "still_open", closure: { state: "unsure" } });
    expect(pull!.draft).toBe(true);
  });

  it.each([
    ["no computer is free", (rig: FixRig) => { rig.runner.open = false; }],
    ["the lockfile is too big to come back", (rig: FixRig) => { rig.runner.changesFor = (r) => (r.wrapped ? undefined : [{ path: "package.json", content: "{}" }]); }],
    ["the tool did nothing", (rig: FixRig) => npm(rig, { "left-pad": "1.0.0" })],
  ])("are the person's, with the command, when %s", async (_what, set) => {
    const rig = await fixRig({ files: { ...project(1), "package-lock.json": lockOf({ "left-pad": "1.0.0" }) }, more: [pack()] });
    set(rig);
    const { job, findings, pull, run } = await rig.fix();
    expect(job.state).toBe("done");
    expect(findings[0]).toMatchObject({ status: "still_open", who: "person" });
    expect(findings[0]!.steps.join(" ")).toContain("npm install left-pad@1.3.1");
    expect(pull).toBeUndefined();
    expect(run.status).toBe("checked");
  });

  it("do one while the other fails", async () => {
    const rig = await fixRig({ files: { ...project(1), "package-lock.json": lockOf({ "left-pad": "1.0.0", qs: "6.0.0" }) }, more: [pack(), pack("qs", "6.0.0", "6.0.4"), pack("big", "1.0.0", "2.0.0")] });
    npm(rig, { "left-pad": "1.3.1", qs: "6.0.0" });
    const { findings, pull } = await rig.fix();
    expect(statusOf(findings)).toBe("1:closed 2:still_open 3:still_open");
    expect(findings[2]!.why).toContain("may work differently");
    expect(pull!.draft).toBe(true);
  });
});

describe("keys only", () => {
  const files = { ...project(1), ...SERVER, "src/config.ts": config(KEY), ".env.example": "PORT=\n" };
  it("are taken out by code, shown to nobody and kept nowhere", async () => {
    const rig = await fixRig({ files, more: keysIn(files, "src/config.ts") });
    const { job, findings, pull, s } = await rig.fix();
    expect(statusOf(findings)).toBe("1:closed");
    const now = rig.fake.files(rig.repo, pull!.head);
    expect(now["src/config.ts"]).toContain("process.env.STRIPE_KEY");
    expect(now[".env.example"]).toBe("PORT=\nSTRIPE_KEY=\n");
    expect(s.report!.text).toContain("STRIPE_KEY");
    const everywhere = [sent(rig), JSON.stringify(rig.model.seen), JSON.stringify(rig.reader.calls.map((c) => c.sent)), JSON.stringify(rig.logLines), JSON.stringify(job), JSON.stringify(findings), JSON.stringify(await rig.worklog.list(job.id)), JSON.stringify(rig.told)];
    for (const x of everywhere) { expect(x).not.toContain(KEY); expect(x).not.toContain(Buffer.from(KEY).toString("base64").slice(0, 20)); }
  });

  it("keep the line ends their file has", async () => {
    const crlf = { ...files, "src/config.ts": config(KEY).replace(/\n/g, "\r\n"), ".env.example": "PORT=\r\n" };
    const rig = await fixRig({ files: crlf, more: keysIn(files, "src/config.ts") });
    const { findings, pull } = await rig.fix();
    expect(statusOf(findings)).toBe("1:closed");
    const now = rig.fake.files(rig.repo, pull!.head);
    expect(now["src/config.ts"]).toContain("process.env.STRIPE_KEY");
    for (const p of ["src/config.ts", ".env.example"]) expect(now[p]!.match(/\r?\n/g)!.every((e) => e === "\r\n"), p).toBe(true);
  });

  it("keep them in a requirements file too", async () => {
    const own = { ...files, "requirements.txt": "# web\r\nflask==2.0.0\r\nx==1\r\n" };
    const rig = await fixRig({ files: own, more: [pack("flask", "2.0.0", "2.0.9", "requirements.txt", "pypi")] });
    const { pull } = await rig.fix();
    expect(rig.fake.files(rig.repo, pull!.head)["requirements.txt"]).toBe("# web\r\nflask==2.0.9\r\nx==1\r\n");
  });

  it("leave the list of settings alone when it cannot be read, or holds a key itself, and wait for nobody", async () => {
    const own = { ...files, ".env.example": `PORT=\nOTHER=${OTHER}\n` };
    const rig = await fixRig({ files: own, more: keysIn(files, "src/config.ts") });
    const { job, findings, pull } = await rig.fix();
    expect([job.state, statusOf(findings)]).toEqual(["done", "1:closed"]);
    expect(rig.fake.files(rig.repo, pull!.head)[".env.example"]).toBe(own[".env.example"]);

    const blind = await fixRig({ files, more: keysIn(files, "src/config.ts") });
    const read = blind.d.github.readFile.bind(blind.d.github);
    blind.d.github.readFile = (async (repo: never, sha: never, path: string, ...rest: never[]) => { if (path === ".env.example") throw new ConnectorError("too_large" as never, "too large"); return read(repo, sha, path, ...rest); }) as typeof blind.d.github.readFile;
    const got = await blind.fix();
    expect([got.job.state, statusOf(got.findings)]).toEqual(["done", "1:closed"]);
    expect(blind.fake.files(blind.repo, got.pull!.head)[".env.example"]).toBe("PORT=\n");
  });

  it.each<[string, Record<string, string>, string]>([
    ["a plain page", { "index.html": '<script src="js/api.js"></script>\n', "js/api.js": `const API_KEY = "${KEY}";\nexport const pay = (id) => fetch("https://api.pay.dev/" + id, { headers: { authorization: API_KEY } });\n` }, "js/api.js"],
    ["a Worker's helper", { "wrangler.toml": 'main = "src/index.js"\n', "package.json": "{}", "src/index.js": 'import { pay } from "./pay.js";\nexport default { async fetch() { return pay(1); } };\n', "src/pay.js": `const API_KEY = "${KEY}";\nexport const pay = (id) => fetch("https://api.pay.dev/" + id, { headers: { authorization: API_KEY } });\n` }, "src/pay.js"],
    ["an extension", { "manifest.json": '{"manifest_version":3}', "bg.js": `const API_KEY = "${KEY}";\nchrome.runtime.onMessage.addListener((m) => fetch("https://api.pay.dev/" + m, { headers: { authorization: API_KEY } }));\n` }, "bg.js"],
  ])("of %s are the person's, and nothing is written there", async (_what, own, path) => {
    const rig = await fixRig({ files: own, more: keysIn(own, path) });
    const { findings, pull, s } = await rig.fix();
    expect(findings[0]).toMatchObject({ status: "still_open", who: "person" });
    expect(findings[0]!.steps.length).toBeGreaterThan(0);
    expect([pull, s.commits]).toEqual([undefined, []]);
  });

  it("two in one file go together, and one alone waits for the other", async () => {
    const two = { ...files, "src/config.ts": config(KEY).replace("port: 3000", `gitToken: "${OTHER}"`) };
    const both = await fixRig({ files: two, more: keysIn(two, "src/config.ts") });
    expect(statusOf((await both.fix()).findings)).toBe("1:closed 2:closed");
    const one = await fixRig({ files: two, more: keysIn(two, "src/config.ts") });
    const { findings, pull } = await one.fix([1]);
    expect(findings.map((f) => f.status)).toEqual(["still_open", "open"]);
    expect(findings[0]!.why).toContain("another key in this file");
    expect(pull).toBeUndefined();
  });

  it("make the rest of their file wait, when the key cannot be taken out", async () => {
    const hard = { ...project(2), [handler(1)]: `const at = "https://x/${KEY}/y";\n${project(1)[handler(1)]}` };
    const rig = await fixRig({ files: hard, more: [...keysIn(hard, handler(1)), unowned(hard, 1), unowned(hard, 2)] });
    rig.scripts.set("lead", [guard(2), done()]);
    const { findings, pull } = await rig.fix();
    expect(findings.map((f) => f.status)).toEqual(["still_open", "still_open", "closed"]);
    expect(findings[1]!.why).toContain("still holds a key");
    expect(pull!.draft).toBe(true);
    expect(JSON.stringify(rig.model.seen)).not.toContain(KEY);
  });
});

describe("a server that dies in the middle", () => {
  it("does not commit twice, forgets no commit, and finishes", async () => {
    const files = { ...project(1), "package-lock.json": lockOf({ "left-pad": "1.0.0" }), ...SERVER, "src/config.ts": config(KEY) };
    for (const at of [1, 2]) {
      const rig = await fixRig({ files, more: [pack(), ...keysIn(files, "src/config.ts"), unowned(files, 1)] });
      npm(rig, { "left-pad": "1.3.1" });
      rig.scripts.set("lead", [guard(1), done()]);
      const { job, branch } = await rig.start(undefined, { enqueue: false });
      let n = 0;
      rig.fake.beforeRefUpdate = (_repo, b) => { if (b === branch && (n += 1) === at) rig.orch.crash(); };
      await rig.orch.enqueue(job.id);
      await rig.orch.idle();
      rig.fake.clock.t += 10 * 60_000;
      expect((await rig.jobNow(job.id)).state).not.toBe("done");
      const two = rig.orchestrator({ instanceId: "two" });
      expect((await rig.finish(job.id, two, 400)).state).toBe("done");
      const findings = await rig.findings(rig.runId);
      expect(statusOf(findings), `died at commit ${at}`).toBe("1:closed 2:closed 3:closed");
      const s = await rig.stateNow(job.id);
      expect(n).toBe(3);
      expect(s.commits).toHaveLength(3);
      expect(s.commits.at(-1)).toBe(rig.fake.head(rig.repo, branch));
    }
  });
});

describe("what is not for code", () => {
  it("ends with nothing to do, without a pull request, when all of it is the person's", async () => {
    const files = project(1);
    const rig = await fixRig({ files, more: [pack("big", "1.0.0", "2.0.0"), { ...unowned(files, 1), who: "person", steps: ["Turn it on at the host."] }] });
    const { job, findings, pull, run, s } = await rig.fix();
    expect(job.state).toBe("done");
    expect(statusOf(findings)).toBe("1:still_open 2:still_open");
    expect(pull).toBeUndefined();
    expect(run).toMatchObject({ status: "checked", fixRound: 1 });
    expect(s.report!.text).toContain("Still open: 1");
    expect(rig.seen).toEqual([]);
  });
});
