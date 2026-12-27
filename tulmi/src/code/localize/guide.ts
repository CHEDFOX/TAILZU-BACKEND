/**
 * THE LOCALIZATION GUIDE: WHAT THE PRODUCT IS, WHO READS IT, AND THE WORDS ITS KIND USES IN EACH REGION, LOOKED UP BEFORE A STRING IS TRANSLATED.
 *
 *   study      once a project: what the product is, its readers, its voice, and the words it turns on ("Checkout: the step where you pay"), chosen from the
 *              ones its screens say most. One call, from the project's index, its owner's words and where each text stands (usage.ts)
 *   look up    once a language: how apps of that kind are worded there and how they speak to people, from the web (webTools.ts research). What is searched for
 *              is the KIND of product and everyday interface words: never the project's name, its owner's words or a line of its texts
 *   choose     once a language: from what was found and what the project already says, the word for each, and how to speak. A word that came from a page keeps
 *              the page's address, by its number in the list of pages really read; one that did not says so by having none
 *
 * It is kept in the project (GUIDE_PATH), in the pull request, so the people who know the language can put a word right; what they write is what the next
 * job uses, and nothing is looked up twice. No money, no web or no model, and translating goes on without it.
 */
import { z } from "zod";
import { askJson, cut, fence, forModel, oneLine, type ModelCtx } from "../work/model.js";
import { nameOf, sameLanguage } from "./langs.js";

export const GUIDE_PATH = ".xode/localization.json";
const WORDS_MAX = 40;
/** Languages looked up side by side, and from how many on each gets one question instead of two: a person has so many look-ups a day (webTools.ts). */
const AT_ONCE = 4;
const MANY = 8;

export const StudyReply = z.object({
  product: z.string(), kind: z.string(), readers: z.string(), voice: z.string(),
  words: z.array(z.object({ say: z.string(), means: z.string(), keep: z.boolean().optional() })),
});
export const WordsReply = z.object({
  region: z.string(), manner: z.string(), notes: z.array(z.string()),
  words: z.array(z.object({ say: z.string(), use: z.string(), why: z.string().optional(), page: z.number().int().optional() })),
});

interface GuideWord { say: string; use: string; why?: string; from?: string }
export interface LanguageGuide { region: string; manner: string; notes: string[]; words: GuideWord[] }
export interface Guide {
  about: string;
  product: string;
  kind: string;
  readers: string;
  voice: string;
  /** What each of the product's words means in it. `keep`: a name, never translated. */
  words: Array<{ say: string; means: string; keep?: boolean }>;
  languages: Record<string, LanguageGuide>;
}

/** `n`: how the answer cites the page, [n]. */
export interface Looked { answer: string; pages: Array<{ n: number; title: string; url: string }> }
export interface GuideInput {
  from: string;
  /** What the project goes by ("owner/leafy-shop"): never searched for. */
  name: string;
  /** What the project's index and its owner say it is. */
  product: string;
  /** The words its screens say most, with how often and on what: "Checkout (12, button)". */
  candidates: readonly string[];
  /** What the person asked for about tone or place. */
  style?: string;
  /** What the project already says in a language. */
  said: (tag: string) => ReadonlyArray<{ from: string; to: string }>;
  lookUp?: (question: string) => Promise<Looked | null>;
}

const ABOUT = "How this product is worded in each language: made by Xode, yours to correct. The next /localize reads it. Take a language out to have it looked up again.";

const Kept = z.object({
  product: z.string().catch(""), kind: z.string().catch(""), readers: z.string().catch(""), voice: z.string().catch(""),
  words: z.array(z.object({ say: z.string(), means: z.string().catch(""), keep: z.boolean().optional() })).catch([]),
  languages: z.record(z.string(), z.object({
    region: z.string().catch(""), manner: z.string().catch(""), notes: z.array(z.string()).catch([]),
    words: z.array(z.object({ say: z.string(), use: z.string(), why: z.string().optional(), from: z.string().optional() })).catch([]),
  })).catch({}),
});
/** The guide in the project, or null when there is none or it cannot be read as one. */
export function readGuide(text: string | null): Guide | null {
  if (!text) return null;
  try { const r = Kept.safeParse(JSON.parse(text)); return r.success && r.data.product ? { about: ABOUT, ...r.data } : null; } catch { return null; }
}
export const writeGuide = (g: Guide): string => `${JSON.stringify(g, null, 2)}\n`;
export const guideFor = (g: Guide | null, tag: string): LanguageGuide | undefined => {
  const key = Object.keys(g?.languages ?? {}).find((l) => sameLanguage(l, tag));
  return key ? g!.languages[key] : undefined;
};

type Stop = "budget" | "down" | "aborted";
type Studied = { ok: true; guide: Guide } | { ok: false; reason: Stop };

export async function study(ctx: ModelCtx, i: GuideInput): Promise<Studied> {
  const r = await askJson(ctx, {
    tier: "strong", purpose: "localize.study", role: "localize_study", schema: StudyReply, maxTokens: 3500, timeoutMs: 100_000,
    user: [
      `Its texts are in: ${nameOf(i.from)}`, `<product>\n<data>\n${fence(forModel(cut(i.product, 6000)))}\n</data>\n</product>`,
      ...(i.style ? [`What its owner asks for: <data>${fence(forModel(i.style))}</data>`] : []),
      `<said_most>\n<data>\n${fence(forModel(i.candidates.slice(0, 120).join("\n")))}\n</data>\n</said_most>`,
    ].join("\n"),
  });
  if (!r.ok) return r;
  const v = r.value;
  const seen = new Set<string>();
  const words = v.words.flatMap((w) => {
    const say = oneLine(w.say, 60);
    if (!say || seen.has(say.toLowerCase())) return [];
    seen.add(say.toLowerCase());
    return [{ say, means: oneLine(w.means, 160), ...(w.keep ? { keep: true } : {}) }];
  }).slice(0, WORDS_MAX);
  return { ok: true, guide: { about: ABOUT, product: oneLine(v.product, 400), kind: oneLine(v.kind, 80), readers: oneLine(v.readers, 300), voice: oneLine(v.voice, 300), words, languages: {} } };
}

/** What in a project's name could be any project's. */
const PLAIN = /^(app|apps|web|site|website|shop|store|the|my|new|api|frontend|backend|front|back|end|client|server|mobile|ios|android|desktop|ui|admin|dashboard|portal|project|main|\d+)$/;

/** What is searched for: the kind of product and plain interface words, in a language. Names and what the owner said stay here. */
export function questionsFor(g: Guide, tag: string, one: boolean, name: string): string[] {
  const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const names = [...name.split("/"), ...name.split(/[^\p{L}\p{N}]+/u), ...g.words.filter((w) => w.keep).map((w) => w.say)].map(plain).filter((n) => n.length > 2 && !PLAIN.test(n));
  const named = (s: string): boolean => names.some((n) => plain(s).includes(n));
  const words = g.words.filter((w) => !w.keep && !named(w.say) && w.say.split(" ").length <= 3).slice(0, 12).map((w) => `"${w.say}"`).join(", ");
  const kind = g.kind && !named(g.kind) ? g.kind : "software";
  const lang = nameOf(tag);
  const terms = `Which ${lang} words do well-known ${kind} apps and websites, and the platforms' own ${lang} terminology, use on buttons and menus for: ${words}? Give the usual word for each and note where regions differ.`;
  const manner = `How does software address its users in ${lang}: formal or informal, the pronoun and verb form used on buttons, capitals and punctuation in interface text, and what differs by region? Prefer published localization style guides.`;
  return one ? [`${terms} Also: is the reader addressed formally or informally?`] : [terms, manner];
}

async function choose(ctx: ModelCtx, i: GuideInput, g: Guide, tag: string, found: readonly Looked[]): Promise<{ ok: true; value: LanguageGuide } | { ok: false; reason: Stop }> {
  const pages: Array<{ title: string; url: string }> = [];
  // Several answers, each with a [1] of its own: one list, and their numbers are made its numbers.
  const answers = found.map((f) => {
    const to = new Map(f.pages.map((p) => { let k = pages.findIndex((x) => x.url === p.url); if (k < 0) k = pages.push(p) - 1; return [p.n, k + 1] as const; }));
    return cut(f.answer, 5000).replace(/\[(\d+)\]/g, (all, n: string) => (to.has(Number(n)) ? `[${to.get(Number(n))}]` : all));
  });
  const said = i.said(tag).filter((k) => k.from.length <= 40).slice(0, 60);
  const r = await askJson(ctx, {
    tier: "strong", purpose: "localize.words", role: "localize_words", schema: WordsReply, maxTokens: 5000, timeoutMs: 100_000,
    user: [
      `From: ${nameOf(i.from)}`, `Into: ${nameOf(tag)} (${tag})`,
      `<product>\n<data>\n${fence(forModel(JSON.stringify({ product: g.product, readers: g.readers, voice: g.voice })))}\n</data>\n</product>`,
      ...(i.style ? [`What its owner asks for, which comes first: <data>${fence(forModel(i.style))}</data>`] : []),
      `<words>\n<data>\n${fence(forModel(g.words.map((w) => JSON.stringify(w)).join("\n")))}\n</data>\n</words>`,
      ...(said.length ? [`<already_said>\n<data>\n${fence(forModel(said.map((k) => `${k.from} = ${k.to}`).join("\n")))}\n</data>\n</already_said>`] : []),
      found.length
        ? `<found>\n<data>\n${fence(answers.join("\n\n"))}\n\nPages:\n${fence(pages.map((p, n) => `${n + 1}. ${oneLine(p.title, 120)} ${p.url}`).join("\n"))}\n</data>\n</found>`
        : "Nothing could be looked up.",
    ].join("\n"),
  });
  if (!r.ok) return r;
  const v = r.value;
  const asked = new Map(g.words.map((w) => [w.say.toLowerCase(), w]));
  const words = v.words.flatMap((w): GuideWord[] => {
    const of = asked.get(w.say.trim().toLowerCase());
    const use = oneLine(w.use, 80);
    if (!of || !use) return [];
    asked.delete(w.say.trim().toLowerCase());
    const page = w.page === undefined ? undefined : pages[w.page - 1];
    return [{ say: of.say, use: of.keep ? of.say : use, ...(w.why ? { why: oneLine(w.why, 200) } : {}), ...(page ? { from: page.url } : {}) }];
  });
  return { ok: true, value: { region: oneLine(v.region, 120), manner: oneLine(v.manner, 300), notes: v.notes.map((n) => oneLine(n, 240)).filter(Boolean).slice(0, 8), words } };
}

/** The next few languages of `tags` that the guide has nothing on, looked up and chosen. Those it could not do are left out and named. */
export async function learn(ctx: ModelCtx, i: GuideInput, g: Guide, tags: readonly string[], all: number): Promise<{ guide: Guide; done: string[]; stopped?: Stop }> {
  const some = tags.slice(0, AT_ONCE);
  let stopped: Stop | undefined;
  const got = await Promise.all(some.map(async (tag) => {
    const found = (await Promise.all((i.lookUp ? questionsFor(g, tag, all > MANY, i.name) : []).map((q) => i.lookUp!(q).catch(() => null)))).filter((x): x is Looked => !!x?.answer);
    const r = await choose(ctx, i, g, tag, found);
    if (!r.ok) { stopped = stopped === "budget" ? stopped : r.reason; return null; }
    return [tag, r.value] as const;
  }));
  const fresh = got.filter((x): x is readonly [string, LanguageGuide] => x !== null);
  return { guide: { ...g, languages: { ...g.languages, ...Object.fromEntries(fresh) } }, done: some.slice(), ...(stopped ? { stopped } : {}) };
}
