/**
 * THE FIX JOB OF /safety: ITS FIRST TWO STEPS, AND WHAT EVERY WRITER IN IT IS TOLD (docs/code-safety.md).
 *
 *   setup   where each picked finding is now. Lines move and files are renamed after a check, so each is found again on the work branch; code that changed is looked at once
 *           before anyone is sent to fix it. Then the project's own checks, as for every job
 *   prep    what code does by itself (prep.ts: packages, keys). What is left is split by files (split.ts) and goes to helpers, or to this job alone
 *
 * WHAT IS WRONG IS IN ONE PLACE. The findings stay in their table and are read when a prompt is built (briefFor): the job's state, its task, the branch, the commits
 * and the helpers' orders have numbers and plain words only, because all of those are copied to where others read them.
 */
import { getConfig } from "../../config.js";
import { EndJob, LostClaim, type Run } from "../agent/run.js";
import type { Phase } from "../agent/types.js";
import { repoRef } from "../projects.js";
import { affordable, reserveOf } from "../team/budget.js";
import { leadWith } from "../team/lead.js";
import { validateSplit } from "../team/split.js";
import type { TeamPart } from "../team/types.js";
import { fileAt, followed, spanIn, spansIn } from "./changed.js";
import { closureOf } from "./closure.js";
import { noted, onBranch } from "./branch.js";
import { draftAgain } from "./hold.js";
import { keySeen } from "./keys.js";
import { spanHashOf } from "./mask.js";
import { prep } from "./prep.js";
import { eachFile, readerFor, type Wanted } from "./read.js";
import { foundAt, readerNot, searchAt, sinceChecked, vulnerableAt } from "./recheck.js";
import { ACCEPTANCE, filesOf, GOAL, groupsOf, offLimits, toSplit } from "./split.js";
import { safetyStore, type SafetyStore } from "./store.js";
import { withoutHidden } from "./sweep/bait.js";
import type { ClassId, SafetyFinding, SafetyRun, SafetyState } from "./types.js";
import { changedFirst, FIX_TASK, MOVED_ON } from "./words.js";

export const storeOf = (r: Run): SafetyStore => r.deps.safety ?? safetyStore();

/** Classes that code answers for alone, before and after: no model is told of one. */
export const codeOnly = (cls: ClassId): boolean => cls.startsWith("secret.") || cls === "dep.known";
/** Whether a finding is one a model works on. */
export const ours = (f: SafetyFinding): boolean => f.who === "xode" && !codeOnly(f.cls) && !!f.path && !offLimits(f.path);

const LOST = "I can't find it any more. Check again to be sure.";
const NOTHING_LEFT = "Nothing left to fix.";

declare module "./types.js" {
  interface SafetyState {
    /** Where a finding's place is now, by its number, when its lines are not what the check saw: the finding itself keeps the lines it was made from. */
    at?: Record<number, string>;
  }
}

// ---------------------------------------------------------------- the anchor

type Anchor = { state: "same" | "moved" | "changed" | "gone"; path?: string; line?: number };

/** The files of the branch with every finding that is not where it was, looked for once and for all of them. */
const looked = new WeakMap<Run, Promise<Map<number, { path: string; line: number }>>>();

/** Lines that are long enough to be somebody's own: a lone bracket is in every file. */
const TELLING = 12;
/** Places one finding may turn up at before nobody can say which of them is it. */
const SEEN_MAX = 20;

async function searchTree(r: Run): Promise<Map<number, { path: string; line: number }>> {
  const out = new Map<number, { path: string; line: number }>();
  const safety = r.state.safety!;
  const picks = new Set(safety.picks ?? []);
  const list = (await storeOf(r).findings(safety.runId)).filter((f) => picks.has(f.no) && f.path);
  const repo = repoRef(r.deps.projects, r.userId, r.project);
  const snap = await r.deps.projects.github.snapshotTree(repo, r.branch);
  const here = new Map(snap.entries.filter((e) => e.type === "blob").map((e) => [e.path, e]));
  // Only a file that is new or changed since can hold something that has moved: `res.json(item)` stands in every other one, and stood there before.
  const then = new Map((await storeOf(r).files(safety.runId)).map((f) => [f.path, f.blobSha]));
  for (const f of list) {
    if (here.has(f.path)) continue;
    // The very same file under another name, and not a copy that was there all along.
    const twins = [...here.values()].filter((e) => e.sha === f.blobSha && then.get(e.path) !== e.sha);
    if (twins.length === 1) out.set(f.no, { path: twins[0]!.path, line: f.line });
  }
  const rest = list.filter((f) => f.spanHash && !out.has(f.no));
  if (!rest.length) return out;
  const exts = new Set(rest.map((f) => /\.[^./]+$/.exec(f.path)?.[0] ?? ""));
  const wanted = new Map<string, Wanted>();
  for (const e of here.values()) if (exts.has(/\.[^./]+$/.exec(e.path)?.[0] ?? "") && (e.size ?? 0) <= 1024 * 1024 && then.get(e.path) !== e.sha) wanted.set(e.path, { path: e.path, blobSha: e.sha, size: e.size ?? 0 });
  const at = new Map<number, Array<{ path: string; line: number }>>();
  await eachFile(readerFor(r, snap.headSha), wanted, async (path, text) => {
    if (r.signal.aborted) throw new LostClaim();
    if (text === null) return true;
    for (const f of rest) {
      if (path === f.path || (at.get(f.no)?.length ?? 0) >= SEEN_MAX) continue;
      const line = spanIn(text, f, path);
      if (line === null || text.split("\n").slice(line - 1, line + (f.lineTo - f.line)).join("").replace(/\s/g, "").length < TELLING) continue;
      at.set(f.no, [...(at.get(f.no) ?? []), { path, line }]);
    }
    return true;
  });
  const run = await storeOf(r).run(safety.runId);
  const before = readerFor(r, run?.sha || snap.headSha);
  for (const f of rest) {
    const news: Array<{ path: string; line: number }> = [];
    for (const p of at.get(f.no) ?? []) { const was = await fileAt(before, p.path); if (was === null || (was && spansIn(was, f, p.path)?.length === 0)) news.push(p); }
    // In two places at once it is in neither: a guess here would send someone to the wrong one.
    if (news.length === 1) out.set(f.no, news[0]!);
  }
  return out;
}

/**
 * Where a finding is on the branch. `text`: its file there, null when there is none. Its line is followed through what changed in its file; the same words on another line are
 * another place. Only when its place is gone altogether is it looked for in other files.
 */
export async function anchor(r: Run, f: SafetyFinding, text: string | null): Promise<Anchor> {
  const at = text === null ? null : followed(f, (await foundAt(r, f)).text, text);
  if (at?.same) return { state: at.line === f.line ? "same" : "moved", path: f.path, line: at.line };
  if (!at?.sure) {
    const all = looked.get(r) ?? searchTree(r);
    looked.set(r, all);
    all.catch(() => looked.delete(r));
    const hit = (await all).get(f.no);
    if (hit) return { state: "moved", ...hit };
  }
  return at ? { state: "changed", path: f.path, line: at.line } : { state: "gone" };
}

// ------------------------------------------------------------------ setup

/** The picked findings, as the table has them. */
async function picked(r: Run): Promise<{ run: SafetyRun; list: SafetyFinding[] }> {
  const safety = r.state.safety!;
  const store = storeOf(r);
  const run = await store.run(safety.runId);
  if (!run) throw new EndJob("failed", "I can't find the check this fix is for. Nothing was changed.");
  const picks = new Set(safety.picks ?? []);
  return { run, list: (await store.findings(run.id)).filter((f) => picks.has(f.no)) };
}

export async function safetyFix(r: Run): Promise<void> {
  if (r.state.safety?.step === "prep") return prepStep(r);
  return setup(r);
}

async function setup(r: Run): Promise<void> {
  const s = r.state;
  const store = storeOf(r);
  await r.log.note("Finding each picked place again.");
  await r.deps.brain.ensureFresh(r.userId, r.projectId).catch(() => undefined);
  r.brain = await r.deps.brain.open(r.userId, r.projectId);
  s.repoEmpty = false;
  s.classification = { type: "bug_fix", difficulty: "medium", risk: "medium", needs: { web: false, exec: true, vision: false, indic: false }, language: "en", confidence: 1, signals: [] };

  const { run, list } = await picked(r);
  // What is picked is not closed, so the pull request of an earlier fix is a draft from here on. Its picks are noted with the job (seed.ts); one that was made another way gets it here.
  await draftAgain(r);
  // This is its first step: from here on a pick is one that was worked on, and does not go back to what it was (branch.ts untake).
  const { was: _w, ...cursor } = noted((await store.run(run.id)) ?? run, await store.findings(run.id), s.safety!.picks ?? [], r.branch);
  await store.patchRun(run.id, { cursor }, { if: ["fixing"] });
  const d = r.deps.projects;
  const head = await d.github.branchHead(repoRef(d, r.userId, r.project), r.branch);
  const rd = readerFor(r, head);
  const blobs = new Map((await d.github.snapshotTree(rd.repo, r.branch)).entries.map((e) => [e.path, e.sha]));
  // A server that died in the middle of this has some of them behind it.
  let changed = list.filter((f) => f.status === "closed" && f.closure?.sha === head).length;
  const again = new Set(s.safety!.again);
  /** Each is written only while it is as it was read: a job that was stopped in between has had its findings put right (view.ts). */
  const set = (f: SafetyFinding, patch: Partial<SafetyFinding>): Promise<unknown> => store.patchFinding(run.id, f.no, patch, { if: [f.status] });
  for (const f of list) {
    if (r.signal.aborted) throw new LostClaim();
    await r.renew();
    // Closed once, and its branch has moved on, or somebody asked for another look: the re-check looks, and nobody is sent to work on it before that.
    if (f.status === "fixing" && (f.closure?.state === "closed" || f.closure?.why === MOVED_ON)) { again.add(f.no); continue; }
    if (f.status === "closed" || f.status === "still_open" || f.status === "dismissed" || f.status === "yours_done") continue;
    if (f.who === "person") { await set(f, { status: "still_open", why: "This one is yours to do." }); continue; }
    if (codeOnly(f.cls)) { await codeOnlyNow(r, run, f, head); continue; }
    const text = await fileAt(rd, f.path);
    if (text === undefined) { await set(f, { status: "still_open", why: "I can't read its file here, so I can't change it." }); continue; }
    const at = await anchor(r, f, text);
    if (at.state === "gone") { await set(f, { status: "still_open", why: LOST }); continue; }
    // Its own line may stand as it was, and what stops it above it.
    if (head !== run.sha && (at.state === "changed" || (at.path === f.path && text !== (await foundAt(r, f)).text))) {
      const closed = await holdsNow(r, run, f, at, head);
      if (closed || at.state === "changed") changed += 1;
      if (closed) { await set(f, { status: "closed", closure: closed, why: "" }); continue; }
    }
    // The place, the file it was seen in and the print of its lines go together, or stay together: the re-check follows the one through the other.
    let to: Partial<SafetyFinding> = {};
    if (at.state === "moved") {
      const [path, line, lineTo] = [at.path!, at.line!, at.line! + Math.max(0, f.lineTo - f.line)];
      const there = path === f.path ? text : await fileAt(rd, path);
      to = { path, line, lineTo, blobSha: blobs.get(path) ?? f.blobSha, spanHash: f.spanHash && typeof there === "string" ? spanHashOf(path, there, line, lineTo) : f.spanHash };
    } else if (at.state === "changed") s.safety!.at = { ...s.safety!.at, [f.no]: `${at.path}:${at.line}` };
    await set(f, { status: "fixing", why: "", ...to });
  }
  if (again.size) s.safety!.again = [...again].sort((a, b) => a - b);

  await store.patchRun(run.id, { reason: changed ? changedFirst(changed) : "" }, { if: ["fixing"] });

  if (!(await picked(r)).list.some((f) => f.status === "fixing" && !again.has(f.no))) {
    s.work.doneSummary = NOTHING_LEFT;
    // Nobody is sent to work. An open pull request with all of its findings closed is looked at as it is: it can only be ready again for a head that was checked. So is what waits for a new look.
    s.safety!.whole = again.size > 0 || (s.pr !== undefined && onBranch((await store.run(run.id))!, r.branch, await store.findings(run.id)).every((f) => f.status === "closed"));
    if (s.safety!.whole) { s.safety!.prepped = true; s.safety!.step = "prep"; }
    s.phase = s.safety!.whole ? "baseline" : "report";
    await r.save();
    return;
  }
  s.safety!.step = "prep";
  s.phase = "baseline";
  await r.save();
}

/** A key or a package that may be gone from the branch by now: code sees that for itself. */
async function codeOnlyNow(r: Run, run: SafetyRun, f: SafetyFinding, head: string): Promise<void> {
  if (head === run.sha) return;
  const store = storeOf(r);
  const rd = readerFor(r, head);
  const text = await fileAt(rd, f.path);
  let gone = false;
  if (f.cls === "dep.known") {
    const snap = await rd.github.snapshotTree(rd.repo, r.branch);
    gone = (await closureOf({ finding: f, rd, before: rd, changed: new Map(), writer: "", ask: null, now: r.now(), vulnerable: () => vulnerableAt(r, rd, snap.entries, run.id) })).state === "closed";
  } else if (text === null) {
    await store.patchFinding(run.id, f.no, { status: "still_open", why: LOST }, { if: [f.status] });
    return;
  } else if (text !== undefined && f.cls === "secret.code") {
    const found = await foundAt(r, f);
    if (found.text === text) return;
    const snap = await rd.github.snapshotTree(rd.repo, r.branch);
    gone = (await keySeen(f, found, { path: f.path, text }, { texts: new Map([[f.path, text]]), changed: new Map() }, searchAt(r, rd, snap.entries))).state === "gone";
  }
  if (gone) await store.patchFinding(run.id, f.no, { status: "closed", why: "", closure: { state: "closed", how: "rule", sha: head, path: f.path, line: f.line, why: "It was gone from the branch already.", at: r.now() } }, { if: [f.status] });
}

/** Code that changed since the check: one look, with the same proof as after a fix. null: it is still to be fixed. */
async function holdsNow(r: Run, run: SafetyRun, f: SafetyFinding, at: Anchor, head: string) {
  const rd = readerFor(r, head);
  const { before, near, tree, diffs } = await sinceChecked(r, run, f, rd);
  const changed = new Map([...diffs].map(([p, d]) => [p, d.added] as const));
  const c = await closureOf({
    finding: f, rd, before, changed, writer: "", ask: readerNot(r, []), second: (first) => readerNot(r, [first]), now: r.now(), near, exists: async (p) => tree.some((e) => e.path === p),
    found: () => foundAt(r, f), checked: before,
  });
  return c.state === "closed" ? { ...c, path: c.path ?? at.path } : null;
}

// ------------------------------------------------------------------- prep

async function prepStep(r: Run): Promise<void> {
  const s = r.state;
  const safety = s.safety!;
  const store = storeOf(r);
  // Closed before anything was pushed here: the re-check looks at it again, and nobody works on it.
  const waits = (f: SafetyFinding): boolean => !!safety.again?.includes(f.no);
  if (!safety.prepped) {
    await prep(r, (await picked(r)).list.filter((f) => f.status === "fixing" && !waits(f)));
    safety.prepped = true;
    await r.save();
  }
  const { run, list } = await picked(r);
  const todo = list.filter((f) => f.status === "fixing" && ours(f) && !waits(f));
  // Nothing in this job's words says where to look: the list does.
  Object.assign(s.work, { hints: "", look: "", direction: "", scopeHints: [] });

  if (!todo.length) {
    // Nothing to work on, and something to look at.
    if (!s.commits.length && safety.again?.length) safety.whole = true;
    if (!s.commits.length && !safety.whole) s.work.doneSummary = "There was nothing here I could put right by myself.";
    s.phase = s.commits.length || safety.whole ? "verify" : "report";
    await r.save();
    return;
  }

  const tree = await r.brain.paths(20_000).catch(() => [] as string[]);
  const tests = new Map<string, string[]>();
  for (const p of new Set(todo.flatMap((f) => filesOf(f, () => [])))) tests.set(p, await r.brain.testsFor(p).catch(() => []));
  // What is no part's is this job's own: after the helpers it is still open, and the next round is for it.
  const groups = groupsOf(todo, { testsFor: (p) => tests.get(p) ?? [], tree }).filter((g) => g.part);
  if (groups.length > 1 && getConfig().CODE_TEAM && r.deps.team && r.deps.jobs.createJob) {
    const split = validateSplit(toSplit(groups), { files: tree });
    const job = await r.job();
    if (split.ok && affordable(job.budgetPaise - job.spentPaise, reserveOf(job.budgetPaise), split.parts.length).ok) {
      safety.parts = Object.fromEntries(groups.map((g, i) => [i + 1, g.findings]));
      for (const [i, g] of groups.entries()) for (const no of g.findings) await store.patchFinding(run.id, no, { part: i + 1 });
      await leadWith(r, { parts: split.parts, goal: `${FIX_TASK}.`, reason: `The work is in ${groups.length} places that do not share a file.` });
      return;
    }
  }
  s.task = SOLO_TASK;
  s.phase = "work" satisfies Phase;
  await r.save();
}

/** One job's own orders: the words a helper gets, without a part. */
const SOLO_TASK = [`${FIX_TASK}. ${GOAL}`, `You are done when:\n${ACCEPTANCE.map((a) => `- ${a}`).join("\n")}`].join("\n\n");

// ------------------------------------------------------------------ the brief

const BRIEF_CHARS = 8_000;
const briefs = new WeakMap<Run, Map<string, Promise<string>>>();
/** After a re-check the list is another one. */
export const forgetBrief = (r: Run): void => { briefs.delete(r); };

const stop = (t: string): string => { const x = withoutHidden(t).replace(/\s+/g, " ").trim(); return !x || /[.!?]$/.test(x) ? x : `${x}.`; };

function itemOf(f: SafetyFinding, again: boolean, at: string): string {
  const way = f.trail.length ? ` The way there: ${f.trail.map((t) => `${t.path}:${t.line}`).join(", ")}.` : "";
  const also = f.also.length ? ` The same at: ${f.also.join(", ")}. Every one of them has to hold.` : "";
  const why = f.why || f.closure?.why || "";
  return `Finding ${f.no}, ${at}. ${stop(f.how)} What must be true afterwards: ${stop(f.must)}${f.fix ? ` One way to do it: ${stop(f.fix)}` : ""}${way}${also}${again && why ? ` Still open: ${stop(why)}` : ""}`;
}

export function briefFor(r: Run, picks?: readonly number[]): Promise<string> {
  const safety = r.state.safety;
  if (!safety || safety.kind === "audit") return Promise.resolve("");
  const own = picks ?? safety.picks ?? [];
  const key = `${picks ? "for a reader" : ""}|${safety.recheckedSha ?? ""}|${safety.round ?? 0}|${own.join(",")}`;
  const mine = briefs.get(r) ?? new Map<string, Promise<string>>();
  briefs.set(r, mine);
  let p = mine.get(key);
  if (!p) {
    p = writeBrief(r, safety, new Set(own), !picks);
    mine.set(key, p);
    p.catch(() => mine.delete(key));
  }
  return p;
}

async function writeBrief(r: Run, safety: SafetyState, own: ReadonlySet<number>, writer: boolean): Promise<string> {
  const again = safety.kind === "fix" && !!safety.recheckedSha;
  const list = (await storeOf(r).findings(safety.runId)).filter((f) => own.has(f.no) && f.status === "fixing" && ours(f) && !safety.again?.includes(f.no)
    // After a re-check only what is open is work. The rest waits for the person, and is left as it is.
    && !(writer && again && f.closure?.state === "unsure" && f.closure.sha === safety.recheckedSha));
  if (!list.length) return "";
  // A lead's helpers have been over them: it keeps them true while it makes the whole hold together.
  const done = writer && !again && !!r.state.team;
  const out = done ? ["These were worked on already. Each of them has to stay true."] : [];
  let room = BRIEF_CHARS - out.join("\n").length - 300;
  const left: number[] = [];
  for (const f of list) {
    const item = itemOf(f, again, safety.at?.[f.no] ?? `${f.path}:${f.line}`);
    if (item.length > room) { left.push(f.no); continue; }
    room -= item.length + 1;
    out.push(item);
  }
  if (left.length) out.push(`Not shown for want of room, and still to be done: ${left.join(", ")}.`.slice(0, 280));
  return out.join("\n");
}

/** What a helper's state is given of the lead's: which findings are its own, as numbers. */
export function partSafety(s: SafetyState, p: Pick<TeamPart, "id">): SafetyState {
  return { v: 1, kind: "part", runId: s.runId, picks: [...(s.parts?.[p.id] ?? [])], round: s.round ?? 0, ...(s.at ? { at: s.at } : {}) };
}
