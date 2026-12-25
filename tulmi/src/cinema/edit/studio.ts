/**
 * THE MUSIC STUDIO: ACE-Step 1.5 (MIT, open weights), on a machine of the owner's own with a graphics card (docs/edit.md says how to run
 * it). It sings, and it edits a song from the inside, which no hosted model we have does: a part made again in place with new words, the
 * same tune in another style, more of a song at its end, one more instrument, a band round a bare voice.
 *
 * Its own API: POST /release_task (the song as a file with it) gives a task; POST /query_result says how it is going; the sound is
 * fetched from /v1/audio. Only MUSIC_STUDIO_URL is ever called: an address in an answer is read for its path alone. Nothing about the
 * song or its words is logged.
 *
 *   studioFromConfig()   the studio, or null when MUSIC_STUDIO_URL is not set
 */
import { getConfig } from "../../config.js";
import { MediaError } from "../openrouter.js";
import { extOf } from "../media.js";

/** What the model takes in one go, in seconds: a whole song, and a part made again inside one. */
export const MAX_SONG_SECONDS = 600;
export const MIN_SECTION_SECONDS = 3;
export const MAX_SECTION_SECONDS = 90;
const MAX_BYTES = 200 * 1024 * 1024;

export interface StudioAsk {
  task: "song" | "section" | "cover" | "layer" | "band";
  /** How it should sound. */
  style: string;
  lyrics?: string;
  instrumental?: boolean;
  /** A new song's length. */
  seconds?: number;
  source?: { bytes: Buffer; type: string };
  from?: number;
  to?: number;
  /** cover: how close it stays to the original, 0 to 1. */
  close?: number;
  /** layer: which instrument (ops.ts TRACKS). */
  track?: string;
}

export type StudioState = { status: "running" } | { status: "done"; path: string } | { status: "failed" };

export interface Studio {
  start(a: StudioAsk): Promise<string>;
  state(id: string): Promise<StudioState>;
  fetch(path: string): Promise<{ bytes: Buffer; type: string }>;
}

/** What is sent for each task, as the API's own fields (pure). */
export function studioFields(a: StudioAsk, models: { fast: string; base: string }): Record<string, string> {
  const base = a.task === "layer" || a.task === "band";
  const f: Record<string, string> = {
    prompt: a.style.slice(0, 512),
    lyrics: a.lyrics ? a.lyrics.slice(0, 4096) : a.task === "song" || base ? "[Instrumental]" : "",
    vocal_language: "unknown",
    audio_format: "flac",
    batch_size: "1",
    model: base ? models.base : models.fast,
    inference_steps: base ? "50" : "8",
  };
  // A song with a singer and no words of theirs: the studio's own writer makes them from what the song should be.
  if (a.task === "song" && !a.lyrics && !a.instrumental) return { ...f, prompt: "", lyrics: "", sample_query: a.style.slice(0, 512), task_type: "text2music", audio_duration: String(Math.round(Math.min(MAX_SONG_SECONDS, Math.max(10, a.seconds ?? 120)))), thinking: "true" };
  if (a.task === "song") return { ...f, task_type: "text2music", audio_duration: String(Math.round(Math.min(MAX_SONG_SECONDS, Math.max(10, a.seconds ?? 120)))), thinking: "true" };
  if (a.task === "section") return { ...f, task_type: "repaint", repainting_start: String(a.from ?? 0), repainting_end: String(a.to ?? -1), chunk_mask_mode: "explicit" };
  if (a.task === "cover") return { ...f, task_type: "cover", audio_cover_strength: String(a.close ?? 0.6) };
  if (a.task === "layer") return { ...f, task_type: "lego", instruction: `Generate the ${a.track} track based on the audio context:`, repainting_start: "0", repainting_end: "-1" };
  return { ...f, task_type: "complete", instruction: "Complete the input track with drums, bass, guitar, keyboard:" };
}

/** The answer about one task (pure). Its `result` is JSON inside a string. */
export function readStudioState(body: unknown): StudioState {
  const row = ((body as { data?: unknown } | null)?.data as { status?: unknown; result?: unknown }[] | undefined)?.[0];
  if (!row) return { status: "failed" };
  const status = Number(row.status);
  if (status === 0) return { status: "running" };
  if (status !== 1) return { status: "failed" };
  let list: unknown = row.result;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { return { status: "failed" }; } }
  const file = (Array.isArray(list) ? (list[0] as { file?: unknown } | undefined) : (list as { file?: unknown } | null))?.file;
  return typeof file === "string" && file ? { status: "done", path: file } : { status: "failed" };
}

export function makeStudio(o: { url: string; key?: string; fast: string; base: string; fetch?: typeof fetch }): Studio {
  const root = o.url.replace(/\/+$/, "");
  const go = o.fetch ?? fetch;
  const auth: Record<string, string> = o.key ? { Authorization: `Bearer ${o.key}` } : {};
  const call = async (path: string, init: RequestInit, timeoutMs: number): Promise<Response> => {
    let res: Response;
    try {
      res = await go(`${root}${path}`, { ...init, redirect: "error", headers: { ...auth, ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new MediaError("upstream", "The music studio could not be reached.", 502);
    }
    if (res.status === 429) throw new MediaError("busy", "The music studio is busy.", 503);
    if (!res.ok) throw new MediaError(res.status >= 500 ? "upstream" : "failed", `The music studio answered ${res.status}.`, 502);
    return res;
  };
  return {
    async start(a) {
      const form = new FormData();
      for (const [k, v] of Object.entries(studioFields(a, o))) if (v !== "") form.set(k, v);
      if (a.source) form.set("src_audio", new Blob([new Uint8Array(a.source.bytes)], { type: a.source.type }), `song.${extOf(a.source.type)}`);
      const j = (await (await call("/release_task", { method: "POST", body: form }, 180_000)).json().catch(() => null)) as { data?: { task_id?: unknown } } | null;
      if (typeof j?.data?.task_id !== "string" || !j.data.task_id) throw new MediaError("failed", "The music studio did not start.");
      return j.data.task_id;
    },
    async state(id) {
      const r = await call("/query_result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ task_id_list: [id] }) }, 30_000);
      return readStudioState(await r.json().catch(() => null));
    },
    async fetch(path) {
      const u = new URL(path, `${root}/`);
      if (u.pathname !== "/v1/audio" && !u.pathname.endsWith("/v1/audio")) throw new MediaError("failed", "The music studio gave no sound.");
      const r = await call(`/v1/audio${u.search}`, {}, 180_000);
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length < 200 || bytes.length > MAX_BYTES) throw new MediaError("failed", "The music studio gave no sound.");
      return { bytes, type: "audio/flac" };
    },
  };
}

export function studioFromConfig(): Studio | null {
  const c = getConfig();
  return c.MUSIC_STUDIO_URL ? makeStudio({ url: c.MUSIC_STUDIO_URL, ...(c.MUSIC_STUDIO_KEY ? { key: c.MUSIC_STUDIO_KEY } : {}), fast: c.MUSIC_STUDIO_MODEL, base: c.MUSIC_STUDIO_BASE_MODEL }) : null;
}
