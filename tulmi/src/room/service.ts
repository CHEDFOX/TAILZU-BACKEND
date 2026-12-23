/**
 * A MEETING IN THE ROOM (docs/room.md): the person says what it is about, the phone records it in parts, and once it ends X0 hears who said
 * what, guesses how each voice sounds, and says what it makes of it, in its own voice. Then a push, and the meeting's page.
 *
 *   start(userId, situation)            a new meeting, recording
 *   keepPart(userId, id, audio, format) one part the phone recorded (POST /v1/transcribe-clean with language "room:<id>", routes/writing/
 *                                       transcribe.ts: the app in people's hands records ten minutes at a time and sends each part there);
 *                                       kept until the meeting has been read
 *   end(userId, id)                     recording over: read in the background (readNow), a push when it is done
 *   get / list / remove                 the person's own, for the screens
 *
 * THE SOUND IS NOT KEPT. Each part is held (R2 when there is a bucket, else this process's memory) only until the meeting has been read, then
 * deleted; the row keeps the transcript, the speakers and the reading. Every model call runs as the person and goes on their meter. Nothing
 * said is logged.
 */
import { createHash, randomUUID } from "node:crypto";
import { table, type Table } from "../botsBots/rows.js";
import { blobKey, blobStoreFromConfig, type BlobStore } from "../media/blob.js";
import { asPerson } from "../privacy/aiGate.js";
import { chargedTo } from "../usage/cost.js";
import { pushEngine } from "../push/index.js";
import { livePublish } from "../live/writes.js";
import { botTopic } from "../live/topics.js";
import { hear, joinParts, readMeeting, voices, READ_CAP_PAISE, ROOM_MAX_SECONDS, type MeetingRead, type Speaker, type Turn } from "./read.js";

export type RoomState = "recording" | "reading" | "read" | "failed";
export interface RoomPart { key: string; format: string; bytes: number; at: number }
export interface RoomRow {
  [k: string]: unknown;
  id: string; user_id: string; situation: string; state: RoomState; parts: RoomPart[]; seconds: number;
  speakers: Speaker[]; turns: Turn[]; reading: MeetingRead | null; reason: string; created_ms: number; updated_ms: number;
}
/** What the screens are given of a meeting. */
export interface RoomView {
  id: string; situation: string; state: RoomState; parts: number; seconds: number; at: number; updatedAt?: number;
  speakers: Speaker[]; turns: Turn[]; reading: MeetingRead | null; reason: string;
}

/** The most parts one meeting takes: ten minutes each, so two hours. */
export const PARTS_MAX = 12;
/** A meeting still "recording" this long after it began is taken as abandoned: no more parts. */
const RECORDING_MS = 3 * 3_600_000;
const SITUATION_MAX = 2000;
/** The topic the room's screens listen to. */
export const ROOM_TOPIC = botTopic("room");

const viewOf = (r: RoomRow): RoomView => ({
  id: r.id, situation: r.situation, state: r.state, parts: r.parts.length, seconds: r.seconds, at: r.created_ms, updatedAt: r.updated_ms,
  speakers: r.speakers ?? [], turns: r.turns ?? [], reading: r.reading ?? null, reason: r.reason ?? "",
});

/** The sound of a part kept for this process alone, when there is no bucket. Bounded: the oldest go first. */
class MemoryParts implements BlobStore {
  private readonly m = new Map<string, Buffer>();
  async put(key: string, data: Buffer): Promise<void> {
    this.m.set(key, Buffer.from(data));
    while (this.m.size > 200) this.m.delete(this.m.keys().next().value!);
  }
  async get(key: string): Promise<Buffer | null> { return this.m.get(key) ?? null; }
  async delete(key: string): Promise<void> { this.m.delete(key); }
}

export interface RoomDeps {
  rows?: Table<RoomRow>;
  blobs?: BlobStore | null;
  now?: () => number;
  /** The reading, after the recording: tests stand in for it. */
  read?: (row: RoomRow) => Promise<Pick<RoomRow, "seconds" | "speakers" | "turns" | "reading">>;
  notify?: (userId: string, msg: { kind: "inperson_ready" | "inperson_failed"; key: string; vars: Record<string, string>; data: Record<string, string> }) => Promise<unknown>;
  publish?: (userId: string, topics: string[]) => void;
  log?: { warn(o: object, m: string): void };
}

export class Room {
  private readonly rows: Table<RoomRow>;
  private readonly blobs: BlobStore;
  private readonly now: () => number;
  private readonly reading = new Set<string>();

  constructor(private readonly d: RoomDeps = {}) {
    this.rows = d.rows ?? table<RoomRow>("room_meetings");
    this.blobs = d.blobs ?? blobStoreFromConfig() ?? new MemoryParts();
    this.now = d.now ?? Date.now;
  }

  private async mine(userId: string, id: string): Promise<RoomRow | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    return (await this.rows.select({ id, user_id: userId } as Partial<RoomRow>, { limit: 1 }))[0] ?? null;
  }

  async start(userId: string, situation: string): Promise<RoomView> {
    const at = this.now();
    const row: RoomRow = {
      id: randomUUID(), user_id: userId, situation: String(situation ?? "").replace(/\s+/g, " ").trim().slice(0, SITUATION_MAX),
      state: "recording", parts: [], seconds: 0, speakers: [], turns: [], reading: null, reason: "", created_ms: at, updated_ms: at,
    };
    await this.rows.insert(row);
    return viewOf(row);
  }

  /** One recorded part, in order. False: not theirs, not recording any more, or the meeting is full. */
  async keepPart(userId: string, id: string, audio: Buffer, format: string): Promise<boolean> {
    const r = await this.mine(userId, id);
    if (!r || r.state !== "recording" || r.parts.length >= PARTS_MAX || this.now() - r.created_ms > RECORDING_MS) return false;
    const sha = createHash("sha256").update(audio).digest("hex");
    const key = blobKey(userId, sha, `.room.${/^[a-z0-9]{2,5}$/.test(format) ? format : "m4a"}`);
    await this.blobs.put(key, audio, `audio/${format}`);
    const parts = [...r.parts, { key, format, bytes: audio.length, at: this.now() }];
    await this.rows.update({ id, user_id: userId } as Partial<RoomRow>, { parts, updated_ms: this.now() } as Partial<RoomRow>);
    return true;
  }

  /** The recording is over: read now, in the background. The view as it is, "reading" (or "failed" with nothing to read). */
  async end(userId: string, id: string): Promise<RoomView | null> {
    const r = await this.mine(userId, id);
    if (!r) return null;
    if (r.state !== "recording") return viewOf(r);
    if (!r.parts.length) {
      await this.rows.update({ id, user_id: userId } as Partial<RoomRow>, { state: "failed", reason: "Nothing was recorded.", updated_ms: this.now() } as Partial<RoomRow>);
      return viewOf({ ...r, state: "failed", reason: "Nothing was recorded." });
    }
    await this.rows.update({ id, user_id: userId } as Partial<RoomRow>, { state: "reading", updated_ms: this.now() } as Partial<RoomRow>);
    const row = { ...r, state: "reading" as const };
    void this.readNow(row).catch(() => undefined);
    return viewOf(row);
  }

  /** Read one meeting, once at a time: hear it, guess the voices, think about it; keep it; delete the sound; tell the person. */
  async readNow(r: RoomRow): Promise<void> {
    if (this.reading.has(r.id)) return;
    this.reading.add(r.id);
    const done = async (patch: Partial<RoomRow>, ok: boolean, why = ""): Promise<void> => {
      // The sound goes first, either way: it was only kept to be read, and "read" means it is gone.
      for (const p of r.parts) await this.blobs.delete(p.key).catch(() => undefined);
      await this.rows.update({ id: r.id, user_id: r.user_id } as Partial<RoomRow>, { ...patch, updated_ms: this.now() } as Partial<RoomRow>);
      try { (this.d.publish ?? livePublish)(r.user_id, [ROOM_TOPIC]); } catch { /* a hint lost */ }
      const title = r.situation ? r.situation.slice(0, 60) : "Your meeting";
      const notify = this.d.notify ?? (async (u, m) => pushEngine()?.notify(u, m as never));
      await notify(r.user_id, ok
        ? { kind: "inperson_ready", key: `${r.id}:read`, vars: { title }, data: { m: r.id } }
        : { kind: "inperson_failed", key: `${r.id}:failed`, vars: { title, why: why || "something went wrong" }, data: { m: r.id } }).catch(() => undefined);
    };
    try {
      const got = await (this.d.read ?? ((row) => this.hearAndRead(row)))(r);
      await done({ state: "read", ...got, reason: "" }, true);
    } catch (err) {
      const why = (err as Error)?.message === "room_nothing_heard" ? "I couldn't hear anyone speaking." : "the recording couldn't be read.";
      this.d.log?.warn({ err: (err as Error)?.name }, "room: read failed");
      await done({ state: "failed", reason: why }, false, why);
    } finally {
      this.reading.delete(r.id);
    }
  }

  private async hearAndRead(r: RoomRow): Promise<Pick<RoomRow, "seconds" | "speakers" | "turns" | "reading">> {
    const parts: Array<{ bytes: Buffer; ext: string }> = [];
    for (const p of r.parts) {
      const bytes = await this.blobs.get(p.key);
      if (bytes) parts.push({ bytes, ext: p.format });
    }
    if (!parts.length) throw new Error("room_nothing_heard");
    return asPerson(r.user_id, () => chargedTo(r.user_id, "room", async () => {
      const { audio, seconds } = await joinParts(parts);
      const heard = await hear(audio);
      if (!heard || !heard.turns.length) throw new Error("room_nothing_heard");
      const speakers = await voices(audio, heard.raw);
      const reading = await readMeeting({ userId: r.user_id, budget: { maxPaise: READ_CAP_PAISE } }, {
        situation: r.situation, speakers, turns: heard.turns, seconds: Math.min(seconds, ROOM_MAX_SECONDS),
      });
      return { seconds: Math.min(seconds, ROOM_MAX_SECONDS), speakers, turns: heard.turns, reading };
    }));
  }

  async get(userId: string, id: string): Promise<RoomView | null> {
    const r = await this.mine(userId, id);
    return r ? viewOf(r) : null;
  }

  async list(userId: string, limit = 20): Promise<RoomView[]> {
    return (await this.rows.select({ user_id: userId } as Partial<RoomRow>, { order: "created_ms", desc: true, limit })).map(viewOf);
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const r = await this.mine(userId, id);
    if (!r) return false;
    for (const p of r.parts) await this.blobs.delete(p.key).catch(() => undefined);
    return (await this.rows.remove({ id, user_id: userId } as Partial<RoomRow>)) > 0;
  }
}

let shared: Room | null = null;
/** The server's. */
export function room(): Room { return (shared ??= new Room()); }
/** Tests: one of their own (null: a fresh one next time). */
export function setRoom(r: Room | null): void { shared = r; }

/** "room:<id>" from the recording's language field: the part of which meeting it is. Null when it is no such thing. */
export function roomPartOf(language: unknown): string | null {
  const m = /^room:([0-9a-f-]{36})$/i.exec(String(language ?? ""));
  return m ? m[1]!.toLowerCase() : null;
}
