/**
 * THE RE-CHECK: WHAT A FIX REALLY CLOSED (docs/code-safety.md). At the top of the pull request step, on the branch as it is, before anyone is told anything.
 *
 *   recheck(r)     each finding of this fix by itself (closure.ts), then the files it changed for what came with it (fresh.ts). What is open goes back to work,
 *                  RECHECK_ROUNDS times at most; what code can't prove, or nobody could tell, does not: it waits for the person. With either, the pull request stays a draft
 *   settleFix(r)   at the end of the job: the findings and the run as they came out
 *
 * IT ANSWERS FOR THE BRANCH, not for this job's picks alone (hold.ts): what an earlier fix picked there and left open is open here too, and what one closed is looked at again
 * whenever the branch has moved since, whichever files that changed. A check that stands in a file far away can be taken out of it, and nothing near the finding would show it.
 *
 * EVERY PASS WRITES the head it read and what it left open before the job goes anywhere, so a round that changed nothing is seen for what it is: used up. The head is the
 * same, nothing is asked again, and what was open is open. Findings are judged a few at a time and written before the next few, so a server that dies half way, or an advance that has run long enough, leaves only the rest to ask.
 */
import { ConnectorError } from "../../connectors/state.js";
import { LostClaim, type Run } from "../agent/run.js";
import { tierTable, familyOf } from "../brain/tiers.js";
import { repoRef } from "../projects.js";
import { resetWork } from "../team/lead.js";
import { askRecheck } from "./ask.js";
import { nearOf, tiesOf } from "./card.js";
import { baseOf, changedPaths, diffOf, fileAt, type Diff } from "./changed.js";
import { closureOf, type Ask } from "./closure.js";
import { cameWith } from "./fresh.js";
import { codeOnly, forgetBrief, ours, storeOf } from "./fix.js";
import { cameThere, onBranch, withAdded } from "./branch.js";
import { allWriters, draftAgain, LOOK_AT } from "./hold.js";
import { holdsKey, type KeySearch } from "./keys.js";
import { decodeSource, eachFile, readerFor, type RepoReader } from "./read.js";
import { pathOfPlace } from "./split.js";
import { RECHECK_ROUNDS, type Closure, type SafetyFile, type SafetyFinding, type SafetyRun, type SafetyState } from "./types.js";
import { BACK_ON, isChanged, isProven, READ_FIRST } from "./words.js";

export { closureOf } from "./closure.js";

declare module "./types.js" {
  interface SafetyState {
    /** Findings that came with the fix, each with the commit it was seen at: what was there before it is read there. */
    came?: Record<number, string>;
    /** The highest number on the list before this job looked for new ones: what is above it came with the fix, noted here or not. */
    last?: number;
    /** What the fix changed was not read whole by anyone but the rules: then the pull request stays a draft, with nothing on the list for it. */
    unseen?: boolean;
    /** The findings this job judged at a head, so that a re-check that is taken up again asks nobody twice. */
    seen?: { sha: string; nos: number[] };
  }
}

/** Findings judged side by side. */
const WAVE = 4;
/** After so long an advance of a Workflow lets go, and the next one goes on from what is judged: it has 15 minutes, and a last finding whose readers all time out takes twelve. */
const RECHECK_MS = 2 * 60_000;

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

const partOf = (safety: SafetyState, no: number): number | undefined => { const hit = Object.entries(safety.parts ?? {}).find(([, list]) => list.includes(no)); return hit ? Number(hit[0]) : undefined; };

// ------------------------------------------------------------- the re-check

/** What one pass knows of the branch. */
interface Scene {
  run: SafetyRun; head: string; base: string; paths: string[];
  rd: RepoReader; ledger: SafetyFile[];
  tree: Array<{ path: string; type: string; sha: string; size?: number }>;
}

/** How each of these files changed between two commits; the ones that did. */
async function diffsOf(paths: Iterable<string>, before: RepoReader, now: RepoReader): Promise<Map<string, Diff>> {
  const out = new Map<string, Diff>();
  for (const path of paths) {
    const [was, is] = [await fileAt(before, path), await fileAt(now, path)];
    if (was === undefined || is === undefined || was === is) continue;
    out.set(path, diffOf(was, is));
  }
  return out;
}

/** What is different since the check itself, near a finding and on the whole branch: anyone may have changed it, on this branch or before it was cut. */
export async function sinceChecked(r: Run, run: SafetyRun, f: SafetyFinding, rd: RepoReader, on?: Pick<Scene, "ledger" | "tree" | "paths">) {
  const before = readerFor(r, run.sha);
  const ledger = on?.ledger ?? await storeOf(r).files(run.id);
  const tree: Scene["tree"] = on?.tree ?? (await rd.github.snapshotTree(rd.repo, r.branch)).entries;
  const ties = tiesOf(ledger);
  const near = (paths: readonly string[]): readonly string[] => nearOf(ties, paths);
  const had = new Map(ledger.map((x) => [x.path, x.blobSha]));
  const about = new Set([f.path, ...f.trail.map((t) => t.path), ...f.touches, ...near([f.path, ...f.trail.map((t) => t.path)])]);
  const paths = new Set([
    ...tree.filter((e) => e.type === "blob" && about.has(e.path) && had.get(e.path) !== e.sha).map((e) => e.path),
    ...(on?.paths ?? (await changedPaths(r, rd)).filter((p) => about.has(p))), f.path,
  ]);
  return { before, near, tree, diffs: await diffsOf(paths, before, rd) };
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

  // Not looked at yet is not ready: someone may have marked it so, or pushed to it, since this job last wrote.
  await draftAgain(r);
  await r.log.note("Checking whether the fixes hold.");
  const rd = readerFor(r, head);
  const base = await baseOf(r, run.sha);
  const snap = await d.github.snapshotTree(repo, r.branch);
  const sc: Scene = { run, head, base, paths: await changedPaths(r, rd), rd, ledger: await store.files(run.id), tree: snap.entries };
  const readers = new Map<string, RepoReader>([[head, rd]]);
  const at = (sha: string): RepoReader => { const had = readers.get(sha) ?? readerFor(r, sha); readers.set(sha, had); return had; };
  const diffs = new Map<string, Map<string, Diff>>();
  const since = async (sha: string): Promise<Map<string, Diff>> => { const had = diffs.get(sha) ?? await diffsOf(sc.paths, at(sha), rd); diffs.set(sha, had); return had; };

  const picks = new Set(safety.picks ?? []);
  const all = await store.findings(run.id);
  // What an earlier fix on this branch picked is looked at too: this one may have undone what it closed, and what it left open is still open.
  const answers = new Set(onBranch(run, r.branch, all).map((f) => f.no));
  const came = cameThere(run, all);
  // One that is still "open" there came with a fix, and the server died before it was sent to work: it is one of the new ones below.
  const mine = all.filter((f) => ((picks.has(f.no) || (answers.has(f.no) && !(came.has(f.no) && f.status === "open"))) && f.status !== "dismissed" && f.status !== "yours_done") || f.status === "closed");
  if (safety.last === undefined) { safety.last = Math.max(0, ...all.map((f) => f.no)); await r.save(); }
  const open: number[] = [];
  const redo: number[] = [];
  let closed = 0;

  const began = r.now();
  if (safety.seen?.sha !== head) safety.seen = { sha: head, nos: [] };
  const { seen } = safety;
  const look = async (f: SafetyFinding): Promise<Closure | null> => {
    const came = safety.came?.[f.no];
    // One that was closed before may be so by what stood there before this branch was cut.
    const past = came === undefined && (f.status === "closed" || !!safety.again?.includes(f.no));
    let from = { before: at(came ?? base), diffs: await since(came ?? base) };
    // And one that somebody put right before this branch was cut has nothing on it.
    if (past || (came === undefined && base !== run.sha && !codeOnly(f.cls) && !touched(sc, f, from.diffs))) from = await sinceChecked(r, run, f, rd, sc);
    return judge(r, sc, f, from.before, from.diffs, past);
  };
  /** What one came to, on the list first and then in the job. */
  const settle = async (f: SafetyFinding, c: Closure | null, had: boolean): Promise<void> => {
    if (c?.state === "closed") {
      if (!had) await store.patchFinding(run.id, f.no, { closure: c, status: "closed", why: "" });
      closed += 1;
      return;
    }
    picks.add(f.no);
    if (c && !had) await store.patchFinding(run.id, f.no, { closure: c, why: c.why, ...(f.status === "closed" ? { status: "fixing" as const } : {}) }, { if: [f.status] });
    // Put back on the list by the person, and not picked since: it is open on this branch, and not only "not picked yet".
    if (!c && f.status === "open") await store.patchFinding(run.id, f.no, { status: "still_open", why: f.why || BACK_ON }, { if: ["open"] });
    open.push(f.no);
    // Only what is open goes back to work: a reader got in, a rule still fires, nothing was changed for it. One that code can't prove, or nobody could tell, would most often come
    // back the same after another round, and is the person's to look at.
    if (c?.state === "open" && ours(f)) redo.push(f.no);
  };
  // Looked at at this very commit already: by its closure, or by this job before it let go.
  const known = (f: SafetyFinding): boolean => !!f.closure && f.closure.sha === head && ((f.status === "closed" && f.closure.state === "closed") || (f.status === "fixing" && seen.nos.includes(f.no)));
  for (const f of mine.filter(known)) await settle(f, f.closure!, true);
  const todo = mine.filter((f) => !known(f));
  while (todo.length) {
    if (r.signal.aborted) throw new LostClaim();
    await r.renew();
    const wave = todo.splice(0, WAVE);
    // One that fails takes nothing from the others: what they were told is kept, and then the failure goes up.
    const got = await Promise.allSettled(wave.map(look));
    if (r.signal.aborted) throw new LostClaim();
    await r.renew();
    for (const [i, f] of wave.entries()) {
      const one = got[i]!;
      if (one.status === "rejected") continue;
      await settle(f, one.value, false);
      if (one.value) seen.nos.push(f.no);
    }
    const lost = got.find((x) => x.status === "rejected");
    if (lost) { await r.save(); throw lost.reason; }
    // The same phase again: what is judged is not asked about a second time.
    if (r.env.pollOnce && r.now() - began >= RECHECK_MS) { await r.save(); return false; }
  }

  const fresh = await cameWith(r, { run, rd, before: at(base), diffs: withText(await since(base), sc), tree: sc.tree, ledger: sc.ledger, known: await store.findings(run.id), writers: allWriters(r.state) });
  // What is written now belongs to the branch, and is known by its numbers: those are marked before there are any.
  const noteAdded = async (nos?: readonly number[]): Promise<void> => {
    const now = await store.run(run.id);
    if (now?.cursor.fix) await store.patchRun(run.id, { cursor: nos ? withAdded(now, [], nos) : { ...now.cursor, fix: { ...now.cursor.fix, adding: safety.last! } } }, { if: ["fixing"] });
  };
  if (fresh.found.length) { await noteAdded(); await store.putFindings(run.id, fresh.found); }
  // Read back, and not taken from what was just written: a server that died after writing them left some that no pass would find again, for they are known now.
  const news = (await store.findings(run.id)).filter((f) => ((f.no > safety.last! && !picks.has(f.no)) || (came.has(f.no) && f.status === "open")) && f.status !== "dismissed" && f.status !== "yours_done");
  if (news.length) await noteAdded(news.map((f) => f.no));
  for (const f of news) {
    const mineToo = ours(f);
    await store.patchFinding(run.id, f.no, { status: mineToo ? "fixing" : "still_open", why: CAME, closure: { state: "open", how: f.by, sha: head, path: f.path, line: f.line, why: CAME, at: r.now() } });
    picks.add(f.no);
    safety.came = { ...safety.came, [f.no]: head };
    open.push(f.no);
    if (mineToo) redo.push(f.no);
  }
  safety.unseen = !fresh.read;
  if (safety.unseen) r.note("Not everything this changed could be read again for something new, so the pull request stays a draft. Have a look at the change yourself.");
  safety.picks = [...picks].sort((a, b) => a - b);

  safety.open = [...new Set(open)].sort((a, b) => a - b);
  safety.recheckedSha = head;
  safety.again = undefined;
  safety.seen = undefined;
  forgetBrief(r);
  await r.log.decision(`Looked at the fixes again: ${closed} hold${closed === 1 ? "s" : ""}, ${safety.open.length} still open${news.length ? ` (${news.length} of them new)` : ""}.`);

  const round = safety.round ?? 0;
  if (!redo.length || round >= RECHECK_ROUNDS) {
    await r.save();
    return true;
  }
  backToWork(r, round + 1);
  await r.save();
  return false;
}

/** Whether anything that changed may have to do with a finding: a file near it, or one that is new. */
function touched(sc: Scene, f: SafetyFinding, diffs: ReadonlyMap<string, Diff>): boolean {
  const about = new Set([...filesAbout(f), ...nearOf(tiesOf(sc.ledger), filesAbout(f))]);
  return [...diffs.keys()].some((p) => about.has(p) || !sc.ledger.some((x) => x.path === p));
}

/** A closure, or null when there is nothing to judge: it was the person's all along, or an earlier fix left it open. `past`: it was closed before, by whatever stands there now. */
async function judge(r: Run, sc: Scene, f: SafetyFinding, before: RepoReader, diffs: ReadonlyMap<string, Diff>, past: boolean): Promise<Closure | null> {
  const open = (why: string): Closure => ({ state: "open", how: "rule", sha: sc.head, path: f.path, line: f.line, why: why.slice(0, 300), at: r.now() });
  if (f.status !== "fixing" && f.status !== "closed") return null;

  const missed = past ? null : partMissed(r, f.no);
  if (missed) return open(missed);
  const ties = tiesOf(sc.ledger);
  // A file that is new since the check has nothing near it that anybody knows of: what stands in front of everything is shown for it.
  const near = (paths: readonly string[]): readonly string[] => [...new Set([...nearOf(ties, paths), ...(paths.some((p) => !ties.byPath.has(p)) ? ties.fronts : [])])];
  if (!codeOnly(f.cls) && !touched(sc, f, diffs)) return open("Nothing was changed for it.");

  const writers = [...new Set([...writersOf(r, f.no), ...(past ? sc.run.cursor.fix?.wrote ?? [] : [])])];
  // A file that is gone, or lost lines only, is a changed file with no line of its own.
  const changed = new Map([...diffs].map(([p, d]) => [p, d.added] as const));
  return closureOf({
    finding: f, rd: sc.rd, before, changed, writer: writers[0] ?? "", ask: readerNot(r, writers), now: r.now(),
    second: (first) => { const ask = readerNot(r, [...writers, first]); return ask && ((i) => ask({ ...i, doubt: true })); },
    near, exists: async (p) => sc.tree.some((e) => e.path === p),
    vulnerable: () => vulnerableAt(r, sc.rd, sc.tree, sc.run.id), found: () => foundAt(r, f), checked: readerFor(r, sc.run.sha), search: searchAt(r, sc.rd, sc.tree),
  });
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
    // Whatever still waits for a look got none, one of an earlier fix among them.
    if (!picks.has(f.no) && f.status !== "fixing") continue;
    if (f.status === "fixing") await store.patchFinding(run.id, f.no, { status: "still_open", why: withChecks(r, f.why || f.closure?.why || "It was not put right in this round.") }, { if: ["fixing"] });
    else if (f.status === "closed" && withChecks(r, "") && !f.why.includes(NOT_RUN)) await store.patchFinding(run.id, f.no, { why: withChecks(r, f.why) }, { if: ["closed"] });
  }
  await store.patchRun(run.id, { status: "checked", fixRound: run.fixRound + 1, version: run.version + 1, cursor: withAdded(run, await store.findings(run.id)) }, { if: ["fixing"], version: run.version });
}

/** Why one is open, for the job's report. The report is kept with the job, so a reader's own sentence about a hole is not in it: that one is on the finding. */
function whyWords(f: SafetyFinding): string {
  if (f.closure?.how === "model") return f.closure.state === "unsure" ? "nobody could say that it holds" : "another model could still get in";
  return f.why.replace(NOT_RUN, "").trim().replace(/\.$/, "") || "it was not put right";
}

/** "Closed: 3. Looks closed: 5. Changed, for you to look at: 7, 8. Still open: 9 (why)." "Closed" is what code alone can show; a reader's word is a reader's word. "" when the job had no findings. */
export async function fixLine(r: Run): Promise<string> {
  const safety = r.state.safety;
  if (!safety || safety.kind !== "fix") return "";
  const picks = new Set(safety.picks ?? []);
  const rows = (await storeOf(r).findings(safety.runId)).filter((f) => picks.has(f.no));
  const nos = (proven: boolean): string => rows.filter((f) => f.status === "closed" && isProven(f) === proven).map((f) => f.no).join(", ");
  const [closed, looks] = [nos(true), nos(false)];
  const left = rows.filter((f) => f.status === "still_open" || f.status === "fixing");
  const waits = (f: SafetyFinding): boolean => isChanged({ status: "still_open", closure: f.closure });
  const [changed, open] = [left.filter(waits).map((f) => f.no).join(", "), left.filter((f) => !waits(f))];
  return [closed ? `Closed: ${closed}.` : "", looks ? `Looks closed: ${looks}.` : "", changed ? `${LOOK_AT}: ${changed}.` : "", open.length ? `Still open: ${open.map((f) => `${f.no} (${whyWords(f).slice(0, 160)})`).join(", ")}.` : "", looks ? READ_FIRST : ""].filter(Boolean).join(" ");
}
