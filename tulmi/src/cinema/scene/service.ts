/**
 * THE 3D HALF, CONNECTED: what turns "a brass desk lamp on an oak table" into a picture a phone can open.
 *
 * The loop (make.ts) was written to know nothing about where it runs or who asked. This is the thing that knows: it takes a person's
 * words, gives the creation a key, runs the loop against the renderer this machine is (blender.ts renderHere), keeps the row (store.ts)
 * and hands back an id. The pictures go to the bucket under that person's own keys; the row only names them.
 *
 *   ready()    whether there is a Blender here at all. A machine with none SAYS SO, before anything is asked of it, instead of
 *              taking the work and failing a minute later
 *   start()    the creation's row, then the loop in the background. A render is a minute or two; nothing waits on an HTTP request
 *   get/list   what a person comes back to
 *
 * ONE AT A TIME, PER PERSON AND PER MACHINE. blenderRunner already queues renders on one lane, because two on one box share the cores
 * and take the app down with them. On top of that a person may have one creation going: a second ask gets a plain refusal, not a queue
 * nobody can see. Both limits are the point rather than an apology — this is a box that also serves the app.
 *
 * WHAT THIS BOX CAN DO. No graphics card, so Cycles renders on cores (script.ts falls back by itself): a small preview is seconds, a
 * full frame is minutes, and an animation is 24 of those frames a second. So a still is what a person gets here; a moving scene wants
 * their own computer or a rented card, which the same script already runs on unchanged.
 */
import { randomUUID } from "node:crypto";
import { getConfig } from "../../config.js";
import type { CallFn } from "../../code/work/model.js";
import { blobStoreFromConfig, MemoryBlobStore, type BlobStore } from "../../media/blob.js";
import { renderHere } from "./blender.js";
import { make, resumeFrom, type Made } from "./make.js";
import { creationKey, keep as keepFile } from "./ports.js";
import { readProgress, type Progress } from "./progress.js";
import { stageLine } from "./plan.js";
import { treatmentFrom } from "../treatment/index.js";
import type { Render } from "./ports.js";
import { assetStore } from "./assets.js";
import { Things } from "./things.js";
import { sceneStore, type KeptKeys, type SceneRecord, type SceneStore } from "./store.js";
import { botTopic } from "../../live/topics.js";
import { livePublish } from "../../live/writes.js";
import { CINEMA_SLUG } from "../types.js";

export interface SceneDeps {
  store: SceneStore;
  blobs: BlobStore | null;
  render: Render;
  ready: () => Promise<{ ok: boolean; version: string | null }>;
  capPaise: number;
  /** callModel, or a stand-in (ModelCtx.call). Tests drive the loop with a fake model; the server leaves it out. */
  call?: CallFn;
  /** CINEMA_TREATMENT, or a stand-in: how much a creation is understood before it is planned. The server leaves it out and the setting is read. */
  treatment?: "off" | "auto" | "deep";
  now?: () => number;
  /** Tests wait on this instead of sleeping. */
  onDone?: (r: SceneRecord) => void;
  /** Tells the person's screens something moved (a round, the end), so the page shows the preview getting better. */
  live?: (userId: string) => void;
  log?: (line: string) => void;
  /** A person's own things (things.ts): the models they brought and the images they put on surfaces. */
  things?: Things;
}

/** How often a build says it is still going, how long one may be silent before nobody is on it, and how many servers it may lose. */
const BEAT_MS = 20_000;
export const QUIET_MS = 90_000;
const RESTARTS_MAX = 3;
const mimeOf = (bytes: Buffer): string => (bytes[0] === 0x89 ? "image/png" : bytes[0] === 0xff ? "image/jpeg" : "image/webp");

export class SceneService {
  private readonly working = new Set<string>();

  constructor(private readonly d: SceneDeps) {}

  private now(): number { return (this.d.now ?? Date.now)(); }

  /** Whether this machine can render at all, and which Blender it has. */
  async ready(): Promise<{ ok: boolean; version: string | null }> {
    return this.d.ready().catch(() => ({ ok: false, version: null }));
  }

  /**
   * A new creation, or the next version of one. The row is written before the loop starts, so a person who asks and closes the app
   * still has the thing they asked for when they come back.
   */
  /**
   * `picture`: build it FROM A PICTURE OF THE IDEA (docs/cinema-3d.md §2a): the loop reads it into a brief and its eye compares
   * every render with it. The key is kept on the row so the page can show the idea beside the 3D; the bytes go to the loop only.
   */
  async start(userId: string, ask: string, o: { creation?: string; keepBlend?: boolean; keepPasses?: boolean; picture?: { key: string; bytes: Buffer; mime: string } } = {}): Promise<{ id: string; creation: string; version: number }> {
    const words = ask.trim();
    if (!words) throw new Error("say what to build");
    if (this.working.has(userId)) throw new Error("one at a time");
    // Theirs from here, before anything is waited for: two presses are one build.
    this.working.add(userId);
    try { return await this.startOne(userId, words, o); } catch (err) { this.working.delete(userId); throw err; }
  }

  private async startOne(userId: string, words: string, o: Parameters<SceneService["start"]>[2] & object): Promise<{ id: string; creation: string; version: number }> {
    // A change to something already made starts from its scene, and is the next version of the same creation.
    const creation = (o.creation ?? "").trim() || randomUUID().slice(0, 8);
    const before = o.creation ? await this.d.store.latest(userId, creation).catch(() => null) : null;
    // The same words for one that failed: not another version of it but the same build, from where it got to.
    if (before?.status === "failed" && before.ask === words.slice(0, 4000) && await this.carry(before)) return { id: before.id, creation, version: before.version };
    const version = before ? Math.min(999, before.version + 1) : 1;

    const at = this.now();
    const row: SceneRecord = {
      id: randomUUID(), ownerId: userId, creation, version, ask: words.slice(0, 4000),
      status: "working", why: null, rounds: 0, objects: 0, kept: {}, mime: null, paise: 0, error: null,
      createdAt: at, updatedAt: at,
      ...(o.keepBlend || o.keepPasses ? { kept: { extras: [...(o.keepBlend ? ["blend" as const] : []), ...(o.keepPasses ? ["passes" as const] : [])] } } : {}),
      // A next version of a creation built from a picture keeps building from that picture.
      ...((o.picture?.key ?? before?.refKey) ? { refKey: o.picture?.key ?? before?.refKey } : {}),
    };
    await this.d.store.create(row);

    this.begin(row, o.picture ? { bytes: o.picture.bytes, mime: o.picture.mime } : undefined, before);
    return { id: row.id, creation, version };
  }

  /** The loop, begun: while it runs the row's time is kept moving, which is how every other server knows that somebody is on it. */
  private begin(row: SceneRecord, reference?: { bytes: Buffer; mime: string }, before?: SceneRecord | null, from?: Progress | null): void {
    this.working.add(row.ownerId);
    const beat = setInterval(() => { void this.d.store.beat(row.id, this.now()).catch(() => undefined); }, BEAT_MS);
    beat.unref?.();
    void this.run(row, reference, before, from).finally(() => { clearInterval(beat); this.working.delete(row.ownerId); });
  }

  /**
   * ONE THAT FAILED GOES ON FROM WHERE IT GOT TO (progress.ts): the same row, its plan, its finished props and its last good layout as they are,
   * and the money for a build again, since they asked again. False when there is nothing to go on from, or somebody else has it.
   */
  async goOn(r: SceneRecord): Promise<boolean> {
    if (this.working.has(r.ownerId)) return false;
    this.working.add(r.ownerId);
    const on = await this.carry(r).catch(() => false);
    if (!on) this.working.delete(r.ownerId);
    return on;
  }

  private async carry(r: SceneRecord): Promise<boolean> {
    if (r.status !== "failed" || !this.d.blobs || !r.kept.progress) return false;
    const from = readProgress(await this.d.blobs.get(r.kept.progress).catch(() => null)), at = this.now();
    if (!from || !(await this.d.store.take(r, at).catch(() => false))) return false;
    const { restarts: _none, ...kept } = r.kept;
    const row: SceneRecord = { ...r, kept, status: "working", why: null, error: null, updatedAt: at };
    await this.d.store.save(row).catch(() => undefined);
    this.begin(row, await this.pictureOf(row), null, { ...from, paise: 0 });
    this.d.live?.(row.ownerId);
    return true;
  }

  /** The picture of the idea it is built from, read from its own place. */
  private async pictureOf(r: SceneRecord): Promise<{ bytes: Buffer; mime: string } | undefined> {
    const bytes = r.refKey && this.d.blobs ? await this.d.blobs.get(r.refKey).catch(() => null) : null;
    return bytes?.length ? { bytes, mime: mimeOf(bytes) } : undefined;
  }

  /** The loop, and the row it leaves behind either way. */
  private async run(start: SceneRecord, reference?: { bytes: Buffer; mime: string }, before?: SceneRecord | null, from?: Progress | null): Promise<void> {
    let row = start;
    const extras = row.kept.extras ?? [], keep = { keepBlend: extras.includes("blend"), keepPasses: extras.includes("passes") };
    // What earlier goes cost, where this one counts from nothing (goOn); one taken up again carries its own count on.
    const spent = from && !from.paise ? row.paise : 0;
    let made: Made | null = null;
    let failed: string | null = null;
    try {
      // Their own models and images, which a scene may name (things.ts); none where there is no library or nothing in it.
      const lib = await this.d.things?.libraryFor(row.ownerId).catch(() => null);
      // A next version of a creation starts from what the last one kept (its layout and props), when they are there.
      const resume = before && this.d.blobs ? await resumeFrom(this.d.blobs, before.kept, before.ask) : null;
      const stored = treatmentFrom((from ? row : before)?.kept.treatment);
      const mode = this.d.treatment ?? (() => { try { return getConfig().CINEMA_TREATMENT; } catch { return "off" as const; } })();
      made = await make(
        { userId: row.ownerId, budget: { maxPaise: this.d.capPaise }, ...(this.d.call ? { call: this.d.call } : {}) },
        {
          ask: row.ask, creation: row.creation, version: row.version,
          capPaise: this.d.capPaise, ...(keep.keepBlend ? { keepBlend: true } : {}), ...(keep.keepPasses ? { keepPasses: true } : {}),
          ...(resume ? { resume } : {}),
          ...(from ? { progress: from } : {}),
          // Written over one another under one name: only the newest is worth going on from.
          onProgress: async (p) => {
            const k = this.d.blobs ? await keepFile(this.d.blobs, creationKey(row.ownerId, row.creation, row.version, "progress.json"), Buffer.from(JSON.stringify(p), "utf8"), "application/json") : null;
            if (!k || row.kept.progress === k.key) return;
            row = { ...row, kept: { ...row.kept, progress: k.key }, updatedAt: this.now() };
            await this.d.store.save(row).catch(() => undefined);
          },
          // How it was read: the last version's, kept and reused (never asked again), else made once here if the setting and the money allow.
          ...(stored ? { treatment: stored } : {}),
          understand: { mode, ...(keep.keepPasses ? { given: ["They want the render's passes for compositing"] } : {}) },
          onTreatment: async (t) => {
            row = { ...row, kept: { ...row.kept, treatment: t }, updatedAt: this.now() };
            await this.d.store.save(row).catch(() => undefined);
          },
          render: this.d.render, store: this.d.blobs,
          ...(reference ? { reference } : {}),
          ...(lib?.list.length ? { library: lib } : {}),
          // What is being built, in plain words ("Building the chair, 2 of 5"). It rides in `kept`, which is JSON, so it needs no new
          // column; the final row below drops it, because a finished creation is not building anything.
          onStage: async (s) => {
            row = { ...row, kept: { ...row.kept, stage: stageLine(s) }, updatedAt: this.now() };
            await this.d.store.save(row).catch(() => undefined);
            this.d.live?.(row.ownerId);
          },
          // Each round's preview goes on the row as it is made, so the page shows it getting better rather than a spinner.
          onRound: async (r) => {
            const kept: KeptKeys = { ...row.kept, ...(r.preview ? { preview: r.preview.key } : {}) };
            row = { ...row, rounds: r.n, objects: r.objects, kept, updatedAt: this.now() };
            await this.d.store.save(row).catch(() => undefined);
            this.d.live?.(row.ownerId);
          },
        },
      );
    } catch (err) {
      failed = (err as Error)?.message ?? "the loop stopped";
      this.d.log?.(`[cinema/scene] ${row.id} failed`);
    }

    for (const line of made?.notes ?? []) this.d.log?.(`[cinema/scene] ${row.id}: ${line}`);
    const last = made?.rounds[made.rounds.length - 1];
    const kept: KeptKeys = {};
    for (const name of ["script", "preview", "final", "blend", "glb", "exr", "plan", "layout", "props"] as const) {
      const k = made?.kept[name];
      if (k) kept[name] = k.key;
    }
    if (made?.kept.views?.length) kept.views = made.kept.views.map((v) => v.key);
    // How it was read, and what is still missed of it: kept on the row (JSON), so the page and the next version read the same one.
    const read = made?.treatment ?? row.kept.treatment;
    if (read) kept.treatment = read;
    if (made?.missed?.length) kept.missed = made.missed;
    if (!made?.ok) {
      // What there is to see of it and to go on from stays with one that failed.
      if (!kept.preview && row.kept.preview) kept.preview = row.kept.preview;
      if (row.kept.progress) kept.progress = row.kept.progress;
      if (row.kept.restarts) kept.restarts = row.kept.restarts;
    }
    if (extras.length) kept.extras = extras;
    const done: SceneRecord = {
      ...row,
      status: made?.ok ? "done" : "failed",
      why: made?.why ?? null,
      rounds: (from?.round ?? 0) + (made?.rounds.length ?? 0),
      objects: last?.objects ?? row.objects,
      kept,
      mime: made?.mime ?? null,
      paise: spent + (made?.paise ?? 0),
      error: failed ?? (made && !made.ok ? (last?.renderError ?? `stopped: ${made.why}`) : null),
      updatedAt: this.now(),
    };
    await this.d.store.save(done).catch(() => this.d.log?.(`[cinema/scene] ${row.id} not written down`));
    this.d.live?.(row.ownerId);
    this.d.onDone?.(done);
  }

  async get(userId: string, id: string): Promise<SceneRecord | null> { return this.d.store.get(userId, id); }
  /** The newest version of one creation. */
  async latest(userId: string, creation: string): Promise<SceneRecord | null> { return this.d.store.latest(userId, creation).catch(() => null); }
  async list(userId: string, limit = 30): Promise<SceneRecord[]> { return this.d.store.list(userId, limit); }

  /**
   * THOSE WHOSE SERVER WENT AWAY ARE TAKEN UP AGAIN, from the last part that was finished. Asked at start-up and every minute since: a row that
   * says 'working' and has been silent for longer than a beat can be late has nobody on it. One that lost its server three times is failed, and
   * still goes on from there when it is tried again; so is one on a machine that cannot render.
   */
  async sweep(): Promise<number> {
    const quiet = (await this.d.store.stranded(200).catch(() => [])).filter((r) => this.now() - r.updatedAt >= QUIET_MS);
    if (!quiet.length) return 0;
    const can = (await this.ready()).ok;
    let moved = 0;
    for (const r of quiet) {
      if (this.working.has(r.ownerId)) continue;
      const at = this.now(), restarts = (r.kept.restarts ?? 0) + 1, over = !can || restarts > RESTARTS_MAX;
      if (!(await this.d.store.take(r, at).catch(() => false))) continue;
      moved++;
      const { stage: _was, ...kept } = r.kept;
      const row: SceneRecord = { ...r, kept: { ...kept, restarts }, updatedAt: at, ...(over ? { status: "failed" as const, error: "the server restarted while this was building" } : {}) };
      if (!over) this.working.add(row.ownerId);
      await this.d.store.save(row).catch(() => undefined);
      if (over) { this.d.live?.(row.ownerId); continue; }
      const from = r.kept.progress && this.d.blobs ? readProgress(await this.d.blobs.get(r.kept.progress).catch(() => null)) : null;
      this.begin(row, await this.pictureOf(row), null, from);
    }
    return moved;
  }

  /** Their rows go with the account; the blobs go with the bucket's own sweep of u/ and c/ keys. */
  async forAccountDelete(userId: string): Promise<void> {
    await this.d.store.forAccountDelete(userId);
    // Their library goes too: the rows, and every file they name.
    await this.d.things?.forAccountDelete(userId);
  }

  /** The model of a finished creation (its scene.glb), for keeping it as a prop of their own (things.ts). Null: it has none yet. */
  async glbOf(userId: string, id: string): Promise<Buffer | null> {
    const r = await this.d.store.get(userId, id).catch(() => null);
    const key = r?.kept.glb;
    return key && this.d.blobs ? this.d.blobs.get(key).catch(() => null) : null;
  }

  /** The render of a finished creation, as its page shows it: what stands for the model where the model cannot be shown. */
  async stillOf(userId: string, id: string): Promise<{ bytes: Buffer; mime: string } | null> {
    const r = await this.d.store.get(userId, id).catch(() => null);
    const key = r?.kept.final ?? r?.kept.preview;
    const bytes = key && this.d.blobs ? await this.d.blobs.get(key).catch(() => null) : null;
    return bytes ? { bytes, mime: mimeOf(bytes) } : null;
  }

  /** Their own models and images (things.ts), or null where no library is set up. */
  get things(): Things | null { return this.d.things ?? null; }
}

let shared: SceneService | null = null;

/** The 3D half as this server runs it, or null where it is switched off. */
export function buildSceneService(): SceneService {
  const cfg = getConfig();
  const here = renderHere({
    ...(cfg.CINEMA_BLENDER ? { bin: cfg.CINEMA_BLENDER } : {}),
    ...(cfg.CINEMA_WORK ? { workDir: cfg.CINEMA_WORK } : {}),
  });
  // R2 IS WHERE A CREATION LIVES (media/blob.ts: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET). Without it the
  // bytes are in memory and a restart forgets them, which matters more here than it does for a film: the row survives the restart
  // and would go on naming a script and a preview that are gone. So it is said out loud at start-up rather than found later.
  const r2 = blobStoreFromConfig();
  if (!r2) console.warn("[cinema/scene] R2 is not set up: creations are kept in memory, and a restart forgets their files while the rows remain");
  const blobs = r2 ?? new MemoryBlobStore();
  const svc = new SceneService({
    store: sceneStore(),
    blobs,
    render: here.render,
    things: new Things({ store: assetStore(), blobs, render: here.render, log: (line) => console.warn(line) }),
    ready: here.ready,
    capPaise: cfg.CINEMA_CAP_PAISE,
    log: (line) => console.warn(line),
    live: (userId) => livePublish(userId, [botTopic(CINEMA_SLUG)]),
  });
  shared = svc;
  return svc;
}

export const sceneService = (): SceneService | null => shared;
