/**
 * THE RE-CHECK: WHAT A FIX REALLY CLOSED (docs/code-safety.md). At the top of the pull request step, on the branch as it is, before anyone is told anything.
 *
 *   recheck(r)     each finding of this fix by itself (closure.ts), then the files it changed for what came with it (fresh.ts). What is still open goes back to work,
 *                  RECHECK_ROUNDS times at most; after that the pull request stays a draft and says nothing, and the person sees what is open and why
 *   settleFix(r)   at the end of the job: the findings and the run as they came out
 *
 * EVERY PASS WRITES the head it read and what it left open before the job goes anywhere, so a round that changed nothing is seen for what it is: used up. The head is the
 * same, nothing is asked again, and what was open is open. A finding is written as soon as it is judged, so a server that dies half way asks only for the rest.
 */
import { ConnectorError } from "../../connectors/state.js";
import { LostClaim, type Run } from "../agent/run.js";
import { tierTable, familyOf } from "../brain/tiers.js";
import { repoRef } from "../projects.js";
import { resetWork } from "../team/lead.js";
import { askRecheck } from "./ask.js";
import { nearOf, tiesOf } from "./card.js";
import { baseOf, changedPaths, diffOf, fileAt, type Diff } from "./changed.js";
import { closureOf, unasked, type Ask } from "./closure.js";
import { cameWith } from "./fresh.js";
import { codeOnly, forgetBrief, ours, storeOf } from "./fix.js";
import { holdsKey, type KeySearch } from "./keys.js";
import { decodeSource, eachFile, readerFor, type RepoReader } from "./read.js";
import { pathOfPlace } from "./split.js";
import { RECHECK_ROUNDS, type Closure, type SafetyFile, type SafetyFinding, type SafetyRun, type SafetyState } from "./types.js";

export { closureOf } from "./closure.js";

declare module "./types.js" {
  interface SafetyState {
    /** Findings that came with the fix, each with the commit it was seen at: what was there before it is read there. */
    came?: Record<number, string>;
    /** The highest number on the list before this job looked for new ones: what is above it came with the fix, noted here or not. */
    last?: number;
    /** What the fix changed was not read whole by anyone but the rules: then the pull request stays a draft, with nothing on the list for it. */
    unseen?: boolean;
  }
}

/** The task of a round after a re-check. In place of a team's, which tells the lead not to build what its helpers did not. */
const AGAIN_TASK = "Some items in the list below do not hold yet. Make them hold and change nothing else.";
const CAME = "It came with the fix.";
const NOT_RUN = "The project's own checks did not run.";

// ----------------------------------------------------------------- a reader

/** One more reader of a family that none of these is of. null: the pool has none. */
export function readerNot(r: Run, writers: readonly string[]): Ask | null {
  const m = r.model();
  const tiers = m.gateway?.tiers ?? tierTable();
  const kin = new Set(writers.filter(Boolean).map(familyOf));
  const pool = tiers.review.models.filter((x) => !kin.has(familyOf(x)));
  if (!pool.length) return null;
  const ctx = { ...m, gateway: { ...m.gateway, tiers: { ...tiers, review: { ...tiers.review, models: pool } } } };
  return async (i) => {
    const got = await askRecheck(ctx, i);
    if (!got.ok && got.reason === "aborted") throw new LostClaim();
    // Whichever way the gateway went: an answer of a writer's kin is no answer.
    return got.ok && kin.has(familyOf(got.model)) ? { ok: false, reason: "down" } : got;
  };
}

/** Who wrote what a finding's fix is: the helper of its part, and the lead of every round of its own. */
function writersOf(r: Run, no: number): string[] {
  const s = r.state;
  const part = partOf(s.safety!, no);
  const helper = s.team?.parts.find((p) => p.id === part)?.helperModel;
  return [...new Set([helper, ...(s.safety!.writers ?? []), s.work.lastModel].filter((m): m is string => !!m))];
}

/** Everyone who wrote anything on this branch in this job. */
const allWriters = (r: Run): string[] => [...new Set([...(r.state.team?.parts ?? []).map((p) => p.helperModel), ...(r.state.safety!.writers ?? []), r.state.work.lastModel].filter((m): m is string => !!m))];

const partOf = (safety: SafetyState, no: number): number | undefined => { const hit = Object.entries(safety.parts ?? {}).find(([, list]) => list.includes(no)); return hit ? Number(hit[0]) : undefined; };

// ------------------------------------------------------------- the re-check

/** What one pass knows of the branch. */
interface Scene {
  run: SafetyRun; head: string; base: string; paths: string[];
  rd: RepoReader; ledger: SafetyFile[];
  tree: Array<{ path: string; type: string; sha: string; size?: number }>;
}

/** The changed files since a commit, with how each changed. */
async function diffsSince(sc: Scene, before: RepoReader): Promise<Map<string, Diff>> {
  const out = new Map<string, Diff>();
  for (const path of sc.paths) {
    const [was, is] = [await fileAt(before, path), await fileAt(sc.rd, path)];
    if (was === undefined || is === undefined || was === is) continue;
    out.set(path, diffOf(was, is));
  }
  return out;
}

/** The files a finding is about. */
const filesAbout = (f: SafetyFinding): string[] => [...new Set([f.path, ...f.also.map(pathOfPlace), ...f.trail.map((t) => t.path), ...f.touches])];

/** Why its part changed nothing for it, or null: there is something to look at. Only for the helpers' own round; afterwards the lead worked on it too. */
function partMissed(r: Run, no: number): string | null {
  const id = partOf(r.state.safety!, no);
  const p = r.state.team?.parts.find((x) => x.id === id);
  if (!p || (r.state.safety!.round ?? 0) > 0) return null;
  if (p.status !== "merged") return `Its part of the work did not get in${p.reason ? `: ${p.reason}` : "."}`;
  return p.noChange ? "The helper that had it changed nothing." : null;
}

export async function recheck(r: Run): Promise<boolean> {
  const s = r.state;
  const safety = s.safety;
  if (!safety || safety.kind !== "fix") return true;
  const store = storeOf(r);
  const run = await store.run(safety.runId);
  if (!run) {
    // Without the list nobody can say that anything on it holds.
    safety.open = [...(safety.picks ?? [])];
    safety.unseen = true;
    r.note("I couldn't find the list this fix is for, so nothing on it counts as closed.");
    await r.save();
    return true;
  }
  const d = r.deps.projects;
  const repo = repoRef(d, r.userId, r.project);
  const head = await d.github.branchHead(repo, r.branch);
  // Nothing new since the last look: what it left open is open, and the round that was to close it is spent.
  if (safety.recheckedSha === head) return true;

  await r.log.note("Checking whether the fixes hold.");
  const rd = readerFor(r, head);
  const base = await baseOf(r, run.sha);
  const snap = await d.github.snapshotTree(repo, r.branch);
  const sc: Scene = { run, head, base, paths: await changedPaths(r, rd), rd, ledger: await store.files(run.id), tree: snap.entries };
  const readers = new Map<string, RepoReader>([[head, rd]]);
  const at = (sha: string): RepoReader => { const had = readers.get(sha) ?? readerFor(r, sha); readers.set(sha, had); return had; };
  const diffs = new Map<string, Map<string, Diff>>();
  const since = async (sha: string): Promise<Map<string, Diff>> => { const had = diffs.get(sha) ?? await diffsSince(sc, at(sha)); diffs.set(sha, had); return had; };

  const picks = new Set(safety.picks ?? []);
  const all = await store.findings(run.id);
  // One that an earlier fix on this branch closed is looked at too: this one may have undone it.
  const mine = all.filter((f) => (picks.has(f.no) && f.status !== "dismissed" && f.status !== "yours_done") || f.status === "closed");
  if (safety.last === undefined) { safety.last = Math.max(0, ...all.map((f) => f.no)); await r.save(); }
  const open: number[] = [];
  const again: number[] = [];
  let closed = 0;

  for (const f of mine) {
    if (r.signal.aborted) throw new LostClaim();
    await r.renew();
    const was = safety.came?.[f.no] ?? base;
    const c = await judge(r, sc, f, at(was), await since(was));
    if (c === "closed") {
      // It holds at this commit as well, and that is the one a merge is compared with.
      if (f.closure!.sha !== head) await store.patchFinding(run.id, f.no, { closure: { ...f.closure!, sha: head } });
      closed += 1;
      continue;
    }
    picks.add(f.no);
    if (c && c.state === "closed") {
      await store.patchFinding(run.id, f.no, { closure: c, status: "closed", why: "" });
      closed += 1;
      continue;
    }
    if (c) await store.patchFinding(run.id, f.no, { closure: c, why: c.why, ...(f.status === "closed" ? { status: "fixing" as const } : {}) });
    open.push(f.no);
    if ((f.status === "fixing" || f.status === "closed") && ours(f) && !(c && unasked(c))) again.push(f.no);
  }

  const fresh = await cameWith(r, { run, rd, before: at(base), diffs: withText(await since(base), sc), tree: sc.tree, ledger: sc.ledger, known: await store.findings(run.id), writers: allWriters(r) });
  if (fresh.found.length) await store.putFindings(run.id, fresh.found);
  // Read back, and not taken from what was just written: a server that died after writing them left some that no pass would find again, for they are known now.
  const news = (await store.findings(run.id)).filter((f) => f.no > safety.last! && !picks.has(f.no) && f.status !== "dismissed" && f.status !== "yours_done");
  for (const f of news) {
    const mineToo = ours(f);
    await store.patchFinding(run.id, f.no, { status: mineToo ? "fixing" : "still_open", why: CAME, closure: { state: "open", how: f.by, sha: head, path: f.path, line: f.line, why: CAME, at: r.now() } });
    picks.add(f.no);
    safety.came = { ...safety.came, [f.no]: head };
    open.push(f.no);
    if (mineToo) again.push(f.no);
  }
  safety.unseen = !fresh.read;
  if (safety.unseen) r.note("Not everything this changed could be read again for something new, so the pull request stays a draft. Have a look at the change yourself.");
  safety.picks = [...picks].sort((a, b) => a - b);

  safety.open = [...new Set(open)].sort((a, b) => a - b);
  safety.recheckedSha = head;
  forgetBrief(r);
  await r.log.decision(`Looked at the fixes again: ${closed} hold${closed === 1 ? "s" : ""}, ${safety.open.length} still open${news.length ? ` (${news.length} of them new)` : ""}.`);

  const round = safety.round ?? 0;
  if (!again.length || round >= RECHECK_ROUNDS) {
    await r.save();
    return true;
  }
  backToWork(r, round + 1);
  await r.save();
  return false;
}

/** A closure, "closed" when it is and nothing about it changed since, or null when there is nothing to judge: it was the person's all along. */
async function judge(r: Run, sc: Scene, f: SafetyFinding, before: RepoReader, diffs: ReadonlyMap<string, Diff>): Promise<Closure | "closed" | null> {
  const open = (why: string): Closure => ({ state: "open", how: "rule", sha: sc.head, path: f.path, line: f.line, why: why.slice(0, 300), at: r.now() });
  if (f.status === "closed" && f.closure?.state === "closed" && f.closure.sha) {
    if (f.closure.sha === sc.head || !(await movedSince(r, sc, f, f.closure))) return "closed";
  }
  if (f.status !== "fixing" && f.status !== "closed") return null;

  const missed = partMissed(r, f.no);
  if (missed) return open(missed);
  const ties = tiesOf(sc.ledger);
  const near = (paths: readonly string[]): readonly string[] => nearOf(ties, paths);
  if (!codeOnly(f.cls)) {
    const about = new Set([...filesAbout(f), ...near(filesAbout(f))]);
    const made = [...diffs].some(([p]) => !sc.ledger.some((x) => x.path === p));
    if (!made && ![...diffs.keys()].some((p) => about.has(p))) return open("Nothing was changed for it.");
  }

  const writers = writersOf(r, f.no);
  // A file that is gone, or lost lines only, is a changed file with no line of its own.
  const changed = new Map([...diffs].map(([p, d]) => [p, d.added] as const));
  return closureOf({
    finding: f, rd: sc.rd, before, changed, writer: writers[0] ?? "", ask: readerNot(r, writers), now: r.now(),
    second: (first) => readerNot(r, [...writers, first]),
    near, exists: async (p) => sc.tree.some((e) => e.path === p),
    vulnerable: () => vulnerableAt(r, sc.rd, sc.tree, sc.run.id), found: () => foundAt(r, f), checked: readerFor(r, sc.run.sha), search: searchAt(r, sc.rd, sc.tree),
  });
}

/** Whether a later round touched what a closed finding rests on. */
async function movedSince(r: Run, sc: Scene, f: SafetyFinding, c: Closure): Promise<boolean> {
  const then = readerFor(r, c.sha);
  const about = [...filesAbout(f), ...(c.path ? [c.path] : [])];
  // What stops it may stand in a file near it, or in one that this branch made.
  const known = new Set(sc.ledger.map((x) => x.path));
  const around = codeOnly(f.cls) ? [] : [...nearOf(tiesOf(sc.ledger), about), ...sc.paths.filter((p) => !known.has(p))];
  for (const p of new Set([...about, ...around])) {
    const is = await fileAt(sc.rd, p);
    // What cannot be read cannot be said to be the same.
    if (is === undefined || (await fileAt(then, p)) !== is) return true;
  }
  if (f.cls === "dep.known") return false;
  // A key that moved to another file is a key in the code.
  return codeOnly(f.cls);
}

/** Only files that are there and have a text. */
const withText = (diffs: ReadonlyMap<string, Diff>, sc: Scene): Map<string, Diff> => { const there = new Set(sc.tree.map((e) => e.path)); return new Map([...diffs].filter(([p]) => there.has(p))); };

/** The text a finding was found in, by its blob: the branch may have been cut long after. null: nobody has it any more. A read that fails is not that: it goes through, and is tried again. */
export async function foundAt(r: Run, f: Pick<SafetyFinding, "path" | "blobSha">): Promise<{ text: string | null; path: string }> {
  if (!f.blobSha) return { text: null, path: f.path };
  const rd = readerFor(r, "");
  try {
    const { bytes } = await rd.github.blobRead(rd.repo, f.blobSha);
    return { text: decodeSource(f.path, bytes)?.text ?? null, path: f.path };
  } catch (err) {
    if (!r.signal.aborted && err instanceof ConnectorError && (err.code === "not_found" || err.code === "bad_request")) return { text: null, path: f.path };
    throw err;
  }
}

const gone = new WeakMap<Run, Map<string, Promise<{ at: string | null; all: boolean }>>>();
/** Looks for a value in every file of a commit (keys.ts). Each value once for one commit; it is in memory only. */
export function searchAt(r: Run, rd: RepoReader, tree: Scene["tree"]): KeySearch {
  const mine = gone.get(r) ?? new Map<string, Promise<{ at: string | null; all: boolean }>>();
  gone.set(r, mine);
  return (value) => {
    const key = `${rd.sha}\0${value}`;
    let p = mine.get(key);
    if (!p) {
      p = (async () => {
        const wanted = new Map(tree.filter((e) => e.type === "blob").map((e) => [e.path, { path: e.path, blobSha: e.sha, size: e.size ?? 0 }]));
        let at: string | null = null;
        let all = true;
        await eachFile(rd, wanted, async (path, text, seen) => {
          if (r.signal.aborted) throw new LostClaim();
          // A picture has no key in it that anybody could read; a program that could not be fetched may.
          if (text === null) { if (seen.why !== "binary" && seen.why !== "link" && seen.why !== "lfs") all = false; } else if (holdsKey(text, value)) at = path;
          return at === null;
        });
        return { at, all };
      })();
      mine.set(key, p);
      p.catch(() => mine.delete(key));
    }
    return p;
  };
}

const asked = new WeakMap<RepoReader, Promise<ReadonlySet<string> | null>>();
/** The packages with known holes at a commit (sweep/deps.ts), asked once for all of them. null: nobody could be asked. */
export function vulnerableAt(r: Run, rd: RepoReader, tree: Scene["tree"], runId: string): Promise<ReadonlySet<string> | null> {
  let p = asked.get(rd);
  if (!p) {
    p = (async () => {
      const [{ depsAt }, { newFile }] = await Promise.all([import("./sweep/deps.js"), import("./ledger.js")]);
      return depsAt(r, rd, tree.filter((e) => e.type === "blob").map((e) => newFile(runId, e)));
    })().catch((err: unknown) => { if (r.signal.aborted) throw err; return null; });
    asked.set(rd, p);
  }
  return p;
}

/** One more round of work on what is open. It has its own steps and its own rounds for the checks, and does not use up the ones a red check needs. */
function backToWork(r: Run, round: number): void {
  const s = r.state;
  const safety = s.safety!;
  const w = s.work;
  if (w.lastModel) safety.writers = [...new Set([...(safety.writers ?? []), w.lastModel])];
  safety.round = round;
  safety.hush = 0;
  resetWork(s);
  w.testAsked = undefined;
  w.testFeedback = undefined;
  w.surfaceAsked = undefined;
  w.spotFeedback = undefined;
  w.reviewFeedback = undefined;
  // The next change gets a reader of its own; one that said "not like this" keeps its word.
  if (!s.review?.blocking) s.review = undefined;
  s.task = AGAIN_TASK;
  s.verified = undefined;
  s.verify = undefined;
  s.commit = undefined;
  s.phase = "work";
}

// ------------------------------------------------------------- the ending

const withChecks = (r: Run, why: string): string => (r.state.commits.length && !r.state.verify?.ran ? [why, NOT_RUN].filter(Boolean).join(" ").slice(0, 300) : why);

/** The findings of this job, and the run. Only while the run is `fixing` for this job: a run that moved on is not written over. */
export async function settleFix(r: Run): Promise<void> {
  const safety = r.state.safety;
  if (!safety || safety.kind !== "fix") return;
  const store = storeOf(r);
  const run = await store.run(safety.runId);
  if (!run || run.status !== "fixing" || run.fixJobId !== r.jobId) return;
  const picks = new Set(safety.picks ?? []);
  for (const f of await store.findings(run.id)) {
    if (!picks.has(f.no)) continue;
    if (f.status === "fixing") await store.patchFinding(run.id, f.no, { status: "still_open", why: withChecks(r, f.why || f.closure?.why || "It was not put right in this round.") }, { if: ["fixing"] });
    else if (f.status === "closed" && withChecks(r, "") && !f.why.includes(NOT_RUN)) await store.patchFinding(run.id, f.no, { why: withChecks(r, f.why) }, { if: ["closed"] });
  }
  await store.patchRun(run.id, { status: "checked", fixRound: run.fixRound + 1, version: run.version + 1 }, { if: ["fixing"], version: run.version });
}

/** Why one is open, for the job's report. The report is kept with the job, so a reader's own sentence about a hole is not in it: that one is on the finding. */
function whyWords(f: SafetyFinding): string {
  if (f.closure?.how === "model") return f.closure.state === "unsure" ? "nobody could say that it holds" : "another model could still get in";
  return f.why.replace(NOT_RUN, "").trim().replace(/\.$/, "") || "it was not put right";
}

/** "Closed: 3, 7. Still open: 9 (why)." "" when the job had no findings. */
export async function fixLine(r: Run): Promise<string> {
  const safety = r.state.safety;
  if (!safety || safety.kind !== "fix") return "";
  const picks = new Set(safety.picks ?? []);
  const rows = (await storeOf(r).findings(safety.runId)).filter((f) => picks.has(f.no));
  const closed = rows.filter((f) => f.status === "closed").map((f) => f.no);
  const open = rows.filter((f) => f.status === "still_open" || f.status === "fixing");
  return [closed.length ? `Closed: ${closed.join(", ")}.` : "", open.length ? `Still open: ${open.map((f) => `${f.no} (${whyWords(f).slice(0, 160)})`).join(", ")}.` : ""].filter(Boolean).join(" ");
}
