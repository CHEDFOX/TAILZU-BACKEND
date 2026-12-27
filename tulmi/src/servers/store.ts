/**
 * WHERE A PERSON'S SERVERS ARE KEPT (migration 0146, public.servers): Supabase through the service key, or memory for tests and a
 * local server with no database. What the columns mean is in the migration.
 */
import { supabase } from "../auth/supabase.js";

export type How = "agent" | "ssh";

export interface ServerRow {
  id: string;
  userId: string;
  name: string;
  how: How;
  /** agent: SHA-256 of its key. */
  tokenHash: string | null;
  /** ssh: where and as whom. */
  host: string | null;
  port: number | null;
  username: string | null;
  /** ssh: the private key, encrypted (connectors/crypto.ts). */
  secretEnc: string | null;
  publicKey: string | null;
  /** ssh: the server's own key as first seen, base64. */
  hostKey: string | null;
  lookOnly: boolean;
  os: string | null;
  ready: boolean;
  createdAt: number;
  lastSeenAt: number | null;
  removedAt: number | null;
}

export type ServerPatch = Partial<Pick<ServerRow, "name" | "lookOnly" | "os" | "ready" | "hostKey" | "lastSeenAt" | "removedAt" | "secretEnc">>;

export interface ServerStore {
  insert(row: ServerRow): Promise<void>;
  /** Any row with this key, a removed one too: its agent has to be told. */
  byToken(tokenHash: string): Promise<ServerRow | null>;
  /** The person's own, not removed. */
  get(userId: string, id: string): Promise<ServerRow | null>;
  /** Not removed, oldest first. */
  list(userId: string): Promise<ServerRow[]>;
  patch(id: string, patch: ServerPatch): Promise<void>;
}

/** Two servers of one person with one name, from either store. */
export class NameTaken extends Error {
  constructor() { super("You already have a server with that name."); }
}

export function memoryServerStore(): ServerStore {
  const rows = new Map<string, ServerRow>();
  const mine = (userId: string) => [...rows.values()].filter((r) => r.userId === userId && r.removedAt === null);
  const free = (userId: string, name: string, but = "") => { if (mine(userId).some((r) => r.id !== but && r.name.toLowerCase() === name.toLowerCase())) throw new NameTaken(); };
  return {
    async insert(row) { free(row.userId, row.name); rows.set(row.id, { ...row }); },
    async byToken(h) { for (const r of rows.values()) if (r.tokenHash === h) return { ...r }; return null; },
    async get(userId, id) { const r = rows.get(id); return r && r.userId === userId && r.removedAt === null ? { ...r } : null; },
    async list(userId) { return mine(userId).sort((a, b) => a.createdAt - b.createdAt).map((r) => ({ ...r })); },
    async patch(id, p) { const r = rows.get(id); if (!r) return; if (p.name !== undefined) free(r.userId, p.name, id); Object.assign(r, p); },
  };
}

interface DbRow {
  id: string; user_id: string; name: string; how: How; token_hash: string | null; host: string | null; port: number | null; username: string | null;
  secret_enc: string | null; public_key: string | null; host_key: string | null; look_only: boolean; os: string | null; ready: boolean;
  created_at: string; last_seen_at: string | null; removed_at: string | null;
}
const iso = (t: number | null | undefined) => (t == null ? null : new Date(t).toISOString());
const ms = (s: string | null) => (s ? Date.parse(s) : null);
const fromDb = (d: DbRow): ServerRow => ({
  id: d.id, userId: d.user_id, name: d.name, how: d.how, tokenHash: d.token_hash, host: d.host, port: d.port, username: d.username, secretEnc: d.secret_enc,
  publicKey: d.public_key, hostKey: d.host_key, lookOnly: d.look_only, os: d.os, ready: d.ready, createdAt: ms(d.created_at)!, lastSeenAt: ms(d.last_seen_at), removedAt: ms(d.removed_at),
});

function supabaseServerStore(): ServerStore | null {
  const sb = supabase();
  if (!sb) return null;
  const T = "servers";
  const ok = (what: string, e: { message?: string; code?: string } | null) => {
    if (!e) return;
    if (e.code === "23505") throw new NameTaken();
    throw new Error(`servers ${what}: ${e.message ?? "failed"}`);
  };
  return {
    async insert(r) {
      const { error } = await sb.from(T).insert({
        id: r.id, user_id: r.userId, name: r.name, how: r.how, token_hash: r.tokenHash, host: r.host, port: r.port, username: r.username, secret_enc: r.secretEnc,
        public_key: r.publicKey, host_key: r.hostKey, look_only: r.lookOnly, os: r.os, ready: r.ready, created_at: iso(r.createdAt),
      });
      ok("insert", error);
    },
    async byToken(h) {
      const { data, error } = await sb.from(T).select("*").eq("token_hash", h).maybeSingle();
      ok("read", error);
      return data ? fromDb(data as DbRow) : null;
    },
    async get(userId, id) {
      const { data, error } = await sb.from(T).select("*").eq("id", id).eq("user_id", userId).is("removed_at", null).maybeSingle();
      ok("read", error);
      return data ? fromDb(data as DbRow) : null;
    },
    async list(userId) {
      const { data, error } = await sb.from(T).select("*").eq("user_id", userId).is("removed_at", null).order("created_at").limit(100);
      ok("list", error);
      return ((data ?? []) as DbRow[]).map(fromDb);
    },
    async patch(id, p) {
      const { error } = await sb.from(T).update({
        ...(p.name !== undefined ? { name: p.name } : {}), ...(p.lookOnly !== undefined ? { look_only: p.lookOnly } : {}), ...(p.os !== undefined ? { os: p.os } : {}),
        ...(p.ready !== undefined ? { ready: p.ready } : {}), ...(p.hostKey !== undefined ? { host_key: p.hostKey } : {}), ...(p.secretEnc !== undefined ? { secret_enc: p.secretEnc } : {}),
        ...(p.lastSeenAt !== undefined ? { last_seen_at: iso(p.lastSeenAt) } : {}), ...(p.removedAt !== undefined ? { removed_at: iso(p.removedAt) } : {}),
      }).eq("id", id);
      ok("update", error);
    },
  };
}

let one: ServerStore | null = null;
/** The real store; memory where there is no database. */
export const serverStore = (): ServerStore => (one ??= supabaseServerStore() ?? memoryServerStore());
