/**
 * THE EDIT DESK (docs/edit.md): in the cinema bot, any picture, film, video, sound or song changed as the person likes, by saying it or
 * with tools, every version kept; and songs made from words.
 *
 *   types.ts     the project, its versions and the job
 *   ops.ts       every edit there is and what each needs (pure)
 *   ask.ts       what the person said, read into edits (a model)
 *   pixels.ts, clips.ts, sounds.ts   the tools: pictures, video, sound (ffmpeg; ff.ts runs it)
 *   songs.ts     the song model (Lyria 4): songs made, and changed from the inside; songWords.ts is what it is told
 *   studio.ts    the music studio: ACE-Step on a machine of the owner's own
 *   made.ts      one edit done: tools, or a model's work put into the person's own file
 *   service.ts   EditService: projects, versions, changes in the background, resumable
 *
 *   createEditService(media, cinema)   the service, or null when there is no cinema bot here
 */
import { spaceTable } from "../../botsBots/spaceRows.js";
import { getConfig } from "../../config.js";
import { botTopic } from "../../live/topics.js";
import { livePublish } from "../../live/writes.js";
import { publicOrigin } from "../../media/link.js";
import type { MediaService } from "../../media/service.js";
import { synthesize } from "../../pipeline/tts.js";
import { aiAllowedFor, asPerson } from "../../privacy/aiGate.js";
import { pushEngine } from "../../push/index.js";
import { chargeUsd } from "../../usage/cost.js";
import { enforceQuota } from "../../usage/metering.js";
import { firstOf, separate } from "../dub/audio.js";
import { dubModels } from "../dub/index.js";
import { DEFAULT_PRICES } from "../dub/script.js";
import { thinkAs } from "../index.js";
import { editKey, signMedia, typeOfKey } from "../media.js";
import { renderRes, usdPerSecond } from "../models.js";
import { dataUrl, fetchVideo, liveModels, makeImage, makeMusic, makeSong, makeSound, startVideo, videoStatus } from "../openrouter.js";
import { makePicture } from "../pictures.js";
import { editUsd, pickJob, route } from "../route.js";
import { imageType, type CinemaService } from "../service.js";
import { cinemaStore } from "../store.js";
import { ASPECTS, CINEMA_SLUG, type ShotCard } from "../types.js";
import { nearShape, type Makers } from "./made.js";
import { EditError, EditService, type Origin } from "./service.js";
import { songsFromConfig, type SongMaker } from "./songs.js";
import { studioFromConfig } from "./studio.js";
import type { EditKind, EditRow } from "./types.js";

export { EditError, EditService, editKeysOf, type ChangeAsk } from "./service.js";
export type { EditFrom, EditKind, EditRow, EditVersion, OpenFrom } from "./types.js";

/** How long an address lent to a model lasts: as long as the provider may take to fetch it. */
const LENT_MS = 30 * 60_000;
const VOICE = { woman: "sage", man: "onyx" } as const;
const SPLIT_SONG = "Put all singing, vocals and speech in one track. Put all instruments and music in one track. Put everything else in one track.";

/** What comes next, as a shot for the router (route.ts): nothing in it but its length. */
const nextShot = (seconds: number): ShotCard => ({
  n: 1, beat: "", intent: "", size: "medium", angle: "eye", move: "static", lens: 35, cast: [], place: "", action: "", performance: "", camera: "", frame: "", composition: "",
  atmosphere: "", end: "", light: "", seconds, lines: [], vo: null, sound: "", link: "cut", motion: 1, physics: false, crowd: false, text: null, pin: null,
});

export function realMakers(): Makers {
  return {
    studio: studioFromConfig(),
    async picture(ownerId, o) {
      const l = await liveModels();
      const r = await makePicture({ think: thinkAs(ownerId), make: makeImage, models: l.image, dataUrl }, {
        words: o.words, tier: "standard", refs: o.refs.map((x) => ({ url: dataUrl(x.bytes, x.type), role: x.role })),
        ask: { kind: "edit", text: null, aspect: o.aspect, prompt: o.prompt, cast: [] },
      });
      return { bytes: r.bytes, type: imageType(r.bytes), usd: r.usd };
    },
    async cutout(o) {
      const able = (await liveModels()).image.filter((m) => m.clear && m.maxRefs > 0 && m.formats.includes("png")).sort((a, b) => b.s.edit + b.s.consistency - a.s.edit - a.s.consistency || a.usd - b.usd);
      if (!able.length) throw new EditError("Backgrounds can't be removed just now. Try again in a few minutes.", 503);
      const { out } = await firstOf(able.slice(0, 3).map((m) => m.id), (model) => makeImage({ model, prompt: o.prompt, aspect: "", refs: [dataUrl(o.image.bytes, o.image.type)], format: "png", background: "transparent" }));
      return out;
    },
    async editors() {
      const l = await liveModels();
      // The ones made for it, then any camera that also edits.
      return [
        ...l.jobs.filter((m) => m.job === "edit").map((m) => ({ model: m.id, usd: (s: number) => editUsd(m, s), maxPrompt: m.maxPrompt, task: !!m.tasks?.includes("edit") })),
        // Such a camera counts the clip it is given as well as the one it gives.
        ...l.video.filter((m) => m.tasks?.includes("edit")).map((m) => ({ model: m.id, usd: (s: number) => 2 * s * (usdPerSecond(m, { res: renderRes(m, "standard"), audio: true, aspect: "16:9" }) ?? 0.15), maxPrompt: 1500, task: true })),
      ];
    },
    async animators(o) {
      const l = await liveModels();
      return route({ card: nextShot(o.seconds), style: "live", aspect: nearShape(o.width, o.height, ASPECTS), tier: "standard", models: l.video, frameBy: null })
        .map((c) => ({ model: c.model.id, aspect: c.filmedAs, res: c.res, seconds: c.seconds, usd: c.usd * c.seconds }));
    },
    async enlarger() {
      const m = pickJob((await liveModels()).jobs, "upscale");
      return m ? { model: m.id, max: m.upscale?.max ?? 2, usd: (o) => (m.usd * o.width * o.height * o.factor * o.factor * Math.max(1, o.seconds)) / 1e6 } : null;
    },
    startClip: (o) => startVideo({
      model: o.model, prompt: o.prompt, seconds: o.seconds ?? 0, res: o.res ?? "", aspect: o.aspect ?? "", first: o.first ? dataUrl(o.first.bytes, o.first.type) : "", audio: false,
      ...(o.url ? { source: { url: o.url } } : {}), ...(o.task ? { task: "edit" as const } : {}), ...(o.factor ? { upscale: { factor: o.factor } } : {}),
    }),
    clip: videoStatus,
    fetchClip: fetchVideo,
    music: async (text, seconds) => mp3(await makeMusic(text, seconds)),
    effect: async (text, seconds) => mp3(await makeSound(text, seconds)),
    songs: shortOnes(songsFromConfig()),
    async voice(text, who) {
      const v = await synthesize({ text, voice: VOICE[who], format: "mp3" });
      return { bytes: v.audio, type: "audio/mpeg", usd: v.usd ?? 0 };
    },
    async separate(audio, seconds) {
      const models = dubModels().separate;
      if (!models.length) throw new EditError("Sound can't be separated here just now.", 503);
      return (await firstOf(models, (m) => separate(m, { audio, seconds, perSecond: DEFAULT_PRICES.separatePerSecond, how: SPLIT_SONG }))).out;
    },
  };
}
/** A tune of half a minute is made by the cheaper model, where it could not be changed afterwards anyway. */
const shortOnes = (songs: SongMaker): SongMaker => ({
  ...songs,
  async make(o) {
    const r = o.seconds <= 30 && !songs.changes ? await makeSong(o) : null;
    return r ? { ...r, type: "audio/mpeg", plan: "", memory: null } : songs.make(o);
  },
});
const mp3 = (r: { bytes: Buffer; usd: number } | null) => (r ? { ...r, type: "audio/mpeg" } : null);

const KINDS: Record<string, EditKind> = { image: "image", video: "video", audio: "sound" };

let shared: EditService | null = null;
/** The edit desk this server made, for the account's delete and the screens; null when there is none. */
export const editService = (): EditService | null => shared;

export function createEditService(media: MediaService | null, cinema: CinemaService | null): EditService | null {
  if (!cinema) return null;
  const cfg = getConfig();
  shared = new EditService({
    table: spaceTable<EditRow>("cinema_edits"),
    async origin(ownerId, from, id): Promise<Origin | null> {
      if (from === "picture") {
        const p = await cinema.pictureFile(ownerId, id);
        return p ? { key: p.key, bytes: p.bytes, type: p.mime, kind: "image", name: p.words, ours: true } : null;
      }
      if (from === "film") {
        const f = await cinemaStore().getFilm(ownerId, id);
        const key = f?.cut.video;
        const bytes = key ? await cinema.file(key) : null;
        return f && key && bytes ? { key, bytes, type: typeOfKey(key), kind: "video", name: f.script?.bible.title || f.idea, ours: true } : null;
      }
      const item = media ? await media.store.get(ownerId, id, { light: true }).catch(() => null) : null;
      const kind = item ? KINDS[item.kind] : undefined;
      const bytes = item && kind ? await media!.bytesOf(item).catch(() => null) : null;
      return item && kind && bytes ? { key: item.id, bytes, type: item.mime, kind, name: item.name.replace(/\.[a-z0-9]{2,5}$/i, ""), ours: false } : null;
    },
    files: { put: (k, d, t) => cinema.keepFile(k, d, t), get: (k) => cinema.file(k), drop: (k) => cinema.dropFile(k), key: editKey, link: (k) => `${publicOrigin()}${signMedia(k, { ttlMs: LENT_MS })}` },
    makers: realMakers(),
    think: thinkAs,
    charge: async (ownerId, usd) => { chargeUsd(ownerId, usd, CINEMA_SLUG); },
    allowed: (ownerId) => aiAllowedFor(ownerId),
    allowance: async (ownerId) => {
      const q = await enforceQuota({ id: ownerId });
      return q === null ? null : typeof q === "string" ? q : q.message;
    },
    maxPaise: cfg.CINEMA_EDIT_MAX_PAISE,
    fx: cfg.CODE_USD_INR,
    publish: (ownerId) => livePublish(ownerId, [botTopic(CINEMA_SLUG)]),
    notify: async (ownerId, msg) => {
      await pushEngine()?.notify(ownerId, { kind: "cinema_edit_ready", key: `${msg.editId}:ready:${Date.now()}`, vars: { title: msg.body }, data: { id: msg.editId } } as never);
    },
    asPerson: (ownerId, work) => asPerson(ownerId, work),
    log: (line) => console.warn(line),
  });
  return shared;
}
