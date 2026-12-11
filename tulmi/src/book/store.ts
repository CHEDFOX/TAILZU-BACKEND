/**
 * WHAT THE BOOK KEEPS: ONE ROW AN ENTRY, THE PERSON'S OWN (migration 0138).
 *
 *   book_entries   one row an entry: its kind, the other person, the thing, the signed amount in minor units, and when
 *
 * The person can only READ their rows (owner-only RLS); the server writes with the service key; it all goes with the account.
 * The memory twin is what tests and a server with no Supabase use. Both are bounded: past LIMITS.entries the oldest done entry
 * goes first, else the oldest of all, so a book can never grow without end.
 */
import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { LIMITS, type BookEntry, type BookKind, type BookQuery, type BookStore, type NewEntry } from "./types.js";
import { personKey, samePerson } from "./words.js";

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
const DEFAULT_LIMIT = 200;

function newId(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ID_CHARS[randomInt(ID_CHARS.length)];
  return s;
}

const limitOf = (q?: BookQuery): number => Math.max(1, Math.min(LIMITS.entries, Math.floor(q?.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT));
const whoOf = (person: string | null): string | null => (person ? personKey(person) || null : null);
const wordsOf = (words: string | undefined): string[] => (words ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);

function fits(e: BookEntry, q: BookQuery | undefined): boolean {
  if (!q) return true;
  if (q.kind && e.kind !== q.kind) return false;
  if (q.who && !(e.who && samePerson(q.who, e.who))) return false;
  if (q.open && e.kind !== "money" && e.done) return false;
  const ws = wordsOf(q.words);
  if (ws.length) {
    const hay = [e.what, e.person ?? "", e.place ?? ""].join("\n").toLowerCase();
    if (!ws.some((w) => hay.includes(w))) return false;
  }
  return true;
}

export function memoryBookStore(): BookStore {
  const books = new Map<string, BookEntry[]>();
  const of = (u: string): BookEntry[] => {
    let b = books.get(u);
    if (!b) books.set(u, (b = []));
    return b;
  };
  return {
    async add(userId, entry) {
      const rows = of(userId);
      let id = newId();
      while (rows.some((r) => r.id === id)) id = newId();
      const row: BookEntry = { ...entry, id, who: whoOf(entry.person) };
      rows.push(row);
      while (rows.length > LIMITS.entries) {
        let i = rows.findIndex((r) => r.done && r !== row);
        if (i < 0) i = rows.findIndex((r) => r !== row);
        rows.splice(i, 1);
      }
      return { ...row };
    },
    async list(userId, q) {
      const rows = of(userId);
      return rows
        .map((r, i) => ({ r, i }))
        .filter(({ r }) => fits(r, q))
        .sort((a, b) => b.r.at - a.r.at || b.i - a.i)
        .slice(0, limitOf(q))
        .map(({ r }) => ({ ...r }));
    },
    async get(userId, id) {
      const r = of(userId).find((x) => x.id === id);
      return r ? { ...r } : null;
    },
    async change(userId, id, patch) {
      const r = of(userId).find((x) => x.id === id);
      if (!r) return null;
      if (patch.done !== undefined) r.done = patch.done;
      if (patch.what !== undefined) r.what = patch.what;
      if (patch.place !== undefined) r.place = patch.place;
      if (patch.day !== undefined) r.day = patch.day;
      if (patch.person !== undefined) { r.person = patch.person; r.who = whoOf(patch.person); }
      return { ...r };
    },
    async forget(userId, id) {
      const rows = of(userId);
      const i = rows.findIndex((x) => x.id === id);
      if (i < 0) return false;
      rows.splice(i, 1);
      return true;
    },
    async forgetAll(userId) {
      const n = of(userId).length;
      books.delete(userId);
      return n;
    },
  };
}

interface Row {
  id: string; kind: string; person: string | null; who: string | null; what: string; amount: number | string | null;
  currency: string | null; way: string | null; place: string | null; day: string | null; yearly: boolean; done: boolean;
  at: string; by: string;
}

const COLS = "id, kind, person, who, what, amount, currency, way, place, day, yearly, done, at, by";

const fromRow = (r: Row): BookEntry => ({
  id: r.id, kind: r.kind as BookKind, person: r.person, who: r.who, what: r.what,
  amount: r.amount === null ? null : Number(r.amount), currency: r.currency, way: r.way, place: r.place, day: r.day,
  yearly: r.yearly, done: r.done, at: Date.parse(r.at), by: r.by,
});

/** Characters that mean something inside a PostgREST filter or an ilike pattern, taken out of anything a person typed. */
const plain = (s: string): string => s.replace(/[,()%*_\\"]/g, " ").replace(/\s+/g, " ").trim();

export function supabaseBookStore(db: SupabaseClient): BookStore {
  return {
    async add(userId, entry) {
      for (let tries = 0; tries < 5; tries++) {
        const row = {
          id: newId(), user_id: userId, kind: entry.kind, person: entry.person, who: whoOf(entry.person), what: entry.what,
          amount: entry.amount, currency: entry.currency, way: entry.way, place: entry.place, day: entry.day,
          yearly: entry.yearly, done: entry.done, at: new Date(entry.at).toISOString(), by: entry.by,
        };
        const { data, error } = await db.from("book_entries").insert(row).select(COLS).single();
        if (error) {
          if (error.code === "23505") continue;
          throw new Error("book_entries write failed");
        }
        await trim(db, userId);
        return fromRow(data as unknown as Row);
      }
      throw new Error("book_entries write failed");
    },
    async list(userId, q) {
      const limit = limitOf(q);
      let query = db.from("book_entries").select(COLS).eq("user_id", userId);
      if (q?.kind) query = query.eq("kind", q.kind);
      if (q?.open) query = query.or("kind.eq.money,done.eq.false");
      const ws = wordsOf(q?.words ? plain(q.words) : "");
      if (ws.length) query = query.or(ws.flatMap((w) => [`what.ilike.*${w}*`, `person.ilike.*${w}*`, `place.ilike.*${w}*`]).join(","));
      if (q?.who) {
        const first = plain(q.who.split(" ")[0] ?? "");
        if (!first) return [];
        query = query.ilike("who", `${first}%`);
      }
      const { data, error } = await query.order("at", { ascending: false }).limit(q?.who ? LIMITS.entries : limit);
      if (error) throw new Error("book_entries read failed");
      let rows = (data ?? []).map((r) => fromRow(r as unknown as Row));
      if (q?.who) rows = rows.filter((r) => r.who && samePerson(q.who!, r.who));
      return rows.slice(0, limit);
    },
    async get(userId, id) {
      const { data, error } = await db.from("book_entries").select(COLS).eq("user_id", userId).eq("id", id).maybeSingle();
      if (error) throw new Error("book_entries read failed");
      return data ? fromRow(data as unknown as Row) : null;
    },
    async change(userId, id, patch) {
      const set: Record<string, unknown> = {};
      if (patch.done !== undefined) set["done"] = patch.done;
      if (patch.what !== undefined) set["what"] = patch.what;
      if (patch.place !== undefined) set["place"] = patch.place;
      if (patch.day !== undefined) set["day"] = patch.day;
      if (patch.person !== undefined) { set["person"] = patch.person; set["who"] = whoOf(patch.person); }
      if (!Object.keys(set).length) {
        const { data, error } = await db.from("book_entries").select(COLS).eq("user_id", userId).eq("id", id).maybeSingle();
        if (error) throw new Error("book_entries read failed");
        return data ? fromRow(data as unknown as Row) : null;
      }
      const { data, error } = await db.from("book_entries").update(set).eq("user_id", userId).eq("id", id).select(COLS).maybeSingle();
      if (error) throw new Error("book_entries write failed");
      return data ? fromRow(data as unknown as Row) : null;
    },
    async forget(userId, id) {
      const { data, error } = await db.from("book_entries").delete().eq("user_id", userId).eq("id", id).select("id");
      if (error) throw new Error("book_entries delete failed");
      return (data ?? []).length > 0;
    },
    async forgetAll(userId) {
      const { data, error } = await db.from("book_entries").delete().eq("user_id", userId).select("id");
      if (error) throw new Error("book_entries delete failed");
      return (data ?? []).length;
    },
  };
}

/** Past the limit, the oldest done entry goes, else the oldest of all. */
async function trim(db: SupabaseClient, userId: string): Promise<void> {
  const { count, error } = await db.from("book_entries").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error || count === null || count <= LIMITS.entries) return;
  const over = count - LIMITS.entries;
  for (const done of [true, false]) {
    const { data } = await db.from("book_entries").select("id").eq("user_id", userId).eq("done", done).order("at", { ascending: true }).limit(over);
    const ids = (data ?? []).map((r) => (r as { id: string }).id);
    if (ids.length) {
      await db.from("book_entries").delete().eq("user_id", userId).in("id", ids);
      return;
    }
  }
}

let shared: BookStore | null = null;

/** The server's store: Supabase when it is set up, else one memory twin for the whole process. */
export function bookStore(): BookStore {
  if (!shared) {
    const db = supabase();
    shared = db ? supabaseBookStore(db) : memoryBookStore();
  }
  return shared;
}

export type { NewEntry };
