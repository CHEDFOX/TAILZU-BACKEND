/**
 * WHAT A SITE OFFERS FOR WHAT THEY ASKED, COPIED OFF ITS OWN SEARCH PAGE AND HELD TO IT (docs/site-research.md).
 *
 *   readCandidates(userId, brief, page, deps)   a small model copies the results out of the page the phone read; never throws
 *   candidatesFrom(reply, page, site)           what the model said, held to the page: a name, a price or a rating the page
 *                                               does not show is dropped, and an address comes from the links, never the model
 *
 * THE SAME RULES AS THE ORDERS READ (history/orders.ts). The page is data, fenced before the model sees it. The model is
 * shown the links as a numbered list of their words and no address; it says which number, and code picks the address and
 * checks it is https on the site. A price it worked out, a rating it rounded and a brand it guessed are all gone, because
 * each must be written on the page. What it cannot be trusted with is exactly what a shopper would be shown as fact.
 *
 * CLOSED IS READ OFF THE PAGE BY CODE (shutOn): a place the site shows as closed or opening later at three in the morning is no
 * answer to "is anything taking orders?". Nothing here says a place is open, because a page that is silent has not said so.
 */
import { z } from "zod";
import { askJson } from "../../code/work/model.js";
import { fenced } from "../../agent/prompt.js";
import { KINDS } from "../history/kinds.js";
import { LINKS_END, LINKS_START, type PageLink } from "../history/orders.js";
import { imageFor, safeImage, splitImages, type PageImage } from "../history/pictures.js";
import type { Shut } from "../history/types.js";
import type { Brief, Candidate } from "./types.js";

/** What one read may cost: a tiny model on a long page. The ceiling, not a budget anybody thinks about. */
export const SITE_CANDIDATES_PAISE = 60;

const PAGE_CHARS = 14_000;
const CANDIDATES_MAX = 12, LINKS_SHOWN = 60, NAME_MAX = 160, NOTE_MAX = 60;

const figure = z.union([z.number(), z.string()]).nullish();

export const CandidatesReply = z.object({
  candidates: z.array(z.object({
    name: z.string(),
    by: z.string().nullish(),
    price: figure,
    rating: figure,
    ratings: figure,
    link: figure,
    note: z.string().nullish(),
  })),
}).strict();

export interface CandidatesDeps {
  call?: Parameters<typeof askJson>[0]["call"];
  gateway?: Parameters<typeof askJson>[0]["gateway"];
  maxPaise?: number;
}

/** A page read, taken apart: the words, and the links and pictures the phone wrote above them. */
export interface SearchPage { text: string; links: PageLink[]; images: PageImage[] }

const flat = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();
const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

/** "1,299", "₹ 1299.50", "12.3k", 4.4 → the number, or nothing. */
export function figureOf(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string") return undefined;
  const m = /(\d[\d,]*(?:\.\d+)?)\s*(k)?/i.exec(v.replace(/₹/g, ""));
  if (!m) return undefined;
  const n = Number(m[1]!.replace(/,/g, ""));
  return Number.isFinite(n) ? (m[2] ? n * 1000 : n) : undefined;
}

/** The links block the phone's search read wrote, taken off the words: the model is never shown an address. */
export function splitSearch(raw: string, site: string): SearchPage {
  const a = raw.indexOf(LINKS_START), b = raw.indexOf(LINKS_END);
  const links: PageLink[] = [];
  let words = raw;
  if (a >= 0 && b > a) {
    for (const line of raw.slice(a + LINKS_START.length, b).split("\n")) {
      const [label, url] = line.split("\t");
      const l = clip(label, 160), u = clip(url, 600);
      if (l && /^https:\/\//.test(u)) links.push({ label: l, url: u });
      if (links.length >= LINKS_SHOWN) break;
    }
    words = (raw.slice(0, a) + raw.slice(b + LINKS_END.length)).trim();
  }
  const { text, images } = splitImages(words, site);
  return { text, links, images };
}

/** Whether a figure is written on the page, however its thousands are separated. */
function written(page: string, n: number): boolean {
  const digits = page.replace(/(\d),(?=\d)/g, "$1");
  return new RegExp(`(?<!\\d)${String(n).replace(".", "\\.")}(?!\\d)`).test(digits);
}

/**
 * Whether a count of ratings is written on the page: in full ("9,120"), or the short way a shop writes a big one ("9.1K",
 * "1.2 lakh", "2M"), which the full figure has to round to.
 */
function counted(page: string, n: number): boolean {
  if (written(page, n)) return true;
  const digits = page.replace(/(\d),(?=\d)/g, "$1").toLowerCase();
  for (const m of digits.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,2})?)\s?(k|m|lakh|lac|l|cr|crore)\b/g)) {
    const unit = m[2] === "k" ? 1_000 : m[2] === "m" ? 1_000_000 : m[2] === "cr" || m[2] === "crore" ? 10_000_000 : 100_000;
    const shown = Number(m[1]) * unit;
    // "9.1K" stands for anything from 9,050 to 9,199: the figure the page rounds to this.
    const step = unit / (m[1]!.includes(".") ? 10 ** (m[1]!.split(".")[1]!.length) : 1);
    if (Math.abs(n - shown) < step) return true;
  }
  return false;
}

function onSite(url: string, site: string): string | undefined {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password || !(h === site || h.endsWith(`.${site}`))) return undefined;
    u.hash = "";
    return u.href.length <= 600 ? u.href : undefined;
  } catch { return undefined; }
}

/** How a page says a place is not taking orders now, and how it says a thing is gone. The first two are of the place, so of all it sells. */
const CLOSED = /\b(?:closed\b|opens\s+(?:at|tomorrow|next|in\s+\d))/i;
const REFUSES = /\b(?:not\s+(?:accepting|taking|delivering)|unserviceable)\b/i;
const GONE = /\b(?:sold\s+out|out\s+of\s+stock)\b/i;
const UNAVAILABLE = /\b(?:currently|temporarily)\s+unavailable\b/i;
/** The most of the page one result's own words are looked for in. */
const CARD_CHARS = 240;

/**
 * WHICH RESULTS THE PAGE ITSELF SAYS ARE CLOSED OR GONE. Each result is a stretch of the page: from its seller's name when that
 * comes just before it, else from its own, up to where the next result starts. The mark has to be inside that stretch (or in the
 * note the model copied for it), so one closed place never closes its neighbour; and a closed place closes every dish of its own, since
 * the page says it once, over all of them. A name is never read as a mark ("Closed Loop Coffee").
 */
function shutOn(page: string, list: readonly Candidate[], kind: Brief["kind"]): Map<Candidate, Shut> {
  const says = (c: Candidate, words: string): Shut | undefined => {
    let w = words;
    for (const n of [c.by, c.name]) if (n) w = w.split(flat(n)).join(" ");
    if (kind === "food" && CLOSED.test(w)) return "closed";
    return GONE.test(w) ? "sold out" : UNAVAILABLE.test(w) || (kind === "food" && REFUSES.test(w)) ? "not available" : undefined;
  };
  const ofPlace = (words: string): boolean => CLOSED.test(words) || REFUSES.test(words);
  const from = new Map<string, number>();
  const at = list.map((c) => {
    const n = flat(c.name), i = page.indexOf(n, from.get(n) ?? 0);
    if (i >= 0) from.set(n, i + n.length);
    return { c, i, end: i + n.length };
  }).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
  const starts = at.map((x, k) => {
    const by = x.c.by ? page.lastIndexOf(flat(x.c.by), x.i) : -1;
    return by >= (k ? at[k - 1]!.end : 0) && x.i - by <= CARD_CHARS ? by : x.i;
  });
  const shut = new Map<Candidate, Shut>(), places = new Map<string, Shut>();
  const mark = (c: Candidate, words: string): void => {
    const how = says(c, words);
    if (!how) return;
    shut.set(c, how);
    if (kind === "food" && c.by && how !== "sold out" && ofPlace(words.split(flat(c.by)).join(" "))) places.set(flat(c.by), how);
  };
  for (const c of list) if (c.note) mark(c, flat(c.note));
  at.forEach((x, k) => mark(x.c, page.slice(starts[k], Math.min(starts[k + 1] ?? page.length, x.end + CARD_CHARS))));
  for (const c of list) { const how = c.by ? places.get(flat(c.by)) : undefined; if (how) shut.set(c, how); }
  return shut;
}

/** What the model said, held to the page. A result whose name is not on it is dropped; a field it cannot show is dropped. */
export function candidatesFrom(reply: z.infer<typeof CandidatesReply>, page: SearchPage, site: string, kind: Brief["kind"] = "food"): Candidate[] {
  const words = flat(page.text);
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const r of reply.candidates) {
    const name = clip(r.name, NAME_MAX + 1);
    if (!name || name.length > NAME_MAX || !words.includes(flat(name))) continue;
    const by = clip(r.by, 80);
    const keep = by && words.includes(flat(by)) ? by : "";
    const key = `${flat(name)}|${flat(keep)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const p = figureOf(r.price), g = figureOf(r.rating), n = figureOf(r.ratings);
    const price = p !== undefined && p > 0 && p < 10_000_000 && written(page.text, p) ? p : undefined;
    const rating = g !== undefined && g > 0 && g <= 5 && written(page.text, g) ? g : undefined;
    const ratings = n !== undefined && n >= 1 && n < 100_000_000 && counted(page.text, Math.round(n)) ? Math.round(n) : undefined;
    const no = figureOf(r.link);
    const link = no !== undefined && Number.isInteger(no) ? page.links[no - 1] : undefined;
    const url = link ? onSite(link.url, site) : undefined;
    const image = safeImage(imageFor(name, page.images), site);
    const said = clip(r.note, NOTE_MAX);
    const note = said && words.includes(flat(said)) ? said : "";
    out.push({
      name,
      ...(keep ? { by: keep } : {}), ...(price ? { price } : {}), ...(rating ? { rating } : {}),
      ...(ratings ? { ratings } : {}), ...(url ? { url } : {}), ...(image ? { image } : {}), ...(note ? { note } : {}),
    });
    if (out.length >= CANDIDATES_MAX) break;
  }
  const shut = shutOn(words, out, kind);
  return out.map((c) => { const how = shut.get(c); return how ? { ...c, closed: how } : c; });
}

/** What the model is told: what was searched for, the links as words, the page, fenced. */
export function candidatesUser(brief: Brief, page: SearchPage): string {
  const k = KINDS[brief.kind];
  return [
    `Searched for: ${fenced(brief.want)}. This is a ${brief.kind} site: ${k.item}s from a ${k.place}.`,
    `Where the page marks a result ${brief.kind === "food" ? "closed or opening later" : "sold out"}, its note is those words.`,
    "LINKS:",
    ...page.links.map((l, i) => `${i + 1}. ${fenced(l.label).slice(0, 100)}`),
    "<page>",
    fenced(page.text.slice(0, PAGE_CHARS)),
    "</page>",
  ].join("\n");
}

/** The results on a search page the phone read. Never throws: nothing usable is an empty list. */
export async function readCandidates(userId: string, brief: Brief, page: { text: string }, d: CandidatesDeps = {}): Promise<Candidate[]> {
  const read = splitSearch(page.text, brief.site);
  if (read.text.length < 20) return [];
  try {
    const r = await askJson({
      ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}),
      userId, budget: { maxPaise: d.maxPaise ?? SITE_CANDIDATES_PAISE },
    }, {
      tier: "tiny", purpose: "site.candidates", role: "site_candidates",
      user: candidatesUser(brief, read), schema: CandidatesReply, maxTokens: 1800,
    });
    return r.ok ? candidatesFrom(r.value, read, brief.site, brief.kind) : [];
  } catch {
    return [];
  }
}
