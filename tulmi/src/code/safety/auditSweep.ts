/**
 * THE STAGES OF THE AUDIT THAT ASK NO MODEL (audit.ts, docs/code-safety.md): the list of files, the rules over every one of them, the old commits, the packages.
 *
 * LIST pins the commit. Every entry of its tree gets a row before the pin is written, so a run with a commit always has all its rows.
 *
 * SWEEP goes through the archive once an advance and marks each file it ran the rules over. What the rules found is not written as it goes: the same flaw in
 * forty files is one finding, and which of them is the worst is known at the end. An advance that did not see all of the files itself goes through the
 * ones with something in them again, by the marks on their rows, and only then are the findings merged and written, once.
 *
 * HISTORY and PACKAGES go on where the cursor says, a part at a time.
 */
import { ConnectorError } from "../../connectors/state.js";
import { repoRef } from "../projects.js";
import { buildResolver } from "../project/graph.js";
import { isTestPath } from "../project/lang.js";
import { declaredDeps } from "../project/registry.js";
import { extractCore } from "../project/scan.js";
import { coreKindOf } from "../project/snapshot.js";
import type { CoreEntry } from "../project/types.js";
import type { Desk } from "./auditDesk.js";
import { withGaps } from "./auditDesk.js";
import { keep } from "./auditKeep.js";
import { merge } from "./gates.js";
import { kindIn, kindOf, LATE, newFile, plan, READ_KINDS, settleFacts, settleKind } from "./ledger.js";
import { forReader } from "./mask.js";
import { eachFile, type Wanted } from "./read.js";
import { knownLang } from "./sweep/entries.js";
import { sweepDeps } from "./sweep/deps.js";
import { sweepHistory } from "./sweep/history.js";
import { sweepFile } from "./sweep/index.js";
import { FACTS, FILES_MAX, RULE_FINDINGS_MAX, type Fact, type Gap, type NewFinding, type ProjectFacts, type SafetyFile, type UnreadCode } from "./types.js";

declare module "./types.js" {
  interface SafetyCursor {
    /** What the rules found and there was no room for. Counted anew by each sweep, so not one of those in `dropped`. */
    over?: number;
    /** A check that goes on and has files to fetch again: the sweep is done once more for them, and then this stage is next. */
    back?: Stage;
  }
}

const SWEEP_MS = 4 * 60_000;
const SAVE_EVERY = 200;
const CORE_MAX = 40;
/** Rows of the rules' share left free for old keys and packages, which come after. */
const ROOM_AFTER = 60;

/** Unread for want of any text: the rules cannot run on these either. */
const NO_TEXT: ReadonlySet<UnreadCode> = new Set<UnreadCode>(["binary", "submodule", "lfs", "link", "missing"]);

export const NOTHING_KNOWN = Object.fromEntries(FACTS.map((f) => [f, "unknown"])) as ProjectFacts;

// --------------------------------------------------------------------- list

/** Every file of the branch, each with its row. False: there is no commit to read. */
export async function list(d: Desk): Promise<boolean> {
  const p = d.r.deps.projects;
  const repo = repoRef(p, d.r.userId, d.r.project);
  let snap: Awaited<ReturnType<typeof p.github.snapshotTree>>;
  try {
    snap = await p.github.snapshotTree(repo, d.run.branch);
  } catch (err) {
    if (err instanceof ConnectorError && await p.github.repoIsEmpty(repo).catch(() => false)) return false;
    throw err;
  }
  const rows = snap.entries.filter((e) => e.type !== "tree").map((e) => newFile(d.run.id, e));
  // What a model may read comes before pictures and lists when there is not room for all, and what looks like a test after the rest of it.
  const over = rows.length - FILES_MAX;
  const first = (f: SafetyFile): number => (READ_KINDS.has(f.kind) ? 2 - Number(isTestPath(f.path)) : 0);
  if (over > 0) rows.sort((a, b) => first(b) - first(a) || (a.path < b.path ? -1 : 1));
  const files = rows.slice(0, FILES_MAX);

  // Rows of a list that was broken off, when the branch has moved since: what is no longer there is said to be so, and nothing had been read.
  const now = new Set(files.map((f) => f.path));
  const gone = (await d.files()).filter((f) => !now.has(f.path)).map((f): SafetyFile => ({ ...f, blobSha: "", unread: "missing", swept: false, leads: [], lens: {}, entries: [], imports: [] }));
  await d.save([...files, ...gone]);

  const gaps: Gap[] = [
    ...(snap.truncated ? [{ code: "tree_cut" as const, what: "", n: 1 }] : []),
    ...(over > 0 ? [{ code: "files_cap" as const, what: "", n: over }] : []),
  ];
  await d.patch({ sha: snap.headSha, stage: "sweep", gaps: withGaps(d.run.gaps, gaps) });
  await d.say(`Listed ${files.length} files`);
  return files.length > 0;
}

// ------------------------------------------------------------------- sweep

const isDue = (f: SafetyFile): boolean => !f.swept && !(f.unread && NO_TEXT.has(f.unread));
const wantedOf = (files: readonly SafetyFile[]): Map<string, Wanted> => new Map(files.map((f) => [f.path, { path: f.path, blobSha: f.blobSha, size: f.size }]));

/**
 * Manifests and compiler settings, for whose packages there are and what an import means. `words` are the packages for a model's eyes: only names that a manifest was seen to
 * declare, out of the masked file. A build file has passwords in it, and one word of it is no less a password for standing in a list.
 */
async function coreOf(d: Desk): Promise<{ core: Record<string, CoreEntry>; names: string[]; words: string }> {
  const files = await d.files();
  const at = files.filter((f) => !f.unread && coreKindOf(f.path)).sort((a, b) => a.path.split("/").length - b.path.split("/").length || (a.path < b.path ? -1 : 1)).slice(0, CORE_MAX);
  const { texts } = await d.texts(at.map((f) => f.path));
  const core: Record<string, CoreEntry> = {};
  const names = new Set<string>();
  const shown: Record<string, CoreEntry> = {};
  const told = new Set<string>();
  for (const f of at) {
    const text = texts.get(f.path);
    const kind = coreKindOf(f.path)!;
    if (text === undefined) continue;
    core[f.path] = { sha: f.blobSha, kind, data: extractCore(f.path, kind, text) };
    if (!MANIFESTS.has(kind)) continue;
    const masked = forReader(f.path, text)?.text;
    if (masked !== undefined) {
      shown[f.path] = { sha: f.blobSha, kind, data: masked === text ? core[f.path]!.data : extractCore(f.path, kind, masked) };
      for (const n of namesIn(shown[f.path]!.data as Record<string, unknown>)) told.add(n);
    }
    // The readers of the brain know the names in some of these. In the rest every word may be one: too many names only make less look proven.
    const known = namesIn(core[f.path]!.data as Record<string, unknown>);
    for (const n of known.length || READ_WELL.has(kind) ? known : text.split(/[^\w@./-]+/)) if (n) names.add(n);
  }
  for (const dep of declaredDeps(core)) names.add(dep.name);
  for (const dep of declaredDeps(shown)) told.add(dep.name);
  return { core, names: [...names], words: [...told].filter((n) => PACKAGE.test(n)).slice(0, 400).join(", ") };
}
/** A package's name in any of the languages. */
const PACKAGE = /^@?[\w.-]+(?:[/:][\w.-]+)*$/;
const READ_WELL: ReadonlySet<string> = new Set(["npm", "requirements", "pyproject", "pipfile", "gomod", "cargo", "pubspec"]);
const MANIFESTS: ReadonlySet<string> = new Set([...READ_WELL, "pysetup", "gemfile", "composer", "gradle", "maven", "swiftpm", "dotnet"]);

/** Every name a manifest's reading holds under a field of packages, whatever shape it has there. */
function namesIn(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of ["deps", "devDeps", "peerDeps", "dev", "requires"]) {
    for (const x of Array.isArray(data[k]) ? data[k] as unknown[] : []) {
      const name = typeof x === "string" ? x : Array.isArray(x) ? x[0] : x && typeof x === "object" ? Object.values(x)[0] : undefined;
      if (typeof name === "string") out.push(name);
    }
  }
  return out;
}

export const packagesOf = async (d: Desk): Promise<string> => (await coreOf(d)).words;

/** What the rules put on a row that has something in it, so that the last advance finds it again. A sure place marks it already. */
function marked(leads: SafetyFile["leads"], found: readonly NewFinding[]): SafetyFile["leads"] {
  const f = found[0];
  return !f || leads.some((l) => l.sure) ? leads : [...leads, { id: `found:${f.line}`, rule: f.rule ?? "found", cls: f.cls, line: f.line, sure: true }];
}

export async function sweep(d: Desk): Promise<void> {
  const files = await d.files();
  const { core, names } = await coreOf(d);
  const resolver = buildResolver(files.map((f) => f.path), core);
  const yes = new Set<Fact>(FACTS.filter((f) => d.run.cursor.facts?.[f] === "yes"));
  const found = new Map<string, NewFinding[]>();
  let batch: SafetyFile[] = [];
  let gaps: Gap[] = [];

  const flush = async (): Promise<void> => {
    if (!batch.length) return;
    // What a file showed about the project is kept before the mark that says the file is done.
    const facts = { ...NOTHING_KNOWN, ...Object.fromEntries([...yes].map((f) => [f, "yes" as const])) };
    await d.patch({ ...d.cursor({ facts }), ...(gaps.length ? { gaps: withGaps(d.run.gaps, gaps) } : {}) });
    await d.save(batch);
    batch = [];
    gaps = [];
  };

  const due = files.filter(isDue);
  const had = files.length - due.length;
  if (due.length) {
    let seen = 0;
    const { whole } = await eachFile(d.reader(), wantedOf(due), async (path, text, how) => {
      d.check();
      const f = d.byPath.get(path)!;
      if (text === null) {
        // Bytes too many to hold are not text the rules ran over, whatever their name says.
        f.unread = how.why === "too_big" || !how.why ? "missing" : how.why;
        if (f.kind === "secret") { const own = sweepFile(f, "", { resolver }).found; if (own.length) { found.set(path, own); f.leads = marked([], own); } }
      } else {
        // Before the rules run: what only the text can prove, that it is a test or somebody's rights, is kept on the row, and they go by it.
        f.kind = kindIn(f, text);
        const s = sweepFile(f, text, { resolver, odd: how.odd });
        Object.assign(f, { leads: [...marked(s.leads, s.found), ...(s.late ? [LATE] : [])], entries: s.entries, imports: s.imports, swept: true });
        f.heat = s.hot ? 2 : s.warm ? Math.max(1, f.heat) as SafetyFile["heat"] : f.heat;
        // What the text proves about who wrote it is kept on the row now: nobody has the text when the kinds are settled.
        if (settleKind(f, { minified: s.minified, header: s.header, importedByCode: false }) === "generated") f.kind = "generated";
        for (const x of s.facts) yes.add(x);
        if (s.found.length) found.set(path, s.found);
        // Of a file the rules did not get through, the row itself says it.
        if (s.cut && !s.late) gaps.push({ code: "leads_cap", what: path, n: s.cut });
      }
      batch.push(f);
      seen += 1;
      if (batch.length >= SAVE_EVERY) { await flush(); d.r.progress({ t: "said", text: `Looked over ${had + seen} of ${files.length} files`, at: d.r.now() }); }
      return !d.over(SWEEP_MS);
    });
    await flush();
    if (!whole) return;
  }

  // What earlier advances found: those files once more. In an advance of its own, so that none fetches the project twice.
  const before = files.filter((f) => !found.has(f.path) && f.leads.some((l) => l.sure));
  if (before.length) {
    if (due.length) return;
    await eachFile(d.reader(), wantedOf(before), async (path, text, how) => {
      d.check();
      const f = d.byPath.get(path)!;
      // What stood in it is on the list already, and people may have read it since.
      if (text === null && f.swept && d.run.cursor.back) return true;
      if (text === null && f.swept) {
        // It was there and now it cannot be had: what stood in it is not known any more, and the row may not say it was looked at.
        Object.assign(f, { unread: how.why && how.why !== "too_big" ? how.why : "missing", swept: false, leads: [] });
        return true;
      }
      // As the kind it was swept as the first time.
      const own = sweepFile({ ...f, kind: text === null ? kindOf({ path, type: "blob", size: f.size }) : kindIn(f, text) }, text ?? "", { resolver, odd: how.odd }).found;
      if (own.length) found.set(path, own);
      return true;
    });
  }
  const all = merge(files.flatMap((f) => found.get(f.path) ?? []));
  const listed = all.list.slice(0, RULE_FINDINGS_MAX - ROOM_AFTER);
  const dropped = all.cut + all.list.slice(listed.length).reduce((n, f) => n + 1 + (f.also?.length ?? 0), 0);
  const { back } = d.run.cursor;
  let over = dropped;
  if (back) {
    // The list has rows of readers in it by now, and some that somebody judged: what the rules see is held against those.
    over += (await keep(d, listed)).dropped - (d.run.cursor.dropped ?? 0);
  } else if (listed.length) {
    d.check();
    await d.r.renew();
    await d.store.putFindings(d.run.id, listed);
  }

  // Twice: what each file is has to stand before it can be said what the project has.
  const was = new Map(files.map((f) => [f.path, f.na]));
  const focus = new Set((d.run.threat?.journeys ?? []).flatMap((j) => j.paths));
  plan(files, NOTHING_KNOWN, { focus, shape: new Map() });
  const facts = settleFacts({ yes, files, knownLang, deps: names });
  plan(files, facts, { focus, shape: new Map(), ...(back ? { was } : {}) });
  await d.save(files);
  await d.patch({ stage: back ?? "history", ...d.cursor({ facts, over, back: undefined }) });
  await d.say(`Looked over ${files.length} files with the rules`);
}

// ----------------------------------------------------- old commits, packages

export async function history(d: Desk): Promise<void> {
  await d.files();
  const rd = d.reader();
  let page: number | null = d.run.cursor.historyPage ?? 1;
  while (page !== null && !d.over()) {
    d.check();
    const got: Awaited<ReturnType<typeof sweepHistory>> = await sweepHistory(rd, rd.github, d.run.branch, page, await d.store.findings(d.run.id));
    const { dropped } = await keep(d, got.found);
    const was = d.run.whole["secret.history"];
    const code = got.gap ?? was?.why;
    page = got.next;
    await d.patch({
      ...d.cursor({ historyPage: page ?? undefined, dropped }),
      whole: { ...d.run.whole, "secret.history": { state: page !== null ? "open" : code ? "gap" : "looked", n: (was?.n ?? 0) + got.seen, ...(code ? { why: code } : {}) } },
      ...(got.gap ? { gaps: withGaps(d.run.gaps, [{ code: got.gap, what: "", n: 1 }]) } : {}),
      ...(page === null ? { stage: "deps" as const } : {}),
    });
  }
}

export async function deps(d: Desk): Promise<void> {
  const files = await d.files();
  let at: number | null = d.run.cursor.depsAt ?? 0;
  while (at !== null && !d.over()) {
    d.check();
    const got: Awaited<ReturnType<typeof sweepDeps>> = await sweepDeps(d.r, d.reader(), files, at);
    const { dropped } = await keep(d, got.found);
    const was = d.run.whole["dep.known"];
    // A folder that could not be looked up is not made good by the next one that could.
    const mark = was?.state === "gap" ? { ...got.mark, state: "gap" as const, ...(was.why ? { why: was.why } : {}) } : got.mark;
    at = got.next;
    await d.patch({
      ...d.cursor({ depsAt: at ?? undefined, dropped }),
      whole: { ...d.run.whole, "dep.known": mark },
      ...(got.gaps.length ? { gaps: withGaps(d.run.gaps, got.gaps) } : {}),
      ...(at === null ? { stage: "threat" as const } : {}),
    });
  }
}
