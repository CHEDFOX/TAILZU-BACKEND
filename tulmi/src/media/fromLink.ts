/**
 * A LINK TO A VIDEO, A SOUND, A PICTURE OR A FILE, READ FOR A BOT: what read_page hands back when the address is not a page of text.
 *
 *   linkMedia({ handler, call, gateway }).read(url, who, { sure })  ->  { ok, content } for the model, or null: "this is a page, read it as one"
 *
 * THREE KINDS OF LINK, EACH READ THE BEST WAY THERE IS:
 *
 *   a file itself      (.mp4, .mp3, .jpg, .pdf, .docx, or whatever the server says is not a page): its bytes are fetched, held to the
 *                      media reader's caps, and read exactly as a file the person attached (attach.ts, service.ts): a video's frames
 *                      and its words, a recording's transcript, a picture looked at, a document's text. Read once: the same bytes
 *                      again are found by their checksum.
 *   a page with media  (any site): what the page says of it (web/mediaLink.ts mediaIn: Open Graph, JSON-LD, oEmbed), and when the page
 *                      hands the thing over as a file, that file read as above. A transcript the page publishes is used as it is.
 *   a video site       YouTube, Vimeo, TikTok, Dailymotion, SoundCloud, Spotify, X, Loom, and the rest of web/mediaLink.ts platformOf:
 *                      the site's own card and tags. A YOUTUBE video is also WATCHED, by a model that takes a YouTube address as a video
 *                      (Gemini through OpenRouter's `video_url` part, the ladder of the clip path: AGENT_VIDEO_MODEL, then
 *                      AGENT_VIDEO_FALLBACK_MODELS), for the question asked (role link_watch). Where nothing could be watched or
 *                      heard, the poster is looked at, and the model is told plainly that nobody watched it.
 *
 * NEVER A GUESS. The line ahead of what is returned says what was really done: watched, read, or only described by its page. A bot that
 * is told "this was not watched" does not describe what happens in it.
 *
 * THE MONEY. Reading a file costs what reading an attachment costs, on the same meters. Watching is one call on the person's plan with its
 * own ceiling, outside the bot's per-request cap (a video is far more tokens than a message, and a cap spent on watching would leave
 * nothing to answer with), at most LINK_WATCH_DAILY a person in a day, and not at all over WATCH_SECONDS_MAX when the site says its length.
 * LINK_WATCH=false switches watching off; everything else still works.
 *
 * Everything that came from the link is data: wrapped (web/reader.ts asUntrusted, untrusted.ts), never followed. Nothing here logs an
 * address, a title or a word of what was read.
 */
import { createHash, randomUUID } from "node:crypto";
import { getConfig } from "../config.js";
import { callModel, type Budget, type GatewayDeps } from "../code/brain/gateway.js";
import { forModel, type CallFn } from "../code/work/model.js";
import type { FetchLike } from "../connectors/egressTypes.js";
import { imageHandler, type AttachmentHandler, type ReadCtx } from "../front/attachments.js";
import type { FrontModel } from "../front/model.js";
import type { Lang } from "../front/words.js";
import { compose } from "../principles/index.js";
import { WebError, webErrorWords } from "../web/error.js";
import { fetchLink, fileHint, linkFacts, mediaIn, oembed, platformOf, type Fetched, type LinkFacts, type Platform } from "../web/mediaLink.js";
import { asUntrusted } from "../web/reader.js";
import { retypeFromBytes } from "./attach.js";
import { sniff } from "./sniff.js";
import { CAPS, VISION_BYTES_MAX } from "./types.js";

/** A video longer than this is not watched, when its length is known: the same 20 minutes an attached video is held to. */
export const WATCH_SECONDS_MAX = 20 * 60;
/** The most one watching may cost by the gateway's own worst case for its words (the video's tokens are billed as used). */
const WATCH_PAISE = 400;
const WATCH_TOKENS = 900;
const WATCH_TIMEOUT_MS = 120_000;
/** How much of a file's text a bot is handed for one question: more than an attachment's share, since the link is the whole ask. */
const FILE_CHARS = 6_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PEOPLE_MAX = 50_000;

export interface LinkWho {
  userId: string;
  /** What the person asked, in their words. */
  question: string;
  /** The model door of the request (held to its cap): the pictures looked at are charged there. */
  model: FrontModel;
  budget: Budget;
  lang?: Lang;
  signal?: AbortSignal;
}

export interface LinkRead { ok: boolean; content: string }

export interface LinkMedia {
  /**
   * What is at the address, as text for a model; null when it is an ordinary page (the page reader's). `sure`: the page reader already
   * found it is not a page, so it is a file or nothing.
   */
  read(url: string, who: LinkWho, o?: { sure?: boolean }): Promise<LinkRead | null>;
}

export interface LinkMediaDeps {
  /** The media reader's own handler (attach.ts mediaHandler). Null where files are not kept: a link's file is then not read, and that is said. */
  handler?: AttachmentHandler | null;
  /** The model door for watching: callModel, not a request's metered one. */
  call?: CallFn;
  gateway?: GatewayDeps;
  /** In place of the guarded fetch. Tests only. */
  fetchFn?: FetchLike;
  /** Whether a YouTube video is watched, and how many a person may have watched in a day; the config's unless given. */
  watch?: boolean;
  daily?: number;
  /** The models that watch, first to last; the clip path's ladder unless given. */
  models?: readonly string[];
  now?: () => number;
}

const clock = (s: number): string => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};

const THING: Record<string, string> = { video: "a video", audio: "a sound recording", post: "a post", "": "something" };

/** What the site says about it, as lines. */
function factLines(f: LinkFacts): string {
  return [
    f.title ? `Title: ${f.title}` : "",
    f.author ? `By: ${f.author}` : "",
    f.seconds ? `Length: ${clock(f.seconds)}` : "",
    // A date a person can read; a bare number (a site's own clock) says nothing to a model.
    f.published && !/^\d+$/.test(f.published) ? `Put up: ${f.published}` : "",
    f.description ? `What its page says:\n${f.description}` : "",
  ].filter(Boolean).join("\n");
}

function failureWords(err: unknown): string {
  if (err instanceof WebError) return webErrorWords(err.code);
  const message = (err as { message?: unknown } | null)?.message;
  // A MediaError's sentence is written for a person (a password, a bomb, a kind we do not read).
  if ((err as { name?: unknown } | null)?.name === "MediaError" && typeof message === "string") return message;
  return "It could not be read.";
}

const aborted = (err: unknown): boolean => (err as { name?: unknown } | null)?.name === "AbortError";

export function linkMedia(d: LinkMediaDeps = {}): LinkMedia {
  const now = d.now ?? Date.now;
  const watched = new Map<string, number[]>();
  const fetchOpts = (who: LinkWho, maxBytes?: number) => ({ ...(d.fetchFn ? { fetchFn: d.fetchFn } : {}), ...(who.signal ? { signal: who.signal } : {}), ...(maxBytes ? { maxBytes } : {}) });

  const ctxOf = (who: LinkWho, chars: number): ReadCtx => ({ question: who.question, lang: who.lang ?? "en", model: who.model, budget: who.budget, chars });

  /** A file's bytes, read as an attachment is. The text is already wrapped as data by the handler. */
  async function readFile(file: Extract<Fetched, { is: "file" }>, who: LinkWho): Promise<{ ok: true; kind: string; text: string; note: string } | { ok: false; why: string }> {
    if (!file.data.length) return { ok: false, why: "There was nothing at that address." };
    if (!d.handler?.open) return { ok: false, why: "Reading a file from a link is not switched on on this server." };
    const kind = retypeFromBytes({ name: file.name }, file.data);
    const ref = { id: randomUUID(), kind, mime: file.contentType || "application/octet-stream", bytes: file.data.length, sha256: createHash("sha256").update(file.data).digest("hex"), name: file.name };
    try {
      const out = await d.handler.open({ userId: who.userId, ref, data: file.data, question: who.question }, ctxOf(who, FILE_CHARS));
      if (!out.ok) return { ok: false, why: out.note || "It could not be read." };
      return { ok: true, kind, text: out.opened.text, note: out.opened.note ?? "" };
    } catch (err) {
      if (aborted(err)) throw err;
      return { ok: false, why: failureWords(err) };
    }
  }

  /** The poster, looked at once by the vision tier. "" when there is none that can be shown. */
  async function lookAt(image: string, who: LinkWho): Promise<string> {
    if (!image) return "";
    try {
      const got = await fetchLink(image, fetchOpts(who, VISION_BYTES_MAX));
      if (got.is !== "file") return "";
      const s = sniff(got.data, got.name);
      if (s.kind !== "image" || !/^(?:jpeg|png|webp|gif)$/.test(s.format)) return "";
      const seen = await imageHandler.extract({ ref: { id: randomUUID(), kind: "image", mime: s.mime, bytes: got.data.length, sha256: "", name: "poster" }, data: got.data }, ctxOf(who, 0));
      return seen.text.trim();
    } catch (err) {
      if (aborted(err)) throw err;
      return "";
    }
  }

  function mayWatch(userId: string): boolean {
    const cap = d.daily ?? (() => { try { return getConfig().LINK_WATCH_DAILY; } catch { return 20; } })();
    if (!(cap > 0)) return false;
    const list = (watched.get(userId) ?? []).filter((at) => now() - at < DAY_MS);
    watched.delete(userId);
    if (list.length >= cap) { watched.set(userId, list); return false; }
    list.push(now());
    watched.set(userId, list);
    while (watched.size > PEOPLE_MAX) watched.delete(watched.keys().next().value!);
    return true;
  }

  function ladder(): readonly string[] {
    if (d.models) return d.models;
    try {
      const c = getConfig();
      return [...new Set([c.AGENT_VIDEO_MODEL, ...c.AGENT_VIDEO_FALLBACK_MODELS.split(",")].map((m) => m.trim()).filter(Boolean))];
    } catch { return []; }
  }

  /** A YouTube video, watched by a model that takes its address as a video. "" when nobody could, and `why` when it was not tried. */
  async function watch(p: Platform, f: LinkFacts, who: LinkWho): Promise<{ text: string; why: string }> {
    const on = d.watch ?? (() => { try { return getConfig().LINK_WATCH; } catch { return false; } })();
    if (!on || !p.youtube) return { text: "", why: "" };
    if (f.seconds && f.seconds > WATCH_SECONDS_MAX) return { text: "", why: `It is ${clock(f.seconds)} long, and a video over ${WATCH_SECONDS_MAX / 60} minutes is not watched.` };
    const models = ladder();
    if (!models.length) return { text: "", why: "" };
    if (!mayWatch(who.userId)) return { text: "", why: "Today's limit of videos watched is used up." };
    const call = d.call ?? (callModel as CallFn);
    const user = [
      { type: "text" as const, text: `Question: ${forModel(who.question).slice(0, 600)}` },
      { type: "video_url" as const, video_url: { url: p.url } },
    ];
    for (const model of models) {
      try {
        const r = await call({
          model, messages: compose("link_watch", [{ role: "user" as const, content: user }]), maxTokens: WATCH_TOKENS, purpose: "link.watch",
          userId: who.userId, budget: { maxPaise: WATCH_PAISE }, timeoutMs: WATCH_TIMEOUT_MS, ...(who.signal ? { signal: who.signal } : {}),
        }, d.gateway);
        // A model that was handed no video (a provider that does not take the address) says so, and the next one is asked.
        if (r.text.trim() && !/^\W*not watched\b/i.test(r.text.trim())) return { text: r.text.trim(), why: "" };
      } catch (err) {
        if (aborted(err)) throw err;
        // Their plan is used up: the next model would be refused the same.
        if ((err as { name?: unknown } | null)?.name === "PlanUsedUp") return { text: "", why: "Their plan is used up, so it was not watched." };
      }
    }
    return { text: "", why: "" };
  }

  /** A thing on a site: what the site says, and the most of the thing itself that could be had. */
  async function readThing(url: string, platform: Platform | null, facts: LinkFacts, who: LinkWho): Promise<LinkRead> {
    const what = `${THING[facts.kind] ?? "something"}${facts.site ? ` on ${facts.site}` : ""}`;
    const lines = factLines(facts);
    const wrap = (text: string): string => asUntrusted({ url, finalUrl: platform?.url ?? url, text, fetchedAt: now() });

    // 1. Watched.
    const seen = platform ? await watch(platform, facts, who) : { text: "", why: "" };
    if (seen.text) {
      return { ok: true, content: [`That link is ${what}. A model watched it for their question; what it wrote is below, after what the site says.`, wrap([lines, `What the model that watched it wrote:\n${seen.text}`].filter(Boolean).join("\n\n"))].join("\n") };
    }

    // 2. The thing itself, where the page hands it over as a file.
    let fileWhy = "";
    for (const f of facts.files.slice(0, 2)) {
      let got: Fetched;
      try { got = await fetchLink(f.url, fetchOpts(who, CAPS[f.kind])); } catch (err) { if (aborted(err)) throw err; fileWhy = failureWords(err); continue; }
      if (got.is !== "file") continue;
      const r = await readFile(got, who);
      if (!r.ok) { fileWhy = r.why; continue; }
      return { ok: true, content: [`That link is ${what}. Its file was read (${r.kind}); what the site says, then what is in it:`, lines ? wrap(lines) : "", r.text, r.note].filter(Boolean).join("\n") };
    }

    // 3. Its words, where the page publishes them.
    if (facts.transcript) {
      return { ok: true, content: [`That link is ${what}. It was not watched, but its page publishes its words; they are below, after what the site says.`, wrap([lines, `Its words:\n${facts.transcript}`].filter(Boolean).join("\n\n"))].join("\n") };
    }

    // 4. Only what its page says, and its poster looked at.
    const poster = facts.kind === "post" ? "" : await lookAt(facts.image, who);
    if (!lines && !poster) return { ok: false, content: `That link is ${what}, but nothing about it could be read from here. Say so, and ask them what it is about.` };
    const why = [seen.why, fileWhy].filter(Boolean).join(" ");
    const head = facts.kind === "post"
      ? `That link is ${what}. What it says is below.`
      : `That link is ${what}. NOBODY WATCHED OR HEARD IT${why ? ` (${why})` : ""}: below is only what its site says about it${poster ? ", and what its poster picture shows" : ""}. `
        + "Answer from that, say you could not play it, and do not describe what happens in it.";
    return { ok: true, content: [head, wrap([lines, poster ? `Its poster picture shows:\n${poster}` : ""].filter(Boolean).join("\n\n"))].join("\n") };
  }

  return {
    async read(url, who, o = {}) {
      try {
        const platform = platformOf(url);
        if (platform) {
          const g = await linkFacts(url, fetchOpts(who)).catch((err: unknown) => { if (aborted(err)) throw err; return null; });
          if (g?.file) {
            const r = await readFile(g.file, who);
            return r.ok ? { ok: true, content: [`That link is a file (${r.kind}). What is in it:`, r.text, r.note].filter(Boolean).join("\n") } : { ok: false, content: r.why };
          }
          const facts: LinkFacts = g?.facts ?? { site: platform.name, kind: platform.kind, title: "", author: "", description: "", published: "", image: "", files: [], transcript: "", oembed: "" };
          return await readThing(url, platform, facts, who);
        }

        if (!o.sure && !fileHint(url)) return null;
        const got = await fetchLink(url, fetchOpts(who));
        if (got.is === "file") {
          const r = await readFile(got, who);
          return r.ok ? { ok: true, content: [`That link is a file (${r.kind}). What is in it:`, r.text, r.note].filter(Boolean).join("\n") } : { ok: false, content: r.why };
        }
        // It ended like a file and is a page after all: one with media on it is read as that, any other as a page.
        let facts = mediaIn(got.html, got.finalUrl);
        if (!facts.files.length && !facts.transcript && facts.kind !== "video" && facts.kind !== "audio") return null;
        if (facts.oembed) {
          const card = await oembed(facts.oembed, fetchOpts(who));
          if (card) facts = { ...facts, title: facts.title || card.title || "", author: facts.author || card.author || "", site: facts.site || card.site || "", image: facts.image || card.image || "" };
        }
        return await readThing(url, null, facts, who);
      } catch (err) {
        if (aborted(err)) throw err;
        return { ok: false, content: failureWords(err) };
      }
    },
  };
}
