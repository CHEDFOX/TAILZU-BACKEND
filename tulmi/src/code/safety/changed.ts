/**
 * WHAT A FIX CHANGED, AND WHERE A FINDING IS NOW (docs/code-safety.md): for the re-check, which believes only a line this branch added or changed.
 *
 *   baseOf, changedPaths   the commit the work branch was cut from, and the files that are different since
 *   fileAt(rd, path)       one file at one commit, read once. null: it is not there. undefined: it is there and cannot be read
 *   diffOf(before, after)  the lines that are new in `after`, and where a line of `before` stands in it
 *   spanIn(text, f)        the line where a finding's own lines stand in a text, by their hash, when they stand there once
 *   followed(...)          where a finding's line is in another version of its file: by the change itself, and never by a look-alike somewhere else
 */
import { ConnectorError } from "../../connectors/state.js";
import type { Run } from "../agent/run.js";
import { fileDiff } from "../team/diff.js";
import { maskedLines, spanHashOf } from "./mask.js";
import type { RepoReader } from "./read.js";
import type { SafetyFinding } from "./types.js";

// ----------------------------------------------------------------- the files

const held = new WeakMap<RepoReader, Map<string, Promise<string | null | undefined>>>();
/** The texts whose line ends are not plain, as they are: what is written back has to have its own. */
const asWritten = new WeakMap<RepoReader, Map<string, string>>();
/** There, and not a text one can read here. */
const NOT_TEXT = new Set(["binary_file", "too_large", "not_a_file"]);

/** Line ends made plain, as in every text a finding was made from (read.ts). */
export const plainEnds = (text: string): string => text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");

export function fileAt(rd: RepoReader, path: string): Promise<string | null | undefined> {
  const mine = held.get(rd) ?? new Map<string, Promise<string | null | undefined>>();
  held.set(rd, mine);
  let p = mine.get(path);
  if (!p) {
    p = (async () => {
      rd.signal.throwIfAborted();
      try {
        const { text } = await rd.github.readFile(rd.repo, rd.sha, path);
        const plain = plainEnds(text);
        if (plain !== text) asWritten.set(rd, (asWritten.get(rd) ?? new Map<string, string>()).set(path, text));
        return plain;
      } catch (err) {
        if (err instanceof ConnectorError && err.code === "not_found") return null;
        if (err instanceof ConnectorError && NOT_TEXT.has(err.code)) return undefined;
        throw err;
      }
    })();
    mine.set(path, p);
    // A read that failed is asked again the next time.
    p.catch(() => mine.delete(path));
  }
  return p;
}

/** A new text of a file with the line ends the file has: each line that was there keeps its own, a new one gets what most of them have. A change of one line is then one line. */
export function withEnds(rd: RepoReader, path: string, text: string): string {
  const raw = asWritten.get(rd)?.get(path);
  if (raw === undefined) return text;
  const body = raw.replace(/^\ufeff/, "");
  const ends = body.match(/\r\n|\r|\n/g) ?? [];
  const many = ["\n", "\r\n", "\r"].map((e) => ({ e, n: ends.reduce((n, x) => n + (x === e ? 1 : 0), 0) })).sort((a, b) => b.n - a.n)[0]!.e;
  const lines = text.split("\n");
  const own = new Array<string>(lines.length).fill(many);
  if (ends.some((e) => e !== many)) { const d = diffOf(plainEnds(raw), text); ends.forEach((e, i) => { const to = d.now(i + 1); if (to.same) own[to.line - 1] = e; }); }
  return (raw.startsWith("\ufeff") ? "\ufeff" : "") + lines.map((l, i) => (i < lines.length - 1 ? l + own[i]! : l)).join("");
}

const AT_ONCE = 6;

/** Several files at one commit; only those that are there and can be read. */
export async function filesAt(rd: RepoReader, paths: Iterable<string>): Promise<Map<string, string>> {
  const list = [...new Set(paths)].filter(Boolean);
  const out = new Map<string, string>();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, async () => {
    while (next < list.length) {
      const path = list[next++]!;
      const text = await fileAt(rd, path);
      if (typeof text === "string") out.set(path, text);
    }
  }));
  return out;
}

/** The commit the work branch was cut from: what was there before any fix, this job's or an earlier one's on the same branch. */
export async function baseOf(r: Run, fallback: string): Promise<string> {
  const row = await r.deps.projects.store.getBranch(r.projectId, r.branch).catch(() => null);
  return row?.baseSha || r.state.baseSha || fallback;
}

/** The files that are different on the branch: what this job committed, and what GitHub says of the whole branch (an earlier job's work is in it too). */
export async function changedPaths(r: Run, rd: RepoReader): Promise<string[]> {
  const all = new Set(r.state.committedPaths ?? []);
  try { for (const f of (await rd.github.compare(rd.repo, r.branch)).files) all.add(f.path); } catch (err) { if (!(err instanceof ConnectorError)) throw err; }
  return [...all].sort();
}

// ----------------------------------------------------------------- the lines

export interface Diff {
  /** Lines of `after` that are new or changed, from 1. */
  added: Set<number>;
  /** Where lines were taken out and nothing written instead: the line of `after` that follows. */
  cut: number[];
  /** Where a line of `before` stands in `after`. `same`: it is that very line; else it was replaced or taken out, and this is what stands in its place, or nearest. `like`: how much of its words what stands there has; 1 for one line written in the place of one. */
  now(line: number): { line: number; same: boolean; like: number };
  /** The new lines that stand where a line of `before` was taken out. */
  put(line: number): number[];
}

const wordsOf = (l: string): Set<string> => new Set(l.match(/[A-Za-z_$][\w$]*|\d+/g) ?? []);
function likeness(a: string, b: string): number {
  const x = wordsOf(a), y = wordsOf(b);
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.max(1, x.size + y.size - n);
}

export function diffOf(before: string | null, after: string | null): Diff {
  const added = new Set<number>();
  const b = before === null || before === "" ? [] : before.split("\n");
  const a = after === null || after === "" ? [] : after.split("\n");
  const last = Math.max(1, a.length);
  const moved = new Map<number, number>();
  /** Runs of lines taken out, each with the new lines that stand in their place. */
  const runs: Array<{ from: number; to: number; at: number; put: number[] }> = [];
  let shift = 0;
  /** From this line of `before` on, a line is where `shift` says, until the next hunk. */
  const steady: Array<{ from: number; shift: number }> = [{ from: 1, shift: 0 }];
  const lines = fileDiff({ path: "f", before, after }).split("\n");
  for (let i = 2; i < lines.length; i++) {
    const m = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(lines[i]!);
    if (!m) continue;
    let was = Number(m[1]) + (Number(m[2]) === 0 ? 1 : 0);
    let is = Number(m[3]) + (Number(m[4]) === 0 ? 1 : 0);
    let oldLeft = Number(m[2]), newLeft = Number(m[4]);
    let run: (typeof runs)[number] | null = null;
    while (oldLeft > 0 || newLeft > 0) {
      const sign = lines[++i]?.[0];
      if (sign === "-") {
        run ??= { from: was, to: was, at: is, put: [] };
        run.to = was; was++; oldLeft--;
      } else if (sign === "+") {
        run ??= { from: was, to: was - 1, at: is, put: [] };
        run.put.push(is); added.add(is); is++; newLeft--;
      } else {
        if (run) { runs.push(run); run = null; }
        moved.set(was, is); was++; is++; oldLeft--; newLeft--;
      }
    }
    if (run) runs.push(run);
    shift = is - was;
    steady.push({ from: was, shift });
  }
  return {
    added, cut: runs.filter((x) => x.to >= x.from && !x.put.length).map((x) => Math.min(last, x.at)),
    put: (line) => (moved.has(line) ? [] : runs.find((x) => x.from <= line && line <= x.to)?.put ?? []),
    now(line) {
      const exact = moved.get(line);
      if (exact !== undefined) return { line: exact, same: true, like: 1 };
      const run = runs.find((x) => x.from <= line && line <= x.to);
      if (run) {
        const text = b[line - 1] ?? "";
        const best = run.put.map((n) => ({ n, s: likeness(text, a[n - 1] ?? "") })).sort((x, y) => y.s - x.s || x.n - y.n)[0];
        return { line: Math.min(last, best && best.s > 0 ? best.n : run.put[0] ?? run.at), same: false, like: run.from === run.to && run.put.length === 1 ? 1 : best?.s ?? 0 };
      }
      let by = 0;
      for (const s of steady) if (s.from <= line) by = s.shift;
      return { line: Math.min(last, Math.max(1, line + by)), same: true, like: 1 };
    },
  };
}

/** A file of more lines than this is data, and nobody looks through it for a few of them. */
const LINES_MAX = 100_000;

/** Every line where the finding's own lines stand in this text. null: the text holds more than anyone can look through. */
export function spansIn(text: string, f: Pick<SafetyFinding, "path" | "line" | "lineTo" | "spanHash">, path = f.path): number[] | null {
  if (!f.spanHash) return [];
  const n = Math.max(1, f.lineTo - f.line + 1);
  const lines = maskedLines(path, text);
  if (!lines || lines.length > LINES_MAX) return null;
  // The same lines have the same hash: each is made once, however often they stand there.
  const seen = new Map<string, boolean>();
  const out: number[] = [];
  for (let i = 1; i + n - 1 <= lines.length; i++) {
    const own = n === 1 ? lines[i - 1]! : lines.slice(i - 1, i - 1 + n).join("\n");
    let is = seen.get(own);
    if (is === undefined) { is = spanHashOf(path, text, i, i + n - 1) === f.spanHash; seen.set(own, is); }
    if (is) out.push(i);
  }
  return out;
}

/** The line where they stand, when they stand there once: `res.json(item)` is in every handler of a file, and the one that is left when the finding's own was reworded is somebody else's. */
export function spanIn(text: string, f: Pick<SafetyFinding, "path" | "line" | "lineTo" | "spanHash">, path = f.path): number | null {
  const all = spansIn(text, f, path);
  return all?.length === 1 ? all[0]! : null;
}

/** Less of its words than this, and what stands where a line was is another line. */
const LIKE = 0.4;

/**
 * Where a finding's line is in `text`, another version of the file it was found in. `found`: that file, null when nobody has it any more. `same`: its lines stand there as they were.
 * `sure`: what is said is where it is; else its place was written anew and nobody can tell what became of it. `sink`: what does the harm in its class, by name: when one line
 * became several, the one that has that name yet is the one.
 */
export function followed(f: Pick<SafetyFinding, "path" | "line" | "lineTo" | "spanHash">, found: string | null, text: string, path = f.path, sink?: RegExp): { line: number; same: boolean; sure: boolean } {
  const n = Math.max(0, f.lineTo - f.line);
  const last = Math.max(1, text.split("\n").length);
  if (found === null) {
    // Without the file it was found in, only its very place can speak for it.
    const there = !!f.spanHash && f.lineTo <= last && spanHashOf(path, text, f.line, f.line + n) === f.spanHash;
    return { line: Math.min(f.line, last), same: there, sure: there };
  }
  if (found === text) return { line: Math.min(f.line, last), same: true, sure: true };
  const d = diffOf(found, text);
  const to = d.now(f.line);
  const [then, now] = [found.split("\n"), text.split("\n")];
  const heads = headsOf(then, f.line);
  // The same line in another function is another one's: a diff takes the two for one when what is around them is alike.
  if (to.same) {
    const own = new Set(headsOf(now, to.line));
    if (!heads.every((h) => own.has(d.now(h).line))) {
      const line = Math.min(last, d.now(heads[0]!).line + f.line - heads[0]!);
      return { line, same: false, sure: likeness(then[f.line - 1]!, now[line - 1]!) >= LIKE };
    }
  }
  let whole = to.same;
  for (let i = 1; i <= n && whole; i++) { const x = d.now(f.line + i); whole = x.same && x.line === to.line + i; }
  if (whole) return { line: to.line, same: true, sure: true };
  // It went elsewhere in its file as it was: only when there is one of it, before and after, and nothing like it stands in its place. A line that was reworded has not gone
  // anywhere, and the one like it in a new function is another one's.
  const moved = !to.same && to.like < LIKE && spanIn(found, f) === f.line ? spanIn(text, f, path) : null;
  if (moved !== null && headsOf(now, moved).map((h) => now[h - 1]!.trim()).join("\n") === heads.map((h) => then[h - 1]!.trim()).join("\n")) return { line: moved, same: true, sure: true };
  if (sink && !to.same) {
    const names = [...wordsOf(then[f.line - 1] ?? "")].filter((w) => sink.test(w));
    const hits = d.put(f.line).filter((l) => { const own = wordsOf(now[l - 1]!); return names.some((w) => own.has(w)); });
    if (hits.length === 1) return { line: hits[0]!, same: false, sure: true };
  }
  // What a name was given is what the same name is given now.
  const name = to.same ? "" : givenOn(then[f.line - 1] ?? "");
  if (name) {
    const hits = d.put(f.line).filter((l) => givenOn(now[l - 1]!) === name);
    if (hits.length === 1) return { line: hits[0]!, same: false, sure: true };
  }
  return { line: to.line, same: false, sure: to.same || to.like >= LIKE };
}
/** The lines a line stands under, by how far they are set in: its block's first, its function's or its class's last. */
function headsOf(lines: readonly string[], line: number): number[] {
  const deep = (l: string): number => { const own = l.slice(0, 400).search(/\S/); return own < 0 ? Infinity : own; };
  const out: number[] = [];
  let at = deep(lines[line - 1] ?? "");
  // A lone bracket closes something else.
  for (let i = line - 1; i >= 1 && at > 0; i--) { const l = lines[i - 1]!; const own = deep(l); if (own < at && !/^[\s()[\]{}>;,]*$/.test(l.slice(0, 400))) { out.push(i); at = own; } }
  return at === Infinity ? [] : out;
}
const givenOn = (l: string): string => /^\s*(?:(?:export\s+)?(?:const|let|var)\s+)?(\$?\w{1,80})\s*(?::=|=(?![=>]))/.exec(l)?.[1] ?? "";
