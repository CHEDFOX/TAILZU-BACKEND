/**
 * How /safety reads one commit (src/code/safety/read.ts), against a fake GitHub that serves its archive the way `git archive` makes it (tests/github-fake.ts).
 *
 * Held here: the archive is not trusted (a file it left out, or changed, is read by its id); a link, a big file, a file of another store and a binary are said
 * and not guessed; both ways of reading give the same texts; one file is in memory at a time; reading by id stops at GitHub's floor; an archive that
 * cannot be read falls back; a NUL on the first line and a file in UTF-16 hide nothing; and what GitHub says of who may see the repo.
 *
 * Nothing reaches the network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.STT_PROVIDER = "groq";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { appKeys, FakeGithub } = await import("./github-fake.js");
const { GithubApp } = await import("../src/code/github.js");
const { ConnectorError } = await import("../src/connectors/state.js");
const { kindOf } = await import("../src/code/safety/ledger.js");
const { cachedTexts, decodeSource, eachFile, isLfsPointer, keptBytesForTests, publicNow, readTexts } = await import("../src/code/safety/read.js");
const { RATE_FLOOR } = await import("../src/code/project/types.js");
type Reader = import("../src/code/safety/read.js").RepoReader;
type Wanted = import("../src/code/safety/read.js").Wanted;

const KEYS = appKeys();
const LFS = `version https://git-lfs.github.com/spec/v1\noid sha256:${"a".repeat(64)}\nsize 12345\n`;

/** A repo with these files, and a reader of its newest commit. */
function rig(files: Record<string, string>, o: { private?: boolean } = {}) {
  const fake = new FakeGithub(KEYS);
  fake.addInstall(101, "alice");
  const repo = fake.addRepo(101, "alice/app", { files, private: o.private ?? true });
  const github = new GithubApp(
    { appId: "1", slug: "tailzu-test", clientId: fake.appClientId, clientSecret: fake.clientSecret, privateKey: KEYS.privateKeyPem },
    { fetchFn: fake.fetchFn, now: () => fake.clock.t },
  );
  const ref = { installationId: 101, repoId: repo.id, fullName: repo.fullName, defaultBranch: "main" };
  const reader = (signal = new AbortController().signal): Reader => ({ github, repo: ref, sha: fake.head(repo, "main")!, signal });
  const wanted = (pick: (path: string) => boolean = () => true): Wanted[] => fake.entriesOf(repo, fake.head(repo, "main")!).filter((e) => e.type === "blob" && pick(e.path)).map((e) => ({ path: e.path, blobSha: e.sha, size: e.size }));
  const byPath = (list = wanted()): Map<string, Wanted> => new Map(list.map((w) => [w.path, w]));
  const blobCalls = (): number => fake.count("GET", /\/git\/blobs\//);
  const archives = (): number => fake.calls.filter((c) => c.url.hostname === "codeload.github.com").length;
  return { fake, repo, github, reader, wanted, byPath, blobCalls, archives };
}
const many = (n: number, from: Record<string, string> = {}): Record<string, string> => ({ ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/m${i}/f${i}.ts`, `export const v${i} = ${i};\n`])), ...from });

beforeEach(async () => { vi.useRealTimers(); });

describe("the whole commit, one file at a time", () => {
  it("gives every file once from one archive, asking for nothing by id", async () => {
    const r = rig(many(60, { "README.md": "# hello\r\nthere\r\n" }));
    const got = new Map<string, string | null>();
    const out = await eachFile(r.reader(), r.byPath(), async (path, text) => { expect(got.has(path)).toBe(false); got.set(path, text); return true; });
    expect(out).toEqual({ whole: true, seen: 61 });
    expect(got.get("README.md")).toBe("# hello\nthere\n");
    expect(got.get("src/m7/f7.ts")).toBe("export const v7 = 7;\n");
    expect([r.archives(), r.blobCalls()]).toEqual([1, 0]);
  });

  it("reads by its id a file the archive left out, and one it changed", async () => {
    const r = rig({
      ".gitattributes": "secret/** export-ignore\nsrc/version.ts export-subst\n",
      "secret/door.ts": "export const open = eval(input);\n", "src/version.ts": "export const v = \"$Format:%H$\";\n", "src/a.ts": "export const a = 1;\n",
    });
    const got = new Map<string, string | null>();
    expect(await eachFile(r.reader(), r.byPath(), async (p, t) => { got.set(p, t); return true; })).toEqual({ whole: true, seen: 4 });
    expect(got.get("secret/door.ts")).toBe("export const open = eval(input);\n");
    expect(got.get("src/version.ts")).toBe("export const v = \"$Format:%H$\";\n");
    expect(r.blobCalls()).toBe(2);
  });

  it("gives the same texts as reading each by its id, and the same as the archive read for many", async () => {
    const files = many(45, { ".gitattributes": "docs/* export-ignore\n", "docs/x.md": "words\n", "db/a.sql": "select 1;\r\n", ".env.example": "KEY=value-of-it\n" });
    const r = rig(files);
    const one = new Map<string, string>();
    await eachFile(r.reader(), r.byPath(), async (p, t) => { if (t !== null) one.set(p, t); return true; });
    const all = await readTexts(r.reader(), r.wanted());
    const some = new Map<string, string>();
    const list = r.wanted();
    for (let i = 0; i < list.length; i += 30) for (const [p, t] of (await readTexts(r.reader(), list.slice(i, i + 30))).texts) some.set(p, t);
    const sorted = (m: Map<string, string>): Array<[string, string]> => [...m].sort(([a], [b]) => (a < b ? -1 : 1));
    expect(sorted(all.texts)).toEqual(sorted(one));
    expect(sorted(some)).toEqual(sorted(one));
    expect(one.size).toBe(49);
    // The rules read what stands in an example file; the brain's own reader keeps only the names.
    expect(one.get(".env.example")).toBe("KEY=value-of-it\n");
  });

  it("says why a file has no text", async () => {
    const r = rig({ "a.ts": "ok();\n", "big/model.bin.txt": LFS, "data.weird": "one\u0000two" });
    r.fake.addOdd(r.repo, "main", "src/link.ts", "link", "../elsewhere/real.ts");
    r.fake.addOdd(r.repo, "main", "libs/other", "submodule", "1".repeat(40));
    const why: Record<string, string | undefined> = {};
    const on = async (p: string, t: string | null, s: { why?: string }): Promise<boolean> => { if (t === null) why[p] = s.why; return true; };
    await eachFile(r.reader(), r.byPath(), on);
    expect(why).toEqual({ "big/model.bin.txt": "lfs", "data.weird": "binary", "src/link.ts": "link" });
    const byId = await readTexts(r.reader(), r.wanted());
    expect(Object.fromEntries(byId.missing)).toEqual(why);
    expect([...byId.texts.keys()]).toEqual(["a.ts"]);
    const gone = await readTexts(r.reader(), [{ path: "gone.ts", blobSha: "f".repeat(40), size: 3 }, { path: "huge.json", blobSha: "e".repeat(40), size: 50_000_000 }]);
    expect(Object.fromEntries(gone.missing)).toEqual({ "gone.ts": "missing", "huge.json": "too_big" });
  });

  it("stops when it is told to, and when the run is stopped", async () => {
    const r = rig(many(50));
    let n = 0;
    expect(await eachFile(r.reader(), r.byPath(), async () => ++n < 5)).toEqual({ whole: false, seen: 5 });
    const stop = new AbortController();
    await expect(eachFile(r.reader(stop.signal), r.byPath(), async () => { stop.abort(new Error("stopped")); return true; })).rejects.toThrow("stopped");
  });

  it("lets an error of the caller through and does not take it for a broken archive", async () => {
    const r = rig(many(50));
    await expect(eachFile(r.reader(), r.byPath(), async () => { throw new Error("the store is down"); })).rejects.toThrow("the store is down");
    expect(r.blobCalls()).toBe(0);
  });

  it("holds one file in memory at a time", async () => {
    // Two hundred files of 100 KB that do not pack: 20 MB. When the first is handed over, most of it must not have been asked for yet.
    const noise = (i: number): string => Array.from({ length: 2_000 }, (_, k) => ((i * 7919 + k * 104729) ** 2 % 2_147_483_647).toString(36).padStart(50, String(k))).join("\n");
    const r = rig(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`src/f${i}.ts`, noise(i)])));
    let pulled = 0, total = 0;
    const real = r.github.downloadTarball.bind(r.github);
    r.github.downloadTarball = async (repo, sha) => {
      const all = Buffer.from(await (await real(repo, sha)).arrayBuffer());
      total = all.length;
      return new Response(new ReadableStream<Uint8Array>({ pull(c) { if (pulled >= all.length) { c.close(); return; } c.enqueue(new Uint8Array(all.subarray(pulled, pulled + 16_384))); pulled += 16_384; } }), { status: 200 });
    };
    let open = 0, most = 0, first = 0;
    const out = await eachFile(r.reader(), r.byPath(), async () => {
      open += 1; most = Math.max(most, open);
      if (!first) { await new Promise((f) => setTimeout(f, 30)); first = pulled; }
      await Promise.resolve();
      open -= 1;
      return true;
    });
    expect(out).toEqual({ whole: true, seen: 200 });
    expect(most).toBe(1);
    expect(first).toBeLessThan(total / 3);
  });
});

describe("when the archive cannot be had", () => {
  it("reads everything by its id", async () => {
    const r = rig(many(50));
    r.fake.brokenArchive = true;
    const got = await readTexts(r.reader(), r.wanted());
    expect([got.texts.size, got.missing.size, r.blobCalls()]).toEqual([50, 0, 50]);
    let n = 0;
    expect(await eachFile(r.reader(), r.byPath(), async (_p, t) => { if (t) n++; return true; })).toEqual({ whole: true, seen: 50 });
    expect(n).toBe(50);
  });

  it("stops at the calls GitHub has to have left, and says what is unread", async () => {
    const r = rig(many(60));
    r.fake.brokenArchive = true;
    r.fake.callsLeft = RATE_FLOOR + 10;
    const missing: string[] = [];
    let read = 0;
    const out = await eachFile(r.reader(), r.byPath(), async (p, t, s) => { if (t === null) { expect(s.why).toBe("missing"); missing.push(p); } else read++; return true; });
    expect(out).toEqual({ whole: true, seen: 60 });
    expect([read, missing.length, r.blobCalls()]).toEqual([10, 50, 10]);
  });

  it("hears a dead sign-in and does not take it for a missing file", async () => {
    const r = rig(many(3));
    const list = r.wanted();
    r.github.blobRead = async () => { throw new ConnectorError("github_auth", "Sign in again."); };
    await expect(readTexts(r.reader(), list)).rejects.toMatchObject({ code: "github_auth" });
    r.github.downloadTarball = async () => { throw new ConnectorError("needs_signin", "Sign in again."); };
    await expect(eachFile(r.reader(), r.byPath(), async () => true)).rejects.toMatchObject({ code: "needs_signin" });
    r.github.blobRead = async () => { throw new ConnectorError("not_found", "Gone."); };
    expect((await readTexts(r.reader(), list)).missing.size).toBe(3);
  });
});

describe("bytes as text", () => {
  const u16 = (t: string, be = false): Buffer => { const b = Buffer.from(t, "utf16le"); return be ? b.swap16() : b; };

  it("reads a program with a NUL on its first line, and says there was one", () => {
    expect(decodeSource("src/a.ts", Buffer.from("// \u0000\neval(input);\n"))).toEqual({ text: "// \neval(input);\n", odd: true });
    expect(decodeSource("Dockerfile", Buffer.from("FROM x\u0000\nUSER root\n"))).toEqual({ text: "FROM x\nUSER root\n", odd: true });
    expect(decodeSource("a.bin", Buffer.from("x\u0000y"))).toBeNull();
    expect(decodeSource("logo.png", Buffer.from("x\u0000y"))).toBeNull();
  });

  it("reads UTF-16, with its mark or without", () => {
    const sql = "create table t (id int);\r\ngrant all on t to public;\r\n";
    const want = { text: sql.replace(/\r/g, ""), odd: false };
    expect(decodeSource("db/a.sql", Buffer.concat([Buffer.from([0xff, 0xfe]), u16(sql)]))).toEqual(want);
    expect(decodeSource("db/a.sql", Buffer.concat([Buffer.from([0xfe, 0xff]), u16(sql, true)]))).toEqual(want);
    expect(decodeSource("db/a.sql", u16(sql))).toEqual(want);
    expect(decodeSource("db/a.sql", u16(sql, true))).toEqual(want);
    expect(decodeSource("db/a.sql", Buffer.from(`\ufeff${sql}`))).toEqual(want);
  });

  it("reads a program with a NUL in it whatever its name says, as long as it does not say picture or film", () => {
    const run = "#!/usr/bin/env node\nconst a = 1;\u0000\n";
    for (const path of ["bin/server", "tools/run.xyz"]) expect(decodeSource(path, Buffer.from(run)), path).toEqual({ text: run.replace("\u0000", ""), odd: true });
    expect(decodeSource("web/pay.phtml", Buffer.from("<?php echo $_GET['a'];\u0000\n"))).toEqual({ text: "<?php echo $_GET['a'];\n", odd: true });
    expect(decodeSource("logo.png", Buffer.from(run))).toBeNull();
  });

  it("takes the mark of UTF-16 for one only when the text is", () => {
    const php = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<?php eval($_GET['a']); ?>\n")]);
    expect(decodeSource("web/a.php", php)!.text).toContain("<?php eval($_GET['a']); ?>");
  });

  it("does not take a film called .ts for a program", () => {
    expect(decodeSource("clip.ts", Buffer.from(Array.from({ length: 4_000 }, (_, i) => (i * 73 + (i >> 3)) & 0xff)))).toBeNull();
  });

  it("does so when it reads from GitHub too", async () => {
    const r = rig({ "a.ts": "ok();\n" });
    r.fake.pushBytes(r.repo, "main", "db/wide.sql", Buffer.concat([Buffer.from([0xff, 0xfe]), u16("select 1;\n")]));
    r.fake.pushBytes(r.repo, "main", "src/nul.ts", Buffer.from("a\u0000();\neval(x);\n"));
    const odd: string[] = [];
    const got = new Map<string, string | null>();
    await eachFile(r.reader(), r.byPath(), async (p, t, s) => { got.set(p, t); if (s.odd) odd.push(p); return true; });
    expect([got.get("db/wide.sql"), got.get("src/nul.ts"), odd]).toEqual(["select 1;\n", "a();\neval(x);\n", ["src/nul.ts"]]);
  });

  it("knows a pointer to a file kept elsewhere", () => {
    expect(isLfsPointer(LFS)).toBe(true);
    expect(isLfsPointer("version https://example.test\n")).toBe(false);
  });
});

describe("what a file is", () => {
  it("only settings are a pipeline: a program beside them is a program", () => {
    const kind = (path: string) => kindOf({ path, type: "blob" });
    expect([".circleci/config.yml", ".github/workflows/ci.yml", ".buildkite/pipeline.yml", "Jenkinsfile", "Jenkinsfile.release"].map(kind)).toEqual(Array(5).fill("ci"));
    expect([".circleci/server.ts", ".circleci/deploy.py", ".buildkite/hook.js"].map(kind)).toEqual(Array(3).fill("source"));
  });
});

describe("texts kept for a moment", () => {
  it("asks once for a file of a commit, and again for another commit", async () => {
    const r = rig(many(6));
    const want = r.wanted();
    expect((await cachedTexts(r.reader(), want)).texts.size).toBe(6);
    expect((await cachedTexts(r.reader(), want.slice(0, 3))).texts.size).toBe(3);
    expect(r.blobCalls()).toBe(6);
    r.fake.push(r.repo, "main", { "src/m0/f0.ts": "changed();\n" });
    expect((await cachedTexts(r.reader(), r.wanted((p) => p === "src/m0/f0.ts"))).texts.get("src/m0/f0.ts")).toBe("changed();\n");
    expect(r.blobCalls()).toBe(7);
  });

  it("never keeps more than 24 MB", async () => {
    const r = rig(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`src/big${i}.ts`, `${i} ${"x".repeat(1_500_000)}`])));
    for (const w of r.wanted()) await cachedTexts(r.reader(), [w]);
    expect(keptBytesForTests()).toBeLessThanOrEqual(24 * 1024 * 1024);
    expect(keptBytesForTests()).toBeGreaterThan(18 * 1024 * 1024);
  });
});

describe("who may see the repo", () => {
  it("asks GitHub each time, and takes no answer as public", async () => {
    const r = rig({ "a.ts": "1" });
    expect(await publicNow(r.reader())).toBe(false);
    r.repo.private = false;
    expect(await publicNow(r.reader())).toBe(true);
    r.repo.private = true;
    r.fake.failWith = { prefix: "/repos/", status: 500 };
    expect(await r.github.privateNow(r.reader().repo)).toBeNull();
    expect(await publicNow(r.reader())).toBe(true);
  });
});

describe("what was added to the GitHub client", () => {
  it("pages through commits, and asks for the first page as it always did", async () => {
    const r = rig({ "a.ts": "0\n" });
    const shas = [r.fake.head(r.repo, "main")!, ...Array.from({ length: 24 }, (_, i) => r.fake.push(r.repo, "main", { "a.ts": `${i + 1}\n` }, `change ${i + 1}`))].reverse();
    const at = async (page?: number): Promise<string[]> => (await r.github.recentCommits(r.reader().repo, "main", 10, page)).map((c) => c.sha);
    expect(await at()).toEqual(shas.slice(0, 10));
    expect(r.fake.calls.at(-1)!.url.search).toBe("?sha=main&per_page=10");
    expect([await at(2), await at(3), await at(4)]).toEqual([shas.slice(10, 20), shas.slice(20), []]);
  });

  it("gives a commit's patches and counts what came without one", async () => {
    const r = rig({ "a.ts": "one\ntwo\nthree\n", "gone.ts": "bye\n" });
    r.fake.callsLeft = 900;
    const c1 = r.fake.push(r.repo, "main", { "a.ts": "one\n2\nthree\n", "new.ts": "hello\n" }, "one\n\nand more");
    expect(await r.github.commitPatches(r.reader().repo, c1)).toEqual({ message: "one\n\nand more", files: [{ path: "a.ts", patch: "@@ -1,2 +1,2 @@\n one\n-two\n+2" }, { path: "new.ts", patch: "@@ -1,0 +1,1 @@\n+hello" }], cut: 0, rateRemaining: 899 });
    r.fake.patchMax = 100;
    const c2 = r.fake.push(r.repo, "main", { "big.sql": "x".repeat(500), "pic.png": "not looked at".repeat(20) }, "two");
    expect(await r.github.commitPatches(r.reader().repo, c2)).toEqual({ message: "two", files: [], cut: 1, rateRemaining: 898 });
    await expect(r.github.commitPatches(r.reader().repo, "main")).rejects.toMatchObject({ code: "bad_request" });
  });
});
