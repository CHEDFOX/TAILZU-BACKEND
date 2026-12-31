/**
 * A TASK'S PLACE, KEPT (migration 0155 site_runs, docs/site-act.md "When the server restarts").
 *
 *   RunKeep.load(owner, id)          where a run had got to, or null
 *   RunKeep.save(owner, id, body)    as it stands, after each step and each thing the person said
 *   RunKeep.drop(owner, id)          started over
 *
 * What was done and said is about the person, so it is encrypted as their sessions are. A row nobody touched for a day goes. With no database a run is
 * in memory only (service.ts), as it always was.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../auth/supabase.js";
import { decrypt, encrypt } from "../../connectors/crypto.js";

const DAY_MS = 24 * 60 * 60_000, SWEEP_MS = 60 * 60_000;

export class RunKeep {
  private swept = 0;
  constructor(private readonly db: SupabaseClient | null = supabase(), private readonly now: () => number = Date.now) {}

  async load(owner: string, id: string): Promise<unknown> {
    if (!this.db) return null;
    const { data } = await this.db.from("site_runs").select("body").eq("owner_id", owner).eq("id", id).maybeSingle();
    if (!data?.body) return null;
    try { return JSON.parse(decrypt(String(data.body))); } catch { return null; }
  }

  async save(owner: string, id: string, body: unknown): Promise<void> {
    if (!this.db) return;
    const now = this.now();
    await this.db.from("site_runs").upsert({ id, owner_id: owner, body: encrypt(JSON.stringify(body)), updated_at: new Date(now).toISOString() }, { onConflict: "id" });
    if (now - this.swept < SWEEP_MS) return;
    this.swept = now;
    await this.db.from("site_runs").delete().lt("updated_at", new Date(now - DAY_MS).toISOString());
  }

  async drop(owner: string, id: string): Promise<void> {
    if (this.db) await this.db.from("site_runs").delete().eq("owner_id", owner).eq("id", id);
  }
}
