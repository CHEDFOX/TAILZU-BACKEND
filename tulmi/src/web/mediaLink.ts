/**
 * A LINK TO MEDIA: WHAT KIND OF THING AN ADDRESS IS, AND THE THING ITSELF.
 *
 * The page reader (reader.ts) reads text. A link to a video, a sound, a picture or a file is not text, and a video site's page is a
 * player with no words in it, so a bot handed such a link used to see nothing. This is the part of the answer that needs no model and
 * no file reader: what the address is, what its site says about it, and its bytes. media/fromLink.ts makes text of them.
 *
 *   fetchLink(url)       one GET: a page comes back as its HTML (cut at HTML_MAX), anything else as its bytes (held to a cap)
 *   (mediaTags.ts)       what the address is (platformOf, fileHint) and what a page says of the media on it (mediaIn): pure
 *   oembed(address)      a site's own card for a link (oembed.com): title, author, picture, sometimes its length and its words
 *   linkFacts(url)       all of that for one address, whatever could be had: never throws
 *
 * ONLY WHAT A SITE PUBLISHES. oEmbed and a page's own tags are what a site puts out for exactly this. Nothing here pretends to be
 * a site's own app, signs in, or takes a stream apart: a video that a site does not hand over as a file is not downloaded.
 *
 * Every request goes through the egress guard (web/safeFetch.ts), as the reader's do: https only, no private address, three
 * redirects, each checked. No cookie is sent. Nothing here logs an address.
 */
import { DEFAULT_WEB_BOT_UA, getConfig } from "../config.js";
import { EgressRefused, type FetchLike } from "../connectors/egressTypes.js";
import { WebError } from "./error.js";
import { pageTarget } from "./reader.js";
import { safeFetchWith } from "./safeFetch.js";

import { HTML_MAX, absolute, emptyFacts, mediaIn, platformOf, secondsOf, tidy, type LinkFacts, type Platform } from "./mediaTags.js";

export * from "./mediaTags.js";

/** The biggest file taken from a link: the media reader's own largest (media/types.ts CAP_MAX). */
export const LINK_FILE_MAX = 50 * 1024 * 1024;
const JSON_MAX = 300_000;
const FILE_TIMEOUT_MS = 90_000;
const PAGE_TIMEOUT_MS = 15_000;
/** Downloads at once, in the whole process: each may hold LINK_FILE_MAX in memory. */
const AT_ONCE = 3;

// ------------------------------------------------------------------ the fetch

let guardedFile: FetchLike | undefined;
let guardedPage: FetchLike | undefined;
const fileFetch = (): FetchLike => (guardedFile ??= safeFetchWith({ timeoutMs: FILE_TIMEOUT_MS, maxBytes: LINK_FILE_MAX }));
const pageFetch = (): FetchLike => (guardedPage ??= safeFetchWith({ timeoutMs: PAGE_TIMEOUT_MS, maxBytes: HTML_MAX * 4 }));

function botUa(): string {
  try { return getConfig().WEB_BOT_UA; } catch { return DEFAULT_WEB_BOT_UA; }
}

function failure(err: unknown): WebError {
  if (err instanceof WebError) return err;
  const refused = err instanceof EgressRefused ? err : (err as { cause?: unknown } | null)?.cause instanceof EgressRefused ? (err as { cause: EgressRefused }).cause : null;
  if (refused) return new WebError(refused.reason === "private_address" ? "blocked_address" : refused.reason === "too_large" ? "too_large" : "bad_url", refused.reason);
  const e = err as { name?: string; code?: string } | null;
  if (e?.name === "AbortError" || e?.name === "TimeoutError" || /TIMEOUT|TIMEDOUT/.test(e?.code ?? "")) return new WebError("timeout");
  return new WebError("bad_url", "unreachable");
}

let busy = 0;
const waiting: Array<() => void> = [];
async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  busy += 1;
  try { return await work(); } finally { busy -= 1; waiting.shift()?.(); }
}

/** The body, read as far as `max`. Over it: cut (a page), or too_large (a file). */
async function bodyOf(res: Response, max: number, cut: boolean): Promise<Buffer> {
  if (!cut && Number(res.headers.get("content-length")) > max) { await res.body?.cancel().catch(() => {}); throw new WebError("too_large"); }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.byteLength > max) {
      await reader.cancel().catch(() => {});
      if (!cut) throw new WebError("too_large");
      chunks.push(value.subarray(0, max - total));
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  return Buffer.concat(chunks);
}

const isHtml = (contentType: string): boolean => /^(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType.trim());

/** A file's name, from what the server calls it, else the end of its address. Never a path. */
function nameOf(res: Response, finalUrl: string): string {
  const cd = res.headers.get("content-disposition") ?? "";
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(cd)?.[1];
  let name = "";
  if (star) { try { name = decodeURIComponent(star); } catch { name = ""; } }
  name ||= /filename\s*=\s*"([^"]+)"/.exec(cd)?.[1] ?? /filename\s*=\s*([^;]+)/.exec(cd)?.[1] ?? "";
  if (!name) { try { name = decodeURIComponent(new URL(finalUrl).pathname.split("/").filter(Boolean).pop() ?? ""); } catch { name = ""; } }
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\u0000-\u001f\u007f/\\]+/g, " ").trim().slice(-120);
  return name || "file";
}

export type Fetched =
  | { is: "page"; html: string; finalUrl: string }
  | { is: "file"; data: Buffer; contentType: string; name: string; finalUrl: string };

export interface FetchOptions {
  /** In place of the guarded fetch. Tests only; the size limits still hold. */
  fetchFn?: FetchLike;
  signal?: AbortSignal;
  /** The most bytes of a file; LINK_FILE_MAX unless less. */
  maxBytes?: number;
}

/** One GET of an address: a page as its HTML, anything else as its bytes. Throws WebError; never says the address. */
export async function fetchLink(raw: string, o: FetchOptions = {}): Promise<Fetched> {
  const u = pageTarget(raw);
  const max = Math.min(o.maxBytes ?? LINK_FILE_MAX, LINK_FILE_MAX);
  return turn(async () => {
    try {
      const res = await (o.fetchFn ?? fileFetch())(u.href, {
        method: "GET", headers: { "User-Agent": botUa(), Accept: "*/*", "Accept-Language": "en;q=0.9, *;q=0.5" }, ...(o.signal ? { signal: o.signal } : {}),
      });
      let finalUrl = u.href;
      try { if (res.url) finalUrl = new URL(res.url).href; } catch { /* the address asked for */ }
      if (res.status < 200 || res.status >= 300) { await res.body?.cancel().catch(() => {}); throw new WebError(`http_${res.status}`); }
      const contentType = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (isHtml(contentType)) return { is: "page" as const, html: (await bodyOf(res, HTML_MAX, true)).toString("utf8"), finalUrl };
      return { is: "file" as const, data: await bodyOf(res, max, false), contentType, name: nameOf(res, finalUrl), finalUrl };
    } catch (err) {
      throw failure(err);
    }
  });
}

// ------------------------------------------------------------------ the site's own card

/** The words of an oEmbed card's `html` (a post's text is nowhere else): tags out, links kept as their words. */
function wordsOf(html: unknown): string {
  if (typeof html !== "string" || /<iframe\b/i.test(html)) return "";
  return tidy(html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<br\s*\/?>|<\/p\s*>/gi, "\n").replace(/<[^>]+>/g, " "), 4_000);
}

/** A site's oEmbed card for one thing, as facts; null when there is none to be had. Never throws. */
export async function oembed(address: string, o: FetchOptions = {}): Promise<Partial<LinkFacts> | null> {
  try {
    const u = pageTarget(address);
    const res = await (o.fetchFn ?? pageFetch())(u.href, { method: "GET", headers: { "User-Agent": botUa(), Accept: "application/json" }, ...(o.signal ? { signal: o.signal } : {}) });
    if (res.status < 200 || res.status >= 300) { await res.body?.cancel().catch(() => {}); return null; }
    const j = JSON.parse((await bodyOf(res, JSON_MAX, false)).toString("utf8")) as Record<string, unknown>;
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    const type = typeof j.type === "string" ? j.type.toLowerCase() : "";
    const seconds = secondsOf(j.duration);
    return {
      site: tidy(j.provider_name, 80), title: tidy(j.title, 300), author: tidy(j.author_name, 120),
      description: tidy(j.description, 4_000) || (type === "rich" ? wordsOf(j.html) : ""),
      image: absolute(typeof j.thumbnail_url === "string" ? j.thumbnail_url : undefined, u.href),
      published: tidy(j.upload_date, 40), ...(seconds ? { seconds } : {}), ...(type === "video" ? { kind: "video" as const } : {}),
    };
  } catch {
    return null;
  }
}

/** One set of facts from two: the first one's word where it has one. A longer description wins. */
function merge(a: LinkFacts, b: Partial<LinkFacts> | null): LinkFacts {
  if (!b) return a;
  const seconds = a.seconds ?? b.seconds;
  return {
    site: a.site || b.site || "", kind: a.kind || b.kind || "", title: a.title || b.title || "", author: a.author || b.author || "",
    description: (b.description ?? "").length > a.description.length ? b.description! : a.description,
    published: a.published || b.published || "", image: a.image || b.image || "", files: a.files.length ? a.files : b.files ?? [],
    transcript: a.transcript || b.transcript || "", oembed: a.oembed || b.oembed || "", ...(seconds ? { seconds } : {}),
  };
}

const WALL = /\/(?:login|signin|sign-in|accounts|consent|sorry|challenge|checkpoint)(?:\/|$)/i;

export interface Gathered {
  platform: Platform | null;
  facts: LinkFacts;
  /** The address turned out to be a file itself (a short link to one, a download): its bytes, already here. */
  file?: Extract<Fetched, { is: "file" }>;
}

/**
 * Everything a site publishes about one address: its card, and its page's own tags. Whatever could not be had is left empty, so this
 * only throws what fetchLink throws when there was nothing at all (no card, and no page).
 */
export async function linkFacts(raw: string, o: FetchOptions = {}): Promise<Gathered> {
  const platform = platformOf(raw);
  const address = platform?.url ?? raw;
  const [card, page] = await Promise.all([
    platform?.oembed ? oembed(platform.oembed, o) : Promise.resolve(null),
    fetchLink(address, o).then((got) => ({ got }), (err: unknown) => ({ err })),
  ]);
  if ("err" in page && !card) throw page.err;
  if ("got" in page && page.got.is === "file") return { platform, facts: merge(emptyFacts(), card), file: page.got };
  // A site that sent the reader to its sign-in, its consent page or its "are you a robot" says nothing about the thing asked for.
  const turnedAway = "got" in page && !!platform && WALL.test(new URL(page.got.finalUrl).pathname);
  let facts = "got" in page && page.got.is === "page" && !turnedAway ? mediaIn(page.got.html, page.got.finalUrl) : emptyFacts();
  // The card says it better than a page that turned a reader away, and a site we do not know may name its own.
  facts = card ? merge({ ...emptyFacts(), ...card, files: [], transcript: "", oembed: "" } as LinkFacts, facts) : facts;
  if (!card && facts.oembed) facts = merge(facts, await oembed(facts.oembed, o));
  if (platform) { facts.site ||= platform.name; facts.kind ||= platform.kind; }
  return { platform, facts };
}
