/**
 * THE DUBBING STUDIO, RUN (docs/dubbing.md). One person's audio or video, from the upload to the dub, worked by a crew the way a dubbing
 * house works a film:
 *
 *   reading       the producer: what the upload is, how long, whether it fits the person's limits
 *   separating    the sound engineer: the original's voices lifted out, leaving its music and effects (the M&E bed) to dub over
 *   transcribing  the transcriber: every word, when it was said and by whom, from the voices alone, into the dubbing script's lines
 *   listening     the dubbing director: each original line listened to for how it was performed (emotion, strength, delivery)
 *   spotting      the spotter (video): the cuts, and which shots show someone speaking with their mouth clear - the ON lines
 *   adapting      the dialogue adapter: the script in the new language, each line written for its time and, when ON, for the mouth
 *   casting       the casting director: a clip of each person's own voice, for the actor's voice to be cloned from
 *   recording     the voice actors, the sync editor and the dubbing director: each line performed in the person's cloned voice, cloned
 *                 from how they said THAT line (and their lines around it), directed with how it was heard performed; asked to speak
 *                 faster when it must fit, rather than sped up; fitted to its slot (or back to the adapter once to be shortened); put back
 *                 at the original line's own level and with the person's recorded colour; then the whole voice track heard back and any
 *                 line said wrong recorded again
 *   mixing        the re-recording mixer: the original sound untouched wherever the original voices are not; under them the separated
 *                 music and effects, lined up and level-matched to the original; the new voices on top. No loudness change.
 *   syncing       the lip-sync artist (video, when asked): each ON shot with its new voice to a lip-sync model; the result used only when
 *                 it is the same footage with only the mouth changed (signal.ts readSync), and then only its mouth box
 *   finishing     the finished file: the original picture (copied untouched, or its own frames with the mouth boxes laid over), the new
 *                 sound, the subtitles; checked against the original before it is given, and given without the mouths if it differs
 *
 * THE CLIP IS NEVER CHANGED: not its picture, timing, music, effects or room. Only the voices, and where lip-synced the mouths, differ.
 *
 * Every step saves the row before the next one starts, so a server that restarts carries on from where it was (`recover`). Every call
 * out runs AS THE PERSON (privacy/aiGate asPerson): their AI consent is asked, and what it cost is charged to them as it is spent.
 */
import { randomUUID } from "node:crypto";
import type { Table } from "../../botsBots/rows.js";
import type { Think } from "../plan.js";
import { MediaError, type VideoAsk, type VideoState } from "../openrouter.js";
import type { Probe } from "../ffmpeg.js";
import { compareSaid } from "../voiceCheck.js";
import { adapt, listen, spot } from "./ask.js";
import type { Heard, Said, Stems } from "./audio.js";
import {
  assignShots, DEFAULT_PRICES, directionOf, estimateUsd, fit, heardFor, placeOf, readTranscript, referenceFor, roomOf, samplesFor, shotsFrom, speakersOf,
  speechSpans, srtOf, syncSpan, targetOf, toLines, type DubPrices,
} from "./script.js";
import { activeRmsDb, activeSpans, bandsOf, envelope, eqFilter, eqMatch, gainOf, lagOf, syncVerdict, type SyncRead } from "./signal.js";
import { DUB_STEPS, languageCode, LANGUAGES, type DubPlan, type DubRow, type DubStep, type Line, type Shot, type Speaker } from "./types.js";

/** The longest upload dubbed: a video, and a sound. */
export const MAX_VIDEO_SECONDS = 300;
export const MAX_AUDIO_SECONDS = 600;
/** The longest sound split into voices and bed in one call; a longer one is dubbed over its own original (carve). */
export const SEPARATE_MAX_SECONDS = 300;
export const MAX_LINES = 400;
export const LIST_MAX = 20;
/** Takes recorded at once. */
const PARALLEL = 4;
/** The finished picture against the original, as a last check (SSIM): only mouths may differ, so it stays this close or the mouths go. */
export const VERIFY_MIN = 0.95;
/** A separated bed less alike than this to the original where nobody speaks is not the same sound: the original is ducked instead. */
export const BED_CORR_MIN = 0.5;
/** A take that needs speeding up more than this is asked for again, spoken faster, rather than sped up. */
const RESPEAK_OVER = 1.06;
/** The least of a person's voice a line is cloned from; below it their casting sample is used. */
const REF_FLOOR = 2;
/** Measurements are made at this rate (24 kHz holds a voice's colour to 10 kHz). */
const MEASURE_RATE = 24_000;
/** A synced shot whose length is off by more than this is not used. */
const SYNC_SLACK = 0.6;
const SYNC_POLL_MS = 8_000;
const SYNC_GIVE_UP_MS = 25 * 60_000;
const STEP_TRIES = 3;

export class DubError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export interface DubFiles {
  put(key: string, data: Buffer, type: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  drop(key: string): Promise<void>;
  /** A full https address the provider can fetch the file from, signed and short-lived. */
  link(key: string): string;
  /** The key for one of a dub's files. */
  key(ownerId: string, dubId: string, name: string, type: string): string;
}

export interface DubSpeech {
  transcribe(model: string, o: { audio: Buffer; format: "mp3" | "wav"; diarize: boolean; language?: string; keyterms?: string[] }): Promise<Heard>;
  speak(model: string, o: { text: string; ref?: { audio: Buffer; text: string } | null; direction?: string; speed?: number; perChar: number }): Promise<Said>;
  separate(model: string, o: { audio: Buffer; seconds: number; perSecond: number }): Promise<Stems>;
}

export interface DubSound {
  source(bytes: Buffer, ext: string): Promise<Probe>;
  soundOf(bytes: Buffer, ext: string): Promise<Buffer>;
  forEars(mp3: Buffer): Promise<Buffer>;
  pcm(bytes: Buffer, ext: string, rate?: number): Promise<Float32Array>;
  spans(mp3: Buffer, list: readonly { from: number; to: number }[], o?: { gap?: number }): Promise<Buffer>;
  pieces(mp3: Buffer, list: readonly { from: number; to: number }[]): Promise<Buffer[]>;
  tidy(mp3: Buffer, tempo?: number): Promise<{ bytes: Buffer; seconds: number }>;
  shape(mp3: Buffer, gain: number, eq: string): Promise<Buffer>;
  track(placed: readonly { bytes: Buffer; at: number }[], seconds: number): Promise<Buffer>;
  mixDown(o: {
    voice: Buffer; original: Buffer; originalExt: string; bed?: readonly Buffer[]; match?: { lag: number; gain: number };
    speech: readonly { from: number; to: number }[]; seconds: number;
  }): Promise<{ master: Buffer; mp3: Buffer }>;
  cuts(video: Buffer): Promise<number[]>;
  stills(video: Buffer, times: readonly number[]): Promise<Buffer[]>;
  clipOf(video: Buffer, from: number, to: number): Promise<Buffer>;
  analyse(clip: Buffer, synced: Buffer): Promise<SyncRead | null>;
  likeness(a: Buffer, b: Buffer): Promise<number | null>;
  finish(video: Buffer, audio: Buffer, o: { srt?: string | null; language: string; mouths: readonly { from: number; to: number; bytes: Buffer; offset: number; box: { x: number; y: number; w: number; h: number } }[] }): Promise<Buffer>;
}

export interface DubModels { stt: string[]; voice: string[]; separate: string[]; lipsync: string[] }

export interface DubDeps {
  table: Table<DubRow>;
  /** The upload's bytes, name and kind, if it is this person's and a sound or a video. */
  source(ownerId: string, mediaId: string): Promise<{ data: Buffer; name: string; ext: string; kind: "audio" | "video" } | null>;
  files: DubFiles;
  speech: DubSpeech;
  sound: DubSound;
  video: { start(a: VideoAsk): Promise<string>; status(job: string): Promise<VideoState>; fetch(url: string): Promise<Buffer> };
  think(ownerId: string): Think;
  models(): DubModels;
  prices?(): Promise<DubPrices>;
  charge(ownerId: string, usd: number): Promise<void>;
  allowed(ownerId: string): Promise<boolean>;
  /** The plan's allowance in words when it is used up, else null. */
  allowance?(ownerId: string): Promise<string | null>;
  /** The most one dub may spend, in paise. */
  maxPaise: number;
  /** Rupees to the dollar. */
  fx: number;
  publish(ownerId: string, row: DubRow): void;
  notify?(ownerId: string, msg: { title: string; body: string; dubId: string }): Promise<void>;
  asPerson<T>(ownerId: string, work: () => Promise<T>): Promise<T>;
  now?: () => number;
  /** How a wait is done (tests make it instant). */
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

/** A sentence for the person, never a stack trace or a provider's words. */
const sorry = (err: unknown): string => {
  if (err instanceof DubError) return err.message;
  if (err instanceof MediaError && err.code === "no_credit") return "The dubbing service is out of credit right now. Try again later.";
  const m = (err as { message?: unknown; name?: unknown } | null)?.message;
  if ((err as { name?: unknown } | null)?.name === "CutError" && typeof m === "string") return m.slice(0, 280);
  return "Something went wrong while dubbing it. Try again in a moment.";
};
const retryable = (err: unknown): boolean => err instanceof MediaError && (err.code === "busy" || err.code === "upstream");

export class DubService {
  private readonly now: () => number;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly running = new Set<string>();
  /** The upload's bytes while a dub runs, so each step does not read them again. */
  private readonly bytes = new Map<string, Buffer>();
  /** The voices a dub's references are cut from, and the references already cut, while it records. */
  private readonly refs = new Map<string, { voices: Buffer; cut: Map<string, Buffer> }>();

  constructor(private readonly d: DubDeps) {
    this.now = d.now ?? Date.now;
    this.wait = d.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  // ------------------------------------------------------------------------------------------------------------- the doors

  async start(ownerId: string, o: { media: string; language: string; lipSync?: boolean }): Promise<DubRow> {
    if (!(await this.d.allowed(ownerId))) throw new DubError("You've turned AI off, so I can't dub for you.", 403);
    const language = o.language;
    if (!LANGUAGES[language]) throw new DubError("I can't dub into that language yet.");
    if (!o.media) throw new DubError("Pick a video or a recording to dub.");
    const mine = await this.d.table.select({ owner_id: ownerId, state: "working" } as Partial<DubRow>);
    if (mine.length > 0 || [...this.running].some((k) => k.startsWith(`${ownerId}:`))) throw new DubError("One dub at a time: the last one is still going.", 429);
    const full = await this.d.allowance?.(ownerId);
    if (full) throw new DubError(full, 402);
    const src = await this.d.source(ownerId, o.media);
    if (!src) throw new DubError("That isn't a video or a recording of yours I can open.", 404);
    const row: DubRow = {
      id: randomUUID(), owner_id: ownerId, media_id: o.media, name: src.name.slice(0, 120), language, lip_sync: o.lipSync !== false && src.kind === "video",
      state: "working", step: DUB_STEPS[0], plan: null, error: "", paise: 0, created_ms: this.now(), done_ms: 0,
    };
    await this.d.table.insert(row);
    this.bytes.set(row.id, src.data);
    this.d.publish(ownerId, row);
    void this.run(row.id, ownerId);
    return row;
  }

  async get(ownerId: string, id: string): Promise<DubRow | null> {
    return (await this.d.table.select({ id, owner_id: ownerId } as Partial<DubRow>))[0] ?? null;
  }

  async list(ownerId: string): Promise<DubRow[]> {
    return this.d.table.select({ owner_id: ownerId } as Partial<DubRow>, { order: "created_ms", desc: true, limit: LIST_MAX });
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const r = await this.get(ownerId, id);
    if (!r) throw new DubError("There is no such dub.", 404);
    if (r.state === "working") throw new DubError("That dub is still going.", 409);
    for (const k of this.allKeys(r)) await this.d.files.drop(k).catch(() => undefined);
    await this.d.table.remove({ id, owner_id: ownerId } as Partial<DubRow>);
  }

  async forAccountDelete(ownerId: string): Promise<void> {
    for (const r of await this.d.table.select({ owner_id: ownerId } as Partial<DubRow>)) for (const k of this.allKeys(r)) await this.d.files.drop(k).catch(() => undefined);
    await this.d.table.remove({ owner_id: ownerId } as Partial<DubRow>);
  }

  private allKeys(r: DubRow): string[] {
    return [...keysOf(r.plan), ...shotKeys(r.plan, (name, type) => this.d.files.key(r.owner_id, r.id, name, type))];
  }

  /** Dubs that were working when the server stopped carry on from the step they were on. */
  async recover(limit = 20): Promise<number> {
    const rows = await this.d.table.select({ state: "working" } as Partial<DubRow>, { order: "created_ms", limit });
    for (const r of rows) void this.run(r.id, r.owner_id);
    return rows.length;
  }

  // ------------------------------------------------------------------------------------------------------------- the run

  /** Runs a dub from its current step to the end. Resolves when it is done or failed (tests await it through `settled`). */
  private async run(id: string, ownerId: string): Promise<void> {
    const k = `${ownerId}:${id}`;
    if (this.running.has(k)) return;
    this.running.add(k);
    try {
      await this.d.asPerson(ownerId, async () => {
        let row = await this.get(ownerId, id);
        while (row && row.state === "working") {
          const step = (DUB_STEPS as readonly string[]).includes(row.step) ? (row.step as DubStep) : "reading";
          let tries = 0;
          for (;;) {
            try {
              await this.stepOnce(row, step);
              break;
            } catch (err) {
              tries += 1;
              if (retryable(err) && tries < STEP_TRIES) { await this.wait(20_000 * tries); continue; }
              this.d.log?.(`[dub] ${step} failed: ${(err as Error)?.name ?? "error"}`);
              await this.fail(row, sorry(err));
              return;
            }
          }
          if (row.state !== "working") return;
          const next = DUB_STEPS[DUB_STEPS.indexOf(step) + 1];
          if (!next) { await this.finish(row); return; }
          row.step = next;
          await this.save(row);
        }
      });
    } finally {
      this.running.delete(k);
      this.bytes.delete(id);
      this.refs.delete(id);
    }
  }

  /** For tests: resolves once nothing is running. */
  async settled(): Promise<void> {
    while (this.running.size > 0) await new Promise((r) => setTimeout(r, 5));
  }

  private async save(row: DubRow): Promise<void> {
    await this.d.table.update({ id: row.id, owner_id: row.owner_id } as Partial<DubRow>, {
      state: row.state, step: row.step, plan: row.plan, error: row.error, paise: row.paise, done_ms: row.done_ms, lip_sync: row.lip_sync,
    } as Partial<DubRow>);
    this.d.publish(row.owner_id, row);
  }

  private async fail(row: DubRow, why: string): Promise<void> {
    row.state = "failed";
    row.error = why.slice(0, 300);
    row.done_ms = this.now();
    await this.save(row);
  }

  private async finish(row: DubRow): Promise<void> {
    row.state = "done";
    row.done_ms = this.now();
    await this.save(row);
    await this.d.notify?.(row.owner_id, { title: "Your dub is ready", body: `${row.name || "Your video"}, in ${LANGUAGES[row.language]?.name ?? row.language}.`, dubId: row.id }).catch(() => undefined);
  }

  private async spend(row: DubRow, step: string, usd: number): Promise<void> {
    if (!(usd > 0)) return;
    const plan = row.plan!;
    plan.usd[step] = Math.round(((plan.usd[step] ?? 0) + usd) * 1e6) / 1e6;
    row.paise += Math.ceil(usd * this.d.fx * 100);
    await this.d.charge(row.owner_id, usd);
  }

  private async source(row: DubRow): Promise<Buffer> {
    const have = this.bytes.get(row.id);
    if (have) return have;
    const got = await this.d.source(row.owner_id, row.media_id);
    if (!got) throw new DubError("The video or recording this was made from is gone.");
    this.bytes.set(row.id, got.data);
    return got.data;
  }

  private async file(key: string | undefined): Promise<Buffer> {
    const b = key ? await this.d.files.get(key) : null;
    if (!b) throw new DubError("A part of this dub went missing. Start it again.");
    return b;
  }

  private async keep(row: DubRow, name: string, data: Buffer, type: string): Promise<string> {
    const key = this.d.files.key(row.owner_id, row.id, name, type);
    await this.d.files.put(key, data, type);
    return key;
  }

  private async prices(): Promise<DubPrices> {
    return (await this.d.prices?.().catch(() => null)) ?? DEFAULT_PRICES;
  }

  private think(row: DubRow): Think {
    return this.d.think(row.owner_id);
  }

  private stepOnce(row: DubRow, step: DubStep): Promise<void> {
    switch (step) {
      case "reading": return this.reading(row);
      case "separating": return this.separating(row);
      case "transcribing": return this.transcribing(row);
      case "listening": return this.listening(row);
      case "spotting": return this.spotting(row);
      case "adapting": return this.adapting(row);
      case "casting": return this.casting(row);
      case "recording": return this.recording(row);
      case "mixing": return this.mixing(row);
      case "syncing": return this.syncing(row);
      case "finishing": return this.finishing(row);
    }
  }

  // ------------------------------------------------------------------------------------------------------------- the crew

  /** The producer: what it is, whether it fits, and the working copy of its sound. */
  private async reading(row: DubRow): Promise<void> {
    const got = await this.d.source(row.owner_id, row.media_id);
    if (!got) throw new DubError("That video or recording is gone.");
    this.bytes.set(row.id, got.data);
    const p = await this.d.sound.source(got.data, got.ext);
    const video = got.kind === "video" && p.width > 0;
    if (!p.hasAudio) throw new DubError("There is no sound in it to dub.");
    const max = video ? MAX_VIDEO_SECONDS : MAX_AUDIO_SECONDS;
    if (p.seconds > max) throw new DubError(`I can dub up to ${max / 60} minutes of ${video ? "video" : "sound"} at a time; this one is ${Math.ceil(p.seconds / 60)}.`);
    if (p.seconds < 1) throw new DubError("That's too short to dub.");
    const usd = estimateUsd({ seconds: p.seconds, video, lipSync: false, prices: await this.prices() });
    if (Math.ceil(usd * this.d.fx * 100) > this.d.maxPaise) throw new DubError("Dubbing this would cost more than one dub is allowed to. Try a shorter part of it.", 402);
    const mix = await this.d.sound.soundOf(got.data, got.ext);
    row.lip_sync = row.lip_sync && video;
    row.plan = {
      source: { seconds: p.seconds, video, width: p.width, height: p.height, hasAudio: true, ext: got.ext },
      stems: { mix: await this.keep(row, "mix", mix, "audio/mpeg"), mode: "carve" },
      speakers: [], lines: [], shots: [], usd: {}, notes: [],
    };
  }

  /** The sound engineer: the voices lifted out of the original, leaving the bed to dub over. */
  private async separating(row: DubRow): Promise<void> {
    const plan = row.plan!;
    const models = this.d.models().separate;
    if (models.length === 0 || plan.source.seconds > SEPARATE_MAX_SECONDS) {
      plan.notes.push("The original voices sit quietly under the new ones: they could not be lifted out of the sound.");
      return;
    }
    const mix = await this.file(plan.stems!.mix);
    const prices = await this.prices();
    for (const model of models) {
      try {
        const s = await this.d.speech.separate(model, { audio: mix, seconds: plan.source.seconds, perSecond: prices.separatePerSecond });
        await this.spend(row, "separating", s.usd);
        const match = await this.matchBed(row, s.voice, s.others).catch(() => null);
        if (match && match.corr < BED_CORR_MIN) {
          plan.notes.push("The original voices sit quietly under the new ones: the music and effects could not be lifted out cleanly enough.");
          return;
        }
        plan.stems = {
          mix: plan.stems!.mix,
          voice: await this.keep(row, "voices", s.voice, "audio/mpeg"),
          bed: await Promise.all(s.others.map((b, i) => this.keep(row, `bed-${i}`, b, "audio/mpeg"))),
          mode: "stems",
          ...(match ? { match } : {}),
        };
        return;
      } catch (err) {
        if (err instanceof MediaError && err.code === "no_credit") throw err;
        this.d.log?.(`[dub] separation refused by a model: ${(err as MediaError)?.code ?? "error"}`);
      }
    }
    plan.notes.push("The original voices sit quietly under the new ones: they could not be lifted out of the sound.");
  }

  /**
   * How the separated music and effects line up with the original where nobody is speaking (where the original IS the bed): the lag that
   * lines them up, the level that matches them, and how alike they are. What lets the bed take over from the original under a line
   * without a jump in time or level.
   */
  private async matchBed(row: DubRow, voice: Buffer, others: readonly Buffer[]): Promise<{ lag: number; gain: number; corr: number }> {
    const plan = row.plan!;
    const rate = 16_000;
    const [orig, v, ...beds] = await Promise.all([
      this.d.sound.pcm(await this.source(row), plan.source.ext, rate), this.d.sound.pcm(voice, "mp3", rate), ...others.map((b) => this.d.sound.pcm(b, "mp3", rate)),
    ]);
    const bed = new Float32Array(orig.length);
    for (const b of beds) for (let i = 0; i < Math.min(b.length, bed.length); i++) bed[i] += b[i]!;
    const hz = 500;
    const [eo, eb] = [envelope(orig, rate, hz), envelope(bed, rate, hz)];
    const use = new Uint8Array(eo.length).fill(1);
    for (const sp of activeSpans(v, rate)) for (let i = Math.max(0, Math.floor((sp.from - 0.2) * hz)); i < Math.min(use.length, Math.ceil((sp.to + 0.2) * hz)); i++) use[i] = 0;
    if (use.reduce((n, x) => n + x, 0) < hz) return { lag: 0, gain: 0, corr: 1 };
    const { lag, corr } = lagOf(eo, eb, Math.round(0.15 * hz), use);
    const gain = Math.max(-6, Math.min(6, gainOf(eo, eb, lag, use)));
    return { lag: Math.round((lag / hz) * 1000) / 1000, gain, corr };
  }

  /** The dubbing director: every original line listened to, for how it was performed. */
  private async listening(row: DubRow): Promise<void> {
    const plan = row.plan!;
    if (plan.lines.length === 0) return;
    const voices = await this.file(plan.stems!.voice ?? plan.stems!.mix);
    const clips = await this.d.sound.pieces(voices, plan.lines.map((l) => ({ from: Math.max(0, l.start - 0.1), to: l.end + 0.15 }))).catch(() => []);
    if (clips.length !== plan.lines.length) return;
    const r = await listen(this.think(row), plan.lines.map((line, i) => ({ line, audio: clips[i]! })));
    await this.spend(row, "listening", r.usd);
    for (const l of plan.lines) { const f = r.feel.get(l.n); if (f) l.feel = f; }
  }

  /** The transcriber: who said what, and when, from the voices alone when we have them. */
  private async transcribing(row: DubRow): Promise<void> {
    const plan = row.plan!;
    const ears = await this.d.sound.forEars(await this.file(plan.stems!.voice ?? plan.stems!.mix));
    const models = this.d.models().stt;
    let heard: Heard | null = null;
    let last: unknown = null;
    for (const diarize of [true, false]) {
      for (const model of models) {
        try { heard = await this.d.speech.transcribe(model, { audio: ears, format: "mp3", diarize }); break; } catch (err) {
          last = err;
          if (err instanceof MediaError && err.code === "no_credit") throw err;
        }
      }
      if (heard) break;
    }
    if (!heard) throw last ?? new DubError("I couldn't hear the words in it.");
    await this.spend(row, "transcribing", heard.usd);
    const t = readTranscript(heard.raw);
    if (t.words.length === 0) throw new DubError("I couldn't hear anyone speaking in it.");
    plan.source.language = languageCode(t.language);
    if (plan.source.language === row.language) throw new DubError(`It's already in ${LANGUAGES[row.language]!.name}.`);
    const lines = toLines(t.words).slice(0, MAX_LINES);
    plan.lines = lines;
    plan.events = t.events.slice(0, 200);
    plan.speakers = speakersOf(lines);
  }

  /** The spotter (video): the shots, and which show a mouth speaking. */
  private async spotting(row: DubRow): Promise<void> {
    const plan = row.plan!;
    if (!plan.source.video) return;
    const video = await this.source(row);
    const shots = shotsFrom(await this.d.sound.cuts(video).catch(() => []), plan.source.seconds);
    const spoken = shots.map((s) => ({ s, ls: plan.lines.filter((l) => Math.min(l.end, s.end) - Math.max(l.start, s.start) > 0.25) })).filter((x) => x.ls.length > 0);
    const times = spoken.map(({ s, ls }) => {
      const a = Math.max(s.start, ls[0]!.start);
      const b = Math.min(s.end, ls[ls.length - 1]!.end);
      return (a + b) / 2;
    });
    const frames = await this.d.sound.stills(video, times);
    const asked = spoken.map(({ s, ls }, i) => ({ shot: s, frame: frames[i] ?? Buffer.alloc(0), said: ls.map((l) => l.text).join(" ") }));
    const r = await spot(this.think(row), asked);
    for (const s of shots) s.on = r.on.has(s.n);
    plan.shots = shots;
    assignShots(plan.lines, shots);
  }

  /** The dialogue adapter: every line in the new language, for its time and its mouth. */
  private async adapting(row: DubRow): Promise<void> {
    const plan = row.plan!;
    const r = await adapt(this.think(row), { lines: plan.lines, speakers: plan.speakers, from: plan.source.language ?? "", to: row.language, total: plan.source.seconds });
    for (const a of r.lines) {
      const l = plan.lines.find((x) => x.n === a.n);
      if (l) { l.dub = a.text; l.direction = a.direction; }
    }
  }

  /** The casting director: a clip of each person's own voice to clone the actor's voice from. */
  private async casting(row: DubRow): Promise<void> {
    const plan = row.plan!;
    const voices = await this.file(plan.stems!.voice ?? plan.stems!.mix);
    for (const s of plan.speakers) {
      if (s.sample) continue;
      const pick = samplesFor(s.id, plan.lines);
      if (pick.spans.length === 0 || pick.seconds < 0.8) continue;
      const clip = await this.d.sound.spans(voices, pick.spans);
      s.sample = { key: await this.keep(row, `voice-${s.id}`, clip, "audio/mpeg"), text: pick.text, seconds: pick.seconds };
    }
  }

  /** The voice actors, the sync editor and the dubbing director. */
  private async recording(row: DubRow): Promise<void> {
    const plan = row.plan!;
    plan.tightened ??= [];
    plan.retaken ??= [];
    const total = plan.source.seconds;
    const samples = new Map<string, { audio: Buffer; text: string }>();
    for (const s of plan.speakers) if (s.sample) samples.set(s.id, { audio: await this.file(s.sample.key), text: s.sample.text });
    this.refs.set(row.id, { voices: await this.file(plan.stems!.voice ?? plan.stems!.mix), cut: new Map() });

    // Every line without a take, then any that ran long, shortened once by the adapter and recorded again.
    let over = await this.recordAll(row, plan.lines.filter((l) => !l.take && l.dub), samples, false);
    if (over.size > 0) {
      const fresh = new Map([...over].filter(([n]) => !plan.tightened!.includes(n)));
      if (fresh.size > 0) {
        const r = await adapt(this.think(row), { lines: plan.lines, speakers: plan.speakers, from: plan.source.language ?? "", to: row.language, total, only: new Set(fresh.keys()), over: fresh });
        for (const a of r.lines) { const l = plan.lines.find((x) => x.n === a.n); if (l) { l.dub = a.text; l.direction = a.direction || l.direction; } }
        plan.tightened.push(...fresh.keys());
        await this.save(row);
        over = await this.recordAll(row, plan.lines.filter((l) => fresh.has(l.n)), samples, true);
      }
    }

    // Each take at its line's own level, in its speaker's recorded colour; then the dubbing director hears the whole voice track back,
    // and a line said wrong is recorded once more.
    await this.shapeTakes(row);
    let voice = await this.layDown(row);
    const wrong = await this.hearBack(row, voice);
    const again = wrong.filter((n) => !plan.retaken!.includes(n));
    if (again.length > 0) {
      plan.retaken.push(...again);
      await this.recordAll(row, plan.lines.filter((l) => again.includes(l.n)), samples, true);
      await this.shapeTakes(row);
      voice = await this.layDown(row);
    }
    plan.voiceTrack = await this.keep(row, "voice-track", voice, "audio/mpeg");
    const missing = plan.lines.filter((l) => l.dub && !l.take).length;
    if (missing > 0) plan.notes.push(`${missing} line${missing === 1 ? "" : "s"} could not be recorded and ${missing === 1 ? "is" : "are"} left out.`);
  }

  /** Records lines, a few at a time; returns the lines too long to fit even sped up, with how many seconds too long. */
  private async recordAll(row: DubRow, lines: readonly Line[], samples: Map<string, { audio: Buffer; text: string }>, last: boolean): Promise<Map<number, number>> {
    const over = new Map<number, number>();
    const queue = [...lines];
    const work = async (): Promise<void> => {
      for (let l = queue.shift(); l; l = queue.shift()) {
        const r = await this.recordOne(row, l, samples.get(l.speaker) ?? null, last);
        if (r !== null) over.set(l.n, r);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, work));
    await this.save(row);
    return over;
  }

  /**
   * The reference a line is cloned from: the person saying this line, and their lines around it (script.ts referenceFor), cut from the
   * voices; their casting sample when that is too little. Cut once per run.
   */
  private async referenceOf(row: DubRow, line: Line, fallback: { audio: Buffer; text: string } | null): Promise<{ audio: Buffer; text: string; spans?: { from: number; to: number }[] } | null> {
    const kept = this.refs.get(row.id);
    const pick = referenceFor(line, row.plan!.lines);
    if (!kept || pick.seconds < REF_FLOOR || pick.spans.length === 0) return fallback;
    const k = JSON.stringify(pick.spans);
    let audio = kept.cut.get(k);
    if (!audio) {
      audio = await this.d.sound.spans(kept.voices, pick.spans).catch(() => undefined);
      if (!audio) return fallback;
      if (kept.cut.size < 400) kept.cut.set(k, audio);
    }
    return { audio, text: pick.text, spans: pick.spans };
  }

  /** The line said by the first voice model that will, at `speed`. */
  private async say(row: DubRow, line: Line, ref: { audio: Buffer; text: string } | null, speed: number | undefined, perChar: number): Promise<Said | null> {
    for (const model of this.d.models().voice) {
      try {
        const said = await this.d.speech.speak(model, { text: line.dub!, ref, direction: directionOf(line), ...(speed ? { speed } : {}), perChar });
        await this.spend(row, "recording", said.usd);
        return said;
      } catch (err) {
        if (err instanceof MediaError && err.code === "no_credit") throw err;
      }
    }
    return null;
  }

  /**
   * One take of one line: performed in the person's voice as they said it, trimmed, fitted. When it runs long it is asked for again,
   * spoken faster (a person talking faster sounds like a person; a recording sped up does not), and only what is left is sped up. Null
   * when it fits; else how many seconds too long (and it is still kept when `last`).
   */
  private async recordOne(row: DubRow, line: Line, sample: { audio: Buffer; text: string } | null, last: boolean): Promise<number | null> {
    const plan = row.plan!;
    const prices = await this.prices();
    const ref = await this.referenceOf(row, line, sample);
    let said = await this.say(row, line, ref, undefined, prices.ttsPerChar);
    if (!said) return null;
    let raw = await this.d.sound.tidy(said.bytes, 1);
    const i = plan.lines.indexOf(line);
    const slot = { slot: Math.max(0.4, line.end - line.start), room: roomOf(plan.lines, i, plan.source.seconds), on: line.on };
    let speed: number | undefined;
    const needed = raw.seconds / targetOf(slot);
    if (needed > RESPEAK_OVER) {
      const want = Math.min(1.3, Math.round(needed * 100) / 100);
      const again = await this.say(row, line, ref, want, prices.ttsPerChar);
      if (again) {
        const t = await this.d.sound.tidy(again.bytes, 1);
        if (t.seconds < raw.seconds * 0.97) { said = again; raw = t; speed = want; }
      }
    }
    const f = fit(raw.seconds, slot);
    if (!f.fits && !last) return f.over;
    const take = f.tempo === 1 ? raw : await this.d.sound.tidy(said.bytes, f.tempo);
    line.take = {
      key: await this.keep(row, `take-${line.n}`, take.bytes, "audio/mpeg"),
      seconds: Math.round(take.seconds * 1000) / 1000, tempo: f.tempo, at: placeOf(line), tries: (line.take?.tries ?? 0) + 1,
      ...(ref && "spans" in ref && ref.spans ? { ref: ref.spans } : {}),
      ...(speed ? { speed } : {}),
    };
    return f.fits ? null : f.over;
  }

  /**
   * Each take put back where the original line sat: at its loudness (counted over the speech only), and, with separated voices, in the
   * colour the person was recorded with (signal.ts eqMatch: their microphone and room), worked out once per person from all their takes.
   */
  private async shapeTakes(row: DubRow): Promise<void> {
    const plan = row.plan!;
    const todo = plan.lines.filter((l) => l.take && l.take.gain === undefined);
    if (todo.length === 0) return;
    const separated = plan.stems?.mode === "stems" && !!plan.stems.voice;
    const voice = await this.d.sound.pcm(await this.file(plan.stems!.voice ?? plan.stems!.mix), "mp3", MEASURE_RATE).catch(() => null);
    if (!voice) { for (const l of todo) l.take!.gain = 0; return; }
    const takes = new Map<number, Float32Array>();
    for (const l of plan.lines.filter((x) => x.take)) {
      const t = await this.d.sound.pcm(await this.file(l.take!.key), "mp3", MEASURE_RATE).catch(() => null);
      if (t) takes.set(l.n, t);
    }
    if (separated) {
      for (const s of plan.speakers) {
        if (s.eq) continue;
        const mine = plan.lines.filter((l) => l.speaker === s.id);
        const target = bandsOf(voice, MEASURE_RATE, mine.map((l) => ({ from: l.start, to: l.end })));
        const pcms = mine.map((l) => takes.get(l.n)).filter((x): x is Float32Array => !!x);
        const joined = new Float32Array(Math.min(MEASURE_RATE * 40, pcms.reduce((n, x) => n + x.length, 0)));
        let at = 0;
        for (const x of pcms) { if (at >= joined.length) break; joined.set(x.subarray(0, joined.length - at), at); at += x.length; }
        const have = joined.length ? bandsOf(joined, MEASURE_RATE) : null;
        if (target && have) s.eq = eqMatch(target, have);
      }
    }
    for (const l of todo) {
      const t = takes.get(l.n);
      const want = activeRmsDb(voice, MEASURE_RATE, l.start, l.end);
      const has = t ? activeRmsDb(t, MEASURE_RATE) : null;
      l.take!.gain = want !== null && has !== null ? Math.round(Math.max(-18, Math.min(12, want - has)) * 10) / 10 : 0;
    }
  }

  private async layDown(row: DubRow): Promise<Buffer> {
    const plan = row.plan!;
    const placed: { bytes: Buffer; at: number }[] = [];
    const eq = new Map(plan.speakers.map((s) => [s.id, s.eq ? eqFilter(s.eq) : ""]));
    for (const l of plan.lines) {
      if (!l.take) continue;
      const raw = await this.file(l.take.key);
      placed.push({ bytes: await this.d.sound.shape(raw, l.take.gain ?? 0, eq.get(l.speaker) ?? ""), at: l.take.at });
    }
    return this.d.sound.track(placed, plan.source.seconds);
  }

  /** The voice track transcribed and each line compared with what it was meant to say; the lines said wrong. */
  private async hearBack(row: DubRow, voice: Buffer): Promise<number[]> {
    const plan = row.plan!;
    const model = this.d.models().stt[0];
    if (!model) return [];
    const lang = row.language === "hinglish" ? "hi" : row.language;
    const heard = await this.d.speech.transcribe(model, { audio: await this.d.sound.forEars(voice), format: "mp3", diarize: false, ...(lang.length === 2 ? { language: lang } : {}) }).catch((err) => {
      if (err instanceof MediaError && err.code === "no_credit") throw err;
      return null;
    });
    if (!heard) return [];
    await this.spend(row, "recording", heard.usd);
    const words = readTranscript(heard.raw).words;
    const wrong: number[] = [];
    for (const l of plan.lines) {
      if (!l.take || !l.dub) continue;
      const got = heardFor(l.take, words);
      const v = compareSaid(l.dub, got);
      l.take.heard = got.slice(0, 600);
      l.take.ok = v.ok;
      if (!v.ok && (v.fault === "number" || v.fault === "missing" || v.fault === "empty")) wrong.push(l.n);
    }
    return wrong;
  }

  /**
   * The re-recording mixer. The original voices are replaced only where they are (script.ts speechSpans: the recorded lines, and any longer
   * stretch of voice nobody wrote down); everywhere else the original sound plays as it was, breaths and laughs included. A line that could
   * not be recorded keeps its original voice rather than going silent.
   */
  private async mixing(row: DubRow): Promise<void> {
    const plan = row.plan!;
    const voice = await this.file(plan.voiceTrack);
    const stems = plan.stems!;
    const separated = stems.mode === "stems" && !!stems.bed?.length;
    const active = separated && stems.voice ? activeSpans(await this.d.sound.pcm(await this.file(stems.voice), "mp3", 16_000), 16_000) : [];
    const recorded = plan.lines.filter((l) => l.take);
    plan.speech = speechSpans(recorded, separated ? active.filter((a) => !plan.lines.some((l) => !l.take && l.start < a.to && l.end > a.from)) : [], plan.events ?? []);
    const mixed = await this.d.sound.mixDown({
      voice, original: await this.source(row), originalExt: plan.source.ext, seconds: plan.source.seconds, speech: plan.speech,
      ...(separated ? { bed: await Promise.all(stems.bed!.map((k) => this.file(k))), ...(stems.match ? { match: stems.match } : {}) } : {}),
    });
    const srt = srtOf(plan.lines);
    plan.out = {
      audio: await this.keep(row, "dub", mixed.mp3, "audio/mpeg"),
      master: await this.keep(row, "dub-master", mixed.master, "audio/flac"),
      ...(srt ? { srt: await this.keep(row, "dub", Buffer.from(srt, "utf8"), "application/x-subrip") } : {}),
      voice: plan.voiceTrack,
    };
  }

  /** The lip-sync artist: each ON shot re-synced to its new voice, kept only when it is still the same picture. */
  private async syncing(row: DubRow): Promise<void> {
    const plan = row.plan!;
    if (!plan.source.video || !row.lip_sync) return;
    const models = this.d.models().lipsync;
    if (models.length === 0) { plan.notes.push("Lip-sync is not set up here, so the mouths keep their original movement."); return; }
    const prices = await this.prices();
    const spans = new Map<number, { from: number; to: number }>();
    for (const s of plan.shots) {
      if (!s.on || s.sync?.state === "done" || s.sync?.state === "kept") continue;
      const span = syncSpan(s, plan.lines);
      if (span) spans.set(s.n, span);
    }
    if (spans.size === 0 && !plan.shots.some((s) => s.sync)) { plan.notes.push("Nobody is seen speaking clearly enough to lip-sync, so the picture is unchanged."); return; }

    // What the limit leaves, spent on the shots with the most seen speech first.
    let left = this.d.maxPaise - row.paise;
    const order = [...spans.entries()].sort((a, b) => (b[1].to - b[1].from) - (a[1].to - a[1].from));
    const video = await this.source(row);
    const voice = await this.file(plan.voiceTrack);
    let over = 0;
    for (const [n, span] of order) {
      const shot = plan.shots.find((s) => s.n === n)!;
      if (shot.sync && shot.sync.state !== "waiting") continue;
      const cost = Math.ceil((span.to - span.from) * prices.syncPerSecond * this.d.fx * 100);
      if (cost > left) { over += 1; shot.sync = { state: "kept", why: "over this dub's spending limit" }; continue; }
      left -= cost;
      await this.startSync(row, shot, span, video, voice, models[0]!);
    }
    if (over > 0) plan.notes.push(`${over} shot${over === 1 ? " keeps its" : "s keep their"} original mouth movement: lip-syncing ${over === 1 ? "it" : "them"} would go past this dub's spending limit.`);
    await this.save(row);

    // Polled together until each is done, refused or too slow.
    while (plan.shots.some((s) => s.sync?.state === "running" || s.sync?.state === "waiting")) {
      for (const shot of plan.shots) {
        const sy = shot.sync;
        if (!sy) continue;
        if (sy.state === "waiting") {
          const span = spans.get(shot.n) ?? syncSpan(shot, plan.lines);
          if (!span) { sy.state = "kept"; continue; }
          await this.startSync(row, shot, span, video, voice, sy.model ?? models[0]!);
          continue;
        }
        if (sy.state !== "running" || !sy.job) continue;
        const st = await this.d.video.status(sy.job).catch((err) => (retryable(err) ? ({ status: "running" } as VideoState) : ({ status: "failed", error: "lost" } as VideoState)));
        if (st.status === "running") {
          if (this.now() - (sy.startedMs ?? this.now()) > SYNC_GIVE_UP_MS) { sy.state = "kept"; sy.why = "the lip-sync took too long"; }
          continue;
        }
        if (st.status === "failed") {
          const next = models[models.indexOf(sy.model ?? "") + 1];
          if (next) { shot.sync = { state: "waiting", model: next }; } else { sy.state = "kept"; sy.why = "the lip-sync model could not do this shot"; }
          continue;
        }
        await this.takeSync(row, shot, st, video, prices);
      }
      await this.save(row);
      if (plan.shots.some((s) => s.sync?.state === "running" || s.sync?.state === "waiting")) await this.wait(SYNC_POLL_MS);
    }
    const kept = plan.shots.filter((s) => s.sync?.state === "kept" && s.sync.why && s.sync.why !== "over this dub's spending limit");
    if (kept.length > 0) plan.notes.push(`${kept.length} shot${kept.length === 1 ? " keeps its" : "s keep their"} original picture: ${kept[0]!.sync!.why}.`);
  }

  private async startSync(row: DubRow, shot: Shot, span: { from: number; to: number }, video: Buffer, voice: Buffer, model: string): Promise<void> {
    const clip = await this.d.sound.clipOf(video, span.from, span.to);
    const said = await this.d.sound.spans(voice, [span], { gap: 0 });
    const clipKey = await this.keep(row, `shot-${shot.n}`, clip, "video/mp4");
    const voiceKey = await this.keep(row, `shot-${shot.n}-voice`, said, "audio/mpeg");
    try {
      const job = await this.d.video.start({
        model, prompt: "", seconds: 0, res: "1080p", aspect: "", first: "", audio: false,
        source: { url: this.d.files.link(clipKey) }, voice: this.d.files.link(voiceKey),
      });
      shot.sync = { state: "running", model, job, startedMs: this.now(), span };
    } catch (err) {
      if (err instanceof MediaError && err.code === "no_credit") throw err;
      const models = this.d.models().lipsync;
      const next = models[models.indexOf(model) + 1];
      shot.sync = next ? { state: "waiting", model: next } : { state: "kept", why: "the lip-sync model could not do this shot" };
    }
  }

  private async takeSync(row: DubRow, shot: Shot, st: Extract<VideoState, { status: "done" }>, video: Buffer, prices: DubPrices): Promise<void> {
    const sy = shot.sync!;
    const span = sy.span ?? syncSpan(shot, row.plan!.lines) ?? { from: shot.start, to: shot.end };
    const usd = st.usd ?? (span.to - span.from) * prices.syncPerSecond;
    await this.spend(row, "syncing", usd);
    sy.usd = usd;
    let bytes: Buffer;
    try { bytes = await this.d.video.fetch(st.url); } catch { sy.state = "kept"; sy.why = "the synced shot could not be fetched"; return; }
    const original = await this.file(this.d.files.key(row.owner_id, row.id, `shot-${shot.n}`, "video/mp4")).catch(() => null) ?? await this.d.sound.clipOf(video, span.from, span.to);
    const [p, read] = await Promise.all([this.d.sound.source(bytes, "mp4").catch(() => null), this.d.sound.analyse(original, bytes).catch(() => null)]);
    if (!p || Math.abs(p.seconds - (span.to - span.from)) > SYNC_SLACK) { sy.state = "kept"; sy.why = "the synced shot came back the wrong length"; return; }
    if (!read) { sy.state = "kept"; sy.why = "the lip-sync came back reframed"; return; }
    sy.offset = read.offset;
    sy.outside = read.outside;
    const verdict = syncVerdict(read);
    if (!verdict.ok) { sy.state = "kept"; sy.why = verdict.why; return; }
    sy.box = read.box!;
    sy.key = await this.keep(row, `shot-${shot.n}-synced`, bytes, "video/mp4");
    sy.state = "done";
  }

  /**
   * The finished file. The original picture, copied as it is when no mouth was re-synced; otherwise its own frames with each mouth box laid
   * over its shot (sound.ts finish). Then checked against the original: the same length, and as alike as only a few mouths can make it
   * differ. If it is not, the mouths are left out and the person is told: the clip itself is never given back changed.
   */
  private async finishing(row: DubRow): Promise<void> {
    const plan = row.plan!;
    if (!plan.source.video) return;
    const audio = await this.file(plan.out?.master ?? plan.out?.audio);
    const srt = plan.out?.srt ? (await this.file(plan.out.srt)).toString("utf8") : null;
    const video = await this.source(row);
    const synced = plan.shots.filter((s) => s.sync?.state === "done" && s.sync.key && s.sync.box);
    const mouths: { from: number; to: number; bytes: Buffer; offset: number; box: { x: number; y: number; w: number; h: number } }[] = [];
    for (const s of synced) {
      const span = s.sync!.span ?? syncSpan(s, plan.lines) ?? { from: s.start, to: s.end };
      mouths.push({ ...span, bytes: await this.file(s.sync!.key), offset: s.sync!.offset ?? 0, box: s.sync!.box! });
    }
    let out = await this.d.sound.finish(video, audio, { srt, language: row.language, mouths });
    if (mouths.length > 0) {
      const [a, b, like] = await Promise.all([this.d.sound.source(video, plan.source.ext), this.d.sound.source(out, "mp4"), this.d.sound.likeness(video, out)]);
      if (Math.abs(a.seconds - b.seconds) > 0.1 || like === null || like < VERIFY_MIN) {
        this.d.log?.(`[dub] finished picture differed from the original (likeness ${like ?? "none"}): mouths left out`);
        for (const s of synced) { s.sync!.state = "kept"; s.sync!.why = "putting the new mouth in changed more of the picture than the mouth"; }
        plan.notes.push("The lip-sync was left out: putting it in would have changed more of the picture than the mouths.");
        out = await this.d.sound.finish(video, audio, { srt, language: row.language, mouths: [] });
      }
    }
    plan.out = { ...plan.out!, video: await this.keep(row, "dubbed", out, "video/mp4") };
  }
}

/** Every file a dub keeps, for its delete. */
export function keysOf(plan: DubPlan | null): string[] {
  if (!plan) return [];
  const out = new Set<string>();
  const add = (k: string | undefined) => { if (k) out.add(k); };
  add(plan.stems?.mix); add(plan.stems?.voice); for (const k of plan.stems?.bed ?? []) add(k);
  for (const s of plan.speakers) add(s.sample?.key);
  for (const l of plan.lines) add(l.take?.key);
  for (const s of plan.shots) add(s.sync?.key);
  add(plan.voiceTrack); add(plan.out?.audio); add(plan.out?.master); add(plan.out?.srt); add(plan.out?.video);
  return [...out];
}

/** The shots' clips and voices are kept under predictable names too; the delete also takes those. */
export function shotKeys(plan: DubPlan | null, key: (name: string, type: string) => string): string[] {
  if (!plan) return [];
  return plan.shots.filter((s) => s.sync).flatMap((s) => [key(`shot-${s.n}`, "video/mp4"), key(`shot-${s.n}-voice`, "audio/mpeg")]);
}

export type { DubRow, DubPlan, Line, Shot, Speaker };
