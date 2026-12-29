/**
 * THE CINEMA BOT, PUT TOGETHER: the service with the server's own parts behind each port (service.ts CinemaDeps).
 *
 *   models and media   OpenRouter's image, video and music APIs (openrouter.ts), the one key the server already has
 *   the director, eye  the model gateway (code/brain/gateway.ts callModel): the strong tier writes, the vision tier looks, the cheap tier reads
 *   voice-over         pipeline/tts.ts synthesize, in the film's voice
 *   ffmpeg             frames, the last frame, a voice-over's length, one take cut apart at the beats, the cut (ffmpeg.ts)
 *   files              R2 (media/blob.ts); in memory when R2 is not set up (a dev server: a restart forgets them)
 *   money              usage/cost chargeUsd as the "cinema" bot; consent privacy/aiGate aiAllowedFor; pushes push/engine; screens live/writes
 *
 * Built once, by server.ts, when the bot is on (bots/builtin.ts cinemaOn).
 */
import { compose } from "../principles/index.js";
import { callModel } from "../code/brain/gateway.js";
import { getConfig } from "../config.js";
import { botTopic } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import { blobStoreFromConfig, MemoryBlobStore, type BlobStore } from "../media/blob.js";
import { synthesize } from "../pipeline/tts.js";
import { aiAllowedFor } from "../privacy/aiGate.js";
import { pushEngine } from "../push/index.js";
import { chargeUsd, countedBy, ttsUsd } from "../usage/cost.js";
import { enforceQuota } from "../usage/metering.js";
import { contactSheet, cut, deadEnds, frames, hasSound, levels, seconds, slice, stillClip } from "./ffmpeg.js";
import { fetchVideo, liveModels, makeImage, makeMusic, makeSound, startVideo, videoStatus } from "./openrouter.js";
import type { Think } from "./plan.js";
import { CinemaService, setCinemaService, type CinemaNotify } from "./service.js";
import { cinemaStore } from "./store.js";
import { CINEMA_SLUG } from "./types.js";

type EngineMsg = Parameters<NonNullable<ReturnType<typeof pushEngine>>["notify"]>[1];

/** Its cost comes back as `usd`, which the cinema's own services put on the meter with everything else a work cost. */
export const thinkAs = (userId: string): Think => async (o) => {
  const r = await countedBy(userId, CINEMA_SLUG, (x) => (x.costUsd ?? 0) * getConfig().CODE_USD_INR * 100, () => callModel({
    tier: o.tier,
    userId,
    purpose: o.purpose,
    json: true,
    maxTokens: o.maxTokens,
    ...(o.reasoning ? { reasoning: o.reasoning } : {}),
    budget: { maxPaise: o.capPaise },
    // ONE DOOR, AND IT COMPOSES. Every cinema call names a role (principles/roles.ts) and the stable block is built from
    // it: the shared principles first, so two roles that start with the same ones share their first bytes and a provider
    // that caches a prefix hits on them. Nothing here writes a system prompt, and no call site can.
    messages: compose(o.role, [{ role: "user", content: o.user }]),
  }));
  return { json: r.json, text: r.text, usd: r.costUsd };
};

/** `blobs`: where the files go instead of R2 (scripts/making-check.ts keeps its own in memory). */
export function buildCinemaService(o: { blobs?: BlobStore } = {}): CinemaService {
  const cfg = getConfig();
  const r2 = o.blobs ?? blobStoreFromConfig();
  if (!r2) console.warn("[cinema] R2 is not set up: films and pictures are kept in memory and a restart forgets them");
  const blobs = r2 ?? new MemoryBlobStore();
  const notify: CinemaNotify = async (userId, msg) => { await pushEngine()?.notify(userId, msg as unknown as EngineMsg); };
  const svc = new CinemaService({
    store: cinemaStore(),
    blobs,
    think: thinkAs,
    models: async () => {
      const l = await liveModels();
      return { video: l.video, image: l.image, jobs: l.jobs };
    },
    media: {
      image: makeImage,
      startVideo,
      videoStatus,
      fetchVideo,
      music: makeMusic,
      tts: async (text, voice) => {
        const out = await synthesize({ text, voice, format: "mp3" });
        return { audio: out.audio, usd: out.usd ?? ttsUsd(text.length) };
      },
      frames,
      seconds: (b) => seconds(b),
      cut,
      sheet: contactSheet,
      hold: stillClip,
      levels,
      deadEnds,
      hasSound,
      sfx: async (words, secs) => {
        const made = await makeSound(words, secs);
        if (!made) throw new Error("no sound came back");
        return made;
      },
      slice,
    },
    charge: (userId, usd) => chargeUsd(userId, usd, CINEMA_SLUG),
    aiAllowed: aiAllowedFor,
    // The plan's allowance, in words. enforceQuota grew a second answer since this was written: either the month's own
    // sentence or a whole 429 body (usage/metering.ts Quota). The cinema wants only the words, and only to decide
    // whether a film may extend itself, so a body is read for its message and nothing else.
    allowance: async (userId) => {
      const q = await enforceQuota({ id: userId });
      return q === null ? null : typeof q === "string" ? q : q.message;
    },
    notify,
    live: (userId) => livePublish(userId, [botTopic(CINEMA_SLUG)]),
    fx: cfg.CODE_USD_INR,
    filmMaxPaise: cfg.CINEMA_FILM_MAX_PAISE,
    dailyPaise: cfg.CINEMA_DAILY_PAISE,
    treatment: cfg.CINEMA_TREATMENT,
    log: (line) => console.warn(line),
  });
  setCinemaService(svc);
  return svc;
}
