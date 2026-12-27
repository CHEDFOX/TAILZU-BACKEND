/**
 * WHETHER EVERYTHING THAT GOES ON DOWN A FUNCTION HAS PASSED A LINE. A check above the danger is worth nothing when it stands in a branch that was closed
 * before the danger, or when it finds out and does nothing about it:
 *
 *   if (preview) { if (!admin) return; show(); }      asked only of those who come for a preview
 *   if (!admin) { logger.warn("not an admin"); }      asked, and let through
 *
 * So a line is passed by all when no branch it stands in ends before the danger; and an `if` that ends before the danger counts only when what it does is
 * leave: return, throw, or one of the few calls that never come back. What cannot be told is "not passed", and then the finding stays.
 *
 * It reads the code view of place.ts (comments and strings blanked): by brackets, or by indents where a language has no brackets.
 *
 * Pure.
 */
import { headOf, indentOf, langOf, type Block, type Place } from "./place.js";

/** The languages whose blocks are told by their indents. */
const BY_INDENT = new Set(["Python", "Ruby", "Elixir", "Nim", "Shell", "Lua", "Julia", "Visual Basic", "F#", "Haskell", "OCaml", "Clojure", "Elm", "Erlang"]);

/** Heads of what may not run, or not for everyone. */
const BRANCH = /^(?:else\s+)?(?:if|unless|elif|elsif|elseif|guard|while|until|for|foreach|switch|match|when|case|select|catch|except|rescue|cond|loop)\b|^else\b/;
/** Those of them that ask once, and whose body says what comes of it. */
const ASKS = /^(?:else\s+)?(?:if|unless|elif|elsif|elseif|guard)\b/;
const TRIES = /^(?:try|do|begin)\b/;
const CATCHES = /^\s*(?:catch|except|rescue)\b/;

/** What ends the way: a word of the language, or a call that is known not to come back. */
const LEAVES = /^(?:else\s+)?(?:return|throw|raise|exit|die|abort|halt)\b|^(?:else\s+)?(?:await\s+)?(?:abort\w*|panic!?|fatalError|preconditionFailure|notFound|forbidden|unauthorized|redirect|permanentRedirect|process\.exit|sys\.exit|os\._exit|log\.Fatal\w*|wp_die|error(?=\s*\(\s*\d{3}\b))\s*\(|\band\s+return\b/;
/** Leaves for good: what no `catch` round it takes back. */
const RETURNS = /^(?:else\s+)?(?:return|exit|die|process\.exit|sys\.exit)\b|\band\s+return\b/;
/** What a function in front of the door may do instead of leaving: end the answer there, where its framework then stops. */
const ENDS = /\b(?:Abort\w*\s*\(|halt\b|redirect_to\b|render\b|head\s+:)/;
/** Handing on to what comes next. */
const NEXT = /(?<![\w$.])(?:\$?next|call_next|proceed|done)\s*\(|\.(?:next|Next|doFilter|proceed)\s*\(/;

/** `words if asked`, as Ruby and Perl write it. Python's `a if b else c` is a value. */
const ASKED_AFTER = /\S\s+(?:if|unless)\s+\S/;
const afterwards = (s: string): boolean => ASKED_AFTER.test(s) && !/^(?:else\s+)?(?:if|unless|elif|elsif|guard)\b/.test(s) && !/\belse\b/.test(s);
const GIVES = /^(?:(?:export|const|let|var|val|final|my|local|auto|static)\b|[\w$.[\]]+\s*:?=(?!=)|return\b|throw\b|raise\b)/;

/** Longer than this and a body is not read: it does not count as one that leaves. */
const BODY_MAX = 20_000;

/** What stands after the bracketed condition of a head: "" when that is all of it, null when it has no brackets. */
function restOf(head: string): string | null {
  const m = /^(?:else\s+)?[a-z]+\s*(?=\()/.exec(head);
  if (!m) return null;
  let deep = 0;
  for (let i = m[0].length; i < head.length; i += 1) { if (head[i] === "(") deep += 1; else if (head[i] === ")") { deep -= 1; if (deep === 0) return head.slice(i + 1).trim(); } }
  return null;
}
/** Whether words are the head of a branch and nothing more: `if (a) b = ` is one with its body in it. */
const isHead = (text: string): boolean => { if (!BRANCH.test(text)) return false; const rest = restOf(text); return !rest || (!/^(?:=(?!=)|[\w$])/.test(rest) || /^(?:as|is|in|and|or|else|then|do)\b/.test(rest)); };

/** The statements of a stretch that stand in no block of their own, blocks as "{}". */
function statements(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let round = 0;
  let curly = 0;
  const end = (): void => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    if (c === "{") { if (curly === 0 && round === 0) cur += "{}"; curly += 1; continue; }
    if (c === "}") {
      curly = Math.max(0, curly - 1);
      if (curly === 0 && round === 0 && (BRANCH.test(cur.trim()) || TRIES.test(cur.trim()) || /^\{\}$/.test(cur.trim()))) end();
      continue;
    }
    if (curly) continue;
    if (c === "(" || c === "[") round += 1;
    else if (c === ")" || c === "]") round = Math.max(0, round - 1);
    if (round === 0 && c === ";") { end(); continue; }
    // The body of a condition may stand on the next line with nothing round it.
    if (round === 0 && c === "\n") { const t = cur.trim(); if (t && !/^else$/.test(t) && !(BRANCH.test(t) && restOf(t) === "")) end(); else cur += " "; continue; }
    cur += c;
  }
  end();
  return out;
}
const leavesBy = (s: string, how: RegExp): boolean => how.test(s) && !afterwards(s);
const leaves = (text: string, how: RegExp = LEAVES): boolean => text.length <= BODY_MAX && statements(text).some((s) => leavesBy(s, how));

/** A statement that is a value or a call for its own sake: whether going on past it says anything was asked. */
function letsThrough(s: string, inFront: boolean): boolean {
  if (GIVES.test(s)) return afterwards(s) && !leavesBy(s.replace(/\s(?:if|unless)\s.*$/, ""), LEAVES);
  if (/^void\b|\.catch\s*\(/.test(s)) return true;
  if (afterwards(s)) { const does = s.replace(/\s(?:if|unless)\s.*$/, ""); return !LEAVES.test(does) && !(inFront && ENDS.test(does)); }
  // Only what stands outside every bracket: `a && b()` runs b for some, `a || leave()` stops the others.
  let flat = "";
  let round = 0;
  for (const c of s) { if (c === "(" || c === "[") { if (!round) flat += "()"; round += 1; } else if (c === ")" || c === "]") round = Math.max(0, round - 1); else if (!round) flat += c; }
  if (/\?(?![.?])/.test(flat)) return !(inFront && NEXT.test(s));
  const last = flat.split(/&&|\|\||\band\b|\bor\b/);
  return last.length > 1 && !LEAVES.test(last[last.length - 1]!.trim());
}

/** Whether only a neighbour's side of an `#if` holds the line: the compiler may never see it. */
function compiledAway(p: Place, line: number, to: number): boolean {
  let deep = 0;
  for (let i = line + 1; i <= to; i += 1) {
    const m = /^\s*#\s*(if|ifdef|ifndef|else|elif\w*|endif)\b/.exec(p.code[i - 1] ?? "");
    if (!m) continue;
    if (m[1]!.startsWith("if")) deep += 1;
    else if (deep === 0) return true;
    else if (m[1] === "endif") deep -= 1;
  }
  return false;
}

// --------------------------------------------------------------- by brackets

interface Flow { code: string; starts: readonly number[]; blocks: readonly Block[] }
const lineAt = (f: Flow, at: number): number => { let lo = 0; let hi = f.starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (f.starts[m]! <= at) lo = m; else hi = m - 1; } return lo + 1; };
/** Where the first word of a line stands. */
const wordAt = (f: Flow, line: number): number => {
  let i = f.starts[line - 1] ?? f.code.length;
  while (i < f.code.length && /[\s})\];,]/.test(f.code[i]!) && f.code[i] !== "\n") i += 1;
  return i;
};
/** What a block is the body of. A head cut by a `;` of its own is read from the start of its line. */
function headWords(f: Flow, b: Block): { text: string; at: number } {
  const h = headOf(f.code, b.a);
  const first = f.starts[lineAt(f, h.at) - 1]!;
  const line = f.code.slice(first, b.a);
  const own = line.length - line.replace(/^[\s})\];,]+/, "").length;
  const even = (s: string): boolean => { let n = 0; for (const c of s) n += c === "(" ? 1 : c === ")" ? -1 : 0; return n === 0; };
  if (isHead(line.slice(own).trim()) && !BRANCH.test(h.text) && even(line)) return { text: line.slice(own).trim(), at: first + own };
  const lead = f.code.slice(h.at, b.a);
  return { text: h.text, at: h.at + (lead.length - lead.trimStart().length) };
}

interface Asks { at: number; body: [number, number]; branch: string }
/** The end of a statement that starts at `at`: past its `;`, or the line's end outside every bracket. */
function endOf(f: Flow, at: number): number {
  let deep = 0;
  let any = false;
  for (let i = at; i < f.code.length && i < at + BODY_MAX; i += 1) {
    const c = f.code[i]!;
    if ("([{".includes(c)) deep += 1;
    else if (")]}".includes(c)) { deep -= 1; if (deep < 0) return i; }
    else if (deep === 0 && c === ";") return i + 1;
    else if (deep === 0 && c === "\n" && any && !/^\s*(?:[.?:&|]|and\b|or\b)/.test(f.code.slice(i + 1, i + 80))) return i;
    if (!/\s/.test(c)) any = true;
  }
  return Math.min(f.code.length, at + BODY_MAX);
}

/** The condition whose words the place is part of, with what it governs, or null when it is part of none. */
function asksAt(f: Flow, at: number): Asks | null {
  // Its body in brackets: the next block whose head takes the place in. One inside the condition itself is stepped over.
  let i = after(f, at);
  for (let tries = 0; tries < 6 && i < f.blocks.length; tries += 1) {
    const b = f.blocks[i]!;
    if (b.a > at + 4_000) break;
    const h = headWords(f, b);
    if (h.at <= at && isHead(h.text)) return { at: h.at, body: [b.a + 1, b.b], branch: h.text };
    i = after(f, b.b);
  }
  // Its body with nothing round it.
  const m = /^(?:else\s+)?(?:if|unless|while|for|foreach)\b\s*/.exec(f.code.slice(at, at + 200));
  if (!m) return null;
  let j = at + m[0].length;
  if (f.code[j] !== "(") return null;
  for (let deep = 0; j < f.code.length && j < at + BODY_MAX; j += 1) { if (f.code[j] === "(") deep += 1; else if (f.code[j] === ")") { deep -= 1; if (deep === 0) break; } }
  return { at, body: [j + 1, endOf(f, j + 1)], branch: m[0].trim() };
}
/** The first block that opens at or after a place. */
function after(f: Flow, at: number): number { let lo = 0; let hi = f.blocks.length; while (lo < hi) { const m = (lo + hi) >> 1; if (f.blocks[m]!.a < at) lo = m + 1; else hi = m; } return lo; }

/** The other branches of a condition, in order. */
function others(f: Flow, first: Asks): { list: Asks[]; end: number } {
  const list: Asks[] = [];
  let end = first.body[1];
  for (let n = 0; n < 30; n += 1) {
    const m = /^[\s};]*(?=else\b|elseif\b|elif\b)/.exec(f.code.slice(end, end + 400));
    if (!m) break;
    const at = end + m[0].length;
    const next = asksAt(f, at) ?? (() => { const from = at + 4; return { at, body: [from, endOf(f, from)] as [number, number], branch: "else" }; })();
    if (next.at < at) break;
    list.push(next);
    end = Math.max(next.body[1], at + 4);
  }
  return { list, end };
}

function byBrackets(p: Place, f: Flow, line: number, to: number | null, ours: (line: number) => boolean): boolean {
  const target = to === null ? null : wordAt(f, to);
  const has = ([a, b]: readonly [number, number]): boolean => target !== null && a <= target && target < b;
  const slice = ([a, b]: readonly [number, number]): string => f.code.slice(a, b);

  /** `deep`: from a line that leaves to the condition it is the body of, and no further. */
  const at = (pos: number, deep: number): boolean => {
    const asks = asksAt(f, pos);
    let how = "";
    if (asks) {
      if (has(asks.body)) return true;
      const rest = others(f, asks);
      if (rest.list.some((x) => has(x.body))) return true;
      if (!ASKS.test(asks.branch)) return false;
      const body = slice(asks.body);
      const inFront = to === null && (ENDS.test(statements(body).join("\n")) || (NEXT.test(f.code.slice(asks.at, rest.end)) && !NEXT.test(f.code.slice(rest.end, endOfFn(f, pos)))));
      if (!leaves(body) && !inFront) return false;
      if (/^else\b|^el/.test(asks.branch) && !leftBefore(f, asks.at)) return false;
      how = leaves(body, RETURNS) ? "returns" : "leaves";
      pos = asks.at;
    } else {
      const end = endOf(f, pos);
      if (has([pos, end])) return true;
      const s = f.code.slice(pos, end).replace(/[\s;]+/g, " ").trim();
      if (letsThrough(s, to === null)) return false;
      how = leavesBy(s, RETURNS) ? "returns" : leavesBy(s, LEAVES) ? "leaves" : "";
      // The one statement under a condition that has no brackets.
      const head = /(?:^|[\n;{}])[\s})]*((?:else\s+)?(?:if|unless|while|for|foreach)\b[^\n;{}]*\)|else)\s*$/.exec(f.code.slice(Math.max(0, pos - 600), pos));
      if (head) return how !== "" && deep === 0 && ASKS.test(head[1]!) ? at(Math.max(0, pos - 600) + head.index + head[0].indexOf(head[1]!), 1) : false;
    }

    // The branches it stands in, the inmost first.
    const round = f.blocks.filter((b) => b.a < pos && pos < b.b).sort((x, y) => y.a - x.a);
    for (const [i, b] of round.entries()) {
      if (has([b.a, b.b])) return !laterCase(f, b, pos, target!);
      if (b.fn) return target === null;
      const h = headWords(f, b);
      if (isHead(h.text)) {
        if (ours(lineAt(f, h.at))) continue;
        return !asks && i === 0 && how !== "" && deep === 0 && ASKS.test(h.text) ? at(h.at, 1) : false;
      }
      if (TRIES.test(h.text) && how !== "returns") {
        // What is thrown here is caught here: then the way ends only if the one that catches it leaves.
        let next = b.b + 1;
        for (let n = 0; n < 10 && CATCHES.test(f.code.slice(next, next + 200)); n += 1) {
          const c = f.blocks[after(f, next)];
          if (!c || !leaves(slice([c.a + 1, c.b]))) return false;
          next = c.b + 1;
        }
      }
    }
    return true;
  };
  return at(wordAt(f, line), 0) && !compiledAway(p, line, to ?? lineAt(f, endOfFn(f, wordAt(f, line))));
}

/** Where the function round a place ends. */
function endOfFn(f: Flow, at: number): number {
  let best = f.code.length;
  for (const b of f.blocks) if (b.fn && b.a < at && at < b.b && b.b < best) best = b.b;
  return best;
}
/** Whether every branch before an `else` leaves too: else the ones that took it never came to this question. */
function leftBefore(f: Flow, at: number): boolean {
  let end = at;
  for (let n = 0; n < 30; n += 1) {
    const back = f.code.slice(Math.max(0, end - 400), end).trimEnd();
    if (!back.endsWith("}")) return false;
    const close = Math.max(0, end - 400) + back.length - 1;
    const b = f.blocks.find((x) => x.b === close);
    if (!b || !leaves(f.code.slice(b.a + 1, b.b))) return false;
    const h = headWords(f, b);
    if (!/^else\b|^el/.test(h.text)) return ASKS.test(h.text);
    end = h.at;
  }
  return false;
}
/** Whether another `case` of the same block starts between the two. */
function laterCase(f: Flow, b: Block, from: number, to: number): boolean {
  let deep = 0;
  const text = f.code.slice(from, to + 200);
  for (let i = 0; i <= to - from; i += 1) {
    if (text[i] === "{") deep += 1;
    else if (text[i] === "}") deep -= 1;
    else if (deep <= 0 && (i === 0 || text[i - 1] === "\n") && /^\s*(?:case\b[^\n]*:|default\s*:)/.test(text.slice(i, i + 200))) return b.b > from;
  }
  return false;
}

// ----------------------------------------------------------------- by indents

const CLOSER = /^\s*(?:[)\]}]|end\b|fi\b|done\b|esac\b)/;
const FN_LINE = /^\s*(?:(?:private|protected|public|async|local|static)\s+)*(?:def|defp|function|func|proc|sub)\b|^\s*[\w-]+\s*\(\)\s*\{?/;

function byIndent(p: Place, line: number, to: number | null, ours: (line: number) => boolean): boolean {
  const last = p.code.length;
  const text = (i: number): string => p.code[i - 1] ?? "";
  const deep = (i: number): number => indentOf(text(i));
  /** The last line of what stands under a line. */
  const under = (i: number): number => { let end = i; for (let j = i + 1; j <= last; j += 1) { if (!text(j).trim()) continue; if (deep(j) <= deep(i) && !/^\s*[)\]}]/.test(text(j))) break; end = j; } return end; };
  /** What a condition does: the words after it on its line, and the lines right under it. */
  const does = (i: number): string => {
    const end = under(i);
    let body = i + 1;
    // A condition over several lines ends where its brackets do.
    let round = 0;
    for (let j = i; j <= end; j += 1) { for (const c of text(j)) round += "([".includes(c) ? 1 : ")]".includes(c) ? -1 : 0; if (round <= 0) { body = j + 1; break; } }
    let least = Infinity;
    for (let j = body; j <= end; j += 1) if (text(j).trim()) least = Math.min(least, deep(j));
    const own = [];
    for (let j = body; j <= end; j += 1) if (text(j).trim() && deep(j) === least) own.push(text(j).trim());
    const inline = /(?::|\bthen\b|\bdo:)\s*(\S.*)$/.exec(text(body - 1))?.[1];
    return [...(inline ? [inline] : []), ...own].join("\n");
  };
  const goes = (i: number, how: RegExp): boolean => does(i).split("\n").some((s) => leavesBy(s, how));

  const at = (from: number, level: number): boolean => {
    let i = from;
    const s = text(i).trim();
    let how = "";
    const asks = BRANCH.test(s);
    if (asks) {
      let end = under(i);
      if (to !== null && i < to && to <= end) return true;
      while (end < last) {
        let j = end + 1;
        while (j <= last && !text(j).trim()) j += 1;
        if (j > last || deep(j) !== deep(i) || !/^\s*(?:else|elif|elsif)\b/.test(text(j))) break;
        end = under(j);
        if (to !== null && j <= to && to <= end) return true;
      }
      if (!ASKS.test(s) || !(goes(i, LEAVES) || (to === null && ENDS.test(does(i))))) return false;
      if (/^el/.test(s)) {
        for (let j = i - 1; ; j -= 1) {
          if (j < 1 || (text(j).trim() && deep(j) < deep(i))) return false;
          if (!text(j).trim() || deep(j) > deep(i)) continue;
          if (!goes(j, LEAVES)) return false;
          if (!/^\s*el/.test(text(j))) break;
        }
      }
      how = goes(i, RETURNS) ? "returns" : "leaves";
    } else {
      if (letsThrough(s, to === null)) return false;
      how = leavesBy(s, RETURNS) ? "returns" : leavesBy(s, LEAVES) ? "leaves" : "";
    }
    let own = deep(i);
    let first = true;
    for (i -= 1; i >= 1 && own > 0; i -= 1) {
      const l = text(i);
      if (!l.trim() || deep(i) >= own || CLOSER.test(l)) continue;
      own = deep(i);
      const inside = to !== null && to <= under(i);
      if (inside) return true;
      if (FN_LINE.test(l)) return to === null;
      const h = l.trim();
      const branch = BRANCH.test(h) || /->\s*$/.test(h) || /\.\w+.*\bdo\b(?:\s*\|[^|]*\|)?\s*$/.test(h) && /\.(?:each\w*|times|map|select|upto|step)\b/.test(h);
      if (branch) {
        if (ours(i)) { first = false; continue; }
        return !asks && first && how !== "" && level === 0 && ASKS.test(h) ? at(i, 1) : false;
      }
      if (TRIES.test(h) && how !== "returns") {
        for (let j = under(i) + 1; j <= last; j = under(j) + 1) {
          while (j < last && !text(j).trim()) j += 1;
          if (deep(j) !== own || !/^\s*(?:except|rescue|else|finally|ensure)\b/.test(text(j))) break;
          if (/^\s*(?:except|rescue)\b/.test(text(j)) && !goes(j, LEAVES)) return false;
        }
      }
      first = false;
    }
    return true;
  };
  return at(line, 0);
}

/**
 * Whether everything that comes to line `to` has passed line `line` and what it does to them. `to` null: everything that comes out of the function the line stands in, or of the file.
 * `ours`: whether the branch that opens at a line is taken by all who are on our way (it asks for our own route).
 */
export function passed(p: Place, line: number, to: number | null, ours: (line: number) => boolean = () => false): boolean {
  if (line >= p.doubt || (to !== null && (to <= line || to >= p.doubt))) return false;
  if (BY_INDENT.has(langOf(p.path))) return byIndent(p, line, to, ours);
  return p.flow ? byBrackets(p, p.flow, line, to, ours) : false;
}
