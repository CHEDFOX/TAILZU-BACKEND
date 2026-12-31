/**
 * WHERE THE PORTRAIT IS KEPT: migration 0155 (person_portrait), one row a person, with the area's memory twin for tests and a server with no
 * Supabase (botsBots/rows.ts). Written with the service key only; the row goes with the account.
 *
 * A row is changed from what it is now (change): the day's reading and a tap on the page can come at once, and neither may undo the other.
 * One that was deleted in between stays deleted: only `begin` makes a row, when the person turns the portrait on or clears what is known of them.
 */
import { table } from "../botsBots/rows.js";
import type { PortraitRow } from "./types.js";

const rows = () => table<PortraitRow>("person_portrait");
const TRIES = 5;

export const emptyRow = (userId: string, now: number, since = 0): PortraitRow => ({
  user_id: userId, rev: now, since, days: [], months: [], lines: [], gone: [], hidden: [], tone: null, counted_day: "", read_day: "", read_at: since, read_from: since, updated_at: now,
});

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
/** Whatever was stored, as a row: a column that is missing or wrong is empty. */
const clean = (r: PortraitRow): PortraitRow => ({
  ...r, rev: Number(r.rev) || 0, since: Number(r.since) || 0, read_at: Number(r.read_at) || 0, read_from: Number(r.read_from) || 0, updated_at: Number(r.updated_at) || 0,
  days: arr(r.days), months: arr(r.months), lines: arr(r.lines), gone: arr(r.gone), hidden: arr(r.hidden), tone: r.tone && typeof r.tone === "object" ? r.tone : null,
  counted_day: r.counted_day ?? "", read_day: r.read_day ?? "",
});

export async function getRow(userId: string): Promise<PortraitRow | null> {
  const r = (await rows().select({ user_id: userId }, { limit: 1 }))[0];
  return r ? clean(r) : null;
}

/** Their row, made when there is none. */
export async function begin(userId: string, now: number, since = 0): Promise<PortraitRow> {
  const had = await getRow(userId);
  if (had) return had;
  try { return clean(await rows().insert(emptyRow(userId, now, since))); } catch (err) {
    // Two servers at once: the other one's stands.
    const r = await getRow(userId);
    if (r) return r;
    throw err;
  }
}

/** `fn` on the row as it is; null from it leaves the row alone. Returns the row as kept, or null when there is none (any more). */
export async function change(userId: string, now: number, fn: (r: PortraitRow) => PortraitRow | null): Promise<PortraitRow | null> {
  for (let i = 0; i < TRIES; i += 1) {
    const r = await getRow(userId);
    if (!r) return null;
    const next = fn(structuredClone(r));
    if (!next) return r;
    const { user_id: _id, ...patch } = { ...next, rev: Math.max(now, r.rev + 1), updated_at: now };
    void _id;
    if (await rows().update({ user_id: userId, rev: r.rev }, patch) === 1) return clean({ user_id: userId, ...patch } as PortraitRow);
  }
  throw new Error("portrait: the row kept changing");
}

/** Today's reading, for this caller alone: false when it was taken already, here or on another server. */
export async function claimReading(userId: string, now: number, today: string): Promise<boolean> {
  let mine = false;
  const r = await change(userId, now, (x) => { mine = x.read_day !== today; return mine ? { ...x, read_day: today } : null; });
  return mine && !!r;
}

export async function removeRow(userId: string): Promise<void> { await rows().remove({ user_id: userId }); }
