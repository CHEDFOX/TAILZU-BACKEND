/**
 * THE BRAIN'S OWN READERS, ON TEXT THAT MAY HAVE BEEN WRITTEN TO MISLEAD THEM (docs/code-safety.md): the symbols and the imports of a file.
 *
 * project/symbols.ts and graph.ts were made for files people write in good faith. They blank comments first, and know nothing of patterns: `u.replace(/\/*$/, "")`
 * opens a comment for them, and every door and import after it is gone. So they read here twice. Once the text with all out that they take for a comment; and once
 * more with only the certain ones out (lines.ts), and with every mark of a comment that is left in it turned into signs that mean nothing to them. What either reading sees, counts: in doubt it is code.
 *
 * Some of their patterns take time in the square of a run of blank lines, so such a run is handed over as one line, and `at` leads back.
 */
import { extractImports, type RawImport } from "../../project/graph.js";
import { extractSymbols } from "../../project/symbols.js";
import { blankComments, C_LIKE, DART_LIKE, HASH_LIKE, JS_LIKE, PY_LIKE, type BlankOptions } from "../../project/symbolkit.js";
import { SYMBOLS_PER_FILE, type SymbolInfo } from "../../project/types.js";

/** So much of a text is read, comments and blank lines not counted, and no line longer than this: they were made for files people write. */
const PARSE_MAX = 400_000;
const LINE_MAX = 20_000;
/** Lines read at a time when a file has more symbols than one reading gives. */
const PIECE = 400;
const PIECE_MIN = 20;

/** What the marks of a comment become. No text has these characters, and names get their own back. */
const STAR = "\uE0A1", SLASH = "\uE0A2", HASH = "\uE0A3";
/** How they blank comments themselves. It is done before they get the text, for what they blank becomes lines of blanks too. */
const BLANKS: Readonly<Record<string, BlankOptions>> = {
  TypeScript: JS_LIKE, JavaScript: JS_LIKE, Vue: JS_LIKE, Svelte: JS_LIKE, Astro: JS_LIKE, Python: PY_LIKE, Dart: DART_LIKE, Ruby: HASH_LIKE, Shell: HASH_LIKE, Elixir: HASH_LIKE, Perl: HASH_LIKE, R: HASH_LIKE, Julia: HASH_LIKE,
  Terraform: HASH_LIKE, PHP: { ...C_LIKE, hash: true, apostrophe: "string" }, Swift: { ...C_LIKE, apostrophe: "string" }, SQL: { ...C_LIKE, apostrophe: "string" },
};
const HASHED = new Set(["Python", "Ruby", "PHP", "Shell", "Perl", "Elixir", "R", "Julia", "Terraform"]);
const spoken = (s: string): string => s.replace(/[\uE0A1-\uE0A3]/g, (c) => (c === STAR ? "*" : c === SLASH ? "/" : "#"));

function unmarked(lang: string, code: string): string {
  const out = code.replace(/\/(?=[*/])([*/])/g, (_m, c: string) => (c === "*" ? `/${STAR}` : `/${SLASH}`));
  const own = BLANKS[lang];
  // Text between three quotes is taken out whole, which leaves blanks too.
  return own?.triple ? blankComments(HASHED.has(lang) ? out.replace(/#/g, HASH) : out, { ...own, slash: false, hash: false }) : HASHED.has(lang) ? out.replace(/#(?!\[)/g, HASH) : out;
}

/** Their import patterns run on to the next quote, semicolon or bracket. A text without one for this long gets one. */
const STRIDE = 8_000;
function bounded(lang: string, code: string): string {
  const [stop, put] = lang === "Go" ? [/\)/g, "\n)\n"] : [/['";]/g, "\n;\n"];
  if (!/^(?:Go|TypeScript|JavaScript|Vue|Svelte|Astro)$/.test(lang) || code.length <= STRIDE) return code;
  const out: string[] = [];
  let at = 0;
  while (at < code.length) {
    stop.lastIndex = at;
    const next = stop.exec(code)?.index ?? code.length;
    let from = at;
    while (next - from > STRIDE) { out.push(code.slice(from, from + STRIDE), put); from += STRIDE; }
    out.push(code.slice(from, next + 1));
    at = next + 1;
  }
  return out.join("");
}

/** `full`: pieces of a few lines that hold more than their reader gives. */
export interface Readable { symbols: SymbolInfo[]; imports: RawImport[]; full: number }

/** Runs of blank lines as one, and how to get from a line of that to a line of the text. */
function narrowed(code: string): { lines: string[]; at: (line: number) => number } {
  const lines: string[] = [];
  const from: number[] = [];
  let blank = false;
  let size = 0;
  for (const [i, l] of code.split("\n").entries()) {
    const line = l.length > LINE_MAX ? "" : l.trimEnd();
    if (!line && blank) continue;
    blank = !line;
    size += line.length + 1;
    if (size > PARSE_MAX) break;
    lines.push(line);
    from.push(i + 1);
  }
  return { lines, at: (line) => from[Math.min(from.length, Math.max(1, line)) - 1] ?? 1 };
}

/** The symbols and imports of a file. `code` is its text with its comments blank (lines.ts). */
export function readBy(path: string, lang: string, code: string): Readable {
  const symbols = new Map<string, SymbolInfo>();
  const imports = new Map<string, RawImport>();
  let full = 0;
  // A page whose script never ends has none they could read, and they look for its end from every start.
  if (/^(?:Vue|Svelte|Astro)$/.test(lang) && !/<\/script/i.test(code)) return { symbols: [], imports: [], full: 0 };
  for (const whole of [blankComments(code, BLANKS[lang] ?? C_LIKE), unmarked(lang, code)]) {
    const { lines, at } = narrowed(whole);
    const read = (from: number, to: number): number => {
      const got = extractSymbols(path, lang, lines.slice(from, to).join("\n"));
      for (const s of got) {
        const own = { ...s, name: spoken(s.name), ...(s.path === undefined ? {} : { path: spoken(s.path) }), line: at(s.line + from), ...(s.endLine === undefined ? {} : { endLine: at(s.endLine + from) }) };
        const key = `${own.kind}|${own.line}|${own.name}|${own.method ?? ""}`;
        if (!symbols.has(key)) symbols.set(key, own);
      }
      return got.length;
    };
    // A reader that has given all it gives is asked again for each half of what it read.
    const all = (from: number, to: number): void => {
      if (read(from, to) < SYMBOLS_PER_FILE) return;
      if (to - from <= PIECE_MIN) { full++; return; }
      const mid = (from + to) >> 1;
      all(from, mid);
      all(mid, to);
    };
    if (read(0, lines.length) >= SYMBOLS_PER_FILE) for (let i = 0; i < lines.length; i += PIECE) all(i, Math.min(lines.length, i + PIECE));
    for (const i of extractImports(path, lang, bounded(lang, lines.join("\n")))) { const own = { ...i, spec: spoken(i.spec) }; imports.set(JSON.stringify(own), own); }
  }
  return { symbols: [...symbols.values()].sort((a, b) => a.line - b.line), imports: [...imports.values()], full };
}
