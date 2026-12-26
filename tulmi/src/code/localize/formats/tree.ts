/**
 * A CATALOG AS A TREE THAT PRINTS BACK EXACTLY AS IT WAS READ. objects.ts (JSON, ARB, JavaScript and TypeScript objects) and yaml.ts both read into it,
 * so what "put these translations in that file" means is written once, and the comments, the order, the quotes and the spacing of a file survive it.
 *
 *   leaves(root)             every string, with its path
 *   render(node)             the text again
 *   place(target, base, …)   the translations into a copy that is there: a string it has is changed in place, one it lacks is copied over from the base
 *                            (the whole group it is in, comments and numbers and all) with its words replaced
 *   fresh(base, …)           a new copy: the base's with every word replaced
 */
import { FORMS, type PluralForm } from "../langs.js";
import { CannotLocalize, SEP, isForms, type Unit, type Value } from "../units.js";

/** A string: `raw` is how it stands in the file, `encode` how another text would stand in its place. */
export interface Leaf { kind: "leaf"; raw: string; text: string; encode: (text: string) => string }
/** Anything that is not a string or a group: a number, a call, a spread. Never read, never changed. */
export interface Other { kind: "other"; raw: string }
export interface Group {
  kind: "group";
  list: boolean;
  open: string;
  close: string;
  /** Between two children ("," or nothing). */
  sep: string;
  /** The last child has a separator after it too. */
  trailing: boolean;
  tail: string;
  children: Child[];
}
export type Node = Leaf | Other | Group;
export interface Child {
  /** What stands before it: spaces, line breaks, comments. */
  lead: string;
  /** Undefined in a list, and for what has no plain key (a spread, a computed name). */
  key?: string;
  /** The key as written, up to the value (`"title": `). */
  head: string;
  node: Node;
  /** What stands between the value and the separator. */
  post: string;
}

export function render(n: Node): string {
  if (n.kind !== "group") return n.raw;
  const body = n.children.map((c) => `${c.lead}${c.head}${render(c.node)}${c.post}`).join(n.sep);
  return `${n.open}${body}${n.trailing && n.children.length ? n.sep : ""}${n.tail}${n.close}`;
}

/** A child's key: its name, its place in a list, or nothing for a spread or a computed name (which has a head and no key). */
const keyAt = (c: Child, i: number): string | undefined => c.key ?? (c.head === "" ? String(i) : undefined);
const join = (at: string, key: string): string => (at ? `${at}${SEP}${key}` : key);

export interface Found { id: string; leaf: Leaf; lead: string }
/** The ways to all that is in a file, letters added up. Each path carries the whole of its own, so a few megabytes of groups in one another could ask for more room than there is. */
const WAYS_MAX = 20_000_000;
export function leaves(n: Node, at = "", skip: (id: string) => boolean = () => false, out: Found[] = [], ways = { length: 0 }): Found[] {
  if (n.kind !== "group") return out;
  ways.length += at.length * n.children.length;
  if (ways.length > WAYS_MAX) throw new CannotLocalize("its groups are too deep in one another");
  n.children.forEach((c, i) => {
    const key = keyAt(c, i);
    if (key === undefined) return;
    const id = join(at, key);
    if (skip(id)) return;
    if (c.node.kind === "leaf") out.push({ id, leaf: c.node, lead: c.lead });
    else leaves(c.node, id, skip, out, ways);
  });
  return out;
}

// ------------------------------------------------------- strings that count

const FORM_KEY = new RegExp(`^(?:(.+)([_.]))?(${FORMS.join("|")})$`);
/**
 * Strings that are the forms of one message: i18next's `items_one` and `items_other` side by side, and Rails' `items: { one:, other: }`. A set needs its
 * "other" and one more, so a lone key called "other" is a word and not a count.
 */
export function unitsOf(found: readonly Found[], show: (id: string) => string, note: (f: Found) => string | undefined, counted?: ReadonlySet<string>): Unit[] {
  const sets = new Map<string, Map<PluralForm, Found>>();
  const setOf = (f: Found): { stem: string; form: PluralForm } | null => {
    const cut = f.id.lastIndexOf(SEP);
    const m = FORM_KEY.exec(f.id.slice(cut + 1));
    if (!m) return null;
    const parent = cut < 0 ? "" : f.id.slice(0, cut);
    if (m[1] === undefined) return parent ? { stem: `${parent}${SEP}*`, form: m[3] as PluralForm } : null;
    return { stem: `${parent ? `${parent}${SEP}` : ""}${m[1]}${m[2]}*`, form: m[3] as PluralForm };
  };
  for (const f of found) { const s = setOf(f); if (s) (sets.get(s.stem) ?? sets.set(s.stem, new Map()).get(s.stem)!).set(s.form, f); }
  const isSet = (stem: string) => { const s = sets.get(stem)!; return s.has("other") && (s.size > 1 || !!counted?.has(stem)); };
  const out: Unit[] = [];
  const done = new Set<string>();
  for (const f of found) {
    const s = setOf(f);
    const said = note(f);
    if (!s || !isSet(s.stem)) { out.push({ id: f.id, key: show(f.id), text: f.leaf.text, ...(said ? { note: said } : {}) }); continue; }
    if (done.has(s.stem)) continue;
    done.add(s.stem);
    out.push({ id: s.stem, key: show(s.stem).replace(/[_.]?\*$/, ""), text: Object.fromEntries([...sets.get(s.stem)!].map(([form, x]) => [form, x.leaf.text])), ...(said ? { note: said } : {}) });
  }
  return out;
}

/** Values by unit, as values by string: a counted message is one string a form. `like` is the base's string each new form is modelled on. */
interface Plan { set: Map<string, string>; like: Map<string, string[]>; drop: Set<string> }
export function planOf(values: ReadonlyMap<string, Value>, base: ReadonlySet<string>): Plan {
  const p: Plan = { set: new Map(), like: new Map(), drop: new Set() };
  for (const [id, v] of values) {
    if (!isForms(v)) { p.set.set(id, v); continue; }
    const at = (f: string) => id.replace(/\*$/, f);
    const model = at("other");
    for (const f of FORMS) {
      const t = v[f];
      if (t === undefined) { if (base.has(at(f))) p.drop.add(at(f)); continue; }
      p.set.set(at(f), t);
      if (!base.has(at(f))) p.like.set(model, [...(p.like.get(model) ?? []), at(f)]);
    }
  }
  return p;
}

export interface PlaceOptions {
  plan: Plan;
  /** The key of a child under another name (`"items_other": ` as `"items_few": `). */
  rename: (head: string, from: string, to: string) => string;
  /** A string with no translation in a new copy: left out (the app falls back to its base language), or kept in the base's words (code that must have every key). */
  keepMissing: boolean;
  /** Strings that are never translated and are copied as they stand (a number of px, an address). */
  copy: (id: string) => boolean;
  /** Children of the base that no other language's copy has (an .arb file's "@title"). */
  skip: (id: string) => boolean;
}

const lastKey = (id: string): string => id.slice(id.lastIndexOf(SEP) + 1);
const withText = (l: Leaf, text: string): Leaf => ({ ...l, text, raw: l.encode(text) });

/** One child of the base as it stands in another language: null when nothing of it is to be there. `n` counts the strings that were given words. */
function translated(c: Child, id: string, o: PlaceOptions, n: { set: number }): Child | null {
  if (o.skip(id) || o.plan.drop.has(id)) return null;
  if (c.node.kind === "other") return c;
  if (c.node.kind === "leaf") {
    const t = o.plan.set.get(id);
    if (t !== undefined) { n.set += 1; return { ...c, node: withText(c.node, t) }; }
    return o.keepMissing || o.copy(id) ? c : null;
  }
  const g = c.node;
  const children = childrenIn(g, id, o, n);
  // A group with nothing of its own left in it is not made; an empty one in the base stays empty.
  if (g.children.length && !children.length) return null;
  return { ...c, node: { ...g, children } };
}

function childrenIn(g: Group, at: string, given: PlaceOptions, n: { set: number }): Child[] {
  const out: Child[] = [];
  // Leaving one string of a list out would move every one after it.
  const o = g.list ? { ...given, keepMissing: true } : given;
  g.children.forEach((c, i) => {
    const key = keyAt(c, i);
    if (key === undefined) { out.push(c); return; }
    const id = join(at, key);
    const t = translated(c, id, o, n);
    const more = newForms(c, id, o, n);
    // "few" and "many" stand where the base's forms stand, before "other".
    out.push(...more, ...(t ? [t] : []));
  });
  return out;
}

function newForms(c: Child, id: string, o: PlaceOptions, n: { set: number }): Child[] {
  if (c.node.kind !== "leaf") return [];
  return (o.plan.like.get(id) ?? []).map((x) => {
    n.set += 1;
    return { ...c, key: lastKey(x), head: o.rename(c.head, lastKey(id), lastKey(x)), node: withText(c.node as Leaf, o.plan.set.get(x)!) };
  });
}

export function fresh(base: Group, at: string, o: PlaceOptions): Group {
  return { ...base, children: childrenIn(base, at, o, { set: 0 }) };
}

/** Spaces and a line break, without the comment that may stand among them. */
const spacing = (lead: string): string => { const nl = lead.lastIndexOf("\n"); return nl < 0 ? (/^\s*$/.test(lead) ? lead : " ") : `\n${/^[ \t]*/.exec(lead.slice(nl + 1))![0]}`; };

/** `c`, copied from the base's group `from`, as the last of `g`: spaced as its neighbours are, after any comment that closes the group (`first`: nothing was added yet). */
function append(g: Group, c: Child, from: Group, first: boolean): void {
  const last = g.children.at(-1);
  if (!from.sep) {
    if (last && last.node.kind !== "group" && !last.post.endsWith("\n")) last.post += "\n";
    g.children.push({ ...c, lead: /\S/.test(c.lead) ? c.lead : "" });
    return;
  }
  let lead = spacing((last ?? c).lead);
  const said = first ? g.tail.trimEnd() : "";
  if (said) {
    if (said.includes("//") && !lead.includes("\n")) lead = `\n${lead}`;
    g.tail = g.tail.slice(said.length);
  }
  g.children.push({ ...c, lead: `${said}${lead}` });
  if (!last && lead.includes("\n") && !g.tail.includes("\n")) g.tail = spacing(from.tail);
}

/** The translations put into a copy that is there. Changes `target`. Answers how many strings were given words. */
export function place(target: Group, base: Group, at: string, o: PlaceOptions): number {
  const n = { set: 0 };
  // A list is only ever added to at its end, in order: past a string that has no translation, nothing more of it is.
  let whole = true;
  const own = new Map<string, Child>();
  const keep = (x: Child, i: number): void => { const k = keyAt(x, i); if (k !== undefined && !own.has(k)) own.set(k, x); };
  target.children.forEach(keep);
  let first = true;
  const add = (c: Child): void => { append(target, c, base, first); first = false; keep(target.children.at(-1)!, target.children.length - 1); };
  base.children.forEach((c, i) => {
    const key = keyAt(c, i);
    if (key === undefined) return;
    const id = join(at, key);
    for (const extra of newForms(c, id, o, { set: 0 })) {
      const there = own.get(extra.key!);
      if (there?.node.kind === "leaf") there.node = withText(there.node, (extra.node as Leaf).text);
      else if (!there) add(extra);
      n.set += 1;
    }
    const there = own.get(key);
    if (!there) {
      const count = { set: 0 };
      const t = translated(c, id, { ...o, keepMissing: false }, count);
      if (t && count.set && whole) { add(t); n.set += count.set; } else if (base.list) whole = false;
      return;
    }
    if (c.node.kind !== there.node.kind && c.node.kind !== "other") {
      // One text here and a counted one there: the source's shape, when there are words for it.
      const count = { set: 0 };
      const t = translated(c, id, { ...o, keepMissing: false }, count);
      if (t && count.set) { there.node = t.node; there.head = t.head; there.post = t.node.kind === "group" ? t.post : there.post || t.post; n.set += count.set; }
      return;
    }
    if (c.node.kind === "group" && there.node.kind === "group") { n.set += place(there.node, c.node, id, o); return; }
    const text = o.plan.set.get(id);
    if (text !== undefined && there.node.kind === "leaf") { there.node = withText(there.node, text); n.set += 1; }
  });
  return n.set;
}
