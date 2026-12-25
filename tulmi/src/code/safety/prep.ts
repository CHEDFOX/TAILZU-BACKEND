/**
 * WHAT CODE PUTS RIGHT BY ITSELF, BEFORE ANY MODEL STARTS (docs/code-safety.md).
 *
 *   packages  a version without the known hole, by the project's own tool, in one step on a computer. What the step changed is handed back and committed here, manifests and
 *             lockfiles only. Whether it was done is read from the lockfile it handed back, never from the exit code: a file that is too big does not come back at all
 *   keys      a key written out in the code becomes a read of a setting (keys.ts). No model sees the value
 *   the rest of a file that still holds a key waits: a commit of such a file asks for the person's Face ID every time, which would stop the job in the middle
 *
 * What code cannot do is the person's, with the steps. Nothing here fails the job.
 *
 * DONE ONCE, AND SAFE TO DO AGAIN. A server can die between a commit and the note of it, so nothing is committed that the branch has already, and what the
 * branch has is noted.
 */
import { LostClaim, type Run } from "../agent/run.js";
import { ConnectorError } from "../../connectors/state.js";
import { FILE_MAX_BYTES, GithubRefusal, type CommitFile } from "../github.js";
import type { OverlayFile } from "../jobs/types.js";
import { PolicyError, scanForSecrets } from "../policy.js";
import { baseName, dirName, isCodeLanguage, isEnvExample, isLockfile, languageOf } from "../project/lang.js";
import { repoRef } from "../projects.js";
import { bumpCommand, bumpRequirement, handSteps, isRequirements, isUp, notOurs, packageOf, type Pack } from "./bump.js";
import { changedPaths, fileAt, plainEnds, withEnds } from "./changed.js";
import { codeOnly, ours, storeOf } from "./fix.js";
import { keyOf, settingsIn, takeOut, withNames } from "./keys.js";
import { quietCommit } from "./quiet.js";
import { eachFile, readerFor, type RepoReader } from "./read.js";
import { foundAt } from "./recheck.js";
import type { SafetyFinding } from "./types.js";

declare module "./types.js" {
  interface SafetyState {
    /** The steps of the preparation that are behind it: "deps", "keys". */
    did?: string[];
  }
}

const HOLDS_KEY = "This file still holds a key. Take it out first, then fix this again.";
const OTHER_KEY = "There is another key in this file. Pick both, then fix them together.";
const NO_COMPUTER = "No computer was free to do this.";
const NOT_DONE = "I tried, and the package stayed at its old version.";
const REFUSED = "GitHub or your rules did not take the change.";

export interface Prepared { done: number[]; commits: string[]; forPerson: Array<{ no: number; steps: string[] }> }

/** The files a person gives up when a package is brought up to date. */
const DEP_FILES = new Set(["package.json"]);
const isDepFile = (path: string): boolean => DEP_FILES.has(baseName(path)) || isLockfile(path);

export async function prep(r: Run, findings: readonly SafetyFinding[]): Promise<Prepared> {
  const safety = r.state.safety!;
  const store = storeOf(r);
  const out: Prepared = { done: [], commits: [], forPerson: [] };
  const theirs = async (f: SafetyFinding, why: string, steps: string[]): Promise<void> => {
    await store.patchFinding(safety.runId, f.no, { status: "still_open", why, ...(steps.length ? { who: "person" as const, steps } : {}) });
    if (steps.length) out.forPerson.push({ no: f.no, steps });
  };
  const did = async (what: string): Promise<void> => { safety.did = [...(safety.did ?? []), what]; await r.save(); };
  // Where the branch stood before this job wrote to it: what stands there beyond it is ours, noted or not.
  const s = r.state;
  const start = await headOf(r);
  if (!s.baseSha) { s.baseSha = start; await r.save(); }
  else if (start !== s.baseSha && !s.commits.includes(start)) { s.commits.push(start); s.committedPaths = await changedPaths(r, readerFor(r, start)); await r.save({ headSha: start }); }

  if (!safety.did?.includes("deps")) {
    await packages(r, findings.filter((f) => f.cls === "dep.known"), out, theirs);
    await did("deps");
  }
  if (!safety.did?.includes("keys")) {
    await keys(r, findings.filter((f) => f.cls === "secret.code"), out, theirs);
    await did("keys");
  }

  const rd = readerFor(r, await headOf(r));
  const holding = new Map<string, boolean>();
  for (const f of findings) {
    // What only a person can do: a file of keys, an old version's key, the project's own checks on GitHub.
    if (!ours(f) && f.cls !== "dep.known" && f.cls !== "secret.code") { await theirs(f, "This one is yours to do.", f.steps.length ? f.steps : [f.fix || f.must].filter(Boolean)); continue; }
    if (codeOnly(f.cls)) continue;
    if (!holding.has(f.path)) { const t = await fileAt(rd, f.path); holding.set(f.path, typeof t === "string" && scanForSecrets([{ path: f.path, content: t }]).length > 0); }
    if (holding.get(f.path)) await theirs(f, HOLDS_KEY, []);
  }
  return out;
}

type Theirs = (f: SafetyFinding, why: string, steps: string[]) => Promise<void>;
const headOf = (r: Run): Promise<string> => r.deps.projects.github.branchHead(repoRef(r.deps.projects, r.userId, r.project), r.branch);

// ----------------------------------------------------------------- packages

async function packages(r: Run, list: readonly SafetyFinding[], out: Prepared, theirs: Theirs): Promise<void> {
  const byStep: Array<{ f: SafetyFinding; p: Pack; lock: string }> = [];
  const commands: string[] = [];
  const texts = new Map<string, string>();
  const byText: SafetyFinding[] = [];
  const rd = readerFor(r, await headOf(r));
  const read = async (path: string): Promise<string | null> => { try { return (await fileAt(rd, path)) ?? null; } catch (err) { if (err instanceof ConnectorError && err.code !== "bad_path") throw err; return null; } };

  for (const f of list) {
    const p = packageOf(f);
    const why = p ? notOurs(p) : "This package has to be updated by hand.";
    if (!p || why) { await theirs(f, why!, handSteps(p, f.path)); continue; }
    if (isRequirements(f.path)) {
      const now = texts.get(f.path) ?? await read(f.path);
      if (now !== null && isUp(f.path, now, p)) { byText.push(f); continue; }
      const next = now === null ? null : bumpRequirement(now, p);
      if (next === null) { await theirs(f, "This package has to be updated by hand.", handSteps(p, f.path)); continue; }
      texts.set(f.path, next);
      byText.push(f);
      continue;
    }
    const lock = await lockFor(f.path, read);
    const was = lock ? await read(lock) : null;
    if (lock && was !== null && isUp(lock, was, p)) { byText.push(f); continue; }
    const dir = lock ? dirName(lock) : "";
    const cmd = lock ? bumpCommand(lock, await read(dir ? `${dir}/package.json` : "package.json"), p) : null;
    if (!cmd) { await theirs(f, "This package has to be updated by hand.", handSteps(p, f.path)); continue; }
    if (!commands.includes(cmd)) commands.push(cmd);
    byStep.push({ f, p, lock: lock! });
  }

  let changes: OverlayFile[] = [];
  let step: number | undefined;
  let none = NOT_DONE;
  if (commands.length) {
    // One that fails keeps none of the others from being done; what was done is read from the lockfiles.
    const res = await r.runStep("safety-deps", { commands: commands.map((c) => `${c} || true`), timeoutSec: 600, estimateMinutes: 3, capture: true, why: "Bring packages up to date" });
    if (res.status === "cancelled") throw new LostClaim();
    if (res.status === "done") { changes = (res.changes ?? []).filter((c) => c.content !== null && isDepFile(c.path)); step = res.stepIdx; } else none = NO_COMPUTER;
  }
  const good = byStep.filter(({ p, lock }) => { const c = changes.find((x) => x.path === lock); return !!c && isUp(lock, plainEnds(c.content!), p); });
  // Only the folders where something was done: a package.json that names a version its lockfile does not have is a broken install.
  const dirs = new Set(good.map((x) => dirName(x.lock)));
  const ofStep = changes.filter((c) => dirs.has(dirName(c.path)) || (baseName(c.path) === "package.json" && [...dirs].some((d) => !d || c.path.startsWith(`${d}/`))));
  const files: CommitFile[] = [...ofStep.map((c) => ({ path: c.path, content: c.content })), ...[...texts].map(([path, content]) => ({ path, content: withEnds(rd, path, content) }))];
  const ok = await put(r, files, out);
  if (step !== undefined) await r.deps.jobs.clearCaptured?.(r.jobId, step).catch(() => undefined);

  for (const f of byText) if (ok || !texts.has(f.path)) out.done.push(f.no); else await theirs(f, REFUSED, handSteps(packageOf(f), f.path));
  for (const x of byStep) {
    if (ok && good.includes(x)) out.done.push(x.f.no);
    else await theirs(x.f, good.includes(x) ? REFUSED : none, handSteps(x.p, x.lock));
  }
}

/** The lockfile a package of this file is in: the file itself, or the one that stands beside a package.json. */
async function lockFor(path: string, read: (path: string) => Promise<string | null>): Promise<string | null> {
  if (isLockfile(path)) return path;
  if (baseName(path) !== "package.json") return null;
  const dir = dirName(path);
  for (const name of ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml"]) { const p = dir ? `${dir}/${name}` : name; if ((await read(p)) !== null) return p; }
  return null;
}

// --------------------------------------------------------------------- keys

async function keys(r: Run, list: readonly SafetyFinding[], out: Prepared, theirs: Theirs): Promise<void> {
  if (!list.length) return;
  const rd = readerFor(r, await headOf(r));
  const files = new Map<string, string>();
  const names = new Map<string, string>();
  const used = await settingsOf(r, rd);
  const took: Array<{ f: SafetyFinding; name: string }> = [];
  const byFile = new Map<string, SafetyFinding[]>();
  for (const f of list) byFile.set(f.path, [...(byFile.get(f.path) ?? []), f]);

  for (const [path, own] of byFile) {
    const start = await fileAt(rd, path);
    if (typeof start !== "string") { for (const f of own) await theirs(f, "I couldn't read this file.", f.steps.length ? f.steps : [f.fix]); continue; }
    const fresh = new Map(names);
    let text = start;
    const pages = await buildsPages(rd, path);
    const mine: typeof took = [];
    for (const f of own) {
      // Each is found in the file as it was: taking one out moves the places, and the count, of the others.
      const key = keyOf(f, start) ?? (await keyInFound(r, f, start));
      if (!key) {
        // Its value is not there any more: taken out before this was noted, or by someone else. The re-check says which.
        continue;
      }
      if (!text.includes(key.value)) { mine.push({ f, name: "" }); continue; }
      const got = takeOut(path, text, { ...key, from: text.indexOf(key.value), to: text.indexOf(key.value) + key.value.length }, { taken: fresh, used, pages });
      if ("cannot" in got) { await theirs(f, got.cannot, byHand(f)); continue; }
      text = got.text;
      fresh.set(got.name, key.value);
      mine.push({ f, name: got.name });
    }
    if (text === start) continue;
    if (scanForSecrets([{ path, content: text }]).length) { for (const { f } of mine) await theirs(f, OTHER_KEY, []); continue; }
    files.set(path, withEnds(rd, path, text));
    for (const [n, v] of fresh) names.set(n, v);
    took.push(...mine);
  }
  if (!files.size) return;

  const example = await examplePath(r);
  const before = await fileAt(rd, example);
  // The names are made from the setting's own; a value never comes near this file.
  const after = before === undefined ? "" : withNames(before, [...names.keys()]);
  // One that cannot be read is not written over. One that holds a key itself would have the commit wait for the person: it stays as it is, and the note below names the settings.
  if (after && after !== before && !scanForSecrets([{ path: example, content: after }]).length) files.set(example, withEnds(rd, example, after));
  const ok = await put(r, [...files].map(([path, content]) => ({ path, content })), out);
  for (const { f } of took) if (ok) out.done.push(f.no); else await theirs(f, REFUSED, byHand(f));
  if (ok) r.note(`Before you put this live, set ${[...names.keys()].slice(0, 10).join(", ")} where your app runs.`);
}

/** The names of settings the project reads or lists already: a key that is given one of those would come out where another value is meant. */
async function settingsOf(r: Run, rd: RepoReader): Promise<ReadonlySet<string>> {
  const out = new Set<string>();
  const tree = (await rd.github.snapshotTree(rd.repo, r.branch)).entries.filter((e) => e.type === "blob" && (isEnvExample(e.path) || isCodeLanguage(languageOf(e.path))));
  await eachFile(rd, new Map(tree.map((e) => [e.path, { path: e.path, blobSha: e.sha, size: e.size ?? 0 }])), async (path, text) => {
    if (r.signal.aborted) throw new LostClaim();
    if (text !== null) for (const n of settingsIn(path, text)) out.add(n);
    return true;
  });
  return out;
}

/** What only a project that makes pages has among its packages. */
const PAGES = ["vite", "react", "react-dom", "react-scripts", "react-native", "expo", "vue", "nuxt", "svelte", "@angular/core", "preact", "solid-js", "next", "parcel", "webpack", "gatsby", "astro"];
/** Whether the package a file belongs to builds pages: then its code may run in a browser. One whose package.json nobody can read may as well. */
async function buildsPages(rd: RepoReader, path: string): Promise<boolean> {
  for (let dir = dirName(path); ; dir = dirName(dir)) {
    const text = await fileAt(rd, dir ? `${dir}/package.json` : "package.json");
    if (typeof text === "string") {
      try { const j = JSON.parse(text) as Record<string, Record<string, unknown> | undefined>; return PAGES.some((p) => j.dependencies?.[p] !== undefined || j.devDependencies?.[p] !== undefined); } catch { return true; }
    }
    if (!dir) return false;
  }
}

/** A value whose place has moved since the check: found where it was seen, and then looked for here. */
async function keyInFound(r: Run, f: SafetyFinding, text: string) {
  const was = (await foundAt(r, f)).text;
  const key = was === null ? null : keyOf(f, was);
  if (!key) return null;
  const from = text.indexOf(key.value);
  return from < 0 ? null : { ...key, from, to: from + key.value.length };
}

const byHand = (f: SafetyFinding): string[] => [`Open ${f.path}, line ${f.line}.`, "Put the value in a setting where your app runs, and read it from there.", "Then make a new key: the old one was in the code."];

async function examplePath(r: Run): Promise<string> {
  const paths = (await r.brain.paths(20_000).catch(() => [] as string[])).filter((p) => /\.(?:example|sample|template)$/i.test(p) && isEnvExample(p));
  return paths.sort((a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : 1))[0] ?? ".env.example";
}

// ----------------------------------------------------------------- a commit

/** Commits what the branch does not have yet, with words that say nothing. False: it was refused, and nothing changed. */
async function put(r: Run, files: readonly CommitFile[], out: Prepared): Promise<boolean> {
  const s = r.state;
  const head = await headOf(r);
  const rd = readerFor(r, head);
  const news: CommitFile[] = [];
  for (const f of files) if ((await fileAt(rd, f.path)) !== plainEnds(f.content ?? "")) news.push(f);
  let sha = head;
  if (news.length) {
    if (news.some((f) => Buffer.byteLength(f.content ?? "", "utf8") > FILE_MAX_BYTES)) return false;
    const message = quietCommit(s, r.jobId);
    try {
      sha = (await r.gated("commit", "commit the changes", (id) => r.ws.commit(news, message, id ? { approvalId: id } : {}))).sha;
    } catch (err) {
      // Not ours to argue with here: the findings go to the person, with the steps. A branch that moved is read again by whatever comes next.
      if (err instanceof PolicyError || err instanceof GithubRefusal || (err instanceof ConnectorError && err.code === "branch_moved")) return false;
      throw err;
    }
  } else if (!files.length || head === s.baseSha) return true;
  if (!s.commits.includes(sha)) {
    s.commits.push(sha);
    out.commits.push(sha);
    await r.log.step(`Committed ${sha.slice(0, 7)} to ${r.branch} (${files.length} file${files.length === 1 ? "" : "s"})`, files.map((f) => f.path));
  }
  s.committedPaths = [...new Set([...(s.committedPaths ?? []), ...files.map((f) => f.path)])];
  r.tools.invalidate();
  await r.save({ headSha: sha });
  return true;
}
