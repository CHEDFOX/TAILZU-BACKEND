/**
 * THE SONG MODEL: one door (SongMaker) that songs are made and changed through, so another maker can stand behind it later and nothing
 * else changes. Lyria 4 stands behind it today, reached one of two ways:
 *
 *   openrouter   the key the server already has. Songs are made. Changing them needs what Lyria calls the song's signature, which
 *                OpenRouter's documentation does not say it passes on, so it is off until scripts/song-check.ts has shown it does
 *                (SONG_EDIT_OPENROUTER)
 *   google       Google's own address, with GEMINI_API_KEY. Songs are made and changed, as its documentation describes
 *
 * THE MEMORY. Lyria keeps nothing between two requests: with each song it hands back a sealed copy of how it was made, and takes it back
 * with the next change, which is how a sung song can be changed at all. We keep that as a file beside the version it belongs to, read by
 * nobody but the maker that wrote it. A recording without one can be changed only when nobody sings in it: Google refuses voices.
 *
 * Every make and every change is one paid request; one that is refused is not paid for. Nothing here logs a word, a song or its memory.
 */
import { getConfig } from "../../config.js";
import { BASE, fromStatus, headers, MediaError } from "../openrouter.js";
import { makeWords, type SongAsk } from "./songWords.js";

export const SONG_USD = 0.1;
/** Five minutes of song can take this long. */
const TIMEOUT_MS = 300_000;
/** A five-minute song with its memory is well under it. */
const MAX_BYTES = 60 * 1024 * 1024;

export interface SongOut {
  bytes: Buffer;
  type: string;
  usd: number;
  /** What the model wrote with it: its sections, their times and the lyrics. */
  plan: string;
  memory: Buffer | null;
}
export interface SongChange { ask: string; /** How the song was made, where we have it; else the recording itself. */ memory?: Buffer; sound?: { bytes: Buffer; type: string } }
export interface SongMaker {
  /** Whether songs can be changed here, not only made. */
  changes: boolean;
  make(o: SongAsk): Promise<SongOut>;
  change(o: SongChange): Promise<SongOut>;
}

/** The model would not: `voice`, a recording with singing in it; `words`, something in the words (an artist, a known song or its lyrics). */
export class SongRefused extends Error {
  constructor(public readonly why: "voice" | "words") { super("The song model refused."); this.name = "SongRefused"; }
}

type Fetch = typeof fetch;
const NOTHING = (): MediaError => new MediaError("failed", "The song didn't come back.");
const plain = (s: string): string => s.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
const json = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };

async function send(doFetch: Fetch, url: string, head: Record<string, string>, body: unknown): Promise<string> {
  const res = await doFetch(url, { method: "POST", headers: head, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error", body: JSON.stringify(body) });
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new MediaError("too_big", "The song is too big to keep.");
  const text = await res.text();
  if (!res.ok) throw fromStatus(res.status, json(text));
  return text;
}

// ---------------------------------------------------------------------------------------------------------------------- google

interface Part { text?: string; inlineData?: { mimeType?: string; data?: string }; thoughtSignature?: string }

/** Google's answer: words and one sound, in any order. No sound means it was refused, and says why. */
export function readGoogle(body: unknown, sent: "voice" | "words"): SongOut {
  const b = (body ?? {}) as { candidates?: { content?: { parts?: Part[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
  const one = b.candidates?.[0];
  const parts = one?.content?.parts ?? [];
  const sound = parts.find((p) => p.inlineData?.data);
  if (!sound) {
    if (b.promptFeedback?.blockReason) throw new SongRefused(sent);
    if (one?.finishReason && !["STOP", "MAX_TOKENS", "OTHER", "FINISH_REASON_UNSPECIFIED"].includes(one.finishReason)) throw new SongRefused("words");
    throw NOTHING();
  }
  return {
    bytes: Buffer.from(sound.inlineData!.data!, "base64"), type: sound.inlineData!.mimeType || "audio/mpeg", usd: SONG_USD,
    plan: plain(parts.map((p) => p.text ?? "").filter(Boolean).join("\n")),
    memory: sound.thoughtSignature ? Buffer.from(JSON.stringify(sound)) : null,
  };
}

export function googleSongs(o: { key: string; model: string; fetch?: Fetch }): SongMaker {
  const ask = async (parts: unknown[], sent: "voice" | "words"): Promise<SongOut> =>
    readGoogle(json(await send(o.fetch ?? fetch, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.model.replace(/^google\//, ""))}:generateContent`,
      { "x-goog-api-key": o.key, "Content-Type": "application/json" }, { contents: [{ parts }] })), sent);
  return {
    changes: true,
    make: (s) => ask([{ text: makeWords(s) }], "words"),
    change: (c) => {
      const had = c.memory ? json(c.memory.toString("utf8")) : { inlineData: { mimeType: c.sound!.type, data: c.sound!.bytes.toString("base64") } };
      if (!had) throw NOTHING();
      return ask([had, { text: c.ask }], c.memory ? "words" : "voice");
    },
  };
}

// ------------------------------------------------------------------------------------------------------------------ openrouter

interface Detail { type?: string; data?: string; index?: number; [k: string]: unknown }
interface Kept { ask: string; words: string; id?: string; sound: string; details: Detail[] }

/**
 * A song as OpenRouter streams it: the sound and the words in pieces, and anything sealed that came with them (`reasoning_details`), put
 * back together as it was. Its documentation says a sealed piece can arrive blanked out ("[REDACTED]"): that is no memory at all.
 */
export function readSong(text: string): { bytes: Buffer; usd: number | null; words: string; id: string; details: Detail[]; stopped: string } {
  const sound: Buffer[] = [], details: Detail[] = [];
  let usd: number | null = null, words = "", id = "", stopped = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const ev = json(line.slice(5).trim()) as { error?: { code?: unknown }; usage?: { cost?: unknown }; choices?: { finish_reason?: unknown; delta?: { content?: unknown; audio?: { id?: unknown; data?: unknown; transcript?: unknown }; reasoning_details?: unknown } }[] } | null;
    if (!ev || typeof ev !== "object") continue;
    if (ev.error) throw fromStatus(Number(ev.error.code) || 502, ev);
    if (typeof ev.usage?.cost === "number") usd = ev.usage.cost;
    for (const c of ev.choices ?? []) {
      if (typeof c.finish_reason === "string") stopped = c.finish_reason;
      const d = c.delta;
      if (typeof d?.content === "string") words += d.content;
      if (typeof d?.audio?.transcript === "string") words += d.audio.transcript;
      if (typeof d?.audio?.id === "string") id ||= d.audio.id;
      if (typeof d?.audio?.data === "string" && d.audio.data) sound.push(Buffer.from(d.audio.data, "base64"));
      for (const x of Array.isArray(d?.reasoning_details) ? (d.reasoning_details as Detail[]) : []) {
        if (typeof x?.data !== "string" || !x.data || x.data === "[REDACTED]") continue;
        const same = x.index === undefined ? undefined : details.find((y) => y.index === x.index && y.type === x.type);
        if (same) same.data += x.data; else details.push({ ...x });
      }
    }
  }
  return { bytes: Buffer.concat(sound), usd, words: plain(words), id, details, stopped };
}

export function openrouterSongs(o: { model: string; changes: boolean; fetch?: Fetch }): SongMaker {
  const ask = async (messages: unknown[], said: string, sent: "voice" | "words"): Promise<SongOut> => {
    const r = readSong(await send(o.fetch ?? fetch, `${BASE}/chat/completions`, headers(), { model: o.model, modalities: ["text", "audio"], stream: true, messages }));
    if (!r.bytes.length) throw r.stopped === "content_filter" ? new SongRefused(sent) : NOTHING();
    const kept: Kept = { ask: said, words: r.words, ...(r.id ? { id: r.id } : {}), sound: r.bytes.toString("base64"), details: r.details };
    return { bytes: r.bytes, type: "audio/mpeg", usd: r.usd ?? SONG_USD, plan: r.words, memory: o.changes && r.details.length ? Buffer.from(JSON.stringify(kept)) : null };
  };
  return {
    changes: o.changes,
    make: (s) => { const said = makeWords(s); return ask([{ role: "user", content: said }], said, "words"); },
    change: (c) => {
      if (!c.memory) {
        const format = c.sound!.type === "audio/wav" ? "wav" : "mp3";
        return ask([{ role: "user", content: [{ type: "text", text: c.ask }, { type: "input_audio", input_audio: { data: c.sound!.bytes.toString("base64"), format } }] }], c.ask, "voice");
      }
      const k = json(c.memory.toString("utf8")) as Kept | null;
      if (!k?.details) throw NOTHING();
      return ask([
        { role: "user", content: k.ask },
        { role: "assistant", content: k.words, audio: { ...(k.id ? { id: k.id } : {}), data: k.sound }, reasoning_details: k.details },
        { role: "user", content: c.ask },
      ], c.ask, "words");
    },
  };
}

/** The one this server is set up for. */
export function songsFromConfig(): SongMaker {
  const c = getConfig();
  return c.GEMINI_API_KEY ? googleSongs({ key: c.GEMINI_API_KEY, model: c.SONG_MODEL }) : openrouterSongs({ model: c.SONG_MODEL, changes: c.SONG_EDIT_OPENROUTER });
}
