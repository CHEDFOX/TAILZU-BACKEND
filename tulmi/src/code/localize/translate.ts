/**
 * THE ASKING: STRINGS IN, CHECKED TRANSLATIONS OUT, FOR AS LITTLE AS THAT CAN COST.
 *
 *   - the same words are asked for once a language, however many screens say them; words the project has already translated are not asked for at all
 *   - strings go in batches, each with its key and what the file says about it, on the cheap tier (the Indian-language tier for those languages)
 *   - each language's first batch goes alone, and what it chose for the project's words goes with the others, which then run side by side
 *   - every answer passes check.ts. What does not is asked once more, on the strong tier, with what was wrong; what still does not is given back as failed
 *     and is never written to a file
 *
 * Money running out, a stop or the time given ends it where it is, with everything done so far kept.
 */
import { z } from "zod";
import { askJson, fence, forModel, type Asked, type ModelCtx } from "../work/model.js";
import { problemsWith, tidy } from "./check.js";
import { FORMS, countForms, isIndic, isRtl, nameOf, numbersFor, type PluralForm } from "./langs.js";
import { isForms, textOf, type Value } from "./units.js";
import type { LanguageGuide } from "./guide.js";

/** One string to put into one language. `id` is the caller's own. */
export interface Item { id: string; key: string; text: Value; note?: string }
export interface LanguageJob {
  tag: string;
  items: Item[];
  /** What the project already says in this language, by its source text. */
  known: ReadonlyArray<{ from: string; to: string }>;
  /** How the product is worded there (guide.ts). */
  guide?: LanguageGuide;
}
export interface Translated { tag: string; done: Map<string, Value>; failed: Array<{ item: Item; why: string }>; /** Not asked for: it ended first. */ left: number }
export type Stop = "budget" | "down" | "aborted" | "time";
interface TranslateInput {
  from: string;
  jobs: readonly LanguageJob[];
  /** What the product is, in a line. */
  about?: string;
  /** How it should sound, in the person's words: "informal", "keep brand names in English". */
  style?: string;
  /** Called between batches: keeps a claim alive. */
  beat?: () => Promise<void>;
  /** No new batch is asked for past this time. */
  until?: number;
  now?: () => number;
}

export const LocalizeReply = z.object({
  items: z.array(z.object({ n: z.number().int(), text: z.string().optional(), forms: z.record(z.enum(FORMS as [PluralForm, ...PluralForm[]]), z.string()).optional() })),
});

export const BATCH_ITEMS = 60;
const BATCH_CHARS = 3500;
const AT_ONCE = 10;
const TERMS_MAX = 40;
/** A look at the words chosen for the product: the text is that word and nothing else. */
const chosenFor = (text: Value, g: LanguageGuide | undefined): string | undefined => (isForms(text) || !g ? undefined : g.words.find((w) => w.say === text.trim())?.use);

const wordsIn = (s: string): string[] => s.toLowerCase().match(/\p{L}[\p{L}\p{M}'’]+/gu) ?? [];
const sizeOf = (v: Value): number => (isForms(v) ? Object.values(v).reduce((n, t) => n + t.length, 0) : v.length);
/** Two strings that may share one translation: the same words, and for a word or two the same name as well ("Open" the button, "Open" the state). */
export const sameness = (i: Pick<Item, "key" | "text">): string => {
  const t = textOf(i.text);
  return wordsIn(t).length >= 3 ? t : `${t}\u0003${i.key.split(/[.[\]_-]/).filter(Boolean).at(-1) ?? ""}`;
};

/** "few: 2, 3, 4, 22": what a form is for, in numbers, so it is not guessed from its name. */
function formsLine(tag: string): string {
  return countForms(tag).map((f) => `${f} (${numbersFor(tag, f, 5).join(", ") || "fractions"})`).join("; ");
}

function batches(items: readonly Item[]): Item[][] {
  const out: Item[][] = [];
  let size = 0;
  for (const i of items) {
    const n = sizeOf(i.text) + (i.note?.length ?? 0);
    if (!out.length || out.at(-1)!.length >= BATCH_ITEMS || size + n > BATCH_CHARS) { out.push([]); size = 0; }
    out.at(-1)!.push(i);
    size += n;
  }
  return out;
}

/** The short things already said in the language that this batch says again: "Checkout" stays the word it was. */
function termsFor(batch: readonly Item[], known: ReadonlyArray<{ from: string; to: string }>): string {
  const said = ` ${batch.map((i) => wordsIn(textOf(i.text)).join(" ")).join(" ")} `;
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const k of known) {
    if (k.from.length > 40 || k.to.length > 80) continue;
    const w = wordsIn(k.from).join(" ");
    if (!w || w.split(" ").length > 4 || seen.has(w) || !said.includes(` ${w} `)) continue;
    seen.add(w);
    lines.push(`${k.from} = ${k.to}`);
    if (lines.length >= TERMS_MAX) break;
  }
  return lines.join("\n");
}

interface Wrong { item: Item; why: string; got?: Value }

function question(o: TranslateInput, tag: string, guide: LanguageGuide | undefined, batch: readonly Item[], terms: string, wrong?: ReadonlyMap<string, Wrong>): string {
  const rows = batch.map((i, n) => {
    const w = wrong?.get(i.id);
    return JSON.stringify({
      n: n + 1, key: i.key, ...(isForms(i.text) ? { forms: i.text } : { text: i.text }), ...(i.note ? { about: i.note.slice(0, 200) } : {}),
      ...(w ? { ...(w.got !== undefined ? { before: w.got } : {}), wrong: w.why } : {}),
    });
  });
  return [
    `From: ${nameOf(o.from)}`, `Into: ${nameOf(tag)} (${tag})${isRtl(tag) ? ", written right to left" : ""}`,
    ...(batch.some((i) => isForms(i.text) || /\{\s*\w+\s*,\s*plural/.test(i.text)) ? [`It counts with: ${formsLine(tag)}`] : []),
    ...(o.about ? [`The product: <data>${fence(forModel(o.about))}</data>`] : []),
    ...(o.style ? [`How it should sound, from its owner: <data>${fence(forModel(o.style))}</data>`] : []),
    ...(guide ? [`How it is worded there: <data>${fence(forModel([guide.region, guide.manner, ...guide.notes].filter(Boolean).join(" ")))}</data>`] : []),
    ...(terms ? [`Chosen for the product or already said in it, keep to it:\n<data>\n${fence(terms)}\n</data>`] : []),
    `<data>\n${fence(rows.join("\n"))}\n</data>`,
  ].join("\n");
}

/** At most `n` of these at a time, in the order they came. */
function gate(n: number): <T>(f: () => Promise<T>) => Promise<T> {
  let free = n;
  const waiting: Array<() => void> = [];
  return async (f) => {
    if (free > 0) free -= 1; else await new Promise<void>((go) => { waiting.push(go); });
    try { return await f(); } finally { const next = waiting.shift(); if (next) next(); else free += 1; }
  };
}

export async function translate(ctx: ModelCtx, o: TranslateInput): Promise<{ languages: Translated[]; paise: number; stopped?: Stop }> {
  const now = o.now ?? Date.now;
  const slot = gate(AT_ONCE);
  let paise = 0;
  let stopped: Stop | undefined;
  let asked = 0;
  let answered = 0;

  const ask = async (tag: string, guide: LanguageGuide | undefined, batch: readonly Item[], known: ReadonlyArray<{ from: string; to: string }>, wrong?: ReadonlyMap<string, Wrong>): Promise<{ right: Map<string, Value>; wrong: Wrong[] } | null> => slot(async () => {
    if (!stopped && ctx.signal?.aborted) stopped = "aborted";
    if (!stopped && o.until !== undefined && now() >= o.until) stopped = "time";
    if (stopped) return null;
    asked += 1;
    const chars = batch.reduce((n, i) => n + sizeOf(i.text) * (isForms(i.text) ? Math.max(1, countForms(tag).length / 2) : 1), 0);
    const r: Asked<z.infer<typeof LocalizeReply>> = await askJson(ctx, {
      tier: wrong ? "strong" : isIndic(tag) ? "indic" : "cheap", purpose: wrong ? "localize.again" : "localize", role: "localize_strings", schema: LocalizeReply,
      user: question(o, tag, guide, batch, termsFor(batch, [...(guide?.words ?? []).map((w) => ({ from: w.say, to: w.use })), ...known]), wrong), maxTokens: Math.min(12_000, Math.round(500 + chars * 3 + batch.length * 20)), timeoutMs: 100_000,
      ...(wrong ? { reasoning: "low" as const } : {}),
    });
    // The job was taken by somebody else: nothing more is asked for in its name.
    try { await o.beat?.(); } catch (err) { stopped = "aborted"; throw err; }
    if (!r.ok) {
      if (r.reason !== "down") { stopped ??= r.reason; return null; }
      return { right: new Map(), wrong: batch.map((item) => ({ item, why: "no answer came back for it" })) };
    }
    answered += 1;
    paise += r.paise;
    const by = new Map(r.value.items.map((x) => [x.n, x]));
    const right = new Map<string, Value>();
    const bad: Wrong[] = [];
    batch.forEach((item, i) => {
      const x = by.get(i + 1);
      const got: Value | undefined = isForms(item.text) ? x?.forms : x?.text;
      if (got === undefined) { bad.push({ item, why: x ? (isForms(item.text) ? "give it as forms" : "give it as text") : "it was left out" }); return; }
      const t = tidy(item.text, got, tag);
      const why = problemsWith(item.text, t, tag, { again: !!wrong, from: o.from });
      // The word that was looked up and chosen, unless asked again it still says otherwise: where this one stands may call for another.
      const chosen = wrong ? undefined : chosenFor(item.text, guide);
      if (chosen && textOf(t).trim().toLowerCase() !== chosen.toLowerCase()) why.push(`the word chosen for this is ${JSON.stringify(chosen)}: use it, unless what this one stands on calls for another`);
      if (why.length) bad.push({ item, why: why.join("; "), got }); else right.set(item.id, t);
    });
    return { right, wrong: bad };
  });

  const languages = await Promise.all(o.jobs.map(async (job): Promise<Translated> => {
    const done = new Map<string, Value>();
    const failed: Translated["failed"] = [];
    const known = [...job.known];
    // The same words under several keys are one question.
    const groups = new Map<string, Item[]>();
    for (const i of job.items) {
      if (forModel(textOf(i.text)) !== textOf(i.text)) { failed.push({ item: i, why: "it looks like it holds a secret, so it was not sent to a model" }); continue; }
      const k = sameness(i);
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(i);
    }
    const firsts = [...groups.values()].map((g) => g[0]!);
    const group = new Map([...groups.values()].map((g) => [g[0]!.id, g]));
    const keep = (right: ReadonlyMap<string, Value>): void => {
      for (const [id, v] of right) {
        for (const i of group.get(id)!) done.set(i.id, v);
        const from = group.get(id)![0]!.text;
        if (typeof from === "string" && typeof v === "string") known.push({ from, to: v });
      }
    };
    const wrong: Wrong[] = [];
    const run = async (b: readonly Item[]): Promise<void> => { const r = await ask(job.tag, job.guide, b, known); if (r) { keep(r.right); wrong.push(...r.wrong); } };
    const [first, ...rest] = batches(firsts);
    if (first) await run(first);
    await Promise.all(rest.map(run));
    // Once more for what was not right, smaller, on a stronger model, told what was wrong.
    const by = new Map(wrong.map((w) => [w.item.id, w]));
    await Promise.all(batches(wrong.map((w) => w.item)).map(async (b) => {
      const r = await ask(job.tag, job.guide, b, known, by);
      if (!r) return;
      keep(r.right);
      for (const w of r.wrong) for (const item of group.get(w.item.id)!) failed.push({ item, why: w.why });
    }));
    return { tag: job.tag, done, failed, left: job.items.length - done.size - failed.length };
  }));
  // Nothing at all came back from any model: that is a door that is shut, not strings that are hard.
  if (!stopped && asked && !answered) stopped = "down";
  return { languages, paise, ...(stopped ? { stopped } : {}) };
}
