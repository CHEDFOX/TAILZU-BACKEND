/**
 * ANDROID'S strings.xml: <string>, <plurals> and <string-array>, one folder a language (values, values-hi, values-pt-rBR). A string marked
 * translatable="false" is left where it is. What stands inside a string (a tag, an <xliff:g>, an entity) is kept as it is written; only Android's
 * own quoting (\' and \") is taken off for the model and put back.
 */
import { FORMS, type PluralForm } from "../langs.js";
import { SEP, isForms, type Forms, type Format, type Unit, type Value } from "../units.js";

const ENTRY = /<(string|plurals|string-array)\b([^>]*)>([\s\S]*?)<\/\1>/g;
const ITEM = /<item\b([^>]*)>([\s\S]*?)<\/item>/g;
const nameOf = (attrs: string): string => /\bname\s*=\s*"([^"]+)"/.exec(attrs)?.[1] ?? "";
const fixed = (attrs: string): boolean => /translatable\s*=\s*"false"/.test(attrs);

const plain = (s: string): string => s.trim().replace(/^"([\s\S]*)"$/, "$1").replace(/\s*\n\s*/g, " ").replace(/\\(['"@?])/g, "$1");
/** The text as the file takes it: quotes escaped outside tags, a stray & or < made an entity. */
function xml(text: string): string {
  const s = text.replace(/&(?!#?\w+;)/g, "&amp;").split(/(<\/?[a-zA-Z][^<>]*>)/).map((bit, i) => (i % 2 ? bit : bit.replace(/</g, "&lt;").replace(/(\\*)(['"])/g, (_a, back: string, q: string) => (back.length % 2 ? `${back}${q}` : `${back}\\${q}`)))).join("");
  return s.replace(/^[@?]/, "\\$&").replace(/\r?\n/g, "\\n");
}

interface Row { kind: string; name: string; attrs: string; whole: string; at: number; value: Value | string[] }
function rowsOf(text: string): Row[] {
  const bare = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "));
  return [...bare.matchAll(ENTRY)].map((m) => {
    const items = m[1] === "string" ? [] : [...m[3]!.matchAll(ITEM)];
    const value = m[1] === "string" ? plain(m[3]!) : m[1] === "plurals"
      ? Object.fromEntries(items.flatMap((i) => { const q = /quantity\s*=\s*"(\w+)"/.exec(i[1]!)?.[1]; return q && (FORMS as readonly string[]).includes(q) ? [[q, plain(i[2]!)]] : []; })) as Forms
      : items.map((i) => plain(i[2]!));
    return { kind: m[1]!, name: nameOf(m[2]!), attrs: m[2]!, whole: m[0], at: m.index!, value };
  }).filter((r) => r.name);
}

/** The comment right above an entry. */
const noteAt = (text: string, at: number): string | undefined => /<!--((?:(?!-->)[\s\S])*)-->\s*$/.exec(text.slice(0, at))?.[1]?.replace(/\s+/g, " ").trim() || undefined;

function written(row: Row, values: ReadonlyMap<string, Value>, pad: string, had?: Row): string | null {
  const open = `<${row.kind}${row.attrs}>`;
  if (row.kind === "string") { const v = values.get(row.name); return v === undefined || isForms(v) ? null : `${open}${xml(v)}</string>`; }
  let items: string[];
  if (row.kind === "plurals") {
    const v = values.get(row.name);
    if (v === undefined || !isForms(v)) return null;
    items = FORMS.flatMap((f: PluralForm) => (v[f] === undefined ? [] : [`<item quantity="${f}">${xml(v[f]!)}</item>`]));
  } else {
    const list = row.value as string[];
    const there = (had?.value ?? []) as string[];
    if (!list.some((_t, i) => values.has(`${row.name}${SEP}${i}`))) return null;
    items = list.map((t, i) => { const v = values.get(`${row.name}${SEP}${i}`); return `<item>${xml(typeof v === "string" ? v : there[i] ?? t)}</item>`; });
  }
  return [open, ...items.map((i) => `${pad}${pad}${i}`), `${pad}</${row.kind}>`].join("\n");
}

export const android: Format = {
  name: "Android strings.xml",
  read(text): Unit[] {
    return rowsOf(text).filter((r) => !fixed(r.attrs)).flatMap((r): Unit[] => {
      const note = noteAt(text, r.at);
      const said = note ? { note } : {};
      if (Array.isArray(r.value)) return r.value.map((t, i) => ({ id: `${r.name}${SEP}${i}`, key: `${r.name}[${i}]`, text: t, ...said }));
      return [{ id: r.name, key: r.name, text: r.value, ...said }];
    });
  },
  write({ base, target, values }) {
    const rows = rowsOf(base).filter((r) => !fixed(r.attrs));
    const pad = /\n([ \t]+)<(?:string|plurals)/.exec(base)?.[1] ?? "    ";
    if (target === null) {
      const open = /<resources[^>]*>/.exec(base)?.[0] ?? "<resources>";
      const body = rows.flatMap((r) => { const w = written(r, values, pad); return w ? [`${pad}${w}`] : []; });
      return `<?xml version="1.0" encoding="utf-8"?>\n${open}\n${body.join("\n")}\n</resources>\n`;
    }
    const there = new Map(rowsOf(target).map((r) => [r.name, r]));
    let out = target;
    const added: string[] = [];
    for (const r of rows) {
      const had = there.get(r.name);
      const w = written(had ? { ...r, attrs: had.attrs } : r, values, pad, had);
      if (!w) continue;
      if (had) out = out.replace(had.whole, () => w); else added.push(`${pad}${w}\n`);
    }
    if (!added.length) return out;
    if (/<resources[^>]*\/>/.test(out)) return out.replace(/<resources([^>]*)\/>/, (_a, attrs: string) => `<resources${attrs.trimEnd()}>\n${added.join("")}</resources>`);
    const end = out.lastIndexOf("</resources>");
    const head = out.slice(0, end).replace(/[ \t]+$/, "");
    return `${head}${head.endsWith("\n") ? "" : "\n"}${added.join("")}${out.slice(end)}`;
  },
};
