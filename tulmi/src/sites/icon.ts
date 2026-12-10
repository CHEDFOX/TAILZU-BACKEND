/**
 * A SITE'S LOGO, beside its name: in Connected apps, on the settings card, and on the search's rows (docs/sites.md
 * "Logos"). Four places, in this order:
 *
 *   in this image   the well-known sites (sites/logos.ts): a file drawn like the apps' (experience/appIcons.ts), so it
 *                   never depends on the site letting a server read it — big shops often refuse
 *   and the directory's   every other site in the directory (sites/siteLogoData.ts): its own logo, found once by
 *                   scripts/make-site-logos.ts and kept as a tile in icons/sites/, so the list before anybody types shows
 *                   every site's logo at once
 *   the site's own  any other site: the logo it serves itself — its apple-touch-icon, the icon its page names, or its
 *                   favicon.ico — looked for here
 *   a favicon service   when the site refused us, or showed only a speck of a tab icon: Google's public one, which holds
 *                   the logos of nearly every site (Myntra, Meesho, Nykaa, Zepto, Blinkit… all refuse a server)
 *
 * None of these: its own mark, drawn (sites/mark.ts) — its letter on its colour, the colour its own page declares when it
 * could be read — so every site has a face, and none is a grey link.
 *
 *   warmSiteIcons(hosts, { waitMs })   look for the logos not known yet; wait at most waitMs for them
 *   siteIconUrl(host)                  a link to its logo, or to its drawn mark
 *   siteIconNode(host, size)           that, as the Image node appIconNode draws
 *   readSiteIcon(host, sig)            the route's half: the bytes for a link we made, or null
 *
 * THE SITE FIRST; THE SERVICE ONLY FOR WHAT THE SITE WOULD NOT GIVE. The server asks the site, through the same guard every
 * outbound read goes through (web/safeFetch.ts: public addresses only, three redirects, each checked), with a time limit
 * and a size cap, and only for a public name (gate.ts). Only when that brought no logo, or one under SHARP_PX, is the
 * service asked — by this server, for the site's bare name ("myntra.com") and nothing else: no person, no account, no
 * cookie, and at most once a week a site for everybody here together (held below). SITE_ICON_SERVICE=off: never asked.
 *
 * NEVER A BROKEN PICTURE. A link is handed to a screen only for a logo already held and checked to be a picture (its
 * first bytes), or for a mark this server draws, so a screen never shows a box that failed to load. An .ico is turned into
 * a PNG here (its largest image), because a phone's Image does not draw .ico; an SVG is skipped for the same reason.
 *
 * NOT ON DISK, NOT GUESSABLE. Held in memory (a restart looks again), and served at /v1/site-icon/<host>.png?sig=…,
 * signed with a secret made when the server starts, so nobody can ask which sites anybody here has connected.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { deflateSync } from "node:zlib";
import { isSafeFetchInstalled, safeFetchWith } from "../web/safeFetch.js";
import { botUa } from "../web/search/http.js";
import { publicHost, siteOf } from "./gate.js";
import { bundledLogo } from "./logos.js";
import { SITE_LOGO_BUILD } from "./siteLogoData.js";
import { appIconNode, appIconUrl } from "../experience/appIcons.js";
import { canDrawMarks, drawMark, markColor, markLetter } from "./mark.js";
import type { Node } from "../../../shared/types/sdui.js";

export const SITE_ICON_PATH = "/v1/site-icon/";

/**
 * What was found on a site: its logo, or none (looked, found nothing; looked for again after `at` + NONE_MS); and the colour
 * its page declares (theme-color), for its drawn mark.
 */
type Held = ({ kind: "logo"; type: string; bytes: Buffer; at: number } | { kind: "none"; at: number }) & { color?: string };

const LOGO_MS = 7 * 86_400_000;
const NONE_MS = 12 * 3_600_000;
const MOST_HELD = 1_000;
/** The page is read only this far for its <link>s: they are in the head. */
const HEAD_BYTES = 300_000;
const PAGE_CAP = 3_000_000;
const ICON_CAP = 400_000;
const TIMEOUT_MS = 6_000;
const AT_ONCE = 4;
/** A logo this many pixels across is sharp in any row; under it (a tab's 16 or 32), the service is asked for a bigger one. */
const SHARP_PX = 64;
/** The smallest logo taken from the service: under it, the drawn mark is kept, which is sharper. */
const SERVICE_MIN_PX = 24;

const held = new Map<string, Held>();
const looking = new Map<string, Promise<void>>();
let running = 0;
const queue: Array<() => void> = [];

/** The fetch: the guarded one, or a stand-in (tests). Null: nothing is fetched at all (no guard in this process). */
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
let fetchOverride: Fetch | null = null;
export function setSiteIconFetchForTests(f: Fetch | null): void { fetchOverride = f; }
export function resetSiteIconsForTests(): void { held.clear(); looking.clear(); }

/** Under test, nothing reaches the network unless the test hands in its own fetch: a screen's test never dials a real site. */
const mayDial = (): boolean => isSafeFetchInstalled() && process.env.NODE_ENV !== "test";
const pageFetch = (): Fetch | null => fetchOverride ?? (mayDial() ? (safeFetchWith({ timeoutMs: TIMEOUT_MS, maxBytes: PAGE_CAP }) as Fetch) : null);
const iconFetch = (): Fetch | null => fetchOverride ?? (mayDial() ? (safeFetchWith({ timeoutMs: TIMEOUT_MS, maxBytes: ICON_CAP }) as Fetch) : null);

// ------------------------------------------------------------------ links

let secret: Buffer | null = null;
const sigOf = (host: string): string => createHmac("sha256", (secret ??= randomBytes(32))).update(`x0-site-icon-v1\n${host}`).digest("base64url").slice(0, 22);
const origin = (): string => process.env.PUBLIC_ORIGIN || "https://api.x0bot.com";
/** The site a host is kept under, when it is a public one; "" otherwise. */
const keyOf = (host: string): string => {
  const h = siteOf(String(host ?? "").trim().toLowerCase());
  return h && publicHost(h) ? h : "";
};

function logoOf(host: string): (Held & { kind: "logo" }) | undefined {
  const h = held.get(host);
  return h?.kind === "logo" ? h : undefined;
}

/** A file in this image for this site (sites/logos.ts), when there is one. */
const bundledFor = (k: string): string | undefined => {
  const id = k ? bundledLogo(k) : undefined;
  return id && appIconUrl(id) ? id : undefined;
};

/**
 * A directory site's own logo tile in this image (icons/sites/<host>.png, scripts/make-site-logos.ts), for exactly the host
 * it is kept under: a name under a site is already that site (gate.ts siteOf), and a name beside one ("manchester.gov.uk"
 * by "gov.uk") is never given its logo.
 */
const siteLogoFor = (k: string): string | undefined => (k && Object.hasOwn(SITE_LOGO_BUILD.files, k) ? k : undefined);
const siteLogoUrl = (k: string): string => `${origin()}/icons/sites/${encodeURIComponent(k)}.png?v=${SITE_LOGO_BUILD.files[k]!.v}`;

/** The site's drawn mark (mark.ts): its letter on its colour — its own theme colour once its page was read. */
function markOf(k: string): { letter: string; color: string } | undefined {
  if (!k || !canDrawMarks()) return undefined;
  return { letter: markLetter(k), color: markColor(k, held.get(k)?.color) };
}

/**
 * A link to the site's face: the logo in this image, a logo held, or else its drawn mark — so every public site has one. A
 * stale logo still answers (looked for again later).
 */
export function siteIconUrl(host: string): string | undefined {
  const k = keyOf(host);
  const id = bundledFor(k);
  if (id) return appIconUrl(id);
  if (siteLogoFor(k)) return siteLogoUrl(k);
  const h = k ? logoOf(k) : undefined;
  // The link changes when the picture does, so an app's own cache never keeps an old one: a logo that arrives after its
  // mark was drawn is a new link.
  if (h) return `${origin()}${SITE_ICON_PATH}${encodeURIComponent(k)}.png?v=${createHash("sha256").update(h.bytes).digest("base64url").slice(0, 8)}&sig=${sigOf(k)}`;
  const m = markOf(k);
  if (!m) return undefined;
  return `${origin()}${SITE_ICON_PATH}${encodeURIComponent(k)}.png?v=m${createHash("sha256").update(`${m.letter}${m.color}`).digest("base64url").slice(0, 7)}&sig=${sigOf(k)}`;
}

/** The site's face, `size` points square, as appIconNode draws an app's; undefined only for a name that is no public site. */
export function siteIconNode(host: string, size: number): Node | undefined {
  const k = keyOf(host);
  const id = bundledFor(k);
  if (id) return appIconNode(id, size);
  // The tile is already a rounded square, as an app's is: drawn as appIconNode draws one.
  if (siteLogoFor(k)) {
    return {
      type: "Stack",
      style: { width: size, height: size, flexShrink: 0 },
      children: [{ type: "Image", props: { source: { url: siteLogoUrl(k) }, contentFit: "contain" }, style: { width: "100%", height: "100%", borderRadius: 0 } }],
    };
  }
  const url = siteIconUrl(host);
  if (!url) return undefined;
  return {
    type: "Stack",
    style: { width: size, height: size, flexShrink: 0 },
    children: [{ type: "Image", props: { source: { url }, contentFit: "contain" }, style: { width: "100%", height: "100%", borderRadius: Math.round(size * 0.18) } }],
  };
}

/** The route's half: the logo for a link this server made, or null. */
export function readSiteIcon(host: string, sig: string): { type: string; bytes: Buffer } | null {
  const k = keyOf(host);
  if (!k || k !== host) return null;
  const want = Buffer.from(sigOf(k));
  const got = Buffer.from(String(sig ?? ""));
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const h = logoOf(k);
  if (h) return { type: h.type, bytes: h.bytes };
  const m = markOf(k);
  const png = m ? drawMark(m.letter, m.color) : null;
  return png ? { type: "image/png", bytes: png } : null;
}

// ------------------------------------------------------------------ looking

/**
 * Looks for the logos of these sites that are not held (or are stale), a few at a time, and waits at most `waitMs`
 * for them: a screen that waits gets what arrived, and the rest is there the next time it is drawn.
 */
export async function warmSiteIcons(hosts: readonly string[], o: { waitMs?: number; now?: number } = {}): Promise<void> {
  const now = o.now ?? Date.now();
  const due = [...new Set(hosts.map(keyOf).filter(Boolean))].filter((k) => {
    if (bundledFor(k) || siteLogoFor(k)) return false;
    const h = held.get(k);
    if (!h) return true;
    return now - h.at > (h.kind === "logo" ? LOGO_MS : NONE_MS);
  });
  if (!due.length || !pageFetch()) return;
  const all = Promise.all(due.map((k) => look(k))).then(() => undefined);
  if (!o.waitMs) { void all; return; }
  await Promise.race([all, new Promise<void>((r) => setTimeout(r, o.waitMs).unref?.())]);
}

function look(host: string): Promise<void> {
  const on = looking.get(host);
  if (on) return on;
  const p = slot(() => find(host))
    .then(({ logo, color }) => keep(host, { ...(logo ? { kind: "logo" as const, ...logo } : { kind: "none" as const }), at: Date.now(), ...(color ? { color } : {}) }))
    .catch(() => keep(host, { kind: "none", at: Date.now() }))
    .finally(() => looking.delete(host));
  looking.set(host, p);
  return p;
}

function keep(host: string, h: Held): void {
  // A failed look never throws away a logo already held (or a colour already known): kept, and looked for again later.
  const had = held.get(host);
  if (h.kind === "none" && had?.kind === "logo") { held.set(host, { ...had, at: h.at, ...(h.color ? { color: h.color } : {}) }); return; }
  if (!h.color && had?.color) h = { ...h, color: had.color };
  held.delete(host);
  held.set(host, h);
  while (held.size > MOST_HELD) held.delete(held.keys().next().value!);
}

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) await new Promise<void>((r) => queue.push(r));
  running++;
  try { return await fn(); } finally { running--; queue.shift()?.(); }
}

const HEADERS = (accept: string): Record<string, string> => ({ "User-Agent": botUa(), Accept: accept, "Accept-Language": "en;q=0.9, *;q=0.5" });

/**
 * The site's logo: the icons its page names (best first), then the two every browser tries — the first that is a picture;
 * then, when that is none or a speck, the service's, if it is bigger. And the colour the page declares for itself
 * (theme-color), which its drawn mark uses when there is no logo.
 */
async function find(host: string): Promise<{ logo: { type: string; bytes: Buffer } | null; color?: string }> {
  const fetchPage = pageFetch(), fetchIcon = iconFetch();
  if (!fetchPage || !fetchIcon) return { logo: null };
  const home = `https://${host}/`;
  let base = home, named: string[] = [], color: string | undefined;
  try {
    const res = await fetchPage(home, { headers: HEADERS("text/html,application/xhtml+xml;q=0.9,*/*;q=0.5") });
    if (res.ok && /html/i.test(res.headers.get("content-type") ?? "html")) {
      base = res.url || home;
      const head = await headOf(res);
      named = iconLinks(head, base);
      color = themeColor(head);
    } else await res.body?.cancel().catch(() => undefined);
  } catch { /* a page that will not open still has a favicon, often */ }
  const own = await firstPicture([...named, new URL("/apple-touch-icon.png", base).href, new URL("/favicon.ico", base).href], fetchIcon);
  const ownSide = own ? pictureSide(own.bytes) : 0;
  const theirs = ownSide >= SHARP_PX ? null : await fromService(host, fetchIcon);
  const logo = theirs && pictureSide(theirs.bytes) > ownSide ? theirs : own;
  return { logo, ...(color ? { color } : {}) };
}

/** Whether the favicon service may be asked at all. */
const serviceOn = (): boolean => !/^(?:off|0|false|no|never)$/i.test(String(process.env.SITE_ICON_SERVICE ?? "").trim());

/** The service's address for a site's logo: its bare name, and the largest size it keeps. */
export const serviceIconUrl = (host: string): string => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=256`;

/**
 * The service's logo for this site, when it has one worth showing. A site it knows nothing of comes back as a grey globe
 * with a "not found" status: never taken.
 */
async function fromService(host: string, fetchIcon: Fetch): Promise<{ type: string; bytes: Buffer } | null> {
  if (!serviceOn()) return null;
  const got = await fetchIcon(serviceIconUrl(host), { headers: HEADERS("image/*,*/*;q=0.5") })
    .then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : (await r.body?.cancel().catch(() => undefined), null))).catch(() => null);
  const pic = got ? asPicture(got) : null;
  return pic && pictureSide(pic.bytes) >= SERVICE_MIN_PX ? pic : null;
}

/** The first of these addresses that is a picture, five tries at most. */
async function firstPicture(urls: readonly string[], fetchIcon: Fetch): Promise<{ type: string; bytes: Buffer } | null> {
  for (const url of [...new Set(urls)].slice(0, 5)) {
    if (!url.startsWith("https://") && !url.startsWith("data:")) continue;
    const got = url.startsWith("data:") ? fromDataUrl(url) : await fetchIcon(url, { headers: HEADERS("image/*,*/*;q=0.5") })
      .then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null)).catch(() => null);
    const pic = got ? asPicture(got) : null;
    if (pic) return pic;
  }
  return null;
}

/** The first HEAD_BYTES of a page, as text: the <link>s are in the head, and a page can be megabytes. */
async function headOf(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  try {
    while (n < HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      parts.push(value);
      n += value.length;
      if (/<\/head>/i.test(Buffer.from(value).toString("latin1"))) break;
    }
  } finally { await reader.cancel().catch(() => undefined); }
  return Buffer.concat(parts).toString("utf8");
}

/** The colour a page declares for itself: <meta name="theme-color" content="#..."> (or Windows' tile colour), as #rrggbb. */
export function themeColor(html: string): string | undefined {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /\bname\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase();
    if (name !== "theme-color" && name !== "msapplication-tilecolor") continue;
    // A theme colour for dark mode only is not the brand's everyday one.
    if (/\bmedia\s*=\s*["'][^"']*dark/i.test(tag)) continue;
    const c = /\bcontent\s*=\s*["']?\s*(#[0-9a-f]{3}(?:[0-9a-f]{3})?)\b/i.exec(tag)?.[1];
    if (c) return c.length === 4 ? `#${c.slice(1).split("").map((x) => x + x).join("")}`.toUpperCase() : c.toUpperCase();
  }
  return undefined;
}

/** The icons a page names, best first: an apple-touch-icon (a big square PNG), then icons by size; never an SVG. */
export function iconLinks(html: string, base: string): string[] {
  const out: Array<{ url: string; score: number }> = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (name: string): string => {
      const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
      return (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
    };
    const rel = attr("rel").toLowerCase().split(/\s+/);
    const href = attr("href").replace(/&amp;/g, "&");
    if (!href || !(rel.includes("icon") || rel.some((r) => r.startsWith("apple-touch-icon")))) continue;
    const type = attr("type").toLowerCase();
    if (type.includes("svg") || /\.svg(?:$|[?#])/i.test(href) || rel.includes("mask-icon")) continue;
    let url: string;
    try { url = new URL(href, base).href; } catch { continue; }
    const size = Math.max(0, ...attr("sizes").split(/\s+/).map((s) => Number(s.toLowerCase().split("x")[0]) || 0));
    const apple = rel.some((r) => r.startsWith("apple-touch-icon"));
    out.push({ url, score: (apple ? 1000 : 0) + (size ? Math.min(size, 512) : apple ? 180 : /\.ico(?:$|[?#])/i.test(href) ? 16 : 32) });
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.url);
}

function fromDataUrl(url: string): Buffer | null {
  const m = url.match(/^data:image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon);base64,([A-Za-z0-9+/=]+)$/i);
  return m ? Buffer.from(m[1]!, "base64") : null;
}

// ------------------------------------------------------------------ is it a picture

/** What the bytes are, by their first bytes (never by what the site said): a picture a phone draws, or null. */
export function asPicture(b: Buffer): { type: string; bytes: Buffer } | null {
  if (b.length < 24 || b.length > ICON_CAP) return null;
  if (b.subarray(0, 8).equals(PNG_SIG)) return pngSize(b) >= 16 ? { type: "image/png", bytes: b } : null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", bytes: b };
  if (b.subarray(0, 4).toString("latin1") === "GIF8") return { type: "image/gif", bytes: b };
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { type: "image/webp", bytes: b };
  if (b.readUInt16LE(0) === 0 && b.readUInt16LE(2) === 1) {
    const png = icoToPng(b);
    return png && pngSize(png) >= 16 ? { type: "image/png", bytes: png } : null;
  }
  return null;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** The smaller side of a PNG, from its header. */
const pngSize = (b: Buffer): number => (b.length >= 24 ? Math.min(b.readUInt32BE(16), b.readUInt32BE(20)) : 0);

/** A picture's smaller side in pixels, from its own header (PNG, JPEG, GIF, WebP); 0 when it cannot be told. */
export function pictureSide(b: Buffer): number {
  try {
    if (b.subarray(0, 8).equals(PNG_SIG)) return pngSize(b);
    if (b.subarray(0, 4).toString("latin1") === "GIF8") return Math.min(b.readUInt16LE(6), b.readUInt16LE(8));
    if (b[0] === 0xff && b[1] === 0xd8) {
      // The frame header (SOFn) says the size; markers before it are skipped by their lengths.
      for (let i = 2; i + 9 < b.length;) {
        if (b[i] !== 0xff) return 0;
        const m = b[i + 1]!;
        if (m === 0xff) { i++; continue; }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return Math.min(b.readUInt16BE(i + 5), b.readUInt16BE(i + 7));
        i += 2 + b.readUInt16BE(i + 2);
      }
      return 0;
    }
    if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") {
      const kind = b.subarray(12, 16).toString("latin1");
      if (kind === "VP8X") return Math.min(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
      if (kind === "VP8 ") return Math.min(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff);
      if (kind === "VP8L") { const v = b.readUInt32LE(21); return Math.min((v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1); }
    }
  } catch { /* a header cut short */ }
  return 0;
}

/**
 * An .ico's largest image, as a PNG. A modern .ico carries PNGs inside, taken as they are; an older one carries
 * bitmaps, of which the 32-bit (colour and alpha) and 24-bit (colour, with the mask for what is see-through) are
 * drawn here. Anything else is not a logo we can show.
 */
export function icoToPng(b: Buffer): Buffer | null {
  const count = b.readUInt16LE(4);
  if (!count || count > 64 || b.length < 6 + count * 16) return null;
  const entries = Array.from({ length: count }, (_, i) => {
    const e = 6 + i * 16;
    return { w: b[e] || 256, size: b.readUInt32LE(e + 8), off: b.readUInt32LE(e + 12) };
  }).filter((e) => e.off + e.size <= b.length && e.size > 0).sort((x, y) => y.w - x.w);
  for (const e of entries) {
    const img = b.subarray(e.off, e.off + e.size);
    if (img.subarray(0, 8).equals(PNG_SIG)) return Buffer.from(img);
    const png = bmpToPng(img);
    if (png) return png;
  }
  return null;
}

function bmpToPng(d: Buffer): Buffer | null {
  if (d.length < 40 || d.readUInt32LE(0) < 40) return null;
  const w = d.readInt32LE(4), h = Math.abs(d.readInt32LE(8)) / 2, bpp = d.readUInt16LE(14), comp = d.readUInt32LE(16);
  if (w < 1 || w > 256 || h < 1 || h > 256 || comp !== 0 || (bpp !== 32 && bpp !== 24)) return null;
  const px = d.readUInt32LE(0);
  const stride = Math.ceil((w * bpp) / 32) * 4, maskStride = Math.ceil(w / 32) * 4;
  const maskAt = px + stride * h;
  if (maskAt > d.length) return null;
  const rgba = Buffer.alloc(w * h * 4);
  let anyAlpha = false;
  for (let y = 0; y < h; y++) {
    const row = px + (h - 1 - y) * stride;
    for (let x = 0; x < w; x++) {
      const s = row + x * (bpp / 8), t = (y * w + x) * 4;
      rgba[t] = d[s + 2]!; rgba[t + 1] = d[s + 1]!; rgba[t + 2] = d[s]!;
      rgba[t + 3] = bpp === 32 ? d[s + 3]! : 255;
      if (bpp === 32 && d[s + 3]) anyAlpha = true;
    }
  }
  // No alpha of its own (24-bit, or 32-bit left at zero): the mask says what is see-through.
  if (!anyAlpha && maskAt + maskStride * h <= d.length) {
    for (let y = 0; y < h; y++) {
      const row = maskAt + (h - 1 - y) * maskStride;
      for (let x = 0; x < w; x++) rgba[(y * w + x) * 4 + 3] = (d[row + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 0 : 255;
    }
  }
  return encodePng(w, h, rgba);
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** RGBA, 8 bits a channel, as a PNG. */
export function encodePng(w: number, h: number, rgba: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
