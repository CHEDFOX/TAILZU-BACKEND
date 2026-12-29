/**
 * Keys in the older versions of a repo (src/code/safety/sweep/history.ts), against the fake GitHub of tests/github-fake.ts.
 *
 * Held here: a key that was put in or taken out is found at the newest commit that has it; one that still stands in the code is not said twice; an old key beside
 * a newer one in the same file is; no two keys share a row, over pages too, and asking for a page again finds nothing new; it stops at GitHub's floor and
 * after 300 commits and says so; what GitHub would not show whole is said; and no part of a key is in anything that comes back.
 *
 * Every key is put together when the test runs. Nothing reaches the network.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.STT_PROVIDER = "groq";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { appKeys, FakeGithub } = await import("./github-fake.js");
const { made } = await import("./fixtures/safety/corpus.js");
const { GithubApp } = await import("../src/code/github.js");
const { ConnectorError } = await import("../src/connectors/state.js");
const { kindOf } = await import("../src/code/safety/ledger.js");
const { sweepHistory } = await import("../src/code/safety/sweep/history.js");
const { sweepFile } = await import("../src/code/safety/sweep/index.js");
const { buildResolver } = await import("../src/code/project/graph.js");
type SafetyFinding = import("../src/code/safety/types.js").SafetyFinding;
type NewFinding = import("../src/code/safety/types.js").NewFinding;

const KEYS = appKeys();
const aws = (): string => ["AK", "IA", made(16, "ABCDEFGHJKLMNPQRSTUVWXYZ234567")].join("");
const live = (): string => ["sk", "live", made(32)].join("_");
const line = (name: string, v: string): string => `export const ${name} = "${v}";\n`;

type Change = Record<string, string | null>;
/** A repo made of these commits, oldest first. */
function rig(...commits: Change[]) {
  const fake = new FakeGithub(KEYS);
  fake.addInstall(101, "alice");
  const repo = fake.addRepo(101, "alice/app", { files: { "README.md": "# app\n" }, private: true });
  for (const [i, c] of commits.entries()) fake.push(repo, "main", c, `change ${i}`);
  const github = new GithubApp(
    { appId: "1", slug: "tailzu-test", clientId: fake.appClientId, clientSecret: fake.clientSecret, privateKey: KEYS.privateKeyPem },
    { fetchFn: fake.fetchFn, now: () => fake.clock.t },
  );
  const rd = () => ({ github, repo: { installationId: 101, repoId: repo.id, fullName: repo.fullName, defaultBranch: "main" }, sha: fake.head(repo, "main")!, signal: new AbortController().signal });
  /** What the rules say of the files of today. */
  const today = (texts: Record<string, string>): SafetyFinding[] => fake.entriesOf(repo, fake.head(repo, "main")!).filter((e) => e.type === "blob" && texts[e.path] !== undefined)
    .flatMap((e) => kept(sweepFile({ path: e.path, kind: kindOf(e), blobSha: e.sha }, texts[e.path]!, { resolver: buildResolver([], {}) }).found));
  const page = (n = 1, now: readonly SafetyFinding[] = []) => sweepHistory(rd(), github, "main", n, now);
  return { fake, repo, github, page, today };
}
let no = 0;
const kept = (list: readonly NewFinding[]): SafetyFinding[] => list.map((f) => ({ ...f, runId: "r", no: ++no, also: f.also ?? [], status: "open", why: "", closure: null }));
const at = (list: readonly NewFinding[]): string[] => list.map((f) => `${f.path} ${f.rule}`);

/** No piece of eight characters of any of these is in what came back. */
function silent(out: unknown, keys: readonly string[]): void {
  const said = JSON.stringify(out);
  for (const [n, k] of keys.entries()) for (let i = 0; i + 8 <= k.length; i++) if (said.includes(k.slice(i, i + 8))) throw new Error(`a part of key ${n} came back`);
}

describe("a key in an older version", () => {
  it("is found where it was taken out, with its kind, its file, its commit and what a person has to do", async () => {
    const key = live();
    const r = rig({ "src/pay.ts": line("a", key) }, { "src/pay.ts": line("a", "none") }, { "src/b.ts": "export const b = 1;\n" });
    const out = await r.page();
    expect(out.found).toHaveLength(1);
    const f = out.found[0]!;
    expect(f).toMatchObject({ cls: "secret.history", path: "src/pay.ts", line: 0, blobSha: "", spanHash: "", severity: "now", who: "person", by: "rule" });
    expect(f.evidence).toMatch(/^Commit [0-9a-f]{7} took it out\./);
    expect(f.steps.length).toBeGreaterThan(2);
    expect(out).toMatchObject({ next: null, seen: 4 });
    expect(out.gap).toBeUndefined();
    silent(out, [key]);
  });

  it("is not said when the same key still stands in the code, wherever it stands now", async () => {
    const key = aws();
    const r = rig({ "src/old.ts": line("id", key) }, { "src/old.ts": null, "src/new.ts": `const settings = { id: "${key}" };\n` });
    expect((await r.page(1, r.today({ "src/new.ts": `const settings = { id: "${key}" };\n` }))).found).toEqual([]);
  });

  it("is kept beside a newer one in the same file", async () => {
    const [old, now] = [aws(), aws()];
    const r = rig({ "src/a.ts": line("id", old) }, { "src/a.ts": line("id", now) });
    const out = await r.page(1, r.today({ "src/a.ts": line("id", now) }));
    expect(at(out.found)).toHaveLength(1);
    expect(out.found[0]!.evidence).toContain("took it out");
    silent(out, [old, now]);
  });

  it("is a row of its own for each different key, and one row for one key in many commits", async () => {
    const [a, b, c] = [aws(), aws(), aws()];
    const r = rig({ "src/a.ts": line("id", a) }, { "src/a.ts": line("id", b) }, { "src/a.ts": line("id", c) }, { "src/a.ts": "" }, { "src/z.ts": line("id", a) }, { "src/z.ts": "" });
    const out = await r.page();
    expect(out.found).toHaveLength(3);
    expect(new Set(out.found.map((f) => f.fp)).size).toBe(3);
    silent(out, [a, b, c]);
  });

  it("is not found again by a later page or by the same one, and a new one gets a row that is free", async () => {
    const [a, b] = [aws(), aws()];
    const filler = Array.from({ length: 41 }, (_, i): Change => ({ "src/n.ts": `export const n = ${i};\n` }));
    const r = rig({ "src/a.ts": line("id", b) }, { "src/a.ts": line("id", a) }, ...filler, { "src/a.ts": "" });
    const first = await r.page(1);
    expect(first).toMatchObject({ next: 2, seen: 40 });
    expect(first.found).toHaveLength(1);
    const now = kept(first.found);
    expect((await r.page(1, now)).found).toEqual([]);
    const second = await r.page(2, now);
    expect(second.next).toBeNull();
    expect(second.found).toHaveLength(1);
    expect(second.found[0]!.fp).not.toBe(first.found[0]!.fp);
    silent([first, second], [a, b]);
  });

  it("in a file made for keys is said by its kind, and a file with values no rule can name is said once", async () => {
    const key = aws();
    const r = rig({ ".env": `AWS_ID=${key}\nPORT=3000\n`, "api/.env": "SHOP=blue-door\nCOLOUR=red\n" }, { ".env": null, "api/.env": null });
    const out = await r.page();
    expect(out.found.map((f) => f.path).sort()).toEqual([".env", "api/.env"]);
    expect(out.found.find((f) => f.path === "api/.env")!.rule).toBe("file");
    expect((await r.page(1, kept(out.found))).found).toEqual([]);
    expect(JSON.stringify(out)).not.toContain("blue-door");
    silent(out, [key]);
  });

  it("over several lines is one key", async () => {
    const body = Array.from({ length: 6 }, () => made(64)).join("\n");
    const pem = `-----BEGIN ${"PRIVATE"} KEY-----\n${body}\n-----END ${"PRIVATE"} KEY-----\n`;
    const r = rig({ "ops/key.txt": pem }, { "ops/key.txt": "gone\n" });
    const out = await r.page();
    expect(out.found).toHaveLength(1);
    silent(out, body.split("\n"));
  });

  it("anywhere in what a commit says of itself is found, and is no file's", async () => {
    const key = aws();
    for (const said of [`use ${key} for the shop`, `Move the shop\n\n${"It is a long story. ".repeat(500)}\nThe key is ${key}\n`]) {
      const r = rig({ "src/a.ts": "1\n" });
      r.fake.push(r.repo, "main", { "src/a.ts": "2\n" }, said);
      const out = await r.page();
      expect(out.found).toHaveLength(1);
      expect(out.found[0]).toMatchObject({ cls: "secret.history", path: "(a commit's message)", who: "person" });
      expect(out.found[0]!.evidence).toContain("says it");
      silent(out, [key]);
      expect((await r.page(1, kept(out.found))).found).toEqual([]);
    }
  });

  it("only near a line that changed is not laid at that commit's door", async () => {
    const key = aws();
    const text = `${line("id", key)}export const n = 1;\n`;
    const r = rig({ "src/a.ts": text }, { "src/a.ts": text.replace("= 1", "= 2") }, { "src/a.ts": "" });
    const out = await r.page();
    expect(out.found).toHaveLength(1);
    expect(out.found[0]!.evidence).toContain("took it out");
  });
});

describe("where it stops, it says so", () => {
  it("stops at GitHub's floor", async () => {
    const r = rig(...Array.from({ length: 30 }, (_, i): Change => ({ "src/n.ts": `export const n = ${i};\n` })));
    r.fake.callsLeft = 510;
    const out = await r.page();
    expect(out).toMatchObject({ next: null, gap: "history_rate" });
    expect(out.seen).toBeLessThan(20);
    expect(r.fake.callsLeft).toBeGreaterThan(490);
  });

  it("looks at the newest 300 and says that there are older ones", async () => {
    const r = rig(...Array.from({ length: 310 }, (_, i): Change => ({ "n.txt": `${i}\n` })));
    let page: number | null = 1, seen = 0;
    const gaps: string[] = [];
    while (page !== null) { const out: Awaited<ReturnType<typeof r.page>> = await r.page(page); seen += out.seen; if (out.gap) gaps.push(out.gap); page = out.next; }
    expect({ seen, gaps }).toEqual({ seen: 300, gaps: ["history_old"] });
  }, 60_000);

  it("says nothing of older ones when there are exactly 300", async () => {
    const r = rig(...Array.from({ length: 299 }, (_, i): Change => ({ "n.txt": `${i}\n` })));
    const out = await r.page(8);
    expect(out).toEqual({ found: [], next: null, seen: 20 });
  }, 60_000);

  it("says when GitHub would not show a change whole, or not at all", async () => {
    const r = rig({ "src/big.ts": `${"// a long line of words\n".repeat(20)}` });
    r.fake.patchMax = 200;
    expect((await r.page()).gap).toBe("history_cut");
    const s = rig({ "src/a.ts": "1\n" });
    vi.spyOn(s.github, "commitPatches").mockRejectedValue(new ConnectorError("failed", "GitHub ran into a problem."));
    expect(await s.page()).toMatchObject({ gap: "history_cut", next: null });
  });

  it("lets the run hear that the sign-in is gone, and stops when it is stopped", async () => {
    const r = rig({ "src/a.ts": "1\n" });
    vi.spyOn(r.github, "commitPatches").mockRejectedValue(new ConnectorError("github_auth", "GitHub turned down X0 Bot's access."));
    await expect(r.page()).rejects.toMatchObject({ code: "github_auth" });
    const s = rig({ "src/a.ts": "1\n" });
    const stop = new AbortController();
    stop.abort();
    await expect(sweepHistory({ github: s.github, repo: { installationId: 101, repoId: s.repo.id, fullName: s.repo.fullName, defaultBranch: "main" }, sha: s.fake.head(s.repo, "main")!, signal: stop.signal }, s.github, "main", 1, [])).rejects.toThrow();
  });
});
