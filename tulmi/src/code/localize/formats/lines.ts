/**
 * CATALOGS OF ONE LINE A STRING: Apple's .strings ("key" = "text";) and Java's .properties (key=text).
 */
import type { Format, Unit, Value } from "../units.js";

interface Row { key: string; from: number; to: number; text: string; note?: string; /** Where `line` starts. */ at: number; line: string }

const texts = (values: ReadonlyMap<string, Value>, key: string): string | undefined => { const v = values.get(key); return typeof v === "string" ? v : undefined; };

function writer(rowsOf: (text: string) => Row[], encode: (text: string, o: { raw: boolean }) => string) {
  return ({ base, target, values }: Parameters<Format["write"]>[0]): string => {
    const raw = /[^\u0000-\u00ff]/.test(target ?? "");
    const put = (text: string, keep: boolean): string => {
      let out = "";
      let at = 0;
      for (const r of rowsOf(text)) {
        const v = texts(values, r.key);
        if (v !== undefined) { out += text.slice(at, r.from) + encode(v, { raw }); at = r.to; } else if (!keep) { out += text.slice(at, r.from) + encode(r.text, { raw }); at = r.to; }
      }
      return out + text.slice(at);
    };
    if (target === null) {
      // A line with no translation is left out, with the comment above it, so the app falls back to its own language.
      let out = "";
      let at = 0;
      for (const r of rowsOf(base)) if (texts(values, r.key) === undefined) { out += base.slice(at, r.at); at = r.at + r.line.length; }
      return put(out + base.slice(at), true);
    }
    const there = new Set(rowsOf(target).map((r) => r.key));
    const added = rowsOf(base).filter((r) => !there.has(r.key) && texts(values, r.key) !== undefined)
      .map((r) => { const i = r.from - r.at; return `${r.line.slice(0, i)}${encode(texts(values, r.key)!, { raw })}${r.line.slice(i + (r.to - r.from))}`.trimEnd(); });
    const kept = put(target, true);
    return added.length ? `${kept}${!kept || kept.endsWith("\n") ? "" : "\n"}${added.join("\n")}\n` : kept;
  };
}

// ------------------------------------------------------------- Apple .strings

const unApple = (s: string): string => s.replace(/\\(?:U([\da-f]{4})|([\s\S]))/gi, (_a, u: string, c: string) => (u ? String.fromCharCode(parseInt(u, 16)) : ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[c] ?? c));
/** Past the spaces and comments from `i`. Walked, because one expression over a run of comments can cut it up in more ways than there is time for. */
function pastNotes(text: string, i: number): number {
  for (;;) {
    while (/\s/.test(text[i] ?? "x")) i += 1;
    if (text.startsWith("//", i)) { const e = text.indexOf("\n", i); i = e < 0 ? text.length : e; continue; }
    const e = text.startsWith("/*", i) ? text.indexOf("*/", i + 2) : -1;
    if (e < 0) return i;
    i = e + 2;
  }
}
function appleRows(text: string): Row[] {
  const out: Row[] = [];
  const re = /("(?:[^"\\]|\\[\s\S])*"|[\w.-]+)(\s*=\s*)"((?:[^"\\]|\\[\s\S])*)"\s*;[^\S\n]*\n?/y;
  for (let at = 0; ; at = re.lastIndex) {
    let start = re.lastIndex = pastNotes(text, at);
    let m = re.exec(text);
    const said = (): RegExpMatchArray[] => [...text.slice(at, start).matchAll(/\/\*([\s\S]*?)\*\/|\/\/([^\n]*)/g)];
    // What stands under a comment and is no entry (a key with no text, a line with no semicolon) is passed over with it, to the end of the next comment.
    if (!m && said().some((c) => c[1] !== undefined)) for (let e = text.indexOf("*/", start); !m && e >= 0; e = text.indexOf("*/", start)) { start = re.lastIndex = pastNotes(text, e + 2); m = re.exec(text); }
    if (!m) return out;
    const from = start + m[1]!.length + m[2]!.length + 1;
    const note = said().map((c) => (c[1] ?? c[2] ?? "").replace(/\s+/g, " ").trim()).filter((c) => c && !/^No comment provided/i.test(c)).at(-1);
    out.push({ key: m[1]![0] === '"' ? unApple(m[1]!.slice(1, -1)) : m[1]!, from, to: from + m[3]!.length, text: unApple(m[3]!), at, line: text.slice(at, re.lastIndex), ...(note ? { note } : {}) });
  }
}
const unitsOf = (rows: Row[]): Unit[] => rows.map((r) => ({ id: r.key, key: r.key, text: r.text, ...(r.note ? { note: r.note } : {}) }));

export const apple: Format = {
  name: "Apple .strings",
  read: (text) => unitsOf(appleRows(text)),
  write: writer(appleRows, (t) => t.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")),
};

// --------------------------------------------------------- Java .properties

/** A message with {0} in it goes through MessageFormat, where an apostrophe is written twice. */
const formatted = (s: string): boolean => /\{\d[^{}]*\}/.test(s);
const unJava = (s: string): string => {
  const t = s.replace(/\\\r?\n[ \t]*/g, "").replace(/\\(?:u([\da-f]{4})|([\s\S]))/gi, (_a, u: string, c: string) => (u ? String.fromCharCode(parseInt(u, 16)) : ({ n: "\n", t: "\t", r: "\r", f: "\f" } as Record<string, string>)[c] ?? c));
  return formatted(t) ? t.replace(/''/g, "'") : t;
};
function javaRows(text: string): Row[] {
  const out: Row[] = [];
  let i = 0;
  // A piece at a time and never back into one: together they could share out a line's end, or a run of spaces, between them in too many ways.
  const next = (re: RegExp): string | null => { re.lastIndex = i; const m = re.exec(text); if (m) i += m[0].length; return m && m[0]; };
  const aside = /[ \t]*[#!][^\n]*(?:\n|$)|[ \t]*\r?\n/y, pad = /[ \t]*/y, key = /(?:\\.|[^\s=:\\])+/y;
  const sign = /[ \t]*[=:]?[ \t]*/y, value = /(?:\\\r?\n|\\.|[^\\\r\n])*/y, end = /\r?\n|$/y;
  for (;;) {
    const at = i;
    while (next(aside));
    const lead = text.slice(at, i);
    next(pad);
    const k = next(key);
    if (k === null) return out;
    next(sign);
    const from = i, v = next(value)!;
    if (next(end) === null) return out;
    const note = [...lead.matchAll(/[#!][ \t]*([^\n]+)/g)].map((c) => c[1]!.trim()).filter(Boolean).at(-1);
    out.push({ key: unJava(k), from, to: from + v.length, text: unJava(v), at, line: text.slice(at, i), ...(note ? { note } : {}) });
  }
}

export const properties: Format = {
  name: "Java .properties",
  read: (text) => unitsOf(javaRows(text)),
  // Escaped (\u0939) unless this copy already holds its own letters: every Java reads the escapes, only newer ones read the letters.
  write: writer(javaRows, (t, { raw }) => {
    const s = (formatted(t) ? t.replace(/'/g, "''") : t).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t").replace(/^ /, "\\ ");
    return raw ? s : [...s].map((c) => (c.codePointAt(0)! < 0x7f ? c : [...Array(c.length).keys()].map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`).join(""))).join("");
  }),
};
