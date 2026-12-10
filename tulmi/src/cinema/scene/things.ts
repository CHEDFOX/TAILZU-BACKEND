/**
 * A PERSON'S OWN THINGS, KEPT AND HANDED OUT (docs/cinema-3d.md 4f): the models they brought and the images they put on surfaces.
 *
 *   add*()         a file in: checked against its first bytes, a model taken in by one Blender run (intake.ts) and kept as a GLB of ours,
 *                  an image kept as it came; the row (assets.ts) and the blobs, both or neither
 *   rename/remove  the name a scene says it by; and gone, with its files
 *   libraryFor()   the ports.ts Library for one person, which is what the build loop is handed: what may be named, and the bytes behind a name
 *
 * Every refusal is a ThingError whose message is for the person: what was wrong and what to do. The limits (50 MB a model, 20 MB an
 * image, 200 things) are settings (config.ts CINEMA_LIB_*), never numbers in a message the person did not ask for.
 */
import { randomUUID } from "node:crypto";
import { getConfig } from "../../config.js";
import type { BlobStore } from "../../media/blob.js";
import { assetKeys, libraryKey, NameTaken, type AssetKind, type AssetRecord, type AssetStore } from "./assets.js";
import { checkImageFile, checkModelFile, IntakeError, sizeLine, stemOf, takeInModel } from "./intake.js";
import type { Library, Render } from "./ports.js";

export class ThingError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export interface ThingLimits { modelBytes: number; imageBytes: number; most: number }

export interface ThingsDeps {
  store: AssetStore;
  blobs: BlobStore | null;
  /** The queued runner (blender.ts): an intake waits behind renders like any other run. */
  render: Render;
  /** Defaults to the settings. A test gives its own. */
  limits?: () => ThingLimits;
  now?: () => number;
  id?: () => string;
  log?: (line: string) => void;
}

/** A name a scene may say: the scene's own charset (check.ts name()), lower-case letters, digits, single hyphens, at most 40. */
export function thingName(v: string): string {
  return v.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");
}

const MB = 1024 * 1024;

export class Things {
  private readonly busy = new Set<string>();

  constructor(private readonly d: ThingsDeps) {}

  limits(): ThingLimits {
    if (this.d.limits) return this.d.limits();
    const c = getConfig();
    return { modelBytes: Math.round(c.CINEMA_LIB_MODEL_MB * MB), imageBytes: Math.round(c.CINEMA_LIB_IMAGE_MB * MB), most: c.CINEMA_LIB_MAX };
  }

  async list(ownerId: string): Promise<AssetRecord[]> { return this.d.store.list(ownerId); }

  /** What to call it: the name they gave, which must be free, else one made from the file's name, made free if it is not. */
  private async nameFor(ownerId: string, given: string | undefined, filename: string): Promise<string> {
    if (given !== undefined && given.trim()) {
      const n = thingName(given);
      if (!n) throw new ThingError("Give it a name with letters or numbers in it, like chair or logo-red.");
      if (await this.d.store.byName(ownerId, n)) throw new ThingError(`You already have something called ${n}. Pick another name, or delete that one first.`, 409);
      return n;
    }
    const base = thingName(stemOf(filename)) || "thing";
    let n = base;
    for (let i = 2; await this.d.store.byName(ownerId, n); i++) n = `${base.slice(0, 36)}-${i}`.replace(/-+/g, "-");
    return n;
  }

  private async room(ownerId: string): Promise<void> {
    const have = (await this.d.store.list(ownerId)).length;
    if (have >= this.limits().most) throw new ThingError(`You have ${have} things in your library, which is the most I keep. Delete some you don't use, then add this.`, 409);
  }

  /** One at a time per person, so a second heavy file cannot queue behind a first one they cannot see. */
  private async alone<T>(ownerId: string, work: () => Promise<T>): Promise<T> {
    if (this.busy.has(ownerId)) throw new ThingError("I'm still taking your last file in. Give it a moment, then add the next.", 429);
    this.busy.add(ownerId);
    try { return await work(); } finally { this.busy.delete(ownerId); }
  }

  private store(): BlobStore {
    if (!this.d.blobs) throw new ThingError("I can't keep files right now. Try again later.", 503);
    return this.d.blobs;
  }

  private async put(keys: { key: string; bytes: Buffer; mime: string }[]): Promise<void> {
    const blobs = this.store();
    const done: string[] = [];
    try {
      for (const k of keys) { await blobs.put(k.key, k.bytes, k.mime); done.push(k.key); }
    } catch (err) {
      for (const k of done) await blobs.delete(k).catch(() => undefined);
      throw err instanceof ThingError ? err : new ThingError("I couldn't keep that file. Try again in a moment.", 502);
    }
  }

  private async create(r: AssetRecord): Promise<AssetRecord> {
    try {
      await this.d.store.create(r);
    } catch (err) {
      for (const k of assetKeys(r)) await this.d.blobs?.delete(k).catch(() => undefined);
      if (err instanceof NameTaken) throw new ThingError(`You already have something called ${r.name}. Pick another name, or delete that one first.`, 409);
      throw new ThingError("I couldn't save that. Try again in a moment.", 502);
    }
    return r;
  }

  /** A model in: a .glb, .gltf, .obj, .stl, .ply or .fbx. Kept as the GLB the intake run wrote. */
  async addModel(ownerId: string, f: { filename: string; bytes: Buffer; name?: string }): Promise<AssetRecord> {
    const lim = this.limits();
    if (f.bytes.length > lim.modelBytes) throw new ThingError(`That file is over ${Math.round(lim.modelBytes / MB)} MB, which is the most I take for a model. Make it lighter and send it again.`, 413);
    this.store();
    let checked: ReturnType<typeof checkModelFile>;
    try { checked = checkModelFile(f.filename, f.bytes); } catch (err) { throw asThing(err); }
    await this.room(ownerId);
    const name = await this.nameFor(ownerId, f.name, f.filename);
    return this.alone(ownerId, async () => {
      let taken;
      try { taken = await takeInModel(this.d.render, { bytes: f.bytes, ext: checked.ext }); } catch (err) { throw asThing(err); }
      const id = (this.d.id ?? randomUUID)();
      const fileKey = libraryKey(ownerId, id, "model.glb");
      const thumbKey = taken.thumb ? libraryKey(ownerId, id, "thumb.png") : null;
      await this.put([
        { key: fileKey, bytes: taken.glb, mime: "model/gltf-binary" },
        ...(thumbKey && taken.thumb ? [{ key: thumbKey, bytes: taken.thumb, mime: "image/png" }] : []),
      ]);
      this.d.log?.(`[cinema/things] model taken in (${checked.ext}, ${taken.tris} triangles, ${taken.ms} ms)`);
      return this.create({
        id, ownerId, name, kind: "model", ext: "glb", fileKey, thumbKey, bytes: taken.glb.length, tris: taken.tris, bounds: taken.size,
        detail: sizeLine(taken.size), createdMs: (this.d.now ?? Date.now)(),
      });
    });
  }

  /** An image in (PNG, JPEG or WebP), from a file or from one of their own pictures (the caller read its bytes). */
  async addImage(ownerId: string, f: { filename: string; bytes: Buffer; name?: string }): Promise<AssetRecord> {
    const lim = this.limits();
    if (f.bytes.length > lim.imageBytes) throw new ThingError(`That picture is over ${Math.round(lim.imageBytes / MB)} MB, which is the most I take for an image. Make it smaller and send it again.`, 413);
    this.store();
    let facts: ReturnType<typeof checkImageFile>;
    try { facts = checkImageFile(f.filename, f.bytes); } catch (err) { throw asThing(err); }
    await this.room(ownerId);
    const name = await this.nameFor(ownerId, f.name, f.filename);
    const id = (this.d.id ?? randomUUID)();
    const fileKey = libraryKey(ownerId, id, `image.${facts.ext}`);
    await this.put([{ key: fileKey, bytes: f.bytes, mime: facts.mime }]);
    return this.create({
      id, ownerId, name, kind: "image", ext: facts.ext, fileKey, thumbKey: null, bytes: f.bytes.length, tris: null, bounds: null,
      detail: `image ${facts.width} x ${facts.height} px${facts.alpha ? ", transparent" : ""}`, createdMs: (this.d.now ?? Date.now)(),
    });
  }

  async rename(ownerId: string, id: string, to: string): Promise<AssetRecord> {
    const n = thingName(to);
    if (!n) throw new ThingError("Give it a name with letters or numbers in it, like chair or logo-red.");
    const had = await this.d.store.get(ownerId, id);
    if (!had) throw new ThingError("That isn't in your library.", 404);
    try {
      const r = await this.d.store.rename(ownerId, id, n);
      if (!r) throw new ThingError("That isn't in your library.", 404);
      return r;
    } catch (err) {
      if (err instanceof NameTaken) throw new ThingError(`You already have something called ${n}. Pick another name.`, 409);
      throw err;
    }
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const r = await this.d.store.remove(ownerId, id);
    if (!r) throw new ThingError("That isn't in your library.", 404);
    for (const k of assetKeys(r)) await this.d.blobs?.delete(k).catch(() => undefined);
  }

  /** Their rows go with the account, and the files named by them. */
  async forAccountDelete(ownerId: string): Promise<void> {
    for (const k of await this.d.store.forAccountDelete(ownerId)) await this.d.blobs?.delete(k).catch(() => undefined);
  }

  /** The bytes of one of their things, for keeping a copy elsewhere or a render. */
  async bytesOf(ownerId: string, id: string): Promise<{ record: AssetRecord; bytes: Buffer } | null> {
    const record = await this.d.store.get(ownerId, id);
    const bytes = record ? await this.d.blobs?.get(record.fileKey).catch(() => null) : null;
    return record && bytes ? { record, bytes } : null;
  }

  /**
   * The ports.ts Library for one person: the names a scene may use, each with a line saying what it is and how big, and the files
   * behind them. The list is read once, when the build starts, so a thing deleted mid-build is simply not fetched (a name the runner
   * does not have is a printed line and an empty, never a failure).
   */
  async libraryFor(ownerId: string): Promise<Library> {
    const rows = await this.d.store.list(ownerId).catch(() => [] as AssetRecord[]);
    const by = new Map(rows.map((r) => [r.name, r]));
    return {
      list: rows.map((r) => ({ name: r.name, kind: r.kind as AssetKind, note: `${r.name}: ${r.detail}` })),
      fetch: async (name) => {
        const r = by.get(name);
        const bytes = r ? await this.d.blobs?.get(r.fileKey).catch(() => null) : null;
        return r && bytes ? { bytes, ext: r.ext } : null;
      },
    };
  }
}

/** An IntakeError is already words; anything else is not something to show. */
function asThing(err: unknown): ThingError {
  if (err instanceof ThingError) return err;
  if (err instanceof IntakeError) return new ThingError(err.message, err.status);
  return new ThingError("I couldn't read that file. Try again, or export it again from your program.", 500);
}

