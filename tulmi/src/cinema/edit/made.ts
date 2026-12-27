/**
 * ONE EDIT, DONE. Tools go straight to ffmpeg (pixels.ts, sounds.ts, clips.ts). What a model makes is asked for here, and then put into
 * the person's own file so that nothing they did not ask to change is changed: a picture's area is laid back into the original's own
 * pixels, a video's stretch is put back in its place with the original sound under it, a song's part is joined into the original take.
 *
 * Money and waiting go through the job (`Desk`): what a call will cost is checked against what one go may spend BEFORE it is made, what it
 * did cost is charged as it is spent, and a provider's job that takes minutes is written down the moment it starts, so a server that
 * restarts waits for the one already paid for.
 */
import { pcm } from "../dub/sound.js";
import { frames } from "../ffmpeg.js";
import { MediaError } from "../openrouter.js";
import type { Aspect } from "../types.js";
import { append, clipEdit, openVideo, patch, stretch } from "./clips.js";
import { movesTime } from "./ask.js";
import { needsAi, needsStudio, NO_INSIDE, readOp, type Box, type EditOp } from "./ops.js";
import { canvas, cutBy, forModel, isPixelEdit, layBack, marked, onlyThere, padTo, pixelEdit, ratioOf, readCutout } from "./pixels.js";
import { lay, lengthen, openSound, seal, silence, soundEdit, splice, underVideo } from "./sounds.js";
import { changeWords, SONG_MAX, type SongAsk } from "./songWords.js";
import { SONG_USD, SongRefused, type SongChange, type SongMaker, type SongOut } from "./songs.js";
import { MAX_SECTION_SECONDS, MAX_SONG_SECONDS, MIN_SECTION_SECONDS, type Studio, type StudioAsk } from "./studio.js";
import type { EditKind, PendingJob, Work } from "./types.js";

export class EditError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

type Bytes = { bytes: Buffer; type: string };
type Paid = Bytes & { usd: number };

/** A model that changes a clip, as the desk needs to know it. */
export interface ClipEditor { model: string; usd(seconds: number): number; maxPrompt: number; task: boolean }
/** One way to film what comes next from a frame. */
export interface Animator { model: string; aspect: Aspect; res: string; seconds: number; usd: number }

/** The models, behind the desk's own words for them (index.ts wires the real ones). */
export interface Makers {
  /** A picture changed by an instruction. `refs` are what it is shown, each with its one role; the first is the picture itself. */
  picture(ownerId: string, o: { words: string; prompt: string; aspect: string; refs: { bytes: Buffer; type: string; role: string }[] }): Promise<Paid>;
  cutout(o: { prompt: string; image: Bytes }): Promise<Paid>;
  editors(): Promise<ClipEditor[]>;
  animators(o: { width: number; height: number; seconds: number }): Promise<Animator[]>;
  enlarger(): Promise<{ model: string; usd(o: { width: number; height: number; seconds: number; factor: number }): number; max: number } | null>;
  /** Starts a clip at the provider; its job id. */
  startClip(o: { model: string; prompt: string; url?: string; first?: Bytes; task?: boolean; seconds?: number; res?: string; aspect?: Aspect; factor?: number }): Promise<string>;
  clip(job: string): Promise<{ status: "running" } | { status: "failed"; error: string } | { status: "done"; url: string; usd: number | null }>;
  fetchClip(url: string): Promise<Buffer>;
  music(text: string, seconds: number): Promise<Paid | null>;
  effect(text: string, seconds: number): Promise<Paid | null>;
  voice(text: string, who: "woman" | "man"): Promise<Paid>;
  separate(mp3: Buffer, seconds: number): Promise<{ voice: Buffer; others: Buffer[]; usd: number }>;
  /** The song model: every song is made there, and changed there where it can be. */
  songs: SongMaker;
  studio: Studio | null;
}

/** What the job gives an edit while it runs (service.ts). */
export interface Desk {
  ownerId: string;
  makers: Makers;
  /** Attached file n, from 1. */
  file(n: number): Promise<Bytes & { kind: EditKind }>;
  /** Refuses in words when this would take the go over what it may spend. */
  afford(usd: number): void;
  spend(usd: number): Promise<void>;
  pending(): PendingJob | null;
  hold(p: PendingJob | null): Promise<void>;
  /** A short-lived signed address of ours for some bytes, for a model that only takes an address. Gone when `drop` is called. */
  lend(b: Bytes): Promise<{ url: string; drop(): Promise<void> }>;
  /** A song's memory put away in a file of its project, and read back. */
  remember(memory: Buffer): Promise<string>;
  recall(key: string): Promise<Buffer | null>;
  /** The person's words for a song said again without the artist or the known song in them; null when that leaves nothing new. */
  reword(style: string): Promise<string | null>;
  wait(ms: number): Promise<void>;
  now(): number;
}

/** The longest stretch of video a model changes in one go. */
export const MAX_CHANGE_SECONDS = 10;
export const MAX_STEM_SECONDS = 600;
/** A clip bigger than this goes by address. */
const MAX_INSIDE = 12 * 1024 * 1024;
const POLL_MS = 6000;
const CLIP_WAIT_MS = 20 * 60_000;
const STUDIO_WAIT_MS = 15 * 60_000;
const PICTURE_USD = 0.12;
const VOICE_USD = 0.03;

const CLIP = new Set(["trim", "remove", "move", "repeat", "speed", "reverse", "fade", "join"]);
/** Whether a tool makes a video's picture again, or only works on its sound. */
export const remakesPicture = (op: EditOp): boolean => isPixelEdit(op) || CLIP.has(op.do);

/** One edit of one file. */
export async function doEdit(d: Desk, op: EditOp, w: Work, kind: EditKind): Promise<Work> {
  if (needsStudio(op, kind)) return insideSong(d, op, w);
  if (needsAi(op, kind)) {
    if (kind === "image") return pictureEdit(d, op, w);
    if (kind === "video" && (op.do === "change" || op.do === "erase")) return changeClip(d, op, w);
    if (kind === "video" && op.do === "extend") return extendClip(d, op, w);
    if (kind === "video" && op.do === "enlarge") return enlargeClip(d, op, w);
    return onSound(d, op, w, kind);
  }
  if (isPixelEdit(op)) return pixelEdit(op, w, op.do === "place" ? await fileOf(d, op, ["image"]) : null);
  if (kind === "video" && CLIP.has(op.do)) return clipEdit(op, w, op.file ? await fileOf(d, op, ["video"]) : null);
  return onSound(d, op, w, kind);
}

const NEED: Record<EditKind, string> = { image: "a picture", video: "a video", sound: "a recording" };
async function fileOf(d: Desk, op: EditOp, kinds: readonly EditKind[]): Promise<Bytes> {
  if (!op.file) throw new EditError(`Attach ${NEED[kinds[0]!]} to use first.`);
  const f = await d.file(op.file);
  if (!kinds.includes(f.kind)) throw new EditError(`That edit needs ${NEED[kinds[0]!]}, and the file attached isn't one.`);
  return f;
}

// --------------------------------------------------------------------------------------------------------------------- the sound

async function onSound(d: Desk, op: EditOp, w: Work, kind: EditKind): Promise<Work> {
  if (kind === "sound") {
    const out = await soundOnce(d, op, w, true);
    // A song stays one the model can change while all that was done to it since can simply be done again.
    return w.song && !needsAi(op, kind) && !op.file && w.song.since.length < 20 ? { ...out, song: { ...w.song, since: [...w.song.since, op] } } : out;
  }
  if (op.do === "volume" && op.amount === 0 && op.from === undefined && op.to === undefined) return underVideo(w, null);
  // A silent video can be given a sound, but there is nothing in it to change.
  const adds = op.do === "music" || op.do === "voice" || op.do === "effect";
  const own = await openSound(w).catch(() => null);
  if (!own && !adds) throw new EditError("This video has no sound to work on.");
  const base = await lengthen(own ?? await silence(w.seconds), w.seconds);
  return underVideo(w, await soundOnce(d, op, base, false));
}

/** `grows`: a sound on its own may get longer to hold what is added; under a video it stays the video's length. */
async function soundOnce(d: Desk, op: EditOp, w: Work, grows: boolean): Promise<Work> {
  const from = op.from ?? 0;
  const room = Math.max(1, (op.to ?? w.seconds) - from);
  switch (op.do) {
    case "music": {
      let bed: Bytes;
      if (op.file) bed = await fileOf(d, op, ["sound", "video"]);
      else {
        d.afford(0.08);
        const m = await d.makers.music(op.text!, Math.min(180, room));
        if (!m) throw new EditError("The music didn't come back. Try again in a moment.");
        await d.spend(m.usd);
        bed = m;
      }
      return lay(w, bed, { from, ...(op.to !== undefined ? { to: op.to } : {}), volume: op.amount ?? 0.35, loop: true, duck: true });
    }
    case "voice": {
      d.afford(VOICE_USD);
      const v = await d.makers.voice(op.text!, op.pick === "man" ? "man" : "woman");
      await d.spend(v.usd);
      const said = await openSound(v);
      const base = grows && from + said.seconds > w.seconds ? await lengthen(w, from + said.seconds + 0.2) : w;
      return lay(base, said, { from, volume: op.amount ?? 1 });
    }
    case "effect": {
      d.afford(0.08);
      const s = await d.makers.effect(op.text!, Math.min(20, room));
      if (!s) throw new EditError("The sound didn't come back. Try again in a moment.");
      await d.spend(s.usd);
      return lay(w, s, { from, ...(op.to !== undefined ? { to: op.to } : {}), volume: op.amount ?? 0.8 });
    }
    case "stems": {
      if (w.seconds > MAX_STEM_SECONDS) throw new EditError(`I can separate up to ${MAX_STEM_SECONDS / 60} minutes at a time; trim it first.`);
      d.afford(w.seconds * 0.0026);
      const s = await d.makers.separate((await seal(w)).bytes, w.seconds);
      await d.spend(s.usd);
      if (op.pick === "voice") return lengthen({ bytes: s.voice, type: "audio/mpeg" }, w.seconds);
      if (!s.others.length) throw new EditError("There was nothing but the voice in it.");
      let out = await lengthen({ bytes: s.others[0]!, type: "audio/mpeg" }, w.seconds);
      for (const o of s.others.slice(1)) out = await lay(out, { bytes: o, type: "audio/mpeg" }, { from: 0, volume: 1 });
      return out;
    }
    case "join": return soundEdit(op, w, await fileOf(d, op, ["sound", "video"]));
    default: return soundEdit(op, w);
  }
}

// ------------------------------------------------------------------------------------------------------------------- the picture

/** What has to stay when the change is of a kind that "keep everything" would forbid. */
const KEEPS: Readonly<Record<string, string>> = {
  angle: "Only the camera has moved: the same people and faces, clothes, pose, objects, place, light, colours and style, seen from there.",
  light: "Only the light changes: the same people and faces, pose, objects, place, framing and camera. Nothing moved, added or cropped.",
  place: "Only what is around them changes, with light that fits it: the same people and faces, clothes, pose and objects, the same size and place in the frame, the same camera.",
  camera: "The same people, action, place and light; only the way the camera moves is different.",
};
const SAME = "Keep everything else exactly as it is: the same people and faces, pose, framing, camera, light, colours and background. Same composition, nothing moved or cropped.";
/** The shapes a picture is asked for in. */
const PICTURE_SHAPES = ["1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2", "4:3", "21:9"] as const;
/** The shape nearest to a size. */
export function nearShape<T extends string>(w: number, h: number, shapes: readonly T[]): T {
  const off = (s: T): number => Math.abs(Math.log(ratioOf(s) / (w / h)));
  return shapes.reduce((best, s) => (off(s) < off(best) ? s : best));
}

async function pictureEdit(d: Desk, op: EditOp, w: Work): Promise<Work> {
  if (op.do === "cutout") return cutOut(d, op, w);
  const grow = op.do === "expand";
  const shape = grow ? op.pick! : nearShape(w.width, w.height, PICTURE_SHAPES);
  const pad = canvas(w.width, w.height, shape);
  if (grow && pad.width - w.width < 8 && pad.height - w.height < 8) throw new EditError("It already has that shape.");
  d.afford(PICTURE_USD);
  const seen = await forModel(await padTo(w.bytes, w.width, w.height, pad));
  const refs: { bytes: Buffer; type: string; role: string }[] = [{ ...seen, role: "the picture to edit; the result is this same picture with only the change asked for" }];
  if (op.area) refs.push({ ...(await forModel(await marked(w.bytes, w.width, w.height, op.area, pad))), role: "the same picture with a pink outline round the only part that may change; never draw the outline itself" });
  if (op.file && op.do === "change") refs.push({ ...(await fileOf(d, op, ["image"])), role: "what to use in the change, as the instruction says" });
  const padded = pad.width !== w.width || pad.height !== w.height;
  const room = padded && !grow ? " The blurred strips along the edges are only padding: leave them." : "";
  const prompt = grow
    ? `Extend this picture outwards: replace the blurred area round it with a seamless continuation of the same scene, matching perspective, light, texture and style. The sharp picture in the middle stays exactly as it is and where it is.${op.text ? ` In the new area: ${op.text}.` : ""}`
    : op.do === "erase"
      ? `Remove ${op.text ?? "what is inside the outline"} from this picture completely, with its shadow and reflection, and rebuild what was behind it so nothing shows it was there. ${SAME}${room}`
      : `Edit this picture: ${op.text}. ${KEEPS[op.pick ?? ""] ?? SAME}${room}`;
  const made = await d.makers.picture(d.ownerId, { words: op.text ?? (grow ? "extend the scene" : "remove what is outlined"), prompt, aspect: shape, refs });
  await d.spend(made.usd);
  return layBack(w, made, pad, { ...(op.area ? { area: op.area } : {}), ...(op.shape ? { shape: op.shape } : {}), ...(grow ? { keepCanvas: true } : {}) });
}

async function cutOut(d: Desk, op: EditOp, w: Work): Promise<Work> {
  d.afford(PICTURE_USD);
  const made = await d.makers.cutout({
    prompt: `Remove the background of this picture completely, leaving only ${op.text ?? "the main subject"} on a transparent background. The subject stays pixel for pixel the same: same size, same place in the frame, same pose, face, colours and details, with clean natural edges and hair. No shadow, no outline.`,
    image: await forModel(w.bytes),
  });
  await d.spend(made.usd);
  const r = await readCutout(w, made);
  if (r.clear < 0.02) throw new EditError("The background didn't come off cleanly this time. Say what the subject is and try again.");
  return cutBy(w, made, r.off < 14);
}

// --------------------------------------------------------------------------------------------------------------------- the video

/** Waits for a clip that has been started; null when the provider failed it. */
async function clipOf(d: Desk, p: PendingJob): Promise<Buffer | null> {
  const until = d.now() + CLIP_WAIT_MS;
  let lost = 0;
  for (;;) {
    const s = await d.makers.clip(p.id).catch((err: unknown) => { if (++lost > 5) throw err; return { status: "running" as const }; });
    if (s.status === "done") {
      const bytes = await d.makers.fetchClip(s.url);
      await d.hold(null);
      await d.spend(s.usd ?? p.usd);
      return bytes;
    }
    if (s.status === "failed" || d.now() > until) { await d.hold(null); return null; }
    await d.wait(POLL_MS);
  }
}

/** A part of the frame in words, for a video model, which takes no marks. */
export function whereIs(a: Box): string {
  const x = a.x + a.w / 2, y = a.y + a.h / 2;
  const up = y < 0.36 ? "upper" : y > 0.64 ? "lower" : "", side = x < 0.36 ? "left" : x > 0.64 ? "right" : "";
  return `in the ${[up, side].filter(Boolean).join(" ") || "middle"} of the frame`;
}

const refused = (err: unknown): boolean => err instanceof MediaError && (err.code === "bad_request" || err.code === "gone" || err.code === "failed");

async function changeClip(d: Desk, op: EditOp, w: Work): Promise<Work> {
  const from = op.from ?? 0, to = Math.min(op.to ?? w.seconds, w.seconds);
  const length = to - from;
  if (length > MAX_CHANGE_SECONDS + 0.05) throw new EditError(`I can change up to ${MAX_CHANGE_SECONDS} seconds of a video at a time. Say which part, like "from 0:03 to 0:09".`);
  if (length < 1) throw new EditError("Give me at least a second of it to change.");
  // Put back in its place in time, and where a part of the frame was marked, only in that part of it.
  const back = async (got: Buffer): Promise<Work> => {
    const out = await patch(w, { bytes: got, type: "video/mp4" }, from, to);
    return op.area ? onlyThere(w, out, { area: op.area, ...(op.shape ? { shape: op.shape } : {}) }) : out;
  };
  const had = d.pending();
  if (had?.on === "video") {
    const got = await clipOf(d, had);
    if (got) return back(got);
  }
  const part = await stretch(w, from, to);
  const where = op.area ? ` ${whereIs(op.area)}` : "";
  const prompt = op.do === "erase"
    ? `Remove ${op.text ?? "what is"}${where} from the whole clip, with its shadow and reflection, and rebuild what is behind it. Keep everything else, the motion, the camera and the timing exactly as they are.`
    : `${op.text}${where ? ` (only${where})` : ""}. ${KEEPS[op.pick ?? ""] ?? "Keep everything else, the people, the motion, the camera and the timing exactly as they are."}`;
  const editors = (await d.makers.editors()).slice(0, 3);
  if (!editors.length) throw new EditError("Video can't be changed just now. Try again in a few minutes.", 503);
  let over: unknown = null, tried = false;
  for (const e of editors) {
    const usd = e.usd(length);
    try { d.afford(usd); } catch (err) { over = err; continue; }
    tried = true;
    // First with the clip inside the request, so nothing of the person's has an address; a model that only reads addresses gets one of
    // ours that is signed, lasts minutes, and is taken away as soon as the model is done.
    for (const way of part.bytes.length > MAX_INSIDE ? (["link"] as const) : (["inside", "link"] as const)) {
      const lent = way === "link" ? await d.lend(part) : null;
      try {
        const url = lent?.url ?? `data:video/mp4;base64,${part.bytes.toString("base64")}`;
        const id = await d.makers.startClip({ model: e.model, prompt: prompt.slice(0, e.maxPrompt), url, task: e.task });
        const p: PendingJob = { on: "video", id, model: e.model, usd, way };
        await d.hold(p);
        const got = await clipOf(d, p);
        if (got) return await back(got);
      } catch (err) {
        // Whatever is wrong with a clip sent inside the request (too big, not read), an address may still do.
        const later = err instanceof MediaError && (err.code === "no_credit" || err.code === "busy");
        if (later || (way === "link" && !refused(err)) || !(err instanceof MediaError)) throw err;
      } finally {
        await lent?.drop().catch(() => undefined);
      }
    }
  }
  if (over && !tried) throw over;
  throw new EditError("That change didn't work on this clip. Try saying it another way, or a shorter part.", 502);
}

async function extendClip(d: Desk, op: EditOp, w: Work): Promise<Work> {
  const had = d.pending();
  if (had?.on === "video") {
    const got = await clipOf(d, had);
    if (got) return append(w, { bytes: got, type: "video/mp4" });
  }
  const want = Math.min(15, op.amount ?? 5);
  const last = await d.makers.animators({ width: w.width, height: w.height, seconds: want });
  if (!last.length) throw new EditError("Video can't be made longer just now. Try again in a few minutes.", 503);
  const first = { bytes: (await frames(w.bytes, 1)).last, type: "image/png" };
  const prompt = `Continue this shot from its first frame without a cut: ${op.text ?? "the same action goes on naturally"}. The same people, place, light, lens and camera movement.`;
  const got = await filmFrom(d, last, first, prompt);
  if (got) return append(w, { bytes: got, type: "video/mp4" });
  throw new EditError("The next part didn't come out. Say what should happen in it and try again.", 502);
}

/** A clip that starts from a frame, from the first of these cameras that gives one. */
async function filmFrom(d: Desk, cameras: readonly Animator[], first: Bytes, prompt: string): Promise<Buffer | null> {
  for (const a of cameras.slice(0, 2)) {
    d.afford(a.usd);
    try {
      const id = await d.makers.startClip({ model: a.model, prompt, first, seconds: a.seconds, res: a.res, aspect: a.aspect });
      const p: PendingJob = { on: "video", id, model: a.model, usd: a.usd };
      await d.hold(p);
      const got = await clipOf(d, p);
      if (got) return got;
    } catch (err) {
      if (!refused(err)) throw err;
    }
  }
  return null;
}

/** A picture brought to life: a clip that starts from it. */
export async function filmPicture(d: Desk, w: Work, o: { text: string; seconds: number }): Promise<Work> {
  const had = d.pending();
  let got = had?.on === "video" ? await clipOf(d, had) : null;
  if (!got) {
    const cameras = await d.makers.animators({ width: w.width, height: w.height, seconds: o.seconds });
    if (!cameras.length) throw new EditError("Pictures can't be brought to life just now. Try again in a few minutes.", 503);
    const prompt = `Bring this picture to life as one continuous shot that starts exactly from it: ${o.text || "gentle, natural movement that suits it"}. The same people, faces, clothes, place, light and style all the way through.`;
    got = await filmFrom(d, cameras, await forModel(w.bytes), prompt);
  }
  if (!got) throw new EditError("It didn't come to life this time. Say what should move and try again.", 502);
  return openVideo({ bytes: got, type: "video/mp4" }, true);
}

async function enlargeClip(d: Desk, op: EditOp, w: Work): Promise<Work> {
  const had = d.pending();
  // The enlarged picture, with the sound it had.
  const done = async (bytes: Buffer): Promise<Work> => {
    const big = await openVideo({ bytes, type: "video/mp4" }, true);
    const own = await openSound(w).catch(() => null);
    return own ? underVideo(big, own) : big;
  };
  if (had?.on === "video") { const got = await clipOf(d, had); if (got) return done(got); }
  const m = await d.makers.enlarger();
  if (!m) throw new EditError("Video can't be enlarged just now. Try again in a few minutes.", 503);
  const factor = Math.min(m.max, op.amount ?? 2);
  if (Math.max(w.width, w.height) * factor > 4200) throw new EditError("It is already as big as I can make it.");
  const usd = m.usd({ width: w.width, height: w.height, seconds: w.seconds, factor });
  d.afford(usd);
  const lent = await d.lend(w);
  try {
    const p: PendingJob = { on: "video", id: await d.makers.startClip({ model: m.model, prompt: "", url: lent.url, factor }), model: m.model, usd };
    await d.hold(p);
    const got = await clipOf(d, p);
    if (got) return await done(got);
  } catch (err) {
    if (!refused(err)) throw err;
  } finally {
    await lent.drop().catch(() => undefined);
  }
  throw new EditError("It couldn't be enlarged just now. Try again in a moment.", 502);
}

// ---------------------------------------------------------------------------------------------------------------------- the song

const VOICE_NO = "There is singing in it, and I can only change the inside of a song with singing when I made it here. I can still cut it, fade it, take the voice out, or change its volume, speed and tone.";
const WORDS_NO = "The song model wouldn't make that. Describe the style instead of naming an artist or a song, and use words of your own.";

async function songOut(d: Desk, ask: () => Promise<SongOut>): Promise<Work> {
  d.afford(SONG_USD);
  const r = await ask().catch((err: unknown) => { throw err instanceof SongRefused ? new EditError(err.why === "voice" ? VOICE_NO : WORDS_NO, 422) : err; });
  await d.spend(r.usd);
  const w = await openSound(r);
  return r.memory ? { ...w, song: { key: await d.remember(r.memory), bytes: r.memory.length, since: [], plan: r.plan, seconds: w.seconds } } : w;
}

/** What our own tools did, done again to a song that was just changed. */
async function again(w: Work, since: readonly EditOp[]): Promise<Work> {
  let out = w;
  for (const op of since) {
    const r = readOp(op, { kind: "sound", seconds: out.seconds, files: 0, studio: false });
    if ("op" in r) out = await soundEdit(r.op, out);
  }
  return w.song ? { ...out, song: { ...w.song, since: [...since] } } : out;
}

/** A new song from words. A short one is cut from the shortest the model makes, and faded out. */
export async function newSong(d: Desk, o: SongAsk): Promise<Work> {
  const make = (s: SongAsk): Promise<Work> => songOut(d, () => d.makers.songs.make(s));
  let w: Work;
  try { w = await make(o); } catch (err) {
    // An artist's name or a known song in what they said: the same wish without it, once.
    const style = err instanceof EditError && err.status === 422 ? await d.reword(o.style) : null;
    if (!style) throw err;
    w = await make({ ...o, style });
  }
  if (o.seconds >= 45 || w.seconds <= o.seconds + 3) return w;
  return again(w, [{ do: "trim", from: 0, to: o.seconds }, { do: "fade", pick: "out", amount: 2 }]);
}

/**
 * A change inside a song. One the song model made goes back to it as it was made, sung or not, and what our tools did since is done again
 * to what comes back. Any other goes to the music studio where there is one, and else to the song model as a recording, which it takes
 * only when nobody sings in it.
 */
async function insideSong(d: Desk, op: EditOp, w: Work): Promise<Work> {
  const songs = d.makers.songs.changes ? d.makers.songs : null;
  const studio = d.makers.studio && op.do !== "song";
  // A change the studio was already doing when the server stopped is waited for there.
  if (studio && d.pending()?.on === "studio") return studioEdit(d, op, w);
  const total = w.seconds + (op.amount ?? 30);
  const ask = async (o: Omit<SongChange, "ask">, seconds = w.seconds): Promise<Work> => {
    if (op.do === "extend" && total > SONG_MAX + 5) throw new EditError(`A song can be up to ${SONG_MAX / 60} minutes long.`);
    // One whose end was cut off is still whole at the model: only what is missing past that is asked for.
    const words = op.do === "extend" ? { ...op, amount: Math.max(5, total - seconds) } : op;
    return songOut(d, () => songs!.change({ ask: changeWords(words, seconds), ...o }));
  };
  if (songs && w.song) {
    const { key, seconds } = w.song;
    // A longer one has a new end: what was cut or faded at the old one is not done again.
    const since = op.do === "extend" ? w.song.since.filter((x) => !(x.do === "trim" && !x.from) && !(x.do === "fade" && x.pick === "out")) : w.song.since;
    // Its times are the model's own only while nothing before them was cut, stretched or turned round since.
    const lost = since.some(movesTime) && (op.do === "section" || op.do === "extend");
    const memory = lost ? null : await d.recall(key);
    if (memory) return again(await ask({ memory }, seconds), since);
    if (lost && !studio) throw new EditError("It was cut or sped up after it was made, so that part can't be found in the song any more. Go back to before that with Undo, change the part, then cut it again.");
  }
  if (studio) return studioEdit(d, op, w);
  if (!songs) throw new EditError(NO_INSIDE, 503);
  if (w.seconds < 3 || w.seconds > SONG_MAX + 5) throw new EditError(`I can change the inside of a song of up to ${SONG_MAX / 60} minutes; trim it first.`);
  const mp3 = await seal(w);
  return ask({ sound: { bytes: mp3.bytes, type: mp3.type } });
}

export async function askStudio(d: Desk, a: StudioAsk): Promise<Work> {
  const s = d.makers.studio;
  if (!s) throw new EditError("The music studio isn't set up here.", 503);
  const had = d.pending();
  let id = had?.on === "studio" ? had.id : "";
  if (!id) {
    id = await s.start(a);
    await d.hold({ on: "studio", id, model: "studio", usd: 0 });
  }
  const until = d.now() + STUDIO_WAIT_MS;
  let lost = 0;
  for (;;) {
    const st = await s.state(id).catch((err: unknown) => { if (++lost > 5) throw err; return { status: "running" as const }; });
    if (st.status === "done") {
      const got = await openSound(await s.fetch(st.path));
      await d.hold(null);
      return got;
    }
    if (st.status === "failed" || d.now() > until) {
      await d.hold(null);
      throw new EditError("The music studio couldn't make that. Try saying it another way.", 502);
    }
    await d.wait(POLL_MS / 2);
  }
}

async function studioEdit(d: Desk, op: EditOp, w: Work): Promise<Work> {
  if (w.seconds > MAX_SONG_SECONDS) throw new EditError(`The music studio takes up to ${MAX_SONG_SECONDS / 60} minutes at a time; trim it first.`);
  const style = op.text ?? "";
  const words = op.lyrics ? { lyrics: op.lyrics } : {};
  if (op.do === "section") {
    const from = op.from!, to = op.to!;
    if (to - from < MIN_SECTION_SECONDS || to - from > MAX_SECTION_SECONDS) throw new EditError(`A part made again is between ${MIN_SECTION_SECONDS} and ${MAX_SECTION_SECONDS} seconds long.`);
    return splice(w, await askStudio(d, { task: "section", style, ...words, source: w, from, to }), from, to);
  }
  if (op.do === "extend") {
    const add = Math.min(MAX_SECTION_SECONDS - 5, op.amount ?? 30);
    const total = w.seconds + add;
    if (total > MAX_SONG_SECONDS) throw new EditError(`A song can be up to ${MAX_SONG_SECONDS / 60} minutes long.`);
    // The song with silence after it; the studio fills the silence from a breath before the end, so the join is inside what it hears.
    const from = Math.max(0, w.seconds - 1.5);
    const long = await lengthen(w, total);
    return splice(long, await askStudio(d, { task: "section", style, ...words, source: long, from, to: total }), from, total);
  }
  if (op.do === "cover") return askStudio(d, { task: "cover", style, ...words, source: w, close: op.amount ?? 0.6 });
  const made = await askStudio(d, op.do === "layer"
    ? { task: "layer", style, ...words, source: w, track: op.pick! }
    : { task: "band", style, ...words, source: w });
  // The studio gives the new part alone, to be laid with the song; where it already plays the song too, that is the whole answer.
  return (await alreadyIn(w, made)) ? made : lay(w, made, { from: 0, volume: 0.9 });
}

/** How far two sounds' waves move together, not only their loudness: 1 is the same sound, 0 another one. */
export async function sameWave(a: Work, b: Work): Promise<number> {
  const [x, y] = await Promise.all([pcm(a.bytes, "flac", 4000), pcm(b.bytes, "flac", 4000)]);
  const n = Math.min(x.length, y.length);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) { xy += x[i]! * y[i]!; xx += x[i]! * x[i]!; yy += y[i]! * y[i]!; }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
}
/** Whether one sound is already heard inside another. */
export const alreadyIn = async (a: Work, b: Work): Promise<boolean> => (await sameWave(a, b)) > 0.35;
