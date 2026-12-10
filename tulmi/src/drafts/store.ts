/**
 * THE TYPE BOX REMEMBERS: the store (docs/drafts.md, migration 0132).
 *
 *   read(userId, box)          -> { value, at }   what is kept, or { value: null, at: 0 } (nothing, no table yet, a read that failed)
 *   write(userId, box, value)  -> at              keeps it; throws when it could not (the route answers 503 not_kept)
 *   cleanValue(v)              -> the value to keep, null for an empty one, or undefined when it is not one we take
 *
 * One row a person a box. An emptied box keeps its row with a null value and a new time, so their other devices learn it was
 * emptied. `at` is the server's clock and never goes back for one box. At most MAX_BOXES boxes a person: the oldest go.
 */
import { table, type Table } from "../botsBots/rows.js";

export const BOX_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const MAX_TEXT = 4000;
export const MAX_KEYS = 12;
export const MAX_JSON_BYTES = 6000;
export const MAX_BOXES = 100;

export type DraftValue = string | Record<string, string>;
export interface DraftRow { [k: string]: unknown; user_id: string; box: string; value: DraftValue | null; updated_ms: number }

/** The value to keep: a string, a small object of strings, or null for an empty one. `undefined`: not a value we take. */
export function cleanValue(v: unknown): DraftValue | null | undefined {
  if (v === null) return null;
  if (typeof v === "string") {
    if (v.length > MAX_TEXT) return undefined;
    return v.trim() ? v : null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length > MAX_KEYS) return undefined;
  if (!keys.every((k) => typeof o[k] === "string")) return undefined;
  if (Buffer.byteLength(JSON.stringify(o)) > MAX_JSON_BYTES) return undefined;
  const text = o.text;
  return typeof text === "string" && text.trim() ? (o as Record<string, string>) : null;
}

export interface DraftDeps { rows?: Table<DraftRow>; now?: () => number }

export class Drafts {
  private readonly rows: Table<DraftRow>;
  private readonly now: () => number;
  constructor(d: DraftDeps = {}) {
    this.rows = d.rows ?? table<DraftRow>("type_drafts");
    this.now = d.now ?? Date.now;
  }

  async read(userId: string, box: string): Promise<{ value: DraftValue | null; at: number }> {
    try {
      const [r] = await this.rows.select({ user_id: userId, box }, { limit: 1 });
      if (!r) return { value: null, at: 0 };
      return { value: r.value ?? null, at: Number(r.updated_ms) || 0 };
    } catch { return { value: null, at: 0 }; }
  }

  /** Keeps `value` (already clean) and answers its time. Throws when it could not be kept. */
  async write(userId: string, box: string, value: DraftValue | null): Promise<number> {
    const [had] = await this.rows.select({ user_id: userId, box }, { limit: 1 });
    // Never back for one box, even when two writes land in the same millisecond or the clock steps back.
    const before = had ? Number(had.updated_ms) || 0 : 0;
    const at = Math.max(this.now(), before + 1);
    await this.rows.upsert({ user_id: userId, box, value, updated_ms: at }, ["user_id", "box"]);
    if (!had) await this.trim(userId).catch(() => undefined);
    return at;
  }

  /** A new box past the cap: the oldest boxes go. */
  private async trim(userId: string): Promise<void> {
    const all = await this.rows.select({ user_id: userId }, { order: "updated_ms" });
    for (const r of all.slice(0, Math.max(0, all.length - MAX_BOXES))) await this.rows.remove({ user_id: userId, box: r.box });
  }
}

let shared: Drafts | null = null;
/** The store the routes use; tests inject their own Drafts (with a MemoryTable) instead. */
export const drafts = (): Drafts => (shared ??= new Drafts());
export const resetDraftsForTests = (): void => { shared = null; };
