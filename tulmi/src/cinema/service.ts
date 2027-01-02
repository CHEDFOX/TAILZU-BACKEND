/**
 * THE CINEMA BOT'S ENGINE ROOM (docs/cinema.md): runs what flow.ts says each film needs, keeps the money, and answers the routes.
 *
 * A TICK every few seconds reads the films with work to do (store.working), asks flow.steps what each needs now, and starts those steps,
 * so many at once (flow.LIMITS), one of each kind per shot (a lock per step). A step does its slow work (a model, a provider, ffmpeg) with
 * no lock held, then takes the film's own lock, reads the film again and writes only what it made. So a person editing a shot while a take
 * of another shot finishes loses nothing, and a server restart picks every film up where it was (the steps are all decided from the film).
 *
 * Every step runs AS THE FILM'S OWNER (privacy/aiGate asPerson): their AI consent is asked for each call to OpenRouter, and what it cost
 * is put on their meter (usage/cost chargeUsd, as the "cinema" bot) and on the film (spentPaise). Before a paid step starts, what it will
 * cost is set aside (`reserved`), so steps running at once cannot pass the film's budget.
 *
 * The person never sees a cost (their plan covers the films): they say go twice, Make the storyboard and Film it, and the budget is ours,
 * a guard rail set from the quotes (quote.ts):
 *   approveScript   the storyboard's quote (boardQuote, plus a quarter for stills the eye sends back)
 *   approveBoard    the film's quote (filmQuote: the takes, a reserve for retakes, the music)
 *   extend          when the retakes need more, by itself (a quarter more at a time), as long as the plan's allowance says yes and it
 *                   stays under CINEMA_FILM_MAX_PAISE for the film and CINEMA_DAILY_PAISE for the person's day; past those the film waits
 *                   (hold "budget") and its page says it carries on tomorrow
 * Writing the script and the bot's own reading of a picture are on the person's meter but not the film's budget.
 *
 * Pushes (push/engine): the storyboard is ready (cinema_board), the film waits for them (cinema_hold), the film is ready (cinema_ready).
 * Never a word of the film in a push: its title only.
 */
import { filmsOn } from "./films.js";
import { asksBoard, asksScript, laneFor, laneOf } from "./producer.js";
import { randomUUID } from "node:crypto";
import { usdToPaise } from "../code/brain/money.js";
import { asPerson } from "../privacy/aiGate.js";
import { animaticPrint, castVoice, characterSheetPrompt, linePrint, spotPrint, spotPrompt, tonePrint, tonePrompt, lipSyncPrompt, lookPrompt, motionPrompt, musicPrint, placeSheetPrompt, runPrompt, stillPrompt, stillRefs, subjectBias, takePrint, voicePrint } from "./compile.js";
import { frameOf, shotWindow, SPOT_SECONDS, spotAt, toneSeconds } from "./cut.js";
import { animaticOf, blankShot, cannotMake, prints, refresh, shotOf, stepKey, steps, type Step } from "./flow.js";
import { IMAGE_CRAFT, stillModel, stillResolution, type CatalogImageModel } from "./imageModels.js";
import { packOf, type Pack } from "./handoff/pack.js";
import { castKey, filmKey, isCinemaKey, pictureKey, signMedia, signPack, typeOfKey } from "./media.js";
import type { CatalogModel, JobModel } from "./models.js";
import { makePicture, meanOf, readAsk, treatmentMode, understandPicture } from "./pictures.js";
import { propose, type Proposal } from "./propose.js";
import { compareSaid, spellNumbers, type Heard } from "./voiceCheck.js";
import { howRead, publicFilm, publicPicture, type FilmPublic, type HowRead, type PictureView } from "./public.js";
import { askThrough, direct, readDepth, readRequest, revise, type ReadAsk, type Think } from "./plan.js";
import { SCREEN_CAP, SCREEN_FRAMES, screen } from "./screening.js";
import { treatmentFrom, type Treatment } from "./treatment/index.js";
import { afterCheck, MAX_TRIES, mean, parseVerdict, PROVIDER_FAILS, shotFacts } from "./qc.js";
import { bookOf, recordView, type Book, type Seen, type Tally, type Work } from "./record.js";
import { boardQuote, candidatesFor, filmQuote } from "./quote.js";
import { editUsd, editable, pickJob, route, runFrom, showsPeople, wantsLipSync, whyNone } from "./route.js";
import { CRAFT, upscaleUsd } from "./models.js";
import { filmKeys, type Picture, type CinemaStore } from "./store.js";
import { ASPECTS, filmShape, TIERS, type Aspect, type Character, type Film, type FilmLike, type FilmRow, type ShotCard, type Take, type Tier, type Verdict } from "./types.js";

export const TICK_MS = 5_000;
/** How much longer than it runs a shot is filmed, for the editor's in and out (`withHandle`). */
export const HANDLE_SECONDS = 1;
/**
 * How long a sheet, a still or a voice-over that just failed is left before it is asked for again: this after the first failure, twice
 * this after the second. The tick comes every five seconds, so without it three strikes (flow.ts STEP_TRIES) took fifteen: a provider's
 * short outage, or a catalog that came back empty for a moment, failed every film drawing its storyboard for good.
 */
export const STEP_REST_MS = 30_000;
/** How often a film that ran out of budget is looked at for more. */
const MORE_REST_MS = 10 * 60_000;
/** The steps that count strikes towards giving up (flow.ts stuck), and so rest between them. */
const COUNTED: ReadonlySet<Step["kind"]> = new Set(["sheet", "still", "voice"]);
/** Longer than any script takes to write. */
export const WRITING_MS = 10 * 60_000;
/** A storyboard's price is the quote plus this share, for stills the eye sends back. */
export const BOARD_SPARE = 0.25;
/** How many other cuts of one film we keep: three shapes, with and without captions, is more than anyone needs. */
const EDITIONS_MAX = 5;
/**
 * What a failure says in the log. The name alone ("CinemaError", "Error") says nothing at all: a run where every reference sheet failed
 * took three separate probes to find out that the model catalog had come back empty, because the one line written about it was the word
 * "CinemaError". The message is cut short because it may carry a provider's prose.
 */
const why = (err: unknown): string => {
  const e = err as { name?: string; code?: string; message?: string } | null;
  const msg = typeof e?.message === "string" ? e.message.replace(/\s+/g, " ").slice(0, 200) : "";
  return [e?.code ?? e?.name ?? "error", msg].filter(Boolean).join(": ");
};
/** How many of the sounds of what is seen a film gets (cut.ts SPOT_SECONDS is how long each runs): a sound on every cut is a cartoon. */
const SPOTS_MAX = 6;
/** An enlargement: how much bigger, the largest film we can send as bytes, and how long we wait for it. */
const BIG_FACTOR = 2;
const BIG_MAX_BYTES = 24 * 1024 * 1024;
const BIG_POLLS = 60;
const BIG_POLL_MS = 10_000;
/** How long we wait for one take that covers several shots: it is longer than one shot, but not an enlargement. */
const RUN_POLLS = 40;
/** Frames the eye is shown from each take. */
const EYE_FRAMES = 5;
/** The largest clip we will hand to an edit model as bytes, when it will not work from the job that made it. */
const MEND_MAX_BYTES = 12 * 1024 * 1024;
const MAX_FILMS_LISTED = 30;

export class CinemaError extends Error {
  constructor(public readonly status: number, message: string, public readonly code: string) {
    super(message);
    this.name = "CinemaError";
  }
}

export type CinemaPushKind = "cinema_ready" | "cinema_board" | "cinema_hold";
export type CinemaNotify = (userId: string, msg: { kind: CinemaPushKind; key: string; vars: Record<string, string>; data: Record<string, string> }) => Promise<unknown>;

export interface MediaPorts {
  image: (o: { model: string; prompt: string; aspect: string; refs?: string[]; resolution?: string; format?: "png" | "jpeg" | "svg" }) => Promise<{ bytes: Buffer; type: string; usd: number }>;
  startVideo: (a: {
    model: string; prompt: string; seconds: number; res: string; aspect: Aspect | ""; first: string; last?: string | null; audio: boolean;
    /** A clip to work on rather than a still: the OpenRouter job of ours that made it, or its bytes as a data URL (openrouter.ts VideoAsk). */
    source?: { job: string } | { url: string } | null;
    /** Our own recording, as a data URL, for a model that moves a mouth with it. */
    voice?: string | null;
    upscale?: { factor: number; creativity?: number } | null;
  }) => Promise<string>;
  videoStatus: (job: string) => Promise<{ status: "running" } | { status: "done"; url: string; usd: number | null } | { status: "failed"; error: string }>;
  fetchVideo: (url: string) => Promise<Buffer>;
  music: (prompt: string, seconds: number) => Promise<{ bytes: Buffer; usd: number } | null>;
  tts: (text: string, voice: string) => Promise<{ audio: Buffer; usd: number }>;
  /** The voice-over heard back, to check it says what it should (voiceCheck.ts). Absent: the recording is kept unheard. */
  hear?: (audio: Buffer, language: string) => Promise<Heard>;
  /** `sound`: whether the clip has a sound track (absent from a port that does not look). */
  frames: (bytes: Buffer, n: number) => Promise<{ frames: Buffer[]; last: Buffer; seconds: number; sound?: boolean }>;
  seconds: (bytes: Buffer) => Promise<number>;
  cut: (input: {
    shots: {
      video: Buffer; link: ShotCard["link"]; lines: string[];
      vo: { audio: Buffer; text: string; seconds: number; words?: { word: string; start: number; end: number }[] } | null;
      /** Where the subject sits across the frame (-1 to 1), for a cut that crops to another shape. */
      bias?: number;
      /** What the take's picture measures, so the cut can match the shots to each other (cut.ts gradeOf). */
      levels?: { y: number; u: number; v: number } | null;
      /** The editor's window on the take (cut.ts editWindow). Absent: the whole take. */
      use?: { from: number; to: number } | null;
    }[];
    music: Buffer | null;
    /** The room the film is in, under the whole of it. */
    tone?: Buffer | null;
    /** The sounds of what is seen: each one, and where in the film it happens. */
    spots?: { audio: Buffer; at: number }[];
    aspect: Aspect; height: 720 | 1080;
    /** "crop" fills the frame and loses the edges, for another shape of the same film; the film itself pads. */
    fit?: "pad" | "crop";
    /** Draw the words into the picture as well. `language` says which letters they are in, so a font for them can be found. */
    captions?: boolean;
    language?: string;
  }) => Promise<{ video: Buffer; srt: string | null; seconds: number; blanks?: number[]; captions?: boolean }>;
  /** Several frames tiled into one picture for the checker; null when they cannot be tiled, and then each is sent on its own. */
  sheet?: (frames: readonly Buffer[]) => Promise<Buffer | null>;
  /** A storyboard frame held for a length of time, with a slow drift across it (ffmpeg.ts stillClip). Absent: no animatic. */
  hold?: (bytes: Buffer, o: { seconds: number; width: number; height: number; drift?: -1 | 0 | 1 }) => Promise<Buffer>;
  /** How long a take stands frozen at its head and its tail (ffmpeg.ts deadEnds), for the editor's in and out. Absent: takes are used whole. */
  deadEnds?: (bytes: Buffer) => Promise<{ head: number; tail: number } | null>;
  /** Whether a clip has a sound track, asked of takes filmed before that was kept (the editor's package). Absent: assumed to have one. */
  hasSound?: (bytes: Buffer) => Promise<boolean>;
  /** What a take's picture measures, for the grade that makes one film of shots from several models. Absent: the takes are left as they came. */
  levels?: (bytes: Buffer) => Promise<{ y: number; u: number; v: number } | null>;
  /** A sound that is not music: the room a film is in, or the sound of what is seen in a shot. Absent: the film keeps only what the takes came with. */
  sfx?: (words: string, seconds: number) => Promise<{ bytes: Buffer; usd: number }>;
  /** One take cut apart at the beats, for several shots filmed in one go (ffmpeg.ts slice). Absent: each shot is filmed on its own. */
  slice?: (bytes: Buffer, starts: readonly number[]) => Promise<{ video: Buffer; last: Buffer; seconds: number }[]>;
}

export interface CinemaDeps {
  store: CinemaStore;
  blobs: { put(key: string, data: Buffer, type: string): Promise<void>; get(key: string): Promise<Buffer | null>; delete(key: string): Promise<void> };
  /** The model gateway, as the person (callModel with json: true). */
  think: (userId: string) => Think;
  /** The animators' catalog, the image models, and the one-job models (models.ts allJobs: the edit, the lip sync, the enlargement). */
  models: () => Promise<{ video: CatalogModel[]; image: CatalogImageModel[]; jobs: JobModel[] }>;
  media: MediaPorts;
  /** Onto the person's usage meter, in dollars. */
  charge: (userId: string, usd: number) => void;
  aiAllowed: (userId: string) => Promise<boolean>;
  /** The plan's allowance: its refusal in words, or null (usage/metering enforceQuota). Asked before a film is extended by itself. */
  allowance?: (userId: string) => Promise<string | null>;
  notify: CinemaNotify;
  /** Tells the person's open screens to read again. */
  live: (userId: string) => void;
  fx: number;
  filmMaxPaise: number;
  dailyPaise: number;
  /** CINEMA_TREATMENT: how a film's request is read before the director writes it (plan.ts readRequest). Absent: off, and a film is written from the request alone. */
  treatment?: "off" | "auto" | "deep";
  now?: () => number;
  id?: () => string;
  log?: (line: string) => void;
}

/** A film as a screen reads it: the film as the person sees it (public.ts: never a model, a prompt, a provider's job or a cost), and
 *  links to everything it made. Never a cost: the person's plan covers their films. */
export interface FilmView {
  film: FilmPublic;
  title: string;
  /** Signed links, by media key. */
  links: Record<string, string>;
  /** A signed link to the editor's package (handoff/pack.ts), present only once there is something in it to hand over. */
  pack?: string;
}

/** One thing a session made, as its screen draws it: a film at whatever stage it has reached, or a picture. Never a model or a cost. */
/** A film as a talk draws it while it is made and after. */
export type FilmMade = Extract<MadeInSession, { kind: "film" }>;
export type MadeInSession =
  | {
    kind: "film"; id: string; at: number; title: string; status: Film["status"]; hold: Film["hold"]; aspect: Aspect;
    seconds: number; shots: number; done: number; poster?: string; film?: string;
    /** The animatic, while the storyboard waits to be approved: the film as it will run, before it is filmed. */
    animatic?: string; animaticSeconds?: number;
  }
  | ({ kind: "picture"; id: string; at: number; title: string; url: string } & HowRead);

const filmMade = (f: Film): FilmMade => {
  const poster = f.shots.find((s) => s.still)?.still ?? null;
  return {
    kind: "film", id: f.id, at: f.createdAt, title: f.script?.bible.title || f.idea.slice(0, 60),
    status: f.status, hold: f.hold, aspect: f.aspect, seconds: f.cut.seconds || f.length,
    shots: f.script?.shots.length ?? 0, done: f.shots.filter((s) => s.status === "ok").length,
    ...(poster ? { poster: signMedia(poster) } : {}),
    ...(f.cut.animatic ? { animatic: signMedia(f.cut.animatic), animaticSeconds: f.cut.animaticSeconds ?? 0 } : {}),
    ...(f.cut.video ? { film: signMedia(f.cut.video) } : {}),
  };
};

export interface CinemaOverview {
  films: FilmRow[];
  pictures: PictureView[];
  cast: (Character & { url: string | null })[];
}

type CutShots = Parameters<MediaPorts["cut"]>[0]["shots"];

/** The shapes a picture is made in (pictures.ts); a card's other shapes leave the model's own reading in charge. */
const PICTURE_SHAPES: ReadonlySet<string> = new Set(["1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2", "4:3", "21:9"]);

const dataUrl = (bytes: Buffer, type: string): string => `data:${type};base64,${bytes.toString("base64")}`;

/**
 * What kind of picture some bytes are, from their first bytes. The image models answer in JPEG as often as PNG (a live run: Gemini's stills
 * come back as JPEG), and a data URL that calls a JPEG a PNG is a lie some providers refuse or decode wrongly. PNG when it cannot tell.
 */
export function imageType(b: Buffer): string {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return "image/png";
}

/** A picture of ours as a data URL, typed by what it really is. */
const imageUrl = (bytes: Buffer): string => dataUrl(bytes, imageType(bytes));
/** What a picture made like an earlier one takes from it. */
const LIKE_ROLE = "the look only: its style, colours, light, lettering and layout; nothing and nobody that is in it";
/** How long the book is trusted before it is read again. */
const BOOK_MS = 10 * 60_000;
/** Understudy to lead, from our judgment (models.ts CRAFT.under, imageModels.ts IMAGE_CRAFT.under): what the record is asked about. */
const underMap = (craft: Readonly<Record<string, { under?: string }>>): Record<string, string> =>
  Object.fromEntries(Object.entries(craft).flatMap(([id, c]) => (c.under ? [[id, c.under] as const] : [])));
const UNDER_VIDEO = underMap(CRAFT);
const UNDER_IMAGE = underMap(IMAGE_CRAFT);
const dayOf = (ms: number): number => Math.floor(ms / 86_400_000);

/** The most pictures on their way (or that went wrong) remembered at once, everybody's together. */
const DRAWING_MOST = 2_000;

export class CinemaService {
  private readonly now: () => number;
  private readonly id: () => string;
  private readonly busy = new Map<string, Set<string>>();
  private readonly reserved = new Map<string, number>();
  /** When a step that failed may be asked for again, by film and step (STEP_REST_MS). In memory: a restart only tries sooner. */
  private readonly rest = new Map<string, number>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly day = new Map<string, { day: number; paise: number }>();
  private readonly frameCache = new Map<string, Buffer[]>();
  private readonly work = new Set<Promise<unknown>>();
  /** Films whose script this server is writing now. */
  private readonly writing = new Set<string>();
  private ticking = false;
  /**
   * THE BOOK: the tallies of the record (record.ts) as last read, refreshed at most every BOOK_MS and kept as they were when a read fails.
   * The record can never cost a film: every write below is fire-and-forget with its rejection swallowed, and a store that throws leaves the
   * book empty or as it was (an empty book is form 1 everywhere and nothing proven: exactly the craft scores alone).
   */
  private book: { tallies: Tally[]; at: number; reading: Promise<void> | null } = { tallies: [], at: -Infinity, reading: null };

  constructor(private readonly d: CinemaDeps) {
    this.now = d.now ?? Date.now;
    this.id = d.id ?? randomUUID;
  }

  // -------------------------------------------------------------------------------------------------------------------------------------
  // The record (record.ts).

  /** Reads the tallies if the book is older than BOOK_MS. Never throws. */
  private async readBook(): Promise<void> {
    if (this.now() - this.book.at < BOOK_MS) return;
    if (!this.book.reading) {
      this.book.at = this.now();
      this.book.reading = Promise.resolve()
        .then(() => this.d.store.tallies())
        .then((t) => { this.book.tallies = t; })
        .catch(() => undefined)
        .finally(() => { this.book.reading = null; });
    }
    await this.book.reading;
  }

  /** What the record says for a kind of work: given to every route(), runFrom(), routeImage() and quote, so a quote and the take it quotes agree. */
  private bookFor(work: Work): Required<Book> {
    return bookOf(this.book.tallies, work, work === "take" ? UNDER_VIDEO : UNDER_IMAGE);
  }

  /** The record as the admin reads it (record.ts recordView): fresh from the store, not the book. Names models: admin-only (routes/bots/cinema.ts). */
  async record(): Promise<ReturnType<typeof recordView>> {
    return recordView(await this.d.store.tallies(), { take: UNDER_VIDEO, still: UNDER_IMAGE, picture: UNDER_IMAGE }, this.now());
  }

  /** Writes one check down. Fire and forget: a store that fails costs the film nothing. */
  private noteSeen(s: Seen): void {
    void Promise.resolve().then(() => this.d.store.seen(s)).catch(() => undefined);
  }
  private noteRefused(model: string, work: Work): void {
    void Promise.resolve().then(() => this.d.store.refused(model, work)).catch(() => undefined);
  }

  // -------------------------------------------------------------------------------------------------------------------------------------
  // What the routes call.

  async overview(userId: string): Promise<CinemaOverview> {
    const [films, pictures, cast] = await Promise.all([this.d.store.listFilms(userId, MAX_FILMS_LISTED), this.d.store.listPictures(userId, 24), this.d.store.cast(userId)]);
    return {
      films: films.map(rowOf),
      pictures: pictures.map((p) => publicPicture(p, signMedia(p.key))),
      cast: cast.map((c) => ({ ...c, url: c.ref ? signMedia(c.ref) : null })),
    };
  }

  /** A new film from an idea. `language` is the one the person writes in: the director writes in it unless the idea says otherwise. */
  async create(userId: string, o: { idea: string; length?: number; aspect?: string; tier?: string; voice?: string; cast?: string[]; language?: string; session?: string | null; lane?: string; review?: boolean; /** The film it belongs with (cinema/recipes). */ like?: FilmLike | null }): Promise<FilmView> {
    const idea = o.idea.trim();
    if (idea.length < 3) throw new CinemaError(400, "Say what the film is about.", "bad_request");
    if (idea.length > 4000) throw new CinemaError(400, "That is too long for one film. Keep it under 4,000 characters.", "bad_request");
    await this.consent(userId);
    const now = this.now();
    const aspect = (ASPECTS as readonly string[]).includes(o.aspect ?? "") ? (o.aspect as Aspect) : "16:9";
    const tier = (TIERS as readonly string[]).includes(o.tier ?? "") ? (o.tier as Tier) : "standard";
    const length = Math.max(5, Math.min(180, Math.round(o.length ?? 30)));
    const lane = laneFor({ length, lane: o.lane, review: o.review === true });
    const film: Film = {
      id: this.id(), ownerId: userId, status: "writing", hold: null, idea, aspect, tier, length, lane, voice: o.voice || "nova",
      ...(o.session ? { session: o.session } : {}),
      budgetPaise: 0, spentPaise: 0, script: null, shots: [], takes: [], cut: { video: null, srt: null, seconds: 0, of: null }, notes: [], error: null,
      createdAt: now, updatedAt: now,
    };
    await this.d.store.createFilm(film);
    const all = await this.d.store.cast(userId);
    const chosen = all.filter((c) => o.cast?.includes(c.key));
    // Places are kept by themselves rather than chosen: a world should hold together from one film to the next without being asked to.
    const known = await this.d.store.places(userId).catch(() => []);
    const language = o.language && o.language !== "auto" ? o.language : "en";
    this.writing.add(film.id);
    this.track(film.id, async () => {
      try {
        const like = o.like ? await this.ownCopy(userId, film.id, o.like) : null;
        const first = <T extends { key: string }>(theirs: readonly T[], mine: readonly T[]): T[] => [...theirs, ...mine.filter((x) => !theirs.some((t) => t.key === x.key))];
        const cast = first(like?.bible.characters ?? [], chosen), places = first(like?.bible.places ?? [], known);
        const treatment = await this.read(userId, film.id, { idea, length, aspect, language, lane, tier, cast, places });
        const r = await asPerson(userId, () => direct(this.d.think(userId), { idea, length, aspect, language, cast, places, lane, ...(treatment ? { treatment } : {}), ...(like ? { like } : {}) }));
        await this.update(userId, film.id, (f) => {
          f.script = r.script;
          f.shots = r.script.shots.map((s) => blankShot(s.n));
          f.notes = r.notes;
          f.status = "script";
        });
        await this.producer(userId, film.id);
      } catch (err) {
        await this.update(userId, film.id, (f) => {
          f.status = "failed";
          f.error = err instanceof Error && "code" in err ? err.message : "The director could not write this film. Try again.";
        });
      } finally {
        this.writing.delete(film.id);
      }
    });
    return this.view(film);
  }

  /** What a film is like, with every sheet of it copied into the new film's own folder: either may be deleted without the other. */
  private async ownCopy(userId: string, id: string, like: FilmLike): Promise<FilmLike> {
    const copy = async (ref: string | null, name: string): Promise<string | null> => {
      const bytes = ref ? await this.d.blobs.get(ref).catch(() => null) : null;
      if (!bytes) return null;
      const type = imageType(bytes), key = filmKey(userId, id, name, type);
      await this.d.blobs.put(key, bytes, type);
      return key;
    };
    const { bible } = like;
    const sheets = <T extends { key: string; ref: string | null }>(of: string, list: readonly T[]): Promise<T[]> => Promise.all(list.map(async (x) => ({ ...x, ref: await copy(x.ref, `${of}-${x.key}-kept`) })));
    const [characters, places, lookRef] = await Promise.all([sheets("character", bible.characters), sheets("place", bible.places), copy(bible.lookRef, "look-kept")]);
    return { rhythm: like.rhythm, bible: { ...bible, characters, places, lookRef } };
  }

  /**
   * HOW THE REQUEST IS READ BEFORE THE DIRECTOR WRITES (treatment/understand.ts): one more step of writing, kept on the film so a change,
   * another cut and a restart all work to the same reading and never ask again. Its call is counted in the film's spend like the checks'.
   * It can only improve a film: no depth, a day with no room for it, a refused call or an unusable answer all leave null, and the film is
   * written exactly as it was before treatments.
   */
  private async read(userId: string, id: string, a: Omit<ReadAsk, "mode">): Promise<Treatment | null> {
    const ask: ReadAsk = { ...a, mode: this.d.treatment ?? "off" };
    const depth = readDepth(ask);
    if (depth === "none") return null;
    const tally = { usd: 0 };
    try {
      const room = this.d.dailyPaise - this.spentToday(userId);
      const t = await asPerson(userId, () => readRequest(askThrough(this.d.think(userId), tally, room), ask));
      if (t || tally.usd > 0) await this.update(userId, id, (x) => { if (t) x.treatment = t; this.spend(x, x, tally.usd); });
      return t;
    } catch {
      return null;
    }
  }

  async film(userId: string, id: string): Promise<FilmView> {
    const f = await this.mine(userId, id);
    // A script being written when the server restarted is never finished: after WRITING_MS it is said to have failed, to be tried again.
    if (f.status === "writing" && this.now() - f.updatedAt > WRITING_MS && !this.writing.has(f.id)) {
      return this.view(await this.update(userId, id, (x) => { x.status = "failed"; x.error = "The script wasn't finished. Start the film again."; }));
    }
    return this.view(f);
  }

  /** The person agrees to the storyboard's price: the stills begin. */
  async approveScript(userId: string, id: string): Promise<FilmView> {
    const f = await this.mine(userId, id);
    if (f.status !== "script" || !f.script) throw new CinemaError(409, "The script is not ready to approve.", "wrong_status");
    const models = await this.d.models();
    const q = boardQuote(f.script, stillModel(models.image, 3), this.d.fx);
    const budget = Math.ceil(q.paise * (1 + BOARD_SPARE));
    this.canAgree(userId, f, budget);
    await this.consent(userId);
    const out = await this.update(userId, id, (x) => {
      x.status = "boarding";
      x.budgetPaise = Math.max(x.budgetPaise, x.spentPaise + budget);
      x.notes = x.notes.filter((n) => !n.startsWith("Waiting for you:"));
    });
    this.addDay(userId, budget);
    return this.view(out);
  }

  /** The person agrees to the film's price: the takes begin. */
  async approveBoard(userId: string, id: string): Promise<FilmView> {
    const f = await this.mine(userId, id);
    if (f.status !== "board" || !f.script) throw new CinemaError(409, "The storyboard is not ready to approve.", "wrong_status");
    const models = await this.d.models();
    await this.readBook();
    const q = filmQuote(f.script, f, models.video, this.d.fx, this.bookFor("take"));
    if (q.missing.length) {
      const card = f.script.shots.find((s) => s.n === q.missing[0])!;
      throw new CinemaError(409, `Shot ${card.n}: ${whyNone({ card, style: f.script.bible.style, aspect: this.shot(f), tier: f.tier, models: models.video })}`, "no_model");
    }
    this.canAgree(userId, f, q.paise);
    await this.consent(userId);
    const out = await this.update(userId, id, (x) => {
      x.status = "rendering";
      x.hold = null;
      x.budgetPaise = x.spentPaise + q.paise;
      x.notes = x.notes.filter((n) => !n.startsWith("Waiting for you:"));
    });
    this.addDay(userId, q.paise);
    return this.view(out);
  }

  /** A change in plain words, to the whole film or to one shot. Only what it touches is made again. */
  async revise(userId: string, id: string, o: { note: string; n?: number }): Promise<FilmView> {
    const f = await this.mine(userId, id);
    if (!f.script || f.status === "writing" || f.status === "stopped") throw new CinemaError(409, "The film cannot be changed just now.", "wrong_status");
    const note = o.note.trim();
    if (!note) throw new CinemaError(400, "Say what to change.", "bad_request");
    if (o.n !== undefined && !f.script.shots.some((s) => s.n === o.n)) throw new CinemaError(404, "There is no such shot.", "not_found");
    await this.consent(userId);
    const treatment = treatmentFrom(f.treatment);
    const r = await asPerson(userId, () => revise(this.d.think(userId), f.script!, note, { length: f.length, ...(o.n !== undefined ? { n: o.n } : {}), ...(treatment ? { treatment } : {}) }));
    const out = await this.update(userId, id, (x) => {
      x.script = r.script;
      x.shots = r.script.shots.map((s) => {
        const was = shotOf(x, s.n) ?? blankShot(s.n);
        const p = prints({ ...x, script: r.script });
        return was.takeOf !== p.take.get(s.n) ? { ...was, blamed: [], fix: null, error: null, failedOf: null } : was;
      });
      x.notes = [...r.notes, ...x.notes].slice(0, 20);
      // A change is a fresh start for whatever gave up: the count that stopped the film goes, and so does what it said.
      x.tries = {};
      if (x.status === "done") x.status = "rendering";
      if (x.status === "failed") { x.status = "script"; x.error = null; }
      this.unrest(x.id);
      // A change to the storyboard redraws what it touched, then shows the storyboard again (the tick moves only films being made).
      if (x.status === "board") x.status = "boarding";
    });
    if (out.status === "script" && !asksScript(laneOf(out))) {
      await this.producer(userId, id);
      return this.view(await this.mine(userId, id));
    }
    return this.view(out);
  }

  /**
   * THE PRODUCER SAYS GO where the person is not asked (producer.ts): a clip is never stopped for its script or its storyboard, a short
   * only for its storyboard. It goes through the very same doors the person's own Go goes through - the quotes, the caps per film and per
   * day, the plan's allowance, the consent - so skipping a question never skips a check. When one of them says no, the film waits at that
   * step for the person with the reason in its notes, as any film would. True when the film went on.
   */
  private async producer(userId: string, id: string): Promise<boolean> {
    const f = await this.mine(userId, id).catch(() => null);
    if (!f || f.hold) return false;
    const lane = laneOf(f);
    try {
      if (f.status === "script" && !asksScript(lane)) {
        await this.approveScript(userId, id);
        return true;
      }
      if (f.status === "board" && !asksBoard(lane)) {
        await this.approveBoard(userId, id);
        return true;
      }
    } catch (err) {
      const said = err instanceof CinemaError ? err.message : "It is waiting for you to say go.";
      await this.update(userId, id, (x) => { x.notes = [`Waiting for you: ${said}`, ...x.notes.filter((n) => !n.startsWith("Waiting for you:"))].slice(0, 20); }).catch(() => undefined);
    }
    return false;
  }

  /** Try a shot that gave up again. (`model` pins one for it: for an operator, never offered on a screen.) */
  async retry(userId: string, id: string, n: number, o: { model?: string | null } = {}): Promise<FilmView> {
    const f = await this.mine(userId, id);
    if (!f.script?.shots.some((s) => s.n === n)) throw new CinemaError(404, "There is no such shot.", "not_found");
    const out = await this.update(userId, id, (x) => {
      const card = x.script!.shots.find((s) => s.n === n)!;
      if (o.model !== undefined) card.pin = o.model || null;
      const st = shotOf(x, n);
      if (st) Object.assign(st, { failedOf: null, error: null, blamed: [], fix: null, take: null, takeOf: null });
      // The shot's own strikes go, so its still and voice-over are really asked for again. A film that gave up on its storyboard starts
      // it over with every count cleared (the budget it was given is still there) and without the line that said why it stopped.
      const tries = { ...(x.tries ?? {}) };
      delete tries[`still:${n}`];
      delete tries[`voice:${n}`];
      x.tries = tries;
      if (x.status === "failed" && x.script) { x.status = "boarding"; x.error = null; x.tries = {}; }
      this.unrest(x.id);
      if (x.hold === "shot") x.hold = null;
      if (x.status === "done") x.status = "rendering";
    });
    return this.view(out);
  }

  /** A film that gave up on its storyboard, set going again with every drawing and voice it has. False when it has nothing to go on with: no script, or it did not fail. */
  async goOn(userId: string, id: string): Promise<boolean> {
    const f = await this.mine(userId, id).catch(() => null), shots = f?.script?.shots ?? [];
    if (!f || f.status !== "failed" || !shots.length) return false;
    await this.retry(userId, id, (shots.find((s) => !shotOf(f, s.n)?.still) ?? shots[0]!).n);
    return true;
  }

  /**
   * Another cut of the same film: another shape (a 9:16 for a feed), or the words drawn into the picture, or both. It costs nothing - every
   * take is already filmed - so it is asked for and made, with no price to agree. Asking again for one that exists removes it.
   */
  async edition(userId: string, id: string, o: { aspect?: string; captions?: boolean } = {}): Promise<FilmView> {
    const f = await this.mine(userId, id);
    if (!f.cut.video) throw new CinemaError(409, "The film isn't cut yet.", "not_cut");
    const aspect = (ASPECTS as readonly string[]).includes(o.aspect ?? "") ? (o.aspect as Aspect) : f.aspect;
    const captions = o.captions !== false;
    if (aspect === f.aspect && !captions) throw new CinemaError(400, "That is the film you already have.", "same_cut");
    const out = await this.update(userId, id, (x) => {
      const rows = x.editions ?? [];
      const row = rows.find((e) => e.aspect === aspect && e.captions === captions);
      if (row) {
        if (row.video) void this.d.blobs.delete(row.video).catch(() => undefined);
        x.editions = rows.filter((e) => e !== row);
        return;
      }
      if (rows.length >= EDITIONS_MAX) throw new CinemaError(400, "That's as many cuts as one film can have.", "too_many");
      x.editions = [...rows, { aspect, captions, video: null, seconds: 0, of: null }];
      // A finished film is not looked at by the tick, so it goes back to cutting until the new cut is made.
      if (x.status === "done") x.status = "cutting";
    });
    return this.view(out);
  }

  /**
   * The finished film enlarged. Unlike another cut, this is a real job at a model and the only thing in the bot priced by the pixel, so it
   * is weighed before it is offered: a film too long, or one whose money is spent, is told so plainly rather than being left to pause.
   */
  async enlarge(userId: string, id: string): Promise<FilmView> {
    const f = await this.mine(userId, id);
    if (!f.cut.video) throw new CinemaError(409, "The film isn't cut yet.", "not_cut");
    const m = pickJob((await this.d.models()).jobs, "upscale");
    if (!m) throw new CinemaError(503, "Films can't be made bigger just now. Try again later.", "no_model");
    if (f.wantBig) {
      return this.view(await this.update(userId, id, (x) => {
        if (x.cut.big) void this.d.blobs.delete(x.cut.big).catch(() => undefined);
        x.cut = { ...x.cut, big: null, bigOf: null, bigJob: null };
        x.wantBig = false;
      }));
    }
    const usd = upscaleUsd(m, { res: f.tier === "draft" ? "720p" : "1080p", aspect: f.aspect, seconds: f.cut.seconds, factor: BIG_FACTOR });
    const paise = usdToPaise(usd, this.d.fx);
    const room = Math.max(this.d.filmMaxPaise - f.spentPaise, 0);
    const today = Math.max(this.d.dailyPaise - this.spentToday(userId), 0);
    if (paise > room || paise > today) throw new CinemaError(409, "This film is too long to make bigger. A shorter one can be.", "too_long");
    const out = await this.update(userId, id, (x) => { x.wantBig = true; if (x.status === "done") x.status = "cutting"; });
    return this.view(out);
  }

  async stop(userId: string, id: string): Promise<FilmView> {
    await this.mine(userId, id);
    return this.view(await this.update(userId, id, (x) => { x.status = "stopped"; x.hold = null; }));
  }

  async remove(userId: string, id: string): Promise<void> {
    const f = await this.mine(userId, id);
    await this.d.store.deleteFilm(userId, id);
    // Only what is in its own folder: a sheet from their cast or a place kept across films is used by the others too.
    const own = filmKey(userId, id, "x", "").replace(/[^/]*$/, "");
    for (const key of filmKeys(f)) if (key.startsWith(own)) await this.d.blobs.delete(key).catch(() => undefined);
    this.d.live(userId);
  }

  /** Keeps a character of a film in the person's cast, with their sheet. */
  async keep(userId: string, id: string, key: string): Promise<Character> {
    const f = await this.mine(userId, id);
    const c = f.script?.bible.characters.find((x) => x.key === key);
    if (!c) throw new CinemaError(404, "There is no such person in the film.", "not_found");
    let ref: string | null = null;
    if (c.ref) {
      const bytes = await this.d.blobs.get(c.ref);
      if (bytes) {
        ref = castKey(userId, c.key, this.id().slice(0, 8), "image/png");
        await this.d.blobs.put(ref, bytes, "image/png");
      }
    }
    const kept = { ...c, ref };
    await this.d.store.putCast(userId, kept);
    return kept;
  }

  async dropCast(userId: string, key: string): Promise<void> {
    const c = (await this.d.store.cast(userId)).find((x) => x.key === key);
    await this.d.store.dropCast(userId, key);
    if (c?.ref) await this.d.blobs.delete(c.ref).catch(() => undefined);
  }

  /** A picture, made now. `photos` are the person's own (data URLs), for an edit. */
  /**
   * What the bot thinks they want, read from the talk so far (propose.ts): the card the session screen draws. Null until enough has been
   * said. Costs a fraction of a paisa and makes nothing; what it costs is on the person's meter, as the bot's own reading of a picture is.
   */
  async proposal(userId: string, turns: readonly { role: "me" | "bot"; text: string }[]): Promise<Proposal | null> {
    await this.consent(userId);
    const out = await asPerson(userId, () => propose(this.d.think(userId), turns));
    if (out.usd > 0) this.d.charge(userId, out.usd);
    // Films are off for now (cinema/films.ts): a picture or a 3D idea is still proposed, a film is not.
    return out.proposal && (out.proposal.kind !== "film" || filmsOn()) ? out.proposal : null;
  }

  /**
   * What a session made, oldest first: the session's screen draws each where it happened in the talk, and a film still being made draws
   * as itself - the script to say go to, the storyboard, the shots as they are filmed, the finished film. Never a cost, as everywhere.
   */
  async madeIn(userId: string, session: string): Promise<MadeInSession[]> {
    const { films, pictures } = await this.d.store.inSession(userId, session);
    const out: MadeInSession[] = films.map(filmMade);
    for (const p of pictures) out.push({ kind: "picture", id: p.id, at: p.createdAt, title: p.words.slice(0, 60), url: signMedia(p.key), ...howRead(p) });
    return out.sort((a, b) => a.at - b.at);
  }

  /** One film as a talk draws it, or null when it is not theirs. */
  async madeFilm(userId: string, id: string): Promise<FilmMade | null> {
    const f = await this.d.store.getFilm(userId, id);
    return f ? filmMade(f) : null;
  }

  /**
   * A PICTURE BEGUN NOW AND LOOKED AT LATER (Xobe's chat, which shows it being drawn: cinema/make.ts): its id at once, the picture under that id
   * when it is there, said as this bot's news. What can be refused is refused here; what goes wrong after is kept beside the id for a while
   * (`drawn`). A restart forgets one on its way: it reads as gone, and the chat offers it again.
   */
  async startPicture(userId: string, o: Omit<Parameters<CinemaService["picture"]>[1], "id">): Promise<{ id: string }> {
    await this.mayDraw(userId, o.words);
    const id = this.id();
    this.drawing.set(id, { userId, error: null });
    if (this.drawing.size > DRAWING_MOST) this.drawing.delete(this.drawing.keys().next().value as string);
    void this.picture(userId, { ...o, id })
      .then(() => { this.drawing.delete(id); })
      .catch((err) => {
        // Its own refusals are written for a person; anything else is said as one line.
        this.drawing.set(id, { userId, error: err instanceof CinemaError ? err.message : "That picture didn't come out. Try again." });
        this.d.live(userId);
      });
    return { id };
  }

  /** Where a picture begun so is: being drawn, there, or what went wrong. Null: nothing of theirs by that id. */
  async drawn(userId: string, id: string): Promise<{ state: "drawing" } | { state: "failed"; error: string } | { state: "there"; picture: PictureView } | null> {
    const on = this.drawing.get(id);
    if (on?.userId === userId) return on.error ? { state: "failed", error: on.error } : { state: "drawing" };
    const p = await this.d.store.getPicture(userId, id);
    return p ? { state: "there", picture: publicPicture(p, signMedia(p.key)) } : null;
  }
  private readonly drawing = new Map<string, { userId: string; error: string | null }>();

  /** What a picture is refused for before anything is spent. */
  private async mayDraw(userId: string, said: string): Promise<void> {
    if (said.trim().length < 2) throw new CinemaError(400, "Say what the picture should show.", "bad_request");
    await this.consent(userId);
    if (this.spentToday(userId) >= this.d.dailyPaise) throw new CinemaError(429, "Today's films and pictures are used up. It starts again tomorrow, or see the plans.", "cinema_day");
  }

  async picture(userId: string, o: { words: string; photos?: { url: string; type: string }[]; tier?: string; aspect?: string; session?: string | null; for3d?: boolean; /** One of their files whose look this picture has (cinema/recipes). */ like?: string; /** The id it is kept under, given already (startPicture). */ id?: string }): Promise<PictureView> {
    const words = o.words.trim();
    // Sessions are ours (uuids); anything that is not even shaped like an id is dropped, and the picture is made without one.
    const session = /^[A-Za-z0-9_-]{1,64}$/.test(o.session ?? "") ? o.session : null;
    await this.mayDraw(userId, words);
    const tier = (TIERS as readonly string[]).includes(o.tier ?? "") ? (o.tier as Tier) : "standard";
    const cast = await this.d.store.cast(userId);
    const photos = (o.photos ?? []).slice(0, 4);
    const think = this.d.think(userId);
    const usd = { total: 0 };
    const counted: Think = async (x) => {
      const r = await think(x);
      usd.total += r.usd ?? 0;
      return r;
    };
    const { out, kind, treatment } = await asPerson(userId, async () => {
      // Understood first (pictures.ts understandPicture): what it is for, which approach, what it must show. Null changes nothing below.
      const treatment = await understandPicture(counted, {
        words, tier, photos: photos.length, cast, aspect: o.aspect && PICTURE_SHAPES.has(o.aspect) ? o.aspect : null,
        for3d: o.for3d === true, mode: treatmentMode(), roomPaise: this.d.dailyPaise - this.spentToday(userId),
      });
      const read = await readAsk(counted, words, { photos: photos.length, cast, ...(treatment ? { treatment } : {}) });
      // The shape they chose on the card is the shape made; only when none was chosen (or we do not make it) is the model's reading used.
      const ask = o.aspect && PICTURE_SHAPES.has(o.aspect) ? { ...read, aspect: o.aspect } : read;
      const refs: Parameters<typeof makePicture>[1]["refs"] = photos.map((p, i) => ({ url: p.url, role: `photo ${i + 1} they sent: ${ask.kind === "edit" ? "change it as asked, keep everything else" : "use it as asked"}` }));
      for (const key of ask.cast) {
        const c = cast.find((x) => x.key === key);
        const bytes = c?.ref ? await this.d.blobs.get(c.ref) : null;
        if (c && bytes) refs.push({ url: imageUrl(bytes), role: `the face, hair, build and clothes of ${c.name}` });
      }
      const like = o.like ? await this.d.blobs.get(o.like).catch(() => null) : null;
      if (like) refs.push({ url: imageUrl(like), role: LIKE_ROLE, look: true });
      const models = await this.d.models();
      await this.readBook();
      const made = await makePicture({ think: counted, make: this.d.media.image, models: models.image, dataUrl, ...this.bookFor("picture") }, { words, tier, refs, ask, treatment });
      for (const s of made.seen) if (s.verdict) this.noteSeen({ model: s.model, work: "picture", pass: s.verdict.pass, mean: meanOf(s.verdict), faults: [] });
      return { out: made, kind: ask.kind, treatment };
    });
    const total = out.usd + usd.total;
    this.d.charge(userId, total);
    const paise = usdToPaise(total, this.d.fx);
    this.addDay(userId, paise);
    const id = o.id ?? this.id();
    const key = pictureKey(userId, id, out.type);
    await this.d.blobs.put(key, out.bytes, out.type);
    const p: Picture = { id, ownerId: userId, words, kind, model: out.model, key, type: out.type, paise, note: out.note, ...(session ? { session } : {}), ...(treatment ? { treatment, missed: out.missed } : {}), createdAt: this.now() };
    try {
      await this.d.store.addPicture(p);
    } catch (err) {
      // The picture is made and paid for by now, and the session is only where it is drawn: a session the store will not take (one that is
      // gone, or not one of ours) must never cost them the picture. Once more without it, and only then the error.
      // The same for how it was read, which is kept beside it: a store that cannot hold that loses only that.
      if (!p.session && !p.treatment) throw err;
      delete p.session;
      delete p.treatment;
      delete p.missed;
      await this.d.store.addPicture(p);
    }
    this.d.live(userId);
    return publicPicture(p, signMedia(key));
  }

  /**
   * One of their pictures, whole, for building it in 3D (scene/service.ts start's `picture`): its words, its key and its bytes.
   * Only their own: another person's picture id is not there.
   */
  async pictureFile(userId: string, id: string): Promise<{ key: string; bytes: Buffer; mime: string; words: string } | null> {
    const p = await this.d.store.getPicture(userId, id);
    if (!p) return null;
    const bytes = await this.d.blobs.get(p.key);
    return bytes ? { key: p.key, bytes, mime: p.type, words: p.words } : null;
  }

  /** One of their finished films, whole, for what it is put into (src/errands/makers.ts). */
  async filmFile(userId: string, id: string): Promise<{ bytes: Buffer; mime: string } | null> {
    const key = (await this.d.store.getFilm(userId, id))?.cut.video;
    const bytes = key ? await this.d.blobs.get(key) : null;
    return key && bytes ? { bytes, mime: typeOfKey(key) } : null;
  }

  async deletePicture(userId: string, id: string): Promise<void> {
    const p = await this.d.store.getPicture(userId, id);
    if (!p) throw new CinemaError(404, "There is no such picture.", "not_found");
    await this.d.store.deletePicture(userId, id);
    await this.d.blobs.delete(p.key).catch(() => undefined);
  }

  /** Keep a file under a cinema key (the watch check's filmstrip pictures); anything but a cinema key is refused. */
  async keepFile(key: string, data: Buffer, type: string): Promise<void> {
    if (!isCinemaKey(key)) throw new CinemaError(400, "That is not a cinema file.", "bad_request");
    await this.d.blobs.put(key, data, type);
  }

  async dropFile(key: string): Promise<void> {
    if (isCinemaKey(key)) await this.d.blobs.delete(key).catch(() => undefined);
  }

  /**
   * THE EDITOR'S PACKAGE for a film, as its owner: which files, and where they go (handoff/pack.ts). The sounds are measured first - they
   * are small - so a timeline says how long each really is; a build that cannot measure says how long each was asked to be. The files
   * themselves are not read here: the route streams them one at a time (`file`).
   */
  async pack(userId: string, id: string): Promise<Pack> {
    const f = await this.mine(userId, id);
    const probe = this.d.media.seconds;
    const lengths: Record<string, number> = {};
    const keys = [f.cut.music, f.cut.tone, ...f.shots.map((s) => s.spot)].filter((k): k is string => !!k);
    if (f.status === "done" && probe) {
      for (const key of keys) {
        const bytes = await this.d.blobs.get(key).catch(() => null);
        const seconds = bytes ? await probe(bytes).catch(() => 0) : 0;
        if (seconds > 0) lengths[key] = seconds;
      }
    }
    // A take that does not say whether it has a sound track is looked at, so a silent one is not cut in on A1.
    const sound: Record<string, boolean> = {};
    const hear = this.d.media.hasSound;
    if (f.status === "done" && hear) {
      for (const s of f.shots) {
        const t = f.takes.find((x) => x.id === s.take);
        if (!t?.video || typeof t.sound === "boolean") continue;
        const bytes = await this.d.blobs.get(t.video).catch(() => null);
        if (bytes) sound[t.id] = await hear(bytes).catch(() => true);
      }
    }
    return packOf(f, { lengths, sound });
  }

  /** A stored file, for the signed media route (the link was checked there). */
  async file(key: string): Promise<Buffer | null> {
    return this.d.blobs.get(key);
  }

  async forAccountDelete(userId: string): Promise<void> {
    for (const key of await this.d.store.forAccountDelete(userId)) await this.d.blobs.delete(key).catch(() => undefined);
  }

  // -------------------------------------------------------------------------------------------------------------------------------------
  // The tick.

  start(): () => void {
    const timer = setInterval(() => { void this.tick(); }, TICK_MS);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  /** One look at every film with work to do. Exported for tests, which run it by hand. */
  async tick(): Promise<void> {
    // Films switched off means none moves forward either, not only that none can be started: a film left mid-way would otherwise go on
    // spending with nothing on any screen to stop it.
    if (this.ticking || !filmsOn()) return;
    this.ticking = true;
    try {
      const films = await this.d.store.working(200);
      const models = await this.d.models().catch(() => ({ video: [], image: [], jobs: [] }));
      await this.readBook();
      for (const f of films) {
        try {
          await this.advance(f, models);
        } catch (err) {
          this.d.log?.(`[cinema] a film could not move on: ${why(err)}`);
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  /** Waits for every step started so far (tests). */
  async idle(): Promise<void> {
    while (this.work.size) await Promise.allSettled([...this.work]);
  }

  private async advance(f: Film, models: { video: CatalogModel[]; image: CatalogImageModel[]; jobs: JobModel[] }): Promise<void> {
    // It ran out of budget on a day with no room for more: asked again now and then, and it goes on by itself once there is (the next look sees the room).
    const more = `${f.id}|more`;
    if (f.hold === "budget" && (this.rest.get(more) ?? 0) <= this.now()) {
      this.rest.set(more, this.now() + MORE_REST_MS);
      if (await this.extend(f)) return;
    }
    const busy = this.busy.get(f.id) ?? new Set<string>();
    const still = stillModel(models.image, 3);
    const stillPaise = usdToPaise(still?.usd ?? 0.05, this.d.fx);
    const cost = (s: Step): number | null => {
      switch (s.kind) {
        case "sheet": return stillPaise;
        case "still": return stillPaise * candidatesFor(f.script?.shots.find((c) => c.n === s.n)?.cast ?? []);
        case "voice": {
          const card = f.script?.shots.find((c) => c.n === s.n);
          const chars = (card?.vo?.length ?? 0) + (card?.lines[0]?.text.length ?? 0);
          return usdToPaise((chars / 1000) * 0.03, this.d.fx);
        }
        case "cover":
        case "render": {
          const card = f.script?.shots.find((c) => c.n === s.n);
          if (!card || !f.script) return null;
          const st = shotOf(f, s.n);
          const mend = st?.mend ? f.takes.find((t) => t.id === st.mend!.take) : undefined;
          const editor = st?.mend ? pickJob(models.jobs, "edit") : null;
          if (mend && editor) return usdToPaise(editUsd(editor, mend.seconds), this.d.fx);
          const best = route({ card: this.withHandle(f, card), style: f.script.bible.style, aspect: this.shot(f), tier: f.tier, models: models.video, blamed: st?.blamed ?? [], frameBy: this.frameBy(f, s.n), ...this.bookFor("take") })[0];
          return best ? usdToPaise(best.usd * best.seconds, this.d.fx) : null;
        }
        case "screen": return SCREEN_CAP;
        default: return 0;
      }
    };
    const left = f.budgetPaise - f.spentPaise - (this.reserved.get(f.id) ?? 0);
    for (const s of steps(f, { now: this.now(), busy, cost, left, animatic: !!this.d.media.hold })) {
      if (s.kind === "move") {
        // Short of budget: extended by itself within the limits, and the next tick carries on; past them, the film waits.
        if (s.hold === "budget" && f.hold !== "budget" && (await this.extend(f))) continue;
        await this.move(f, s.status, s.hold);
        continue;
      }
      const key = stepKey(s);
      if (busy.has(key)) continue;
      if ((this.rest.get(`${f.id}|${key}`) ?? 0) > this.now()) continue;
      busy.add(key);
      this.busy.set(f.id, busy);
      const hold = cost(s) ?? 0;
      this.reserved.set(f.id, (this.reserved.get(f.id) ?? 0) + hold);
      this.track(f.id, async () => {
        try {
          await asPerson(f.ownerId, () => this.run(f, s, models));
          this.rest.delete(`${f.id}|${key}`);
          await this.tried(f, key, false);
        } catch (err) {
          this.d.log?.(`[cinema] ${stepKey(s)} failed: ${why(err)}`);
          // Our own "not just now" (no model listed: the catalog is empty or could not be read) is not this step's failure, so it is not
          // a strike; it rests all the same, and the next look asks again. Anything else is a strike, and the rest doubles with each.
          const notJustNow = err instanceof CinemaError && err.code === "no_model";
          const strikes = (f.tries?.[key] ?? 0) + (notJustNow ? 0 : 1);
          if (COUNTED.has(s.kind)) this.rest.set(`${f.id}|${key}`, this.now() + STEP_REST_MS * 2 ** Math.max(0, strikes - 1));
          if (!notJustNow) await this.tried(f, key, true);
        } finally {
          busy.delete(key);
          this.reserved.set(f.id, Math.max(0, (this.reserved.get(f.id) ?? 0) - hold));
        }
      });
    }
  }

  /**
   * One more go at a piece of work, or one less. A take has always known when to stop; a sheet, a still and a voice-over did not, and a
   * provider that refuses one of them refuses it on every tick - which is a film that says "drawing the storyboard" for ever while it
   * pays for the same refusal again and again. Counted on the film, so a restart remembers, and cleared the moment the work succeeds.
   */
  private async tried(f: Film, key: string, failed: boolean): Promise<void> {
    const had = f.tries?.[key] ?? 0;
    if (!failed && !had) return;
    await this.update(f.ownerId, f.id, (x) => {
      const tries = { ...(x.tries ?? {}) };
      if (failed) tries[key] = (tries[key] ?? 0) + 1;
      else delete tries[key];
      x.tries = tries;
    });
  }

  /** A film the person has changed or asked again is tried at once: nothing it is waiting out still holds. */
  private unrest(filmId: string): void {
    for (const k of [...this.rest.keys()]) if (k.startsWith(`${filmId}|`)) this.rest.delete(k);
  }

  private async move(f: Film, status: Film["status"], hold: Film["hold"]): Promise<void> {
    const before = { status: f.status, hold: f.hold };
    const cannot = status === "failed" ? cannotMake(f) : "";
    const out = await this.update(f.ownerId, f.id, (x) => {
      x.status = status;
      x.hold = hold;
      if (cannot && !x.error) x.error = `We could not make ${cannot}. Change the words for it and try again.`;
    });
    const title = out.script?.bible.title || "Your film";
    const data = { f: out.id };
    if (status === "board" && before.status !== "board") await this.remember(out);
    // A clip's storyboard is not shown to anyone: the producer says go, and the person hears about the film when it is ready.
    if (status === "board" && before.status !== "board" && !asksBoard(laneOf(out)) && (await this.producer(out.ownerId, out.id))) return;
    if (status === "board" && before.status !== "board") await this.push(out.ownerId, { kind: "cinema_board", key: `${out.id}:board:${out.shots.map((s) => s.still ?? "").join(",").slice(-400)}`, vars: { title }, data });
    if (status === "done" && before.status !== "done") await this.push(out.ownerId, { kind: "cinema_ready", key: `${out.id}:ready:${out.cut.of ?? ""}`, vars: { title }, data });
    if (hold && hold !== before.hold) await this.push(out.ownerId, { kind: "cinema_hold", key: `${out.id}:hold:${hold}:${out.updatedAt}`, vars: { title }, data });
  }

  private async run(f: Film, s: Step, models: { video: CatalogModel[]; image: CatalogImageModel[]; jobs: JobModel[] }): Promise<void> {
    switch (s.kind) {
      case "sheet": return this.sheet(f, s.of, s.key, models.image);
      case "still": return this.still(f, s.n, models.image, models.video);
      case "voice": return this.voice(f, s.n);
      case "render": return this.render(f, s.n, models.video, models.jobs);
      case "cover": return this.render(f, s.n, models.video, models.jobs, true);
      case "poll": return this.poll(f, s.take);
      case "check": return this.check(f, s.take, models.jobs, models.video);
      case "cut": return this.cutFilm(f);
      case "screen": return this.screenCut(f);
      case "animatic": return this.animatic(f);
      case "edition": return this.editionCut(f, s.aspect, s.captions);
      case "enlarge": return this.enlargeCut(f, models.jobs);
      default: return;
    }
  }

  /** Spends on a film: onto the person's meter and the film's spend. */
  private spend(f: Film, x: Film, usd: number): void {
    if (!(usd > 0)) return;
    this.d.charge(f.ownerId, usd);
    x.spentPaise += usdToPaise(usd, this.d.fx);
  }

  /** The shape the models work in for this film: the nearest filmable one to what was asked for. The cut takes it the rest of the way. */
  private shot(f: Film): Aspect {
    return filmShape(f.aspect);
  }

  private async sheet(f: Film, of: "character" | "place" | "look", key: string, images: CatalogImageModel[]): Promise<void> {
    const b = f.script!.bible;
    const m = stillModel(images, 0);
    if (!m) throw new CinemaError(503, "Pictures can't be made just now. Try again in a few minutes.", "no_model");
    const prompt = of === "look" ? lookPrompt(b) : of === "character" ? characterSheetPrompt(b.characters.find((c) => c.key === key)!, b) : placeSheetPrompt(b.places.find((p) => p.key === key)!, b);
    const aspect = of === "look" ? this.shot(f) : of === "character" ? "3:2" : "16:9";
    const res = stillResolution(m, f.tier);
    const img = await this.d.media.image({ model: m.id, prompt, aspect, ...(res ? { resolution: res } : {}) });
    const mediaKey = filmKey(f.ownerId, f.id, `${of}-${key}-${this.id().slice(0, 8)}`, img.type);
    await this.d.blobs.put(mediaKey, img.bytes, img.type);
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, img.usd);
      const bible = x.script!.bible;
      if (of === "look") bible.lookRef = mediaKey;
      else if (of === "character") { const c = bible.characters.find((c) => c.key === key); if (c) c.ref = mediaKey; }
      else { const p = bible.places.find((p) => p.key === key); if (p) p.ref = mediaKey; }
    });
  }

  private async still(f: Film, n: number, images: CatalogImageModel[], video: CatalogModel[] = []): Promise<void> {
    const card = f.script!.shots.find((c) => c.n === n)!;
    const b = f.script!.bible;
    const m = this.artistFor(f, card, images, video);
    if (!m) throw new CinemaError(503, "Pictures can't be made just now. Try again in a few minutes.", "no_model");
    const refs = stillRefs(card, b, m.maxRefs);
    const refUrls: string[] = [];
    for (const r of refs) {
      const bytes = await this.d.blobs.get(r.key);
      if (bytes) refUrls.push(imageUrl(bytes));
    }
    const think = this.d.think(f.ownerId);
    const res = stillResolution(m, f.tier);
    let usd = 0;
    let best: { bytes: Buffer; type: string; verdict: Verdict | null } | null = null;
    let fix: string | null = null;
    for (let round = 0; round < 2; round++) {
      const prompt = stillPrompt(fix ? { ...card, frame: `${card.frame} ${fix}` } : card, b, m.maxRefs);
      const made = await Promise.allSettled(Array.from({ length: candidatesFor(card.cast) }, () => this.d.media.image({ model: m.id, prompt, aspect: this.shot(f), refs: refUrls, ...(res ? { resolution: res } : {}) })));
      for (const r of made) {
        if (r.status !== "fulfilled") continue;
        usd += r.value.usd;
        // The shot's facts open the message; who the model is and how to score are the role (qc.ts shotFacts).
        const facts = shotFacts(card, b, "still");
        const seen = await think({
          purpose: "cinema.check.still", tier: "vision", role: "cinema_still", maxTokens: 600, capPaise: 50,
          user: [{ type: "text", text: `${facts}\nCheck this still.` }, { type: "image_url", image_url: { url: dataUrl(r.value.bytes, r.value.type) } }, ...refUrls.map((u) => ({ type: "image_url" as const, image_url: { url: u } }))],
        }).catch(() => null);
        usd += seen?.usd ?? 0;
        const verdict = seen ? parseVerdict(seen.json ?? seen.text, card.cast.length > 0) : null;
        if (verdict) this.noteSeen({ model: m.id, work: "still", pass: verdict.pass, mean: mean5(verdict), faults: verdict.issues.map((i) => i.kind) });
        if (!best || (verdict && (!best.verdict || mean5(verdict) > mean5(best.verdict)))) best = { bytes: r.value.bytes, type: r.value.type, verdict };
      }
      if (!best || !best.verdict || best.verdict.pass) break;
      fix = best.verdict.fix;
    }
    if (!best) throw new CinemaError(502, "The still could not be made.", "still_failed");
    const mediaKey = filmKey(f.ownerId, f.id, `still-${n}-${this.id().slice(0, 8)}`, best.type);
    await this.d.blobs.put(mediaKey, best.bytes, best.type);
    const made = best;
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, usd);
      const st = shotOf(x, n);
      const p = prints(x);
      if (!st || !x.script) return;
      if (st.still && st.still !== mediaKey) void this.d.blobs.delete(st.still).catch(() => undefined);
      Object.assign(st, { still: mediaKey, stillVerdict: made.verdict, stillOf: p.still.get(n) ?? null, stillBy: m.id });
    });
  }

  /**
   * The shot's voice-over, read and then HEARD BACK: a machine reads the line, the recording is transcribed, and the two are compared
   * (voiceCheck.ts). A number read as another number, or a line cut short, is read again once — the second time the numbers are written
   * out in words, which is what makes a voice engine say "ninety-nine" instead of "nineteen". If it is still wrong the better of the two
   * is kept and the person is told, because a voice-over that is slightly off is better than a film with a silent shot.
   */
  private async voice(f: Film, n: number): Promise<void> {
    const card = f.script!.shots.find((c) => c.n === n)!;
    await this.line(f, n, card);
    if (!card.vo) return;
    const language = f.script!.bible.language;
    let usd = 0;
    let best: { audio: Buffer; secs: number; words?: Heard["words"]; why: string } | null = null;
    for (const words of [false, true]) {
      const text = words ? spellNumbers(card.vo) : card.vo;
      const out = await this.d.media.tts(text, f.voice);
      usd += out.usd;
      const secs = await this.d.media.seconds(out.audio).catch(() => card.vo!.split(/\s+/).length / 2.6);
      const heard = this.d.media.hear ? await this.d.media.hear(out.audio, language).catch(() => null) : null;
      const said = heard ? compareSaid(card.vo, heard.text) : null;
      const take = { audio: out.audio, secs, ...(heard?.words ? { words: heard.words } : {}), why: said?.why ?? "" };
      if (!said || said.ok) { best = take; break; }
      // The first reading was wrong: keep it only until the second is in.
      if (!best) best = take;
      if (words) break;
    }
    if (!best) return;
    const kept = best;
    const mediaKey = filmKey(f.ownerId, f.id, `voice-${n}-${this.id().slice(0, 8)}`, "audio/mpeg");
    await this.d.blobs.put(mediaKey, kept.audio, "audio/mpeg");
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, usd);
      const c = x.script!.shots.find((s) => s.n === n);
      const st = shotOf(x, n);
      if (!c || !st) return;
      const need = Math.min(15, Math.ceil(kept.secs + 0.5));
      if (need > c.seconds) {
        c.seconds = need;
        x.notes = [`Shot ${n}: given ${need} seconds so its voice-over fits.`, ...x.notes].slice(0, 20);
      }
      if (kept.why) x.notes = [`Shot ${n}: the voice-over is not quite right. ${kept.why}`, ...x.notes].slice(0, 20);
      Object.assign(st, {
        voice: mediaKey, voiceOf: voicePrint(c, x.script!.bible, x.voice), voiceSeconds: Math.round(kept.secs * 100) / 100,
        ...(kept.words?.length ? { voiceWords: kept.words } : {}),
      });
    });
  }

  /**
   * The shot's spoken line, recorded in the character's own voice (compile.ts castVoice), so a lip-sync model can drive the mouth with it
   * rather than the video model guessing at the words. Only where the shot is one person speaking, close, in a language a video model gets
   * wrong (route.ts wantsLipSync). The shot is given the seconds the line needs, as a voice-over's are.
   */
  private async line(f: Film, n: number, card: ShotCard): Promise<void> {
    const bible = f.script!.bible;
    if (!wantsLipSync(card, bible.language)) return;
    const want = linePrint(card, bible, f.voice);
    const st = shotOf(f, n);
    if (!want || (st?.said && st.saidOf === want)) return;
    const line = card.lines[0]!;
    const who = bible.characters.find((c) => c.key === line.who)!;
    const out = await this.d.media.tts(line.text, castVoice(who, f.voice));
    const secs = await this.d.media.seconds(out.audio).catch(() => line.text.split(/\s+/).length / 2.6);
    const mediaKey = filmKey(f.ownerId, f.id, `said-${n}-${this.id().slice(0, 8)}`, "audio/mpeg");
    await this.d.blobs.put(mediaKey, out.audio, "audio/mpeg");
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, out.usd);
      const c = x.script!.shots.find((s) => s.n === n);
      const s = shotOf(x, n);
      if (!c || !s) return;
      const need = Math.min(15, Math.ceil(secs + 0.6));
      if (need > c.seconds) {
        c.seconds = need;
        x.notes = [`Shot ${n}: given ${need} seconds so its line fits.`, ...x.notes].slice(0, 20);
      }
      Object.assign(s, { said: mediaKey, saidOf: linePrint(c, x.script!.bible, x.voice), saidSeconds: Math.round(secs * 100) / 100 });
    });
  }

  /**
   * A mouth driven by our own recording, rather than the video model's guess at the words: the still and the line to a lip-sync model
   * (five cents a second). Tried once for a card - if what comes back does not pass, the shot is filmed the ordinary way.
   */
  private async lipSync(f: Film, n: number, of: string, jobs: JobModel[]): Promise<boolean> {
    const st = shotOf(f, n)!;
    const card = f.script!.shots.find((c) => c.n === n)!;
    const m = pickJob(jobs, "lipsync");
    if (!m || !st.said || !st.still) return false;
    if (st.blamed.includes(m.id) || f.takes.some((t) => t.n === n && t.of === of && t.model === m.id)) return false;
    const [still, audio] = await Promise.all([this.d.blobs.get(st.still), this.d.blobs.get(st.said)]);
    if (!still || !audio) return false;
    const secs = st.saidSeconds || card.seconds;
    const prompt = lipSyncPrompt(card, f.script!.bible, m.maxPrompt);
    let job: string | null = null;
    try {
      job = await this.d.media.startVideo({
        model: m.id, prompt, seconds: 0, res: f.tier === "draft" ? "720p" : "1080p", aspect: this.shot(f),
        first: imageUrl(still), audio: false, voice: dataUrl(audio, "audio/mpeg"),
      });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "busy" || code === "no_credit") throw err;
      this.d.log?.(`[cinema] lip sync refused: ${code ?? "error"}`);
      return false;
    }
    const take: Take = {
      id: this.id(), n, model: m.id, of, job, prompt, seconds: Math.round(secs * 10) / 10, status: "running",
      paise: usdToPaise(m.usd * Math.max(1, secs), this.d.fx), video: null, lastFrame: null, verdict: null, error: null,
      startedAt: this.now(), endedAt: null, polledAt: null,
    };
    await this.update(f.ownerId, f.id, (x) => { x.takes.push(take); });
    return true;
  }

  /**
   * SEVERAL SHOTS AS ONE TAKE, where the shot list says the moment carries straight on (route.ts runFrom): one unbroken generation from the
   * first shot's still to the last shot's still, cut apart afterwards at the beats. There is then no join between those shots at all, which
   * is the one thing a frame-to-frame continuation can never quite give.
   *
   * The other shots' render locks are held for as long as it takes, so the tick does not film them as well; each piece becomes a take of its
   * own and is checked on its own, and a piece the eye fails is filmed again by itself, the ordinary way. True when a run was filmed.
   */
  private async runTake(f: Film, n: number, video: CatalogModel[]): Promise<boolean> {
    const script = f.script!;
    const cards = script.shots;
    const at = cards.findIndex((c) => c.n === n);
    if (at < 0) return false;
    const p = prints(f);
    const run = runFrom({
      cards, at, style: script.bible.style, aspect: this.shot(f), tier: f.tier, models: video,
      filmed: (k) => f.takes.some((t) => t.n === k && t.of === p.take.get(k)),
      frameBy: this.runFrameBy(f, n),
      ...this.bookFor("take"),
    });
    if (!run) return false;
    const usd = run.pick.usd * run.seconds;
    const paise = usdToPaise(usd, this.d.fx);
    if (f.budgetPaise - f.spentPaise < paise) return false;
    const firstShot = shotOf(f, run.cards[0]!.n);
    const lastShot = shotOf(f, run.cards.at(-1)!.n);
    const [openOn, landOn] = await Promise.all([
      firstShot?.still ? this.d.blobs.get(firstShot.still) : null,
      lastShot?.still ? this.d.blobs.get(lastShot.still) : null,
    ]);
    if (!openOn || !landOn) return false;
    let first = imageUrl(openOn);
    if (run.cards[0]!.link === "continue" && at > 0) {
      const prevCard = cards[at - 1]!;
      const prevTake = f.takes.find((t) => t.id === shotOf(f, prevCard.n)?.take);
      const lf = prevTake?.lastFrame ? await this.d.blobs.get(prevTake.lastFrame) : null;
      if (!lf) return false;
      first = imageUrl(lf);
    }
    const prompt = runPrompt(run.cards, script.bible, { starts: run.starts, seconds: run.seconds, maxChars: run.pick.model.maxPrompt, audio: run.pick.audio });
    // The other shots of the run are ours for as long as it takes, so the tick does not start them too.
    const busy = this.busy.get(f.id) ?? new Set<string>();
    const held = run.cards.slice(1).map((c) => `render:${c.n}`);
    for (const k of held) busy.add(k);
    this.busy.set(f.id, busy);
    try {
      let job: string;
      try {
        job = await this.d.media.startVideo({
          model: run.pick.model.id, prompt, seconds: run.pick.seconds, res: run.pick.res, aspect: run.pick.filmedAs,
          first, last: imageUrl(landOn), audio: run.pick.audio,
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === "busy" || code === "no_credit") throw err;
        this.d.log?.(`[cinema] one take for several shots refused: ${code ?? "error"}`);
        return false;
      }
      const bytes = await this.awaitJob(job, RUN_POLLS);
      if (!bytes) {
        this.d.log?.("[cinema] one take for several shots did not come back");
        return false;
      }
      const pieces = await this.d.media.slice!(bytes, run.starts);
      if (pieces.length !== run.cards.length) return false;
      // A shot that continues the one before carries that shot's chosen take in its own fingerprint (compile.ts takePrint), so each piece
      // is stamped with the fingerprint it will have once these pieces ARE the chosen takes - which is what they are about to become.
      // Stamped with today's fingerprints instead, every piece but the first would be thrown away and filmed again the moment the first
      // one passed the eye.
      const ids = run.cards.map(() => this.id());
      const made: Take[] = [];
      for (const [i, piece] of pieces.entries()) {
        const card = run.cards[i]!;
        const id = ids[i]!;
        const of = i === 0 ? p.take.get(card.n)! : takePrint(card, script.bible, f.aspect, ids[i - 1]!);
        const videoKey = filmKey(f.ownerId, f.id, `take-${id}`, "video/mp4");
        const lastKey = filmKey(f.ownerId, f.id, `last-${id}`, "image/png");
        await this.d.blobs.put(videoKey, piece.video, "video/mp4");
        await this.d.blobs.put(lastKey, piece.last, "image/png");
        made.push({
          id, n: card.n, model: run.pick.model.id, of, job: null, prompt, seconds: Math.round(piece.seconds * 100) / 100,
          status: "done", paise: i === 0 ? paise : 0, video: videoKey, lastFrame: lastKey, verdict: null, error: null,
          startedAt: this.now(), endedAt: this.now(), polledAt: null,
          run: run.cards.map((c) => c.n), ...(i === 0 ? { cuts: run.starts } : {}),
        });
      }
      await this.update(f.ownerId, f.id, (x) => {
        this.spend(f, x, usd);
        x.takes.push(...made);
      });
      return true;
    } finally {
      for (const k of held) busy.delete(k);
    }
  }

  /** Waits for a job that the tick cannot poll for us (one take for several shots, an enlargement): its clip, or null. */
  private async awaitJob(job: string, polls: number): Promise<Buffer | null> {
    for (let i = 0; i < polls; i++) {
      const state = await this.d.media.videoStatus(job).catch(() => null);
      if (state?.status === "done") return this.d.media.fetchVideo(state.url).catch(() => null);
      if (state?.status === "failed") return null;
      await new Promise((r) => setTimeout(r, BIG_POLL_MS));
    }
    return null;
  }

  /**
   * One take of a shot. `cover` films the same beat at its other size (ShotCard.cover): the same still, the same seconds, the same
   * everything except how close the camera is, filmed beside the first take so the eye can choose between them. A covering take never
   * mends, never lip-syncs and never joins a run - those are about the take that is being kept, and this one is a choice, not a repair.
   */
  /**
   * A HANDLE: the shot filmed a second longer than it runs, so the editor has room to cut in once it is alive (cut.ts editWindow) without
   * the film losing that second. Only where the in and out can move: not on a shot that carries on from the one before or into the next
   * (those frames are where the join is), not on a spoken shot (the words are timed to it), not on a draft (the price is the point there),
   * and only where the takes are measured at all. The router snaps it to what the model can film, like any length.
   */
  private withHandle(f: Film, card: ShotCard): ShotCard {
    const cards = f.script?.shots ?? [];
    const next = cards[cards.indexOf(card) + 1];
    if (!this.d.media.deadEnds || f.tier === "draft" || card.link === "continue" || next?.link === "continue" || card.lines.length) return card;
    return { ...card, seconds: Math.min(15, card.seconds + HANDLE_SECONDS) };
  }

  /**
   * WHO MADE THE FRAME A TAKE OPENS ON (route.ts frameBy): the video model whose last frame a continuing shot starts from, or the image
   * model that drew the still. A take that opens on one frame and lands on another (a continuing shot lands on its own still) counts as made
   * by both, so a maker that checks faces must have made both.
   */
  private frameBy(f: Film, n: number): string | null {
    const cards = f.script?.shots ?? [];
    const at = cards.findIndex((c) => c.n === n);
    const card = cards[at];
    const still = shotOf(f, n)?.stillBy ?? null;
    if (card?.link === "continue" && at > 0) {
      const prevTake = f.takes.find((t) => t.id === shotOf(f, cards[at - 1]!.n)?.take);
      if (prevTake?.lastFrame) return prevTake.model === still ? still : null;
    }
    return still;
  }

  /** The same for a run of shots filmed as one take: it opens on the first shot's frame and lands on the last one's still. */
  private runFrameBy(f: Film, n: number): string | null {
    const opens = this.frameBy(f, n);
    const cards = f.script?.shots ?? [];
    const at = cards.findIndex((c) => c.n === n);
    let end = at;
    while (end + 1 < cards.length && cards[end + 1]!.link === "continue") end++;
    const lands = end > at ? shotOf(f, cards[end]!.n)?.stillBy ?? null : opens;
    return opens === lands ? opens : null;
  }

  /**
   * THE STORYBOARD ARTIST ASKS THE DP FIRST. The still is drawn with the film's still model, unless the camera this shot is likely to get
   * takes a face only from its own maker's pictures (models.ts faceFrom): then it is drawn with one of those, so the camera that suits the
   * shot best can film it. Asked of the router as if the frame could be anyone's (frameBy absent), so it says which camera is best, not
   * which is allowed.
   */
  private artistFor(f: Film, card: ShotCard, images: CatalogImageModel[], video: CatalogModel[]): CatalogImageModel | null {
    const base = stillModel(images, 3);
    const style = f.script!.bible.style;
    if (!video.length || !showsPeople(card, style) || card.link === "continue") return base;
    const likely = route({ card, style, aspect: this.shot(f), tier: f.tier, models: video, blamed: shotOf(f, card.n)?.blamed ?? [], ...this.bookFor("take") })[0];
    if (!likely?.model.faceFrom) return base;
    for (const id of likely.model.faceFrom) {
      const m = images.find((x) => x.id === id);
      if (m && m.maxRefs >= 1) return m;
    }
    return base;
  }

  private async render(f: Film, n: number, video: CatalogModel[], jobs: JobModel[] = [], cover = false): Promise<void> {
    const script = f.script!;
    const written = script.shots.find((c) => c.n === n)!;
    const card = cover && written.cover ? { ...written, size: written.cover } : written;
    const st = shotOf(f, n)!;
    const p = prints(f);
    const of = p.take.get(n)!;
    // A take with one local fault is mended, not filmed again (qc.ts "edit"). When the mend cannot be started we carry straight on and
    // film it again, so an edit model that will not take our clip costs the film nothing but one refused request.
    if (!cover) {
      if (st.mend && (await this.mend(f, n, of, st.mend, jobs))) return;
      // One person, speaking, close, in a language the video models guess at: our own recording drives the mouth instead.
      if (await this.lipSync(f, n, of, jobs)) return;
      // Shots that carry one moment on: filmed as one unbroken take and cut apart, so there is no join between them.
      if (this.d.media.slice && (await this.runTake(f, n, video))) return;
    }
    const pick = route({ card: this.withHandle(f, card), style: script.bible.style, aspect: this.shot(f), tier: f.tier, models: video, blamed: st.blamed, frameBy: this.frameBy(f, n), ...this.bookFor("take") })[0];
    if (!pick) {
      await this.update(f.ownerId, f.id, (x) => {
        const s = shotOf(x, n);
        if (s) Object.assign(s, { failedOf: of, error: whyNone({ card, style: script.bible.style, aspect: this.shot(f), tier: f.tier, models: video }) });
      });
      return;
    }
    const stillBytes = st.still ? await this.d.blobs.get(st.still) : null;
    if (!stillBytes) throw new CinemaError(500, "The shot's still is missing.", "still_missing");
    let first = imageUrl(stillBytes);
    let last: string | null = null;
    if (card.link === "continue") {
      const prevCard = script.shots[script.shots.indexOf(card) - 1];
      const prevTake = prevCard ? f.takes.find((t) => t.id === shotOf(f, prevCard.n)?.take) : undefined;
      const lf = prevTake?.lastFrame ? await this.d.blobs.get(prevTake.lastFrame) : null;
      if (lf) {
        first = imageUrl(lf);
        last = pick.model.last ? imageUrl(stillBytes) : null;
      }
    }
    const prompt = motionPrompt(card, script.bible, { dialect: pick.model.dialect, maxChars: pick.model.maxPrompt, audio: pick.audio, seconds: pick.seconds, fix: st.fix });
    const take: Take = {
      id: this.id(), n, model: pick.model.id, of, size: card.size, job: null, prompt, seconds: pick.seconds, status: "running", paise: usdToPaise(pick.usd * pick.seconds, this.d.fx),
      video: null, lastFrame: null, verdict: null, error: null, startedAt: this.now(), endedAt: null, polledAt: null,
    };
    try {
      take.job = await this.d.media.startVideo({ model: pick.model.id, prompt, seconds: pick.seconds, res: pick.res, aspect: pick.filmedAs, first, last, audio: pick.audio });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "busy" || code === "no_credit") throw err;
      take.status = "failed";
      take.error = err instanceof Error ? err.message.slice(0, 200) : "The take did not start.";
      take.endedAt = this.now();
      take.paise = 0;
    }
    await this.update(f.ownerId, f.id, (x) => {
      x.takes.push(take);
      if (take.status === "failed") this.afterFailure(x, n, of);
    });
  }

  /**
   * Mends a take instead of filming it again: the clip and one instruction to an edit model, at three cents a second against forty for a
   * second of Veo. The clip is named by the job of ours that made it, so nothing of the person's is uploaded or left at an address; when
   * the model will not work that way the bytes go as a data URL, as a still's do. True when a mend was started; false to film it again.
   */
  private async mend(f: Film, n: number, of: string, want: { take: string; fix: string }, jobs: JobModel[]): Promise<boolean> {
    const editor = pickJob(jobs, "edit");
    const src = f.takes.find((t) => t.id === want.take);
    const clear = () => this.update(f.ownerId, f.id, (x) => { const s = shotOf(x, n); if (s) s.mend = null; });
    if (!editor || !src?.video) { await clear(); return false; }
    const tries: ({ job: string } | { url: string })[] = src.job ? [{ job: src.job }] : [];
    const bytes = await this.d.blobs.get(src.video).catch(() => null);
    if (bytes && bytes.length <= MEND_MAX_BYTES) tries.push({ url: dataUrl(bytes, "video/mp4") });
    let job: string | null = null;
    for (const source of tries) {
      try {
        job = await this.d.media.startVideo({ model: editor.id, prompt: want.fix, seconds: 0, res: "", aspect: "", first: "", audio: false, source });
        break;
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === "busy" || code === "no_credit") throw err;
        this.d.log?.(`[cinema] mend refused: ${code ?? "error"}`);
      }
    }
    if (!job) { await clear(); return false; }
    const take: Take = {
      id: this.id(), n, model: editor.id, from: src.id, of, job, prompt: want.fix, seconds: src.seconds, status: "running",
      paise: usdToPaise(editUsd(editor, src.seconds), this.d.fx), video: null, lastFrame: null, verdict: null, error: null,
      startedAt: this.now(), endedAt: null, polledAt: null,
    };
    await this.update(f.ownerId, f.id, (x) => {
      x.takes.push(take);
      const s = shotOf(x, n);
      if (s) s.mend = null;
    });
    return true;
  }

  /** A take that failed at the provider: tried again, the model blamed after PROVIDER_FAILS, the shot given up after twice that. */
  private afterFailure(x: Film, n: number, of: string): void {
    const st = shotOf(x, n);
    if (!st) return;
    const failed = x.takes.filter((t) => t.n === n && t.of === of && t.status === "failed");
    const last = failed.at(-1);
    // A maker that refused the face in our frame will refuse it every time: blamed at once, not after PROVIDER_FAILS.
    const refusedFace = !!last?.error && /real person|contain[s]? (a )?(real )?(person|face)/i.test(last.error);
    if (last && (refusedFace || failed.filter((t) => t.model === last.model).length >= PROVIDER_FAILS) && !st.blamed.includes(last.model)) {
      st.blamed.push(last.model);
      this.noteRefused(last.model, "take");
    }
    if (failed.length >= PROVIDER_FAILS * 2) Object.assign(st, { failedOf: of, error: `Shot ${n} couldn't be made just now. Try again, or change its words.` });
  }

  private async poll(f: Film, takeId: string): Promise<void> {
    const t = f.takes.find((x) => x.id === takeId);
    if (!t?.job) return;
    const state = await this.d.media.videoStatus(t.job);
    if (state.status === "running") {
      await this.update(f.ownerId, f.id, (x) => { const y = x.takes.find((k) => k.id === takeId); if (y) y.polledAt = this.now(); });
      return;
    }
    if (state.status === "failed") {
      await this.update(f.ownerId, f.id, (x) => {
        const y = x.takes.find((k) => k.id === takeId);
        if (!y) return;
        Object.assign(y, { status: "failed", error: state.error, endedAt: this.now(), paise: 0 });
        this.afterFailure(x, y.n, y.of);
      });
      return;
    }
    const bytes = await this.d.media.fetchVideo(state.url);
    const shots = await this.d.media.frames(bytes, EYE_FRAMES);
    // Measured once, as it comes in: where the picture stands still at each end, for the editor's in and out at every cut of it.
    const dead = this.d.media.deadEnds ? await this.d.media.deadEnds(bytes).catch(() => null) : null;
    const videoKey = filmKey(f.ownerId, f.id, `take-${takeId}`, "video/mp4");
    const lastKey = filmKey(f.ownerId, f.id, `last-${takeId}`, "image/png");
    await this.d.blobs.put(videoKey, bytes, "video/mp4");
    await this.d.blobs.put(lastKey, shots.last, "image/png");
    this.frameCache.set(takeId, shots.frames);
    const usd = state.usd ?? (t.paise / this.d.fx / 100);
    await this.update(f.ownerId, f.id, (x) => {
      const y = x.takes.find((k) => k.id === takeId);
      if (!y) return;
      this.spend(f, x, usd);
      Object.assign(y, { status: "done", video: videoKey, lastFrame: lastKey, endedAt: this.now(), paise: usdToPaise(usd, this.d.fx), ...(shots.seconds > 0 ? { len: shots.seconds } : {}), ...(typeof shots.sound === "boolean" ? { sound: shots.sound } : {}), ...(dead ? { dead } : {}) });
    });
  }

  private async check(f: Film, takeId: string, jobs: JobModel[] = [], video: readonly CatalogModel[] = []): Promise<void> {
    const t = f.takes.find((x) => x.id === takeId);
    const script = f.script!;
    const card = script.shots.find((c) => c.n === t?.n);
    if (!t || !card || !t.video) return;
    let frameBytes = this.frameCache.get(takeId);
    if (!frameBytes) {
      const v = await this.d.blobs.get(t.video);
      frameBytes = v ? (await this.d.media.frames(v, EYE_FRAMES)).frames : [];
    }
    const st = shotOf(f, t.n)!;
    const still = st.still ? await this.d.blobs.get(st.still) : null;
    const idx = script.shots.indexOf(card);
    const prevCard = idx > 0 ? script.shots[idx - 1] : undefined;
    const prevTake = prevCard && (card.link === "continue" || prevCard.place === card.place) ? f.takes.find((x) => x.id === shotOf(f, prevCard.n)?.take) : undefined;
    const prevLast = prevTake?.lastFrame ? await this.d.blobs.get(prevTake.lastFrame) : null;
    // The frames go as ONE picture where they can: the checker sees the whole movement at once, which is what catches a shot that morphs
    // or runs backwards, and it is one image to pay for instead of five.
    const sheet = this.d.media.sheet ? await this.d.media.sheet(frameBytes).catch(() => null) : null;
    const how = sheet
      ? `Check this take. The second picture holds ${frameBytes.length} frames of it in time order, left to right and top to bottom; say which frame is wrong by its number.`
      : "Check this take.";
    const facts = shotFacts(card, script.bible, "take");
    const user: Exclude<Parameters<Think>[0]["user"], string> = [{ type: "text", text: `${facts}\n${how}${prevLast ? " The last image is the previous shot's last frame." : ""}` }];
    if (still) user.push({ type: "image_url", image_url: { url: imageUrl(still) } });
    if (sheet) user.push({ type: "image_url", image_url: { url: dataUrl(sheet, "image/jpeg") } });
    else for (const fr of frameBytes) user.push({ type: "image_url", image_url: { url: dataUrl(fr, "image/jpeg") } });
    if (prevLast) user.push({ type: "image_url", image_url: { url: imageUrl(prevLast) } });
    let verdict: Verdict | null = null;
    let usd = 0;
    for (let i = 0; i < 2 && !verdict; i++) {
      const r = await this.d.think(f.ownerId)({ purpose: "cinema.check.take", tier: "vision", role: "cinema_take", user, maxTokens: 700, capPaise: 80 }).catch(() => null);
      usd += r?.usd ?? 0;
      verdict = r ? parseVerdict(r.json ?? r.text, card.cast.length > 0) : null;
    }
    this.frameCache.delete(takeId);
    // The camera's own work only: not a mended take (the edit model's), not a lip sync (a one-job model), not a model that is not an animator.
    if (verdict && !t.from && video.some((m) => m.id === t.model)) {
      this.noteSeen({ model: t.model, work: "take", pass: verdict.pass, mean: mean(verdict, card.cast.length > 0), faults: verdict.issues.map((i) => i.kind) });
    }
    // A retake the money would not quite cover is no reason to settle for a take the eye failed: the film is extended by itself first
    // (within its caps and the plan's allowance), and only then is the decision made. Without this, a film that ran dearer than its quote
    // would keep the best of one take while it still had room to grow.
    const tried = f.takes.filter((k) => k.n === t.n && k.of === t.of && k.verdict).length;
    if (verdict && !verdict.pass && tried + 1 < MAX_TRIES && f.budgetPaise - f.spentPaise < t.paise) await this.extend(f);
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, usd);
      const y = x.takes.find((k) => k.id === takeId);
      const s = shotOf(x, t.n);
      const c = x.script?.shots.find((k) => k.n === t.n);
      if (!y || !s || !c) return;
      y.verdict = verdict ?? { scores: { identity: 7, action: 7, camera: 7, quality: 7, continuity: 7 }, issues: [], fix: null, pass: true };
      if (!verdict) x.notes = [`Shot ${t.n}: kept without a check (the checker did not answer).`, ...x.notes].slice(0, 20);
      if (y.of !== prints(x).take.get(t.n)) return;
      const mine = x.takes.filter((k) => k.n === t.n && k.of === y.of && k.status === "done");
      const left = x.budgetPaise - x.spentPaise;
      const editor = pickJob(jobs, "edit");
      const canMend = !!editor
        && editable(y.verdict.issues.map((i) => i.kind), editor)
        && left >= usdToPaise(editUsd(editor, y.seconds), this.d.fx);
      const next = afterCheck(c, s, mine, y, left >= y.paise, canMend);
      // The eye's own line is kept as well: if the mend cannot be started, the ordinary retake still carries it.
      if (next.kind === "edit") Object.assign(s, { mend: { take: next.take, fix: next.fix }, fix: y.verdict.fix ?? s.fix });
      else if (next.kind === "keep") Object.assign(s, { take: next.take, takeOf: y.of, error: null });
      else if (next.kind === "best") {
        Object.assign(s, { take: next.take, takeOf: y.of, error: null });
        x.notes = [next.note, ...x.notes].slice(0, 20);
      } else if (next.kind === "retake") {
        s.fix = next.fix;
        if (next.blame && !s.blamed.includes(next.blame)) s.blamed.push(next.blame);
      } else Object.assign(s, { failedOf: y.of, error: next.why });
    });
  }

  /** The takes in order, each with its own voice-over and where its subject sits: what the cut is built from, read from the film's media. */
  private async cutShots(f: Film): Promise<CutShots> {
    const script = f.script!;
    const shots: CutShots = [];
    for (const card of script.shots) {
      const st = shotOf(f, card.n)!;
      const take = f.takes.find((t) => t.id === st.take);
      const video = take?.video ? await this.d.blobs.get(take.video) : null;
      if (!video) throw new CinemaError(500, "A take is missing.", "take_missing");
      const audio = st.voice ? await this.d.blobs.get(st.voice) : null;
      const who = (k: string) => script.bible.characters.find((c) => c.key === k)?.name ?? k;
      const bias = subjectBias(card, script.bible);
      // Measured once and kept on the take: every later cut of the same takes - another shape, captions burned in - grades for free.
      let levels = take?.levels ?? null;
      if (!levels && take && this.d.media.levels) {
        levels = await this.d.media.levels(video).catch(() => null);
        if (levels) await this.update(f.ownerId, f.id, (x) => { const t = x.takes.find((y) => y.id === take.id); if (t) t.levels = levels; });
      }
      // The editor's in and out (cut.ts editWindow): the frozen ends and the handle off, never the frame a continuing shot hangs on.
      const next = script.shots[script.shots.indexOf(card) + 1];
      // The same window the editor's package uses (handoff/reel.ts), because it is the same function.
      const use = shotWindow({ card, next, take, voiced: !!(card.vo && audio), voiceSeconds: st.voiceSeconds });
      shots.push({
        video, link: card.link, lines: card.lines.map((l) => `${who(l.who)}: ${l.text}`),
        ...(use && (use.from > 0 || use.to < take!.len!) ? { use } : {}),
        vo: card.vo && audio ? { audio, text: card.vo, seconds: st.voiceSeconds, ...(st.voiceWords?.length ? { words: st.voiceWords } : {}) } : null,
        ...(bias ? { bias } : {}),
        ...(levels ? { levels } : {}),
      });
    }
    return shots;
  }

  /**
   * The film's music: the one that was made for it, kept so the film can be cut again - after a change, or into another shape - without
   * paying for it twice. Made again only when its words or the film's length change (compile.ts musicPrint).
   */
  private async music(f: Film, seconds: number): Promise<{ bytes: Buffer | null; key: string | null; of: string | null; usd: number }> {
    const bible = f.script!.bible;
    const of = musicPrint(bible, seconds);
    if (!of) return { bytes: null, key: null, of: null, usd: 0 };
    if (f.cut.music && f.cut.musicOf === of) {
      const kept = await this.d.blobs.get(f.cut.music).catch(() => null);
      if (kept) return { bytes: kept, key: f.cut.music, of, usd: 0 };
    }
    const made = await this.d.media.music(`${bible.music!}. Mood: ${bible.tone}.`, seconds).catch(() => null);
    if (!made) return { bytes: null, key: null, of: null, usd: 0 };
    const key = filmKey(f.ownerId, f.id, `music-${this.id().slice(0, 8)}`, "audio/mpeg");
    await this.d.blobs.put(key, made.bytes, "audio/mpeg");
    return { bytes: made.bytes, key, of, usd: made.usd };
  }

  /**
   * THE ANIMATIC: the storyboard, held to time, with the words over it. Every frame the director drew becomes a length of film as long as
   * its shot is meant to run, with a slow drift across it, and the same cutter that makes the film lays the voice-over on top, dissolves
   * where the shot list dissolves, and masters the sound. The person watches their film - the whole thing, in order, at its real length -
   * and only then says go to the part that costs.
   *
   * Nothing here calls a model: it is ffmpeg on frames that have already been paid for, so an animatic is free and is made again whenever
   * the storyboard changes. It is cut at 720 whatever the film's tier, because it is a thing to watch once, not to keep.
   */
  private async animatic(f: Film): Promise<void> {
    const hold = this.d.media.hold;
    if (!hold) return;
    const script = f.script!;
    const of = animaticPrint(animaticOf(f));
    const seconds = animaticOf(f).seconds;
    const { w, h } = frameOf(f.aspect, 720);
    const who = (k: string) => script.bible.characters.find((c) => c.key === k)?.name ?? k;
    const shots: CutShots = [];
    for (const [i, card] of script.shots.entries()) {
      const st = shotOf(f, card.n);
      const still = st?.still ? await this.d.blobs.get(st.still).catch(() => null) : null;
      if (!still) return;
      const audio = st?.voice ? await this.d.blobs.get(st.voice).catch(() => null) : null;
      // The drift turns about every other shot, so a run of held frames does not read as a slideshow.
      const drift = (i % 3 === 2 ? 0 : i % 2 === 0 ? 1 : -1) as -1 | 0 | 1;
      const video = await hold(still, { seconds: seconds[i] ?? card.seconds, width: w, height: h, drift });
      shots.push({
        video, link: card.link, lines: card.lines.map((l) => `${who(l.who)}: ${l.text}`),
        vo: card.vo && audio ? { audio, text: card.vo, seconds: st!.voiceSeconds, ...(st!.voiceWords?.length ? { words: st!.voiceWords } : {}) } : null,
      });
    }
    if (!shots.length) return;
    const out = await this.d.media.cut({ shots, music: null, aspect: f.aspect, height: 720 });
    const key = filmKey(f.ownerId, f.id, `board-${of}`, "video/mp4");
    await this.d.blobs.put(key, out.video, "video/mp4");
    await this.update(f.ownerId, f.id, (x) => {
      const old = x.cut.animatic;
      if (old && old !== key) void this.d.blobs.delete(old).catch(() => undefined);
      x.cut = { ...x.cut, animatic: key, animaticOf: of, animaticSeconds: Math.round(out.seconds * 10) / 10 };
    });
  }

  /**
   * THE ROOM THE FILM IS IN: one bed of ambience under the whole of it, from the places it visits. A take brings whatever sound its model
   * felt like making, and seven of those do not add up to a place; one room under all of them does. Kept, like the music, so a film cut
   * again - another shape, the words burned in - does not pay for it twice.
   */
  private async tone(f: Film, seconds: number): Promise<{ bytes: Buffer | null; key: string | null; of: string | null; usd: number }> {
    const bible = f.script!.bible;
    const of = this.d.media.sfx ? tonePrint(bible, seconds) : null;
    if (!of) return { bytes: null, key: null, of: null, usd: 0 };
    if (f.cut.tone && f.cut.toneOf === of) {
      const kept = await this.d.blobs.get(f.cut.tone).catch(() => null);
      if (kept) return { bytes: kept, key: f.cut.tone, of, usd: 0 };
    }
    const made = await this.d.media.sfx!(tonePrompt(bible), toneSeconds(seconds)).catch(() => null);
    if (!made) return { bytes: null, key: null, of: null, usd: 0 };
    const key = filmKey(f.ownerId, f.id, `tone-${this.id().slice(0, 8)}`, "audio/mpeg");
    await this.d.blobs.put(key, made.bytes, "audio/mpeg");
    return { bytes: made.bytes, key, of, usd: made.usd };
  }

  /**
   * THE SOUNDS OF WHAT IS SEEN: rain on the awning, chai hitting the glass, the bus going past. Each shot card already says what its shot
   * sounds like, and until now that only went into the prompt and came back as whatever the model felt like. Here it is made as its own
   * short sound and laid where it happens, so the same thing is heard in the same way every time the film is cut.
   *
   * At most SPOTS_MAX of them, on the longest shots, because a film with a sound on every cut is a cartoon. Each is kept on its shot, so
   * only a shot whose sound changed is made again.
   */
  private async spots(f: Film): Promise<{ list: { audio: Buffer; at: number }[]; usd: number }> {
    const sfx = this.d.media.sfx;
    const script = f.script!;
    if (!sfx) return { list: [], usd: 0 };
    const seconds = script.shots.map((c) => c.seconds);
    const want = script.shots
      .map((card, i) => ({ card, i, of: spotPrint(card, script.bible) }))
      .filter((x) => !!x.of)
      .sort((a, b) => b.card.seconds - a.card.seconds)
      .slice(0, SPOTS_MAX)
      .sort((a, b) => a.i - b.i);
    const list: { audio: Buffer; at: number }[] = [];
    let usd = 0;
    for (const { card, i, of } of want) {
      const st = shotOf(f, card.n);
      let key = st?.spot && st.spotOf === of ? st.spot : null;
      let bytes = key ? await this.d.blobs.get(key).catch(() => null) : null;
      if (!bytes) {
        const made = await sfx(spotPrompt(card), SPOT_SECONDS).catch(() => null);
        if (!made) continue;
        key = filmKey(f.ownerId, f.id, `spot-${card.n}-${this.id().slice(0, 8)}`, "audio/mpeg");
        await this.d.blobs.put(key, made.bytes, "audio/mpeg");
        bytes = made.bytes;
        usd += made.usd;
        const k = key, o = of!;
        await this.update(f.ownerId, f.id, (x) => {
          const sh = x.shots.find((y) => y.n === card.n);
          if (!sh) return;
          if (sh.spot && sh.spot !== k) void this.d.blobs.delete(sh.spot).catch(() => undefined);
          sh.spot = k;
          sh.spotOf = o;
        });
      }
      // A beat into the shot, so it lands with the picture rather than on the cut.
      list.push({ audio: bytes, at: spotAt(seconds, i) });
    }
    return { list, usd };
  }

  /**
   * THE ASSET BIBLE. When a storyboard is handed over, every person and place it drew a reference sheet for is kept - the look as
   * written, and a copy of the sheet under the person's own name rather than the film's, so deleting the film does not take the face
   * with it. The next film they make finds them already there (plan.ts keepCast, keepPlaces) and is told to use them, which is what
   * makes Ravi the same man and the stall the same stall from one film to the next.
   *
   * It is done for them rather than asked of them: nobody thinks to press Keep before they need it.
   */
  private async remember(f: Film): Promise<void> {
    const b = f.script?.bible;
    if (!b) return;
    const mine = async (ref: string, what: string): Promise<string | null> => {
      const bytes = await this.d.blobs.get(ref).catch(() => null);
      if (!bytes) return null;
      const key = `u/${f.ownerId}/cinema/kept/${what}-${this.id().slice(0, 8)}.png`;
      await this.d.blobs.put(key, bytes, "image/png");
      return key;
    };
    const had = await Promise.all([this.d.store.cast(f.ownerId).catch(() => []), this.d.store.places(f.ownerId).catch(() => [])]);
    const [people, spots] = had;
    for (const c of b.characters) {
      if (!c.ref || people.some((x) => x.key === c.key && x.look === c.look && x.wardrobe === c.wardrobe)) continue;
      const ref = await mine(c.ref, `person-${c.key}`);
      if (!ref) continue;
      const was = people.find((x) => x.key === c.key)?.ref;
      await this.d.store.putCast(f.ownerId, { key: c.key, name: c.name, look: c.look, wardrobe: c.wardrobe, voice: c.voice, ref }).catch(() => undefined);
      if (was && was !== ref) void this.d.blobs.delete(was).catch(() => undefined);
    }
    for (const p of b.places) {
      if (!p.ref || spots.some((x) => x.key === p.key && x.look === p.look)) continue;
      const ref = await mine(p.ref, `place-${p.key}`);
      if (!ref) continue;
      const was = spots.find((x) => x.key === p.key)?.ref;
      await this.d.store.putPlace(f.ownerId, { key: p.key, name: p.name, look: p.look, ref }).catch(() => undefined);
      if (was && was !== ref) void this.d.blobs.delete(was).catch(() => undefined);
    }
  }

  private async cutFilm(f: Film): Promise<void> {
    const script = f.script!;
    const p = prints(f);
    const shots = await this.cutShots(f);
    const total = shots.length ? script.shots.reduce((n, c) => n + c.seconds, 0) : 30;
    const music = await this.music(f, total);
    const tone = await this.tone(f, total);
    const spots = await this.spots(f);
    const height = f.tier === "draft" ? 720 : 1080;
    // Filmed in one shape, cut to the one that was asked for: a 4:5 film is 9:16 takes cropped towards the subject.
    const fit = f.aspect === this.shot(f) ? undefined : "crop" as const;
    const out = await this.d.media.cut({
      shots, music: music.bytes, tone: tone.bytes, ...(spots.list.length ? { spots: spots.list } : {}),
      aspect: f.aspect, height, ...(fit ? { fit } : {}),
    });
    const blanks = out.blanks?.length ? `The film goes blank at ${out.blanks.map((s) => `${s}s`).join(", ")}: look at those shots.` : "";
    const videoKey = filmKey(f.ownerId, f.id, `film-${p.cut}`, "video/mp4");
    await this.d.blobs.put(videoKey, out.video, "video/mp4");
    let srtKey: string | null = null;
    if (out.srt) {
      srtKey = filmKey(f.ownerId, f.id, `words-${p.cut}`, "text/plain");
      await this.d.blobs.put(srtKey, Buffer.from(out.srt, "utf8"), "text/plain");
    }
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, music.usd + tone.usd + spots.usd);
      const keep = new Set([videoKey, srtKey, music.key, tone.key]);
      for (const old of [x.cut.video, x.cut.srt, x.cut.music, x.cut.tone]) if (old && !keep.has(old)) void this.d.blobs.delete(old).catch(() => undefined);
      x.cut = {
        video: videoKey, srt: srtKey, seconds: Math.round(out.seconds * 10) / 10, of: p.cut, music: music.key, musicOf: music.of,
        tone: tone.key, toneOf: tone.of, animatic: x.cut.animatic, animaticOf: x.cut.animaticOf, animaticSeconds: x.cut.animaticSeconds,
      };
      if (blanks) x.notes = [blanks, ...x.notes].slice(0, 20);
    });
  }

  /**
   * THE DIRECTOR WATCHES THE CUT (screening.ts): frames across the finished film, one vision call, notes kept for this cut. It never retakes
   * or recuts anything. A call that fails is kept as a screening with nothing to say, so the cut is not asked about again and the film is
   * done exactly as it would have been.
   */
  private async screenCut(f: Film): Promise<void> {
    const cut = prints(f).cut;
    const t = treatmentFrom(f.treatment);
    let notes = { of: cut, missed: [] as string[], note: null as string | null };
    let usd = 0;
    try {
      const bytes = f.cut.video ? await this.d.blobs.get(f.cut.video) : null;
      if (t && bytes) {
        const seen = await this.d.media.frames(bytes, SCREEN_FRAMES);
        const made = await screen(this.d.think(f.ownerId), { treatment: t, frames: seen.frames, seconds: seen.seconds || f.cut.seconds, cut, url: (b) => dataUrl(b, "image/jpeg") });
        usd = made.usd;
        if (made.notes) notes = made.notes;
      }
    } catch (err) {
      this.d.log?.(`[cinema] the screening could not be made: ${why(err)}`);
    }
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, usd);
      if (prints(x).cut === cut) x.screening = notes;
    });
  }

  /**
   * The same film in another shape, or with its words in the picture: cut again from the takes already filmed, so it costs nothing but
   * ffmpeg. A shape that is not the film's own crops to fill rather than leaving bars, and the crop follows the subject (compile.ts
   * subjectBias) - bars on a phone look like a mistake.
   */
  private async editionCut(f: Film, aspect: Aspect, captions: boolean): Promise<void> {
    const script = f.script!;
    const p = prints(f);
    const shots = await this.cutShots(f);
    const total = script.shots.reduce((n, c) => n + c.seconds, 0);
    const music = await this.music(f, total);
    const height = f.tier === "draft" ? 720 : 1080;
    const tone = await this.tone(f, total);
    const spots = await this.spots(f);
    const out = await this.d.media.cut({
      shots, music: music.bytes, tone: tone.bytes, ...(spots.list.length ? { spots: spots.list } : {}),
      aspect, height,
      fit: aspect === f.aspect ? "pad" : "crop",
      ...(captions ? { captions: true, language: script.bible.language } : {}),
    });
    const key = filmKey(f.ownerId, f.id, `cut-${aspect.replace(":", "x")}-${captions ? "caps" : "plain"}-${p.cut}`, "video/mp4");
    await this.d.blobs.put(key, out.video, "video/mp4");
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, music.usd);
      if (music.key && x.cut.music !== music.key) x.cut = { ...x.cut, music: music.key, musicOf: music.of };
      const rows = x.editions ?? [];
      const row = rows.find((e) => e.aspect === aspect && e.captions === captions);
      if (row?.video && row.video !== key) void this.d.blobs.delete(row.video).catch(() => undefined);
      const made = { aspect, captions: captions && out.captions !== false, video: key, seconds: Math.round(out.seconds * 10) / 10, of: p.cut };
      x.editions = row ? rows.map((e) => (e === row ? made : e)) : [...rows, made];
      if (captions && out.captions === false) x.notes = [`The ${aspect} cut is ready, but the words could not be drawn into the picture.`, ...x.notes].slice(0, 20);
    });
  }

  /**
   * The film enlarged by an upscale model. Our own file, so there is no job of ours to name: the bytes go as a data URL, as a still's do,
   * and a film too big to send that way is left as it is with a word to the person. One try: asking again is the person's to do.
   */
  private async enlargeCut(f: Film, jobs: JobModel[]): Promise<void> {
    const p = prints(f);
    const m = pickJob(jobs, "upscale");
    const bytes = f.cut.video ? await this.d.blobs.get(f.cut.video) : null;
    const give = (note: string) => this.update(f.ownerId, f.id, (x) => {
      x.wantBig = false;
      x.notes = [note, ...x.notes].slice(0, 20);
    });
    if (!m || !bytes) { await give("This film couldn't be made bigger. Nothing else has changed."); return; }
    if (bytes.length > BIG_MAX_BYTES) { await give("This film is too long to make bigger. A shorter one can be."); return; }
    const usd = upscaleUsd(m, { res: f.tier === "draft" ? "720p" : "1080p", aspect: f.aspect, seconds: f.cut.seconds, factor: BIG_FACTOR });
    let job = f.cut.bigJob ?? "";
    if (!job) {
      try {
        job = await this.d.media.startVideo({
          model: m.id, prompt: "", seconds: 0, res: "", aspect: "", first: "", audio: false,
          source: { url: dataUrl(bytes, "video/mp4") }, upscale: { factor: BIG_FACTOR, creativity: 0 },
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === "busy" || code === "no_credit") throw err;
        await give("This film couldn't be made bigger. Nothing else has changed.");
        return;
      }
      await this.update(f.ownerId, f.id, (x) => { x.cut = { ...x.cut, bigJob: job }; });
    }
    // The job runs for minutes; the tick is not held waiting for it, so we wait here, as one take for several shots does.
    const out = await this.awaitJob(job, BIG_POLLS);
    if (!out) {
      await this.update(f.ownerId, f.id, (x) => { x.cut = { ...x.cut, bigJob: null }; });
      await give("This film couldn't be made bigger. Nothing else has changed.");
      return;
    }
    const key = filmKey(f.ownerId, f.id, `big-${p.cut}`, "video/mp4");
    await this.d.blobs.put(key, out, "video/mp4");
    await this.update(f.ownerId, f.id, (x) => {
      this.spend(f, x, usd);
      if (x.cut.big && x.cut.big !== key) void this.d.blobs.delete(x.cut.big).catch(() => undefined);
      x.cut = { ...x.cut, big: key, bigOf: p.cut, bigJob: null };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------------------
  // Helpers.

  private async mine(userId: string, id: string): Promise<Film> {
    const f = await this.d.store.getFilm(userId, id);
    if (!f) throw new CinemaError(404, "There is no such film.", "not_found");
    return f;
  }

  private async consent(userId: string): Promise<void> {
    if (!(await this.d.aiAllowed(userId))) throw new CinemaError(403, "X0 Bot needs your OK before it sends anything to AI services. Turn it on in You › Privacy.", "ai_consent_needed");
  }

  /** One film's changes, one at a time: read it again, change it, save it, tell the screens. */
  private async update(userId: string, id: string, change: (f: Film) => void): Promise<Film> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    let out!: Film;
    const next = prev.catch(() => undefined).then(async () => {
      const f = await this.d.store.getFilm(userId, id);
      if (!f) throw new CinemaError(404, "There is no such film.", "not_found");
      change(f);
      f.updatedAt = this.now();
      out = refresh(f, this.busy.get(id));
      await this.d.store.saveFilm(out);
    });
    this.locks.set(id, next);
    try {
      await next;
    } finally {
      if (this.locks.get(id) === next) this.locks.delete(id);
    }
    this.d.live(userId);
    return out;
  }

  private track(_filmId: string, work: () => Promise<void>): void {
    const p = work().catch((err) => this.d.log?.(`[cinema] background work failed: ${why(err)}`));
    this.work.add(p);
    void p.finally(() => this.work.delete(p));
  }

  private async push(userId: string, msg: Parameters<CinemaNotify>[1]): Promise<void> {
    try {
      await this.d.notify(userId, msg);
    } catch {
      /* a missed push is not a lost film: it is on the film's page */
    }
  }

  private spentToday(userId: string): number {
    const d = this.day.get(userId);
    return d && d.day === dayOf(this.now()) ? d.paise : 0;
  }

  private addDay(userId: string, paise: number): void {
    const today = dayOf(this.now());
    const d = this.day.get(userId);
    this.day.set(userId, { day: today, paise: (d && d.day === today ? d.paise : 0) + paise });
  }

  private canAgree(userId: string, f: Film, add: number): void {
    if (f.budgetPaise + add > this.d.filmMaxPaise) throw new CinemaError(402, "This film is bigger than one film can be. Make it shorter or choose a lower quality.", "cinema_film_cap");
    if (this.spentToday(userId) + add > this.d.dailyPaise) throw new CinemaError(429, "Today's films and pictures are used up. It starts again tomorrow, or see the plans.", "cinema_day");
  }

  /** A quarter more budget for a film whose retakes need it, within the film's and the day's limits and the plan's allowance. */
  private async extend(f: Film): Promise<boolean> {
    const add = Math.min(Math.max(500, Math.ceil(f.budgetPaise * 0.25)), this.d.filmMaxPaise - f.budgetPaise, this.d.dailyPaise - this.spentToday(f.ownerId));
    if (add < 100) return false;
    if (this.d.allowance && (await this.d.allowance(f.ownerId).catch(() => null))) return false;
    await this.update(f.ownerId, f.id, (x) => { x.budgetPaise += add; });
    this.addDay(f.ownerId, add);
    return true;
  }

  private async view(f: Film): Promise<FilmView> {
    const links: Record<string, string> = {};
    const link = (k: string | null | undefined) => { if (k) links[k] = signMedia(k); };
    const b = f.script?.bible;
    link(b?.lookRef);
    b?.characters.forEach((c) => link(c.ref));
    b?.places.forEach((p) => link(p.ref));
    f.shots.forEach((s) => { link(s.still); link(s.voice); link(s.said); });
    f.takes.forEach((t) => { if (f.shots.some((s) => s.take === t.id)) link(t.video); });
    link(f.cut.animatic);
    link(f.cut.video);
    link(f.cut.srt);
    link(f.cut.big);
    f.editions?.forEach((e) => link(e.video));
    const pack = packOf(f).entries.length ? { pack: signPack(f.ownerId, f.id) } : {};
    return { film: publicFilm(f), title: b?.title || "New film", links, ...pack };
  }
}

const mean5 = (v: Verdict): number => (v.scores.identity + v.scores.action + v.scores.camera + v.scores.quality + v.scores.continuity) / 5;


export function rowOf(f: Film): FilmRow {
  const done = f.shots.filter((s) => s.status === "ok").length;
  const poster = f.shots.find((s) => s.still)?.still ?? f.script?.bible.lookRef ?? null;
  return {
    id: f.id, title: f.script?.bible.title || "New film", status: f.status, hold: f.hold, aspect: f.aspect, shots: f.script?.shots.length ?? 0, done,
    seconds: f.cut.seconds || (f.script?.shots.reduce((n, s) => n + s.seconds, 0) ?? 0),
    poster: poster ? signMedia(poster) : null, updatedAt: f.updatedAt,
  };
}

let shared: CinemaService | null | undefined;
/** The server's own service, made by routes/bots/cinema.ts when the bot is on (setCinemaService); null when it is not. */
export function cinemaService(): CinemaService | null {
  return shared ?? null;
}
export function setCinemaService(s: CinemaService | null): void {
  shared = s;
}
