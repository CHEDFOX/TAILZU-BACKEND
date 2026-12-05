/**
 * SUBTITLES (docs/subtitles.md): in the cinema bot, a person gives a recording or a video and a language, and gets subtitles timed to the
 * words, as files that go into any editor, player or platform, and for a video, the video with them as tracks and drawn in.
 *
 *   types.ts     the row and the plan
 *   cues.ts      the subtitler's craft: words into cues, the timing, the lines, the files (pure)
 *   ask.ts       the proofreader and the translator (models)
 *   render.ts    ffmpeg: the picture's shape, subtitle tracks, subtitles drawn in
 *   service.ts   SubtitleService: one job from the upload to the files, step by step, resumable
 *
 *   createSubtitleService(media, cinema)   the service, or null when there is no media service or no cinema bot here
 */
import { spaceTable } from "../../botsBots/spaceRows.js";
import { getConfig } from "../../config.js";
import { botTopic } from "../../live/topics.js";
import { livePublish } from "../../live/writes.js";
import type { MediaService } from "../../media/service.js";
import { aiAllowedFor, asPerson } from "../../privacy/aiGate.js";
import { pushEngine } from "../../push/index.js";
import { chargeUsd } from "../../usage/cost.js";
import { enforceQuota } from "../../usage/metering.js";
import { thinkAs } from "../index.js";
import { subsKey } from "../media.js";
import { BASE } from "../openrouter.js";
import type { CinemaService } from "../service.js";
import { CINEMA_SLUG } from "../types.js";
import { transcribe } from "../dub/audio.js";
import { dubModels } from "../dub/index.js";
import { DEFAULT_PRICES } from "../dub/script.js";
import * as dubSound from "../dub/sound.js";
import * as render from "./render.js";
import { SubtitleService } from "./service.js";
import type { SubRow } from "./types.js";

export { SubtitleService, SubError, subKeysOf, MAX_AUDIO_SECONDS, MAX_VIDEO_SECONDS } from "./service.js";
export { SUB_STEPS, SUBS_TOPIC, type SubRow, type SubPlan, type SubStep } from "./types.js";

let priced: { at: number; usd: number } | null = null;
/** What the first recogniser costs a second, from OpenRouter's list, read at most every six hours. */
async function sttPerSecond(now = Date.now()): Promise<number> {
  if (priced && now - priced.at < 6 * 3_600_000) return priced.usd;
  const model = dubModels().stt[0];
  const r = await fetch(`${BASE}/models?output_modalities=transcription`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const j = r?.ok ? ((await r.json().catch(() => null)) as { data?: { id?: string; pricing?: { prompt?: string } }[] } | null) : null;
  const n = Number(j?.data?.find((x) => x.id === model)?.pricing?.prompt);
  priced = { at: now, usd: n > 0 ? n : DEFAULT_PRICES.sttPerSecond };
  return priced.usd;
}

let shared: SubtitleService | null = null;
/** The subtitle service this server made, for the account's delete; null when there is none. */
export const subtitleService = (): SubtitleService | null => shared;

export function createSubtitleService(media: MediaService | null, cinema: CinemaService | null): SubtitleService | null {
  if (!media || !cinema) return null;
  const cfg = getConfig();
  const svc = new SubtitleService({
    table: spaceTable<SubRow>("cinema_subtitles"),
    source: async (ownerId, mediaId) => {
      const item = await media.store.get(ownerId, mediaId, { light: true }).catch(() => null);
      if (!item || (item.kind !== "video" && item.kind !== "audio")) return null;
      const data = await media.bytesOf(item).catch(() => null);
      return data ? { data, name: item.name, ext: item.format || (item.kind === "video" ? "mp4" : "mp3"), kind: item.kind } : null;
    },
    files: { put: (k, d, t) => cinema.keepFile(k, d, t), get: (k) => cinema.file(k), drop: (k) => cinema.dropFile(k), key: subsKey },
    transcribe,
    sound: {
      source: dubSound.source, soundOf: dubSound.soundOf, forEars: dubSound.forEars, pcm: dubSound.pcm, pieces: dubSound.pieces,
      picture: render.picture, withTracks: render.withTracks, burnIn: render.burnIn,
    },
    think: thinkAs,
    models: () => dubModels().stt,
    sttPerSecond: () => sttPerSecond(),
    charge: async (ownerId, usd) => { chargeUsd(ownerId, usd, CINEMA_SLUG); },
    allowed: (ownerId) => aiAllowedFor(ownerId),
    allowance: async (ownerId) => {
      const q = await enforceQuota({ id: ownerId });
      return q === null ? null : typeof q === "string" ? q : q.message;
    },
    maxPaise: cfg.CINEMA_SUBS_MAX_PAISE,
    fx: cfg.CODE_USD_INR,
    publish: (ownerId) => livePublish(ownerId, [botTopic(CINEMA_SLUG)]),
    notify: async (ownerId, msg) => {
      await pushEngine()?.notify(ownerId, { kind: "cinema_subs_ready", key: `${msg.jobId}:ready`, vars: { title: msg.body }, data: { s: msg.jobId } } as never);
    },
    asPerson: (ownerId, work) => asPerson(ownerId, work),
    log: (line) => console.warn(line),
  });
  shared = svc;
  return svc;
}
