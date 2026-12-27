/**
 * PICTURES AND VIDEO FROM OPENROUTER: the one key the server already has reaches every model a film uses (docs/cinema.md "Models").
 *
 *   images   POST /api/v1/images          synchronous; the picture comes back as base64 (`data[].b64_json`), the cost in `usage.cost`
 *   videos   POST /api/v1/videos          a job: 202 { id, polling_url }; GET /api/v1/videos/:id until `completed` (or failed, cancelled,
 *                                         expired); the clip from `unsigned_urls[0]` (OpenRouter's own address, with the key), the cost in
 *                                         `usage.cost`. A generation that fails is not billed.
 *   lists    GET /api/v1/videos/models, GET /api/v1/images/models: what each model takes and costs (models.ts, imageModels.ts), read at
 *            most every LIST_TTL_MS and kept when a read fails, so a hiccup at OpenRouter never empties the catalog
 *
 * Everything goes through the server's own fetch, which asks the person's AI consent first for OpenRouter's host (privacy/aiGate.ts
 * installAiFetchGuard): the service runs a film's steps as its owner (asPerson). Reference images and first frames are sent as data URLs,
 * never as links to our storage, so nothing of a person's is left at an address. Nothing here logs a prompt, a picture or a URL.
 */
import { getConfig } from "../config.js";
import { mediaNote, noteCall, noteEnded, noteIfFails, noteStarted, noteWhenDone } from "../insights/calls.js";
import { imageCatalog, parseImageLive, type CatalogImageModel } from "./imageModels.js";
import { allJobs, catalog, parseLive, type CatalogModel, type JobModel } from "./models.js";
import type { Aspect } from "./types.js";

export const BASE = "https://openrouter.ai/api/v1";
export const LIST_TTL_MS = 6 * 3_600_000;
/** The largest clip we take: a 30-second 1080p clip is far under it. */
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export class MediaError extends Error {
  constructor(public readonly code: "bad_request" | "no_credit" | "busy" | "gone" | "upstream" | "failed" | "too_big", message: string, public readonly status = 502) {
    super(message);
    this.name = "MediaError";
  }
}

export function headers(json = true): Record<string, string> {
  const c = getConfig();
  return {
    Authorization: `Bearer ${c.OPENROUTER_API_KEY}`,
    "HTTP-Referer": c.OPENROUTER_APP_URL,
    "X-Title": c.OPENROUTER_APP_NAME,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

async function call(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<unknown> {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { ...headers(init.body !== undefined), ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(init.timeoutMs ?? 60_000) });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) throw fromStatus(res.status, body);
  return body;
}

export function fromStatus(status: number, body: unknown): MediaError {
  const msg = (body as { error?: { message?: unknown } } | null)?.error?.message;
  const said = typeof msg === "string" ? msg.slice(0, 300) : `OpenRouter answered ${status}`;
  if (status === 400 || status === 422) return new MediaError("bad_request", said, 400);
  if (status === 402) return new MediaError("no_credit", "The generation service is out of credit.", 503);
  if (status === 429) return new MediaError("busy", "The generation service is busy; trying again shortly.", 503);
  if (status === 404) return new MediaError("gone", said, 404);
  return new MediaError("upstream", said, 502);
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The model lists.

interface Lists { video: CatalogModel[]; image: CatalogImageModel[]; jobs: JobModel[]; at: number }
let lists: Lists | null = null;
let reading: Promise<Lists> | null = null;

/** The models we use today, read again when older than LIST_TTL_MS; the last good lists when a read fails. */
export async function liveModels(now = Date.now()): Promise<Lists> {
  if (lists && now - lists.at < LIST_TTL_MS) return lists;
  reading ??= (async () => {
    try {
      const [v, i] = await Promise.all([call("/videos/models", { timeoutMs: 20_000 }), call("/images/models", { timeoutMs: 20_000 })]);
      const live = parseLive(v);
      const next = { video: catalog(live), image: imageCatalog(parseImageLive(i)), jobs: allJobs(live), at: now };
      if (next.video.length || !lists) lists = next;
      else lists = { ...lists, at: now };
    } catch (err) {
      // Said out loud: an empty catalog makes every still and every take fail with nothing to go on, and the reason - a key the config
      // would not accept, a provider down, a network rule - is only knowable here.
      console.warn(`[cinema] the model catalog could not be read: ${err instanceof Error ? `${err.name}: ${err.message.slice(0, 200)}` : "error"}`);
      lists = lists ? { ...lists, at: now - LIST_TTL_MS + 300_000 } : { video: [], image: [], jobs: [], at: now - LIST_TTL_MS + 60_000 };
    } finally {
      reading = null;
    }
    return lists!;
  })();
  return reading;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Images.

export interface ImageOut { bytes: Buffer; type: string; usd: number }

export const dataUrl = (bytes: Buffer, type: string): string => `data:${type};base64,${bytes.toString("base64")}`;

/** One picture. `refs` are data URLs, in the order the prompt names them. */
export async function makeImage(o: { model: string; prompt: string; aspect: string; refs?: string[]; resolution?: string; format?: "png" | "jpeg" | "svg"; background?: "transparent" }): Promise<ImageOut> {
  const body = {
    model: o.model,
    prompt: o.prompt,
    n: 1,
    ...(o.aspect ? { aspect_ratio: o.aspect } : {}),
    ...(o.resolution ? { resolution: o.resolution } : {}),
    ...(o.format ? { output_format: o.format } : {}),
    ...(o.background ? { background: o.background } : {}),
    ...(o.refs?.length ? { input_references: o.refs.map((url) => ({ type: "image_url", image_url: { url } })) } : {}),
  };
  // The team's call log (insights/calls.ts): the model, how the try ended, what it cost. Never the prompt or the picture.
  const t0 = Date.now();
  const r = (await noteIfFails(call("/images", { method: "POST", body: JSON.stringify(body), timeoutMs: 180_000 }), mediaNote("image", o.model))) as {
    data?: { b64_json?: unknown; media_type?: unknown }[];
    usage?: { cost?: unknown };
  } | null;
  const first = r?.data?.[0];
  noteCall({ ...mediaNote("image", o.model), outcome: typeof first?.b64_json === "string" && first.b64_json ? "ok" : "empty", usd: typeof r?.usage?.cost === "number" ? r.usage.cost : 0, ms: Date.now() - t0 });
  if (!first || typeof first.b64_json !== "string" || !first.b64_json) throw new MediaError("failed", "The picture did not come back.");
  return {
    bytes: Buffer.from(first.b64_json, "base64"),
    type: typeof first.media_type === "string" ? first.media_type : "image/png",
    usd: typeof r?.usage?.cost === "number" ? r.usage.cost : 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Video.

export interface VideoAsk {
  model: string;
  prompt: string;
  /** The length to render, or 0 to let the model take it from what it is given (an edit, a lip sync, an enlargement). */
  seconds: number;
  /** The resolution to render, or "" for the model's own. */
  res: string;
  /** The shape to render, or "" to leave it as whatever the model is given (an edit must not re-frame the shot). */
  aspect: Aspect | "";
  /** The opening frame (a data URL). Empty for a job that works on a clip and needs no still. */
  first: string;
  /** The closing frame, for a shot that continues the one before and lands on its own still. */
  last?: string | null;
  audio: boolean;
  seed?: number;
  /**
   * A clip to work on rather than a still, for the one-job models (models.ts JOBS). `job` is an OpenRouter job of ours that made the clip:
   * it is already there, so nothing of the person's leaves our hands and nothing is uploaded. `url` is an address, for a model that takes
   * one instead. OpenRouter documents both fields but does not say which models read them, so every caller carries on without the job when
   * it is refused.
   */
  source?: { job: string } | { url: string } | null;
  /** Our own recording, as a data URL, for a model that moves a mouth with it. */
  voice?: string | null;
  /** What is wanted of a model that does more than one thing with a clip (its `supported_tasks`). Absent: left to the model. */
  task?: "edit";
  /** An enlargement, for an upscale model. */
  upscale?: { factor: number; creativity?: number } | null;
}

type Ref = { type: "image_url"; image_url: { url: string } } | { type: "audio_url"; audio_url: { url: string } } | { type: "video_url"; video_url: { url: string } };

/**
 * The request for a take. Normally the still goes as `frame_images` and that is all. For a job that works on a clip, what it is given goes
 * as `input_references` instead, because `frame_images` takes precedence at OpenRouter and would have the rest ignored; a clip of ours is
 * named by the job that made it (`previous_job_id`) in preference to any address.
 */
export function videoBody(a: VideoAsk): Record<string, unknown> {
  const refs: Ref[] = [];
  if (a.voice) refs.push({ type: "audio_url", audio_url: { url: a.voice } });
  if (a.source && "url" in a.source) refs.push({ type: "video_url", video_url: { url: a.source.url } });
  const asRefs = refs.length > 0;
  if (asRefs && a.first) refs.unshift({ type: "image_url", image_url: { url: a.first } });
  const frames = asRefs || !a.first
    ? []
    : [
      { type: "image_url", image_url: { url: a.first }, frame_type: "first_frame" },
      ...(a.last ? [{ type: "image_url", image_url: { url: a.last }, frame_type: "last_frame" }] : []),
    ];
  return {
    model: a.model,
    ...(a.task ? { task: a.task } : {}),
    ...(a.prompt ? { prompt: a.prompt } : {}),
    ...(a.seconds > 0 ? { duration: a.seconds } : {}),
    ...(a.res ? { resolution: a.res } : {}),
    ...(a.aspect ? { aspect_ratio: a.aspect } : {}),
    ...(frames.length ? { frame_images: frames } : {}),
    ...(refs.length ? { input_references: refs } : {}),
    ...(a.source && "job" in a.source ? { previous_job_id: a.source.job } : {}),
    ...(a.upscale ? { upscale_factor: a.upscale.factor, ...(typeof a.upscale.creativity === "number" ? { creativity: a.upscale.creativity } : {}) } : {}),
    ...(a.source || a.voice || a.upscale ? {} : { generate_audio: a.audio }),
    ...(typeof a.seed === "number" ? { seed: a.seed } : {}),
  };
}

/** Starts a take. Its job id is what `videoStatus` asks about. */
export async function startVideo(a: VideoAsk): Promise<string> {
  // The team's call log (insights/calls.ts): a take that did not start is noted now; one that did is noted when videoStatus hears how it ended.
  const r = (await noteIfFails(call("/videos", { method: "POST", body: JSON.stringify(videoBody(a)), timeoutMs: 90_000 }), mediaNote("video", a.model))) as { id?: unknown } | null;
  noteStarted(r?.id, mediaNote("video", a.model));
  if (!r || typeof r.id !== "string" || !r.id) throw new MediaError("failed", "The take did not start.");
  return r.id;
}

export type VideoState =
  | { status: "running" }
  | { status: "done"; url: string; usd: number | null }
  | { status: "failed"; error: string };

/** How a take is going. An unknown job (404) is a failed take: the provider has forgotten it. */
export async function videoStatus(job: string): Promise<VideoState> {
  let r: { status?: unknown; unsigned_urls?: unknown; urls?: unknown; usage?: { cost?: unknown }; error?: unknown } | null;
  try {
    r = (await call(`/videos/${encodeURIComponent(job)}`, { timeoutMs: 30_000 })) as typeof r;
  } catch (err) {
    if (err instanceof MediaError && err.code === "gone") noteEnded(job, { outcome: "failed", status: 404 });
    if (err instanceof MediaError && err.code === "gone") return { status: "failed", error: "The take was lost at the provider." };
    throw err;
  }
  const status = typeof r?.status === "string" ? r.status : "";
  if (status === "completed") {
    const list = [r?.unsigned_urls, r?.urls].find((u) => Array.isArray(u) && typeof u[0] === "string") as string[] | undefined;
    noteEnded(job, { outcome: list ? "ok" : "empty", usd: typeof r?.usage?.cost === "number" ? r.usage.cost : 0 });
    if (!list) return { status: "failed", error: "The take finished without a clip." };
    return { status: "done", url: list[0]!, usd: typeof r?.usage?.cost === "number" ? r.usage.cost : null };
  }
  if (status === "failed" || status === "cancelled" || status === "expired") {
    noteEnded(job, { outcome: status === "failed" ? "failed" : status === "cancelled" ? "stopped" : "timeout" });
    const e = typeof r?.error === "string" ? r.error : (r?.error as { message?: unknown } | undefined)?.message;
    return { status: "failed", error: typeof e === "string" && e ? e.slice(0, 200) : `The take ${status}.` };
  }
  return { status: "running" };
}

/** The finished clip's bytes. OpenRouter's own address takes the key; a signed storage address takes nothing. */
export async function fetchVideo(url: string): Promise<Buffer> {
  const own = url.startsWith(`${BASE}/`) || url.startsWith("/api/v1/");
  const full = url.startsWith("/") ? `https://openrouter.ai${url}` : url;
  if (!full.startsWith("https://")) throw new MediaError("upstream", "The clip could not be fetched.");
  const res = await fetch(full, { headers: own ? headers(false) : {}, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new MediaError("upstream", `The clip could not be fetched (${res.status}).`);
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_VIDEO_BYTES) throw new MediaError("too_big", "The clip is too big to keep.");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_VIDEO_BYTES) throw new MediaError("too_big", "The clip is too big to keep.");
  return bytes;
}

/**
 * SOUND OUT. Lyria answers only as a stream: asked for sound without `stream: true`, OpenRouter refuses with a 400 ("Audio output requires
 * stream: true"), which a live run found - the music and the sounds had never worked. The stream is server-sent events; the sound arrives
 * as base64 in the deltas' `audio.data` (an MP3, ID3 and all, in one or a few pieces), and the cost in the last event's `usage`. The whole
 * answer is read and then parsed: a 30-second clip is well under a megabyte, and nothing is gained by playing it as it comes.
 */
export function parseAudioStream(text: string): { bytes: Buffer; usd: number | null } | null {
  const parts: Buffer[] = [];
  let usd: number | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    let ev: { choices?: { delta?: { audio?: { data?: unknown } } }[]; usage?: { cost?: unknown } };
    try {
      ev = JSON.parse(payload) as typeof ev;
    } catch {
      continue;
    }
    if (typeof ev.usage?.cost === "number") usd = ev.usage.cost;
    for (const c of ev.choices ?? []) {
      const d = c.delta?.audio?.data;
      if (typeof d === "string" && d) parts.push(Buffer.from(d, "base64"));
    }
  }
  const bytes = Buffer.concat(parts);
  return bytes.length ? { bytes, usd } : null;
}

/** soundOut, and how the try ended on the team's call log (insights/calls.ts): the model, what it cost, or that no sound came. Never the words asked. */
const notedSound = (model: string, words: string, fallbackUsd: number): Promise<{ bytes: Buffer; usd: number } | null> =>
  noteWhenDone(soundOut(model, words, fallbackUsd), mediaNote("sound", model), (out) => (out ? { usd: out.usd } : { outcome: "empty" }));

async function soundOut(model: string, words: string, fallbackUsd: number): Promise<{ bytes: Buffer; usd: number } | null> {
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: headers(true),
    signal: AbortSignal.timeout(180_000),
    body: JSON.stringify({ model, modalities: ["text", "audio"], stream: true, messages: [{ role: "user", content: words }] }),
  });
  const text = await res.text();
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    throw fromStatus(res.status, body);
  }
  const out = parseAudioStream(text);
  return out ? { bytes: out.bytes, usd: out.usd ?? fallbackUsd } : null;
}

/**
 * A SOUND THAT IS NOT MUSIC: the room a film is in, or the sound of what is seen in a shot. The same model makes it, told plainly that it
 * is not being asked for music - what comes back otherwise is a tune, and a tune under a tune is a mess. Null when it gives none.
 */
export function makeSound(prompt: string, seconds: number): Promise<{ bytes: Buffer; usd: number } | null> {
  return notedSound("google/lyria-3-clip-preview", `Sound design, not music. No melody, no instruments, no singing, no speech. About ${Math.round(seconds)} seconds of: ${prompt}`, 0.04);
}

/**
 * Music: one piece from Lyria. The clip model always gives about thirty seconds (a live run: 30.8 s of MP3 asked for 20), which the cut
 * trims or loops; a film longer than that is scored by the pro model in one piece, so the music does not repeat under it.
 */
export function makeMusic(prompt: string, seconds: number): Promise<{ bytes: Buffer; usd: number } | null> {
  const model = seconds > 30 ? "google/lyria-3-pro-preview" : "google/lyria-3-clip-preview";
  return notedSound(model, `Instrumental film score, no vocals, about ${Math.round(seconds)} seconds: ${prompt}`, 0.04);
}

/** A short song or tune of about thirty seconds, from words. Longer ones, and ones to be changed afterwards, are the song model's (edit/songs.ts). */
export function makeSong(o: { style: string; lyrics?: string; instrumental?: boolean; seconds: number }): Promise<{ bytes: Buffer; usd: number } | null> {
  const how = o.instrumental ? "An instrumental piece, no vocals." : o.lyrics ? `A finished song with a singer. Sing exactly these lyrics:\n${o.lyrics}\n` : "A finished song with a singer and lyrics that suit it.";
  return soundOut("google/lyria-3-clip-preview", `${how} About ${Math.round(o.seconds)} seconds. Style: ${o.style}`, 0.04);
}
