/**
 * WHAT A TRANSLATION MUST KEEP, CHECKED BY CODE AND NOT BY A MODEL. A dropped `{name}` is a crash or a blank on somebody's screen, in a language nobody
 * on the team reads, so nothing is written to a file that has not passed here.
 *
 *   needsWords(text)            whether there is anything in it to translate (not only a number, an address, a placeholder)
 *   problemsWith(source, got, tag)   what is wrong with a translation, in words the model can act on; empty when it is right
 *   tidy(source, got)           the spaces and line breaks at its ends, as the source has them
 */
import { countForms, nameOf, numbersFor, scriptOf, type PluralForm } from "./langs.js";
import { isForms, type Value } from "./units.js";

/** What stands for something else in a string: {{x}} ${x} %{x} %(x)s %1$s %@ {x} $t(x) @:x, a date's %B %d, a tag, <![CDATA[ and its ]]>, an escaped line break. */
const HOLDERS = /\{\{\{?[^{}]*\}?\}\}|\$\{[^{}]*\}|%\{[^{}]*\}|%\([^()]*\)[-#0-9.]*[a-zA-Z]|%(?:\d+\$)?[-+#0]*(?:[1-9]\d*)?(?:\.\d+)?(?:hh|h|ll|l|q|z)?[@a-zA-Z]|%%|\{[^{}]*\}|\$t\([^()]*\)|@:(?:\([^()]*\)|[\w.]+)|<\/?[a-zA-Z0-9][^<>]*>|<!\[CDATA\[|\]\]>|\\n/g;
const COUNTING = /^(?:\{\{\s*-?\s*count\s*(?:,[^{}]*)?\}\}|%\{count\}|\{(?:count|n|num|0)\}|%(?:\d+\$)?(?:l|ll|h)?[diu]|%\((?:count|n|num|counter)\)s|%\(\w+\)[di]|%(?:1\$)?@)$/;
const plain = (s: string): string => s.replace(/\s+/g, " ").replace(/\{\{\s*|\s*\}\}/g, (m) => m.trim());

function holdersOf(text: string): string[] {
  return [...text.matchAll(HOLDERS)].map((m) => plain(m[0]));
}

const wordsOf = (text: string): string => text.replace(HOLDERS, " ").replace(/&(?:#\w+|\w+);/g, " ");

export function needsWords(value: Value): boolean {
  if (isForms(value)) return Object.values(value).some((t) => needsWords(t));
  const icu = icuOf(value);
  const said = icu?.args.some((a) => a.branches.length) ? value.replace(/[{}]/g, " ") : wordsOf(value);
  const s = said.trim();
  if (!/\p{L}/u.test(s)) return false;
  // An address, a file, a colour, a name of a setting: the same in every language.
  return !/^(?:https?:\/\/\S+|mailto:\S+|[\w.+-]+@[\w-]+\.[\w.]+|#[\da-f]{3,8}|[a-z][\w-]*(?:[./][\w-]+)+|[a-z][a-z\d-]*_[\w-]+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|-?\d+(?:\.\d+)?(?:px|rem|em|ms|s|kb|mb|gb|%))$/i.test(s);
}

// ------------------------------------------------------------- ICU messages

interface IcuArg { name: string; type: string; branches: string[] }
/** The arguments of an ICU message ("{n, plural, one {# item} other {# items}}"), those inside its branches too. Null when the braces do not match. */
function icuOf(text: string): { args: IcuArg[] } | null {
  const args: IcuArg[] = [];
  const read = (from: number, inside: boolean): number => {
    let i = from;
    while (i < text.length) {
      const c = text[i]!;
      if (c === "'" && (text[i + 1] === "{" || text[i + 1] === "}")) { const e = text.indexOf("'", i + 1); i = e < 0 ? text.length : e + 1; continue; }
      if (c === "}") return inside ? i : -1;
      if (c !== "{") { i += 1; continue; }
      const head = /^\{\s*([\w.$-]+)\s*(?:,\s*(\w+)\s*(,)?)?/.exec(text.slice(i));
      if (!head) return -1;
      i += head[0].length;
      const arg: IcuArg = { name: head[1]!, type: head[2] ?? "", branches: [] };
      args.push(arg);
      if (head[3] && /^(?:plural|select|selectordinal)$/.test(arg.type)) {
        for (;;) {
          const b = /^\s*(?:offset:\d{1,9}\s*)?(=\d+|[\w-]+)\s*\{/.exec(text.slice(i));
          if (!b) break;
          arg.branches.push(b[1]!);
          const end = read(i + b[0].length, true);
          if (end < 0) return -1;
          i = end + 1;
        }
        i += /^\s*/.exec(text.slice(i))![0].length;
      } else { while (i < text.length && text[i] !== "}" && text[i] !== "{") i += 1; }
      if (text[i] !== "}") return -1;
      i += 1;
    }
    return inside ? -1 : i;
  };
  return read(0, false) < 0 ? null : { args };
}
const branching = (text: string): IcuArg[] => (icuOf(text)?.args ?? []).filter((a) => a.branches.length);

function icuProblems(source: string, got: string, tag: string): string[] {
  const after = icuOf(got);
  if (!after) return ["its braces do not match"];
  const out: string[] = [];
  const names = (args: IcuArg[]) => new Set(args.map((a) => a.name));
  const was = names(icuOf(source)!.args), now = names(after.args);
  const lost = [...was].filter((n) => !now.has(n)), extra = [...now].filter((n) => !was.has(n));
  if (lost.length) out.push(`it lost ${lost.map((n) => `{${n}}`).join(", ")}`);
  if (extra.length) out.push(`it has ${extra.map((n) => `{${n}}`).join(", ")}, which the source does not`);
  const choices = (x: IcuArg): string => [...x.branches].sort().join();
  const kept = new Map<string, IcuArg & { choices: string }>();
  for (const x of after.args) if (x.branches.length && !kept.has(`${x.name},${x.type}`)) kept.set(`${x.name},${x.type}`, { ...x, choices: choices(x) });
  // One the source counts with several times over is asked about once.
  for (const a of new Map(branching(source).map((x) => [`${x.name},${x.type},${x.type === "select" ? choices(x) : ""}`, x])).values()) {
    const b = kept.get(`${a.name},${a.type}`);
    if (!b) { if (now.has(a.name)) out.push(`{${a.name}, ${a.type}, …} must stay a ${a.type}`); continue; }
    if (a.type === "select") {
      if (choices(a) !== b.choices) out.push(`the choices of ${a.name} must stay ${a.branches.join(", ")}`);
    } else if (a.type === "plural") {
      const need = countForms(tag).filter((f) => !b.branches.includes(f));
      const wrong = b.branches.filter((f) => !f.startsWith("=") && !countForms(tag).includes(f as PluralForm));
      if (need.length) out.push(`${a.name} needs ${need.join(", ")} in ${nameOf(tag)}`);
      if (wrong.length) out.push(`${nameOf(tag)} has no ${wrong.join(", ")} for ${a.name}`);
    } else if (!b.branches.includes("other")) out.push(`${a.name} needs other`);
  }
  // The tags are the message's too, inside its branches: each kind that was there is there.
  const tags = (t: string) => new Set([...t.matchAll(/<\/?[a-zA-Z0-9][^<>]*>/g)].map((m) => m[0]));
  const left = tags(got);
  const lostTags = [...tags(source)].filter((t) => !left.has(t));
  if (lostTags.length) out.push(`it lost ${lostTags.join(", ")}`);
  return out;
}

// ----------------------------------------------------------------- the check

interface CheckOptions { /** The language it is from. */ from?: string; /** A form of a count that may leave the number out. */ worded?: boolean; /** Asked a second time: a name given back as it is twice is a name. */ again?: boolean }
function textProblems(source: string, got: string, tag: string, o: CheckOptions): string[] {
  if (!got.trim()) return ["it is empty"];
  if (branching(source).length) return [...icuProblems(source, got, tag), ...languageProblems(source, got, tag, o)];
  const out: string[] = [];
  const was = holdersOf(source), now = holdersOf(got);
  /** What one has of them beyond what the other has. */
  const beyond = (a: string[], b: string[]): string[] => {
    const n = new Map<string, number>();
    for (const h of b) n.set(h, (n.get(h) ?? 0) + 1);
    return a.filter((h) => { const k = n.get(h) ?? 0; if (k) n.set(h, k - 1); return !k; });
  };
  const lost = beyond(was, now), left = beyond(now, was);
  const said = o.worded ? lost.filter((h) => !COUNTING.test(h)) : lost;
  if (said.length) out.push(`it lost ${[...new Set(said)].join(", ")}`);
  if (left.length) out.push(`it has ${[...new Set(left)].join(", ")}, which the source does not`);
  const bars = (t: string) => t.split(" | ").length;
  if (bars(source) !== bars(got)) out.push("the parts divided by | must stay as many");
  return [...out, ...languageProblems(source, got, tag, o)];
}

/** Is it in the language at all: the right script, and not the source handed back. A name or a word or two may well be the same in both. */
function languageProblems(source: string, got: string, tag: string, o: CheckOptions): string[] {
  const words = wordsOf(source).match(/\p{L}{2,}/gu) ?? [];
  if (words.length < 3) return [];
  const lang = (t: string) => t.split(/[-_]/)[0]!.toLowerCase();
  if (o.from && lang(o.from) === lang(tag)) return [];
  // "Visual Studio Code" is itself in every language.
  if (source.trim() === got.trim() && o.again && words.every((w) => /^\p{Lu}/u.test(w))) return [];
  const script = scriptOf(tag);
  if (script && !script.test(got)) return [`it is not in ${nameOf(tag)}'s script`];
  if (source.trim() === got.trim()) return [`it is the source, not ${nameOf(tag)}`];
  return [];
}

/** True when a copy's text is only the source's, put there to be translated one day: several words, the same ones, and not all of them names. */
export const stillSource = (source: Value, got: Value, tag: string): boolean => {
  if (isForms(source) || isForms(got)) return isForms(source) && isForms(got) && stillSource(source.other ?? "", got.other ?? "", tag);
  return source.trim() === got.trim() && languageProblems(source, got, tag, { again: true }).length > 0;
};

/** "One day": a form that is for one number only may say it in words. Hindi's "one" is for 0 as well, Russian's for 21. */
const exact = (tag: string, form: PluralForm): boolean => numbersFor(tag, form, 2).length === 1;

export function problemsWith(source: Value, got: Value, tag: string, o: { again?: boolean; from?: string } = {}): string[] {
  if (!isForms(source)) return isForms(got) ? ["it must be one text"] : textProblems(source, got, tag, o);
  if (!isForms(got)) return ["it must be given in its forms"];
  const model = source.other ?? Object.values(source)[0] ?? "";
  const need = countForms(tag);
  const out: string[] = [];
  for (const f of need) {
    const t = got[f];
    if (t === undefined) { out.push(`the form ${f} is missing`); continue; }
    out.push(...textProblems(model, t, tag, { ...o, worded: exact(tag, f) || (f === "one" && !holdersOf(source.one ?? "").some((h) => COUNTING.test(h)) && source.one !== undefined) }).map((p) => `${f}: ${p}`));
  }
  return out;
}

const ends = (source: string, got: string): string => `${/^\s*/.exec(source)![0]}${got.trim()}${source.trim() ? source.slice(source.trimEnd().length) : ""}`;
export function tidy(source: Value, got: Value, tag: string): Value {
  if (!isForms(source)) return isForms(got) ? got : ends(source, got);
  if (!isForms(got)) return got;
  const model = source.other ?? "";
  // Only the forms the language has: a model that also gives "zero" for Hindi has said more than was asked.
  return Object.fromEntries(countForms(tag).flatMap((f) => (got[f] === undefined ? [] : [[f, ends(model, got[f]!)]])));
}
