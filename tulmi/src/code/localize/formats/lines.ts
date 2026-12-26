/**
 * CATALOGS OF ONE LINE A STRING: Apple's .strings ("key" = "text";) and Java's .properties (key=text).
 */
import type { Format, Unit, Value } from "../units.js";

interface Row { key: string; from: number; to: number; text: string; note?: string; line: string }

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
      let out = base;
      for (const r of [...rowsOf(base)].reverse()) if (texts(values, r.key) === undefined) { const i = out.lastIndexOf(r.line, r.from); out = out.slice(0, i) + out.slice(i + r.line.length); }
      return put(out, true);
    }
    const there = new Set(rowsOf(target).map((r) => r.key));
    const added = rowsOf(base).filter((r) => !there.has(r.key) && texts(values, r.key) !== undefined)
      .map((r) => { const i = r.from - base.lastIndexOf(r.line, r.from); return `${r.line.slice(0, i)}${encode(texts(values, r.key)!, { raw })}${r.line.slice(i + (r.to - r.from))}`.trimEnd(); });
    const kept = put(target, true);
    return added.length ? `${kept}${!kept || kept.endsWith("\n") ? "" : "\n"}${added.join("\n")}\n` : kept;
  };
}

// ------------------------------------------------------------- Apple .strings

const unApple = (s: string): string => s.replace(/\\(?:U([\da-f]{4})|([\s\S]))/gi, (_a, u: string, c: string) => (u ? String.fromCharCode(parseInt(u, 16)) : ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[c] ?? c));
function appleRows(text: string): Row[] {
  const out: Row[] = [];
  const re = /((?:\/\*[\s\S]*?\*\/|\/\/[^\n]*|\s)*)("(?:[^"\\]|\\[\s\S])*"|[\w.-]+)(\s*=\s*)"((?:[^"\\]|\\[\s\S])*)"\s*;[^\S\n]*\n?/gy;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const from = m.index + m[1]!.length + m[2]!.length + m[3]!.length + 1;
    const note = [...m[1]!.matchAll(/\/\*([\s\S]*?)\*\/|\/\/([^\n]*)/g)].map((c) => (c[1] ?? c[2] ?? "").replace(/\s+/g, " ").trim()).filter((c) => c && !/^No comment provided/i.test(c)).at(-1);
    out.push({ key: m[2]![0] === '"' ? unApple(m[2]!.slice(1, -1)) : m[2]!, from, to: from + m[4]!.length, text: unApple(m[4]!), line: m[0], ...(note ? { note } : {}) });
  }
  return out;
}
const unitsOf = (rows: Row[]): Unit[] => rows.map((r) => ({ id: r.key, key: r.key, text: r.text, ...(r.note ? { note: r.note } : {}) }));

export const apple: Format = {
  name: "Apple .strings",
  read: (text) => unitsOf(appleRows(text)),
  write: writer(appleRows, (t) => t.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")),
};

// --------------------------------------------------------- Java .properties

/** A message with {0} in it goes through MessageFormat, where an apostrophe is written twice. */
const formatted = (s: string): boolean => /\{\d+[^{}]*\}/.test(s);
const unJava = (s: string): string => {
  const t = s.replace(/\\\r?\n[ \t]*/g, "").replace(/\\(?:u([\da-f]{4})|([\s\S]))/gi, (_a, u: string, c: string) => (u ? String.fromCharCode(parseInt(u, 16)) : ({ n: "\n", t: "\t", r: "\r", f: "\f" } as Record<string, string>)[c] ?? c));
  return formatted(t) ? t.replace(/''/g, "'") : t;
};
function javaRows(text: string): Row[] {
  const out: Row[] = [];
  const re = /((?:[ \t]*(?:[#!][^\n]*)?\r?\n)*)([ \t]*)((?:\\.|[^\s=:\\])+)([ \t]*[=:]?[ \t]*)((?:\\\r?\n|\\.|[^\\\r\n])*)(?:\r?\n|$)/gy;
  for (let m = re.exec(text); m && m[0]; m = re.exec(text)) {
    const from = m.index + m[1]!.length + m[2]!.length + m[3]!.length + m[4]!.length;
    const note = [...m[1]!.matchAll(/[#!][ \t]*([^\n]+)/g)].map((c) => c[1]!.trim()).filter(Boolean).at(-1);
    out.push({ key: unJava(m[3]!), from, to: from + m[5]!.length, text: unJava(m[5]!), line: m[0], ...(note ? { note } : {}) });
  }
  return out;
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
