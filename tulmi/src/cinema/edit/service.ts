/**
 * THE EDIT DESK, RUN (docs/edit.md). A person opens something the bot made (or something of theirs), says what should change or presses a
 * tool, and gets a new version, as often as they like:
 *
 *   open     a project for it, one per thing: opening it again is the same project with all its versions
 *   change   words or tools, and files to use with them; done in the background, one edit after another, each kept before the next
 *   use      which version is shown: undo, redo and going back are this, and nothing is ever lost by them
 *   start    the two at once: opened and changed as they said, for a file sent with the words
 *   song     a song from words, which is a project like any other from then on
 *   animate  a picture brought to life: a short video that starts from it, a project of its own
 *
 * WHAT IS THERE IS NEVER HARMED. An edit that fails, a server that stops, a model that gives nonsense: the version shown stays the
 * version shown, and the project says in words what did not work.
 *
 * Every call out runs AS THE PERSON (privacy/aiGate asPerson) and is charged to them as it is spent; the tools are free and work with AI
 * turned off. Edits already made in one go are kept when a later one fails to a crash (`recover`), and a provider's job that was started
 * is waited for, not started again.
 */
import { randomUUID } from "node:crypto";
import type { Table } from "../../botsBots/rows.js";
import { contactSheet, frames, quietly, sceneCuts, Turns, type Worked } from "../ffmpeg.js";
import { MediaError } from "../openrouter.js";
import type { Think } from "../plan.js";
import { changesTime, movesTime, planEdit, rewordSong, tellOps } from "./ask.js";
import { openVideo } from "./clips.js";
import { askStudio, doEdit, EditError, filmPicture, newSong, remakesPicture, type Desk, type Makers } from "./made.js";
import { MAX_FILE, MAX_SOUND_SECONDS, measure } from "./ff.js";
import { needsAi, readOp, type EditOp } from "./ops.js";
import { forEye, openPicture } from "./pixels.js";
import { openSound, seal } from "./sounds.js";
import type { EditFrom, EditJob, EditKind, EditRow, EditVersion, OpenFrom, PendingJob, Work } from "./types.js";

export { EditError } from "./made.js";

/** What the desk opens: a longer video or sound is refused in words. */
export const MAX_VIDEO_SECONDS = 10 * 60;
/** Versions kept; past it the oldest that is neither the first nor shown goes. */
export const MAX_VERSIONS = 40;
export const MAX_PROJECTS = 200;
export const MAX_FILES = 6;
export const MAX_WORDS = 2000;
export const LIST_MAX = 50;
/** What one person's versions may fill, all their projects together. */
const MAX_HELD_GB = 20;
/** How long the machine may work for one person in a day before their tools and uploads wait for the next. What a model makes, their plan holds. */
const MAX_WORK_MS = 3 * 3_600_000;
const AT_ONCE = 2;
/**
 * Edits with their file in memory, for the whole server and each kind of work (`loaded`): one being made and the next one ready. The rest
 * wait with nothing loaded.
 */
const LOADED = 2;
/** Unfinished edits picked up at a time after a restart. */
const PICKED_UP = 4;
const TRIES = 3;
/** When a row that could not be read or written is tried again. */
const AGAIN_MS = [2_000, 30_000, 2 * 60_000, 8 * 60_000];
/** The rows cannot be written: what was made is not made again for that. */
class NotKept extends Error {}
const SHEET_FRAMES = 9;

export interface EditFiles {
  put(key: string, data: Buffer, type: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  drop(key: string): Promise<void>;
  key(ownerId: string, editId: string, name: string, type: string): string;
  /** A short-lived signed address for a file. */
  link(key: string): string;
}

/** What an edit starts from: the person's own, and nobody else's. */
export interface Origin { key: string; bytes: Buffer; type: string; kind: EditKind; name: string; /** A film the bot cut itself. */ ours: boolean }

export interface EditDeps {
  table: Table<EditRow>;
  origin(ownerId: string, from: OpenFrom, id: string): Promise<Origin | null>;
  files: EditFiles;
  makers: Makers;
  think(ownerId: string): Think;
  charge(ownerId: string, usd: number): Promise<void>;
  allowed(ownerId: string): Promise<boolean>;
  allowance?(ownerId: string): Promise<string | null>;
  /** The most one go of edits may spend, in paise. */
  maxPaise: number;
  fx: number;
  publish(ownerId: string, row: EditRow): void;
  notify?(ownerId: string, msg: { title: string; body: string; editId: string }): Promise<void>;
  asPerson<T>(ownerId: string, work: () => Promise<T>): Promise<T>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

const AI_OFF = "You've turned AI off, so I can only use the tools that don't need it: cropping, trimming, colour, words, volume and the like.";
const sorry = (err: unknown): string => {
  if (err instanceof EditError) return err.message;
  if (err instanceof MediaError && err.code === "no_credit") return "The service that makes this is out of credit right now. Try again later.";
  const e = err as { message?: unknown; name?: unknown; status?: unknown } | null;
  if (e?.name === "CutError" && typeof e.message === "string") return e.message.slice(0, 280);
  return "That edit didn't work. Nothing has changed; try again in a moment.";
};
const retryable = (err: unknown): boolean => err instanceof MediaError && (err.code === "busy" || err.code === "upstream");

export interface ChangeAsk { words?: string; ops?: unknown[]; files?: string[]; /** The version it is for, when it is not the one shown. */ on?: number }

export class EditService {
  private readonly now: () => number;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly running = new Set<string>();
  private readonly spent = new Map<string, number>();
  /** Each person's work today, forgotten by a restart. */
  private day = { n: 0, worked: new Map<string, Worked>() };
  /** Counted apart, as ffmpeg's lanes are: a picture waits for no sound or video, and a sound for no video being made again. */
  private readonly loaded = { picture: new Turns(LOADED), sound: new Turns(LOADED), video: new Turns(LOADED) };

  constructor(private readonly d: EditDeps) {
    this.now = d.now ?? Date.now;
    this.wait = d.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Whether songs can be changed from the inside here (made.ts insideSong). */
  get studio(): boolean { return this.d.makers.studio !== null || this.freely; }
  /** And by saying any change at all, which the song model takes and the studio does not. */
  private get freely(): boolean { return this.d.makers.songs.changes; }

  // ------------------------------------------------------------------------------------------------------------- the doors

  async open(ownerId: string, from: OpenFrom, id: string, next?: EditJob["next"]): Promise<EditRow> {
    if (!id) throw new EditError("Pick something to edit.");
    const mine = (await this.d.table.select({ owner_id: ownerId, origin_kind: from, origin_id: id } as Partial<EditRow>))[0];
    const src = await this.d.origin(ownerId, from, id);
    // One that never opened (an upload that could not be read) is tried again.
    if (mine && mine.state === "ready" && !mine.versions.length) await this.d.table.remove({ id: mine.id, owner_id: ownerId } as Partial<EditRow>);
    else if (mine) {
      // A film cut again since is a new version of it; what the person made of the old cut stays.
      if (src && src.key !== mine.origin_key && mine.state === "ready") {
        const w = await this.opened(ownerId, src).catch(() => null);
        if (w) { mine.origin_key = src.key; await this.keepVersion(mine, w, { parent: 0, what: "The new cut", words: "" }); await this.save(mine); }
      }
      return mine;
    }
    if (!src) throw new EditError("That isn't something of yours I can open.", 404);
    await this.room(ownerId);
    const row = this.fresh(ownerId, src.kind, src.name, from, id, src.key);
    // A picture or a film of ours opens at once. A video or a recording of theirs is made ready first, which can take a minute.
    const later = src.kind !== "image" && !src.ours;
    if (later) {
      this.rested(ownerId);
      await this.free(ownerId);
      row.state = "working";
      row.job = { words: next?.words ?? "", ops: [], files: [], at: 0, say: "", notes: [], opening: true, ...(next ? { next } : {}) };
    } else await this.keepVersion(row, await this.opened(ownerId, src), { parent: 0, what: "The original", words: "" });
    try {
      await this.d.table.insert(row);
    } catch (err) {
      // Opened twice at once: the first one in is the project.
      const won = (await this.d.table.select({ owner_id: ownerId, origin_kind: from, origin_id: id } as Partial<EditRow>))[0];
      await this.dropAll(row);
      if (won) return won;
      throw err;
    }
    this.d.publish(ownerId, row);
    if (later) void this.run(row.id, ownerId);
    return row;
  }

  /** Opens it and changes it in one go: what a file sent with words means. */
  async start(ownerId: string, from: OpenFrom, id: string, o: { words: string; files?: string[] }): Promise<EditRow> {
    const words = clean(o.words, MAX_WORDS);
    if (!words) throw new EditError("Say what to change.");
    await this.mayUseAi(ownerId);
    const next = { words, files: [...new Set(o.files ?? [])].filter((f) => f && f !== id).slice(0, MAX_FILES) };
    const row = await this.open(ownerId, from, id, next);
    if (row.state === "working" && row.job?.next === next) return row;
    return this.change(ownerId, row.id, next);
  }

  /** A picture brought to life. `of` is a picture of theirs, or one at this desk as it is shown now. */
  async animate(ownerId: string, of: { from: OpenFrom; id: string } | { edit: string }, o: { words: string; seconds?: number }): Promise<EditRow> {
    await this.mayUseAi(ownerId);
    await this.free(ownerId);
    await this.room(ownerId, "edit" in of ? of.edit : "");
    let w: Work, name: string;
    if ("edit" in of) {
      const was = await this.mine(ownerId, of.edit);
      if (was.kind !== "image") throw new EditError("Only a picture can be brought to life.");
      w = await this.load(this.shown(was));
      name = was.name;
    } else {
      const src = await this.d.origin(ownerId, of.from, of.id);
      if (!src) throw new EditError("That isn't something of yours I can open.", 404);
      if (src.kind !== "image") throw new EditError("Only a picture can be brought to life.");
      w = await this.opened(ownerId, src);
      name = src.name;
    }
    const id = randomUUID();
    const row = this.fresh(ownerId, "video", name, "motion", id, "");
    row.id = id;
    row.state = "working";
    const text = clean(o.words, 1000);
    row.job = {
      words: text, ops: null, files: [], at: 0, say: "", notes: [], key: await this.keep(row, "still", w), type: w.type,
      motion: { text, seconds: Math.min(15, Math.max(3, Math.round(Number(o.seconds) || 5))) },
    };
    await this.d.table.insert(row);
    this.d.publish(ownerId, row);
    void this.run(row.id, ownerId);
    return row;
  }

  /** A song from words: a project whose first version is on its way. */
  async song(ownerId: string, o: { words: string; lyrics?: string; instrumental?: boolean; seconds?: number }): Promise<EditRow> {
    const words = clean(o.words, 500), lyrics = clean(o.lyrics, 4000);
    if (!words && !lyrics) throw new EditError("Say what the song is about, or how it should sound.");
    await this.mayUseAi(ownerId);
    await this.free(ownerId);
    await this.room(ownerId);
    const id = randomUUID();
    const row = this.fresh(ownerId, "sound", (words || lyrics.split("\n").find((l) => l && !l.startsWith("[")) || "A song").replace(/\s+/g, " ").slice(0, 80), "song", id, "");
    row.id = id;
    row.state = "working";
    row.job = { words, ops: null, files: [], at: 0, say: "", notes: [], song: { style: words || "a song that suits these lyrics", ...(lyrics ? { lyrics } : {}), instrumental: o.instrumental === true && !lyrics, seconds: Math.min(300, Math.max(15, Math.round(Number(o.seconds) || 120))) } };
    await this.d.table.insert(row);
    this.d.publish(ownerId, row);
    void this.run(row.id, ownerId);
    return row;
  }

  /** Words or tools. Answers at once with the project at work; the new version arrives on it. */
  async change(ownerId: string, id: string, o: ChangeAsk): Promise<EditRow> {
    const row = await this.mine(ownerId, id);
    if (row.state === "working") throw new EditError("I'm still on the last change. It will be a moment.", 409);
    if (o.on !== undefined && o.on !== row.head) this.point(row, o.on);
    const v = this.shown(row);
    const words = clean(o.words, MAX_WORDS);
    const files = [...new Set((o.files ?? []).filter((f): f is string => typeof f === "string" && !!f))].slice(0, MAX_FILES);
    let ops: EditOp[] | null = null;
    if (o.ops?.length) {
      ops = [];
      for (const raw of o.ops.slice(0, 12)) {
        const r = readOp(raw, { kind: row.kind, seconds: ops.some(changesTime) ? 36_000 : v.seconds, files: files.length, studio: this.studio, song: this.freely });
        if ("why" in r) throw new EditError(r.why);
        ops.push(r.op);
      }
    } else if (!words) throw new EditError("Say what to change.");
    if (!ops || ops.some((op) => needsAi(op, row.kind))) await this.mayUseAi(ownerId);
    else this.rested(ownerId);
    await this.free(ownerId);
    await this.room(ownerId, row.id, false);
    for (const f of files) if (!(await this.d.origin(ownerId, "upload", f))) throw new EditError("One of the files attached isn't a picture, a video or a sound of yours I can open.", 404);
    row.state = "working";
    row.error = "";
    row.reply = "";
    row.job = { words: ops ? "" : words, ops, files, at: 0, say: "", notes: [] };
    await this.save(row);
    void this.run(row.id, ownerId);
    return row;
  }

  /** Shows another version: undo, redo, going back. */
  async use(ownerId: string, id: string, n: number): Promise<EditRow> {
    const row = await this.mine(ownerId, id);
    if (row.state === "working") throw new EditError("I'm still on the last change. It will be a moment.", 409);
    this.point(row, n);
    row.error = "";
    row.reply = "";
    await this.save(row);
    return row;
  }

  async rename(ownerId: string, id: string, name: string): Promise<EditRow> {
    const row = await this.mine(ownerId, id);
    const n = clean(name, 80).replace(/\s+/g, " ");
    if (!n) throw new EditError("Give it a name.");
    row.name = n;
    // (While a change is being made, its time says whether that was saved: saved.)
    await this.d.table.update({ id, owner_id: ownerId } as Partial<EditRow>, { name: n, ...(row.state === "working" ? {} : { updated_ms: this.now() }) } as Partial<EditRow>);
    this.d.publish(ownerId, row);
    return row;
  }

  async get(ownerId: string, id: string): Promise<EditRow | null> {
    return (await this.d.table.select({ id, owner_id: ownerId } as Partial<EditRow>))[0] ?? null;
  }

  async list(ownerId: string): Promise<EditRow[]> {
    return this.d.table.select({ owner_id: ownerId } as Partial<EditRow>, { order: "updated_ms", desc: true, limit: LIST_MAX });
  }

  /** The project and every version of it. What it was made from stays where it is. */
  async remove(ownerId: string, id: string): Promise<void> {
    const row = await this.mine(ownerId, id);
    if (row.state === "working") throw new EditError("I'm still working on it. Delete it when it is done.", 409);
    await this.dropAll(row);
    await this.d.table.remove({ id, owner_id: ownerId } as Partial<EditRow>);
  }

  async forAccountDelete(ownerId: string): Promise<void> {
    for (const r of await this.d.table.select({ owner_id: ownerId } as Partial<EditRow>)) await this.dropAll(r);
    await this.d.table.remove({ owner_id: ownerId } as Partial<EditRow>);
  }

  /** Edits that were being made when the server stopped carry on from the last one that was kept, a few at a time: one may wait long for a provider. */
  async recover(limit = 200): Promise<number> {
    const left = (await this.d.table.select({ state: "working" } as Partial<EditRow>, { order: "updated_ms", limit })).map((r) => [r.id, r.owner_id] as const);
    const n = left.length;
    await Promise.all(Array.from({ length: PICKED_UP }, async () => { for (let e = left.shift(); e; e = left.shift()) await this.run(...e); }));
    return n;
  }

  /** For tests: resolves once nothing is running. */
  async settled(): Promise<void> {
    while (this.running.size > 0) await new Promise((r) => setTimeout(r, 5));
  }

  // ------------------------------------------------------------------------------------------------------------- the run

  /** `again`: how many times it was taken up once more because the rows could not be read. */
  private async run(id: string, ownerId: string, again = 0): Promise<void> {
    const k = `${ownerId}:${id}`;
    if (this.running.has(k)) return;
    this.running.add(k);
    let begun = false, lost = false;
    try {
      await this.d.asPerson(ownerId, () => quietly(this.worked(ownerId), async () => {
        const row = await this.get(ownerId, id);
        if (!row || row.state !== "working" || !row.job) return;
        begun = true;
        for (let tries = 1; ; tries++) {
          try {
            await (row.job.opening ? this.bring(row) : row.job.song ? this.sing(row, row.job) : row.job.motion ? this.move(row, row.job) : this.edit(row, row.job));
            return;
          } catch (err) {
            if (err instanceof NotKept) throw err;
            if (retryable(err) && tries < TRIES) { await this.wait(15_000 * tries); continue; }
            this.d.log?.(`[edit] failed: ${(err as Error)?.name ?? "error"}`);
            await this.stop(row, sorry(err));
            return;
          }
        }
      }));
    } catch (err) {
      this.d.log?.(`[edit] could not be ${begun ? "saved" : "read"}: ${(err as Error)?.name ?? "error"}`);
      // Not saved in all that time: it is taken up when the server starts again. What it made and charged is not made twice here.
      if (begun) return;
      lost = true;
    } finally {
      this.running.delete(k);
      this.spent.delete(id);
    }
    // A change asked for between the last one being kept and here found this run still in its way.
    const next = begun ? await this.get(ownerId, id).catch(() => { lost = true; return null; }) : null;
    if (next?.state === "working") return this.run(id, ownerId);
    // Left as it is, it would say "I'm still on the last change" until the server starts again.
    if (lost && again < AGAIN_MS.length) void this.wait(AGAIN_MS[again]!).then(() => this.run(id, ownerId, again + 1));
  }

  /** An upload of theirs made ready to edit: its first version. */
  private async bring(row: EditRow): Promise<void> {
    await this.loaded[row.kind === "video" ? "video" : "sound"].take(async () => {
      const src = await this.d.origin(row.owner_id, "upload", row.origin_id);
      if (!src) throw new EditError("That file is gone.");
      await this.keepVersion(row, await this.opened(row.owner_id, src), { parent: 0, what: "The original", words: "" });
    });
    const next = row.job?.next;
    if (!next) { await this.rest(row, ""); return; }
    row.job = { words: next.words, ops: null, files: next.files, at: 0, say: "", notes: [] };
    await this.saved(row);
    await this.edit(row, row.job);
  }

  private async edit(row: EditRow, job: EditJob): Promise<void> {
    const base = this.shown(row);
    if (!job.ops) {
      const p = await planEdit(this.d.think(row.owner_id), {
        words: job.words, kind: row.kind, name: row.name, seconds: base.seconds, width: base.width, height: base.height,
        files: await Promise.all(job.files.map((_, i) => this.attached(row, job, i + 1).then((f) => ({ kind: f.kind, name: f.name, seconds: 0 })))),
        studio: this.studio, song: this.freely, versions: row.versions, head: row.head, ...(base.song?.plan && !base.song.since.some(movesTime) ? { plan: base.song.plan } : {}), look: await this.seen(row.kind, base),
      });
      await this.spend(row, p.usd);
      if (!p.ops.length) {
        // Nothing to do yet: what the reader needs to know, or why it cannot be.
        await this.rest(row, p.ask || p.left[0] || p.say || "Tell me a little more about what should change.");
        return;
      }
      job.ops = p.ops;
      // Told what they would get before some of it turned out not to be possible: what is said is what is done.
      job.say = p.left.length ? `${tellOps(p.ops)}.` : p.say;
      job.notes = p.left;
      await this.saved(row);
    }
    const ops = job.ops;
    const make = (): Promise<void> => this.make(row, job, ops, base);
    // One that a model works on spends its minutes waiting for the provider, and would keep the tools waiting with it.
    if (ops.some((op) => needsAi(op, row.kind))) await make();
    else await this.loaded[row.kind === "image" ? "picture" : row.kind === "video" && ops.some(remakesPicture) ? "video" : "sound"].take(make);
    await this.rest(row, [job.say || (job.words ? "Done." : ""), ...job.notes].filter(Boolean).join(" "), true);
  }

  /** The edits one after another, from the last one that was kept, and the version they come to. */
  private async make(row: EditRow, job: EditJob, ops: EditOp[], base: EditVersion): Promise<void> {
    let w: Work = await this.load(base);
    if (job.key) {
      const bytes = await this.d.files.get(job.key);
      if (bytes) w = { bytes, type: job.type!, ...(await measure(bytes, job.type!)), ...(job.inside ? { song: job.inside } : {}) }; else job.at = 0;
    }
    const desk = this.desk(row, job);
    for (; job.at < ops.length;) {
      // Held to the file as it is now: an edit before may have made it shorter.
      const r = readOp(ops[job.at], { kind: row.kind, seconds: w.seconds, files: job.files.length, studio: this.studio, song: this.freely });
      if ("why" in r) throw new EditError(r.why);
      ops[job.at] = r.op;
      w = await doEdit(desk, r.op, w, row.kind);
      if (w.seconds > (row.kind === "video" ? MAX_VIDEO_SECONDS : MAX_SOUND_SECONDS) + 1) throw new EditError(`That would make it longer than the ${(row.kind === "video" ? MAX_VIDEO_SECONDS : MAX_SOUND_SECONDS) / 60} minutes I can keep.`);
      job.at += 1;
      job.pending = null;
      if (job.at < ops.length) {
        const old = job.key;
        // A long sound's FLAC can be more than the file store takes: a server that restarts then goes on from what a version would be.
        const kept = w.bytes.length > MAX_FILE ? await seal(w) : w;
        job.key = await this.keep(row, `work-${job.at}`, kept);
        job.type = kept.type;
        if (w.song) job.inside = w.song; else delete job.inside;
        await this.saved(row);
        if (old && old !== job.key) await this.d.files.drop(old).catch(() => undefined);
      }
    }
    await this.keepVersion(row, row.kind === "sound" ? await sealed(w) : w, { parent: base.n, what: tellOps(ops), words: job.words });
  }

  /** What the reader of their words is shown of it. A sound has nothing to see. */
  private seen(kind: EditKind, v: EditVersion): ReturnType<typeof look> {
    if (kind === "sound") return Promise.resolve(null);
    return this.loaded[kind === "image" ? "picture" : "sound"].take(async () => look(kind, await this.load(v)).catch(() => null));
  }

  private async sing(row: EditRow, job: EditJob): Promise<void> {
    const s = job.song!;
    const desk = this.desk(row, job);
    const studio = (): Promise<Work> => askStudio(desk, { task: "song", style: s.style, ...(s.lyrics ? { lyrics: s.lyrics } : {}), instrumental: s.instrumental, seconds: s.seconds });
    // The song model first; where there is a music studio too, it steps in when the model can't or won't.
    const w = !this.d.makers.studio ? await newSong(desk, s) : job.pending?.on === "studio" ? await studio() : await newSong(desk, s).catch(studio);
    await this.keepVersion(row, await sealed(w), { parent: 0, what: "The song", words: s.style });
    await this.rest(row, "Here it is. Tell me what to change.", true);
  }

  private async move(row: EditRow, job: EditJob): Promise<void> {
    const bytes = job.key ? await this.d.files.get(job.key) : null;
    if (!bytes) throw new EditError("The picture's file is gone. Send it again.");
    const still: Work = { bytes, type: job.type!, ...(await measure(bytes, job.type!)) };
    const w = await filmPicture(this.desk(row, job), still, job.motion!);
    await this.keepVersion(row, w, { parent: 0, what: "Brought to life", words: job.words });
    await this.rest(row, "Here it is. Tell me what to change.", true);
  }

  /** Where a clip lent to a model by address stands while it is being read. */
  private readonly lentKey = (row: EditRow): string => this.d.files.key(row.owner_id, row.id, "lent", "video/mp4");

  private desk(row: EditRow, job: EditJob): Desk {
    const lent = this.lentKey(row);
    return {
      ownerId: row.owner_id,
      makers: this.d.makers,
      file: (n) => this.attached(row, job, n),
      afford: (usd) => {
        if ((this.spent.get(row.id) ?? 0) + Math.ceil(usd * this.d.fx * 100) > this.d.maxPaise) throw new EditError("That would cost more than one edit is allowed to. Try it on a shorter part.", 402);
      },
      spend: (usd) => this.spend(row, usd),
      pending: () => job.pending ?? null,
      hold: async (p: PendingJob | null) => { job.pending = p; await this.saved(row); },
      lend: async (b) => {
        await this.d.files.put(lent, b.bytes, b.type);
        return { url: this.d.files.link(lent), drop: () => this.d.files.drop(lent) };
      },
      remember: async (memory) => {
        const key = await this.keep(row, `memory-${randomUUID().slice(0, 8)}`, { bytes: memory, type: "application/json" });
        (job.kept ??= []).push(key);
        await this.saved(row);
        return key;
      },
      recall: (key) => this.d.files.get(key),
      reword: async (style) => {
        const r = await rewordSong(this.d.think(row.owner_id), style);
        await this.spend(row, r.usd);
        return r.style;
      },
      wait: this.wait,
      now: this.now,
    };
  }

  // --------------------------------------------------------------------------------------------------------------- helpers

  private fresh(ownerId: string, kind: EditKind, name: string, from: EditFrom, originId: string, key: string): EditRow {
    const at = this.now();
    return { id: randomUUID(), owner_id: ownerId, kind, name: name.replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled", origin_kind: from, origin_id: originId, origin_key: key, state: "ready", head: 0, versions: [], job: null, reply: "", error: "", paise: 0, created_ms: at, updated_ms: at };
  }

  private async mine(ownerId: string, id: string): Promise<EditRow> {
    const row = await this.get(ownerId, id);
    if (!row) throw new EditError("There is no such edit.", 404);
    return row;
  }

  private shown(row: EditRow): EditVersion {
    const v = row.versions.find((x) => x.n === row.head);
    if (!v) throw new EditError("There is nothing here to change yet.", 409);
    return v;
  }

  private point(row: EditRow, n: number): void {
    if (!row.versions.some((v) => v.n === n)) throw new EditError("There is no such version.", 404);
    row.head = n;
  }

  private async mayUseAi(ownerId: string): Promise<void> {
    if (!(await this.d.allowed(ownerId))) throw new EditError(AI_OFF, 403);
    const full = await this.d.allowance?.(ownerId);
    if (full) throw new EditError(full, 402);
  }

  private async free(ownerId: string): Promise<void> {
    const at = await this.d.table.select({ owner_id: ownerId, state: "working" } as Partial<EditRow>);
    if (Math.max(at.length, [...this.running].filter((k) => k.startsWith(`${ownerId}:`)).length) >= AT_ONCE) throw new EditError("Two at a time: wait for one to finish.", 429);
  }

  /**
   * Room for one more project, or for one more version of theirs. A picture or a film they opened and never touched (its last change is its
   * making) holds nothing of theirs that isn't kept elsewhere: the oldest of those make way, but only where that is enough. `on` is the one
   * they are at, which never does.
   */
  private async room(ownerId: string, on = "", another = true): Promise<void> {
    const all = await this.d.table.select({ owner_id: ownerId } as Partial<EditRow>, { order: "updated_ms", limit: MAX_PROJECTS });
    const spare = all.filter((r) => r.id !== on && r.updated_ms === r.created_ms && (r.origin_kind === "picture" || r.origin_kind === "film"));
    let bytes = all.reduce((n, r) => n + bytesOf(r), 0), go = 0;
    for (;;) {
      const full = bytes >= MAX_HELD_GB * 1024 ** 3;
      if (!full && !(another && all.length - go >= MAX_PROJECTS)) break;
      if (go === spare.length) throw new EditError(full ? `Your edits fill the ${MAX_HELD_GB} GB I can keep for you. Delete one you no longer need.` : "You have as many edits as I can keep. Delete one you no longer need.", 409);
      bytes -= bytesOf(spare[go++]!);
    }
    for (const r of spare.slice(0, go)) {
      await this.dropAll(r);
      await this.d.table.remove({ id: r.id, owner_id: ownerId } as Partial<EditRow>);
    }
  }

  private worked(ownerId: string): Worked {
    const n = Math.floor(this.now() / 86_400_000);
    if (n !== this.day.n) this.day = { n, worked: new Map() };
    let w = this.day.worked.get(ownerId);
    if (!w) this.day.worked.set(ownerId, w = { ms: 0 });
    return w;
  }

  private rested(ownerId: string): void {
    if (this.worked(ownerId).ms >= MAX_WORK_MS) throw new EditError("That's as much editing as I can do for you in one day. Everything you made is here; ask me again tomorrow.", 429);
  }

  /** What is edited, as the desk works on it. */
  private async opened(ownerId: string, src: Origin): Promise<Work> {
    const w = await quietly(this.worked(ownerId), async () =>
      src.kind === "image" ? openPicture(src.bytes, src.type) : src.kind === "video" ? openVideo(src, src.ours) : seal(await openSound(src)));
    const max = src.kind === "video" ? MAX_VIDEO_SECONDS : MAX_SOUND_SECONDS;
    if (w.seconds > max) throw new EditError(`I can edit up to ${max / 60} minutes of ${src.kind === "video" ? "video" : "sound"}; this one is ${Math.ceil(w.seconds / 60)}.`);
    return w;
  }

  private async load(v: EditVersion): Promise<Work> {
    const bytes = await this.d.files.get(v.key);
    if (!bytes) throw new EditError("That version's file is gone. Go back to another one.");
    return { bytes, type: v.type, seconds: v.seconds, width: v.width, height: v.height, ...(v.song ? { song: v.song } : {}) };
  }

  private async attached(row: EditRow, job: EditJob, n: number): Promise<{ bytes: Buffer; type: string; kind: EditKind; name: string }> {
    const got = job.files[n - 1] ? await this.d.origin(row.owner_id, "upload", job.files[n - 1]!) : null;
    if (!got) throw new EditError("The file attached is gone.");
    return got;
  }

  private async keep(row: EditRow, name: string, w: Pick<Work, "bytes" | "type">): Promise<string> {
    const key = this.d.files.key(row.owner_id, row.id, name, w.type);
    await this.d.files.put(key, w.bytes, w.type);
    return key;
  }

  /** A new version, shown. The row is not saved here. */
  private async keepVersion(row: EditRow, w: Work, o: { parent: number; what: string; words: string }): Promise<void> {
    const n = Math.max(0, ...row.versions.map((v) => v.n)) + 1;
    const key = await this.keep(row, `v${n}`, w);
    row.versions.push({ n, parent: o.parent, key, type: w.type, seconds: Math.round(w.seconds * 100) / 100, width: w.width, height: w.height, what: o.what, words: o.words, at: this.now(), bytes: w.bytes.length, ...(w.song ? { song: w.song } : {}) });
    row.head = n;
    while (row.versions.length > MAX_VERSIONS) {
      const old = row.versions.find((v) => v.n !== row.versions[0]!.n && v.n !== o.parent && v.n !== n)!;
      row.versions = row.versions.filter((v) => v !== old).map((v) => (v.parent === old.n ? { ...v, parent: old.parent } : v));
      const still = new Set(editKeysOf(row));
      for (const k of [old.key, old.song?.key]) if (k && !still.has(k)) await this.d.files.drop(k).catch(() => undefined);
    }
  }

  private async save(row: EditRow): Promise<void> {
    row.updated_ms = Math.max(this.now(), row.updated_ms + 1);
    await this.d.table.update({ id: row.id, owner_id: row.owner_id } as Partial<EditRow>, {
      state: row.state, head: row.head, versions: row.versions, job: row.job, reply: row.reply, error: row.error, paise: row.paise, origin_key: row.origin_key, updated_ms: row.updated_ms,
    } as Partial<EditRow>);
    this.d.publish(row.owner_id, row);
  }

  /** The same, in a run: the work is made and paid for, so it is the save that is tried again. */
  private async saved(row: EditRow): Promise<void> {
    const before = row.updated_ms;
    for (const ms of AGAIN_MS) {
      try { return await this.save(row); } catch (err) { this.d.log?.(`[edit] could not be saved yet: ${(err as Error)?.name ?? "error"}`); }
      await this.wait(ms);
      // It may be the answer that was lost: then the row is saved, and may be the next change's by now.
      const there = await this.get(row.owner_id, row.id).catch(() => undefined);
      if (there === null) return;
      if (there && there.updated_ms !== before) return void (there.updated_ms === row.updated_ms && this.d.publish(row.owner_id, row));
    }
    try { await this.save(row); } catch { throw new NotKept(); }
  }

  /** The go is over: the half-finished work goes, the project is ready for the next. */
  private async rest(row: EditRow, reply: string, made = false, error = ""): Promise<void> {
    const mine = editKeysOf(row);
    row.job = null;
    row.state = "ready";
    row.reply = reply.slice(0, 600);
    row.error = error.slice(0, 400);
    // The last word on this change: from here on the row may already be the next one's.
    await this.saved(row);
    const still = new Set(editKeysOf(row));
    for (const k of mine) if (!still.has(k)) await this.d.files.drop(k).catch(() => undefined);
    // Their account was deleted while this was being made: nothing of it stays.
    if ((await this.get(row.owner_id, row.id).catch(() => row)) === null) return this.dropAll(row);
    // Lent by a server that stopped before it could take it back.
    if (row.kind === "video") await this.d.files.drop(this.lentKey(row)).catch(() => undefined);
    if (made) void this.d.notify?.(row.owner_id, { title: "Your edit is ready", body: row.name, editId: row.id }).catch(() => undefined);
  }

  private async stop(row: EditRow, why: string): Promise<void> {
    await this.rest(row, "", false, why);
  }

  private async spend(row: EditRow, usd: number): Promise<void> {
    if (!(usd > 0)) return;
    const paise = Math.ceil(usd * this.d.fx * 100);
    this.spent.set(row.id, (this.spent.get(row.id) ?? 0) + paise);
    row.paise += paise;
    await this.d.charge(row.owner_id, usd);
  }

  private async dropAll(row: EditRow): Promise<void> {
    for (const k of editKeysOf(row)) await this.d.files.drop(k).catch(() => undefined);
    await this.d.files.drop(this.d.files.key(row.owner_id, row.id, "lent", "video/mp4")).catch(() => undefined);
  }
}

/** Every file a project keeps, for deleting it. */
export const editKeysOf = (row: Pick<EditRow, "versions" | "job">): string[] =>
  [...new Set([...row.versions.flatMap((v) => [v.key, v.song?.key]), row.job?.key, ...(row.job?.kept ?? [])].filter((k): k is string => !!k))];

/** What a project's versions fill, each file once: versions of one song share its memory. */
const bytesOf = (row: EditRow): number =>
  [...new Map(row.versions.flatMap((v) => [v, ...(v.song ? [v.song] : [])]).map((f) => [f.key, f.bytes ?? 0])).values()].reduce((a, b) => a + b, 0);

/** A sound as the person gets it, still the song it was. */
const sealed = async (w: Work): Promise<Work> => ({ ...(await seal(w)), ...(w.song ? { song: w.song } : {}) });

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");

/** The picture, or the video's frames on one sheet with their times. */
async function look(kind: EditKind, w: Work): Promise<{ bytes: Buffer; type: string; times: number[]; cuts?: number[] } | null> {
  if (kind === "image") return { bytes: await forEye(w.bytes), type: "image/jpeg", times: [] };
  const n = Math.min(SHEET_FRAMES, Math.max(2, Math.ceil(w.seconds)));
  const [shots, cuts] = await Promise.all([frames(w.bytes, n).then((f) => f.frames), sceneCuts(w.bytes)]);
  const times = shots.map((_, i) => ((i + 0.5) * w.seconds) / n);
  const sheet = await contactSheet(shots, times.map((t, i) => `${i + 1}: ${t.toFixed(1)}s`));
  return sheet ? { bytes: sheet, type: "image/jpeg", times, cuts } : null;
}
