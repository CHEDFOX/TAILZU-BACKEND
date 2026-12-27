/**
 * WHAT IS KEPT OF A VIDEO CALL (docs/talk-door.md "After the call"): once it is over it is a row on Activities, and its page says what it came to.
 *
 *   keep(userId, call)            the call is over: its pictures and its words are kept at once, and it is written up in the background
 *   get / list / remove           the person's own, for the screens
 *   file(key)                     one picture's bytes, behind its signed link
 *   sweep()                       what is past KEEP_DAYS goes, pictures and all
 *   forAccountDelete(userId)      everything of theirs
 *
 * THE PICTURES THAT MATTER ARE THE ONES X0 LOOKED AT: what the person showed it, and what the camera saw when it asked to see. The camera's other
 * pictures, one every few seconds, are never kept. The same view looked at twice is one picture (`alike`).
 *
 * WHAT WAS SAID is the person's words as they were heard and X0's as it said them, in the order they were said, with the steps it put on the screen.
 * A call where nobody said or showed anything leaves nothing.
 *
 * THE WRITE-UP (src/talk/callRead.ts, role call_read, the cheap tier) is a headline, a few lines and what is left to do. It is a help, never a dependency: with no AI
 * permission, no model or no answer, the pictures and the words stand by themselves. It runs as the person and goes on their meter. Nothing is logged of
 * what was said or seen.
 */
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { COMMON, inFolder, run } from "../cinema/ffmpeg.js";
import { callPicKey, MEDIA_PATH, signMedia } from "../cinema/media.js";
import { oneLine } from "../code/work/model.js";
import { TOPIC } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import { blobStoreFromConfig, MemoryBlobStore, type BlobStore } from "../media/blob.js";
import { imageSize } from "../media/strip.js";
import { publicOrigin } from "../media/link.js";
import { table, type Table } from "./rows.js";
import { writeUpCall } from "../talk/callRead.js";
import type { Guide } from "./talkLiveWords.js";

/** One thing that happened, `at` seconds into the call: words said, a picture looked at (its number in `pics`), steps put on the screen. */
export type CallBeat = { at: number; who: "me" | "x0"; text: string } | { at: number; pic: number } | { at: number; guide: Guide };
export interface CallPic { key: string; at: number; /** They showed it; else X0 asked to see. */ shown: boolean; /** What X0 asked to see. */ asked?: string; /** Its size, where it could be read. */ w?: number; h?: number }
export interface CallNotes { headline: string; summary: string; next: string[] }
export type CallState = "writing" | "ready";

export interface CallRow {
  [k: string]: unknown;
  id: string; user_id: string; state: CallState; seconds: number; pics: CallPic[]; beats: CallBeat[]; notes: CallNotes | null; created_ms: number; updated_ms: number;
}
/** As the screens have it: a picture is its address, which opens without a sign-in for a day. */
export interface CallView {
  id: string; state: CallState; seconds: number; at: number; updatedAt: number; beats: CallBeat[]; notes: CallNotes | null;
  pics: Array<Omit<CallPic, "key"> & { url: string }>;
}

/** A call as the live conversation hands it over. Its pictures are still in memory. */
export interface CallHeard { id?: string; startedAt: number; seconds: number; beats: CallBeat[]; pics: Array<Omit<CallPic, "key"> & { jpeg: Buffer }> }

/** The most of a call that is kept. */
export const CALL_PICS_MAX = 24, CALL_BEATS_MAX = 400;
const BEAT_MAX = 2_000;
/** As long as Activities shows it. */
export const KEEP_DAYS = 30;
/** A write-up that has not come by now will not: the server that was making it is gone. */
export const WRITING_MS = 5 * 60_000;

/** The kept calls' door (routes/bots/talkLive.ts): DELETE <this>/:id. */
export const TALK_CALLS = "/v1/botsapp/talk/calls";
/** Where a call's picture opens (routes/bots/talkLive.ts): signed as every private file's link is. */
export const CALL_PIC_PATH = `${TALK_CALLS}/pic/`;
export const callPicUrl = (key: string, now?: number): string => `${publicOrigin()}${signMedia(key, now === undefined ? {} : { now }).replace(MEDIA_PATH, CALL_PIC_PATH)}`;

const ID = /^[0-9a-f-]{36}$/i;

/** A picture in 64 marks: which of its neighbours is the lighter. Two of the same view differ in few of them. Null when it cannot be read. */
export async function markOfPicture(jpeg: Buffer): Promise<string | null> {
  return inFolder(async (dir) => {
    const src = join(dir, "in.jpg"), out = join(dir, "out.gray");
    await writeFile(src, jpeg);
    const r = await run("ffmpeg", [...COMMON, "-i", src, "-vf", "scale=9:8:flags=area,format=gray", "-f", "rawvideo", "-frames:v", "1", "-y", out], 15_000);
    if (r.code !== 0) return null;
    const px = await readFile(out);
    if (px.length < 72) return null;
    let bits = "";
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) bits += px[y * 9 + x]! > px[y * 9 + x + 1]! ? "1" : "0";
    return bits;
  }).catch(() => null);
}
/** So few marks apart, it is the same view. */
const ALIKE = 6;
export const alike = (a: string | null, b: string | null): boolean => !!a && !!b && [...a].reduce((n, c, i) => n + (c === b[i] ? 0 : 1), 0) <= ALIKE;

export interface CallKeepDeps {
  rows?: Table<CallRow>;
  blobs?: BlobStore | null;
  now?: () => number;
  /** The write-up, and what a picture looks like in short. Tests stand in for them. */
  write?: (userId: string, r: CallRow) => Promise<CallNotes | null>;
  mark?: (jpeg: Buffer) => Promise<string | null>;
  publish?: (userId: string, topics: string[]) => void;
}

export class CallKeep {
  private readonly rows: Table<CallRow>;
  private readonly blobs: BlobStore;
  private readonly now: () => number;

  constructor(private readonly d: CallKeepDeps = {}) {
    this.rows = d.rows ?? table<CallRow>("video_calls");
    this.blobs = d.blobs ?? blobStoreFromConfig() ?? new MemoryBlobStore();
    this.now = d.now ?? Date.now;
  }

  private tell(userId: string): void {
    try { (this.d.publish ?? livePublish)(userId, [TOPIC.activity]); } catch { /* a hint lost */ }
  }

  private view(r: CallRow): CallView {
    const { pics, ...rest } = { id: r.id, seconds: r.seconds, at: r.created_ms, updatedAt: r.updated_ms, beats: r.beats ?? [], notes: r.notes ?? null, pics: r.pics ?? [] };
    return {
      ...rest, state: r.state === "writing" && this.now() - r.updated_ms < WRITING_MS ? "writing" : "ready",
      pics: pics.map(({ key, ...p }) => ({ url: callPicUrl(key, this.now()), ...p })),
    };
  }

  private async mine(userId: string, id: string): Promise<CallRow | null> {
    return ID.test(id) ? (await this.rows.select({ id, user_id: userId } as Partial<CallRow>, { limit: 1 }))[0] ?? null : null;
  }

  /**
   * The call is over. Its id, or null: there was nothing to keep. `call.id`: a call carried on after a pause, which stays one call.
   * Resolves once it is kept; the write-up comes after (`written` for the tests and a server that is closing).
   */
  async keep(userId: string, call: CallHeard): Promise<{ id: string; written: Promise<void> } | null> {
    const before = call.id ? await this.mine(userId, call.id) : null;
    const id = before?.id ?? randomUUID(), at = this.now();
    const late = before?.seconds ?? 0;
    const pics: CallPic[] = [...(before?.pics ?? [])];
    // Each picture's number here, by its number in the call. The same view twice is the first of the two.
    const where = new Map<number, number>();
    let last: { mark: string | null; to: number } | null = null;
    for (const [i, p] of call.pics.entries()) {
      const mark = await (this.d.mark ?? markOfPicture)(p.jpeg);
      if (last && alike(last.mark, mark)) { where.set(i, last.to); continue; }
      if (pics.length >= CALL_PICS_MAX) continue;
      const key = callPicKey(userId, id, pics.length);
      // A picture that could not be kept is a gap, never a call lost.
      if (!(await this.blobs.put(key, p.jpeg, "image/jpeg").then(() => true, () => false))) continue;
      where.set(i, pics.length);
      last = { mark, to: pics.length };
      let size: { width: number; height: number } | null = null;
      try { size = imageSize(p.jpeg, "jpeg"); } catch { /* drawn as most are */ }
      pics.push({ key, at: late + p.at, shown: p.shown, ...(p.asked ? { asked: oneLine(p.asked, 160) } : {}), ...(size && size.width > 0 && size.height > 0 ? { w: size.width, h: size.height } : {}) });
    }
    const seen = new Set<number>();
    const beats = [...(before?.beats ?? []), ...call.beats.flatMap((b): CallBeat[] => {
      const when = late + b.at;
      if ("text" in b) { const words = b.text.replace(/\s+/g, " ").trim().slice(0, BEAT_MAX); return words ? [{ at: when, who: b.who, text: words }] : []; }
      if ("guide" in b) return [{ at: when, guide: b.guide }];
      const to = where.get(b.pic);
      if (to === undefined || seen.has(to)) return [];
      seen.add(to);
      return [{ at: when, pic: to }];
    }).sort((a, b) => a.at - b.at)].slice(-CALL_BEATS_MAX);
    // X0 saying hello to nobody is not a call.
    if (!pics.length && !beats.some((b) => "text" in b && b.who === "me")) return null;
    // Carried on, and nobody said or showed a thing: it is what it was.
    if (before && !call.pics.length && !call.beats.some((b) => "text" in b && b.who === "me")) return { id, written: Promise.resolve() };
    const row: CallRow = {
      id, user_id: userId, state: "writing", seconds: late + Math.round(call.seconds), pics, beats, notes: before?.notes ?? null,
      created_ms: before?.created_ms ?? call.startedAt, updated_ms: at,
    };
    await this.rows.upsert(row, ["id"]);
    this.tell(userId);
    return { id, written: this.finish(row) };
  }

  private async finish(r: CallRow): Promise<void> {
    const notes = await (this.d.write ?? writeUpCall)(r.user_id, r).catch(() => null);
    // Only what this one read: carried on meanwhile, the call is written up again by its own end. Deleted, it stays so.
    const n = await this.rows.update({ id: r.id, user_id: r.user_id, updated_ms: r.updated_ms } as Partial<CallRow>, { state: "ready", ...(notes ? { notes } : {}) } as Partial<CallRow>).catch(() => 0);
    if (n) this.tell(r.user_id);
  }

  async get(userId: string, id: string): Promise<CallView | null> {
    const r = await this.mine(userId, id);
    return r ? this.view(r) : null;
  }

  async list(userId: string, limit = 20): Promise<CallView[]> {
    return (await this.rows.select({ user_id: userId } as Partial<CallRow>, { order: "created_ms", desc: true, limit })).map((r) => this.view(r));
  }

  file(key: string): Promise<Buffer | null> { return this.blobs.get(key); }

  private async drop(r: CallRow): Promise<boolean> {
    // The pictures first: a row that is gone names none of them any more.
    for (const p of r.pics ?? []) await this.blobs.delete(p.key);
    return (await this.rows.remove({ id: r.id, user_id: r.user_id } as Partial<CallRow>)) > 0;
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const r = await this.mine(userId, id);
    if (!r || !(await this.drop(r))) return false;
    this.tell(userId);
    return true;
  }

  /** What Activities no longer shows is not kept either. How many went. */
  async sweep(): Promise<number> {
    const old = (await this.rows.select({}, { order: "created_ms", limit: 200 })).filter((r) => this.now() - r.created_ms > KEEP_DAYS * 86_400_000);
    let n = 0;
    for (const r of old) if (await this.drop(r).catch(() => false)) n += 1;
    return n;
  }

  async forAccountDelete(userId: string): Promise<void> {
    for (const r of await this.rows.select({ user_id: userId } as Partial<CallRow>)) await this.drop(r);
  }
}

let shared: CallKeep | null = null;
/** The server's. */
export function callKeep(): CallKeep { return (shared ??= new CallKeep()); }
/** Tests: one of their own (null: a fresh one next time). */
export function setCallKeep(k: CallKeep | null): void { shared = k; }
