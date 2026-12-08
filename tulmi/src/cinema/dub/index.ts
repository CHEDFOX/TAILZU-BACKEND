/**
 * DUBBING (docs/dubbing.md): in the cinema bot, a person gives a video or a recording and a language, and gets it back speaking that language
 * in the voices of the people in it, with the mouths re-synced where they are seen speaking.
 *
 *   types.ts     the row and the plan, the languages
 *   script.ts    the dubbing script and every decision about time (pure)
 *   ask.ts       the adapter and the spotter (models)
 *   audio.ts     the speech models through OpenRouter: transcribe, speak in a cloned voice, separate
 *   sound.ts     ffmpeg: the takes, the voice track, the mix, the shots, the splice, the finished file
 *   service.ts   DubService: one dub from the upload to the finished file, step by step, resumable
 *
 *   createDubService(media, cinema)   the service, or null when there is no media service or no cinema bot here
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
import { dubKey, signMedia } from "../media.js";
import { BASE, fetchVideo, startVideo, videoStatus } from "../openrouter.js";
import type { CinemaService } from "../service.js";
import { CINEMA_SLUG } from "../types.js";
import { separate, speak, transcribe } from "./audio.js";
import { DEFAULT_PRICES, type DubPrices } from "./script.js";
import { DubService, type DubModels } from "./service.js";
import * as sound from "./sound.js";
import type { DubRow } from "./types.js";

export { DubService, DubError, keysOf, MAX_AUDIO_SECONDS, MAX_VIDEO_SECONDS, type DubRow } from "./service.js";
export { LANGUAGES, languageOf, DUB_STEPS, DUB_TOPIC, type DubStep, type DubPlan } from "./types.js";

const list = (s: string): string[] => s.split(",").map((x) => x.trim()).filter(Boolean);

export function dubModels(): DubModels {
  const c = getConfig();
  return { stt: list(c.DUB_STT_MODELS), voice: list(c.DUB_VOICE_MODELS), separate: list(c.DUB_SEPARATE_MODELS), lipsync: list(c.DUB_LIPSYNC_MODELS) };
}

/** A full address for a signed link: the lip-sync and separation providers fetch the shot and its voice from it. */
const abs = (path: string): string => `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}${path}`;
/** Long enough for a lip-sync job to start, wait in a queue and fetch what it was given. */
const PROVIDER_LINK_MS = 6 * 3_600_000;

let priced: { at: number; p: DubPrices } | null = null;
/**
 * What the first model of each kind costs, from OpenRouter's lists, read at most every six hours and the defaults (script.ts) when a list
 * cannot be read. Speech is priced by the character, transcription by the second, separation and lip-sync by the second of output.
 */
async function dubPrices(now = Date.now()): Promise<DubPrices> {
  if (priced && now - priced.at < 6 * 3_600_000) return priced.p;
  const m = dubModels();
  const p: DubPrices = { ...DEFAULT_PRICES };
  const read = async (path: string): Promise<{ id?: string; pricing?: Record<string, string>; pricing_skus?: Record<string, string> }[]> => {
    const r = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!r?.ok) return [];
    const j = (await r.json().catch(() => null)) as { data?: unknown } | null;
    return Array.isArray(j?.data) ? (j!.data as never[]) : [];
  };
  const [speech, stt, videos] = await Promise.all([read("/models?output_modalities=speech"), read("/models?output_modalities=transcription"), read("/videos/models")]);
  const n = (v: unknown): number | null => (typeof v === "string" && Number(v) > 0 ? Number(v) : null);
  const tts = speech.find((x) => x.id === m.voice[0]);
  p.ttsPerChar = n(tts?.pricing?.prompt) ?? p.ttsPerChar;
  const sep = speech.find((x) => x.id === m.separate[0]);
  p.separatePerSecond = n(sep?.pricing?.completion) ?? p.separatePerSecond;
  const heard = stt.find((x) => x.id === m.stt[0]);
  p.sttPerSecond = n(heard?.pricing?.prompt) ?? p.sttPerSecond;
  const sync = videos.find((x) => x.id === m.lipsync[0]);
  p.syncPerSecond = n(sync?.pricing_skus?.duration_seconds_1080p) ?? n(sync?.pricing_skus?.duration_seconds) ?? p.syncPerSecond;
  priced = { at: now, p };
  return p;
}

let shared: DubService | null = null;
/** The dubbing service this server made, for the account's delete; null when there is none. */
export const dubService = (): DubService | null => shared;

export function createDubService(media: MediaService | null, cinema: CinemaService | null): DubService | null {
  if (!media || !cinema) return null;
  const cfg = getConfig();
  const svc = new DubService({
    table: spaceTable<DubRow>("cinema_dubs"),
    source: async (ownerId, mediaId) => {
      const item = await media.store.get(ownerId, mediaId, { light: true }).catch(() => null);
      if (!item || (item.kind !== "video" && item.kind !== "audio")) return null;
      const data = await media.bytesOf(item).catch(() => null);
      return data ? { data, name: item.name, ext: item.format || (item.kind === "video" ? "mp4" : "mp3"), kind: item.kind } : null;
    },
    files: {
      put: (k, d, t) => cinema.keepFile(k, d, t),
      get: (k) => cinema.file(k),
      drop: (k) => cinema.dropFile(k),
      link: (k) => abs(signMedia(k, { ttlMs: PROVIDER_LINK_MS })),
      key: dubKey,
    },
    speech: { transcribe, speak, separate },
    sound,
    video: { start: startVideo, status: videoStatus, fetch: fetchVideo },
    think: thinkAs,
    models: dubModels,
    prices: () => dubPrices(),
    charge: async (ownerId, usd) => { chargeUsd(ownerId, usd, CINEMA_SLUG); },
    allowed: (ownerId) => aiAllowedFor(ownerId),
    allowance: async (ownerId) => {
      const q = await enforceQuota({ id: ownerId });
      return q === null ? null : typeof q === "string" ? q : q.message;
    },
    maxPaise: cfg.CINEMA_DUB_MAX_PAISE,
    fx: cfg.CODE_USD_INR,
    publish: (ownerId) => livePublish(ownerId, [botTopic(CINEMA_SLUG)]),
    notify: async (ownerId, msg) => {
      await pushEngine()?.notify(ownerId, { kind: "cinema_dub_ready", key: `${msg.dubId}:ready`, vars: { title: msg.body }, data: { d: msg.dubId } } as never);
    },
    asPerson: (ownerId, work) => asPerson(ownerId, work),
    log: (line) => console.warn(line),
  });
  shared = svc;
  return svc;
}
