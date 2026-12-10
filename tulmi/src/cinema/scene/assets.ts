/**
 * WHERE A PERSON'S OWN THINGS ARE KEPT (migration 0131; docs/cinema-3d.md 4f): the models they brought and the images they put on
 * surfaces. Supabase when it is set up, else memory (tests, and a dev server with no database).
 *
 * A row names a thing and its blobs; the blobs sit in the bucket under the person's own prefix, in the style of ports.ts creationKey:
 * `c/<person>/lib/<id>/<file>`, so one person's key can never name another's and the signed media link (cinema/media.ts) serves a
 * thumbnail by the same owner check as a creation's picture. A name is the scene's charset and unique for a person: it is how a scene
 * says "the chair".
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../auth/supabase.js";

export type AssetKind = "model" | "image";

export interface AssetRecord {
  id: string;
  ownerId: string;
  name: string;
  kind: AssetKind;
  /** The file's kind, without the dot: glb for every model (ours, written by intake), png / jpg / webp for an image. */
  ext: string;
  fileKey: string;
  /** A model's little picture. An image is its own. */
  thumbKey: string | null;
  bytes: number;
  /** A model's triangles. */
  tris: number | null;
  /** A model's size in metres, as brought in: x, y, z. */
  bounds: [number, number, number] | null;
  /** What the scene model reads after the name: "0.52 x 0.55 x 0.91 m", "image 512 x 256 px, transparent". */
  detail: string;
  createdMs: number;
}

/** A thing's name is already used by another of the same person's. */
export class NameTaken extends Error {
  constructor() { super("name taken"); }
}

export interface AssetStore {
  list(ownerId: string): Promise<AssetRecord[]>;
  get(ownerId: string, id: string): Promise<AssetRecord | null>;
  byName(ownerId: string, name: string): Promise<AssetRecord | null>;
  create(r: AssetRecord): Promise<void>;
  rename(ownerId: string, id: string, name: string): Promise<AssetRecord | null>;
  remove(ownerId: string, id: string): Promise<AssetRecord | null>;
  /** Every row of theirs goes; the blob keys they named come back so the files can go too. */
  forAccountDelete(ownerId: string): Promise<string[]>;
}

/** The key of one file of a thing: `c/<person>/lib/<id>/<file>`. */
export function libraryKey(userId: string, id: string, file: string): string {
  const safe = (s: string): string => s.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 60) || "x";
  return `c/${safe(userId)}/lib/${safe(id)}/${safe(file)}`;
}

const keysOf = (r: AssetRecord): string[] => [r.fileKey, ...(r.thumbKey ? [r.thumbKey] : [])];
export { keysOf as assetKeys };

const copy = (r: AssetRecord): AssetRecord => ({ ...r, bounds: r.bounds ? [...r.bounds] as AssetRecord["bounds"] : null });

export class MemoryAssetStore implements AssetStore {
  private readonly rows = new Map<string, AssetRecord>();

  async list(ownerId: string): Promise<AssetRecord[]> {
    return [...this.rows.values()].filter((r) => r.ownerId === ownerId).sort((a, b) => b.createdMs - a.createdMs).map(copy);
  }
  async get(ownerId: string, id: string): Promise<AssetRecord | null> {
    const r = this.rows.get(id);
    return r && r.ownerId === ownerId ? copy(r) : null;
  }
  async byName(ownerId: string, name: string): Promise<AssetRecord | null> {
    const r = [...this.rows.values()].find((x) => x.ownerId === ownerId && x.name === name);
    return r ? copy(r) : null;
  }
  async create(r: AssetRecord): Promise<void> {
    if (await this.byName(r.ownerId, r.name)) throw new NameTaken();
    this.rows.set(r.id, copy(r));
  }
  async rename(ownerId: string, id: string, name: string): Promise<AssetRecord | null> {
    const r = this.rows.get(id);
    if (!r || r.ownerId !== ownerId) return null;
    if (r.name !== name && (await this.byName(ownerId, name))) throw new NameTaken();
    r.name = name;
    return copy(r);
  }
  async remove(ownerId: string, id: string): Promise<AssetRecord | null> {
    const r = this.rows.get(id);
    if (!r || r.ownerId !== ownerId) return null;
    this.rows.delete(id);
    return copy(r);
  }
  async forAccountDelete(ownerId: string): Promise<string[]> {
    const keys: string[] = [];
    for (const [id, r] of this.rows) if (r.ownerId === ownerId) { keys.push(...keysOf(r)); this.rows.delete(id); }
    return keys;
  }
}

interface Row {
  id: string;
  owner_id: string;
  name: string;
  kind: string;
  ext: string;
  file_key: string;
  thumb_key: string | null;
  bytes: number;
  tris: number | null;
  bounds: number[] | null;
  detail: string;
  created_ms: number;
}

const toRow = (r: AssetRecord): Row => ({
  id: r.id, owner_id: r.ownerId, name: r.name, kind: r.kind, ext: r.ext, file_key: r.fileKey, thumb_key: r.thumbKey,
  bytes: r.bytes, tris: r.tris, bounds: r.bounds, detail: r.detail, created_ms: r.createdMs,
});

const fromRow = (d: Row): AssetRecord => ({
  id: d.id, ownerId: d.owner_id, name: d.name, kind: d.kind === "image" ? "image" : "model", ext: d.ext, fileKey: d.file_key, thumbKey: d.thumb_key ?? null,
  bytes: Number(d.bytes) || 0, tris: d.tris === null || d.tris === undefined ? null : Number(d.tris),
  bounds: Array.isArray(d.bounds) && d.bounds.length === 3 ? [Number(d.bounds[0]), Number(d.bounds[1]), Number(d.bounds[2])] : null,
  detail: d.detail ?? "", createdMs: Number(d.created_ms) || 0,
});

const UNIQUE = "23505";

export class SupabaseAssetStore implements AssetStore {
  constructor(private readonly db: SupabaseClient) {}

  async list(ownerId: string): Promise<AssetRecord[]> {
    const { data, error } = await this.db.from("cinema_assets").select("*").eq("owner_id", ownerId).order("created_ms", { ascending: false }).limit(500);
    if (error) throw new Error("cinema_assets list failed");
    return (data as Row[]).map(fromRow);
  }
  async get(ownerId: string, id: string): Promise<AssetRecord | null> {
    const { data, error } = await this.db.from("cinema_assets").select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle();
    if (error) throw new Error("cinema_assets read failed");
    return data ? fromRow(data as Row) : null;
  }
  async byName(ownerId: string, name: string): Promise<AssetRecord | null> {
    const { data, error } = await this.db.from("cinema_assets").select("*").eq("owner_id", ownerId).eq("name", name).maybeSingle();
    if (error) throw new Error("cinema_assets read failed");
    return data ? fromRow(data as Row) : null;
  }
  async create(r: AssetRecord): Promise<void> {
    const { error } = await this.db.from("cinema_assets").insert(toRow(r));
    if (error) throw error.code === UNIQUE ? new NameTaken() : new Error("cinema_assets insert failed");
  }
  async rename(ownerId: string, id: string, name: string): Promise<AssetRecord | null> {
    const { data, error } = await this.db.from("cinema_assets").update({ name }).eq("id", id).eq("owner_id", ownerId).select("*").maybeSingle();
    if (error) throw error.code === UNIQUE ? new NameTaken() : new Error("cinema_assets update failed");
    return data ? fromRow(data as Row) : null;
  }
  async remove(ownerId: string, id: string): Promise<AssetRecord | null> {
    const had = await this.get(ownerId, id);
    if (!had) return null;
    const { error } = await this.db.from("cinema_assets").delete().eq("id", id).eq("owner_id", ownerId);
    if (error) throw new Error("cinema_assets delete failed");
    return had;
  }
  async forAccountDelete(ownerId: string): Promise<string[]> {
    const { data, error } = await this.db.from("cinema_assets").select("file_key, thumb_key").eq("owner_id", ownerId).limit(5000);
    if (error) throw new Error("cinema_assets read failed");
    const keys = (data as { file_key: string; thumb_key: string | null }[]).flatMap((d) => [d.file_key, ...(d.thumb_key ? [d.thumb_key] : [])]);
    const del = await this.db.from("cinema_assets").delete().eq("owner_id", ownerId);
    if (del.error) throw new Error("cinema_assets delete failed");
    return keys;
  }
}

let shared: AssetStore | null = null;

export function assetStore(): AssetStore {
  if (!shared) {
    const db = supabase();
    shared = db ? new SupabaseAssetStore(db) : new MemoryAssetStore();
  }
  return shared;
}
