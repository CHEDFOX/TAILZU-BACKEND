/**
 * GETTEXT: .po (one a language) and .pot (the template). The key is the source text itself (with its context), so the base's text is its msgid unless
 * the base copy says something else. An entry that is empty or marked fuzzy has no translation yet.
 */
import { FORMS, countForms, tagOf, type PluralForm } from "../langs.js";
import { CannotLocalize, SEP, isForms, type Format, type Forms, type Unit } from "../units.js";

interface Entry { lead: string[]; ctx?: string; id: string; plural?: string; str: string[]; fuzzy: boolean; note?: string; old: boolean; raw: string }

const unq = (s: string): string => s.replace(/\\(.)/g, (_a, c: string) => ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[c] ?? c);
const q = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\t/g, "\\t").replace(/\r/g, "\\r").replace(/\n/g, "\\n")}"`;
/** A text over several lines, as gettext's own tools write it. */
const field = (name: string, s: string, tall = false): string => {
  const at = s.indexOf("\n");
  if (!tall && (at < 0 || at === s.length - 1)) return `${name} ${q(s)}`;
  return [`${name} ""`, ...(s.match(/[^\n]*\n|[^\n]+$/g) ?? []).map(q)].join("\n");
};

function entriesOf(text: string): Entry[] {
  const out: Entry[] = [];
  for (const block of text.replace(/\r\n/g, "\n").split(/\n(?:[ \t]*\n)+/)) {
    if (!block.trim()) continue;
    const e: Entry = { lead: [], id: "", str: [], fuzzy: false, old: false, raw: block.replace(/^\n+|\n+$/g, "") };
    const notes: string[] = [];
    let put: ((s: string) => void) | null = null;
    let has = false;
    for (const line of block.split("\n")) {
      if (/^#~/.test(line)) { e.old = true; e.lead.push(line); continue; }
      if (line.startsWith("#")) {
        if (/^#,/.test(line)) {
          e.fuzzy = /\bfuzzy\b/.test(line);
          const rest = line.slice(2).split(",").map((x) => x.trim()).filter((x) => x && x !== "fuzzy");
          if (rest.length) e.lead.push(`#, ${rest.join(", ")}`);
        } else if (!/^#\|/.test(line)) { e.lead.push(line); if (/^#\./.test(line)) notes.push(line.slice(2).trim()); }
        continue;
      }
      const m = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d{1,2})\])?)\s+"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
      const more = /^\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
      if (m) {
        const s = unq(m[3]!);
        if (m[1] === "msgctxt") { e.ctx = s; put = (x) => { e.ctx += x; }; }
        else if (m[1] === "msgid") { e.id = s; has = true; put = (x) => { e.id += x; }; }
        else if (m[1] === "msgid_plural") { e.plural = s; put = (x) => { e.plural += x; }; }
        else { const i = Number(m[2] ?? 0); e.str[i] = s; put = (x) => { e.str[i] += x; }; }
      } else if (more && put) put(unq(more[1]!));
      else if (line.trim()) throw new CannotLocalize(`a line of it is not gettext: ${line.trim().slice(0, 60)}`);
    }
    if (notes.length) e.note = notes.join(" ");
    if (has || e.old || e.lead.length) out.push(e);
  }
  return out;
}
const isHead = (e: Entry): boolean => !e.old && e.id === "" && e.ctx === undefined;
const idOf = (e: Entry): string => `${e.ctx !== undefined ? `${e.ctx}${SEP}` : ""}${e.id}`;
const live = (e: Entry): boolean => !e.old && !isHead(e) && e.id !== "";

/** The rule each family of languages counts by, as gettext writes it. The forms come in CLDR's order, which is gettext's own for all of these. */
const RULES: Array<[string, string]> = [
  ["ja ko zh vi th id ms lo km my", "nplurals=1; plural=0;"],
  ["fr pt-BR hi bn gu mr-none am fa hy zu kn as fil-none", "nplurals=2; plural=(n > 1);"],
  ["ru uk be sr hr bs", "nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);"],
  ["pl", "nplurals=3; plural=(n==1 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2);"],
  ["cs sk", "nplurals=3; plural=(n==1) ? 0 : (n>=2 && n<=4) ? 1 : 2;"],
  ["lt", "nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && (n%100<10 || n%100>=20) ? 1 : 2);"],
  ["ro", "nplurals=3; plural=(n==1 ? 0 : (n==0 || (n%100 > 0 && n%100 < 20)) ? 1 : 2);"],
  ["ar", "nplurals=6; plural=(n==0 ? 0 : n==1 ? 1 : n==2 ? 2 : n%100>=3 && n%100<=10 ? 3 : n%100>=11 ? 4 : 5);"],
  ["en es de it nl sv da nb fi el bg hu et eu gl ca pt-PT pt tr ta te ml mr pa ur ne or he sq sw af ka kk mn uz az mk is", "nplurals=2; plural=(n != 1);"],
];
const ruleOf = (tag: string): string | null => {
  const t = tagOf(tag) ?? tag;
  const lang = t.split("-")[0]!;
  const has = (list: string, x: string) => list.split(" ").includes(x);
  return (RULES.find(([l]) => has(l, t)) ?? RULES.find(([l]) => has(l, lang)))?.[1] ?? null;
};

const categories = (tag: string): PluralForm[] => {
  try { const c = new Intl.PluralRules(tag).resolvedOptions().pluralCategories as string[]; return FORMS.filter((f) => c.includes(f)); } catch { return []; }
};

/** Which form each msgstr[i] is, in a copy that says it has `n`. English-like languages with two are told apart as one and other whatever CLDR adds. */
function formsAt(tag: string, n: number): PluralForm[] {
  if (n === 1) return ["other"];
  const f = countForms(tag);
  if (f.length === n) return f;
  // Russian and Polish whole numbers never take "other": gettext has no place for it.
  if (f.length === n + 1) return f.slice(0, -1);
  // Czech files count fractions as well, Breton ones millions: forms no small whole number takes.
  const every = categories(tag);
  if (every.length === n) return every;
  if (n === 2) return ["one", "other"];
  throw new CannotLocalize(`it counts in ${n} forms, which is not how this knows ${tag} to count`);
}
const headerOf = (entries: Entry[]): string => entries.find(isHead)?.str[0] ?? "";
const nplurals = (header: string): number | null => { const m = /nplurals\s*=\s*(\d+)/.exec(header); return m ? Number(m[1]) : null; };

/** An entry with its translation: no longer fuzzy, and without the old text it was guessed from. */
const print = (e: Omit<Entry, "raw">): string => [
  ...e.lead, ...(e.ctx !== undefined ? [field("msgctxt", e.ctx)] : []), field("msgid", e.id), ...(e.plural !== undefined ? [field("msgid_plural", e.plural)] : []),
  ...(e.plural !== undefined ? e.str.map((s, i) => field(`msgstr[${i}]`, s ?? "")) : [field("msgstr", e.str[0] ?? "", e.id === "" && e.ctx === undefined)]),
].join("\n");

export const gettext: Format = {
  name: "gettext .po",
  read(text, { locale, source }): Unit[] {
    const all = entriesOf(text);
    const n = nplurals(headerOf(all));
    return all.filter(live).flatMap((e): Unit[] => {
      const said = { id: idOf(e), key: e.id.length > 60 ? `${e.id.slice(0, 59)}…` : e.id, ...(e.note || e.ctx ? { note: [e.ctx, e.note].filter(Boolean).join(": ") } : {}) };
      const there = !e.fuzzy && e.str.length > 0 && e.str.every((s) => s);
      if (source) {
        // The base's own words where it has them (a project whose msgids are names, not sentences), else the msgid.
        if (e.plural === undefined) return [{ ...said, text: there ? e.str[0]! : e.id }];
        return [{ ...said, text: there && e.str.length === 2 ? { one: e.str[0]!, other: e.str[1]! } : { one: e.id, other: e.plural } }];
      }
      if (!there) return [];
      if (e.plural === undefined) return [{ ...said, text: e.str[0]! }];
      const forms = formsAt(locale, n ?? e.str.length);
      return [{ ...said, text: { ...Object.fromEntries(e.str.map((s, i) => [forms[i] ?? "other", s])), ...(forms.includes("other") ? {} : { other: e.str.at(-1)! }) } as Forms }];
    });
  },
  write({ base, target, locale, values }) {
    const from = entriesOf(base);
    const made = target === null;
    const all = made ? [] : entriesOf(target);
    let header = headerOf(made ? from : all);
    const wants = from.some((e) => live(e) && e.plural !== undefined);
    if (made || !nplurals(header)) {
      const rule = ruleOf(locale);
      if (!rule && wants) throw new CannotLocalize(`this does not know gettext's counting rule for ${locale}: make the file with msginit first, then translate again`);
      const set = (h: string, name: string, v: string) => (new RegExp(`^${name}:.*$`, "m").test(h) ? h.replace(new RegExp(`^${name}:.*$`, "m"), () => `${name}: ${v}`) : `${h}${!h || h.endsWith("\n") ? "" : "\n"}${name}: ${v}\n`);
      header = set(header, "Language", locale.replace(/-/g, "_"));
      header = set(header, "MIME-Version", "1.0");
      header = set(header, "Content-Type", "text/plain; charset=UTF-8");
      header = set(header, "Content-Transfer-Encoding", "8bit");
      if (rule) header = set(header, "Plural-Forms", rule);
    }
    const forms = wants ? formsAt(locale, nplurals(header)!) : [];
    const given = (e: Entry): string[] | null => {
      const v = values.get(idOf(e));
      if (v === undefined) return null;
      if (!isForms(v)) return e.plural === undefined ? [v] : null;
      return e.plural === undefined ? null : forms.map((f) => v[f] ?? v.other ?? "");
    };
    const head = all.find(isHead);
    // What is not translated here goes back as it stood, wrapped as it was.
    const blocks: string[] = head && headerOf(all) === header ? [head.raw] : [print({ lead: head?.lead ?? [], id: "", str: [header], fuzzy: false, old: false })];
    const have = new Set<string>();
    const now = new Map(from.filter(live).map((e) => [idOf(e), e]));
    for (const was of all) {
      if (isHead(was)) continue;
      // A message the source has begun (or stopped) counting since this copy was made takes the source's shape with its new words.
      const its = live(was) ? now.get(idOf(was)) : undefined;
      const e = its && (its.plural === undefined) !== (was.plural === undefined) && values.has(idOf(was)) ? { ...was, plural: its.plural } : was;
      if (live(e)) have.add(idOf(e));
      const str = live(e) ? given(e) : null;
      blocks.push(str ? print({ ...e, str }) : e.raw);
    }
    for (const e of from) {
      if (!live(e) || have.has(idOf(e))) continue;
      const str = given(e);
      // A new copy lists every message, said or not, as gettext's own tools make it.
      if (str || made) blocks.push(print({ ...e, str: str ?? (e.plural === undefined ? [""] : forms.map(() => "")) }));
    }
    const out = `${blocks.join("\n\n")}\n`;
    return /\r\n/.test(target ?? base) ? out.replace(/\n/g, "\r\n") : out;
  },
};
