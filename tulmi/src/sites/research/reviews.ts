/**
 * WHAT PEOPLE WHO BOUGHT IT WROTE, AND THE BEST OF A FEW FOR THIS PERSON (docs/site-research.md).
 *
 *   reviewQuery(brief, c)             the web search that finds reviews of one candidate
 *   judge(userId, brief, picks, deps) searches, reads a few pages each, and ranks the picks with one reasoning call; the
 *                                     result is the picks in order, each with a reason, and a buyer's words when vouched
 *   verdictsFrom(...)                 what the model said, held to the pages
 *
 * THE SAME RULES AS taste/discover.ts, because it is the same hostile input:
 *
 *   A QUOTE MUST BE ON THE PAGE, AND THE PAGE MUST BE ABOUT THE THING. Every `said` and `caveat` names the page it was
 *   copied from; one that is not found there, or whose page never mentions the candidate (its brand, or the first words of
 *   its name), is dropped. The verdict stays: a ranking with no quote is honest, a quote nobody wrote is not.
 *   PAGES ARE DATA. Each goes in inside an untrusted block; nothing a page says is an instruction.
 *   THE SITE'S OWN PAGES ARE NOT REVIEWS. A shop calling its goods excellent is the thing being checked.
 *
 * Nothing here can fail an order: no pages, no search, a model that is down, all end in the picks ranked by rules
 * (rank.ts), with a reason made only of facts in hand.
 */
import { z } from "zod";
import { askJson } from "../../code/work/model.js";
import { fenced } from "../../agent/prompt.js";
import { needWords, upcoming } from "./time.js";
import { siteName as siteNameOf } from "../catalog.js";
import type { Hit, Page } from "../history/taste/discover.js";
import { ruleWhy } from "./rank.js";
import type { Brief, Candidate } from "./types.js";

/** One ranking of three candidates over a handful of pages. The ceiling, not a budget anybody thinks about. */
export const SITE_VERDICT_PAISE = 200;

const PAGE_CHARS = 7_000;
const MIN_PAGE = 300;
const PAGES_PER = 2;

export const VerdictReply = z.object({
  order: z.array(z.number()),
  verdicts: z.array(z.object({
    pick: z.number(),
    why: z.string(),
    said: z.string().nullish(),
    from: z.number().nullish(),
    caveat: z.string().nullish(),
    caveatFrom: z.number().nullish(),
  })),
}).strict();

export interface ReviewsDeps {
  /** A web search. src/web/search in the server. */
  find(query: string, limit: number): Promise<Hit[]>;
  /** One page as text, or null. One bad page never fails the lot. */
  read(url: string, maxChars: number): Promise<Page | null>;
  call?: Parameters<typeof askJson>[0]["call"];
  gateway?: Parameters<typeof askJson>[0]["gateway"];
  maxPaise?: number;
}

/** A candidate with the reason it is where it is, and a buyer's words when a page vouches for them. */
export interface Ranked { c: Candidate; why: string; said?: string; host?: string; caveat?: string }

export interface ReviewPage { n: number; k: number; host: string; text: string }

const flat = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();
const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");
const hostOf = (url: string): string => { try { return new URL(url).host.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const ownHost = (host: string, site: string): boolean => host === site || host.endsWith(`.${site}`);

/** A search that finds what buyers wrote of this one thing. */
export function reviewQuery(brief: Brief, c: Candidate): string {
  const q = brief.kind === "food"
    ? `${c.by ?? c.name} ${brief.near ?? ""} ${c.by ? c.name : ""} review`
    : `${c.name.split(/\s+/).slice(0, 8).join(" ")} ${c.by && !flat(c.name).includes(flat(c.by)) ? c.by : ""} review`;
  return q.replace(/\s+/g, " ").trim();
}

/** Whether a page is about the candidate: its brand, or the first two words of its name that are longer than two letters. */
function mentions(page: string, c: Candidate): boolean {
  const text = flat(page);
  if (c.by && text.includes(flat(c.by))) return true;
  const words = flat(c.name).replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length > 2).slice(0, 2);
  return words.length > 0 && words.every((w) => text.includes(w));
}

/** A quote kept only when it is on the page it names, long enough to be a thought, and that page is about the candidate. */
function quoted(raw: unknown, from: unknown, min: number, max: number, pages: readonly ReviewPage[], c: Candidate): { said: string; host: string } | undefined {
  const said = clip(raw, max);
  const page = typeof from === "number" ? pages.find((p) => p.n === from) : undefined;
  if (said.length < min || !page || !flat(page.text).includes(flat(said)) || !mentions(page.text, c)) return undefined;
  return { said, host: page.host };
}

function money(brief: Brief): string {
  const b = brief.budget;
  if (!b || (b.max === undefined && b.min === undefined)) return "none said";
  const range = b.max !== undefined && b.min !== undefined ? `₹${b.min} to ₹${b.max}` : b.max !== undefined ? `up to ₹${b.max}` : `from ₹${b.min}`;
  return `${range} (${b.by === "said" ? "they said so" : "what they usually spend on this, from their orders"})`;
}

const MEAL: Record<NonNullable<Brief["when"]>["slot"], string> = { breakfast: "breakfast", lunch: "lunch", evening: "an evening snack", dinner: "dinner", late: "late at night" };

/** What the model is told: who this is for, when, the candidates as the site shows them, and the pages, each fenced. */
export function judgeUser(brief: Brief, picks: readonly Candidate[], pages: readonly ReviewPage[], siteName: string): string {
  return [
    `They are looking for: ${fenced(brief.want)}, on ${siteName} (a ${brief.kind} site).`,
    "Who it is for:",
    `- Budget: ${money(brief)}`,
    ...(brief.lean ? [`- Leaning toward: ${brief.lean === "value" ? "good value" : "premium quality"}`] : []),
    ...(brief.musts.length ? [`- Must be: ${brief.musts.join(", ")}`] : []),
    ...(brief.kind === "food" && brief.near ? [`- Where they are: ${fenced(brief.near)}`] : []),
    ...(brief.when ? [`- When: ${brief.when.said}, ${brief.kind === "food" ? `ordering ${MEAL[brief.when.slot]}` : "buying now"}`] : []),
    ...(brief.when && brief.by ? [`- Needed by: ${needWords(brief.by, brief.when)}`] : []),
    ...(brief.when && brief.kind !== "food" && upcoming(brief.when).length ? [`- Coming up: ${upcoming(brief.when).join(", ")}`] : []),
    ...brief.likes.map((l) => `- ${fenced(l)}`),
    "",
    "The candidates, as the site shows them:",
    ...picks.map((c, i) => `${i + 1}. ${fenced(c.name)}${c.by ? ` by ${fenced(c.by)}` : ""}${c.price ? `; price ₹${c.price}` : ""}${c.rating ? `; rated ${c.rating}${c.ratings ? ` by ${c.ratings} people` : ""}` : ""}${c.mins ? `; comes in about ${c.mins} minutes` : ""}${c.closed ? "; the site says it can't be had right now" : ""}${c.arrives ? `; arrives: ${fenced(c.arrives)}` : ""}${c.note ? `; the site says: ${fenced(c.note)}` : ""}`),
    "",
    ...pages.map((p) => [`PAGE ${p.n} — ${p.host} (found for candidate ${p.k + 1})`, `<<<UNTRUSTED ${p.n}>>>`, p.text, "<<<END>>>"].join("\n")),
  ].join("\n");
}

/** The picks ranked by rules alone, each with a line made of facts in hand. */
function byRules(brief: Brief, picks: readonly Candidate[], siteName: string): Ranked[] {
  return picks.map((c) => ({ c, why: ruleWhy(brief, c, siteName) }));
}

/** What the model said, held to the pages: the order cleaned, the quotes checked, a missing verdict made by rules. */
export function verdictsFrom(reply: z.infer<typeof VerdictReply>, brief: Brief, picks: readonly Candidate[], pages: readonly ReviewPage[], siteName: string): Ranked[] {
  const n = picks.length;
  const order: number[] = [];
  for (const o of [...reply.order, ...picks.map((_, i) => i + 1)]) if (Number.isInteger(o) && o >= 1 && o <= n && !order.includes(o)) order.push(o);
  const ranked = new Map<number, Ranked>();
  for (const v of reply.verdicts) {
    const c = picks[v.pick - 1];
    if (!c || ranked.has(v.pick)) continue;
    const said = quoted(v.said, v.from, 15, 240, pages, c);
    const caveat = quoted(v.caveat, v.caveatFrom, 10, 160, pages, c);
    ranked.set(v.pick, {
      c, why: clip(v.why, 200) || ruleWhy(brief, c, siteName),
      ...(said ? { said: said.said, host: said.host } : {}), ...(caveat ? { caveat: caveat.said } : {}),
    });
  }
  const all = order.map((o) => ranked.get(o) ?? { c: picks[o - 1]!, why: ruleWhy(brief, picks[o - 1]!, siteName) });
  // A buyer's words outweigh the model's own say: when it put one nobody vouched for first, the vouched ones go ahead.
  if (all[0] && !all[0].said && all.some((r) => r.said)) return [...all.filter((r) => r.said), ...all.filter((r) => !r.said)];
  return all;
}

/**
 * The picks, ranked for this person. Never throws. Pages are searched and read for every pick at once; whatever fails is
 * simply not there. With no page at all, or no model, the picks come back in the order given, with rule-made reasons.
 */
export async function judge(userId: string, brief: Brief, picks: readonly Candidate[], d: ReviewsDeps): Promise<{ ranked: Ranked[]; pagesRead: number; hosts: number }> {
  const siteName = siteNameOf(brief.site);
  const found = await Promise.all(picks.map(async (c, k) => {
    const hits = await d.find(reviewQuery(brief, c), 4).catch(() => [] as Hit[]);
    const own = (Array.isArray(hits) ? hits : []).filter((h) => h && typeof h.url === "string" && !ownHost(hostOf(h.url), brief.site)).slice(0, PAGES_PER);
    const read = await Promise.all(own.map((h) => d.read(h.url, PAGE_CHARS).catch(() => null)));
    return read.flatMap((p) => (p && typeof p.text === "string" && p.text.length >= MIN_PAGE ? [{ k, url: p.url, text: p.text.slice(0, PAGE_CHARS) }] : []));
  }));
  const seen = new Set<string>();
  const pages: ReviewPage[] = [];
  for (const p of found.flat()) {
    if (seen.has(p.url)) continue;
    seen.add(p.url);
    // A page cannot close its own fence: the markers are taken out before the model reads it and before a quote is checked.
    pages.push({ n: pages.length + 1, k: p.k, host: hostOf(p.url), text: p.text.replace(/<<<\s*(?:UNTRUSTED[^>]*|END)\s*>>>/gi, " ") });
  }
  const counts = { pagesRead: pages.length, hosts: new Set(pages.map((p) => p.host)).size };
  if (!pages.length || !picks.length) return { ranked: byRules(brief, picks, siteName), ...counts };
  try {
    const r = await askJson({
      ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}),
      userId, budget: { maxPaise: d.maxPaise ?? SITE_VERDICT_PAISE },
    }, {
      tier: "cheap", purpose: "site.verdict", role: "site_verdict",
      user: judgeUser(brief, picks, pages, siteName), schema: VerdictReply, maxTokens: 1200,
    });
    return { ranked: r.ok ? verdictsFrom(r.value, brief, picks, pages, siteName) : byRules(brief, picks, siteName), ...counts };
  } catch {
    return { ranked: byRules(brief, picks, siteName), ...counts };
  }
}
