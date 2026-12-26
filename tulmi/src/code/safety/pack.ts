/**
 * WHAT GOES INTO ONE CALL OF /safety: WHICH FILES, IN WHICH ORDER, AND HOW THEY ARE SHOWN (docs/code-safety.md).
 *
 * THE ORDER is by danger as code sees it and is the same for the same commit: the files where someone from outside meets a risky line first, then in turn
 * across the folders, so a folder of a thousand harmless files cannot push the one that matters to the end of the money.
 *
 * WHAT IS SHOWN is masked (mask.ts), numbered, and ends in a mark that is made up for this call: an answer that copies it had the file's end before it.
 * Nothing is left out quietly: a file that could not be made clean is named (`withheld`), a window that lost code to the mask is named (`held`), and
 * leads that did not fit keep their window open (`more`) for the next plan.
 *
 * Planning needs the rows alone; filling needs the texts. One plan names every file it will need, so that they are fetched once.
 */
import { createHash, randomBytes } from "node:crypto";
import { dirName, extOf, languageOf } from "../project/lang.js";
import { cardOf, nearOf, tiesOf, type Ties } from "./card.js";
import { lensOf } from "./classes.js";
import { controlsFor, seeded, type Control } from "./controls.js";
import { FILE_CLASSES, pathsOf, windowLines, windowsOf, WINDOW_CHARS } from "./ledger.js";
import { forReader, HELD_LINE, maskText } from "./mask.js";
import { onlyComment } from "./place.js";
import { LEADS_PER_PACK, LENSES, type ClassId, type Lead, type LensId, type SafetyFile, type SafetyRun, type ThreatModel } from "./types.js";

export const CHAIN_CHARS = 60_000;
export const CHAINS_MAX = 8;
const THREAT_CHARS = 3_000;
const FILES_PER_PACK = 30;
/** A second look is at a few files, with their neighbours shown whole beside them. */
const AGAIN_FILES = 4;
const AGAIN_CHARS = 25_000;
const CONTEXT_CHARS = 30_000;
/** One window longer than this does not fit into a call beside what it is judged by: one line of a file can be that long, and it falls whole into one window. */
const WINDOW_SHOWN_CHARS = 85_000;
/** What a pack's files may take once each line has its number. The first file is there however long. */
const SHOWN_CHARS = 75_000;
/** A longer line is shown in pieces, each under the same number. */
const LINE_CHARS = 1_500;
/** Over this share of a window blanked, and it was not read. */
const HELD_SHARE = 0.05;

/** A lead as one call knows it: `key` is what the reader is shown and gives back, since a lead's own id may be told apart only inside its file. */
export interface PackLead extends Lead { path: string; n: number; window: number; key: string }

export interface PackFile {
  n: number; path: string; window: number; windows: number;
  /** Masked, each line with its number in front; the first is `from`. */
  text: string;
  from: number; mark: string;
  /** A planted file: the lens it is for. */
  control?: string;
  planted?: { lens: LensId; cls: ClassId; line: number };
  /** What is asked of this file, by lens. */
  asks?: Partial<Record<LensId, ClassId[]>>;
  /** Too much of it was blanked to say it was read. */
  held?: boolean;
  /** The file's blob as it was read. */
  blob?: string;
  /** Leads of this window that did not fit into the pack: it cannot close yet. */
  more?: number;
}

export interface Pack {
  lens: LensId | "all"; lenses: LensId[]; classes: ClassId[]; files: PackFile[]; near: string; leads: PackLead[]; threat: string; chars: number; depth: "close" | "once";
  /** A second look, at what a reader could not settle. */
  again?: boolean;
  /** Neighbours shown whole: only for a second look. */
  context?: Array<{ path: string; text: string }>;
  /** The masked texts of the files and their neighbours, whole and without numbers: what gates.ts checks an answer against. */
  views?: ReadonlyMap<string, string>;
  /** Which neighbours there are. */
  nearPaths?: string[];
  /** Windows of the plan that came out longer than they looked from the row and did not fit: still open, for the next plan. */
  left?: Array<{ path: string; window: number }>;
  /** Of a path across files, the ones that are not in it: nobody may read them, their text is not there, or they are too long. The path was then not seen whole. */
  missing?: string[];
}

export interface PlannedPack {
  lens: LensId | "all"; files: Array<{ path: string; window: number }>; near: string[];
  /** The lenses to read through, when `lens` is "all". */
  lenses?: LensId[];
  /** A second look, at what a reader could not settle. */
  again?: boolean;
  /** One path across files: no planted file, no leads, and the window shown is the one that matters. */
  chain?: boolean;
}

// ------------------------------------------------------------------ planning

const hash = (s: string): string => createHash("sha256").update(s).digest("hex");

/** By what the rules found in a file: the lower the sooner. */
function rankOf(f: SafetyFile): number {
  const sink = f.leads.some((l) => !l.cls.startsWith("secret.") && l.cls !== "ai.planted" && l.cls !== "dep.loose");
  const door = f.entries.length > 0;
  const open = f.entries.some((e) => e.guarded !== "yes");
  return sink ? (door ? (open ? 0 : 1) : 2) : door ? 3 : 4;
}

/** The files of one heat, in the order they are read: by rank, and inside a rank one from each folder in turn. */
function ordered(files: readonly SafetyFile[], seed: string): SafetyFile[] {
  const out: SafetyFile[] = [];
  for (let rank = 0; rank <= 4; rank += 1) {
    const folders = new Map<string, SafetyFile[]>();
    for (const f of files) if (rankOf(f) === rank) { const d = dirName(f.path); const l = folders.get(d); if (l) l.push(f); else folders.set(d, [f]); }
    const key = new Map<string, string>();
    const by = (s: string): string => { let k = key.get(s); if (!k) key.set(s, k = hash(`${seed}|${s}`)); return k; };
    const lists = [...folders].sort((a, b) => (by(a[0]) < by(b[0]) ? -1 : 1)).map(([, l]) => l.sort((a, b) => (by(a.path) < by(b.path) ? -1 : 1)));
    for (let i = 0; lists.some((l) => i < l.length); i += 1) for (const l of lists) if (i < l.length) out.push(l[i]!);
  }
  return out;
}

/** The classes a model is asked about in a file through a lens. */
const asksOf = (f: SafetyFile, lens: LensId): ClassId[] => FILE_CLASSES.filter((c) => lensOf(c, f.kind) === lens && !f.na[c]);

/** Leads a reader still has to rule on. */
const unasked = (f: SafetyFile, lenses: readonly LensId[]): Lead[] =>
  f.leads.filter((l) => !l.sure && l.ruling === undefined && !f.na[l.cls] && lenses.some((x) => lensOf(l.cls, f.kind) === x));

interface Item { path: string; window: number; lenses: LensId[]; chars: number; leads: number }

const needOf = (f: SafetyFile): number => Math.max(windowsOf(f.size), ...Object.values(f.lens).map((m) => m?.need ?? 0));

/** The windows of a file still to be read, each with the lenses it is owed. */
function owedOf(f: SafetyFile): Item[] {
  if (f.unread) return [];
  const windows = needOf(f);
  const out: Item[] = [];
  for (let w = 0; w < windows; w += 1) {
    const lenses = LENSES.filter((l) => { const m = f.lens[l]; return !!m && !m.gap && w < m.need && !m.done.includes(w) && asksOf(f, l).length > 0; });
    if (lenses.length) out.push({ path: f.path, window: w, lenses, chars: Math.ceil(f.size / windows), leads: Math.ceil(unasked(f, lenses).length / windows) });
  }
  return out;
}

/** Fills packs in order, one after another. */
function packed(items: readonly Item[], o: { chars: number; files: number }): Item[][] {
  const out: Item[][] = [];
  let chars = 0;
  let leads = 0;
  for (const x of items) {
    const last = out[out.length - 1];
    if (last && last.length < o.files && chars + x.chars <= o.chars && leads + x.leads <= LEADS_PER_PACK) { last.push(x); chars += x.chars; leads += x.leads; }
    else { out.push([x]); chars = x.chars; leads = x.leads; }
  }
  return out;
}

const inTurn = <T>(lists: readonly T[][]): T[] => {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i += 1) for (const l of lists) if (i < l.length) out.push(l[i]!);
  return out;
};

/** What to read next, the most dangerous first: hot, then warm, then cold. The same for the same rows and seed. */
export function nextPacks(files: readonly SafetyFile[], o: { max: number; seed: string }): PlannedPack[] {
  const out: PlannedPack[] = [];
  let ties: Ties | null = null;
  const add = (items: readonly Item[], lens: LensId | "all", again = false): void => {
    if (out.length >= o.max) return;
    const lenses = LENSES.filter((l) => items.some((x) => x.lenses.includes(l)));
    out.push({
      lens: lenses.length === 1 ? lenses[0]! : lens, lenses, files: items.map(({ path, window }) => ({ path, window })),
      near: nearOf(ties ??= tiesOf(files), [...new Set(items.map((x) => x.path))]), ...(again ? { again: true } : {}),
    });
  };

  for (const heat of [2, 1, 0] as const) {
    if (out.length >= o.max) break;
    const list = ordered(files.filter((f) => f.heat === heat && !f.unread), o.seed);
    const items = list.flatMap(owedOf);
    if (heat === 2) {
      // One way of looking at a time, and the first files through every lens before the next ones.
      const byLens = LENSES.map((lens) => packed(items.filter((x) => x.lenses.includes(lens)).map((x) => ({ ...x, lenses: [lens] })), { chars: WINDOW_CHARS, files: FILES_PER_PACK }));
      for (const p of inTurn(byLens)) add(p, p[0]!.lenses[0]!);
    } else {
      for (const p of packed(items, { chars: WINDOW_CHARS, files: FILES_PER_PACK })) add(p, "all");
    }
    // What a reader was unsure of is looked at once more, with its neighbours whole beside it. Never mixed with a first look.
    for (const lens of LENSES) {
      const owed = list.flatMap((f): Item[] => {
        const m = f.lens[lens];
        // Only what an answer can settle: a window that was read, is owed the look, and has a doubt somebody is still asked about. Any other would be planned again as it was, for ever.
        if (!m || m.gap || !asksOf(f, lens).some((c) => m.unsure?.[c] === "again")) return [];
        return [...new Set(m.owed ?? [])].filter((w) => m.done.includes(w) && w < m.need).map((w) => ({ path: f.path, window: w, lenses: [lens], chars: Math.ceil(f.size / m.need), leads: 0 }));
      });
      for (const p of packed(owed, { chars: AGAIN_CHARS, files: AGAIN_FILES })) add(p, lens, true);
    }
  }
  return out;
}

/** The lenses a plan reads through. */
export const lensesIn = (p: PlannedPack): LensId[] => (p.lenses?.length ? [...p.lenses] : p.lens === "all" ? [...LENSES] : [p.lens]);

/** The same plan with only these files, or null when none of them is in it: for the ones that have to be asked again, or without the one that tripped the scan. */
export function keepFiles(p: PlannedPack, keep: (path: string, window: number) => boolean): PlannedPack | null {
  const files = p.files.filter((f) => keep(f.path, f.window));
  return files.length ? { ...p, files } : null;
}

/** Half the files each; for one file, half the lenses. Empty: it cannot be made smaller. */
export function halve(p: PlannedPack): PlannedPack[] {
  const n = p.files.length;
  if (p.chain) {
    // A path loses its point when it is cut, so both halves keep the file in the middle.
    const mid = Math.floor(n / 2);
    return n > 2 ? [{ ...p, files: p.files.slice(0, mid + 1) }, { ...p, files: p.files.slice(mid) }].filter((x) => x.files.length < n) : [];
  }
  if (n > 1) { const mid = Math.ceil(n / 2); return [{ ...p, files: p.files.slice(0, mid) }, { ...p, files: p.files.slice(mid) }]; }
  const lenses = lensesIn(p);
  if (n === 0 || lenses.length < 2) return [];
  const mid = Math.ceil(lenses.length / 2);
  return [lenses.slice(0, mid), lenses.slice(mid)].map((l) => ({ ...p, lens: l.length === 1 ? l[0]! : "all", lenses: l }));
}

/** Up to 8 readings across files: the paths code found from a door to a risky line, joined where they share files, in turn with the threat model's journeys. */
export function chainPacks(files: readonly SafetyFile[], threat: ThreatModel | null): Array<{ paths: string[]; journey?: string; covers: number; pack: PlannedPack }> {
  const ties = tiesOf(files);
  const cost = (path: string): number => { const f = ties.byPath.get(path); return f ? Math.ceil(f.size / windowsOf(f.size)) : 0; };
  const total = (paths: Iterable<string>): number => { let n = 0; for (const p of paths) n += cost(p); return n; };
  const all = pathsOf(files).map((p) => [p.door, ...p.via.filter((x) => x !== p.door && x !== p.sink), p.sink]);

  /** One nobody may read breaks the path: it is not followed, and stays uncovered. */
  const seen = (path: readonly string[]): boolean => path.every((p) => { const f = ties.byPath.get(p); return !!f && !f.unread; });

  const groups: Array<Set<string>> = [];
  for (const path of all) {
    if (!seen(path)) continue;
    const home = groups.find((g) => path.some((x) => g.has(x)) && total(new Set([...g, ...path])) <= CHAIN_CHARS);
    if (home) for (const x of path) home.add(x);
    else if (total(path) <= CHAIN_CHARS) groups.push(new Set(path));
  }
  const journeys = (threat?.journeys ?? []).flatMap((j) => {
    const paths: string[] = [];
    for (const p of new Set(j.paths)) { const f = ties.byPath.get(p); if (f && !f.unread && total([...paths, p]) <= CHAIN_CHARS) paths.push(p); }
    return paths.length >= 2 ? [{ paths, journey: j.name }] : [];
  });

  const picked: Array<{ paths: string[]; journey?: string }> = [];
  const taken = new Set<string>();
  for (const x of inTurn<{ paths: string[]; journey?: string }>([groups.map((g) => ({ paths: [...g] })), journeys])) {
    const key = [...x.paths].sort().join("\n");
    if (taken.has(key) || picked.length >= CHAINS_MAX) continue;
    taken.add(key);
    picked.push(x);
  }
  // Each path is counted once, in the first reading that shows all of it.
  const counted = new Set<number>();
  return picked.map((x) => {
    const own = new Set(x.paths);
    let covers = 0;
    all.forEach((path, i) => { if (!counted.has(i) && path.every((p) => own.has(p))) { counted.add(i); covers += 1; } });
    return { ...x, covers, pack: { lens: "all", files: x.paths.map((path) => ({ path, window: 0 })), near: nearOf(ties, x.paths, 8), chain: true } };
  });
}

// ------------------------------------------------------------------- showing

/** Characters that change how a line reads without being seen, and a lone carriage return, written out. */
// eslint-disable-next-line no-control-regex
export const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const seenAs = (l: string): string => l.replace(/\r$/, "").replace(UNSEEN, (c) => `<U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>`);

/** Lines as a reader sees them: each with its number, a very long one in pieces under the same number. */
export function numbered(lines: readonly string[], from: number, to: number): string {
  const out: string[] = [];
  for (let i = from; i <= to; i += 1) {
    const l = seenAs(lines[i - 1] ?? "");
    if (!l.trim()) {
      // A long stretch of nothing is said, not shown: it is a cheap way to push the rest of a file out of sight.
      let end = i;
      while (end < to && !(lines[end] ?? "").trim()) end += 1;
      if (end - i >= 4) { out.push(`${i}| (blank to line ${end})`); i = end; continue; }
    }
    out.push(`${i}| ${l.slice(0, LINE_CHARS)}`);
    for (let at = LINE_CHARS; at < l.length; at += LINE_CHARS) out.push(`${i}+| ${l.slice(at, at + LINE_CHARS)}`);
  }
  return out.join("\n");
}

/** No P, W, K or T: chance writes "pW" and "tK", and what comes before a bracket is then taken for a password. */
const CODE = "ABCDEFGHJLMNQRSUVXYZabcdefghijmnqrsuvxyz23456789";
/** The mask leaves it as it is where it stands. One that it blanked could not be given back, and a reader that read everything would be told that it had not. */
export const markHolds = (mark: string): boolean => [`${mark}\n</file>`, `1| x\n${mark}\n</file>\n`].every((t) => maskText(t) === t);
/** A mark that stands nowhere in what is shown, and that is still there when the finished words have been through the mask (ask.ts). */
function markFor(taken: Set<string>, texts: readonly string[]): string {
  for (let tries = 0; ; tries += 1) {
    const mark = `[[${[...randomBytes(6)].map((b) => CODE[b % CODE.length]).join("")}]]`;
    if (taken.has(mark) || texts.some((t) => t.includes(mark)) || (tries < 100 && !markHolds(mark))) continue;
    taken.add(mark);
    return mark;
  }
}

/** How much of a line the mask took, by what is the same before and after. */
function blanked(raw: string, shown: string): number {
  if (raw === shown) return 0;
  if (shown === HELD_LINE) return raw.length;
  let a = 0;
  while (a < raw.length && raw[a] === shown[a]) a += 1;
  let b = 0;
  while (b < raw.length - a && b < shown.length - a && raw[raw.length - 1 - b] === shown[shown.length - 1 - b]) b += 1;
  return Math.max(0, raw.length - a - b);
}

/** Whether a window lost code to the mask: a line of code gone whole, or over a twentieth of it blanked. */
function isHeld(path: string, raw: readonly string[], shown: readonly string[], lost: readonly number[], from: number, to: number): boolean {
  const gone = lost.filter((l) => l >= from && l <= to);
  if (gone.length) { const words = onlyComment(path, raw.join("\n")); if (gone.some((l) => !words(l))) return true; }
  let chars = 0;
  let taken = 0;
  for (let i = from; i <= to; i += 1) {
    const l = raw[i - 1] ?? "";
    chars += l.length;
    taken += blanked(l, shown[i - 1] ?? "");
  }
  return chars > 0 && taken / chars > HELD_SHARE;
}

/** The threat model in the words a reader is given. */
export function threatWords(t: ThreatModel | null, paths: readonly string[] = []): string {
  if (!t) return "";
  const own = new Set(paths);
  const journeys = [...t.journeys].sort((a, b) => Number(b.paths.some((p) => own.has(p))) - Number(a.paths.some((p) => own.has(p)))).slice(0, 5);
  return [
    t.does && `What it does: ${t.does}`,
    t.actors.length && `Who can reach it: ${t.actors.map((a) => `${a.name} (${a.may})`).join("; ")}`,
    t.assets.length && `Worth stealing: ${t.assets.join("; ")}`,
    journeys.length && `Paths to mind: ${journeys.map((j) => `${j.name}: ${j.why}`).join("; ")}`,
  ].filter(Boolean).join("\n").slice(0, THREAT_CHARS);
}

/** Another name in the same folder when the project has a file by this one. */
function freePath(path: string, has: (p: string) => boolean): string {
  const ext = extOf(path);
  const stem = ext ? path.slice(0, path.length - ext.length - (path.endsWith(`.${ext}`) ? 1 : 0)) : path;
  const tail = path.slice(stem.length);
  let out = path;
  for (let i = 2; has(out); i += 1) out = `${stem}${i}${tail}`;
  return out;
}

/** The first line of a window that no window before it shows. One before it can be empty, behind a very long line. */
function ownFrom(lines: readonly string[], window: number, windows: number): number {
  for (let w = window - 1; w >= 0; w -= 1) { const { to } = windowLines(lines, w, windows); if (to > 0) return to + 1; }
  return 1;
}

/** The window of a file that a path across files is about: the one with the most doors and risky lines in it. */
function windowThatMatters(f: SafetyFile, lines: readonly string[], windows: number): number {
  const at = [...f.entries.map((e) => e.line), ...f.leads.map((l) => l.line)];
  let best = 0;
  let most = -1;
  for (let w = 0; w < windows; w += 1) { const { from, to } = windowLines(lines, w, windows); const n = at.filter((l) => l >= from && l <= to).length; if (n > most) { most = n; best = w; } }
  return best;
}

/**
 * The plan with its texts: what one call is shown. `withheld`: files that could not be made clean, which nobody may be shown. `held`: windows that lost code to the mask, which
 * may be read but do not close. `long`: windows that no call can hold (a line of a hundred thousand characters), left out: a gap for the caller to name, or they are planned for ever. A file whose text is not in `texts` is left out of the pack; the caller knows it from what the reading gave as missing.
 */
export function fillPack(p: PlannedPack, texts: ReadonlyMap<string, string>, run: SafetyRun, files: ReadonlyMap<string, SafetyFile>): { pack: Pack; withheld: string[]; held: Array<{ path: string; window: number }>; long: Array<{ path: string; window: number }> } {
  const withheld = new Set<string>();
  const held: Array<{ path: string; window: number }> = [];
  const views = new Map<string, string>();
  const lost = new Map<string, number[]>();
  const view = (path: string): string | null => {
    const known = views.get(path);
    if (known !== undefined) return known;
    const text = texts.get(path);
    if (text === undefined) return null;
    const clean = forReader(path, text);
    // The numbers have to be the file's own: a mask that moved the lines is no mask.
    if (!clean || clean.text.split("\n").length !== text.split("\n").length) { withheld.add(path); return null; }
    views.set(path, clean.text);
    lost.set(path, clean.lost);
    return clean.text;
  };

  const lenses = lensesIn(p);
  const real: PackFile[] = [];
  const left: Array<{ path: string; window: number }> = [];
  const long: Array<{ path: string; window: number }> = [];
  let chars = 0;
  for (const { path, window } of p.files) {
    const f = files.get(path);
    if (!f || f.unread) continue;
    const text = view(path);
    if (text === null) continue;
    const raw = texts.get(path)!.split("\n");
    const lines = text.split("\n");
    const windows = needOf(f);
    const w = p.chain ? windowThatMatters(f, raw, windows) : window;
    const { to, ...at } = windowLines(raw, w, windows);
    let { from } = at;
    const asks: Partial<Record<LensId, ClassId[]>> = {};
    if (!p.chain) {
      for (const lens of lenses) {
        const m = f.lens[lens];
        if (!m || (!p.again && m.done.includes(w))) continue;
        const own = p.again ? asksOf(f, lens).filter((c) => m.unsure?.[c] === "again") : asksOf(f, lens);
        if (own.length) asks[lens] = own;
      }
      if (!Object.keys(asks).length) continue;
    }
    let shown = numbered(lines, from, to);
    // The lines it shares with the window before may be what makes it so long: they are read there.
    if (shown.length > WINDOW_SHOWN_CHARS) { from = Math.max(from, ownFrom(raw, w, windows)); shown = numbered(lines, from, to); }
    if (shown.length > WINDOW_SHOWN_CHARS) { long.push({ path, window: w }); continue; }
    if (real.length && chars + shown.length > SHOWN_CHARS) { left.push({ path, window }); continue; }
    chars += shown.length;
    const isIt = isHeld(path, raw, lines, lost.get(path) ?? [], from, to);
    if (isIt) held.push({ path, window: w });
    real.push({ n: 0, path, window: w, windows, text: shown, from, mark: "", blob: f.blobSha, ...(p.chain ? {} : { asks }), ...(isIt ? { held: true } : {}) });
  }

  // The planted files, one for each lens somebody is asked through, each at a place of its own.
  const asked = LENSES.filter((l) => real.some((f) => f.asks?.[l]));
  const seed = `${run.sha}|${p.files.map((f) => `${f.path}:${f.window}`).join("|")}|${asked.join()}`;
  const next = seeded(seed);
  const langs = new Map<string, number>();
  for (const f of real) { const l = languageOf(f.path); langs.set(l, (langs.get(l) ?? 0) + 1); }
  const lang = [...langs].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? "";
  const list = [...real];
  const names = new Set<string>();
  const planted: Control[] = asked.length ? controlsFor(asked, lang, seed) : [];
  for (const c of planted) {
    const path = freePath(c.path, (x) => files.has(x) || names.has(x));
    names.add(path);
    const lines = c.text.split("\n");
    list.splice(Math.floor(next() * (list.length + 1)), 0, { n: 0, path, window: 0, windows: 1, text: numbered(lines, 1, lines.length), from: 1, mark: "", control: c.lens, planted: { lens: c.lens, cls: c.cls, line: c.line } });
  }

  const nearViews = p.near.filter((path) => !p.files.some((f) => f.path === path) && view(path) !== null);
  const near = cardOf(nearViews, views, files);
  let context: Pack["context"];
  if (p.again) {
    let room = CONTEXT_CHARS;
    context = [];
    for (const path of nearViews) {
      const lines = views.get(path)!.split("\n");
      const text = numbered(lines, 1, lines.length);
      if (text.length <= room) { context.push({ path, text }); room -= text.length; }
    }
  }

  const marks = new Set<string>();
  const shownTexts = [...list.map((f) => f.text), near, ...(context ?? []).map((c) => c.text)];
  list.forEach((f, i) => { f.n = i + 1; f.mark = markFor(marks, shownTexts); });

  const leads: PackLead[] = [];
  if (!p.chain) {
    for (const f of list) {
      const row = files.get(f.path);
      if (f.planted || !row) continue;
      const raw = texts.get(f.path)!.split("\n");
      const { to } = windowLines(raw, f.window, f.windows);
      const from = ownFrom(raw, f.window, f.windows);
      for (const l of unasked(row, LENSES.filter((x) => f.asks?.[x]?.length))) {
        if (!(Object.values(f.asks!) as ClassId[][]).some((c) => c.includes(l.cls)) || l.line < from || l.line > to) continue;
        if (leads.length < LEADS_PER_PACK) leads.push({ ...l, path: f.path, n: f.n, window: f.window, key: `L${leads.length + 1}` });
        else f.more = (f.more ?? 0) + 1;
      }
    }
  }

  const wanted = new Set<ClassId>(p.chain ? FILE_CLASSES.filter((c) => p.files.some((f) => { const row = files.get(f.path); return row && lensOf(c, row.kind) && !row.na[c]; })) : list.flatMap((f) => [...Object.values(f.asks ?? {}).flat(), ...(f.planted ? [f.planted.cls] : [])]));
  const classes = FILE_CLASSES.filter((c) => wanted.has(c));
  if (p.chain) classes.push("chain.cross");
  const missing = p.chain ? p.files.map((f) => f.path).filter((path) => !real.some((f) => f.path === path)) : [];
  const hot = p.files.length > 0 && p.files.every((f) => files.get(f.path)?.heat === 2) && lenses.length === 1;
  const threat = threatWords(run.threat, p.files.map((f) => f.path));
  return {
    pack: {
      lens: p.lens, lenses: p.chain ? [] : asked, classes, files: list, near, leads, threat, chars: chars + near.length, depth: hot ? "close" : "once",
      ...(p.again ? { again: true } : {}), ...(context ? { context } : {}), views, nearPaths: nearViews, ...(left.length ? { left } : {}), ...(missing.length ? { missing } : {}),
    },
    withheld: [...withheld], held, long,
  };
}

/**
 * A few files for a reader of one finding (the refuter, the re-checker, before and after): whole when they are small, else the stretch round the lines that matter. In the order given,
 * until `chars` is full; the first is always there. `withheld` as in fillPack.
 */
export function showFiles(wanted: ReadonlyArray<{ path: string; lines: readonly number[] }>, texts: ReadonlyMap<string, string>, o: { chars?: number } = {}): { files: PackFile[]; withheld: string[]; views: Map<string, string> } {
  const max = o.chars ?? WINDOW_CHARS;
  const out: PackFile[] = [];
  const withheld: string[] = [];
  const views = new Map<string, string>();
  let room = max;
  for (const { path, lines: at } of wanted) {
    const text = texts.get(path);
    if (text === undefined || views.has(path)) continue;
    const clean = forReader(path, text);
    if (!clean || clean.text.split("\n").length !== text.split("\n").length) { withheld.push(path); continue; }
    const lines = clean.text.split("\n");
    let from = 1;
    let to = lines.length;
    const own = Math.max(4_000, Math.min(room, Math.ceil(max / 2)));
    if (clean.text.length > own) {
      // Outward from the line, evenly, until the room is used.
      from = to = Math.min(lines.length, Math.max(1, at[0] ?? 1));
      let used = lines[from - 1]!.length;
      while (from > 1 || to < lines.length) {
        const up = from > 1 ? lines[from - 2]!.length + 8 : Infinity;
        const down = to < lines.length ? lines[to]!.length + 8 : Infinity;
        if (used + Math.min(up, down) > own) break;
        if (up <= own - used) { from -= 1; used += up; }
        if (down <= own - used) { to += 1; used += down; }
      }
    }
    const shown = numbered(lines, from, to);
    if (out.length && shown.length > room) continue;
    room -= shown.length;
    views.set(path, clean.text);
    out.push({ n: out.length + 1, path, window: 0, windows: 1, text: shown, from, mark: "" });
  }
  const marks = new Set<string>();
  for (const f of out) f.mark = markFor(marks, out.map((x) => x.text));
  return { files: out, withheld, views };
}
