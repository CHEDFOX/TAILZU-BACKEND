/**
 * A FILE AS A MODEL MAY SEE IT, AND THE LINES A PAGE MAY SHOW (docs/code-safety.md).
 *
 * Secret values never go to a model, into a row or onto a page. But a key and a flaw often stand on one line, and a file nobody may read is a hole in the
 * check. So only the VALUE is blanked, and only the sentence that speaks to the reviewer: the code around them stays, and so does every line number.
 *
 * Then the result is searched again with everything we have. A line in which something is still found goes whole and is counted in `lost`; if that does not
 * clean the file, the answer is null and no model sees it. What was taken out was not looked at, and whoever closes a window has to say so (ledger.ts).
 */
import { scanForSecrets } from "../policy.js";
import { isCodeLanguage, languageOf } from "../project/lang.js";
import { spanHash } from "../project/map.js";
import { keyLeft } from "../secrets/keyBlocks.js";
import { baitIn } from "./sweep/bait.js";
import { withoutHidden } from "./sweep/hidden.js";
import { likelyKeys, nearSecrets, safetySecrets } from "./sweep/secrets.js";

export const HELD = "[secret]";
export const HELD_LINE = "[line withheld: it holds a secret]";
export const BAIT = "[removed: it talks to the reviewer]";

/** Blanking can bring something new to light (what stood behind a value now stands beside another name). It settles in two rounds or it never does. */
const ROUNDS = 4;

interface Cut { from: number; to: number; word: string }

const startsOf = (text: string): number[] => {
  const out = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(i + 1);
  return out;
};

/** In order, and those that touch as one. */
function inOrder(cuts: Cut[]): Cut[] {
  cuts.sort((a, b) => a.from - b.from || (a.word === HELD ? -1 : 1));
  const out: Cut[] = [];
  for (const c of cuts) {
    const last = out[out.length - 1];
    if (last && c.from < last.to) {
      last.to = Math.max(last.to, c.to);
      if (c.word === HELD) last.word = HELD;
    } else out.push({ ...c });
  }
  return out;
}

/** What has to go: secrets first, for a sentence can hold one. Null: the file is one, whatever is in it. */
function cutsIn(path: string, text: string, bait: boolean): Cut[] | null {
  const starts = startsOf(text);
  const cuts: Cut[] = [];
  for (const p of safetySecrets(path, text, { every: true, said: true })) {
    const from = starts[p.line - 1]! + p.from;
    const to = starts[p.lineTo - 1]! + p.to;
    if (to <= from) return null;
    cuts.push({ from, to, word: HELD });
  }
  for (const k of likelyKeys(text)) cuts.push({ ...k, word: HELD });
  if (bait) for (const b of baitIn(path, text)) cuts.push({ from: b.from, to: b.to, word: BAIT });
  return inOrder(cuts);
}

/** The cuts made, each line of a long one with its own word, so that the lines stay where they are. */
function blank(text: string, cuts: readonly Cut[]): { text: string; held: number } {
  const out: string[] = [];
  let at = 0;
  let held = 0;
  for (const c of cuts) {
    const gone = text.slice(c.from, c.to);
    out.push(text.slice(at, c.from), gone.split("\n").map((l) => (l.trim() ? c.word + (l.endsWith("\r") ? "\r" : "") : l)).join("\n"));
    held += gone.length;
    at = c.to;
  }
  out.push(text.slice(at));
  return { text: out.join(""), held };
}

/** What may be a password by where it stands. Only the value goes, however often it is looked for: a line is not lost over a guess. In a sentence with no file a plain word is only a word. */
const guessedIn = (path: string, text: string): Cut[] => nearSecrets(path, text, path === "").map((b) => ({ ...b, word: HELD }));

/** The search and the blanking, until there is nothing left to find. `lost`: lines that had to go whole. Null: it never got clean. */
function clean(path: string, text: string, bait: boolean): { text: string; lost: number[]; held: number } | null {
  const first = cutsIn(path, text, bait);
  if (!first) return null;
  let { text: now, held } = blank(text, inOrder([...first, ...guessedIn(path, text)]));
  const lost = new Set<number>();
  for (let round = 0; round < ROUNDS; round++) {
    const left = cutsIn(path, now, bait);
    if (!left) return null;
    if (!left.length) {
      const more = inOrder(guessedIn(path, now));
      if (more.length) { const next = blank(now, more); now = next.text; held += next.held; if (round < ROUNDS - 1) continue; }
    }
    // A piece of a private key in a form that was not foreseen: then nobody reads the file.
    if (!left.length) return scanForSecrets([{ path, content: now }]).length || keyLeft(text, now) ? null : { text: now, lost: [...lost].sort((a, b) => a - b), held };
    const lines = now.split("\n");
    const starts = startsOf(now);
    let n = 0;
    for (const c of left) {
      while (n + 1 < starts.length && starts[n + 1]! <= c.from) n++;
      for (let i = n; i < lines.length && starts[i]! < c.to; i++) {
        if (lines[i]!.startsWith(HELD_LINE)) continue;
        held += lines[i]!.length;
        lines[i] = HELD_LINE;
        lost.add(i + 1);
      }
    }
    now = lines.join("\n");
  }
  return null;
}

/**
 * The file as a model may see it: each secret VALUE and each planted sentence blanked, the code around it and the line count kept. `lost`: lines that had to
 * go whole. `held`: how many characters were taken out. Null: it could not be made clean, so no model sees it.
 */
export function forReader(path: string, text: string): { text: string; lost: number[]; held: number } | null {
  // Characters nobody sees go first and without a word in their place: a model reads what a person would.
  const seen = withoutHidden(text);
  const out = clean(path, seen, true);
  return out && { ...out, held: out.held + text.length - seen.length };
}

/** Any other words that go into a prompt or a row (path lists, a model's own text): the values blanked. What cannot be made clean goes whole. */
export function maskText(text: string): string {
  return text ? clean("", text, false)?.text ?? HELD_LINE : text;
}

const masked: Array<{ path: string; text: string; lines: string[] | null }> = [];
const MASKED_KEPT = 2;

/** The lines of a file with their secret values blank, and nothing else. Null: it cannot be made clean. The last texts are remembered: who looks for where some lines went asks for the same one once a line. */
export function maskedLines(path: string, text: string): string[] | null {
  const had = masked.find((m) => m.path === path && m.text === text);
  if (had) return had.lines;
  const lines = clean(path, text, false)?.text.replace(/\r\n?/g, "\n").split("\n") ?? null;
  masked.unshift({ path, text, lines });
  masked.length = Math.min(masked.length, MASKED_KEPT);
  return lines;
}

/** What is given to a name that speaks of a secret, whatever it looks like. `password: "sunflower"` may be a label, so no finding is made of it; a print of it still tells it. */
const NAMED = /((?:pass|pwd|secret|token|credential|key|auth|login)[\w$-]{0,40}["'`]?\]?\s{0,4}(?:=>|[:=,(>]){1,2}\s{0,4}(?:[bBrRuUfF@$]{1,2})?)("(?:\\.|[^"\\]){0,400}"?|'(?:\\.|[^'\\]){0,400}'?|`(?:\\.|[^`\\]){0,400}`?)/gi;
const NAMED_BARE = /((?:pass|pwd|secret|token|credential|key|auth|login)[\w.-]{0,40}\s{0,4}[:=>]\s{0,4})([^\s"'`<>,;]{1,400})/gi;

/**
 * The fingerprint of lines `from` to `to` (from 1, both counted) that a row may hold: made of the lines with their secret values blanked. One made of the lines
 * as they stand would let whoever reads the row try a list of words against a weak password. "": the lines hold more than can be blanked, or are not there,
 * so nothing is said of them. Everybody who stores or compares a finding's `spanHash` uses this one, with the whole file as `text`.
 */
export function spanHashOf(path: string, text: string, from: number, to: number): string {
  const lines = maskedLines(path, text);
  const own = lines && from >= 1 && to >= from && to <= lines.length ? lines.slice(from - 1, to) : null;
  if (!own || own.some((l) => l.includes(HELD_LINE))) return "";
  const bare = !isCodeLanguage(languageOf(path));
  return spanHash(own.map((l) => { const t = l.replace(NAMED, `$1${HELD}`); return bare ? t.replace(NAMED_BARE, `$1${HELD}`) : t; }).join("\n"), 1, own.length);
}

/** A page shows this many lines at most, and this much of a long one. */
const SHOWN_LINES = 60;
const SHOWN_CHARS = 400;

/** The lines around a place for a page: masked the same way. Null: withheld, or there is no such line. */
export function shownLines(path: string, text: string, line: number, lineTo: number, around = 3): Array<{ n: number; text: string; hit: boolean }> | null {
  const read = forReader(path, text);
  if (!read) return null;
  const lines = read.text.split("\n");
  if (line < 1 || line > lines.length) return null;
  const last = Math.min(lines.length, Math.max(line, lineTo));
  const from = Math.max(1, line - around);
  const to = Math.min(lines.length, last + around, from + SHOWN_LINES - 1);
  return lines.slice(from - 1, to).map((l, i) => {
    const n = from + i;
    const t = l.replace(/\r$/, "");
    return { n, text: t.length > SHOWN_CHARS ? `${t.slice(0, SHOWN_CHARS)}…` : t, hit: n >= line && n <= last };
  });
}
