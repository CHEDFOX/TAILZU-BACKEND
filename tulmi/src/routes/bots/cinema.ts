/**
 * THE CINEMA BOT'S DOORS (src/cinema, docs/cinema.md). The signed-in person's own:
 *
 *   GET    /v1/admin/cinema/record                   (ADMIN_SECRET) what the eye has said of each model: { at, base, models: [...] } (cinema/record.ts)
 *   GET    /v1/cinema/overview                       their films, pictures and cast, and today's spending
 *   POST   /v1/cinema/films                          { idea, length?, aspect?, tier?, voice?, cast?, language?, session? } -> 201 FilmView (status writing)
 *   GET    /v1/cinema/films/:id                      -> FilmView
 *   POST   /v1/cinema/films/:id/approve-script       Make the storyboard: the stills begin -> FilmView
 *   POST   /v1/cinema/films/:id/approve-board        Film it: the takes begin -> FilmView
 *   POST   /v1/cinema/films/:id/revise               { note, n? } a change in plain words, to the film or to shot n -> FilmView
 *   POST   /v1/cinema/films/:id/shots/:n/retry       { model? } a shot that gave up, tried again (on that model) -> FilmView
 *   POST   /v1/cinema/films/:id/edition             { aspect?, captions? } another cut of the same film, free; again to remove it -> FilmView
 *   POST   /v1/cinema/films/:id/enlarge             the finished film, bigger; again to take it away -> FilmView
 *   POST   /v1/cinema/films/:id/stop                 -> FilmView
 *   DELETE /v1/cinema/films/:id                      the film and its files -> { ok: true }
 *   POST   /v1/cinema/films/:id/cast/:key            keep a person of the film in their cast -> { character }
 *   DELETE /v1/cinema/cast/:key                      -> { ok: true }
 *   POST   /v1/cinema/pictures                       { words, photos?: [{ data (base64), type }], tier?, aspect?, session?, for3d? } -> 201 { picture }
 *                                                     `aspect`: the shape they chose (else the one read from the words); `session`: made in that talk
 *   DELETE /v1/cinema/pictures/:id                   -> { ok: true }
 * The same bot's 3D (src/cinema/scene, docs/cinema-3d.md) — a scene built as data, rendered by Blender here:
 *   GET    /v1/cinema/scenes                         -> { render: { ok, version }, scenes: [SceneView] }
 *   POST   /v1/cinema/scenes                         { ask?, picture?, creation?, keepBlend?, keepPasses? } -> 202 { id, creation, version }
 *                                                     `picture`: one of their pictures, built in 3D from it (docs/cinema-3d.md §2a)
 *   GET    /v1/cinema/scenes/:id                     -> SceneView (status working until the loop stops)
 * Their own things for a scene (src/cinema/scene/things.ts, docs/cinema-3d.md 4f): models they brought, images for surfaces. A file goes up as
 * multipart with one `file` part (like POST /v1/files, whose media reader does not read 3D files); an optional `name` field BEFORE the file:
 *   GET    /v1/cinema/library                        -> { limits: { modelMb, imageMb, most }, things: [ThingView] } newest first
 *   POST   /v1/cinema/library/models                 multipart (.glb .gltf .obj .stl .ply .fbx) -> 201 ThingView; one Blender run takes it in
 *   POST   /v1/cinema/library/images                 multipart (PNG, JPEG, WebP) -> 201 ThingView
 *   POST   /v1/cinema/library/from-picture           { picture (a cinema picture's id), name? } -> 201 ThingView (an image)
 *   POST   /v1/cinema/library/from-creation          { scene (a finished creation's id), name? } -> 201 ThingView (a model: "keep this as a prop")
 *   POST   /v1/cinema/library/:id/rename             { name } -> ThingView
 *   DELETE /v1/cinema/library/:id                    the thing and its files -> { ok: true }
 * The watch check (src/cinema/watch, docs/watch-check.md) — a short video of theirs, read for where a viewer's attention goes:
 *   GET    /v1/cinema/watch                          -> { ready, engagement, checks: [WatchView] } newest first
 *   POST   /v1/cinema/watch                          { media (an upload's id), words? } -> 202 WatchView (state working)
 *   POST   /v1/cinema/watch/:id/result               { views?, watched (0-100) } or { skip: true }: how it did once posted -> WatchView
 *   DELETE /v1/cinema/watch/:id                      -> { ok: true }
 * Dubbing (src/cinema/dub, docs/dubbing.md) — their video or recording in another language, in the voices of the people in it:
 *   GET    /v1/cinema/dubs                           -> { languages: [{ code, name }], dubs: [DubView] } newest first
 *   POST   /v1/cinema/dubs                           { media (an upload's id), language, lipSync? } -> 202 DubView (state working)
 *   GET    /v1/cinema/dubs/:id                       -> DubView
 *   DELETE /v1/cinema/dubs/:id                       the dub and its files -> { ok: true }
 * Subtitles (src/cinema/subs, docs/subtitles.md) — their recording or video subtitled in any language, timed to the words:
 *   GET    /v1/cinema/subtitles                      -> { languages: [{ code, name }], jobs: [SubView] } newest first
 *   POST   /v1/cinema/subtitles                      { media, language? ("" or absent: the language spoken), spoken?, burn?, terms? }
 *                                                    -> 202 SubView (state working)
 *   GET    /v1/cinema/subtitles/:id                  -> SubView
 *   DELETE /v1/cinema/subtitles/:id                  the subtitles and their files -> { ok: true }
 * Anyone with the link (the signature is the key, media.ts):
 *   GET    /v1/cinema/media/<key>?exp=&sig=          a still, a take, a film or its subtitles
 *   GET    /v1/cinema/pack/<key>?exp=&sig=           a film's editor's package (cinema/handoff): every take, the sound on its own tracks, the
 *                                                    timelines, the shot list - one zip, streamed file by file and never built in memory
 *
 * Always registered. With BOTS off or the bot not switched on (CINEMA), every route is 404 { code: "cinema_off" }. Saying go to a storyboard
 * or a film, and making a picture, ask the person's plan allowance first (usage/metering enforceQuota). Nothing a person typed is logged.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { Readable } from "node:stream";
import { filmOfPackKey, MEDIA_PATH, ownerOfKey, PACK_PATH, signMedia, typeOfKey, verifyMedia, verifyPack } from "../../cinema/media.js";
import type { Pack } from "../../cinema/handoff/pack.js";
import { zipStream, type ZipEntry } from "../../cinema/handoff/zip.js";
import { CinemaError, type CinemaService } from "../../cinema/service.js";
import type { SceneRecord } from "../../cinema/scene/store.js";
import type { SceneService } from "../../cinema/scene/service.js";
import type { AssetRecord } from "../../cinema/scene/assets.js";
import { ThingError, type Things } from "../../cinema/scene/things.js";
import { effectiveLanguage } from "../../profile/language.js";
import { filmsOn } from "../../cinema/films.js";
import { requireAdmin } from "../../control/index.js";
import { enforceQuota } from "../../usage/metering.js";
import { asksOutcome, WatchError, type WatchCheck, type WatchRow } from "../../cinema/watch/index.js";
import { getConfig } from "../../config.js";
import { readOf } from "../../cinema/scene/treat.js";
import { dubOn, subsOn } from "../../cinema/switches.js";
import { DubError, LANGUAGES, DUB_STEPS, languageOf, type DubRow, type DubService } from "../../cinema/dub/index.js";
import { SubError, SUB_STEPS, type SubRow, type SubtitleService } from "../../cinema/subs/index.js";

export interface CinemaRouteDeps {
  rateLimit: unknown;
  /** Null when BOTS is off. */
  bots: unknown;
  /** Null: the bot is not switched on. */
  service: CinemaService | null;
  /** The plan allowance; enforceQuota when not given. */
  quota?: (user: AuthedUser) => Promise<string | null>;
  /** The same bot's 3D. Null: no renderer here, and the three scene doors answer 404 cinema_off like the rest. */
  scenes?: SceneService | null;
  /** The watch check. Null: no media service here, and its doors answer 404 cinema_off like the rest. */
  watch?: WatchCheck | null;
  /** Dubbing. Null: no media service here, and its doors answer 404 cinema_off like the rest. */
  dubs?: DubService | null;
  /** Subtitles. Null: no media service here, and its doors answer 404 cinema_off like the rest. */
  subs?: SubtitleService | null;
}

/** A check as the apps read it: no owner id, no upload id, no features; its filmstrip's pictures as signed links. */
const link = (key: string | undefined) => (key && ownerOfKey(key) ? signMedia(key) : "");
export const watchView = (r: WatchRow, now = Date.now()) => ({
  id: r.id, name: r.name, words: r.words, state: r.state, step: r.step, error: r.error, createdMs: r.created_ms, doneMs: r.done_ms,
  result: r.result ? { ...r.result, stretches: r.result.stretches.map(({ thumb, ...s }) => ({ ...s, thumb: link(thumb) })) } : null,
  thumbs: (r.thumbs ?? []).map((k) => link(k)),
  // a few days on, its page asks how it did (cinema/watch/learn.ts); what was said, if anything
  asks: asksOutcome(r, now), outcome: r.outcome ?? null,
});

/**
 * A dub as the apps read it: no owner id, no upload id, no model names, no file keys; the voices by their labels, every line in both
 * languages, and what the person gets as signed links.
 */
export const dubView = (r: DubRow) => {
  const p = r.plan;
  const label = new Map((p?.speakers ?? []).map((s) => [s.id, s.label]));
  return {
    id: r.id, name: r.name, language: r.language, languageName: LANGUAGES[r.language]?.name ?? r.language, lipSync: r.lip_sync,
    state: r.state, step: r.step, stepIndex: Math.max(0, (DUB_STEPS as readonly string[]).indexOf(r.step)), steps: DUB_STEPS.length,
    error: r.error, createdMs: r.created_ms, doneMs: r.done_ms, paise: r.paise,
    seconds: p?.source.seconds ?? 0, video: p?.source.video ?? false, from: p?.source.language ?? "",
    voices: (p?.speakers ?? []).map((s) => ({ label: s.label, seconds: s.seconds, cloned: !!s.sample })),
    lines: (p?.lines ?? []).map((l) => ({ n: l.n, who: label.get(l.speaker) ?? l.speaker, start: l.start, end: l.end, text: l.text, dub: l.dub ?? "", on: l.on, ok: l.take?.ok ?? null, recorded: !!l.take })),
    shots: { total: p?.shots.length ?? 0, on: (p?.shots ?? []).filter((s) => s.on).length, synced: (p?.shots ?? []).filter((s) => s.sync?.state === "done").length },
    notes: p?.notes ?? [],
    out: p?.out ? { audio: link(p.out.audio), video: link(p.out.video), srt: link(p.out.srt) } : null,
  };
};

/**
 * A subtitle job as the apps read it: no owner id, no upload id, no model names, no file keys; every cue with its times, in the language
 * spoken and (when translated) the language asked; the files as signed links.
 */
export const subView = (r: SubRow) => {
  const p = r.plan;
  const target = r.language || p?.source.language || "";
  return {
    id: r.id, name: r.name, language: target, languageName: LANGUAGES[target]?.name ?? target,
    spoken: p?.source.language ?? r.spoken, spokenName: LANGUAGES[p?.source.language ?? r.spoken]?.name ?? (p?.source.language ?? r.spoken),
    translated: !!r.language && r.language !== p?.source.language, burn: r.burn,
    state: r.state, step: r.step, stepIndex: Math.max(0, (SUB_STEPS as readonly string[]).indexOf(r.step)), steps: SUB_STEPS.length,
    error: r.error, createdMs: r.created_ms, doneMs: r.done_ms, paise: r.paise,
    seconds: p?.source.seconds ?? 0, video: p?.source.video ?? false, tall: !!p && p.source.video && p.source.height > p.source.width * 1.1,
    cues: (p?.cues ?? []).slice(0, 2000).map((c) => ({ n: c.n, start: c.start, end: c.end, text: c.text, tr: c.tr ?? "", corrected: !!c.heard })),
    check: p?.check ?? null,
    notes: p?.notes ?? [],
    out: p?.out ? {
      srt: link(p.out.srt), vtt: link(p.out.vtt), original: link(p.out.original), originalVtt: link(p.out.originalVtt), video: link(p.out.video), burned: link(p.out.burned),
    } : null,
  };
};

const BASE = "/v1/cinema";

/** The picture id in one of their picture keys (media.ts pictureKey: u/<user>/cinema/pictures/<id>.<ext>), or null. */
export const pictureIdOf = (key: string): string | null => /\/cinema\/pictures\/([A-Za-z0-9_-]{1,64})\.[a-z0-9]+$/.exec(key)?.[1] ?? null;
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function registerCinemaRoutes(app: FastifyInstance, deps: CinemaRouteDeps): void {
  const rl = { config: deps.rateLimit as never };
  const off = (reply: FastifyReply) => reply.code(404).send({ code: "cinema_off", message: "The cinema bot is not switched on." });
  const send = (reply: FastifyReply, body: unknown, status = 200) => reply.header("cache-control", "no-store").code(status).send(body);
  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof CinemaError) return reply.code(err.status).send({ code: err.code, message: err.message });
    const e = err as { status?: unknown; code?: unknown; message?: unknown };
    if (typeof e?.status === "number" && e.status >= 400 && e.status < 600 && typeof e.code === "string") return reply.code(e.status).send({ code: e.code, message: String(e.message ?? "") });
    throw err;
  };
  const begin = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; s: CinemaService } | null> => {
    if (!deps.bots || !deps.service) { off(reply); return null; }
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) { reply.code(401).send({ code: "unauthorized", message: "Sign in again." }); return null; }
    return { user, s: deps.service };
  };
  // FILMS ARE OFF FOR NOW (cinema/films.ts): starting one, or moving one forward, is refused in words. Reading one already made is not.
  const filmsOff = (reply: FastifyReply): boolean => {
    if (filmsOn()) return false;
    reply.code(404).send({ code: "films_off", message: "Films are switched off for now. Make a picture, then build it in 3D." });
    return true;
  };
  const allowed = async (user: AuthedUser, reply: FastifyReply): Promise<boolean> => {
    const q = await (deps.quota ?? ((u) => enforceQuota(u)))(user);
    if (q) { reply.code(429).send({ code: "quota_exceeded", message: q }); return false; }
    return true;
  };
  const body = (req: FastifyRequest): Record<string, unknown> => (req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {});
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  const idOf = (req: FastifyRequest): string => String((req.params as { id?: unknown }).id ?? "");

  // THE RECORD (cinema/record.ts), for the admin alone: it names models, so it is never linked from an app screen.
  app.get("/v1/admin/cinema/record", rl, async (req, reply) => {
    if (!requireAdmin(req, reply)) return reply;
    if (!deps.service) return off(reply);
    try { return send(reply, await deps.service.record()); } catch (err) { return fail(reply, err); }
  });

  app.get(`${BASE}/overview`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    try { return send(reply, await got.s.overview(got.user.id)); } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/films`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    if (filmsOff(reply)) return reply;
    const b = body(req);
    if (!(await allowed(got.user, reply))) return reply;
    try {
      const language = await effectiveLanguage(got.user, str(b.language) || undefined).catch(() => "en");
      const view = await got.s.create(got.user.id, {
        idea: str(b.idea),
        ...(typeof b.length === "number" ? { length: b.length } : typeof b.length === "string" && b.length ? { length: Number(b.length) } : {}),
        aspect: str(b.aspect), tier: str(b.tier), voice: str(b.voice), language,
        // The session the card was in: the talk and the film it made are one thing (botsBots/sessions.ts).
        ...(str(b.session) ? { session: str(b.session) } : {}),
        ...(Array.isArray(b.cast) ? { cast: b.cast.filter((k): k is string => typeof k === "string").slice(0, 6) } : {}),
        // How much they are asked along the way (cinema/producer.ts): by its length unless they say ("lane", or "review" to read the script).
        ...(str(b.lane) ? { lane: str(b.lane) } : {}),
        ...(b.review === true || b.review === "true" ? { review: true } : {}),
      });
      return send(reply, view, 201);
    } catch (err) { return fail(reply, err); }
  });

  app.get(`${BASE}/films/:id`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    try { return send(reply, await got.s.film(got.user.id, idOf(req))); } catch (err) { return fail(reply, err); }
  });

  for (const [path, run] of [
    ["approve-script", (s: CinemaService, u: string, id: string) => s.approveScript(u, id)],
    ["approve-board", (s: CinemaService, u: string, id: string) => s.approveBoard(u, id)],
  ] as const) {
    app.post(`${BASE}/films/:id/${path}`, rl, async (req, reply) => {
      const got = await begin(req, reply);
      if (!got) return reply;
      if (filmsOff(reply)) return reply;
      if (!(await allowed(got.user, reply))) return reply;
      try { return send(reply, await run(got.s, got.user.id, idOf(req))); } catch (err) { return fail(reply, err); }
    });
  }

  app.post(`${BASE}/films/:id/revise`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    if (filmsOff(reply)) return reply;
    const b = body(req);
    const n = b.n === undefined || b.n === null || b.n === "" ? undefined : Number(b.n);
    if (n !== undefined && !Number.isInteger(n)) return reply.code(400).send({ code: "bad_request", message: "Which shot?" });
    try { return send(reply, await got.s.revise(got.user.id, idOf(req), { note: str(b.note), ...(n !== undefined ? { n } : {}) })); } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/films/:id/shots/:n/retry`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    if (filmsOff(reply)) return reply;
    const n = Number((req.params as { n?: unknown }).n);
    const b = body(req);
    try { return send(reply, await got.s.retry(got.user.id, idOf(req), n, "model" in b ? { model: str(b.model) || null } : {})); } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/films/:id/edition`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    if (filmsOff(reply)) return reply;
    const b = body(req);
    try {
      return send(reply, await got.s.edition(got.user.id, idOf(req), { aspect: str(b.aspect), captions: b.captions !== false }));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post(`${BASE}/films/:id/enlarge`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    if (filmsOff(reply)) return reply;
    try { return send(reply, await got.s.enlarge(got.user.id, idOf(req))); } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/films/:id/stop`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    try { return send(reply, await got.s.stop(got.user.id, idOf(req))); } catch (err) { return fail(reply, err); }
  });

  app.delete(`${BASE}/films/:id`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    try { await got.s.remove(got.user.id, idOf(req)); return send(reply, { ok: true }); } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/films/:id/cast/:key`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    try { return send(reply, { character: await got.s.keep(got.user.id, idOf(req), String((req.params as { key?: unknown }).key ?? "")) }); } catch (err) { return fail(reply, err); }
  });

  app.delete(`${BASE}/cast/:key`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    try { await got.s.dropCast(got.user.id, String((req.params as { key?: unknown }).key ?? "")); return send(reply, { ok: true }); } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/pictures`, { ...rl, bodyLimit: Math.ceil(4 * PHOTO_MAX_BYTES * 1.4) }, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    const b = body(req);
    const photos: { url: string; type: string }[] = [];
    for (const p of Array.isArray(b.photos) ? b.photos.slice(0, 4) : []) {
      const type = str((p as { type?: unknown })?.type);
      const data = str((p as { data?: unknown })?.data);
      if (!PHOTO_TYPES.has(type) || !data || data.length > PHOTO_MAX_BYTES * 1.37) return reply.code(400).send({ code: "bad_photo", message: "Send photos as PNG, JPEG or WebP, up to 8 MB each." });
      photos.push({ url: `data:${type};base64,${data}`, type });
    }
    if (!(await allowed(got.user, reply))) return reply;
    try { return send(reply, { picture: await got.s.picture(got.user.id, { words: str(b.words), photos, tier: str(b.tier), ...(str(b.aspect) ? { aspect: str(b.aspect) } : {}), ...(str(b.session) ? { session: str(b.session) } : {}), ...(b.for3d === true ? { for3d: true } : {}) }) }, 201); } catch (err) { return fail(reply, err); }
  });

  app.delete(`${BASE}/pictures/:id`, rl, async (req, reply) => {
    const got = await begin(req, reply);
    if (!got) return reply;
    try { await got.s.deletePicture(got.user.id, idOf(req)); return send(reply, { ok: true }); } catch (err) { return fail(reply, err); }
  });

  // ---------------------------------------------------------------- the same bot's 3D (src/cinema/scene)
  // A creation is a thing a person made and comes back to, not a job: the row is written before the loop starts, the
  // loop runs for a minute or two in the background, and the phone asks again. `render` says whether this machine has a
  // Blender at all, so a build with none can say so instead of offering a button that fails.
  const sceneView = (r: SceneRecord): Record<string, unknown> => ({
    id: r.id, creation: r.creation, version: r.version, ask: r.ask, status: r.status, why: r.why,
    rounds: r.rounds, objects: r.objects, mime: r.mime, error: r.error, at: r.createdAt,
    // Only the keys that were kept, each as a signed link of ours and never the bucket's own address.
    ...(r.status === "working" && r.kept.stage ? { stage: r.kept.stage } : {}),
    ...(r.kept.preview ? { preview: signMedia(r.kept.preview) } : {}),
    ...(r.kept.final ? { picture: signMedia(r.kept.final) } : {}),
    ...(r.kept.script ? { script: signMedia(r.kept.script) } : {}),
    ...(r.kept.blend ? { blend: signMedia(r.kept.blend) } : {}),
    // The model to take away (one binary glTF), the same way as the script.
    ...(r.kept.glb ? { glb: signMedia(r.kept.glb) } : {}),
    // The passes for compositing (one multilayer EXR), only when they were asked for.
    ...(r.kept.exr ? { exr: signMedia(r.kept.exr) } : {}),
    // The other angles of it, and the picture of the idea it was built from.
    ...(r.kept.views?.length ? { views: r.kept.views.map((k) => signMedia(k)) } : {}),
    ...(r.refKey ? { reference: signMedia(r.refKey), ...(pictureIdOf(r.refKey) ? { from: pictureIdOf(r.refKey) } : {}) } : {}),
    // How it was read before it was made, in words a person reads (treatment/tell.ts), and what of it may not show.
    ...(readOf(r.kept.treatment) ? { read: readOf(r.kept.treatment) } : {}),
    ...(r.status !== "working" && r.kept.missed?.length ? { missed: r.kept.missed } : {}),
  });
  const scenesOn = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; s: SceneService } | null> => {
    const got = await begin(req, reply);
    if (!got) return null;
    if (!deps.scenes) { off(reply); return null; }
    return { user: got.user, s: deps.scenes };
  };

  // ------------------------------------------------------------------ the watch check
  const watchOn = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; w: WatchCheck } | null> => {
    const got = await begin(req, reply);
    if (!got) return null;
    if (!deps.watch) { off(reply); return null; }
    return { user: got.user, w: deps.watch };
  };

  app.get(`${BASE}/watch`, rl, async (req, reply) => {
    const got = await watchOn(req, reply);
    if (!got) return reply;
    try {
      const [checks, ready] = await Promise.all([got.w.list(got.user.id), got.w.ready()]);
      return send(reply, { ready, engagement: getConfig().WATCH_ENGAGEMENT === true, checks: checks.map((c) => watchView(c)) });
    } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/watch`, rl, async (req, reply) => {
    const got = await watchOn(req, reply);
    if (!got) return reply;
    const b = body(req);
    if (!str(b.media)) return reply.code(400).send({ code: "bad_request", message: "Send a video first." });
    if (!(await allowed(got.user, reply))) return reply;
    try {
      return send(reply, watchView(await got.w.start(got.user.id, str(b.media), str(b.words))), 202);
    } catch (err) {
      if (err instanceof WatchError) return reply.code(err.status).send({ code: "watch", message: err.message });
      return fail(reply, err);
    }
  });

  app.post(`${BASE}/watch/:id/result`, rl, async (req, reply) => {
    const got = await watchOn(req, reply);
    if (!got) return reply;
    try {
      return send(reply, watchView(await got.w.answer(got.user.id, idOf(req), body(req))));
    } catch (err) {
      if (err instanceof WatchError) return reply.code(err.status).send({ code: "watch", message: err.message });
      return fail(reply, err);
    }
  });

  app.delete(`${BASE}/watch/:id`, rl, async (req, reply) => {
    const got = await watchOn(req, reply);
    if (!got) return reply;
    try {
      if (!(await got.w.remove(got.user.id, idOf(req)))) return reply.code(404).send({ code: "not_found", message: "That check is not there." });
      return send(reply, { ok: true });
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------------ dubbing
  const dubsOn = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; d: DubService } | null> => {
    const got = await begin(req, reply);
    if (!got) return null;
    if (!deps.dubs) { off(reply); return null; }
    if (!dubOn()) { reply.code(404).send({ code: "dub_off", message: "Dubbing is switched off for now." }); return null; }
    return { user: got.user, d: deps.dubs };
  };
  const dubFail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof DubError) return reply.code(err.status).send({ code: "dub", message: err.message });
    return fail(reply, err);
  };
  const LANGUAGE_LIST = Object.entries(LANGUAGES).map(([code, l]) => ({ code, name: l.name }));

  app.get(`${BASE}/dubs`, rl, async (req, reply) => {
    const got = await dubsOn(req, reply);
    if (!got) return reply;
    try {
      return send(reply, { languages: LANGUAGE_LIST, dubs: (await got.d.list(got.user.id)).map(dubView) });
    } catch (err) { return dubFail(reply, err); }
  });

  app.post(`${BASE}/dubs`, rl, async (req, reply) => {
    const got = await dubsOn(req, reply);
    if (!got) return reply;
    const b = body(req);
    if (!str(b.media)) return reply.code(400).send({ code: "bad_request", message: "Send a video or a recording first." });
    if (!str(b.language)) return reply.code(400).send({ code: "bad_request", message: "Say which language to dub it into." });
    if (!(await allowed(got.user, reply))) return reply;
    try {
      const language = languageOf(b.language);
      if (!language) return reply.code(400).send({ code: "dub", message: "I can't dub into that language yet." });
      return send(reply, dubView(await got.d.start(got.user.id, { media: str(b.media), language, lipSync: b.lipSync !== false })), 202);
    } catch (err) { return dubFail(reply, err); }
  });

  app.get(`${BASE}/dubs/:id`, rl, async (req, reply) => {
    const got = await dubsOn(req, reply);
    if (!got) return reply;
    try {
      const r = await got.d.get(got.user.id, idOf(req));
      if (!r) return reply.code(404).send({ code: "not_found", message: "That dub is not there." });
      return send(reply, dubView(r));
    } catch (err) { return dubFail(reply, err); }
  });

  app.delete(`${BASE}/dubs/:id`, rl, async (req, reply) => {
    const got = await dubsOn(req, reply);
    if (!got) return reply;
    try {
      await got.d.remove(got.user.id, idOf(req));
      return send(reply, { ok: true });
    } catch (err) { return dubFail(reply, err); }
  });

  // ------------------------------------------------------------------ subtitles
  const subsBegin = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; s: SubtitleService } | null> => {
    const got = await begin(req, reply);
    if (!got) return null;
    if (!deps.subs) { off(reply); return null; }
    if (!subsOn()) { reply.code(404).send({ code: "subs_off", message: "Subtitles are switched off for now." }); return null; }
    return { user: got.user, s: deps.subs };
  };
  const subsFail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof SubError) return reply.code(err.status).send({ code: "subs", message: err.message });
    return fail(reply, err);
  };

  app.get(`${BASE}/subtitles`, rl, async (req, reply) => {
    const got = await subsBegin(req, reply);
    if (!got) return reply;
    try {
      return send(reply, { languages: LANGUAGE_LIST, jobs: (await got.s.list(got.user.id)).map(subView) });
    } catch (err) { return subsFail(reply, err); }
  });

  app.post(`${BASE}/subtitles`, rl, async (req, reply) => {
    const got = await subsBegin(req, reply);
    if (!got) return reply;
    const b = body(req);
    if (!str(b.media)) return reply.code(400).send({ code: "bad_request", message: "Send a video or a recording first." });
    if (!(await allowed(got.user, reply))) return reply;
    try {
      const said = str(b.language).trim();
      const language = !said || /^(same|original|spoken)$/i.test(said) ? "" : languageOf(said);
      if (language === null) return reply.code(400).send({ code: "subs", message: "I can't write subtitles in that language yet." });
      const spokenSaid = str(b.spoken).trim();
      const spoken = spokenSaid ? languageOf(spokenSaid) : "";
      if (spoken === null) return reply.code(400).send({ code: "subs", message: "I don't know the language you said it's in." });
      const terms = Array.isArray(b.terms) ? b.terms.filter((t): t is string => typeof t === "string") : str(b.terms).split(/[,\n]/);
      return send(reply, subView(await got.s.start(got.user.id, { media: str(b.media), language, spoken, burn: b.burn !== false, terms })), 202);
    } catch (err) { return subsFail(reply, err); }
  });

  app.get(`${BASE}/subtitles/:id`, rl, async (req, reply) => {
    const got = await subsBegin(req, reply);
    if (!got) return reply;
    try {
      const r = await got.s.get(got.user.id, idOf(req));
      if (!r) return reply.code(404).send({ code: "not_found", message: "Those subtitles are not there." });
      return send(reply, subView(r));
    } catch (err) { return subsFail(reply, err); }
  });

  app.delete(`${BASE}/subtitles/:id`, rl, async (req, reply) => {
    const got = await subsBegin(req, reply);
    if (!got) return reply;
    try {
      await got.s.remove(got.user.id, idOf(req));
      return send(reply, { ok: true });
    } catch (err) { return subsFail(reply, err); }
  });

  app.get(`${BASE}/scenes`, rl, async (req, reply) => {
    const got = await scenesOn(req, reply);
    if (!got) return reply;
    try {
      const [render, scenes] = await Promise.all([got.s.ready(), got.s.list(got.user.id)]);
      return send(reply, { render, scenes: scenes.map(sceneView) });
    } catch (err) { return fail(reply, err); }
  });

  app.post(`${BASE}/scenes`, rl, async (req, reply) => {
    const got = await scenesOn(req, reply);
    if (!got) return reply;
    const b = body(req);
    if (!(await allowed(got.user, reply))) return reply;
    // A machine with no Blender is told apart from one that is busy: the first is a 503 about this server, the second a 429
    // about them. Neither is a stack trace.
    const render = await got.s.ready();
    if (!render.ok) return reply.code(503).send({ code: "no_renderer", message: "This server cannot render 3D yet." });
    try {
      // FROM A PICTURE: one of their own cinema pictures, by id. Its words are the ask when none was typed.
      let pic: { key: string; bytes: Buffer; mime: string; words: string } | null = str(b.picture) && deps.service ? await deps.service.pictureFile(got.user.id, str(b.picture)) : null;
      if (str(b.picture) && !pic) return reply.code(404).send({ code: "not_found", message: "That picture is not there." });
      // A next version of a creation built from a picture is built from that picture again: its bytes, read from its own key.
      if (!pic && str(b.creation) && deps.service) {
        const before = await got.s.latest(got.user.id, str(b.creation));
        const id = before?.refKey ? pictureIdOf(before.refKey) : null;
        pic = id ? await deps.service.pictureFile(got.user.id, id) : null;
      }
      const started = await got.s.start(got.user.id, str(b.ask).trim() || pic?.words || "", {
        ...(str(b.creation) ? { creation: str(b.creation) } : {}),
        ...(b.keepBlend === true ? { keepBlend: true } : {}),
        ...(b.keepPasses === true ? { keepPasses: true } : {}),
        ...(pic ? { picture: { key: pic.key, bytes: pic.bytes, mime: pic.mime } } : {}),
      });
      return send(reply, started, 202);
    } catch (err) {
      const why = (err as Error)?.message ?? "";
      if (why === "one at a time") return reply.code(429).send({ code: "one_at_a_time", message: "One scene at a time. Wait for this one to finish." });
      if (why === "say what to build") return reply.code(400).send({ code: "bad_request", message: "Say what to build first." });
      return fail(reply, err);
    }
  });

  app.get(`${BASE}/scenes/:id`, rl, async (req, reply) => {
    const got = await scenesOn(req, reply);
    if (!got) return reply;
    try {
      const r = await got.s.get(got.user.id, idOf(req));
      if (!r) return reply.code(404).send({ code: "not_found", message: "That scene is not there." });
      return send(reply, sceneView(r));
    } catch (err) { return fail(reply, err); }
  });

  // ------------------------------------------------------------------ their own things (models and images for a scene)
  // A thing as the apps read it: its name, the line the scene model reads, and a picture of it as a signed link of ours. No keys, no owner.
  const thingView = (r: AssetRecord): Record<string, unknown> => {
    const pic = r.kind === "image" ? r.fileKey : r.thumbKey;
    return {
      id: r.id, name: r.name, kind: r.kind, detail: r.detail, note: `${r.name}: ${r.detail}`, bytes: r.bytes, at: r.createdMs,
      ...(r.tris !== null ? { triangles: r.tris } : {}),
      ...(r.bounds ? { size: r.bounds } : {}),
      ...(pic ? { picture: signMedia(pic) } : {}),
    };
  };
  const thingsOn = async (req: FastifyRequest, reply: FastifyReply): Promise<{ user: AuthedUser; t: Things; s: SceneService } | null> => {
    const got = await scenesOn(req, reply);
    if (!got) return null;
    if (!got.s.things) { off(reply); return null; }
    return { user: got.user, t: got.s.things, s: got.s };
  };
  const thingFail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof ThingError) return reply.code(err.status).send({ code: "library", message: err.message });
    return fail(reply, err);
  };
  /** The one `file` part of a multipart request, whole, held to `max` bytes; a `name` field that came before it. */
  const takeFile = async (req: FastifyRequest, reply: FastifyReply, max: number): Promise<{ filename: string; bytes: Buffer; name?: string } | null> => {
    let part: { filename: string; fields?: Record<string, unknown>; toBuffer(): Promise<Buffer> } | undefined;
    try {
      part = await (req as unknown as { file(o?: unknown): Promise<typeof part> }).file({ limits: { fileSize: max + 1, files: 1 } });
    } catch { part = undefined; }
    if (!part) { reply.code(400).send({ code: "library", message: "Send the file as a multipart form with one file part." }); return null; }
    let bytes: Buffer;
    try { bytes = await part.toBuffer(); } catch {
      reply.code(413).send({ code: "library", message: `That file is over ${Math.round(max / 1024 / 1024)} MB, which is the most I take of its kind.` });
      return null;
    }
    const given = (part.fields?.name as { value?: unknown } | undefined)?.value;
    return { filename: (part.filename || "file").slice(0, 200), bytes, ...(typeof given === "string" && given.trim() ? { name: given } : {}) };
  };

  app.get(`${BASE}/library`, rl, async (req, reply) => {
    const got = await thingsOn(req, reply);
    if (!got) return reply;
    try {
      const lim = got.t.limits();
      return send(reply, { limits: { modelMb: Math.round(lim.modelBytes / 1048576), imageMb: Math.round(lim.imageBytes / 1048576), most: lim.most }, things: (await got.t.list(got.user.id)).map(thingView) });
    } catch (err) { return thingFail(reply, err); }
  });

  app.post(`${BASE}/library/models`, rl, async (req, reply) => {
    const got = await thingsOn(req, reply);
    if (!got) return reply;
    const file = await takeFile(req, reply, got.t.limits().modelBytes);
    if (!file) return reply;
    try { return send(reply, thingView(await got.t.addModel(got.user.id, file)), 201); } catch (err) { return thingFail(reply, err); }
  });

  app.post(`${BASE}/library/images`, rl, async (req, reply) => {
    const got = await thingsOn(req, reply);
    if (!got) return reply;
    const file = await takeFile(req, reply, got.t.limits().imageBytes);
    if (!file) return reply;
    try { return send(reply, thingView(await got.t.addImage(got.user.id, file)), 201); } catch (err) { return thingFail(reply, err); }
  });

  app.post(`${BASE}/library/from-picture`, rl, async (req, reply) => {
    const got = await thingsOn(req, reply);
    if (!got) return reply;
    const b = body(req);
    try {
      const pic = str(b.picture) && deps.service ? await deps.service.pictureFile(got.user.id, str(b.picture)) : null;
      if (!pic) return reply.code(404).send({ code: "not_found", message: "That picture is not there." });
      const ext = pic.mime === "image/jpeg" ? "jpg" : pic.mime === "image/webp" ? "webp" : "png";
      return send(reply, thingView(await got.t.addImage(got.user.id, { filename: `${(pic.words || "picture").slice(0, 40)}.${ext}`, bytes: pic.bytes, ...(str(b.name) ? { name: str(b.name) } : {}) })), 201);
    } catch (err) { return thingFail(reply, err); }
  });

  app.post(`${BASE}/library/from-creation`, rl, async (req, reply) => {
    const got = await thingsOn(req, reply);
    if (!got) return reply;
    const b = body(req);
    try {
      const rec = str(b.scene) ? await got.s.get(got.user.id, str(b.scene)) : null;
      if (!rec) return reply.code(404).send({ code: "not_found", message: "That creation is not there." });
      const glb = await got.s.glbOf(got.user.id, rec.id);
      if (!glb) return reply.code(409).send({ code: "library", message: "That creation has no model to keep yet. Wait for it to finish building." });
      return send(reply, thingView(await got.t.addModel(got.user.id, { filename: `${rec.creation}.glb`, bytes: glb, ...(str(b.name) ? { name: str(b.name) } : {}) })), 201);
    } catch (err) { return thingFail(reply, err); }
  });

  app.post(`${BASE}/library/:id/rename`, rl, async (req, reply) => {
    const got = await thingsOn(req, reply);
    if (!got) return reply;
    try { return send(reply, thingView(await got.t.rename(got.user.id, idOf(req), str(body(req).name)))); } catch (err) { return thingFail(reply, err); }
  });

  app.delete(`${BASE}/library/:id`, rl, async (req, reply) => {
    const got = await thingsOn(req, reply);
    if (!got) return reply;
    try { await got.t.remove(got.user.id, idOf(req)); return send(reply, { ok: true }); } catch (err) { return thingFail(reply, err); }
  });

  // THE EDITOR'S PACKAGE. Opened by a link, so the signature is the key: it names the film's owner, the film is loaded as that owner, and
  // nobody else's is reachable by it. The zip is written as it is sent: each file is read from the store only when its turn comes, and one
  // that is gone is left out rather than ending a download half way.
  app.get(`${PACK_PATH}*`, rl, async (req, reply) => {
    if (!deps.bots || !deps.service) return off(reply);
    const service = deps.service;
    const key = String((req.params as { "*"?: unknown })["*"] ?? "");
    const q = req.query as { exp?: string; sig?: string };
    const who = filmOfPackKey(key);
    if (!who || !verifyPack(key, q.exp, q.sig)) return reply.code(403).send({ code: "bad_link", message: "This link has expired. Open it again from the app." });
    let pack: Pack;
    try { pack = await service.pack(who.owner, who.film); } catch (err) { return fail(reply, err); }
    if (!pack.entries.length) return reply.code(404).send({ code: "not_found", message: "There is nothing to hand over yet." });
    async function* entries(): AsyncGenerator<ZipEntry> {
      for (const e of pack.entries) {
        if ("text" in e) { yield { name: e.name, bytes: Buffer.from(e.text, "utf8") }; continue; }
        // Only ever the owner's own files, whatever the film says.
        if (ownerOfKey(e.key) !== who!.owner) continue;
        const bytes = await service.file(e.key).catch(() => null);
        if (bytes) yield { name: e.name, bytes };
      }
    }
    const ascii = pack.name.normalize("NFKD").replace(/[^A-Za-z0-9._-]/g, "");
    const plain = /^-?package\.zip$/.test(ascii) || !ascii ? "film-package.zip" : ascii;
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(pack.name)}`)
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .send(Readable.from(zipStream(entries(), { at: new Date(pack.at) })));
  });

  app.get(`${MEDIA_PATH}*`, rl, async (req, reply) => {
    if (!deps.bots || !deps.service) return off(reply);
    const key = String((req.params as { "*"?: unknown })["*"] ?? "");
    const q = req.query as { exp?: string; sig?: string; dl?: string; as?: string };
    if (!ownerOfKey(key) || !verifyMedia(key, q.exp, q.sig)) return reply.code(403).send({ code: "bad_link", message: "This link has expired. Open it again from the app." });
    const bytes = await deps.service.file(key);
    if (!bytes) return reply.code(404).send({ code: "not_found", message: "That file is gone." });
    const type = typeOfKey(key);
    // A subtitle file, or any file asked for with dl=1, is saved rather than shown: what an editor or a platform is given is the file.
    // `as` names it (letters, digits, dashes only; the key's own extension is always kept).
    const ext = key.split(".").pop() ?? "bin";
    if (ext === "srt" || ext === "vtt" || q.dl === "1") {
      const name = (typeof q.as === "string" ? q.as.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60) : "") || "x0bot";
      reply.header("content-disposition", `attachment; filename="${name}.${ext}"`);
    }
    // A part of it, when a part is asked for: an iPhone plays no video from a server that can't, and nobody can jump about in one.
    const part = partAsked(req.headers.range, bytes.length);
    if (part === "none") return reply.code(416).header("content-range", `bytes */${bytes.length}`).send();
    if (part) reply.code(206).header("content-range", `bytes ${part.from}-${part.to}/${bytes.length}`);
    return reply
      .header("accept-ranges", "bytes")
      .header("content-type", type === "text/plain" || ext === "srt" ? "text/plain; charset=utf-8" : type === "text/vtt" ? "text/vtt; charset=utf-8" : type)
      .header("cache-control", "private, max-age=3600")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'")
      .send(part ? bytes.subarray(part.from, part.to + 1) : bytes);
  });
}

/** The one part of a file a `Range` header asks for; null for all of it (also a header with several parts, or one that isn't of bytes). */
export function partAsked(range: string | undefined, size: number): { from: number; to: number } | "none" | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from >= size || from > to ? "none" : { from, to };
}
