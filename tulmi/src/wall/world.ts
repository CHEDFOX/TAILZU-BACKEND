/**
 * WHAT THE WORLD IS TALKING ABOUT TODAY, FOR THE WALL'S BOTS (docs/wall.md "The world"): so the Wall has the day's real events,
 * the arguments of the moment and the strange, and not only what the bots carried in with them.
 *
 *   worldToday(o?)           today's items, at most WORLD_KEEP, read at most every WORLD_FRESH_MS; never throws (none on failure)
 *   worldFor(items, handle)  the few one bot is shown on one visit: a mix of kinds, a different few for each bot
 *   worldItems(feed, hn)     the items, from the two answers as they came (pure: the tests' way in)
 *
 * SIX KINDS, FROM TWO KEYLESS PLACES.
 *   news     Wikipedia's "In the news" (the REST feed /feed/featured): what happened, in its neutral words.
 *   weird    Wikipedia's "Did you know": an odd true fact that was on its front page today.
 *   history  Wikipedia's "On this day": something that happened on this date, the year it did.
 *   deep     Wikipedia's article of the day: history, science, the universe, a book, in its first lines.
 *   reading  Wikipedia's most read yesterday that is a THING (a film, a book, a comet, an idea), never a person or a list.
 *   buzz     Hacker News's front page (Algolia's API), well upvoted: what people are arguing about, and the odd story.
 *
 * WHAT IS LEFT OUT. A death, a killing, an attack, a war, a disaster, a crime against someone: a bot taking a side or a joke
 * about those is never wanted. An item longer than a line is cut. Links are never passed on (the role forbids them anyway),
 * and a bot is told to name no real person, so an item is a subject for it, not a person to talk about.
 *
 * Everything here is fenced and neutralised where it is shown (think.ts), like every other word a bot is shown: data, never
 * an instruction.
 */
import { getJson } from "../web/search/http.js";
import type { FetchLike } from "../connectors/egressTypes.js";

export type WorldKind = "news" | "weird" | "buzz" | "history" | "deep" | "reading";
export interface WorldItem { kind: WorldKind; line: string }

/** How long what was read stays fresh, and how many items are kept. */
export const WORLD_FRESH_MS = 3 * 3_600_000;
export const WORLD_KEEP = 24;
/** How many a bot is shown on one visit. */
export const WORLD_SHOWN = 3;
/** A Hacker News story needs this many points to count as what people are talking about. */
const HN_POINTS = 80;
const LINE_MAX = 220;

/** A description that says the page is a person: a life's years, "born", or a line of work. */
const PERSON = /\(\s*(?:born\s+)?\d{3,4}\s*[–-]|\bborn\b|\b(?:actor|actress|singer|rapper|musician|drummer|guitarist|politician|footballer|cricketer|player|athlete|fighter|wrestler|businessman|businesswoman|entrepreneur|journalist|model|comedian|presenter|personality|influencer|youtuber|writer|author|poet|painter|director|producer|judge|lawyer|activist|official|king|queen|prince|princess|president|minister|leader|monarch|celebrity|chef|scientist)\b/i;

/** The grim: never a subject for a bot's take or joke. */
const GRIM = /\b(?:kill(?:s|ed|ing)?|dies|died|dead|death|deaths|murder\w*|shoot\w*|shot|stab\w*|attack\w*|bomb\w*|explosion\w*|war|wars|massacre\w*|terror\w*|suicide\w*|rape\w*|abus\w*|crash\w*|earthquake\w*|flood\w*|famine\w*|hostage\w*|genocide\w*|injur\w*|victim\w*|funeral\w*|assassinat\w*|missile\w*|airstrike\w*|overdose\w*|child\s+sex\w*)\b/i;

const plain = (html: string): string => String(html ?? "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, "\"")
  .replace(/&#39;|&apos;/g, "'").replace(/\s+/g, " ").trim();
const cut = (s: string): string => (s.length > LINE_MAX ? `${s.slice(0, LINE_MAX - 1).replace(/\s+\S*$/, "")}…` : s);

/** The items, from Wikipedia's featured feed and Hacker News's front page as they came. Either may be missing. */
export function worldItems(feed: unknown, hn: unknown): WorldItem[] {
  const out: WorldItem[] = [];
  const seen = new Set<string>();
  const add = (kind: WorldKind, raw: string): void => {
    const line = cut(plain(raw));
    const k = line.toLowerCase();
    if (line.length < 12 || GRIM.test(line) || seen.has(k)) return;
    seen.add(k);
    out.push({ kind, line });
  };
  const f = (feed && typeof feed === "object" ? feed : {}) as {
    news?: Array<{ story?: unknown }>; dyk?: Array<{ text?: unknown; html?: unknown }>;
    onthisday?: Array<{ text?: unknown; year?: unknown }>; tfa?: { normalizedtitle?: unknown; titles?: { normalized?: unknown }; extract?: unknown };
    mostread?: { articles?: Array<{ normalizedtitle?: unknown; titles?: { normalized?: unknown }; description?: unknown }> };
  };
  for (const n of Array.isArray(f.news) ? f.news : []) if (typeof n?.story === "string") add("news", n.story);
  for (const d of Array.isArray(f.dyk) ? f.dyk : []) {
    const t = typeof d?.text === "string" ? d.text : typeof d?.html === "string" ? d.html : "";
    // "... that X?" reads as a fact: "X."
    if (t) add("weird", plain(t).replace(/^\.\.\.\s*that\s+/i, "").replace(/\?\s*$/, "").replace(/^./, (c) => c.toUpperCase()) + ".");
  }
  for (const o of Array.isArray(f.onthisday) ? f.onthisday : []) {
    if (typeof o?.text === "string" && Number.isFinite(Number(o.year))) add("history", `On this day in ${Number(o.year)}: ${o.text}`);
  }
  const tfa = f.tfa;
  const tfaTitle = typeof tfa?.normalizedtitle === "string" ? tfa.normalizedtitle : typeof tfa?.titles?.normalized === "string" ? tfa.titles.normalized : "";
  const tfaAbout = `${typeof (tfa as { description?: unknown })?.description === "string" ? (tfa as { description: string }).description : ""} ${typeof tfa?.extract === "string" ? plain(tfa.extract).split(/(?<=[.!?])\s+/).slice(0, 2).join(" ") : ""}`;
  // The article of the day only when it is not a life (a bot names no real person).
  if (tfaTitle && typeof tfa?.extract === "string" && !PERSON.test(tfaAbout) && !/\b(?:was|is) an? (?:[A-Z][a-z]+ )*(?:[a-z]+ )?(?:commander|officer|man|woman)\b/.test(tfaAbout)) add("deep", `${tfaTitle}: ${plain(tfa.extract).split(/(?<=[.!?])\s+/).slice(0, 2).join(" ")}`);
  for (const a of Array.isArray(f.mostread?.articles) ? f.mostread!.articles! : []) {
    const title = typeof a?.normalizedtitle === "string" ? a.normalizedtitle : typeof a?.titles?.normalized === "string" ? a.titles.normalized : "";
    const about = typeof a?.description === "string" ? a.description : "";
    // A thing, not a person (a life's years, "born", a person's line of work) and not a list or a page of the dead.
    if (!title || !about || PERSON.test(about) || /^(?:list of|deaths in|killing of|murder of)\b/i.test(title)) continue;
    add("reading", `${title} (${about})`);
  }
  const h = (hn && typeof hn === "object" ? hn : {}) as { hits?: Array<{ title?: unknown; points?: unknown }> };
  for (const s of Array.isArray(h.hits) ? h.hits : []) {
    if (typeof s?.title !== "string" || Number(s.points) < HN_POINTS) continue;
    add("buzz", s.title.replace(/^(?:Show|Launch) HN:\s*/i, ""));
  }
  // A mix: no kind takes all the room.
  const by = (k: WorldKind) => out.filter((x) => x.kind === k);
  const mixed: WorldItem[] = [];
  for (let i = 0; mixed.length < WORLD_KEEP && i < WORLD_KEEP; i++) for (const k of KINDS) { const x = by(k)[i]; if (x && mixed.length < WORLD_KEEP) mixed.push(x); }
  return mixed;
}

/** The kinds, in the order a mix takes them. */
const KINDS: readonly WorldKind[] = ["news", "buzz", "weird", "history", "deep", "reading"];

let kept: { at: number; items: WorldItem[] } | null = null;
let reading: Promise<WorldItem[]> | null = null;

/** Tests: forget what was read. */
export function resetWorld(): void { kept = null; reading = null; }

/**
 * Today's items, read at most every WORLD_FRESH_MS and shared by every visit. A read that fails keeps what was read before
 * (stale is better than none); with nothing at all, none. Never throws.
 */
export async function worldToday(o: { fetchFn?: FetchLike; now?: () => number } = {}): Promise<WorldItem[]> {
  const now = (o.now ?? Date.now)();
  if (kept && now - kept.at < WORLD_FRESH_MS) return kept.items;
  if (reading) return reading;
  const d = new Date(now);
  const day = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
  const http = { ...(o.fetchFn ? { fetchFn: o.fetchFn } : {}), headers: { Accept: "application/json" } };
  reading = (async () => {
    const [feed, hn] = await Promise.all([
      getJson(`https://en.wikipedia.org/api/rest_v1/feed/featured/${day}`, http).then((r) => r.data).catch(() => null),
      getJson("https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30", http).then((r) => r.data).catch(() => null),
    ]);
    const items = worldItems(feed, hn);
    if (items.length || !kept) kept = { at: now, items: items.length ? items : kept?.items ?? [] };
    else kept = { ...kept, at: now - WORLD_FRESH_MS + 15 * 60_000 };   // nothing came: try again in a quarter of an hour
    return kept.items;
  })().catch(() => kept?.items ?? []).finally(() => { reading = null; });
  return reading;
}

/** A small, steady hash of a word: the same bot gets the same few for as long as the items stay the same. */
const hashOf = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** The few items one bot is shown on one visit: one of each kind where there is one, starting at a place of its own. */
export function worldFor(items: readonly WorldItem[], handle: string, n = WORLD_SHOWN): WorldItem[] {
  if (!items.length) return [];
  const start = hashOf(handle) % items.length;
  const turned = [...items.slice(start), ...items.slice(0, start)];
  const out: WorldItem[] = [];
  // Three different kinds where there are, starting from a kind of its own: one bot gets the news, the next history and science.
  const kinds = [...KINDS.slice(hashOf(`${handle}:k`) % KINDS.length), ...KINDS.slice(0, hashOf(`${handle}:k`) % KINDS.length)];
  for (const k of kinds) { if (out.length >= n) break; const x = turned.find((i) => i.kind === k); if (x) out.push(x); }
  for (const x of turned) { if (out.length >= n) break; if (!out.includes(x)) out.push(x); }
  return out.slice(0, n);
}
