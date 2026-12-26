/**
 * WHAT CAME WITH A FIX (docs/code-safety.md). A change that closes one way in can open another, and the people who asked for it would never look there. So the files a
 * fix changed are gone over once more: every rule, and a reader through every lens, who is not of the family that wrote them. Both are held to what the check itself is held to
 * (gates.ts): a file counts as read when the end mark of every part of it came back, every class was ruled on, and the flaw that was planted was seen. Less than that is not
 * read, and the pull request stays a draft.
 *
 * What was there before the change is not the change's doing: a finding counts here only when it stands on a line the branch wrote, or close to where it took something out.
 */
import { LostClaim, type Run } from "../agent/run.js";
import { familyOf, tierTable } from "../brain/tiers.js";
import { buildResolver } from "../project/graph.js";
import { askHunt, trips } from "./ask.js";
import { nearOf, tiesOf } from "./card.js";
import { fileAt, filesAt, followed, type Diff } from "./changed.js";
import { asFinding, merge, readHunt } from "./gates.js";
import { asideOf, close, kindIn, newFile, plan, READ_KINDS } from "./ledger.js";
import { fillPack, halve, keepFiles, nextPacks, type PlannedPack } from "./pack.js";
import type { RepoReader } from "./read.js";
import { ROTATE } from "./sweep/say.js";
import { sweepFile } from "./sweep/index.js";
import { FACTS, type ClassId, type NewFinding, type ProjectFacts, type SafetyFile, type SafetyFinding, type SafetyRun } from "./types.js";

/** Characters of changed files that are read. More than that, and the rest is seen by the rules alone: then the change was not read. */
const READ_CHARS = 70_000;
/** The most calls one pass makes: the files, what was not answered, and what the reader was not sure of. */
const CALLS_MAX = 6;
/** How far from a line that was taken out a flaw is the taking-out's doing. */
const CUT_NEAR = 30;

export interface FreshInput {
  run: SafetyRun; rd: RepoReader; before: RepoReader;
  /** The files the branch changed, with how; a file that is gone is left out. */
  diffs: ReadonlyMap<string, Diff>;
  /** Every file of the branch, with its blob. */
  tree: ReadonlyArray<{ path: string; type: string; sha: string; size?: number }>;
  ledger: readonly SafetyFile[];
  known: readonly SafetyFinding[];
  /** The models that wrote the change. */
  writers: readonly string[];
}

/** The new findings of the changed files, and whether all of them were read: true also when there is nothing in them for a reader. */
export async function cameWith(r: Run, x: FreshInput): Promise<{ found: NewFinding[]; read: boolean }> {
  const paths = [...x.diffs.keys()];
  if (!paths.length) return { found: [], read: true };
  const texts = await filesAt(x.rd, paths);
  const resolver = buildResolver(x.tree.filter((e) => e.type === "blob").map((e) => e.path), {});
  const byPath = new Map(x.tree.map((e) => [e.path, e]));

  const rows = new Map(x.ledger.map((f) => [f.path, structuredClone(f)]));
  const shape = new Map<string, { minified: boolean; header: boolean }>();
  const all: NewFinding[] = [];
  const olds = new Map<string, string>();
  /** One that is there and cannot be read. */
  let blind = false;
  for (const path of paths) {
    const text = texts.get(path);
    const e = byPath.get(path);
    if (text === undefined || !e) { if (e) blind = true; continue; }
    const row = newFile(x.run.id, e);
    row.kind = kindIn(row, text);
    const got = sweepFile(row, text, { resolver });
    const before = await fileAt(x.before, path);
    if (typeof before === "string") olds.set(path, before);
    const had = new Set(typeof before === "string" ? sweepFile(row, before, { resolver }).found.map((f) => f.fp) : []);
    all.push(...got.found.filter((f) => !had.has(f.fp) && !f.rule?.endsWith(ROTATE)));
    rows.set(path, { ...row, entries: got.entries, imports: got.imports, leads: got.leads, swept: true, heat: 1 });
    shape.set(path, { minified: got.minified, header: got.header });
  }

  const facts = x.run.cursor.facts ?? (Object.fromEntries(FACTS.map((f) => [f, "unknown"])) as ProjectFacts);
  const files = [...rows.values()].filter((f) => byPath.has(f.path));
  plan(files, facts, { focus: new Set(), shape });
  const claimed = await readAll(r, x, paths, files, texts);
  all.push(...claimed.found);

  const lines = new Map(x.known.map((k) => [k, placesOf(k, texts.get(k.path), olds.get(k.path) ?? null)]));
  const own = all.filter((f) => f.severity !== "know" && isNew(f, x.diffs) && !x.known.some((k) => sameFlaw(k, f, lines.get(k)!)));
  return { found: merge(own).list, read: claimed.read && !blind };
}

/** On a line the branch wrote, its trail included, or near where something was taken out of its file. */
function isNew(f: NewFinding, diffs: ReadonlyMap<string, Diff>): boolean {
  const d = diffs.get(f.path);
  if (!d) return f.trail.some((t) => diffs.get(t.path)?.added.has(t.line));
  for (let l = f.line; l <= Math.max(f.line, f.lineTo); l++) if (d.added.has(l)) return true;
  return f.line === 0 || d.cut.some((l) => Math.abs(l - f.line) <= CUT_NEAR) || f.trail.some((t) => diffs.get(t.path)?.added.has(t.line));
}

/** The lines a known finding stands on in the file as it is now. Empty: nobody can tell, and then it hides nothing. */
function placesOf(k: SafetyFinding, now: string | undefined, before: string | null): { from: number; to: number } | null {
  if (now === undefined) return null;
  const n = Math.max(0, k.lineTo - k.line);
  const here = followed(k, null, now);
  if (here.same) return { from: here.line, to: here.line + n };
  if (before === null || !followed(k, null, before).same) return null;
  const at = followed(k, before, now);
  return at.sure ? { from: at.line, to: at.line + (at.same ? n : 0) } : null;
}

/**
 * A flaw that is on the list already. One the person set aside, or that was proven wrong, is only itself: a new hole of its kind in the same file is a new hole. One that is
 * still open is known by its lines, wherever they are now. One that was closed is no reason to look away.
 */
const sameFlaw = (k: SafetyFinding, f: NewFinding, at: { from: number; to: number } | null): boolean =>
  k.fp === f.fp || (!["closed", "refuted", "dismissed"].includes(k.status) && k.path === f.path && (k.cls === f.cls || (!!k.rule && k.rule === f.rule)) && !!at && f.line <= at.to && Math.max(f.line, f.lineTo) >= at.from);

/** The reader's pool without the writers' families. null: nobody is left in it. */
function readerPool(r: Run, writers: readonly string[]): { ctx: ReturnType<Run["model"]>; models: string[]; kin: ReadonlySet<string> } | null {
  const m = r.model();
  const tiers = m.gateway?.tiers ?? tierTable();
  const kin = new Set(writers.filter(Boolean).map(familyOf));
  // Who reads code, and when all of those are of the writers' kin, who reviews.
  const models = [tiers.code, tiers.review].map((t) => t.models.filter((x) => !kin.has(familyOf(x)))).find((l) => l.length) ?? [];
  return models.length ? { ctx: { ...m, gateway: { ...m.gateway, tiers: { ...tiers, code: { ...tiers.code, models } } } }, models, kin } : null;
}

async function readAll(r: Run, x: FreshInput, paths: readonly string[], files: SafetyFile[], texts: Map<string, string>): Promise<{ found: NewFinding[]; read: boolean }> {
  const changed = new Set(paths);
  const mine = files.filter((f) => changed.has(f.path) && READ_KINDS.has(f.kind));
  if (!mine.length) return { found: [], read: true };
  let room = READ_CHARS;
  let whole = true;
  let own: SafetyFile[] = [];
  for (const f of mine.sort((a, b) => b.heat - a.heat || a.size - b.size)) {
    if (f.unread || !texts.has(f.path) || f.size > room) { whole = false; continue; }
    room -= f.size;
    own.push(f);
  }
  const pool = readerPool(r, x.writers);
  if (!own.length || !pool) return { found: [], read: false };

  const byPath = new Map(files.map((f) => [f.path, f]));
  const near = nearOf(tiesOf(files), own.map((f) => f.path));
  const all = new Map([...texts, ...(await filesAt(x.rd, near))]);
  const tree = new Set(x.tree.filter((e) => e.type === "blob").map((e) => e.path));
  const aside = asideOf(files);
  const entries = files.flatMap((f) => f.entries.map((e) => ({ ...e, path: f.path })));
  const found: NewFinding[] = [];
  let halves: PlannedPack[] = [];
  let turn = 0;

  for (let calls = 0; calls < CALLS_MAX; calls++) {
    const next = halves.shift() ?? nextPacks(own, { max: 1, seed: x.run.sha })[0];
    if (!next) return { found, read: whole && own.every((f) => !Object.values(f.lens).some((m) => m && (m.done.length < m.need || m.unsure || m.gap))) };
    const todo = { ...next, near };
    const { pack } = fillPack(todo, all, x.run, byPath);
    if (!pack.files.some((f) => !f.planted)) break;
    const got = await askHunt(pool.ctx, pack, { model: pool.models[turn % pool.models.length]! });
    if (!got.ok) {
      if (got.reason === "aborted") throw new LostClaim();
      if (got.reason === "cut") { const parts = halve(next); if (!parts.length) break; halves = [...parts, ...halves]; continue; }
      if (got.reason === "down" && turn < pool.models.length) { turn += 1; continue; }
      const bad = got.reason === "secret" ? new Set(trips(pack.files)) : new Set<string>();
      if (bad.size) {
        // The others are read all the same, for what may be in them.
        whole = false;
        own = own.filter((f) => !bad.has(f.path));
        halves = halves.flatMap((p) => keepFiles(p, (path) => !bad.has(path)) ?? []);
        continue;
      }
      // No money, nobody there, or a key in what would be shown: it stays unread.
      break;
    }
    // Whichever way the gateway went: an answer of a writer's kin is no answer.
    if (pool.kin.has(familyOf(got.model))) break;
    const res = readHunt(pack, got.value, got.model);
    const doubt = new Map<string, ClassId[]>();
    for (const c of res.claims) {
      const f = asFinding(c, { pack, texts: all, tree, entries, model: got.model, aside });
      if (!("dropped" in f)) { found.push(f); continue; }
      const file = pack.files.find((y) => y.n === c.n);
      if (file && !file.planted && f.dropped !== "a class the rules answer for" && f.dropped !== "reported by the rules") doubt.set(`${file.path}\0${file.window}`, [...(doubt.get(`${file.path}\0${file.window}`) ?? []), c.cls]);
    }
    if (pack.files.some((f) => f.held)) whole = false;
    if (res.lost) whole = false;
    for (const c of res.closed) close(byPath.get(c.path)!, c.lens, c.window, { model: got.model, depth: pack.depth, unsure: [...new Set([...c.unsure, ...(doubt.get(`${c.path}\0${c.window}`) ?? [])])] });
    // What proves nothing is asked of the next one, and so is what this one was not sure of.
    turn += 1;
  }
  return { found, read: false };
}
