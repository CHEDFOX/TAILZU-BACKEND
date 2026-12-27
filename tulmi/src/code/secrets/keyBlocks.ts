/**
 * WHERE A PRIVATE KEY STANDS IN A TEXT, header, body and end, however it was written into the code. For /safety (policy.ts secretPlaces, code/safety/mask.ts);
 * what a commit may hold is still decided by the header alone.
 *
 * A key is pasted into code in many ways: lines in quotes with a plus or a dot before or after them, notes between them, more lines than anyone counted. So the
 * lines are not checked against a form. With an end in sight everything up to it is the key's; without one, everything that is mostly base64. A header that is only
 * named in code, with no key in sight, is just the header: words in a comment must not take the code after them away.
 *
 * And because a form nobody thought of will come, `keyLeft` looks again at what is about to be shown: anything like a piece of a key close to where one
 * begins or ends, and the whole file is withheld.
 *
 * Pure, and one pass over the text: each marker is looked at once.
 */

/** What may stand inside a header that is put together from pieces. */
const GLUE = String.raw`[\s"'\x60+.,\\&]`;
const HEAD = new RegExp(String.raw`-{4,5}${GLUE}{0,12}BEGIN${GLUE}{1,12}(?:[A-Z0-9]{1,20}${GLUE}{1,12}){0,6}PRIVATE${GLUE}{1,12}KEY(?:${GLUE}{1,12}BLOCK)?${GLUE}{0,12}-{4,5}|PuTTY-User-Key-File-\d{1,2}:`, "g");
const END = /-{4,5} ?END(?![^\n-]{0,60}(?:CERTIFICATE|PUBLIC|MESSAGE|SIGNATURE))[^\n-]{0,80}(?:-{4,5})?|Private-MAC:[ \t]{0,4}[0-9a-f]{20,80}/g;
/** Blocks that are meant to be seen. */
const OPEN_BLOCK = /-----BEGIN (?:TRUSTED |X509 |NEW |RSA |EC |PGP |SSH2 ){0,2}(?:CERTIFICATE|PUBLIC KEY)[A-Z ]{0,20}-----[A-Za-z0-9+/=\s\\"'`,;+.-]{0,20000}?-----END /g;

/** A run of base64 or hex. */
const RUN = /[A-Za-z0-9+/_-]{16,}/g;
const LONG = 40;
/** Whether a run may be a piece of a key: long, or a shorter one with letters and digits mixed as nobody writes them. */
const isPiece = (run: string, min = 16): boolean => run.length >= min && (run.length >= LONG ? /\d/.test(run) || /[a-z][A-Z]{2}|[A-Z]{2}[a-z][A-Z]/.test(run) : /\d/.test(run) && /[A-Za-z]/.test(run));
const hasPiece = (text: string): boolean => { for (const m of text.matchAll(RUN)) if (isPiece(m[0])) return true; return false; };

/** Two lines that are one long word each: nobody writes code or a note so. */
const LINED = /(?:^|\n)[\s"'`+.#*/]{0,40}[A-Za-z0-9+/]{20,}={0,2}(?:\\[nr]){0,4}[\s"'`+.,;\\]{0,20}?\n[\s"'`+.#*/]{0,40}[A-Za-z0-9+/]{20,}={0,2}(?:\\[nr]){0,4}[\s"'`+.,;\\]{0,20}?(?:\n|$)/;

/** A line without what a language puts around a piece of a string. */
const bared = (line: string): string => line.replace(/\\[nrt]/g, "").replace(/[\s"'`+.,;\\()[\]&*#]|\/\//g, "");
/** Whether most of a line is a key's. A last line can be short. */
function isBody(line: string): boolean {
  let long = 0;
  const own = line.replace(/\\[nrt]/g, " ");
  for (const m of own.matchAll(RUN)) if (isPiece(m[0])) long += m[0].length;
  const all = bared(line).length;
  return long > 0 && long >= all * 0.5 || all > 0 && /^[A-Za-z0-9+/]{1,80}={0,2}$/.test(bared(line)) && /^[\s"'`+.,;\\()[\]&*#/]{0,40}[A-Za-z0-9+/]{1,80}={0,2}(?:\\[nr]){0,4}[\s"'`+.,;\\()[\]&]{0,40}$/.test(line);
}
const NOTE = /^[\s"'`+.#*/]{0,20}(?:[A-Z][A-Za-z-]{1,30}: |$|\/\/|\\n)/;
/** Lines of notes and blanks that may stand between two pieces. */
const NOTES_MAX = 8;
/** A longer line is a whole key by itself, or none. */
const LINE_MAX = 20_000;

export interface Block { from: number; to: number }

/** The private keys in a text, in order. */
export function keyBlocks(text: string): Block[] {
  const heads = [...text.matchAll(HEAD)];
  if (!heads.length) return [];
  const ends = [...text.matchAll(END)];
  const out: Block[] = [];
  let e = 0;
  for (const [i, h] of heads.entries()) {
    const start = h.index + h[0].length;
    if (out.length && h.index < out[out.length - 1]!.to) continue;
    const stop = heads[i + 1]?.index ?? text.length;
    while (e < ends.length && ends[e]!.index < start) e++;
    const end = ends[e] && ends[e]!.index < stop ? ends[e]! : null;
    const body = end ? text.slice(start, end.index) : "";
    if (end && (hasPiece(body) || LINED.test(body))) { out.push({ from: h.index, to: end.index + end[0].length }); continue; }
    // An end straight after the header, or after words only: a template, or code that speaks of one.
    if (end && !/[A-Za-z0-9+/]{4,}/.test(bared(text.slice(start, Math.min(end.index, start + 200))))) { out.push({ from: h.index, to: end.index + end[0].length }); continue; }
    out.push({ from: h.index, to: end ? start : bodyEnd(text, start, stop) });
  }
  return out;
}

/** Where the base64 after a header with no end in sight stops. */
function bodyEnd(text: string, start: number, stop: number): number {
  let to = start;
  let notes = 0;
  let any = false;
  for (let at = start; at < stop && notes <= NOTES_MAX;) {
    let eol = text.indexOf("\n", at);
    if (eol < 0 || eol > stop) eol = stop;
    const line = text.slice(at, Math.min(eol, at + LINE_MAX));
    if (line.trim() && isBody(line) && (any || hasPiece(line))) { to = at + line.trimEnd().length; any = true; notes = 0; }
    else if (at === start) {
      const part = /^(?:[A-Za-z0-9+/=]|\\[nr]){40,}/.exec(line);
      if (part) return at + part[0].length;
    } else if (NOTE.test(line)) notes++;
    else {
      // One line that says something else, with a key's lines after it, is a note too.
      const next = text.slice(eol + 1, Math.min(stop, eol + 200)).split("\n", 1)[0]!;
      if (!hasPiece(next) || !isBody(next)) break;
      notes++;
    }
    at = eol + 1;
  }
  return to;
}

/** Lines of base64 one under the other, with no header: a key somebody took the first line off, or a picture. Nobody reads either. */
export function bareBodies(text: string): Block[] {
  const out: Block[] = [];
  let from = -1, to = 0, n = 0, mixed = "";
  const done = (): void => { if (n >= 3 && /[a-z]/.test(mixed) && /[A-Z]/.test(mixed) && /\d/.test(mixed)) out.push({ from, to }); from = -1; n = 0; mixed = ""; };
  for (let at = 0; at < text.length;) {
    let eol = text.indexOf("\n", at);
    if (eol < 0) eol = text.length;
    const m = eol - at <= 200 && eol - at >= 28 ? /^([\s"'`+.#*/]{0,40}?)([A-Za-z0-9+/]{28,}={0,2})(?:\\[nr]){0,4}[\s"'`+.,;\\]{0,20}$/.exec(text.slice(at, eol)) : null;
    if (m) { if (from < 0) from = at + m[1]!.length; to = at + m[1]!.length + m[2]!.length; n++; if (mixed.length < 400) mixed += m[2]!; }
    else {
      // The short last line of a body.
      const last = n >= 3 && eol - at < 100 ? /^([\s"'`+.#*/]{0,40}?)([A-Za-z0-9+/]{4,}={0,2})(?:\\[nr]){0,4}[\s"'`+.,;\\]{0,20}$/.exec(text.slice(at, eol)) : null;
      if (last && /[\d=+/]/.test(last[2]!)) to = at + last[1]!.length + last[2]!.length;
      done();
    }
    at = eol + 1;
  }
  done();
  return out;
}

/** How many lines from a marker still count as beside it. */
const BESIDE = 40;
const MARK = /-{4,5} ?(?:BEGIN|END)(?![^\n-]{0,60}(?:CERTIFICATE|PUBLIC|MESSAGE|SIGNATURE))|PRIVATE KEY-{2,5}|PuTTY-User-Key-File|Private-Lines:/g;

/**
 * Whether a piece of a key may still be in sight: `shown` is the text with everything blanked that was found, line for line the same as `text`. Something long in
 * base64, or three short pieces one under the other, near a place where a key begins or ends.
 */
export function keyLeft(text: string, shown: string): boolean {
  const marks: number[] = [];
  let line = 0, eol = text.indexOf("\n");
  for (const m of text.matchAll(MARK)) {
    while (eol >= 0 && eol < m.index) { line++; eol = text.indexOf("\n", eol + 1); }
    if (marks[marks.length - 1] !== line) marks.push(line);
  }
  if (!marks.length) return false;
  // What is meant to be seen is no piece of a key.
  const lines = shown.replace(OPEN_BLOCK, (b) => b.replace(/[^\n]/g, " ")).split("\n");
  let row = 0, k = 0;
  for (const [i, l] of lines.entries()) {
    while (k < marks.length && marks[k]! + BESIDE < i) k++;
    if (k >= marks.length) return false;
    if (Math.abs(marks[k]! - i) > BESIDE) { row = 0; continue; }
    let long = false;
    for (const m of l.matchAll(RUN)) {
      const r = m[0];
      if (r.length >= LONG && /\d/.test(r) && /[a-z]/.test(r) && /[A-Z]/.test(r) && !/^(?:[\w-]+\/){2,}/.test(r)) return true;
      long ||= r.length >= 24 && isPiece(r, 24);
    }
    row = long && isBody(l) ? row + 1 : 0;
    if (row >= 3) return true;
  }
  return false;
}
