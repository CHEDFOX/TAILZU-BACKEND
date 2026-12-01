/**
 * THE WATCH CHECK, RUN: ONE PERSON'S VIDEO, FROM THE UPLOAD TO THE SCORE, THE CURVE AND THE ADVICE.
 *
 *   start(owner, mediaId, words)   a row in watch_checks ('working'), then, without waiting:
 *     1. READ      the upload's bytes from the media store (theirs only), a video of 3 minutes at most
 *     2. WATCH     the media worker scores it and cuts it into 3-second stretches, one picture each (media-worker/app/watch.py; a CPU)
 *     3. DESCRIBE  a vision model says what each stretch shows, one plain sentence each (ask.ts describe)
 *     4. ATTEND    the worker's brain model reads those sentences: a viewer's attention through the video, 0-100 a stretch
 *     5. ADVISE    a cheap model writes two sentences and up to four changes (ask.ts advise); when it cannot, a plain line from the numbers
 *   then 'done' with the result, or 'failed' with a sentence for the person. Each step is published on the person's live topic, so the
 *   screen moves as it goes.
 *
 * The engagement score (how well it is likely to hold people, from SnapUGC) is shown only while WATCH_ENGAGEMENT is true: the terms of the
 * data it was trained on are not settled (docs/watch-check.md). Off, the curve and the advice still come, and the advice is not told it.
 *
 * Nothing of a person's leaves for a model while they have said no to AI (deps.allowed). A check that was still working when the server
 * stopped is marked failed when it starts again (recover).
 */
import { randomUUID } from "node:crypto";
import type { Table } from "../../botsBots/rows.js";
import type { AttentionRead, WatchRead } from "../../media/worker.js";
import { adviceUser, fallbackSummary, readCurve, type Advice, type CurveRead, type Stretch } from "./read.js";
import { ASK_AFTER_MS, readOutcome, type Outcome } from "./learn.js";

export const WATCH_TOPIC = "cinema.watch";
export const WORDS_MAX = 2000;
export const LIST_MAX = 20;
export type WatchStep = "reading" | "watching" | "describing" | "attending" | "advising";

export interface WatchResult {
  duration: number;
  engagement: { percentile: number; model: string } | null;
  curve: CurveRead;
  stretches: Stretch[];
  advice: Advice;
  sound: { hasAudio: boolean; silentShare: number | null };
  models: { attention: string };
}

export interface WatchRow {
  [k: string]: unknown;
  id: string;
  owner_id: string;
  media_id: string;
  name: string;
  words: string;
  state: "working" | "done" | "failed";
  step: string;
  result: WatchResult | null;
  error: string;
  created_ms: number;
  done_ms: number;
  /** What the worker read from the video, to learn from (learn.ts); null until it is read. */
  features: string | null;
  /** What its creator said about how it did once posted (learn.ts); null until asked and answered. */
  outcome: Outcome | null;
  /** The filmstrip's picture keys, one for each stretch, as soon as the video is read (the page shows them while the rest runs). */
  thumbs: string[] | null;
}

/** Whether a check's page asks its creator how the video did: done, two days on, not yet answered or skipped. */
export const asksOutcome = (r: Pick<WatchRow, "state" | "outcome" | "done_ms">, now: number): boolean =>
  r.state === "done" && !r.outcome && r.done_ms > 0 && now - r.done_ms >= ASK_AFTER_MS;

export interface WatchDeps {
  table: Table<WatchRow>;
  /** The upload's bytes and name, if it is this person's and a video. */
  video(ownerId: string, mediaId: string): Promise<{ data: Buffer; name: string } | null>;
  worker: { watch(data: Buffer, words: string): Promise<WatchRead>; attention(captions: string[][]): Promise<AttentionRead>; watchReady?(): Promise<boolean> } | null;
  describe(ownerId: string, pictures: string[], words: string): Promise<string[]>;
  advise(ownerId: string, user: string, duration: number): Promise<Advice | null>;
  publish(ownerId: string, row: WatchRow): void;
  engagementOn(): boolean;
  /** The app's own engagement model on a video's features (learn.ts), or null while it has none that earned it. Shown whatever the switch. */
  appScore?(features: string | null): Promise<{ percentile: number; model: string } | null>;
  /** Where the filmstrip's small pictures are kept (the cinema bot's files), and the key of one. Without it, no filmstrip. */
  files?: { put(key: string, data: Buffer, type: string): Promise<void>; delete(key: string): Promise<void>; key(ownerId: string, checkId: string, k: number): string };
  allowed(ownerId: string): Promise<boolean>;
  now?: () => number;
}

export class WatchError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const sorry = (e: unknown): string => {
  const m = (e as { message?: unknown } | null)?.message;
  // The media worker's messages are written for a person (media/worker.ts); anything else is not shown.
  return (e as { name?: string } | null)?.name === "MediaError" && typeof m === "string" && m ? m.slice(0, 280) : "I couldn't check that video just now. Try again in a moment.";
};

export class WatchCheck {
  private readonly now: () => number;
  private readonly running = new Set<string>();

  constructor(private readonly d: WatchDeps) {
    this.now = d.now ?? Date.now;
  }

  private readyAt = -Infinity;
  private readyWas = false;

  /**
   * Whether a check can run here: a worker, and one whose image has the watch check (an older image answers /v1/watch with 404,
   * and the server is deployed apart from the worker). Asked of the worker at most once a minute.
   */
  async ready(): Promise<boolean> {
    const w = this.d.worker;
    if (!w) return false;
    if (!w.watchReady) return true;
    if (this.now() - this.readyAt < 60_000) return this.readyWas;
    this.readyWas = await w.watchReady().catch(() => false);
    this.readyAt = this.now();
    return this.readyWas;
  }

  async start(ownerId: string, mediaId: string, words: string): Promise<WatchRow> {
    if (!(await this.ready())) throw new WatchError("Video checks are not set up on this server yet.", 503);
    if (!(await this.d.allowed(ownerId))) throw new WatchError("You've turned AI off, so I can't watch videos for you.", 403);
    if ([...this.running].some((k) => k.startsWith(`${ownerId}:`))) throw new WatchError("One check at a time: the last one is still going.", 429);
    const video = await this.d.video(ownerId, mediaId);
    if (!video) throw new WatchError("I couldn't find that video. Send it again.", 404);
    const row: WatchRow = {
      id: randomUUID(), owner_id: ownerId, media_id: mediaId.slice(0, 80), name: video.name.slice(0, 120), words: words.trim().slice(0, WORDS_MAX),
      state: "working", step: "reading", result: null, error: "", created_ms: this.now(), done_ms: 0, features: null, outcome: null, thumbs: null,
    };
    await this.d.table.insert(row);
    this.d.publish(ownerId, row);
    this.running.add(`${ownerId}:${row.id}`);
    void this.run(row, video.data).finally(() => this.running.delete(`${ownerId}:${row.id}`));
    return row;
  }

  private async step(row: WatchRow, step: WatchStep): Promise<void> {
    row.step = step;
    await this.d.table.update({ id: row.id }, { step });
    this.d.publish(row.owner_id, row);
  }

  /** The filmstrip's small pictures, kept; null when there is nowhere to keep them or none came. A failure keeps none. */
  private async keepThumbs(row: WatchRow, windows: WatchRead["windows"]): Promise<string[] | null> {
    const f = this.d.files;
    if (!f || !windows.some((w) => w.thumb)) return null;
    try {
      const keys: string[] = [];
      for (let k = 0; k < windows.length; k++) {
        const key = f.key(row.owner_id, row.id, k);
        if (windows[k]!.thumb) await f.put(key, windows[k]!.thumb!, "image/jpeg");
        keys.push(windows[k]!.thumb ? key : "");
      }
      return keys;
    } catch {
      return null;
    }
  }

  private async dropThumbs(row: WatchRow): Promise<void> {
    for (const key of row.thumbs ?? []) if (key) await this.d.files?.delete(key).catch(() => undefined);
  }

  /** The steps, in order. Exported through the class for the tests; never throws. */
  async run(row: WatchRow, data: Buffer): Promise<WatchRow> {
    try {
      const w = this.d.worker!;
      await this.step(row, "watching");
      const read = await w.watch(data, row.words);
      row.features = read.features;
      if (!read.windows.length) throw new WatchError("I couldn't get pictures out of that video.");
      row.thumbs = await this.keepThumbs(row, read.windows);
      if (row.thumbs) await this.d.table.update({ id: row.id }, { thumbs: row.thumbs }).catch(() => 0);
      await this.step(row, "describing");
      const pictures = read.windows.map((x) => `data:image/jpeg;base64,${x.data.toString("base64")}`);
      const shows = await this.d.describe(row.owner_id, pictures, row.words);
      if (!shows.some(Boolean)) throw new WatchError("I couldn't see what the video shows just now. Try again in a moment.", 502);
      await this.step(row, "attending");
      const att = await w.attention(shows.map((s) => [s || "a blank frame"]));
      const stretches: Stretch[] = read.windows.map((x, i) => ({
        start: x.start, end: x.end, attention: att.curve[i] ?? 0, shows: shows[i] ?? "", ...(row.thumbs?.[i] ? { thumb: row.thumbs[i] } : {}),
      }));
      const curve = readCurve(stretches)!;
      await this.step(row, "advising");
      // The app's own model first: it learned from this app's videos. Else the shipped one, while its switch is on.
      const own = await this.d.appScore?.(read.features).catch(() => null) ?? null;
      const engagement = own ?? (this.d.engagementOn() && read.engagement ? { percentile: read.engagement.percentile, model: read.engagement.model } : null);
      const sound = { hasAudio: read.sound.hasAudio, silentShare: read.sound.silentShare };
      const facts = { duration: read.durationSeconds, words: row.words, engagement: engagement?.percentile ?? null, stretches, sound };
      const advice = (await this.d.advise(row.owner_id, adviceUser(facts, curve), read.durationSeconds)) ?? { summary: fallbackSummary(curve), tips: [] };
      if (!advice.summary) advice.summary = fallbackSummary(curve);
      row.result = { duration: read.durationSeconds, engagement, curve, stretches, advice, sound, models: { attention: att.model } };
      row.state = "done";
    } catch (e) {
      row.state = "failed";
      row.error = e instanceof WatchError ? e.message : sorry(e);
    }
    row.step = "";
    row.done_ms = this.now();
    await this.d.table.update({ id: row.id }, { state: row.state, step: "", result: row.result, error: row.error, done_ms: row.done_ms }).catch(() => 0);
    // Apart: a server whose database has not had migration 0124 yet still finishes its checks; it only keeps nothing to learn from.
    if (row.features) await this.d.table.update({ id: row.id }, { features: row.features }).catch(() => 0);
    this.d.publish(row.owner_id, row);
    return row;
  }

  async list(ownerId: string): Promise<WatchRow[]> {
    return this.d.table.select({ owner_id: ownerId }, { order: "created_ms", desc: true, limit: LIST_MAX });
  }

  async get(ownerId: string, id: string): Promise<WatchRow | null> {
    return (await this.d.table.select({ owner_id: ownerId, id }))[0] ?? null;
  }

  /** How the video did, in its creator's words: views and the average share watched, or that it was not posted. */
  async answer(ownerId: string, id: string, body: { views?: unknown; watched?: unknown; skip?: unknown }): Promise<WatchRow> {
    const row = await this.get(ownerId, id);
    if (!row || row.state !== "done") throw new WatchError("That check is not there.", 404);
    const outcome = readOutcome(body, this.now());
    if (!outcome) throw new WatchError("Say how much of it people watched on average, from 0 to 100%.");
    await this.d.table.update({ id: row.id, owner_id: ownerId }, { outcome });
    row.outcome = outcome;
    this.d.publish(ownerId, row);
    return row;
  }

  async remove(ownerId: string, id: string): Promise<boolean> {
    const row = await this.get(ownerId, id);
    if (!row) return false;
    await this.dropThumbs(row);
    return (await this.d.table.remove({ owner_id: ownerId, id })) > 0;
  }

  /** The account's delete: every check's pictures, then its rows (the rows would go with the account; the pictures would not). */
  async forAccountDelete(ownerId: string): Promise<void> {
    for (const row of await this.d.table.select({ owner_id: ownerId })) await this.dropThumbs(row);
    await this.d.table.remove({ owner_id: ownerId });
  }

  /** At start: a check left 'working' by a stopped server will not finish; say so. */
  async recover(): Promise<number> {
    const stale = await this.d.table.select({ state: "working" });
    for (const r of stale) {
      await this.d.table.update({ id: r.id }, { state: "failed", step: "", error: "This check was cut short. Try it again.", done_ms: this.now() });
    }
    return stale.length;
  }
}
