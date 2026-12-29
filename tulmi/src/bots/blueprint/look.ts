/**
 * LOOKING AT WHAT A JOB KEEPS AN EYE ON, AND SAYING WHAT IS NEW, WITHOUT ASKING A MODEL (docs/made-bots.md "Checks").
 *
 *   look(deps, userId, connections, before)   each of them read now, afresh, and held against what the last look saw: what is new,
 *                                             what is gone, whether it could be opened at all
 *
 *   a public page      read from the site itself, never from the page cache, with a browser when the page needs one. Tried twice before
 *                      it is called down: one slow answer is not a site that is down
 *   a signed-in site   its pages, opened as them, where the sign-in is held on the server (sites/open.ts). Where it is on their phone:
 *                      what the phone has read there, their orders and the pages watched
 *   an app             can't be read without the bot's own tools: `app`, always worth asking the bot about
 *
 * THE LINES ARE COMPARED, NOT THE PAGE. A page is its lines; a line that was not there before is new. A clock, a "3 minutes ago" or
 * lines in another order are not news. What a signed-in page said is compared by fingerprints only: the page itself is kept nowhere,
 * and of its words only what the bot found worth telling its owner is written down (looks.ts finds). A public page's lines are kept as they are, so "was ₹499" can be said when it is ₹399.
 */
import { createHash } from "node:crypto";
import { getRenderer } from "../../web/browser/index.js";
import { WebError } from "../../web/error.js";
import { readPage } from "../../web/reader.js";
import type { BotSites } from "../ports.js";
import { sourceOf, type Connection } from "./types.js";
import { keepable, type Seen } from "./looks.js";

export type LookStatus = "first" | "new" | "same" | "down" | "back" | "app";

export interface Looked {
  source: string;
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
  read?: (url: string) => Promise<{ title: string; text: string }>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const LINES_MAX = 500;
const LINE_CHARS = 160;
const TEXT_CHARS = 20_000;
const AGAIN_MS = 5_000;
const ORDERS_READ = 15;

const digest = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 12);

/** A line without what changes by itself: the time it is, how long ago something was. */
const settled = (s: string): string => s.replace(/\s+/g, " ").trim()
  .replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\b\.?)?/gi, "~")
  .replace(/\b(?:\d+|an?|a few)\s?(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|months?|years?)\s+ago\b/gi, "~ ago")
  .replace(/\bjust now\b/gi, "~ ago");

/** A page as the lines it is held by: each once, in the order they stand. A long one keeps its start and a mark of the whole. */
export function linesOf(text: string, hidden = false): Array<{ said: string; kept: string }> {
  const out = new Map<string, string>();
  for (const raw of text.split("\n")) {
    const said = raw.replace(/\s+/g, " ").trim(), line = settled(raw);
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    const kept = hidden ? `#${digest(line)}` : line.length <= LINE_CHARS ? keepable(line, LINE_CHARS) : `${keepable(line, LINE_CHARS - 13)}#${digest(line)}`;
    if (!out.has(kept)) out.set(kept, said);
    if (out.size >= LINES_MAX) break;
  }
  return [...out].map(([kept, said]) => ({ said, kept }));
}

type Read = { text: string } | { down: string } | { waits: string };

async function readPublic(d: LookDeps, url: string): Promise<Read> {
  const read = d.read ?? (async (u: string) => { const render = getRenderer(); return readPage(u, { cache: null, maxChars: TEXT_CHARS, ...(render ? { render } : {}) }); });
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms).unref?.(); }));
  let why = "";
  for (let i = 0; i < 2; i++) {
    if (i) await sleep(AGAIN_MS);
    try {
      const p = await read(url);
      return p.text.trim() ? { text: `${p.title}\n${p.text}` } : { down: "There was nothing on it to read." };
    } catch (err) { why = err instanceof WebError ? (err.code === "bad_url" ? "The site didn't answer." : err.message) : "It couldn't be opened."; }
  }
  return { down: why };
}

/** What a signed-in site says: its pages where the server may open them, else what their phone read. */
async function readSite(d: LookDeps, userId: string, c: Extract<Connection, { kind: "site" }>): Promise<Read> {
  const sites = d.sites?.() ?? null;
  if (!sites) return { waits: "Signed-in sites can't be read here." };
  const texts: string[] = [];
  const pages: Array<string | undefined> = c.pages?.length ? c.pages : [undefined];
  let kind: string = "phone";
  for (const url of sites.open ? pages : []) {
    const p = await sites.open!(userId, c.site, url).catch(() => ({ kind: "failed" as const }));
    kind = p.kind;
    if (p.kind === "page") texts.push(`${p.title}\n${p.text.slice(0, Math.floor(TEXT_CHARS / pages.length))}`);
    else if (p.kind === "phone" || p.kind === "signed_out") break;
  }
  if (texts.length) return { text: texts.join("\n") };
  if (kind === "signed_out") return { down: "It asks to be signed in to again." };
  if (kind !== "phone") return { down: "It couldn't be opened." };
  const [orders, snap] = await Promise.all([
    sites.orders ? sites.orders(userId, { site: c.site, limit: ORDERS_READ }).catch(() => []) : Promise.resolve([]),
    sites.snapshot(userId).catch(() => null),
  ]);
  if (snap && snap.logins.find((l) => l.site === c.site)?.needsSignIn) return { down: "It asks to be signed in to again." };
  const cards = (snap?.watches ?? []).filter((w) => w.site === c.site && w.card).map((w) => `${w.label}: ${[w.card!.title, w.card!.line, w.card!.detail].filter(Boolean).join(". ")}`);
  const text = [...orders.flatMap((o) => o.lines), ...cards].join("\n");
  return text ? { text } : { waits: "It is signed in on their phone only, and the phone has read nothing there yet. It reads when the app is open." };
}

export async function look(d: LookDeps, userId: string, connections: readonly Connection[], before: readonly Seen[]): Promise<Looked[]> {
  const now = d.now ?? Date.now;
  return Promise.all(connections.map(async (c): Promise<Looked> => {
    const source = sourceOf(c), hidden = c.kind === "site";
    const none = { source, private: hidden, added: [], gone: [], text: "", down: "" };
    if (c.kind === "app") return { ...none, status: "app" };
    const had = before.find((s) => s.source === source);
    const r = c.kind === "page" ? await readPublic(d, c.url) : await readSite(d, userId, c);
    const at = now();
    // Nothing to read yet is no news and no trouble: the next look is the first.
    if ("waits" in r) return { ...none, status: "same", down: r.waits, ...(had ? { seen: { ...had, at } } : {}) };
    if ("down" in r) return { ...none, status: had?.down ? "same" : "down", down: r.down, seen: { source, lines: had?.lines ?? [], down: r.down, at } };
    const lines = linesOf(r.text, hidden);
    // Which of its pages these lines are from stands first: with others to look at, there is nothing to compare them with.
    const pages = c.kind === "site" && c.pages?.length ? [`@${digest(c.pages.join(" "))}`] : [];
    const seen: Seen = { source, lines: [...pages, ...lines.map((l) => l.kept)], down: "", at };
    if (!had || !had.lines.length || (hidden && (had.lines.find((l) => l.startsWith("@")) ?? "") !== (pages[0] ?? ""))) return { ...none, status: had?.down ? "back" : "first", text: r.text, seen };
    const was = new Set(had.lines), is = new Set(seen.lines);
    const added = lines.filter((l) => !was.has(l.kept)).map((l) => l.said);
    const gone = had.lines.filter((l) => !is.has(l) && !l.startsWith("#")).map((l) => l.replace(/#[0-9a-f]{12}$/, "…"));
    const moved = added.length > 0 || had.lines.some((l) => !is.has(l));
    return { ...none, status: had.down ? "back" : moved ? "new" : "same", added, gone, text: r.text, seen };
  }));
}
