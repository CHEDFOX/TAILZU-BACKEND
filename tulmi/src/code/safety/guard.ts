/**
 * WHETHER A LINE SOMEBODY POINTS AT CAN STOP A FINDING. Half of what /safety's word is worth hangs on this.
 *
 * A reader that wants to be done, or that a repo has talked into it, says "this is safe, see line 20", and line 20 is there: a true line, of another
 * route, below the danger, in a function nobody calls, or in a comment. So a line is not a guard because it exists. It has to be code that asks,
 * refuses or hands on, and it has to stand where everything on the way to the danger passes it:
 *
 *   in the danger's own function, above it (or above a step of the trail, in that step's function), in no branch that ends before the danger, and when it asks
 *   something it has to leave on a no (block.ts);
 *   on the registration of the finding's own route, its decorators and its class's decorators;
 *   hung in front of it in the same file or in a router or middleware file, for a prefix that takes this route in, and before the route is mounted;
 *   or inside a named function that is called from one of those places.
 *
 * What code cannot tie to the path is "elsewhere", and then the finding stays, as Likely. Whether the check is the RIGHT check is still a reader's
 * judgement; that is why an urgent finding needs two of them (gates.ts).
 *
 * Pure.
 */
import { baseName } from "../project/lang.js";
import { passed } from "./block.js";
import { canStop, covers, fnsAt, isAside, isFlat, isFrontFile, isNote, langOf, LONG, matcherOf, matches, placeIn, routeOfPath, routesOn, type Fn, type Place } from "./place.js";
import type { SafetyFinding } from "./types.js";

export interface Pointer { path: string; line: number; quote: string }

/** How far a model may be off when it names a line. */
export const LINE_SLACK = 3;

const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
/** What mask.ts writes where it took something out: a quote may hold it where the file holds the value. */
const TAKEN = /\[secret\]|\[line withheld: it holds a secret\]|\[removed: it talks to the reviewer\]/;

/** Where in a line the quoted words stand, as columns, or null. A quote that holds "[secret]" matches with anything in that place. */
export function quoteIn(line: string, quote: string): [number, number] | null {
  const parts = squash(quote).split(TAKEN).map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.join("").replace(/[^A-Za-z0-9_$@]/g, "").length < 3) return null;
  let first = -1;
  let at = 0;
  for (const part of parts) {
    const re = new RegExp(part.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
    const m = re.exec(line.slice(at));
    if (!m) return null;
    if (first < 0) first = at + m.index;
    at += m.index + m[0].length;
  }
  return [first, at];
}

/** The lines of a quote as a model gives them: without the numbers it was shown, and without blank ones. */
export const quoteLines = (quote: string): string[] => quote.split(/\r?\n/).map((l) => l.replace(/^\s*\d+\+?\|\s?/, "").trim()).filter(Boolean);

/** The line nearest to `line` that holds the quote, at most `slack` away, and where in it. */
export function locate(lines: readonly string[], line: number, quote: string, slack: number = LINE_SLACK): { line: number; cols: [number, number] } | null {
  for (const words of quoteLines(quote)) {
    for (let d = 0; d <= slack; d += 1) {
      for (const at of d ? [line - d, line + d] : [line]) {
        const cols = at >= 1 && at <= lines.length ? quoteIn(lines[at - 1]!, words) : null;
        if (cols) return { line: at, cols };
      }
    }
    // Only the first line that says something: the rest of a long quote is not what was pointed at.
    if (words.replace(/[^A-Za-z0-9_$@]/g, "").length >= 3) return null;
  }
  return null;
}

// ------------------------------------------------------- made safe in place

/** The value goes through something that makes it harmless, on the very line of the danger. */
const HARMLESS = /\b(?:\w*escape\w*|\w*sanitiz\w*|\w*sanitis\w*|encodeURI(?:Component)?|purify\w*|DOMPurify\b[.\w]*|parseInt|parseFloat|Number|int|Integer|basename|secure_filename|quote|shellescape|escapeshellarg|bleach\.clean|safe_join|timingSafeEqual|compare_digest)\s*\(/;
/** A query whose values are handed over beside its text. */
const QUERY = /\b(?:select|insert|update|delete|where|values|call|merge|with)\b/i;
const HANDED = /(?:\$\d|\?|%s|:\w+|@\w+)[^"'`]*["'`]\s*,\s*(?:\[|\(|\{|[A-Za-z_$])/;
/** Text put together on the line. */
const JOINED = /\$\{|["'`]\s*\+|\+\s*["'`]|\.format\s*\(|["']\s*%\s*[\w(]|["'`]\s*(?:\.|<>|\|\||&)\s*[$\w]|[$\w)]\s*(?:\.|<>|\|\||&)\s*["'`]/;
/** A hole in a string that its language fills in: "$x", "${x}", "#{x}", "#@x", "\(x)", "<%= x %>", "{{ x }}". */
const HOLE = /\$[A-Za-z_{(]|#[{@$]|\\#*\(|<%|\{\{/;
/** What stands right before a quote and makes it more than a string: f"{x}", s"$x", $"{x}", sql`...`, &"{x}". */
const PREFIXED = /[\w$@&)\]]["'`]/;
/** Whether a string on the line may have a value of the program in it. Its words are looked at only where they are a string's. */
function filled(p: Place, line: number): boolean {
  const code = p.code[line - 1] ?? "";
  const bare = p.bare[line - 1] ?? "";
  let words = "";
  for (let i = 0; i < bare.length; i += 1) words += code[i] === " " || code[i] === undefined ? bare[i] : "\u0001";
  return HOLE.test(words) || PREFIXED.test(code) || (langOf(p.path) === "Perl" && /@[A-Za-z_{$]/.test(words));
}
/** A line with a comment in it, or one too long: what is not there to be read may be what matters. */
const wholeLine = (p: Place, line: number): boolean => { const bare = p.bare[line - 1] ?? ""; return line < p.doubt && bare.length <= 2 * LONG && bare.trimEnd().length === (p.raw[line - 1] ?? "").trimEnd().length && bare.replace(/\s/g, "") === (p.raw[line - 1] ?? "").replace(/\s/g, ""); };

/** Whether every value handed over on the line goes through such a call: one cleaned beside one that is not saves nothing. */
function allCleaned(code: string): boolean {
  let rest = code.replace(/^[^=(]*[^=!<>(]=(?!=)/, "");
  let any = false;
  for (let m = HARMLESS.exec(rest); m; m = HARMLESS.exec(rest)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < rest.length && depth > 0; i += 1) depth += rest[i] === "(" ? 1 : rest[i] === ")" ? -1 : 0;
    // It runs on below: what else it is handed has not been seen.
    if (depth > 0) return false;
    // The object it is called on goes with it.
    rest = rest.slice(0, m.index).replace(/[\w$.]+\.$/, "") + rest.slice(i);
    any = true;
  }
  if (!any) return false;
  // What is left may be calls and constants, and no other name.
  return [...rest.replace(/\$\{/g, "{").matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*(?:\s*\??\.\s*[\w$]+)*(\s*\()?/g)].every((m) => m[1] !== undefined || /^(?:[A-Z][A-Z0-9_]+|await|return|new|const|let|var|true|false|null)$/.test(m[0]));
}

const madeSafe = (p: Place, line: number): boolean => {
  const bare = p.bare[line - 1] ?? "";
  if (!wholeLine(p, line) || filled(p, line)) return false;
  return allCleaned(p.code[line - 1] ?? "") || (QUERY.test(bare) && HANDED.test(bare) && !JOINED.test(bare.replace(/\$\d+/g, "?")));
};

// ------------------------------------------------------------ on the way

/** Hung in front of whatever comes after it, or on what it stands on. */
const HUNG = /\.\s*(?:use|Use|addHook|before|beforeEach|before_request|guard|middleware|plugin|register|filter|addFilter\w*|useGlobalGuards)\s*\(|\b(?:before_action|prepend_before_action|before_filter|before_request|beforeEach|authenticate_or_request\w*|permission_classes|preHandler|onRequest|preValidation|middleware|withAuth\w*|authorizeRequests|authorizeHttpRequests)\b|^\s*@\w/;
const EXPORTED = /\bexport\s+default\b|\bmodule\.exports\b/;
const IMPORTS = /^\s*(?:import\b|from\b|use\s|using\s|require(?:_relative|_once)?\b|include\b|(?:const|let|var)\s+[^=]+=\s*(?:await\s+)?(?:require|import)\s*\()/;

/** Where a statement that runs over several lines starts: back to the outermost bracket that is still open at this line. */
function startOf(p: Place, line: number): number {
  let depth = 0;
  let start = line;
  for (let i = line - 1; i >= 1 && i >= line - 40; i -= 1) {
    const l = p.code[i - 1] ?? "";
    if (l.length > 4 * LONG) return start;
    for (let k = l.length - 1; k >= 0; k -= 1) {
      const c = l[k]!;
      if (c === ")" || c === "]") depth += 1;
      else if (c === "(" || c === "[") { depth -= 1; if (depth < 0) { depth = 0; start = i; } }
      else if (depth === 0 && (c === ";" || c === "}" || c === "{")) return start;
    }
  }
  return start;
}

/** The part of a path a file is imported by: its name, or its folder's for an index. */
function importNames(path: string): string[] {
  const stem = baseName(path).replace(/\.\w+$/, "");
  const folder = path.split("/").at(-2);
  return /^(?:index|mod|__init__|route|main)$/.test(stem) && folder ? [folder] : [stem];
}

/** The names one file takes from another, by its import lines. */
function namesFrom(p: Place, path: string): Set<string> {
  const out = new Set<string>();
  const wanted = importNames(path);
  p.bare.forEach((l, i) => {
    if (l.length > 2 * LONG || !IMPORTS.test(l) && !/\bfrom\s*["']/.test(l)) return;
    if (!wanted.some((w) => new RegExp(`(?:^|[/."'\\s])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\.\\w+)?(?:["'\\s;)]|$)`).test(l))) return;
    let text = "";
    for (let j = i; j >= 0 && j > i - 30; j -= 1) { text = `${p.code[j]} ${text}`; if (/^\s*(?:import|from|const|let|var|use|using|require|include)\b/.test(p.code[j]!)) break; }
    for (const m of text.matchAll(/[A-Za-z_$][\w$]*/g)) if (!/^(?:import|from|const|let|var|require|await|type|as|use|using|include)$/.test(m[0])) out.add(m[0]);
  });
  return out;
}

interface Way {
  places: Map<string, Place>;
  /** The lines on the way, the danger's own last. */
  steps: Array<{ path: string; line: number; last: boolean }>;
  near: ReadonlySet<string>;
  /** The finding's own route, as far as it can be seen. */
  routes: string[];
  handlers: Set<string>;
  /** Questions left. A file can be written so that every line calls every other: past this nobody can say, and that is a no. */
  left: number;
  /** What was worked out once: the names a file takes from another, and the lines a name is called on. */
  names: Map<string, Set<string>>;
  calls: Map<string, number[]>;
}
const ASKED_MOST = 400;

const taken = (w: Way, p: Place, path: string): Set<string> => { const key = `${p.path}\0${path}`; const had = w.names.get(key) ?? namesFrom(p, path); w.names.set(key, had); return had; };
/** The lines of a file that say a name and could stop something, its imports apart. */
function callsOf(w: Way, q: Place, name: string): number[] {
  const key = `${q.path}\0${name}`;
  const had = w.calls.get(key);
  if (had) return had;
  const re = new RegExp(`(?<![\\w$])${name.replace(/[$?!]/g, "\\$&")}(?![\\w$])`);
  const out: number[] = [];
  q.code.forEach((l, i) => { if (l.includes(name) && re.test(l) && l.length <= 4 * LONG && !IMPORTS.test(l) && canStop(q, i + 1)) out.push(i + 1); });
  w.calls.set(key, out);
  return out;
}

/** An address the line says it is not: `!path.startsWith("/login")`. */
const NOT_THERE = /!\s*[\w$.]*(?:path|pathname|url)\b|!==?\s*["'`]\/|\bnot\b/i;
/** Whether a branch that opens at a line, or a question on it, is for our own route: what it says of an address takes ours in. */
function forUs(w: Way, p: Place, line: number, must: boolean): boolean {
  const spoken = routesOn(p, line);
  if (!spoken.length) return !must;
  if (NOT_THERE.test(p.bare[line - 1] ?? "")) return w.routes.length > 0 && !w.routes.some((r) => spoken.some((x) => x === "?" || covers(x, r) || covers(r, x)));
  return w.routes.length > 0 && w.routes.every((r) => spoken.some((x) => x !== "?" && covers(x, r)));
}

/** Whether a line that speaks of a route speaks of ours: its address, a prefix of it, or the name of what answers it. */
function oursToo(w: Way, p: Place, line: number): boolean {
  const from = startOf(p, line);
  let spoken: string[] = [];
  let text = "";
  for (let i = from; i <= line; i += 1) { spoken = spoken.concat(routesOn(p, i)); text += ` ${p.code[i - 1] ?? ""}`; }
  if (!spoken.length) return true;
  // The registration of the finding's own route.
  if (w.steps.some((s) => s.path === p.path && (s.line === line || fnsAt(p, s.line).some((f) => startOf(p, f.head) <= line && line <= f.head)))) return true;
  if (w.routes.some((r) => spoken.some((x) => covers(x, r)))) return true;
  const names = new Set([...w.handlers]);
  for (const s of w.steps) if (s.path !== p.path) for (const n of taken(w, p, s.path)) names.add(n);
  return [...names].some((n) => n.length > 2 && new RegExp(`(?<![\\w$])${n.replace(/\$/g, "\\$")}(?![\\w$])`).test(text));
}

/** `only:` and `except:` of a guard hung on a class. */
function leavesOut(p: Place, line: number, inside: readonly Fn[]): boolean {
  const l = p.bare[line - 1] ?? "";
  const names = inside.map((f) => f.name).filter(Boolean);
  const said = (list: string) => names.some((n) => new RegExp(`\\b${n}\\b`).test(list));
  const only = /\bonly:\s*(.*)$/.exec(l);
  if (only) return !said(only[1]!);
  const except = /\bexcept:\s*(.*)$/.exec(l);
  return except ? said(except[1]!) : false;
}

/** Whether everything on the way to the danger passes this line. */
function onTheWay(w: Way, path: string, line: number, deep: number, seen: Set<string>): boolean {
  const key = `${path}:${line}`;
  const p = w.places.get(path);
  if (!p || deep > 3 || seen.has(key) || (w.left -= 1) < 0 || line >= p.doubt) return false;
  seen.add(key);
  // One line of a call that only writes something down.
  const start = startOf(p, line);
  if (start !== line && isNote(p, start)) return false;
  const own = fnsAt(p, line);
  const inner = own.at(-1);
  const ours = (i: number): boolean => forUs(w, p, i, true);
  let through: boolean | undefined;
  /** Whether nothing comes out of the function, or of the file, without passing it. */
  const all = (): boolean => (through ??= passed(p, line, null, ours));

  for (const s of w.steps) {
    if (s.path !== path) continue;
    const around = fnsAt(p, s.line);
    const top = around[0];
    // Above it, in its own function or one that holds it.
    if (inner ? around.includes(inner) : !around.length) {
      if ((line < s.line || (line === s.line && !s.last)) && oursToo(w, p, line) && (line === s.line || passed(p, line, s.line, ours))) return true;
      continue;
    }
    if (own.length || !top) continue;
    // Outside every function of this file: on the route's own registration, on its class, or hung above it.
    const from = startOf(p, top.head);
    if (line >= from && line <= top.head) return true;
    if (line >= from) continue;
    const type = p.types.find((t) => t.from <= line && line <= t.to);
    if (type && !(type.from <= s.line && s.line <= type.to)) continue;
    if (!type && /^\s*@\w/.test(p.code[line - 1] ?? "")) continue;
    if (HUNG.test(p.code[line - 1] ?? "") && !leavesOut(p, line, around) && oursToo(w, p, line) && passed(p, line, from, ours)) return true;
  }

  // Below the danger, in its own function: wherever that function is called from, this line comes too late.
  if (own.some((f) => w.steps.some((s) => s.path === path && fnsAt(p, s.line).includes(f)))) return false;
  if (w.near.has(path) && isFrontFile(path) && (!own.length || own.some((f) => EXPORTED.test(p.code[f.head - 1] ?? "") || /^(?:middleware|proxy|handle|onRequest)$/.test(f.name)))) return all() && forUs(w, p, line, false) && inFront(w, p);

  // Inside a function with a name, or the one its file gives away: as good as the places it is called from. A file that hangs up our own router is read by its order instead.
  const given = own.find((f) => EXPORTED.test(p.code[f.head - 1] ?? ""));
  const hangsOurs = w.steps.some((s) => s.path !== path && taken(w, p, s.path).size > 0);
  const named = given ? (hangsOurs ? undefined : given) : [...own].reverse().find((f) => f.name.length > 2);
  if (named) {
    if (!all()) return false;
    for (const [at, q] of w.places) {
      const from = at === path ? new Set<string>() : taken(w, q, path);
      if (at !== path && !from.size) continue;
      const names = given && at !== path ? [...from] : [named.name];
      for (const n of names) {
        if (n.length <= 2) continue;
        for (const i of callsOf(w, q, n)) {
          if (at === path && i >= named.from && i <= named.to) continue;
          if (onTheWay(w, at, i, deep + 1, seen)) return true;
          if (w.left < 0) return false;
        }
      }
    }
    return false;
  }

  if (!w.near.has(path) || w.steps.some((s) => s.path === path) || !all()) return false;
  // A router or middleware file in front of the door.
  const text = p.code[line - 1] ?? "";
  // A function with no name is run by what it was handed to: that has to hang it in front of things.
  if (inner && !own.every((f) => EXPORTED.test(p.code[f.head - 1] ?? "") || HUNG.test(p.code[f.head - 1] ?? ""))) return false;
  if (!inner && !HUNG.test(text) && !routesOn(p, line).length) return false;
  if (!oursToo(w, p, inner && !EXPORTED.test(p.code[inner.head - 1] ?? "") ? inner.head : line)) return false;
  return !mountedBefore(w, p, line);
}

/** A file the framework runs first: for the routes its matcher takes in. With a matcher and no route we know, nobody can say. */
function inFront(w: Way, p: Place): boolean {
  const list = matcherOf(p);
  if (!list) return true;
  return w.routes.length > 0 && w.routes.every((r) => list.some((m) => matches(m, r)));
}

/** Whether the router of the finding is hung up before the guard is: then the guard never sees it. */
function mountedBefore(w: Way, p: Place, line: number): boolean {
  for (const s of w.steps) {
    const names = [...taken(w, p, s.path)].filter((n) => n.length > 2);
    if (!names.length) continue;
    const at = p.code.findIndex((l) => !IMPORTS.test(l) && /\(/.test(l) && names.some((n) => new RegExp(`(?<![\\w$])${n.replace(/\$/g, "\\$")}(?![\\w$])`).test(l)));
    if (at >= 0 && at + 1 < line) return true;
  }
  return false;
}

/** In a file of settings: whether the line stands in a block that holds the other one too, and not in a neighbour's. */
function inBlock(p: Place, line: number, target: number): boolean {
  const depth = (l: string): number => /^[ \t]*/.exec(l)![0].replace(/\t/g, "    ").length;
  // In a list, what stands beside the words after the dash belongs to that one entry.
  const head = p.code[line - 1] ?? "";
  const own = depth(head) + (/^\s*-\s+[\w"']+\s*:/.test(head) ? 2 : 0);
  for (let i = line + 1; i <= target; i += 1) {
    const l = p.code[i - 1] ?? "";
    if (l.trim() && (depth(l) < own || /^\s*\[[^\]]*\]\s*$/.test(l))) return false;
  }
  return true;
}

export interface GuardWorld {
  finding: Pick<SafetyFinding, "path" | "line" | "trail">;
  texts: ReadonlyMap<string, string>;
  near: ReadonlySet<string>;
  changed?: ReadonlyMap<string, ReadonlySet<number>>;
}

/**
 * Whether the quoted line can stop this finding. "holds": it is there, is code that can stop something, and stands on the way to the danger. "elsewhere": a true line that code
 * cannot tie to the path, or (with `changed`, the re-check) one this branch did not add or change: it was there before and did not stop it. "none": not there, or a comment, a string or blank.
 */
export function guardHolds(g: Pointer | undefined, x: GuardWorld): "holds" | "elsewhere" | "none" {
  if (!g) return "none";
  const text = x.texts.get(g.path);
  if (text === undefined) return "none";
  const p = placeIn(x.texts, g.path)!;
  const found = locate(text.replace(/\r\n?/g, "\n").split("\n"), g.line, g.quote);
  if (!found || isAside(p, found.line)) return "none";
  // The words pointed at have to be code themselves: not what is said in a comment at the line's end, nor inside a string.
  const words = (p.code[found.line - 1] ?? "").slice(...found.cols);
  if (!/[A-Za-z_]{2}/.test(words) && !isFlat(g.path)) return "none";

  const { line } = found;
  if (x.changed && !x.changed.get(g.path)?.has(line)) return "elsewhere";

  const places = new Map<string, Place>([[g.path, p]]);
  const steps: Way["steps"] = [...x.finding.trail.filter((t) => t.path !== x.finding.path || t.line !== x.finding.line).map((t) => ({ path: t.path, line: t.line, last: false })), { path: x.finding.path, line: x.finding.line, last: true }];
  for (const path of new Set([...steps.map((s) => s.path), ...x.near])) {
    const q = places.has(path) ? null : placeIn(x.texts, path);
    if (q) places.set(path, q);
  }
  // The danger's own line, when the value is made harmless right there.
  if (g.path === x.finding.path && line === x.finding.line) return !isFlat(g.path) && madeSafe(p, line) ? "holds" : "elsewhere";
  if (!canStop(p, line)) return "elsewhere";
  if (isFlat(g.path)) return steps.some((s) => s.path === g.path && line < s.line && inBlock(p, line, s.line)) ? "holds" : "elsewhere";

  const routes = new Set<string>();
  const handlers = new Set<string>();
  // Past a line that nobody can take apart, a step stands in no function we know.
  const known = steps.filter((s) => s.line < (places.get(s.path)?.doubt ?? Infinity));
  if (!known.length) return "elsewhere";
  for (const s of steps) {
    const own = routeOfPath(s.path);
    if (own) routes.add(own);
    const q = places.get(s.path);
    if (!q) continue;
    for (const f of fnsAt(q, s.line)) {
      if (f.name.length > 2) handlers.add(f.name);
      for (let i = Math.max(1, startOf(q, f.head)); i <= f.head; i += 1) for (const r of routesOn(q, i)) routes.add(r);
      for (let i = f.from; i < f.head; i += 1) for (const r of routesOn(q, i)) routes.add(r);
    }
    for (let i = startOf(q, s.line); i <= s.line; i += 1) for (const r of routesOn(q, i)) routes.add(r);
  }
  return onTheWay({ places, steps: known, near: x.near, routes: [...routes], handlers, left: ASKED_MOST, names: new Map(), calls: new Map() }, g.path, line, 0, new Set()) ? "holds" : "elsewhere";
}

/** A place as a row writes it, "src/a.ts:12". */
export function spotOf(at: string): { path: string; line: number } | null {
  const m = /^(.*):(\d{1,9})$/s.exec(at);
  return m && m[1] ? { path: m[1], line: Number(m[2]) } : null;
}

/** Of a row's further places, those the line holds for too. Each is asked about alone, and without the first one's trail, which does not lead to it. */
export function placesHeld(g: Pointer | undefined, x: { also: readonly string[] } & Omit<GuardWorld, "finding">): string[] {
  const { also, ...world } = x;
  return also.filter((at) => { const s = spotOf(at); return !!s && x.texts.has(s.path) && guardHolds(g, { ...world, finding: { ...s, trail: [] } }) === "holds"; });
}

// ---------------------------------------------------------------- constants

const LITERAL_WORD = /^(?:true|false|null|undefined|None|True|False|nil|NULL)$/;

/** What may stand in front of the call: a name for its answer, and the call's own name. A property set to the answer is not: what comes back may be from outside. */
const BEFORE_CALL = /^\s*(?:(?:export\s+)?(?:const|let|var|val|final)\s+[^=()]*=\s*|[\w$]+\s*:?=\s*|return\s+)?(?:await\s+|yield\s+)?[\w$][\w$.:?>\\-]*$/;

/** Whether code can see that everything handed over on this line is written out in it: one call, no name among what it is given, no text put together from parts. */
export function allLiteral(p: Place, line: number): boolean {
  if (!wholeLine(p, line) || filled(p, line)) return false;
  const code = (p.code[line - 1] ?? "").trimEnd();
  const open = code.indexOf("(");
  if (open < 0 || !BEFORE_CALL.test(code.slice(0, open))) return false;
  if (code.includes("${")) return false;
  // Every bracket closed on the line: what runs on below has not been seen.
  let depth = 0;
  let end = -1;
  for (let i = open; i < code.length && end < 0; i += 1) {
    if (code[i] === "(") depth += 1;
    else if (code[i] === ")") { depth -= 1; if (depth === 0) end = i; }
  }
  if (end < 0 || !code.slice(open + 1, end).trim() || !/^[\s;,]*$/.test(code.slice(end + 1))) return false;
  return [...code.slice(open + 1, end).matchAll(/[A-Za-z_$][\w$]*(\s*[:=](?![=:]))?/g)].every((m) => m[1] !== undefined || LITERAL_WORD.test(m[0]));
}
