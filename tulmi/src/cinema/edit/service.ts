/**
 * THE EDIT DESK, RUN (docs/edit.md). A person opens something the bot made (or something of theirs), says what should change or presses a
 * tool, and gets a new version, as often as they like:
 *
 *   open     a project for it, one per thing: opening it again is the same project with all its versions
 *   change   words or tools, and files to use with them; done in the background, one edit after another, each kept before the next
 *   use      which version is shown: undo, redo and going back are this, and nothing is ever lost by them
 *   layers   the edits a version is made of, switched off and on: what our tools did is done again, what a model made is laid back
 *   study    what the editor shows of a video or a sound: its frames, its shots, its wave, its parts (study.ts)
 *   found    the words in a picture and where they are, so that one can be touched and typed over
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
import { contactSheet, frames, sceneCuts } from "../ffmpeg.js";
import { MediaError } from "../openrouter.js";
import type { Think } from "../plan.js";
import { changesTime, findWords, movesTime, planEdit, rewordSong, tellOps } from "./ask.js";
import { openVideo } from "./clips.js";
import { askStudio, doEdit, EditError, filmPicture, newSong, type Desk, type Makers } from "./made.js";
import { measure } from "./ff.js";
import { needsAi, readOp, type EditOp } from "./ops.js";
import { forEye, marked, openPicture, whatChanged } from "./pixels.js";
import { openSound, seal } from "./sounds.js";
import { active, moves, nearest, readPick, readStack, stackOf, timesIn, typedFor, under, withEdits } from "./stack.js";
import { studyOf } from "./study.js";
import type { EditFrom, EditJob, EditKind, EditRow, EditVersion, Found, OpenFrom, PendingJob, Pick as Marked, Study, Work } from "./types.js";

export { EditError } from "./made.js";

/** What the desk opens: a longer video or sound is refused in words. */
export const MAX_VIDEO_SECONDS = 10 * 60;
export const MAX_SOUND_SECONDS = 30 * 60;
/** Versions kept; past it the oldest that is neither the first nor shown goes. */
export const MAX_VERSIONS = 40;
export const MAX_PROJECTS = 200;
export const MAX_FILES = 6;
export const MAX_WORDS = 2000;
export const LIST_MAX = 50;
const AT_ONCE = 2;
const TRIES = 3;
const SHEET_FRAMES = 9;
/** The longest edge of a picture whose words are read. */
const SEEN_EDGE = 1536;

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

export interface ChangeAsk { words?: string; ops?: unknown[]; files?: string[]; /** The version it is for, when it is not the one shown. */ on?: number; /** What they marked by hand (stack.ts readPick). */ pick?: unknown; /** Two to choose from, for a song's part made again. */ takes?: number }
/** What the editor shows of a version: null while it is still being worked out. */
export interface Shown { study: Study; /** The file its frames are in. */ strip: string }

export class EditService {
  private readonly now: () => number;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly running = new Set<string>();
  private readonly spent = new Map<string, number>();
  /** By a version's file: what the editor shows of it, and the words found in it. */
  private readonly studied = new Map<string, Shown | null>();
  private readonly studying = new Map<string, Promise<unknown>>();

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
        const w = await this.opened(src).catch(() => null);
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
      await this.free(ownerId);
      row.state = "working";
      row.job = { words: next?.words ?? "", ops: [], files: [], at: 0, say: "", notes: [], opening: true, ...(next ? { next } : {}) };
    } else await this.keepVersion(row, await this.opened(src), { parent: 0, what: "The original", words: "" });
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
    await this.room(ownerId);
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
      w = await this.opened(src);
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
    const pick = readPick(o.pick, v.seconds);
    // Said first what the words are for ("Words", "New words"): they are that, and nobody has to work out what was meant.
    const typed = pick && words && !o.ops?.length ? typedFor(pick, words) : null;
    const asked = o.ops?.length ? o.ops : typed ? [typed] : [];
    let ops: EditOp[] | null = null;
    if (asked.length) {
      ops = [];
      for (const raw of asked.slice(0, 12)) {
        const r = readOp(raw, { kind: row.kind, seconds: ops.some(changesTime) ? 36_000 : v.seconds, files: files.length, studio: this.studio, song: this.freely });
        if ("why" in r) throw new EditError(r.why);
        ops.push(r.op);
      }
    } else if (!words) throw new EditError("Say what to change.");
    if (!ops || ops.some((op) => needsAi(op, row.kind))) await this.mayUseAi(ownerId);
    await this.free(ownerId);
    for (const f of files) if (!(await this.d.origin(ownerId, "upload", f))) throw new EditError("One of the files attached isn't a picture, a video or a sound of yours I can open.", 404);
    row.state = "working";
    row.error = "";
    row.reply = "";
    row.job = { words: ops ? "" : words, ops, files, at: 0, say: "", notes: [], ...(pick && !ops ? { pick } : {}), ...(o.takes === 2 && row.kind === "sound" ? { takes: 2 } : {}) };
    await this.save(row);
    void this.run(row.id, ownerId);
    return row;
  }

  /** The same thing with other edits switched on: `on` is its list of edits, a minus for one that is off. */
  async layers(ownerId: string, id: string, on: unknown): Promise<EditRow> {
    const row = await this.mine(ownerId, id);
    if (row.state === "working") throw new EditError("I'm still on the last change. It will be a moment.", 409);
    const v = this.shown(row), want = readStack(on, stackOf(v));
    if (!want) throw new EditError("Those aren't its edits any more. Open it again.", 409);
    const there = withEdits(row.versions, want.base, active(want));
    if (there) {
      // Made before: it is only shown, with the list as they left it.
      there.stack = want;
      row.head = there.n;
      row.error = row.reply = "";
      await this.save(row);
      return row;
    }
    this.canRestack(row, want.base, active(want));
    await this.free(ownerId);
    row.state = "working";
    row.error = row.reply = "";
    row.job = { words: "", ops: [], files: [], at: 0, say: "", notes: [], stack: want };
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
    await this.d.table.update({ id, owner_id: ownerId } as Partial<EditRow>, { name: n, updated_ms: this.now() } as Partial<EditRow>);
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

  /** Edits that were being made when the server stopped carry on from the last one that was kept. */
  async recover(limit = 20): Promise<number> {
    const rows = await this.d.table.select({ state: "working" } as Partial<EditRow>, { order: "updated_ms", limit });
    for (const r of rows) void this.run(r.id, r.owner_id);
    return rows.length;
  }

  /** For tests: resolves once nothing is running. */
  async settled(): Promise<void> {
    while (this.running.size > 0 || this.studying.size > 0) await new Promise((r) => setTimeout(r, 5));
  }

  // ------------------------------------------------------------------------------------------------------------- the run

  private async run(id: string, ownerId: string): Promise<void> {
    const k = `${ownerId}:${id}`;
    if (this.running.has(k)) return;
    this.running.add(k);
    try {
      await this.d.asPerson(ownerId, async () => {
        const row = await this.get(ownerId, id);
        if (!row || row.state !== "working" || !row.job) return;
        for (let tries = 1; ; tries++) {
          try {
            await (row.job.opening ? this.bring(row) : row.job.stack ? this.restack(row, row.job) : row.job.song ? this.sing(row, row.job) : row.job.motion ? this.move(row, row.job) : this.edit(row, row.job));
            return;
          } catch (err) {
            if (retryable(err) && tries < TRIES) { await this.wait(15_000 * tries); continue; }
            this.d.log?.(`[edit] failed: ${(err as Error)?.name ?? "error"}`);
            const first = row.versions.find((v) => v.n === row.job?.first);
            if (first) {
              // One of the two is there: that is what they asked for, with nothing to choose from.
              delete first.take;
              row.head = first.n;
              await this.rest(row, row.job!.say, true);
              return;
            }
            await this.stop(row, sorry(err));
            return;
          }
        }
      });
    } catch (err) {
      this.d.log?.(`[edit] could not be saved: ${(err as Error)?.name ?? "error"}`);
    } finally {
      this.running.delete(k);
      this.spent.delete(id);
    }
  }

  /** An upload of theirs made ready to edit: its first version. */
  private async bring(row: EditRow): Promise<void> {
    const src = await this.d.origin(row.owner_id, "upload", row.origin_id);
    if (!src) throw new EditError("That file is gone.");
    await this.keepVersion(row, await this.opened(src), { parent: 0, what: "The original", words: "" });
    const next = row.job?.next;
    if (!next) { await this.rest(row, ""); return; }
    row.job = { words: next.words, ops: null, files: next.files, at: 0, say: "", notes: [] };
    await this.save(row);
    await this.edit(row, row.job);
  }

  private async edit(row: EditRow, job: EditJob): Promise<void> {
    // The second of two starts where the first did.
    const first = job.first === undefined ? undefined : row.versions.find((v) => v.n === job.first);
    const base = row.versions.find((v) => v.n === (first?.parent ?? row.head)) ?? this.shown(row);
    let w: Work = await this.load(base);
    if (!job.ops) {
      const p = await planEdit(this.d.think(row.owner_id), {
        words: job.words, kind: row.kind, name: row.name, seconds: base.seconds, width: base.width, height: base.height,
        files: await Promise.all(job.files.map((_, i) => this.attached(row, job, i + 1).then((f) => ({ kind: f.kind, name: f.name, seconds: 0 })))),
        studio: this.studio, song: this.freely, versions: row.versions, head: row.head, ...(base.song?.plan && !base.song.since.some(movesTime) ? { plan: base.song.plan } : {}), look: await look(row.kind, w, job.pick).catch(() => null), ...(job.pick ? { pick: job.pick } : {}),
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
      await this.save(row);
    } else if (job.key) {
      const bytes = await this.d.files.get(job.key);
      if (bytes) w = { bytes, type: job.type!, ...(await measure(bytes, job.type!)), ...(job.inside ? { song: job.inside } : {}) }; else job.at = 0;
    }
    const desk = this.desk(row, job);
    for (; job.at < job.ops.length;) {
      // Held to the file as it is now: an edit before may have made it shorter.
      const r = readOp(job.ops[job.at], { kind: row.kind, seconds: w.seconds, files: job.files.length, studio: this.studio, song: this.freely });
      if ("why" in r) throw new EditError(r.why);
      job.ops[job.at] = r.op;
      w = await doEdit(desk, r.op, w, row.kind);
      if (w.seconds > (row.kind === "video" ? MAX_VIDEO_SECONDS : MAX_SOUND_SECONDS) + 1) throw new EditError(`That would make it longer than the ${(row.kind === "video" ? MAX_VIDEO_SECONDS : MAX_SOUND_SECONDS) / 60} minutes I can keep.`);
      job.at += 1;
      job.pending = null;
      if (job.at < job.ops.length) {
        const old = job.key;
        job.key = await this.keep(row, `work-${job.at}`, w);
        job.type = w.type;
        if (w.song) job.inside = w.song; else delete job.inside;
        await this.save(row);
        if (old && old !== job.key) await this.d.files.drop(old).catch(() => undefined);
      }
    }
    await this.keepVersion(row, row.kind === "sound" ? await sealed(w) : w, {
      parent: base.n, what: tellOps(job.ops), words: job.words, made: { ops: job.ops, files: job.files, on: base }, ...(job.first !== undefined ? { take: job.first } : {}),
    });
    if (job.takes === 2 && job.first === undefined && job.ops.some((op) => op.do === "section")) return this.again(row, job);
    if (job.first !== undefined) row.head = job.first;
    await this.rest(row, [job.say || (job.words ? "Done." : ""), ...job.notes].filter(Boolean).join(" "), true);
  }

  /** The same ask once more, so there are two to choose from. The first one is kept and shown whatever becomes of the second. */
  private async again(row: EditRow, job: EditJob): Promise<void> {
    const first = row.versions.at(-1)!;
    job.first = first.take = first.n;
    job.at = 0;
    job.pending = null;
    delete job.key; delete job.type; delete job.inside;
    await this.save(row);
    await this.edit(row, job);
  }

  /** The edits that are on, one after another, from the version already made that is nearest to them. */
  private async restack(row: EditRow, job: EditJob): Promise<void> {
    const want = job.stack!, on = active(want);
    const near = this.canRestack(row, want.base, on);
    const start = row.versions.find((v) => v.n === want.base)!;
    let w = await this.load(near.from), i = on.length - near.left.length;
    for (const n of near.left) {
      const made = row.versions.find((v) => v.n === n)!, was = under(made), now = on.slice(0, i++);
      if (made.ops!.some((op) => needsAi(op, row.kind))) {
        w = await whatChanged(await this.load(row.versions.find((v) => v.n === made.parent)!), await this.load(made), w);
        continue;
      }
      const opsOf = (list: number[]): EditOp[] => list.flatMap((m) => row.versions.find((v) => v.n === m)?.ops ?? []);
      const desk = this.desk(row, { ...job, files: made.files ?? [] });
      const same = JSON.stringify(was) === JSON.stringify(now);
      const done: EditOp[] = [];
      for (const op of made.ops!) {
        const fits = same || row.kind === "image" ? op : timesIn(op, [...opsOf(was), ...made.ops!.slice(0, done.length)], [...opsOf(now), ...done], start.seconds);
        // Nothing is left of the part it was for: it has nothing to do.
        if (!fits) continue;
        const r = readOp(fits, { kind: row.kind, seconds: w.seconds, files: made.files?.length ?? 0, studio: this.studio, song: this.freely });
        if ("why" in r) continue;
        w = await doEdit(desk, r.op, w, row.kind);
        done.push(r.op);
      }
    }
    await this.keepVersion(row, row.kind === "sound" ? await sealed(w) : w, { parent: row.head, what: "Other edits on", words: "" });
    row.versions.at(-1)!.stack = want;
    await this.rest(row, "");
  }

  /** Where to start from for these edits, or why it can't be done, in words. What a model made is never asked for (or paid for) again. */
  private canRestack(row: EditRow, base: number, on: number[]): { from: EditVersion; left: number[] } {
    const near = nearest(row.versions, base, on);
    const gone = new EditError("Those edits are too old to switch now. Go back with Undo instead.", 409);
    if (!near) throw gone;
    const geometry = (list: number[]): string => list.filter((n) => moves(row.versions.find((v) => v.n === n)?.ops)).join();
    near.left.forEach((n, i) => {
      const v = row.versions.find((x) => x.n === n);
      if (!v?.ops) throw gone;
      if (!v.ops.some((op) => needsAi(op, row.kind))) return;
      const now = on.slice(0, on.length - near.left.length + i);
      if (row.kind !== "image") throw new EditError(`"${v.what}" was made on top of that one, so they go together. Switch "${v.what}" off first.`, 409);
      if (geometry(under(v)) !== geometry(now) || moves(v.ops) || !row.versions.some((x) => x.n === v.parent)) throw new EditError(`"${v.what}" was made for the picture in that shape. Switch "${v.what}" off first.`, 409);
    });
    return near;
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
      hold: async (p: PendingJob | null) => { job.pending = p; await this.save(row); },
      lend: async (b) => {
        await this.d.files.put(lent, b.bytes, b.type);
        return { url: this.d.files.link(lent), drop: () => this.d.files.drop(lent) };
      },
      remember: async (memory) => {
        const key = await this.keep(row, `memory-${randomUUID().slice(0, 8)}`, { bytes: memory, type: "application/json" });
        (job.kept ??= []).push(key);
        await this.save(row);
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

  // ----------------------------------------------------------------------------------------------- what the editor shows

  private studyKey = (row: EditRow, v: EditVersion, of: "look" | "strip" | "words"): string => this.d.files.key(row.owner_id, row.id, `${of}-${v.n}`, of === "strip" ? "image/jpeg" : "application/json");
  private async dropStudy(row: EditRow, v: EditVersion): Promise<void> {
    this.studied.delete(v.key);
    for (const of of ["look", "strip", "words"] as const) await this.d.files.drop(this.studyKey(row, v, of)).catch(() => undefined);
  }

  /** What the editor shows of the version on show. Null while it is being worked out: the project says so when it is there. */
  async study(row: EditRow): Promise<Shown | null> {
    const v = row.versions.find((x) => x.n === row.head);
    if (!v || row.kind === "image") return null;
    const had = this.studied.get(v.key);
    if (had !== undefined) return had;
    const kept = await this.d.files.get(this.studyKey(row, v, "look")).catch(() => null);
    if (kept) {
      try { return this.remember(v.key, JSON.parse(kept.toString("utf8")) as Shown); } catch { /* written half: worked out again */ }
    }
    this.once(v.key, async () => {
      const { study, strip } = await studyOf(row.kind, await this.load(v), v.song && !v.song.since.some(movesTime) ? v.song.plan : "");
      const at = this.studyKey(row, v, "strip");
      if (strip) await this.d.files.put(at, strip, "image/jpeg");
      const out: Shown = { study, strip: strip ? at : "" };
      await this.d.files.put(this.studyKey(row, v, "look"), Buffer.from(JSON.stringify(out)), "application/json");
      this.remember(v.key, out);
      this.d.publish(row.owner_id, row);
    }, () => this.remember(v.key, null));
    return null;
  }

  /** The words in the picture on show. Read by a model once for each version, and kept. */
  async found(ownerId: string, id: string): Promise<Found[]> {
    const row = await this.mine(ownerId, id), v = this.shown(row);
    if (row.kind !== "image") throw new EditError("Only a picture's words can be typed over.");
    const at = this.studyKey(row, v, "words"), kept = await this.d.files.get(at).catch(() => null);
    if (kept) { try { return JSON.parse(kept.toString("utf8")) as Found[]; } catch { /* read again */ } }
    await this.mayUseAi(ownerId);
    const bytes = await forEye((await this.load(v)).bytes, SEEN_EDGE), k = Math.min(1, SEEN_EDGE / Math.max(v.width, v.height));
    const r = await this.d.asPerson(ownerId, () => findWords(this.d.think(ownerId), { bytes, type: "image/jpeg", width: Math.round(v.width * k), height: Math.round(v.height * k) }));
    await this.d.charge(ownerId, r.usd);
    await this.d.files.put(at, Buffer.from(JSON.stringify(r.found)), "application/json");
    return r.found;
  }

  /** Those words, if they were read before: null until then. Asks no model. */
  async wordsRead(row: EditRow): Promise<Found[] | null> {
    const v = row.versions.find((x) => x.n === row.head);
    if (!v || row.kind !== "image") return null;
    const kept = await this.d.files.get(this.studyKey(row, v, "words")).catch(() => null);
    try { return kept ? (JSON.parse(kept.toString("utf8")) as Found[]) : null; } catch { return null; }
  }

  private remember<T extends Shown | null>(key: string, x: T): T {
    this.studied.set(key, x);
    if (this.studied.size > 300) this.studied.delete(this.studied.keys().next().value!);
    return x;
  }
  private once(key: string, work: () => Promise<void>, failed: () => void): void {
    if (this.studying.has(key)) return;
    this.studying.set(key, work().catch((err) => { failed(); this.d.log?.(`[edit] could not be studied: ${(err as Error)?.name ?? "error"}`); }).finally(() => this.studying.delete(key)));
  }

  private async room(ownerId: string): Promise<void> {
    const all = await this.d.table.select({ owner_id: ownerId } as Partial<EditRow>, { order: "updated_ms", limit: MAX_PROJECTS });
    if (all.length < MAX_PROJECTS) return;
    // A picture or a film only looked at here holds nothing of theirs that isn't kept elsewhere: the oldest of those makes way.
    const spare = all.find((r) => r.state === "ready" && r.versions.length <= 1 && (r.origin_kind === "picture" || r.origin_kind === "film"));
    if (!spare) throw new EditError("You have as many edits as I can keep. Delete one you no longer need.", 409);
    await this.dropAll(spare);
    await this.d.table.remove({ id: spare.id, owner_id: ownerId } as Partial<EditRow>);
  }

  /** What is edited, as the desk works on it. */
  private async opened(src: Origin): Promise<Work> {
    const w = src.kind === "image" ? await openPicture(src.bytes, src.type) : src.kind === "video" ? await openVideo(src, src.ours) : await seal(await openSound(src));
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
  private async keepVersion(row: EditRow, w: Work, o: { parent: number; what: string; words: string; made?: { ops: EditOp[]; files: string[]; on: EditVersion }; take?: number }): Promise<void> {
    const n = Math.max(0, ...row.versions.map((v) => v.n)) + 1;
    const key = await this.keep(row, `v${n}`, w);
    row.versions.push({ n, parent: o.parent, key, type: w.type, seconds: Math.round(w.seconds * 100) / 100, width: w.width, height: w.height, what: o.what, words: o.words, at: this.now(), ...(w.song ? { song: w.song } : {}),
      ...(o.made ? { ops: o.made.ops, ...(o.made.files.length ? { files: o.made.files } : {}), stack: { base: stackOf(o.made.on).base, on: [...stackOf(o.made.on).on, n] } } : {}), ...(o.take ? { take: o.take } : {}) });
    row.head = n;
    while (row.versions.length > MAX_VERSIONS) {
      const could = row.versions.filter((v) => v.n !== row.versions[0]!.n && v.n !== o.parent && v.n !== n);
      // One the shown version is not made of, while there is one.
      const s = stackOf(row.versions.at(-1)!), used = new Set([s.base, ...s.on.map(Math.abs)]);
      const old = could.find((v) => !used.has(v.n)) ?? could[0]!;
      row.versions = row.versions.filter((v) => v !== old).map((v) => {
        const next = { ...v };
        // What was made of it, or from it by a model, is where a line of edits starts from now on.
        if (v.stack && (v.stack.base === old.n || v.stack.on.some((m) => Math.abs(m) === old.n))) delete next.stack;
        if (v.parent === old.n) { next.parent = old.parent; if (v.ops?.some((op) => needsAi(op, row.kind))) delete next.ops; }
        return next;
      });
      await this.dropStudy(row, old);
      const still = new Set(editKeysOf(row));
      for (const k of [old.key, old.song?.key]) if (k && !still.has(k)) await this.d.files.drop(k).catch(() => undefined);
    }
  }

  private async save(row: EditRow): Promise<void> {
    row.updated_ms = this.now();
    await this.d.table.update({ id: row.id, owner_id: row.owner_id } as Partial<EditRow>, {
      state: row.state, head: row.head, versions: row.versions, job: row.job, reply: row.reply, error: row.error, paise: row.paise, origin_key: row.origin_key, updated_ms: row.updated_ms,
    } as Partial<EditRow>);
    this.d.publish(row.owner_id, row);
  }

  /** The go is over: the half-finished work goes, the project is ready for the next. */
  private async rest(row: EditRow, reply: string, made = false): Promise<void> {
    const mine = editKeysOf(row);
    row.job = null;
    row.state = "ready";
    row.reply = reply.slice(0, 600);
    row.error = "";
    await this.save(row);
    const still = new Set(editKeysOf(row));
    for (const k of mine) if (!still.has(k)) await this.d.files.drop(k).catch(() => undefined);
    // Lent by a server that stopped before it could take it back.
    if (row.kind === "video") await this.d.files.drop(this.lentKey(row)).catch(() => undefined);
    if (made) await this.d.notify?.(row.owner_id, { title: "Your edit is ready", body: row.name, editId: row.id }).catch(() => undefined);
  }

  private async stop(row: EditRow, why: string): Promise<void> {
    await this.rest(row, "");
    row.error = why.slice(0, 400);
    await this.save(row);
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
    for (const v of row.versions) await this.dropStudy(row, v);
    await this.d.files.drop(this.d.files.key(row.owner_id, row.id, "lent", "video/mp4")).catch(() => undefined);
  }
}

/** Every file a project keeps, for deleting it. */
export const editKeysOf = (row: Pick<EditRow, "versions" | "job">): string[] =>
  [...new Set([...row.versions.flatMap((v) => [v.key, v.song?.key]), row.job?.key, ...(row.job?.kept ?? [])].filter((k): k is string => !!k))];

/** A sound as the person gets it, still the song it was. */
const sealed = async (w: Work): Promise<Work> => ({ ...(await seal(w)), ...(w.song ? { song: w.song } : {}) });

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");

/** What the reader is shown: the picture, or the video's frames on one sheet with their times. A sound has nothing to see. */
async function look(kind: EditKind, w: Work, pick?: Marked): Promise<{ bytes: Buffer; type: string; times: number[]; cuts?: number[] } | null> {
  if (kind === "sound") return null;
  if (kind === "image") return { bytes: await forEye(pick?.area ? await marked(w.bytes, w.width, w.height, pick.area, { x: 0, y: 0, width: w.width, height: w.height }) : w.bytes), type: "image/jpeg", times: [] };
  const n = Math.min(SHEET_FRAMES, Math.max(2, Math.ceil(w.seconds)));
  const [shots, cuts] = await Promise.all([frames(w.bytes, n).then((f) => f.frames), sceneCuts(w.bytes)]);
  const times = shots.map((_, i) => ((i + 0.5) * w.seconds) / n);
  const sheet = await contactSheet(shots, times.map((t, i) => `${i + 1}: ${t.toFixed(1)}s`));
  return sheet ? { bytes: sheet, type: "image/jpeg", times, cuts } : null;
}
