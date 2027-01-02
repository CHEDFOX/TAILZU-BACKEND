/**
 * WHAT AN ADDRESS, AND A PAGE, SAY OF THE MEDIA THERE. Pure: no network, no clock. web/mediaLink.ts fetches; this reads.
 *
 *   fileHint(url)        the address ends like a file that is not a page (.mp4, .mp3, .jpg, .pdf, .docx ...)
 *   platformOf(url)      the video, sound or post it is on a site we know, or null (a channel, a search, a home page is a page)
 *   mediaHint(url)       either of the two: such an address goes to the media reader before the page reader
 *   mediaIn(html, base)  what a page says of the media on it, from its own tags: Open Graph, Twitter cards, JSON-LD (VideoObject,
 *                        AudioObject, PodcastEpisode), <video> and <audio>, and where its oEmbed card is
 *
 * ONLY WHAT A SITE PUBLISHES for exactly this. A player is a page, not the thing: only an address that says it is a file, or ends
 * like one, is listed as the thing itself. Nothing is run, and a page's scripts are never read.
 */

/** The most of a page read for its tags. */
export const HTML_MAX = 1_500_000;

const FILE_EXT = /\.(?:jpe?g|png|gif|webp|avif|heic|heif|bmp|tiff?|mp4|m4v|mov|webm|mkv|avi|flv|mp3|wav|flac|ogg|oga|opus|aac|m4a|pdf|docx?|xlsx?|pptx?|odt|ods|odp|epub|zip)$/i;
const VIDEO_EXT = /\.(?:mp4|m4v|mov|webm|mkv|avi|flv)$/i;
const AUDIO_EXT = /\.(?:mp3|wav|flac|ogg|oga|opus|aac|m4a)$/i;

export type LinkKind = "video" | "audio" | "post";

export interface Platform {
  /** The site's name, as a person says it. */
  name: string;
  kind: LinkKind;
  /** The address of this one thing, tidied (no tracking, no playlist). */
  url: string;
  /** Where the site's own card for it is (oEmbed), when it publishes one to anybody. */
  oembed?: string;
  /** A YouTube video's id: the one site a model can be sent to watch (media/fromLink.ts). */
  youtube?: string;
}

const enc = encodeURIComponent;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

function youtubeId(u: URL, host: string): string | null {
  if (host === "youtu.be") return u.pathname.split("/")[1] ?? null;
  const p = u.pathname.split("/").filter(Boolean);
  if (p[0] === "watch") return u.searchParams.get("v");
  if ((p[0] === "shorts" || p[0] === "live" || p[0] === "embed" || p[0] === "v") && p[1]) return p[1];
  return null;
}

/** The video, sound or post this address is, on a site we know; null for anything else there (a channel, a search, the home page). */
export function platformOf(raw: string | URL): Platform | null {
  let u: URL;
  try { u = typeof raw === "string" ? new URL(raw.trim()) : raw; } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^(?:www|m|mobile|music)\./, "");
  const path = u.pathname;
  const here = `https://${u.hostname}${path}`;

  if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
    const id = youtubeId(u, host);
    if (!id || !YT_ID.test(id)) return null;
    const url = `https://www.youtube.com/watch?v=${id}`;
    return { name: "YouTube", kind: "video", url, youtube: id, oembed: `https://www.youtube.com/oembed?format=json&url=${enc(url)}` };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = /(?:^|\/)(\d{5,})(?:\/|$)/.exec(path)?.[1];
    if (!id) return null;
    // An unlisted video's address carries its own key after the number, and is not found without it.
    const url = host === "vimeo.com" ? here : `https://vimeo.com/${id}`;
    return { name: "Vimeo", kind: "video", url, oembed: `https://vimeo.com/api/oembed.json?url=${enc(url)}` };
  }
  if (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    if (host === "tiktok.com" && !/\/(?:video|photo)\/\d+/.test(path) && !/^\/t\//.test(path)) return null;
    if (host !== "tiktok.com" && path.length < 2) return null;
    return { name: "TikTok", kind: "video", url: here, oembed: `https://www.tiktok.com/oembed?url=${enc(here)}` };
  }
  if (host === "dailymotion.com" || host === "dai.ly") {
    const id = host === "dai.ly" ? path.split("/")[1] : /^\/video\/([A-Za-z0-9]+)/.exec(path)?.[1];
    if (!id) return null;
    const url = `https://www.dailymotion.com/video/${id}`;
    return { name: "Dailymotion", kind: "video", url, oembed: `https://www.dailymotion.com/services/oembed?format=json&url=${enc(url)}` };
  }
  if (host === "soundcloud.com" || host === "on.soundcloud.com") {
    if (host === "soundcloud.com" && path.split("/").filter(Boolean).length < 2) return null;
    return { name: "SoundCloud", kind: "audio", url: here, oembed: `https://soundcloud.com/oembed?format=json&url=${enc(here)}` };
  }
  if (host === "open.spotify.com") {
    if (!/\/(?:track|episode|show|album|playlist)\/[A-Za-z0-9]+/.test(path)) return null;
    return { name: "Spotify", kind: "audio", url: here, oembed: `https://open.spotify.com/oembed?url=${enc(here)}` };
  }
  if (host === "twitter.com" || host === "x.com") {
    if (!/^\/[^/]+\/status\/\d+/.test(path)) return null;
    const url = `https://twitter.com${/^\/[^/]+\/status\/\d+/.exec(path)![0]}`;
    return { name: "X", kind: "post", url, oembed: `https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${enc(url)}` };
  }
  if (host === "loom.com") {
    if (!/^\/(?:share|embed)\/[a-f0-9]+/.test(path)) return null;
    return { name: "Loom", kind: "video", url: here, oembed: `https://www.loom.com/v1/oembed?url=${enc(here)}` };
  }
  if (host === "streamable.com") {
    if (!/^\/[a-z0-9]+$/i.test(path)) return null;
    return { name: "Streamable", kind: "video", url: here, oembed: `https://api.streamable.com/oembed.json?url=${enc(here)}` };
  }
  if (host === "ted.com") {
    if (!/^\/talks\/[^/]+/.test(path)) return null;
    return { name: "TED", kind: "video", url: here, oembed: `https://www.ted.com/services/v1/oembed.json?url=${enc(here)}` };
  }
  if (host === "rumble.com") {
    if (!/^\/(?:v[a-z0-9]+-|embed\/)/.test(path)) return null;
    return { name: "Rumble", kind: "video", url: here, oembed: `https://rumble.com/api/Media/oembed.json?url=${enc(here)}` };
  }
  // These publish no card to a reader that is not signed in: their page's own tags are all there is.
  if (host === "instagram.com") return /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/[^/]+/.test(path) ? { name: "Instagram", kind: "video", url: here } : null;
  if (host === "facebook.com" || host === "fb.watch") {
    return host === "fb.watch" ? (path.length > 1 ? { name: "Facebook", kind: "video", url: here } : null)
      : /\/(?:videos|reel|watch|share\/[vr])(?:\/|$)/.test(path) ? { name: "Facebook", kind: "video", url: `${here}${u.search}` } : null;
  }
  if (host === "twitch.tv" || host === "clips.twitch.tv") {
    return host === "clips.twitch.tv" || /\/(?:videos|clip)\/[^/]+/.test(path) ? { name: "Twitch", kind: "video", url: here } : null;
  }
  return null;
}

/** The address ends like a file that is not a page. */
export function fileHint(raw: string | URL): boolean {
  try { return FILE_EXT.test((typeof raw === "string" ? new URL(raw.trim()) : raw).pathname); } catch { return false; }
}

/** Worth the media reader before the page reader. */
export const mediaHint = (raw: string): boolean => fileHint(raw) || platformOf(raw) !== null;

// ------------------------------------------------------------ what a page says

export interface MediaFile { url: string; kind: "video" | "audio" }

export interface LinkFacts {
  /** The site, as it names itself or as we know it. */
  site: string;
  kind: LinkKind | "";
  title: string;
  author: string;
  description: string;
  /** Its length in seconds, when the site says. */
  seconds?: number;
  /** When it was put up, as the site wrote it. */
  published: string;
  /** A picture of it: the poster, the cover. */
  image: string;
  /** The thing itself as a file, where the site hands one over. */
  files: MediaFile[];
  /** Its words, where the site publishes them. */
  transcript: string;
  /** Where its oEmbed card is, when the page says. */
  oembed: string;
}

export const emptyFacts = (): LinkFacts => ({ site: "", kind: "", title: "", author: "", description: "", published: "", image: "", files: [], transcript: "", oembed: "" });

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string): string => s
  .replace(/&#x([0-9a-f]{1,6});/gi, (_m, h: string) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ""; } })
  .replace(/&#(\d{1,7});/g, (_m, d: string) => { try { return String.fromCodePoint(Number(d)); } catch { return ""; } })
  .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
// eslint-disable-next-line no-control-regex
export const tidy = (s: unknown, max: number): string => (typeof s === "string" ? decode(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]+/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");

function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const m of tag.matchAll(/([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1]!.toLowerCase()] ??= m[2] ?? m[3] ?? m[4] ?? "";
  return out;
}

export function absolute(href: string | undefined, base: string): string {
  if (!href) return "";
  try {
    const u = new URL(decode(href.trim()), base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch { return ""; }
}

/** An ISO 8601 duration (PT1H2M3S), or plain seconds, as seconds. */
export function secondsOf(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return Math.round(v);
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) return Math.round(Number(s)) || undefined;
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(s);
  if (!m) return undefined;
  const n = Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3_600 + Number(m[3] ?? 0) * 60 + Math.round(Number(m[4] ?? 0));
  return n > 0 ? n : undefined;
}

const LD_MEDIA = new Set(["videoobject", "audioobject", "podcastepisode", "musicrecording", "clip", "movie", "tvepisode"]);

/** What a page says of the media on it. Pure: its head's tags and its JSON-LD, never its scripts. */
export function mediaIn(html: string, baseUrl: string): LinkFacts {
  const f = emptyFacts();
  const files = new Map<string, MediaFile>();
  const add = (href: string | undefined, kind: "video" | "audio", type = ""): void => {
    const url = absolute(href, baseUrl);
    if (!url || files.size >= 6) return;
    let path = "";
    try { path = new URL(url).pathname; } catch { return; }
    // A player is a page, not the thing: only what ends like a file, or says it is one (and a stream's playlist is not one).
    const named = VIDEO_EXT.test(path) || AUDIO_EXT.test(path);
    if (named || (/^(?:video|audio)\//i.test(type) && !/mpegurl|dash/i.test(type))) files.set(url, { url, kind: AUDIO_EXT.test(path) || /^audio\//i.test(type) ? "audio" : kind });
  };
  const head = html.slice(0, HTML_MAX);

  const og: Record<string, string> = Object.create(null);
  // Open Graph says a video's type AFTER its address, so the addresses wait for theirs.
  const videos: Array<{ url: string; type: string }> = [];
  const sounds: string[] = [];
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrsOf(m[0]);
    const key = (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase();
    const val = a.content ?? "";
    if (!key || !val) continue;
    if (key === "og:video:type" || key === "twitter:player:stream:content_type") { for (let i = videos.length - 1; i >= 0 && !videos[i]!.type; i--) videos[i]!.type = val; }
    else if (key === "og:video" || key === "og:video:url" || key === "og:video:secure_url" || key === "twitter:player:stream") videos.push({ url: val, type: "" });
    else if (key === "og:audio" || key === "og:audio:url" || key === "og:audio:secure_url") sounds.push(val);
    else og[key] ??= val;
  }
  for (const v of videos) add(v.url, "video", v.type);
  for (const s of sounds) add(s, "audio");
  f.title = tidy(og["og:title"] ?? og["twitter:title"], 300) || tidy(/<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1], 300);
  f.description = tidy(og["og:description"] ?? og["twitter:description"] ?? og.description, 2_000);
  f.site = tidy(og["og:site_name"], 80);
  f.image = absolute(og["og:image:secure_url"] ?? og["og:image"] ?? og["twitter:image"], baseUrl);
  f.published = tidy(og["article:published_time"] ?? og["og:video:release_date"] ?? og.uploaddate ?? og.datepublished, 40);
  f.seconds = secondsOf(og["og:video:duration"] ?? og["video:duration"] ?? og.duration);
  f.author = tidy(og.author ?? og["article:author"], 120);
  const ogType = (og["og:type"] ?? "").toLowerCase();
  if (ogType.startsWith("video")) f.kind = "video";
  else if (ogType.startsWith("music")) f.kind = "audio";

  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrsOf(m[0]);
    if (!f.oembed && /json\+oembed/i.test(a.type ?? "") && /alternate/i.test(a.rel ?? "")) f.oembed = absolute(a.href, baseUrl);
    else if (/enclosure/i.test(a.rel ?? "")) add(a.href, /^audio\//i.test(a.type ?? "") ? "audio" : "video", a.type ?? "");
  }
  for (const m of head.matchAll(/<(video|audio|source)\b[^>]*>/gi)) {
    const a = attrsOf(m[0]);
    const tag = m[1]!.toLowerCase();
    if (a.src) add(a.src, tag === "audio" || /^audio\//i.test(a.type ?? "") ? "audio" : "video", a.type ?? "");
    if (tag === "video" && a.poster && !f.image) f.image = absolute(a.poster, baseUrl);
  }

  const walk = (v: unknown, depth: number): void => {
    if (depth > 6 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 40)) walk(x, depth + 1); return; }
    const o = v as Record<string, unknown>;
    const types = (Array.isArray(o["@type"]) ? o["@type"] : [o["@type"]]).filter((t): t is string => typeof t === "string").map((t) => t.toLowerCase());
    if (types.some((t) => LD_MEDIA.has(t))) {
      const audio = types.some((t) => t === "audioobject" || t === "podcastepisode" || t === "musicrecording");
      f.kind ||= audio ? "audio" : "video";
      f.title ||= tidy(o.name ?? o.headline, 300);
      if (tidy(o.description, 4_000).length > f.description.length) f.description = tidy(o.description, 4_000);
      f.seconds ??= secondsOf(o.duration);
      f.published ||= tidy(o.uploadDate ?? o.datePublished, 40);
      f.transcript ||= tidy(typeof o.transcript === "string" ? o.transcript : (o.transcript as { text?: unknown } | null)?.text, 60_000);
      const thumb = Array.isArray(o.thumbnailUrl) ? o.thumbnailUrl[0] : o.thumbnailUrl ?? (o.thumbnail as { url?: unknown } | null)?.url;
      if (!f.image && typeof thumb === "string") f.image = absolute(thumb, baseUrl);
      const who = Array.isArray(o.author) ? o.author[0] : o.author ?? o.creator ?? o.byArtist;
      f.author ||= tidy(typeof who === "string" ? who : (who as { name?: unknown } | null)?.name, 120);
      const file = typeof o.contentUrl === "string" ? o.contentUrl : (o.associatedMedia as { contentUrl?: unknown } | null)?.contentUrl;
      if (typeof file === "string") add(file, audio ? "audio" : "video", typeof o.encodingFormat === "string" ? o.encodingFormat : "");
    }
    for (const k of ["@graph", "video", "audio", "associatedMedia", "mainEntity", "mainEntityOfPage", "subjectOf", "itemListElement", "item"]) if (k in o) walk(o[k], depth + 1);
  };
  let blocks = 0;
  for (const m of head.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    if ((blocks += 1) > 20) break;
    try { walk(JSON.parse(m[1]!), 0); } catch { /* broken JSON-LD is common */ }
  }

  f.files = [...files.values()];
  if (!f.kind && f.files.length) f.kind = f.files[0]!.kind;
  return f;
}
