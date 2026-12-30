/**
 * LOOKING AT WHAT A JOB KEEPS AN EYE ON, AND SAYING WHAT IS NEW, WITHOUT ASKING A MODEL (docs/made-bots.md "Checks").
 *
 *   look(deps, userId, connections, before, job)   each of them read now, afresh, and held against what the last look saw: what is new,
 *                                                  what is gone, whether it could be opened at all
 *
 *   a public page      read from the site itself, never from the page cache, with a browser when the page needs one. Tried twice before
 *                      it is called down: one slow answer is not a site that is down
 *   a public site      its front page, and the pages of it this job needs, found by X0 among the site's own links (pages.ts). Each is a page
 *                      of its own from there on. A site that is down is one thing that is down: its other pages wait until it opens
 *   a signed-in site   opened as them with the sign-in kept for their account (sites/open.ts): their orders or its front page, and the pages
 *                      this job needs. A site that lets no server in: what their own devices have read there, their orders and the pages watched
 *   an app             can't be read without the bot's own tools: `app`, always worth asking the bot about
 *
 * THE LINES ARE COMPARED, NOT THE PAGE. A page is its lines; a line that was not there before is new. A clock, a "3 minutes ago" or
 * lines in another order are not news, nor is a page looked at for the first time beside others already known. What a signed-in page said is compared by fingerprints only: the page itself is kept nowhere,
 * and of its words only what the bot found worth telling its owner is written down (looks.ts finds). A public page's lines are kept as they are, so "was ₹499" can be said when it is ₹399.
 */
import { createHash } from "node:crypto";
import { getRenderer } from "../../web/browser/index.js";
import { WebError } from "../../web/error.js";
import { readPage } from "../../web/reader.js";
import type { BotSites } from "../ports.js";
import { sourceOf, type Connection } from "./types.js";
import { keepable, type Seen } from "./looks.js";
import { PAGES_MOST, PICK_KEPT_MS, wholeSite, type Picked, type PickPages, type Way } from "./pages.js";

export type LookStatus = "first" | "new" | "same" | "down" | "back" | "app";

export interface Looked {
  source: string;
  /** A page X0 found on this site, which is what the job names. */
  of?: string;
  status: LookStatus;
  /** Read as them, behind a sign-in. */
  private: boolean;
  /** The lines that were not there at the last look, and the ones gone since (a public page's only). */
  added: string[];
  gone: string[];
  /** What it says now, as it was read. */
  text: string;
  /** Why it could not be read, or "". */
  down: string;
  /** What to keep for the next look. Absent for an app. */
  seen?: Seen;
}

export interface LookDeps {
  sites?: () => BotSites | null;
  /** A public page's words. The web reader by default. */
  read?: (url: string) => Promise<{ title: string; text: string; menu?: Array<{ text: string; url: string }> }>;
  /** The pages of a site a job needs (pages.ts pickPages). Absent: its front page alone. */
  pick?: PickPages;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const LINES_MAX = 500;
const LINE_CHARS = 160;
const TEXT_CHARS = 20_000;
const AGAIN_MS = 5_000;
const ORDERS_READ = 15;
/** Pages of one site read at once. */
const TOGETHER = 3;

/** A page as it is this moment, from the site itself. */
export async function readNow(url: string): Promise<{ title: string; text: string; menu?: Array<{ text: string; url: string }> }> {
  const render = getRenderer();
  return readPage(url, { cache: null, menu: true, maxChars: TEXT_CHARS, ...(render ? { render } : {}) });
}

const digest = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 12);

/** A line without what changes by itself: the time it is, how long ago something was. */
const settled = (s: string): string => s.replace(/\s+/g, " ").trim()
  .replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\b\.?)?/gi, "~")
  .replace(/\b(?:\d+|an?|a few)\s?(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|months?|years?)\s+ago\b/gi, "~ ago")
  .replace(/\bjust now\b/gi, "~ ago");

/** A page as the lines it is held by: each once, in the order they stand. A long one keeps its start and a mark of the whole. */
export function linesOf(text: string, hidden = false, most = LINES_MAX): Array<{ said: string; kept: string }> {
  const out = new Map<string, string>();
  for (const raw of text.split("\n")) {
    const said = raw.replace(/\s+/g, " ").trim(), line = settled(raw);
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    const kept = hidden ? `#${digest(line)}` : line.length <= LINE_CHARS ? keepable(line, LINE_CHARS) : `${keepable(line, LINE_CHARS - 13)}#${digest(line)}`;
    if (!out.has(kept)) out.set(kept, said);
    if (out.size >= most) break;
  }
  return [...out].map(([kept, said]) => ({ said, kept }));
}

/** One page as it was read. `at`: its address, or "" for a page that is the whole of what is looked at. */
interface Part { at: string; text: string }
type Read = { parts: Part[]; ways: Way[] } | { down: string } | { waits: string };
export interface LookJob { name: string; task: string }

async function readPublic(d: LookDeps, url: string): Promise<{ parts: Part[]; ways: Way[] } | { down: string }> {
  const read = d.read ?? readNow;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms).unref?.(); }));
  let why = "";
  for (let i = 0; i < 2; i++) {
    if (i) await sleep(AGAIN_MS);
    try {
      const p = await read(url);
      return p.text.trim() ? { parts: [{ at: "", text: `${p.title}\n${p.text}` }], ways: (p.menu ?? []).map((l) => ({ label: l.text, url: l.url })) } : { down: "There was nothing on it to read." };
    } catch (err) { why = err instanceof WebError ? (err.code === "bad_url" ? "The site didn't answer." : err.message) : "It couldn't be opened."; }
  }
  return { down: why };
}

/** The pages of a site this job needs: the ones picked before, while they still hold (pages.ts), else picked now. */
async function pagesOf(d: LookDeps, userId: string, had: Picked | undefined, o: { job: LookJob; site: string; ways: readonly Way[]; most: number }, now: number): Promise<Picked | undefined> {
  const why = digest(o.job.task);
  if (!d.pick || (had && had.for === why && now - had.at < PICK_KEPT_MS)) return had;
  const urls = await d.pick(userId, { job: o.job, site: o.site, links: o.ways, most: o.most }).catch(() => null);
  return urls ? { urls, at: now, for: why } : had;
}

/** What a signed-in site says: its pages, opened as them, else what their devices read. `gap`: pages that did not open this time. */
async function readSite(d: LookDeps, userId: string, c: Extract<Connection, { kind: "site" }>, had: Seen | undefined, job: LookJob, now: number): Promise<(Read & { picked?: Picked; gap?: string[] })> {
  const sites = d.sites?.() ?? null;
  if (!sites) return { waits: "Signed-in sites can't be read here." };
  const open = async (url?: string) => (sites.open ? sites.open(userId, c.site, url).catch(() => ({ kind: "failed" as const })) : { kind: "phone" as const });
  const parts: Part[] = [], gap: string[] = [];
  const own = c.pages ?? [], first = await open();
  if (first.kind === "page") {
    // Then the pages the bot was told to keep; where there are none, the ones this job needs, among the links they see there.
    const picked = own.length ? undefined : await pagesOf(d, userId, had?.pages, { job, site: `https://${c.site}/`, ways: first.links, most: PAGES_MOST.signedIn }, now);
    const more = (own.length ? own : picked?.urls ?? []).filter((u) => u !== first.url);
    parts.push({ at: "", text: `${first.title}\n${first.text}` });
    for (const url of more) {
      const p = await open(url);
      if (p.kind === "page") parts.push({ at: url, text: `${p.title}\n${p.text}` }); else gap.push(url);
    }
    const each = Math.floor(TEXT_CHARS / parts.length);
    return { parts: parts.map((p) => ({ ...p, text: p.text.slice(0, each) })), ways: [], gap, ...(picked ? { picked } : {}) };
  }
  if (first.kind === "signed_out") return { down: "It asks to be signed in to again." };
  if (first.kind !== "phone") return { down: "It couldn't be opened." };
  const [orders, snap] = await Promise.all([
    sites.orders ? sites.orders(userId, { site: c.site, limit: ORDERS_READ }).catch(() => []) : Promise.resolve([]),
    sites.snapshot(userId).catch(() => null),
  ]);
  if (snap && snap.logins.find((l) => l.site === c.site)?.needsSignIn) return { down: "It asks to be signed in to again." };
  const cards = (snap?.watches ?? []).filter((w) => w.site === c.site && w.card).map((w) => `${w.label}: ${[w.card!.title, w.card!.line, w.card!.detail].filter(Boolean).join(". ")}`);
  const text = [...orders.flatMap((o) => o.lines), ...cards].join("\n");
  return text ? { parts: [{ at: "their devices", text }], ways: [] } : { waits: "It lets in only their own devices, and none has read it yet. It is read when X0 Bot is open on one of them." };
}

/** What stands before the lines of each page of a signed-in site, so each is held against itself. */
const markOf = (at: string): string => `@${digest(at)}`;

/** The lines a look kept, by the page they are from. A public page has one page and no marks. */
function sections(lines: readonly string[], hidden: boolean): Map<string, Set<string>> {
  if (!hidden) return new Map([["", new Set(lines)]]);
  const out = new Map<string, Set<string>>();
  let at = "";
  for (const l of lines) { if (l.startsWith("@")) { at = l; out.set(at, new Set()); } else out.get(at)?.add(l); }
  return out;
}

/** What was read now, against what the last look saw of it. */
function against(source: string, hidden: boolean, r: Read & { picked?: Picked; gap?: string[] }, had: Seen | undefined, at: number): Looked {
  const none: Looked = { source, status: "same", private: hidden, added: [], gone: [], text: "", down: "" };
  // Nothing to read yet is no news and no trouble: the next look is the first.
  if ("waits" in r) return { ...none, down: r.waits, ...(had ? { seen: { ...had, at } } : {}) };
  const pages = r.picked ?? had?.pages, keep = pages ? { pages } : {};
  if ("down" in r) return { ...none, status: had?.down ? "same" : "down", down: r.down, seen: { source, lines: had?.lines ?? [], down: r.down, at, ...keep } };
  const was = sections(had?.lines ?? [], hidden);
  const now = r.parts.map((p) => ({ mark: hidden ? markOf(p.at) : "", lines: linesOf(p.text, hidden, Math.floor(LINES_MAX / r.parts.length)) }));
  // A page that did not open this time keeps what was seen of it, so its news waits for the look that opens it.
  const missed = (r.gap ?? []).map(markOf).filter((m) => was.has(m));
  const seen: Seen = { source, lines: [...now.flatMap((p) => [...(p.mark ? [p.mark] : []), ...p.lines.map((l) => l.kept)]), ...missed.flatMap((m) => [m, ...was.get(m)!])], down: "", at, ...keep };
  const text = r.parts.map((p) => p.text).join("\n");
  if (!had || !had.lines.length) return { ...none, status: had?.down ? "back" : "first", text, seen };
  const known = now.filter((p) => was.has(p.mark));
  const added = known.flatMap((p) => p.lines.filter((l) => !was.get(p.mark)!.has(l.kept)).map((l) => l.said));
  const lost = known.flatMap((p) => { const is = new Set(p.lines.map((l) => l.kept)); return [...was.get(p.mark)!].filter((l) => !is.has(l)); });
  const gone = hidden ? [] : lost.map((l) => l.replace(/#[0-9a-f]{12}$/, "…"));
  return { ...none, status: had.down ? "back" : added.length || lost.length ? "new" : "same", added, gone, text, seen };
}

/** A public site as a whole: its front page, then the pages of it this job needs, each against itself. */
async function lookAround(d: LookDeps, userId: string, url: string, before: readonly Seen[], job: LookJob, named: ReadonlySet<string>): Promise<Looked[]> {
  const now = d.now ?? Date.now, seenOf = (u: string) => before.find((s) => s.source === u);
  const had = seenOf(url), r = await readPublic(d, url);
  if ("down" in r) return [against(url, false, r, had, now())];
  const picked = await pagesOf(d, userId, had?.pages, { job, site: url, ways: r.ways, most: PAGES_MOST.open }, now());
  const out = [against(url, false, { ...r, ...(picked ? { picked } : {}) }, had, now())];
  const more = (picked?.urls ?? []).filter((u) => !named.has(u));
  for (let i = 0; i < more.length; i += TOGETHER) {
    out.push(...await Promise.all(more.slice(i, i + TOGETHER).map(async (u) => {
      const p = against(u, false, await readPublic(d, u), seenOf(u), now());
      // Found on a site already known: what it says is where it starts from, not news.
      return { ...p, of: url, ...(p.status === "first" && had?.lines.length ? { status: "same" as const } : {}) };
    })));
  }
  return out;
}

export async function look(d: LookDeps, userId: string, connections: readonly Connection[], before: readonly Seen[], job: LookJob = { name: "", task: "" }): Promise<Looked[]> {
  const now = d.now ?? Date.now, named = new Set(connections.map(sourceOf));
  return (await Promise.all(connections.map(async (c): Promise<Looked[]> => {
    const source = sourceOf(c), had = before.find((s) => s.source === source);
    if (c.kind === "app") return [{ source, status: "app", private: false, added: [], gone: [], text: "", down: "" }];
    if (c.kind === "site") return [against(source, true, await readSite(d, userId, c, had, job, now()), had, now())];
    return wholeSite(c.url) ? lookAround(d, userId, c.url, before, job, named) : [against(source, false, await readPublic(d, c.url), had, now())];
  }))).flat();
}
