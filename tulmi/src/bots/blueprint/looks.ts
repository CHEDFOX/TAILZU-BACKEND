/**
 * WHAT A BOT'S CHECKS SAW AND FOUND, KEPT BETWEEN THEM (migration 0154).
 *
 *   Seen     one thing one job looks at, as it stood at the last look: its lines, and why it could not be read when it couldn't.
 *            The next look is held against it (look.ts), so what is new is known without asking a model. A site keeps with it the pages
 *            X0 found on it for the job (pages.ts), each of which is seen on its own
 *   Find     what a check found worth saying, in a line or two: the bot's next update is written from these (jobRun.ts), and its
 *            screen shows the latest. Kept FINDS_KEPT_MS
 *
 *   lookStore()   Supabase when the service client exists, else memory (a restart then starts from a first look)
 *
 * Every read and write names the owner and the bot. Signing out of a site forgets what was seen on it (forgetSite).
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../auth/supabase.js";
import type { Picked } from "./pages.js";

export interface Seen { source: string; lines: string[]; down: string; at: number; pages?: Picked }
export interface Find { job: string; text: string; at: number }

export interface LookStore {
  seen(userId: string, botId: string, job: string): Promise<Seen[]>;
  keep(userId: string, botId: string, job: string, seen: readonly Seen[]): Promise<void>;
  /** A job that is gone, or a source it no longer looks at, with the pages found on it. */
  forget(userId: string, botId: string, job: string, source?: string): Promise<void>;
  /** They signed out of the site: what any bot of theirs saw on it. */
  forgetSite(userId: string, site: string): Promise<void>;
  find(userId: string, botId: string, f: Find): Promise<void>;
  /** The latest first. `after`: only those since then. */
  finds(userId: string, botId: string, o?: { job?: string; after?: number; limit?: number }): Promise<Find[]>;
}

export const FINDS_KEPT_MS = 60 * 86_400_000;
export const FIND_CHARS = 1000;
/** Words cut to what is kept, whole: half an emoji or a control character is refused by the database, and what was seen would be new again each time. */
export const keepable = (s: string, max: number): string => s.slice(0, max)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
const FINDS_LIMIT = 40;

export class MemoryLookStore implements LookStore {
  private readonly rows = new Map<string, Seen & { userId: string; botId: string; job: string }>();
  private found: Array<Find & { userId: string; botId: string }> = [];
  private readonly k = (botId: string, job: string, source: string): string => `${botId}\u0000${job}\u0000${source}`;

  async seen(userId: string, botId: string, job: string): Promise<Seen[]> {
    return [...this.rows.values()].filter((r) => r.userId === userId && r.botId === botId && r.job === job).map((r) => ({ source: r.source, lines: [...r.lines], down: r.down, at: r.at, ...(r.pages ? { pages: r.pages } : {}) }));
  }
  async keep(userId: string, botId: string, job: string, seen: readonly Seen[]): Promise<void> {
    for (const s of seen) this.rows.set(this.k(botId, job, s.source), { ...s, lines: [...s.lines], userId, botId, job });
  }
  async forget(userId: string, botId: string, job: string, source?: string): Promise<void> {
    const gone = source === undefined ? null : [source, ...(this.rows.get(this.k(botId, job, source))?.pages?.urls ?? [])];
    for (const [k, r] of this.rows) if (r.userId === userId && r.botId === botId && r.job === job && (!gone || gone.includes(r.source))) this.rows.delete(k);
  }
  async forgetSite(userId: string, site: string): Promise<void> {
    for (const [k, r] of this.rows) if (r.userId === userId && r.source === site) this.rows.delete(k);
  }
  async find(userId: string, botId: string, f: Find): Promise<void> {
    this.found = [{ ...f, text: keepable(f.text, FIND_CHARS), userId, botId }, ...this.found.filter((x) => x.botId !== botId || x.at > f.at - FINDS_KEPT_MS)];
  }
  async finds(userId: string, botId: string, o: { job?: string; after?: number; limit?: number } = {}): Promise<Find[]> {
    return this.found.filter((x) => x.userId === userId && x.botId === botId && (!o.job || x.job === o.job) && x.at > (o.after ?? -Infinity))
      .sort((a, b) => b.at - a.at).slice(0, o.limit ?? FINDS_LIMIT).map(({ job, text, at }) => ({ job, text, at }));
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (n: number): string => new Date(n).toISOString();
const pickedOf = (v: unknown): { pages?: Picked } => {
  const p = v as Partial<Picked> | null | undefined;
  return p && Array.isArray(p.urls) && typeof p.at === "number" && typeof p.for === "string" ? { pages: { urls: p.urls.filter((u): u is string => typeof u === "string"), at: p.at, for: p.for } } : {};
};
const bad = (what: string, error: { message: string } | null): void => { if (error) throw new Error(`bot looks: ${what}: ${error.message}`); };

export class SupabaseLookStore implements LookStore {
  constructor(private readonly sb: SupabaseClient) {}

  async seen(userId: string, botId: string, job: string): Promise<Seen[]> {
    if (!UUID.test(botId)) return [];
    const { data, error } = await this.sb.from("bot_looks").select("source, lines, down, seen_at, pages").eq("user_id", userId).eq("bot_id", botId).eq("job_key", job)
      .returns<Array<{ source: string; lines: unknown; down: string | null; seen_at: string; pages: unknown }>>();
    bad("read", error);
    return (data ?? []).map((r) => ({ source: r.source, lines: Array.isArray(r.lines) ? r.lines.filter((x): x is string => typeof x === "string") : [], down: r.down ?? "", at: Date.parse(r.seen_at) || 0, ...pickedOf(r.pages) }));
  }

  async keep(userId: string, botId: string, job: string, seen: readonly Seen[]): Promise<void> {
    if (!UUID.test(botId) || !seen.length) return;
    const { error } = await this.sb.from("bot_looks").upsert(seen.map((s) => ({
      user_id: userId, bot_id: botId, job_key: job, source: s.source, lines: s.lines, down: keepable(s.down, 200), seen_at: iso(s.at), pages: s.pages ?? null,
    })), { onConflict: "bot_id,job_key,source" });
    bad("keep", error);
  }

  async forget(userId: string, botId: string, job: string, source?: string): Promise<void> {
    if (!UUID.test(botId)) return;
    let q = this.sb.from("bot_looks").delete().eq("user_id", userId).eq("bot_id", botId).eq("job_key", job);
    if (source !== undefined) {
      const { data } = await this.sb.from("bot_looks").select("pages").eq("user_id", userId).eq("bot_id", botId).eq("job_key", job).eq("source", source).maybeSingle();
      q = q.in("source", [source, ...(pickedOf(data?.pages).pages?.urls ?? [])]);
    }
    bad("forget", (await q).error);
  }

  async forgetSite(userId: string, site: string): Promise<void> {
    bad("forget a site", (await this.sb.from("bot_looks").delete().eq("user_id", userId).eq("source", site)).error);
  }

  async find(userId: string, botId: string, f: Find): Promise<void> {
    if (!UUID.test(botId) || !f.text.trim()) return;
    const { error } = await this.sb.from("bot_finds").insert({ id: randomUUID(), user_id: userId, bot_id: botId, job_key: f.job, text: keepable(f.text, FIND_CHARS), found_at: iso(f.at) });
    bad("keep a find", error);
    await this.sb.from("bot_finds").delete().eq("user_id", userId).eq("bot_id", botId).lt("found_at", iso(f.at - FINDS_KEPT_MS));
  }

  async finds(userId: string, botId: string, o: { job?: string; after?: number; limit?: number } = {}): Promise<Find[]> {
    if (!UUID.test(botId)) return [];
    let q = this.sb.from("bot_finds").select("job_key, text, found_at").eq("user_id", userId).eq("bot_id", botId);
    if (o.job) q = q.eq("job_key", o.job);
    if (o.after !== undefined) q = q.gt("found_at", iso(o.after));
    const { data, error } = await q.order("found_at", { ascending: false }).limit(o.limit ?? FINDS_LIMIT).returns<Array<{ job_key: string; text: string; found_at: string }>>();
    bad("read finds", error);
    return (data ?? []).map((r) => ({ job: r.job_key, text: r.text, at: Date.parse(r.found_at) || 0 }));
  }
}

let current: LookStore | null = null;
export function lookStore(): LookStore {
  if (!current) { const sb = supabase(); current = sb ? new SupabaseLookStore(sb) : new MemoryLookStore(); }
  return current;
}
