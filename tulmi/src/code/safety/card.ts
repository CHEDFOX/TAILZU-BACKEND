/**
 * THE NEIGHBOUR CARD: WHAT A READER HAS TO SEE OF OTHER FILES TO JUDGE THE ONES IT WAS GIVEN.
 *
 * Whether a route is guarded, or a helper asks whose row it is, is often decided somewhere else. A reader that is not shown it either cries wolf at every
 * route or learns to say "probably guarded". So code picks the files that decide it (nearOf): what runs in front of every route, the files that mount or
 * call this one and the doors among them, what those take in to check people, and the files this one hands things to that hold a risky line. Of each, the
 * card holds the few lines that say it: a guard's name, a door and what stands round it, a risky line and its ten.
 *
 * It is 6,000 characters at most and it says "this is to judge by": a finding is only ever for the files of the pack (gates.ts holds that).
 *
 * Pure. The texts come in masked already.
 */
import { baseName } from "../project/lang.js";
import { isFrontFile } from "./place.js";
import type { SafetyFile } from "./types.js";

export const CARD_CHARS = 6_000;
/** Neighbours of one file, and of one pack. */
const NEAR_FILE = 8;
const NEAR_PACK = 24;
const HOPS = 3;

const GUARDISH = /auth|guard|session|polic|permission|access|acl|rbac|middleware|token|csrf|verify|before/i;
const MOUNTISH = /(?:^|\/)(?:app|server|main|index|router|routes|urls|routing|wsgi|asgi|kernel|application(?:_controller)?|startup|program|web|api)\.\w+$/i;
/** Lines that hang something in front of routes, or name what does. */
const GUARD_LINE = /\.\s*(?:use|addHook|before\w*|guard|route|register\w*|include_router|register_blueprint|mount|group|Use|Group)\s*\(|middleware|before_action|before_request|matcher|permission_classes|dependencies\s*=|authoriz|authenticat|require[A-Z_]\w*|login_required|\bguard\b|@Use\w+|withAuth/i;

/** The rows by path and who imports whom, made once for many questions. */
export interface Ties { byPath: ReadonlyMap<string, SafetyFile>; importers: ReadonlyMap<string, readonly string[]>; fronts: readonly string[] }

export function tiesOf(files: Iterable<SafetyFile>): Ties {
  const byPath = new Map<string, SafetyFile>();
  for (const f of files) byPath.set(f.path, f);
  const importers = new Map<string, string[]>();
  for (const f of byPath.values()) {
    if (f.kind === "test" || f.unread) continue;
    for (const to of f.imports) if (to !== f.path) { const l = importers.get(to); if (l) l.push(f.path); else importers.set(to, [f.path]); }
  }
  for (const l of importers.values()) l.sort();
  const fronts = [...byPath.values()].filter((f) => isFrontFile(f.path) && !f.unread && f.kind !== "test").map((f) => f.path).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).slice(0, 3);
  return { byPath, importers, fronts };
}

const risky = (f: SafetyFile): boolean => f.leads.some((l) => !l.cls.startsWith("secret.") && l.cls !== "ai.planted" && l.cls !== "dep.loose");

/** The neighbours of a few files, the ones that decide the most first. None of the files themselves. */
export function nearOf(ties: Ties, paths: readonly string[], max: number = NEAR_PACK): string[] {
  const own = new Set(paths);
  const lists = paths.map((path) => {
    const f = ties.byPath.get(path);
    if (!f || f.kind === "config" || f.kind === "ci" || f.kind === "infra" || f.kind === "manifest") return [];
    const usable = (p: string): boolean => { const g = ties.byPath.get(p); return !own.has(p) && !!g && !g.unread && g.kind !== "test"; };
    const up: string[] = [];
    const seen = new Set([path]);
    let edge = [path];
    for (let hop = 0; hop < HOPS && edge.length && seen.size < 200; hop += 1) {
      const next: string[] = [];
      for (const at of edge) for (const by of ties.importers.get(at) ?? []) if (!seen.has(by)) { seen.add(by); next.push(by); if (usable(by)) up.push(by); }
      edge = next;
    }
    // Among those that lead here, the ones with a door or a mounting name; the nearer first, as they came.
    const doors = up.filter((p) => ties.byPath.get(p)!.entries.length > 0 || MOUNTISH.test(p));
    const checks = [path, ...doors.slice(0, 3)].flatMap((p) => ties.byPath.get(p)?.imports ?? []).filter((p) => usable(p) && GUARDISH.test(p));
    const sinks = f.imports.filter((p) => usable(p) && risky(ties.byPath.get(p)!));
    const out = new Set<string>([...ties.fronts.filter(usable), ...doors.slice(0, 3), ...checks.slice(0, 2), ...sinks.slice(0, 3), ...doors.slice(3), ...sinks.slice(3)]);
    return [...out].slice(0, NEAR_FILE);
  });
  const out = new Set<string>();
  for (let i = 0; lists.some((l) => i < l.length) && out.size < max; i += 1) for (const l of lists) if (i < l.length && out.size < max) out.add(l[i]!);
  return [...out];
}

// ------------------------------------------------------------------ the words

const LINE_MAX = 200;
const PIECE_MAX = 1_100;

/** One neighbour's pieces, the most telling first. */
function piecesOf(f: SafetyFile, text: string): string[] {
  const lines = text.split("\n");
  const show = (from: number, to: number): string => {
    const out: string[] = [];
    for (let i = Math.max(1, from); i <= Math.min(lines.length, to); i += 1) { const l = lines[i - 1]!.trimEnd(); if (l.trim()) out.push(`${i}| ${l.slice(0, LINE_MAX)}`); }
    return out.join("\n");
  };
  const out: string[] = [];
  const guards: string[] = [];
  if (isFrontFile(f.path) || f.entries.length || MOUNTISH.test(f.path) || GUARDISH.test(baseName(f.path))) {
    let last = 0;
    for (let i = 1; i <= lines.length && guards.join("\n").length < PIECE_MAX; i += 1) {
      if (!GUARD_LINE.test(lines[i - 1]!) || /^\s*(?:import\b|from\b|\/\/|#|\*)/.test(lines[i - 1]!)) continue;
      const piece = show(Math.max(last + 1, i - 1), i + 1);
      if (piece) guards.push(piece);
      last = i + 1;
    }
  }
  if (guards.length) out.push(`what stands in front:\n${guards.join("\n").slice(0, PIECE_MAX)}`);
  for (const e of f.entries.slice(0, 5)) out.push(`door ${e.name.slice(0, 120)} (guarded: ${e.guarded}):\n${show(e.line - 3, e.line + 3).slice(0, PIECE_MAX)}`);
  for (const l of f.leads.filter((x) => !x.cls.startsWith("secret.")).slice(0, 4)) out.push(`a risky line, ${l.line}:\n${show(l.line - 5, l.line + 5).slice(0, PIECE_MAX)}`);
  if (!out.length) out.push(show(1, 25).slice(0, PIECE_MAX));
  return out;
}

/** The card's words from the neighbours' masked texts: a piece of each in turn, until it is full. */
export function cardOf(near: readonly string[], texts: ReadonlyMap<string, string>, files: ReadonlyMap<string, SafetyFile>): string {
  const lists = near.flatMap((path) => { const f = files.get(path); const t = texts.get(path); return f && t !== undefined ? [{ path, pieces: piecesOf(f, t) }] : []; });
  let out = "";
  for (let i = 0; lists.some((l) => i < l.pieces.length); i += 1) {
    for (const l of lists) {
      const piece = l.pieces[i];
      if (!piece?.trim()) continue;
      const block = `${out ? "\n\n" : ""}${JSON.stringify(l.path)}, ${piece}`;
      if (out.length + block.length <= CARD_CHARS) out += block;
    }
  }
  return out;
}
