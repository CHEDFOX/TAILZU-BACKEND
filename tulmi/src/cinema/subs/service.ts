/**
 * THE SUBTITLE DESK, RUN (docs/subtitles.md). One person's recording or video, from the upload to subtitles in the language they want,
 * timed to the words:
 *
 *   reading       what the upload is, how long, whether it fits; the working copy of its sound for the recogniser
 *   transcribing  every word with the moment it starts and ends, and who says it (DUB_STT_MODELS, the dubbing studio's recogniser; a
 *                 long recording heard in parts cut where nobody speaks), with the names the person gave as hints; into cues by the
 *                 subtitler's rules (cues.ts cuesOf), each edge moved onto the voice where the sound shows it (snapToVoice)
 *   proofreading  the transcript read as a whole and what was misheard put right (sub_proof), corrections only, never a rewrite
 *   timing        each cue re-broken into lines, given the time it needs to be read, never over the next, frame-accurate (timeCues)
 *   translating   when another language is wanted: each cue into it, condensed to what can be read in its time (sub_translate), keeping
 *                 the original's timing exactly, so a translation is as in sync as the original
 *   finishing     the files: SubRip and WebVTT (and the original language's, when translated); for a video, the video with the subtitles
 *                 as tracks (picture and sound copied untouched) and, when asked, with them drawn into the picture
 *
 * NO MODEL TOUCHES A TIME. Every time comes from the recogniser's word times and the sound itself; the models only touch words.
 *
 * Every step saves the row before the next one starts, so a server that restarts carries on from where it was (`recover`). Every call
 * out runs AS THE PERSON (privacy/aiGate asPerson): their AI consent is asked, and what it cost is charged to them as it is spent.
 */
import { randomUUID } from "node:crypto";
import type { Table } from "../../botsBots/rows.js";
import type { Think } from "../plan.js";
import { MediaError } from "../openrouter.js";
import type { Probe } from "../ffmpeg.js";
import type { Heard } from "../dub/audio.js";
import { readTranscript } from "../dub/script.js";
import { activeSpans, envelope } from "../dub/signal.js";
import { languageCode, LANGUAGES, type Word } from "../dub/types.js";
import { proofread, translate } from "./ask.js";
import { assOf, cuesOf, isCjk, lineFor, readingRate, READ_CPS, READ_CPS_CJK, snapToVoice, srtOf, timeCues, vttOf, wrap, type Cue } from "./cues.js";
import type { Track } from "./render.js";
import { SUB_STEPS, type SubCue, type SubPlan, type SubRow, type SubStep } from "./types.js";

/** The longest upload subtitled: a video, and a recording. */
export const MAX_VIDEO_SECONDS = 30 * 60;
export const MAX_AUDIO_SECONDS = 60 * 60;
/** The longest stretch sent to the recogniser in one call; a longer recording is heard in parts. */
export const HEAR_PART_SECONDS = 600;
/** Where a part may be cut: within this many seconds before its end, at the quietest moment. */
const CUT_WINDOW = 45;
export const MAX_CUES = 2000;
export const LIST_MAX = 20;
const STEP_TRIES = 3;
const MEASURE_RATE = 16_000;

export class SubError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export interface SubFiles {
  put(key: string, data: Buffer, type: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  drop(key: string): Promise<void>;
  key(ownerId: string, jobId: string, name: string, type: string): string;
}

export interface SubSound {
  source(bytes: Buffer, ext: string): Promise<Probe>;
  soundOf(bytes: Buffer, ext: string): Promise<Buffer>;
  forEars(mp3: Buffer): Promise<Buffer>;
  pcm(bytes: Buffer, ext: string, rate?: number): Promise<Float32Array>;
  pieces(mp3: Buffer, list: readonly { from: number; to: number }[]): Promise<Buffer[]>;
  picture(bytes: Buffer, ext: string): Promise<{ width: number; height: number; fps: number }>;
  withTracks(video: Buffer, ext: string, tracks: readonly Track[]): Promise<{ bytes: Buffer; ext: "mp4" | "mkv" }>;
  burnIn(video: Buffer, ext: string, ass: string): Promise<Buffer>;
}

export interface SubDeps {
  table: Table<SubRow>;
  /** The upload's bytes, name and kind, if it is this person's and a sound or a video. */
  source(ownerId: string, mediaId: string): Promise<{ data: Buffer; name: string; ext: string; kind: "audio" | "video" } | null>;
  files: SubFiles;
  transcribe(model: string, o: { audio: Buffer; format: "mp3" | "wav"; diarize: boolean; language?: string; keyterms?: string[] }): Promise<Heard>;
  sound: SubSound;
  think(ownerId: string): Think;
  /** The recognisers, tried in order. */
  models(): string[];
  /** What the recogniser costs a second of sound, in dollars. */
  sttPerSecond?(): Promise<number>;
  charge(ownerId: string, usd: number): Promise<void>;
  allowed(ownerId: string): Promise<boolean>;
  allowance?(ownerId: string): Promise<string | null>;
  /** The most one job may spend, in paise. */
  maxPaise: number;
  fx: number;
  publish(ownerId: string, row: SubRow): void;
  notify?(ownerId: string, msg: { title: string; body: string; jobId: string }): Promise<void>;
  asPerson<T>(ownerId: string, work: () => Promise<T>): Promise<T>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

const sorry = (err: unknown): string => {
  if (err instanceof SubError) return err.message;
  if (err instanceof MediaError && err.code === "no_credit") return "The subtitle service is out of credit right now. Try again later.";
  const m = (err as { message?: unknown; name?: unknown } | null)?.message;
  if ((err as { name?: unknown } | null)?.name === "CutError" && typeof m === "string") return m.slice(0, 280);
  return "Something went wrong while subtitling it. Try again in a moment.";
};
const retryable = (err: unknown): boolean => err instanceof MediaError && (err.code === "busy" || err.code === "upstream");
const nameOf = (code: string): string => LANGUAGES[code]?.name ?? code;
/** What the recogniser is told the language is: Hinglish is heard as Hindi. */
const hearAs = (code: string): string | undefined => (code === "hinglish" ? "hi" : code || undefined);

/** Where to cut a long recording into parts the recogniser takes in one call: the quietest moment near each part's end. */
export function partsOf(env: Float32Array, hz: number, total: number, part = HEAR_PART_SECONDS): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let from = 0;
  while (total - from > part) {
    const a = Math.floor((from + part - CUT_WINDOW) * hz);
    const b = Math.min(env.length, Math.floor((from + part) * hz));
    const w = Math.max(1, Math.round(0.3 * hz));
    let best = b - 1;
    let low = Infinity;
    for (let i = a; i + w <= b; i++) {
      let s = 0;
      for (let k = i; k < i + w; k++) s += env[k]!;
      if (s < low) { low = s; best = i + Math.floor(w / 2); }
    }
    const to = Math.max(from + 1, best / hz);
    out.push({ from, to });
    from = to;
  }
  out.push({ from, to: total });
  return out;
}

export class SubtitleService {
  private readonly now: () => number;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly running = new Set<string>();
  private readonly bytes = new Map<string, Buffer>();

  constructor(private readonly d: SubDeps) {
    this.now = d.now ?? Date.now;
    this.wait = d.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  // ------------------------------------------------------------------------------------------------------------- the doors

  async start(ownerId: string, o: { media: string; language?: string; spoken?: string; burn?: boolean; terms?: readonly string[] }): Promise<SubRow> {
    if (!(await this.d.allowed(ownerId))) throw new SubError("You've turned AI off, so I can't subtitle for you.", 403);
    const language = o.language ?? "";
    if (language && !LANGUAGES[language]) throw new SubError("I can't write subtitles in that language yet.");
    const spoken = o.spoken ?? "";
    if (spoken && !LANGUAGES[spoken]) throw new SubError("I don't know the language you said it's in.");
    if (!o.media) throw new SubError("Pick a video or a recording to subtitle.");
    const mine = await this.d.table.select({ owner_id: ownerId, state: "working" } as Partial<SubRow>);
    if (mine.length >= 2 || [...this.running].filter((k) => k.startsWith(`${ownerId}:`)).length >= 2) throw new SubError("Two at a time: wait for one to finish.", 429);
    const full = await this.d.allowance?.(ownerId);
    if (full) throw new SubError(full, 402);
    const src = await this.d.source(ownerId, o.media);
    if (!src) throw new SubError("That isn't a video or a recording of yours I can open.", 404);
    const terms = [...new Set((o.terms ?? []).map((t) => String(t).replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
    const row: SubRow = {
      id: randomUUID(), owner_id: ownerId, media_id: o.media, name: src.name.slice(0, 120), language, spoken, burn: o.burn !== false && src.kind === "video",
      state: "working", step: SUB_STEPS[0], plan: { source: { seconds: 0, video: false, width: 0, height: 0, fps: 0, ext: src.ext }, terms, cues: [], usd: {}, notes: [] },
      error: "", paise: 0, created_ms: this.now(), done_ms: 0,
    };
    await this.d.table.insert(row);
    this.bytes.set(row.id, src.data);
    this.d.publish(ownerId, row);
    void this.run(row.id, ownerId);
    return row;
  }

  async get(ownerId: string, id: string): Promise<SubRow | null> {
    return (await this.d.table.select({ id, owner_id: ownerId } as Partial<SubRow>))[0] ?? null;
  }

  async list(ownerId: string): Promise<SubRow[]> {
    return this.d.table.select({ owner_id: ownerId } as Partial<SubRow>, { order: "created_ms", desc: true, limit: LIST_MAX });
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const r = await this.get(ownerId, id);
    if (!r) throw new SubError("There are no such subtitles.", 404);
    if (r.state === "working") throw new SubError("Those subtitles are still being made.", 409);
    for (const k of subKeysOf(r.plan)) await this.d.files.drop(k).catch(() => undefined);
    await this.d.table.remove({ id, owner_id: ownerId } as Partial<SubRow>);
  }

  async forAccountDelete(ownerId: string): Promise<void> {
    for (const r of await this.d.table.select({ owner_id: ownerId } as Partial<SubRow>)) for (const k of subKeysOf(r.plan)) await this.d.files.drop(k).catch(() => undefined);
    await this.d.table.remove({ owner_id: ownerId } as Partial<SubRow>);
  }

  /** Jobs that were working when the server stopped carry on from the step they were on. */
  async recover(limit = 20): Promise<number> {
    const rows = await this.d.table.select({ state: "working" } as Partial<SubRow>, { order: "created_ms", limit });
    for (const r of rows) void this.run(r.id, r.owner_id);
    return rows.length;
  }

  // ------------------------------------------------------------------------------------------------------------- the run

  private async run(id: string, ownerId: string): Promise<void> {
    const k = `${ownerId}:${id}`;
    if (this.running.has(k)) return;
    this.running.add(k);
    try {
      await this.d.asPerson(ownerId, async () => {
        let row = await this.get(ownerId, id);
        while (row && row.state === "working") {
          const step = (SUB_STEPS as readonly string[]).includes(row.step) ? (row.step as SubStep) : "reading";
          let tries = 0;
          for (;;) {
            try {
              await this.stepOnce(row, step);
              break;
            } catch (err) {
              tries += 1;
              if (retryable(err) && tries < STEP_TRIES) { await this.wait(15_000 * tries); continue; }
              this.d.log?.(`[subs] ${step} failed: ${(err as Error)?.name ?? "error"}`);
              await this.fail(row, sorry(err));
              return;
            }
          }
          const next = SUB_STEPS[SUB_STEPS.indexOf(step) + 1];
          if (!next) { await this.finish(row); return; }
          row.step = next;
          await this.save(row);
        }
      });
    } finally {
      this.running.delete(k);
      this.bytes.delete(id);
    }
  }

  /** For tests: resolves once nothing is running. */
  async settled(): Promise<void> {
    while (this.running.size > 0) await new Promise((r) => setTimeout(r, 5));
  }

  private async save(row: SubRow): Promise<void> {
    await this.d.table.update({ id: row.id, owner_id: row.owner_id } as Partial<SubRow>, {
      state: row.state, step: row.step, plan: row.plan, error: row.error, paise: row.paise, done_ms: row.done_ms, burn: row.burn,
    } as Partial<SubRow>);
    this.d.publish(row.owner_id, row);
  }

  private async fail(row: SubRow, why: string): Promise<void> {
    row.state = "failed";
    row.error = why.slice(0, 300);
    row.done_ms = this.now();
    await this.save(row);
  }

  private async finish(row: SubRow): Promise<void> {
    row.state = "done";
    row.done_ms = this.now();
    await this.save(row);
    const lang = nameOf(row.language || row.plan?.source.language || "");
    await this.d.notify?.(row.owner_id, { title: "Your subtitles are ready", body: `${row.name || "Your video"}${lang ? `, in ${lang}` : ""}.`, jobId: row.id }).catch(() => undefined);
  }

  private async spend(row: SubRow, step: string, usd: number): Promise<void> {
    if (!(usd > 0)) return;
    const plan = row.plan!;
    plan.usd[step] = Math.round(((plan.usd[step] ?? 0) + usd) * 1e6) / 1e6;
    row.paise += Math.ceil(usd * this.d.fx * 100);
    await this.d.charge(row.owner_id, usd);
    if (row.paise > this.d.maxPaise) throw new SubError("This would cost more than one set of subtitles is allowed to. Try a shorter part of it.", 402);
  }

  private async source(row: SubRow): Promise<Buffer> {
    const have = this.bytes.get(row.id);
    if (have) return have;
    const got = await this.d.source(row.owner_id, row.media_id);
    if (!got) throw new SubError("The video or recording these were made from is gone.");
    this.bytes.set(row.id, got.data);
    return got.data;
  }

  private async file(key: string | undefined): Promise<Buffer> {
    const b = key ? await this.d.files.get(key) : null;
    if (!b) throw new SubError("A part of this went missing. Start it again.");
    return b;
  }

  private async keep(row: SubRow, name: string, data: Buffer, type: string): Promise<string> {
    const key = this.d.files.key(row.owner_id, row.id, name, type);
    await this.d.files.put(key, data, type);
    return key;
  }

  private stepOnce(row: SubRow, step: SubStep): Promise<void> {
    switch (step) {
      case "reading": return this.reading(row);
      case "transcribing": return this.transcribing(row);
      case "proofreading": return this.proofreading(row);
      case "timing": return this.timing(row);
      case "translating": return this.translating(row);
      case "finishing": return this.finishing(row);
    }
  }

  /** The language the subtitles are written in. */
  private target(row: SubRow): string {
    return row.language || row.plan!.source.language || "";
  }

  /** How long a line can be, for this language's text and the picture's shape. */
  private line(row: SubRow, text: string): number {
    const s = row.plan!.source;
    return lineFor({ cjk: isCjk(text), tall: s.video && s.height > s.width * 1.1 });
  }

  // ------------------------------------------------------------------------------------------------------------- the desk

  private async reading(row: SubRow): Promise<void> {
    const got = await this.d.source(row.owner_id, row.media_id);
    if (!got) throw new SubError("That video or recording is gone.");
    this.bytes.set(row.id, got.data);
    const p = await this.d.sound.source(got.data, got.ext);
    const video = got.kind === "video" && p.width > 0;
    if (!p.hasAudio) throw new SubError("There is no sound in it to subtitle.");
    const max = video ? MAX_VIDEO_SECONDS : MAX_AUDIO_SECONDS;
    if (p.seconds > max) throw new SubError(`I can subtitle up to ${max / 60} minutes of ${video ? "video" : "sound"} at a time; this one is ${Math.ceil(p.seconds / 60)}.`);
    if (p.seconds < 1) throw new SubError("That's too short to subtitle.");
    const perSecond = (await this.d.sttPerSecond?.().catch(() => null)) ?? 0.0000611;
    if (Math.ceil(p.seconds * perSecond * 1.3 * this.d.fx * 100) > this.d.maxPaise) throw new SubError("This would cost more than one set of subtitles is allowed to. Try a shorter part of it.", 402);
    const pic = video ? await this.d.sound.picture(got.data, got.ext).catch(() => null) : null;
    const ears = await this.d.sound.forEars(await this.d.sound.soundOf(got.data, got.ext));
    row.burn = row.burn && video;
    row.plan = {
      ...row.plan!,
      source: { seconds: p.seconds, video, width: pic?.width || p.width, height: pic?.height || p.height, fps: pic?.fps ?? 0, ext: got.ext },
      ears: await this.keep(row, "ears", ears, "audio/mpeg"),
      cues: [],
    };
  }

  /** Every word, when, and by whom; into cues by the subtitler's rules, each edge onto the voice. */
  private async transcribing(row: SubRow): Promise<void> {
    const plan = row.plan!;
    const ears = await this.file(plan.ears);
    const total = plan.source.seconds;
    const level = await this.d.sound.pcm(ears, "mp3", MEASURE_RATE).catch(() => null);
    const parts = total > HEAR_PART_SECONDS && level ? partsOf(envelope(level, MEASURE_RATE, 50), 50, total) : [{ from: 0, to: total }];
    const clips = parts.length > 1 ? await this.d.sound.pieces(ears, parts) : [ears];
    const words: Word[] = [];
    let language = "";
    for (const [i, part] of parts.entries()) {
      const heard = await this.hear(row, clips[i]!, language || row.spoken);
      const t = readTranscript(heard.raw);
      if (!language) language = languageCode(t.language);
      // A part's speakers are its own: the same label in two parts is not known to be the same person.
      for (const w of t.words) words.push({ ...w, start: w.start + part.from, end: w.end + part.from, speaker: `${i}:${w.speaker}` });
    }
    if (words.length === 0) throw new SubError("I couldn't hear anyone speaking in it.");
    plan.source.language = row.spoken || language;
    const sample = words.slice(0, 200).map((w) => w.text).join(" ");
    let cues: Cue[] = cuesOf(words, { line: this.line(row, sample), cps: isCjk(sample) ? READ_CPS_CJK : READ_CPS });
    if (level) cues = snapToVoice(cues, activeSpans(level, MEASURE_RATE));
    if (cues.length > MAX_CUES) {
      cues = cues.slice(0, MAX_CUES);
      plan.notes.push(`Only the first ${MAX_CUES} subtitles were made: it is very long.`);
    }
    plan.cues = cues;
  }

  /** One part heard: every recogniser in turn, with who speaks first, without when none can say. */
  private async hear(row: SubRow, audio: Buffer, language: string): Promise<Heard> {
    const models = this.d.models();
    let last: unknown = null;
    for (const diarize of [true, false]) {
      for (const model of models) {
        try {
          const heard = await this.d.transcribe(model, { audio, format: "mp3", diarize, ...(hearAs(language) ? { language: hearAs(language) } : {}), keyterms: row.plan!.terms });
          await this.spend(row, "transcribing", heard.usd);
          return heard;
        } catch (err) {
          last = err;
          if (err instanceof SubError) throw err;
          if (err instanceof MediaError && err.code === "no_credit") throw err;
        }
      }
    }
    throw last ?? new SubError("I couldn't hear the words in it.");
  }

  /** What the recogniser misheard, put right from the whole transcript: corrections only. */
  private async proofreading(row: SubRow): Promise<void> {
    const plan = row.plan!;
    if (plan.cues.length === 0) return;
    const r = await proofread(this.d.think(row.owner_id), { cues: plan.cues, language: plan.source.language ?? "", terms: plan.terms });
    await this.spend(row, "proofreading", r.usd);
    for (const c of plan.cues) {
      const fixed = r.fixed.get(c.n);
      if (fixed) { c.heard = c.text.replace(/\n/g, " "); c.text = fixed; }
    }
  }

  /** Each cue in its lines, on screen long enough to read, never over the next, on the frames. */
  private async timing(row: SubRow): Promise<void> {
    const plan = row.plan!;
    const sample = plan.cues.slice(0, 100).map((c) => c.text).join(" ");
    const line = this.line(row, sample);
    const cps = isCjk(sample) ? READ_CPS_CJK : READ_CPS;
    for (const c of plan.cues) c.text = wrap(c.text.replace(/\n/g, " "), line);
    plan.cues = timeCues(plan.cues, { total: plan.source.seconds, ...(plan.source.fps ? { fps: plan.source.fps } : {}), cps }) as SubCue[];
  }

  /** Into the language asked, each cue condensed to what can be read in its time, on the original's timing. */
  private async translating(row: SubRow): Promise<void> {
    const plan = row.plan!;
    const from = plan.source.language ?? "";
    if (!row.language || row.language === from || plan.cues.length === 0) return;
    const cjk = ["ja", "zh", "ko"].includes(row.language);
    const line = lineFor({ cjk, tall: plan.source.video && plan.source.height > plan.source.width * 1.1 });
    const cps = cjk ? READ_CPS_CJK : READ_CPS;
    const max = (c: SubCue): number => Math.max(8, Math.min(line * 2, Math.floor((c.end - c.start) * cps)));
    const r = await translate(this.d.think(row.owner_id), { cues: plan.cues, from, to: row.language, max, terms: plan.terms });
    await this.spend(row, "translating", r.usd);
    let missing = 0;
    for (const c of plan.cues) {
      const t = r.text.get(c.n);
      if (t) c.tr = wrap(t, line); else missing += 1;
    }
    if (missing === plan.cues.length) throw new SubError(`I couldn't translate it into ${nameOf(row.language)} just now. Try again in a moment.`);
    if (missing > 0) plan.notes.push(`${missing} subtitle${missing === 1 ? "" : "s"} could not be translated and stay${missing === 1 ? "s" : ""} in ${nameOf(from)}.`);
  }

  /** The files: SubRip and WebVTT; for a video, the video with them as tracks and, when asked, drawn in. */
  private async finishing(row: SubRow): Promise<void> {
    const plan = row.plan!;
    const translated = !!row.language && row.language !== plan.source.language && plan.cues.some((c) => c.tr);
    const shown: Cue[] = plan.cues.map((c) => ({ ...c, text: translated ? c.tr ?? c.text : c.text }));
    const original: Cue[] = plan.cues.map((c) => ({ ...c }));
    const target = this.target(row);
    const srt = srtOf(shown);
    if (!srt.trim()) throw new SubError("I couldn't hear anyone speaking in it.");
    const out: NonNullable<SubPlan["out"]> = {
      srt: await this.keep(row, "subtitles", Buffer.from(srt, "utf8"), "application/x-subrip"),
      vtt: await this.keep(row, "subtitles-web", Buffer.from(vttOf(shown, target), "utf8"), "text/vtt"),
    };
    if (translated) {
      out.original = await this.keep(row, "subtitles-original", Buffer.from(srtOf(original), "utf8"), "application/x-subrip");
      out.originalVtt = await this.keep(row, "subtitles-original-web", Buffer.from(vttOf(original, plan.source.language), "utf8"), "text/vtt");
    }
    plan.out = out;
    const rates = readingRate(shown);
    plan.check = { cues: shown.length, fastestCps: Math.round((rates[0]?.cps ?? 0) * 10) / 10, corrected: plan.cues.filter((c) => c.heard).length, translated: plan.cues.filter((c) => c.tr).length };
    await this.save(row);

    if (!plan.source.video) return;
    const video = await this.source(row);
    const tracks: Track[] = [{ srt, language: target, title: nameOf(target) }];
    if (translated) tracks.push({ srt: srtOf(original), language: plan.source.language ?? "", title: nameOf(plan.source.language ?? "") });
    try {
      const v = await this.d.sound.withTracks(video, plan.source.ext, tracks);
      out.video = await this.keep(row, "video", v.bytes, v.ext === "mkv" ? "video/x-matroska" : "video/mp4");
    } catch (err) {
      this.d.log?.(`[subs] tracks failed: ${(err as Error)?.name ?? "error"}`);
      plan.notes.push("The subtitles could not be added to this video as a track; the subtitle files work with it in any editor or player.");
    }
    if (row.burn && plan.source.width > 0 && plan.source.height > 0) {
      try {
        const burned = await this.d.sound.burnIn(video, plan.source.ext, assOf(shown, { width: plan.source.width, height: plan.source.height }));
        out.burned = await this.keep(row, "video-captioned", burned, "video/mp4");
      } catch (err) {
        this.d.log?.(`[subs] burn failed: ${(err as Error)?.name ?? "error"}`);
        plan.notes.push("The subtitles could not be drawn into this video; the subtitle files and the video with subtitle tracks are ready.");
      }
    }
  }
}

/** Every file a job keeps, for deleting it. */
export function subKeysOf(plan: SubPlan | null): string[] {
  if (!plan) return [];
  const o = plan.out;
  return [plan.ears, o?.srt, o?.vtt, o?.original, o?.originalVtt, o?.video, o?.burned].filter((k): k is string => !!k);
}
