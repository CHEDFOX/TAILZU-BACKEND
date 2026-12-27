/**
 * ANDROID'S strings.xml: <string>, <plurals> and <string-array>, one folder a language (values, values-hi, values-pt-rBR). A string marked
 * translatable="false" is left where it is. What stands inside a string (a tag, an <xliff:g>, an entity) is kept as it is written; only Android's
 * own quoting (\' and \") is taken off for the model and put back. A text that only names another resource (@string/mon) has no words of its own.
 */
import { FORMS, type PluralForm } from "../langs.js";
import { SEP, isForms, type Forms, type Format, type Unit, type Value } from "../units.js";

interface Element { name: string; attrs: string; inner: string; at: number; end: number }
/** The elements of these names, one after the other and not one inside another. One with no end is none, nor an empty <string/> unless `empty`; an empty <item/> has its place in a list. */
function elements(text: string, names: string, empty = false): Element[] {
  const out: Element[] = [];
  const open = new RegExp(`<(${names})(?=[\\s/>])([^<>]*)>`, "g");
  const endless = new Set<string>();
  for (let m = open.exec(text); m; m = open.exec(text)) {
    const [name, attrs] = [m[1]!, m[2]!];
    if (attrs.endsWith("/")) { if (empty || name === "item") out.push({ name, attrs: attrs.slice(0, -1).trimEnd(), inner: "", at: m.index, end: open.lastIndex }); continue; }
    if (endless.has(name)) continue;
    const from = open.lastIndex, to = text.indexOf(`</${name}>`, from);
    if (to < 0) { endless.add(name); continue; }
    open.lastIndex = to + name.length + 3;
    out.push({ name, attrs, inner: text.slice(from, to), at: m.index, end: open.lastIndex });
  }
  return out;
}
const nameOf = (attrs: string): string => /\bname\s*=\s*"([^"]+)"/.exec(attrs)?.[1] ?? "";
const fixed = (attrs: string): boolean => /translatable\s*=\s*"false"/.test(attrs);

const plain = (s: string): string => s.trim().replace(/^"([\s\S]*)"$/, "$1").replace(/(?<!\s)\s*\n\s*/g, " ").replace(/\\(['"@?])/g, "$1");
const quoted = (s: string): string => s.replace(/(?<!\\)(\\*)(['"])/g, (_a, back: string, q: string) => (back.length % 2 ? `${back}${q}` : `${back}\\${q}`));
const marked = (s: string): string => s.replace(/&(?!#?\w+;)/g, "&amp;").split(/(<\/?[a-zA-Z][^<>]*>)/).map((bit, i) => (i % 2 ? bit : quoted(bit.replace(/</g, "&lt;")))).join("");
/** The text as the file takes it: quotes escaped outside tags, a stray & or < made an entity. In <![CDATA[ … ]]> all but the quotes stays as it is. */
function xml(text: string): string {
  const to = text.includes("]]>") ? text.lastIndexOf("]]>") + 3 : 0;
  const s = text.slice(0, to).split(/(<!\[CDATA\[[\s\S]*?\]\]>)/).map((bit, i) => (i % 2 ? quoted(bit) : marked(bit))).join("") + marked(text.slice(to));
  return s.replace(/^[@?]/, "\\$&").replace(/\r?\n/g, "\\n");
}

/** `raw`: every text of it as it stands in the file. */
interface Row { kind: string; name: string; attrs: string; at: number; end: number; value: Value | string[]; raw: string[] }
const isRef = (raw: string): boolean => /^\s*[@?](?:[\w.]+:)?\w+\/[\w.]+\s*$/.test(raw);
function rowsOf(text: string, empty = false): Row[] {
  const last = text.lastIndexOf("-->") + 1;
  const bare = text.slice(0, last + 2).replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]+/g, (line) => " ".repeat(line.length))) + text.slice(last + 2);
  return elements(bare, "string-array|string|plurals", empty).map((e) => {
    const items = e.name === "string" ? [] : elements(e.inner, "item");
    const value = e.name === "string" ? plain(e.inner) : e.name === "plurals"
      ? Object.fromEntries(items.flatMap((i) => { const q = /quantity\s*=\s*"(\w+)"/.exec(i.attrs)?.[1]; return q && (FORMS as readonly string[]).includes(q) ? [[q, plain(i.inner)]] : []; })) as Forms
      : items.map((i) => plain(i.inner));
    return { kind: e.name, name: nameOf(e.attrs), attrs: e.attrs, at: e.at, end: e.end, value, raw: e.name === "string" ? [e.inner] : items.map((i) => i.inner) };
  }).filter((r) => r.name);
}

/** The comment right above an entry. */
function noteAt(text: string, at: number): string | undefined {
  const above = text.slice(0, at).trimEnd();
  if (!above.endsWith("-->")) return undefined;
  const to = above.length - 3;
  const from = above.indexOf("<!--", above.lastIndexOf("-->", to - 1) - 3) + 4;
  return from < 4 || from > to ? undefined : above.slice(from, to).replace(/\s+/g, " ").trim() || undefined;
}

function written(row: Row, values: ReadonlyMap<string, Value>, pad: string, had?: Row): string | null {
  const open = `<${row.kind}${row.attrs}>`;
  if (row.kind === "string") { const v = values.get(row.name); return v === undefined || isForms(v) ? null : `${open}${xml(v)}</string>`; }
  let items: string[];
  if (row.kind === "plurals") {
    const v = values.get(row.name);
    if (v === undefined || !isForms(v)) return null;
    items = FORMS.flatMap((f: PluralForm) => (v[f] === undefined ? [] : [`<item quantity="${f}">${xml(v[f]!)}</item>`]));
  } else {
    if (!row.raw.some((_t, i) => values.has(`${row.name}${SEP}${i}`))) return null;
    const there = had?.raw ?? [];
    items = row.raw.map((t, i) => { const v = values.get(`${row.name}${SEP}${i}`); return `<item>${typeof v === "string" ? xml(v) : there[i] ?? t}</item>`; });
  }
  return [open, ...items.map((i) => `${pad}${pad}${i}`), `${pad}</${row.kind}>`].join("\n");
}

export const android: Format = {
  name: "Android strings.xml",
  means: (s) => s.replace(/\\n/g, " ").replace(/\\(['"@?])/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<"),
  read(text, { source }): Unit[] {
    return rowsOf(text).filter((r) => !fixed(r.attrs)).flatMap((r): Unit[] => {
      const note = noteAt(text, r.at);
      const said = note ? { note } : {};
      if (Array.isArray(r.value)) return r.value.flatMap((t, i) => (source && isRef(r.raw[i]!) ? [] : [{ id: `${r.name}${SEP}${i}`, key: `${r.name}[${i}]`, text: t, ...said }]));
      if (source && r.raw.some(isRef)) return [];
      return [{ id: r.name, key: r.name, text: r.value, ...said }];
    });
  },
  write({ base, target, values }) {
    const rows = rowsOf(base).filter((r) => !fixed(r.attrs));
    const pad = /\n([ \t]+)<(?:string|plurals)/.exec(base)?.[1] ?? "    ";
    if (target === null) {
      const open = /<resources[^<>]*>/.exec(base)?.[0] ?? "<resources>";
      const body = rows.flatMap((r) => { const w = written(r, values, pad); return w ? [`${pad}${w}`] : []; });
      return `<?xml version="1.0" encoding="utf-8"?>\n${open}\n${body.join("\n")}\n</resources>\n`;
    }
    // A string and an array may have the same name. An empty <string/> is filled where it stands.
    const there = new Map(rowsOf(target, true).map((r) => [`${r.kind} ${r.name}`, r]));
    const said: Array<{ at: number; end: number; w: string }> = [];
    const added: string[] = [];
    for (const r of rows) {
      const had = there.get(`${r.kind} ${r.name}`);
      const w = written(had ? { ...r, attrs: had.attrs } : r, values, pad, had);
      if (!w) continue;
      if (had) said.push({ at: had.at, end: had.end, w }); else added.push(`${pad}${w}\n`);
    }
    let out = "";
    let done = 0;
    for (const s of said.sort((a, b) => a.at - b.at)) if (s.at >= done) { out += target.slice(done, s.at) + s.w; done = s.end; }
    out += target.slice(done);
    if (!added.length) return out;
    if (/<resources[^<>]*\/>/.test(out)) return out.replace(/<resources([^<>]*)\/>/, (_a, attrs: string) => `<resources${attrs.trimEnd()}>\n${added.join("")}</resources>`);
    const end = out.lastIndexOf("</resources>");
    const head = out.slice(0, end).replace(/(?<![ \t])[ \t]+$/, "");
    return `${head}${head.endsWith("\n") ? "" : "\n"}${added.join("")}${out.slice(end)}`;
  },
};
