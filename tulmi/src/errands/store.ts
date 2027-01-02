/**
 * THE JOBS X0 IS DOING BY ITSELF (migration 0145, errands), with a memory twin for tests and a server with no database.
 *
 * `claim` is how one server alone does a job: it raises the epoch, and every `save` says the epoch it was claimed at, so a server that was
 * slow and lost the job cannot write over the one that took it. Where there is a database and it cannot be written, this throws: a job is
 * never taken on that a restart would forget.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import type { Errand } from "./types.js";

export interface ErrandStore {
  add(e: Errand): Promise<void>;
  get(userId: string, id: string): Promise<Errand | null>;
  /** Newest first. */
  list(userId: string, limit: number): Promise<Errand[]>;
  /** Working, due, and nobody's. */
  due(now: number, limit: number): Promise<Errand[]>;
  claim(id: string, epoch: number, holder: string, until: number, now: number): Promise<Errand | null>;
  /** Everything but who holds it. False when the job is no longer this epoch's. */
  save(e: Errand, now: number): Promise<boolean>;
  /** Still doing it. False when the job is no longer this epoch's. */
  hold(id: string, epoch: number, until: number): Promise<boolean>;
  /** Let go, to be looked at again at `nextAt`. */
  release(id: string, epoch: number, nextAt: number): Promise<void>;
  /** Look at it now. */
  wake(userId: string, id: string, now: number): Promise<void>;
  /** One that ended, going again with these steps. False when it is no longer as it was read: somebody was quicker. */
  reopen(e: Errand, now: number): Promise<boolean>;
  /** Stopped, whoever holds it. Null when it had already ended. */
  stop(userId: string, id: string, now: number): Promise<Errand | null>;
}

const copy = (e: Errand): Errand => structuredClone(e);

export class MemoryErrandStore implements ErrandStore {
  private readonly rows = new Map<string, Errand>();
  private mine(id: string, epoch: number): Errand | null {
    const r = this.rows.get(id);
    return r && r.epoch === epoch && r.state === "working" ? r : null;
  }
  async add(e: Errand) { this.rows.set(e.id, copy(e)); }
  async get(userId: string, id: string) { const r = this.rows.get(id); return r && r.userId === userId ? copy(r) : null; }
  async list(userId: string, limit: number) {
    return [...this.rows.values()].filter((r) => r.userId === userId).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(copy);
  }
  async due(now: number, limit: number) {
    return [...this.rows.values()].filter((r) => r.state === "working" && r.nextAt <= now && (r.heldUntil ?? 0) <= now)
      .sort((a, b) => a.nextAt - b.nextAt).slice(0, limit).map(copy);
  }
  async claim(id: string, epoch: number, holder: string, until: number, now: number) {
    const r = this.mine(id, epoch);
    if (!r || (r.heldUntil ?? 0) > now) return null;
    Object.assign(r, { epoch: epoch + 1, holder, heldUntil: until });
    return copy(r);
  }
  async save(e: Errand, now: number) {
    const r = this.mine(e.id, e.epoch);
    if (!r) return false;
    this.rows.set(e.id, { ...copy(e), holder: r.holder, heldUntil: r.heldUntil, nextAt: r.nextAt, updatedAt: now });
    return true;
  }
  async hold(id: string, epoch: number, until: number) { const r = this.mine(id, epoch); if (r) r.heldUntil = until; return !!r; }
  async release(id: string, epoch: number, nextAt: number) {
    const r = this.mine(id, epoch);
    if (r) Object.assign(r, { holder: null, heldUntil: null, nextAt });
  }
  async wake(userId: string, id: string, now: number) { const r = this.rows.get(id); if (r && r.userId === userId && r.state === "working") r.nextAt = now; }
  async reopen(e: Errand, now: number) {
    const r = this.rows.get(e.id);
    if (!r || r.userId !== e.userId || r.state !== "done" || r.epoch !== e.epoch) return false;
    this.rows.set(e.id, { ...copy(e), state: "working", epoch: e.epoch + 1, holder: null, heldUntil: null, nextAt: now, updatedAt: now });
    return true;
  }
  async stop(userId: string, id: string, now: number) {
    const r = this.rows.get(id);
    if (!r || r.userId !== userId || r.state !== "working") return null;
    Object.assign(r, { state: "stopped", holder: null, heldUntil: null, epoch: r.epoch + 1, updatedAt: now });
    return copy(r);
  }
}

const TABLE = "errands";
const COLUMNS = "id, user_id, said, state, job, epoch, holder, held_until, next_at, created_at, updated_at";

/** The part of a job kept as one piece: nothing is looked up by it. */
type Job = Pick<Errand, "title" | "brief" | "tz" | "steps" | "budgetPaise" | "spentPaise" | "asked" | "reviews">;

interface Row {
  id: string; user_id: string; said: string; state: Errand["state"]; job: Job; epoch: number; holder: string | null; held_until: string | null;
  next_at: string; created_at: string; updated_at: string;
}

const iso = (n: number): string => new Date(n).toISOString();
const ms = (s: string | null): number | null => (s ? Date.parse(s) : null);
const jobOf = (e: Errand): Job => ({ title: e.title, ...(e.brief ? { brief: e.brief } : {}), tz: e.tz, steps: e.steps, budgetPaise: e.budgetPaise, spentPaise: e.spentPaise, asked: e.asked, ...(e.reviews ? { reviews: e.reviews } : {}) });
const fromRow = (r: Row): Errand => ({
  ...r.job, id: r.id, userId: r.user_id, said: r.said, state: r.state, epoch: r.epoch, holder: r.holder, heldUntil: ms(r.held_until),
  nextAt: Date.parse(r.next_at), createdAt: Date.parse(r.created_at), updatedAt: Date.parse(r.updated_at),
});

export class SupabaseErrandStore implements ErrandStore {
  constructor(private readonly sb: SupabaseClient) {}
  private no(what: string, error: { message: string } | null): void { if (error) throw new Error(`${TABLE}: ${what} failed: ${error.message}`); }

  async add(e: Errand) {
    const { error } = await this.sb.from(TABLE).insert({
      id: e.id, user_id: e.userId, said: e.said, state: e.state, job: jobOf(e), epoch: e.epoch, next_at: iso(e.nextAt), created_at: iso(e.createdAt), updated_at: iso(e.updatedAt),
    });
    this.no("add", error);
  }
  async get(userId: string, id: string) {
    const { data, error } = await this.sb.from(TABLE).select(COLUMNS).eq("user_id", userId).eq("id", id).maybeSingle<Row>();
    this.no("read", error);
    return data ? fromRow(data) : null;
  }
  async list(userId: string, limit: number) {
    const { data, error } = await this.sb.from(TABLE).select(COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(limit).returns<Row[]>();
    this.no("list", error);
    return (data ?? []).map(fromRow);
  }
  async due(now: number, limit: number) {
    const { data, error } = await this.sb.from(TABLE).select(COLUMNS).eq("state", "working").lte("next_at", iso(now))
      .or(`held_until.is.null,held_until.lte.${iso(now)}`).order("next_at", { ascending: true }).limit(limit).returns<Row[]>();
    this.no("due", error);
    return (data ?? []).map(fromRow);
  }
  async claim(id: string, epoch: number, holder: string, until: number, now: number) {
    const { data, error } = await this.sb.from(TABLE).update({ epoch: epoch + 1, holder, held_until: iso(until) })
      .eq("id", id).eq("epoch", epoch).eq("state", "working").or(`held_until.is.null,held_until.lte.${iso(now)}`).select(COLUMNS).maybeSingle<Row>();
    this.no("claim", error);
    return data ? fromRow(data) : null;
  }
  private async mine(id: string, epoch: number, patch: Record<string, unknown>, what: string): Promise<boolean> {
    const { data, error } = await this.sb.from(TABLE).update(patch).eq("id", id).eq("epoch", epoch).eq("state", "working").select("id");
    this.no(what, error);
    return (data ?? []).length > 0;
  }
  save(e: Errand, now: number) { return this.mine(e.id, e.epoch, { state: e.state, job: jobOf(e), updated_at: iso(now) }, "save"); }
  hold(id: string, epoch: number, until: number) { return this.mine(id, epoch, { held_until: iso(until) }, "hold"); }
  async release(id: string, epoch: number, nextAt: number) { await this.mine(id, epoch, { holder: null, held_until: null, next_at: iso(nextAt) }, "release"); }
  async wake(userId: string, id: string, now: number) {
    const { error } = await this.sb.from(TABLE).update({ next_at: iso(now) }).eq("user_id", userId).eq("id", id).eq("state", "working");
    this.no("wake", error);
  }
  async reopen(e: Errand, now: number) {
    const { data, error } = await this.sb.from(TABLE).update({ state: "working", job: jobOf(e), epoch: e.epoch + 1, holder: null, held_until: null, next_at: iso(now), updated_at: iso(now) })
      .eq("user_id", e.userId).eq("id", e.id).eq("epoch", e.epoch).eq("state", "done").select("id");
    this.no("reopen", error);
    return (data ?? []).length > 0;
  }
  async stop(userId: string, id: string, now: number) {
    // Read, then written only if nobody took it in between: tried again, since a stop must not lose to a save's claim.
    for (let i = 0; i < 5; i++) {
      const e = await this.get(userId, id);
      if (!e || e.state !== "working") return null;
      const { data, error } = await this.sb.from(TABLE).update({ state: "stopped", holder: null, held_until: null, epoch: e.epoch + 1, updated_at: iso(now) })
        .eq("user_id", userId).eq("id", id).eq("epoch", e.epoch).eq("state", "working").select(COLUMNS).maybeSingle<Row>();
      this.no("stop", error);
      if (data) return fromRow(data);
    }
    throw new Error(`${TABLE}: stop failed: the job kept moving`);
  }
}

let current: ErrandStore | null = null;
/** Supabase when the server has it, else memory. */
export function errandStore(): ErrandStore {
  if (!current) { const sb = supabase(); current = sb ? new SupabaseErrandStore(sb) : new MemoryErrandStore(); }
  return current;
}
