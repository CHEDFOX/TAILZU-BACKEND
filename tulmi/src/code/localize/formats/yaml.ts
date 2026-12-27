/**
 * YAML CATALOGS: Rails (`en:` over everything), Symfony, i18next and vue-i18n in YAML. Read line by line into the same tree as the object catalogs
 * (tree.ts), so the comments and the spacing stay. What is read: nested keys, plain and quoted strings, block texts (| and >), lists of strings.
 * An anchor, an alias, a tag or a flow collection is left exactly as it is.
 */
import { sameLanguage } from "../langs.js";
import { needsWords } from "../check.js";
import { SEP, CannotLocalize, type Format, type Value } from "../units.js";
import { fresh, leaves, place, planOf, render, unitsOf, type Child, type Group, type Leaf, type Node, type PlaceOptions } from "./tree.js";

const KEY = /^( *)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"[\]{}&*!|>%@`,?-][^#]*?|-[^\s#][^#]*?|\?[^\s#][^#]*?)(?<! )( *:)(?=\s|$)([ \t]*)/;
const NOT_TEXT = /^(?:true|false|yes|no|on|off|null|~|[-+]?[\d.][\d._]*(?:e[-+]?\d+)?|0x[\da-f]+|\d{4}-\d\d-\d\d.*)$/i;
const PLAIN = /^[\p{L}(¿¡][\p{L}\p{M}\p{N} ,.!?()’'%/+&;…¿¡।؟،-]*$/u;

const unquote = (raw: string): string => {
  if (raw[0] === "'") return raw.slice(1, -1).replace(/''/g, "'");
  return raw.slice(1, -1).replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|U([\da-f]{8})|([\s\S]))/gi, (_a, x: string, u: string, big: string, c: string) => (x ?? u ?? big
    ? String.fromCodePoint(parseInt(x ?? u ?? big, 16)) : ({ n: "\n", t: "\t", r: "\r", "0": "\0", e: "\u001b", _: "\u00a0" } as Record<string, string>)[c] ?? c));
};
function encode(text: string, was: string): string {
  if (was[0] === "'" && !/[\n\r\t]/.test(text)) return `'${text.replace(/'/g, "''")}'`;
  if (was[0] !== '"' && PLAIN.test(text) && !NOT_TEXT.test(text) && !/\s$/.test(text)) return text;
  return JSON.stringify(text);
}
const leaf = (raw: string, text: string): Leaf => ({ kind: "leaf", raw, text, encode: (t) => encode(t, raw) });
const group = (list: boolean, children: Child[] = []): Group => ({ kind: "group", list, open: "", close: "", sep: "", trailing: false, tail: "", children });

/** A comment at the end of a line, with the spaces before it, cut from a value that is not quoted. */
const withComment = (s: string): [string, string] => {
  const end = s.trimEnd().length;
  const mark = /\s#/g;
  // A comment ends at one of these as well, so it is looked for only past the last of them.
  mark.lastIndex = Math.max(0, ...["\r", "\u2028", "\u2029"].map((c) => s.lastIndexOf(c, end - 1)));
  const m = mark.exec(s);
  const at = m ? s.slice(0, m.index).trimEnd().length : end;
  return [s.slice(0, at), s.slice(at)];
};

class Lines {
  i = 0;
  readonly all: string[];
  constructor(text: string) { this.all = text.match(/[^\n]*\n|[^\n]+$/g) ?? []; }
  blank(k: number): boolean { return /^\s*(?:#.*)?(?:\r?\n)?$/.test(this.all[k]!) || /^(?:---|%YAML).*$/.test(this.all[k]!.trimEnd()); }
  indent(k: number): number { return /^ */.exec(this.all[k]!)![0].length; }
  /** The lines gone over last to find the next one with something on it: every group that ends there asks the same. */
  private seen = { from: 0, to: -1 };
  next(k = this.i): number {
    if (k >= this.seen.from && k <= this.seen.to) return this.seen.to;
    let j = k;
    while (j < this.all.length && this.blank(j)) j += 1;
    this.seen = { from: k, to: j };
    return j;
  }
  /** The lines after `i` that belong to it: deeper, or empty among those. */
  deeper(than: number): string {
    let j = this.i;
    let end = this.i;
    while (j < this.all.length) {
      if (!this.all[j]!.trim()) { j += 1; continue; }
      if (this.indent(j) <= than) break;
      j += 1;
      end = j;
    }
    const got = this.all.slice(this.i, end).join("");
    this.i = end;
    return got;
  }

  /** The value written after a key or a dash on the line at `i`, whose rest is `rest`; moves past every line of it. */
  value(rest: string, indent: number): { node: Node; post: string; opens?: string } {
    const nl = /\r?\n$/.exec(rest)?.[0] ?? "";
    const line = rest.slice(0, rest.length - nl.length);
    this.i += 1;
    if (/^(?:#.*)?$/.test(line)) {
      const n = this.next();
      const dash = n < this.all.length && /^ *-(?:\s|$)/.test(this.all[n]!);
      if (n < this.all.length && (this.indent(n) > indent || (dash && this.indent(n) === indent))) {
        return { node: this.block(this.indent(n), dash), post: "", opens: line + nl };
      }
      return { node: { kind: "other", raw: line }, post: nl };
    }
    const block = /^([|>])([-+\d]*)\s*(?:#.*)?$/.exec(line);
    if (block) {
      const body = this.deeper(indent);
      const lines = body.replace(/\r?\n$/, "").split(/\r?\n/);
      const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length), 99);
      const cut = lines.map((l) => l.slice(pad));
      const text = block[1] === "|" ? cut.join("\n") : cut.join("\n").replace(/([^\n])\n(?=[^\n])/g, "$1 ").replace(/\n\n/g, "\n");
      const whole = `${line}${nl}${body}`;
      const end = /\r?\n$/.exec(whole)?.[0] ?? "";
      return { node: leaf(whole.slice(0, whole.length - end.length), block[2]!.includes("-") ? text : `${text}\n`), post: end };
    }
    const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')(\s*(?:#.*)?)$/.exec(line);
    if (quoted) return { node: leaf(quoted[1]!, unquote(quoted[1]!)), post: `${quoted[2]}${nl}` };
    if (/^["'&*!{[]/.test(line)) {
      const whole = `${line}${nl}${this.deeper(indent)}`;
      return { node: { kind: "other", raw: whole }, post: "" };
    }
    const more = this.deeper(indent);
    if (more) {
      const whole = `${line}${nl}${more}`;
      const end = /\r?\n$/.exec(whole)?.[0] ?? "";
      const raw = whole.slice(0, whole.length - end.length);
      return { node: /#/.test(raw) ? { kind: "other", raw } : leaf(raw, raw.replace(/(?<!\s)\s*\n\s*/g, " ").trim()), post: end };
    }
    const [v, after] = withComment(line);
    return { node: NOT_TEXT.test(v) ? { kind: "other", raw: v } : leaf(v, v), post: `${after}${nl}` };
  }

  block(indent: number, list: boolean): Group {
    const g = group(list);
    for (;;) {
      const n = this.next();
      if (n >= this.all.length || this.indent(n) < indent) return g;
      const line = this.all[n]!;
      const dash = /^( *-(?:[ \t]+|(?=\r?\n|$)))/.exec(line);
      if (this.indent(n) > indent || (list ? !dash : !!dash)) {
        if (!list && dash && this.indent(n) === indent) return g;
        if (list && this.indent(n) === indent) return g;
        throw new CannotLocalize(`line ${n + 1} is not where it was expected`);
      }
      const lead = this.all.slice(this.i, n).join("");
      this.i = n;
      if (list) {
        const rest = line.slice(dash![1]!.length);
        // A list of groups ("- title: …"): kept whole and not read.
        if (KEY.test(rest) && !/^["']/.test(rest)) { this.i += 1; g.children.push({ lead: `${lead}${dash![1]}`, head: "", node: { kind: "other", raw: `${rest}${this.deeper(indent)}` }, post: "" }); continue; }
        const v = this.value(rest, indent);
        g.children.push({ lead: `${lead}${dash![1]}${v.opens ?? ""}`, head: "", node: v.node, post: v.post });
        continue;
      }
      const m = KEY.exec(line);
      if (!m) throw new CannotLocalize(`line ${n + 1} is not a key and its text`);
      const v = this.value(line.slice(m[0].length), indent);
      const written = m[2]!;
      g.children.push({ lead, key: /^["']/.test(written) ? unquote(written) : written, head: `${m[0]}${v.opens ?? ""}`, node: v.node, post: v.post });
    }
  }
}

function rootOf(text: string): Group {
  if (/^\t+\S/m.test(text)) throw new CannotLocalize("it is indented with tabs");
  const l = new Lines(text);
  const n = l.next();
  if (n >= l.all.length) return { ...group(false), tail: text };
  const g = l.block(l.indent(n), false);
  g.tail = l.all.slice(l.i).join("");
  if (l.next() < l.all.length) throw new CannotLocalize(`line ${l.next() + 1} is not where it was expected`);
  return g;
}

/** Rails keeps everything under the language's own name. */
const under = (g: Group, locale: string): Child | undefined => {
  const c = g.children.length === 1 ? g.children[0]! : g.children.find((x) => x.key !== undefined && sameLanguage(x.key, locale));
  return c?.key !== undefined && sameLanguage(c.key, locale) && c.node.kind === "group" ? c : undefined;
};

export const yaml: Format = {
  name: "YAML",
  read(text, { locale, counted }) {
    const root = rootOf(text);
    const top = under(root, locale)?.node ?? root;
    return unitsOf(leaves(top), (id) => id.split(SEP).join("."), (f) => [...f.lead.matchAll(/#\s*(.+)/g)].map((m) => m[1]!.trim()).join(" ") || undefined, counted);
  },
  write({ base, baseLocale, target, locale, values }) {
    const from = rootOf(base);
    const wrap = under(from, baseLocale);
    const inner = (wrap?.node ?? from) as Group;
    const texts = new Map(leaves(inner).map((f) => [f.id, f.leaf.text]));
    const o: PlaceOptions = {
      plan: planOf(values as ReadonlyMap<string, Value>, new Set(texts.keys())), keepMissing: false, copy: (id) => !needsWords(texts.get(id) ?? "a"), skip: () => false,
      rename: (head, a, b) => { const i = head.indexOf(a); return i < 0 ? head : `${head.slice(0, i)}${b}${head.slice(i + a.length)}`; },
    };
    const named = (): Child => ({ ...wrap!, key: locale, head: wrap!.head.replace(wrap!.key!, locale), node: fresh(inner, "", o) });
    if (target === null || !target.trim()) return render(wrap ? { ...from, children: [named()] } : fresh(from, "", o));
    const root = rootOf(target);
    const there = wrap ? under(root, locale) : undefined;
    if (!values.size) return target;
    if (wrap && !there) return `${target}${target.endsWith("\n") ? "" : "\n"}${render({ ...from, tail: "", children: [{ ...named(), lead: "" }] })}`;
    place((there?.node ?? root) as Group, inner, "", o);
    return render(root);
  },
};
