/**
 * WHAT WORKED ON A SITE BEFORE, FOR THE NEXT TIME (migration 0156 site_ways, docs/site-act.md "Learning a site").
 *
 *   WayKeep.of(owner, site)            the last few things done there and the way each went, newest first, a line each
 *   WayKeep.learn(owner, site, way)    a thing that was done, with the presses that got it there; the same thing again takes its place
 *   WayKeep.forget(owner, site)        signed out of it, or another account: nothing of it stays
 *   wayOf(trail)                       the way as it is kept: where, and what was pressed. Never what was typed
 *
 * One person's own, encrypted as their sessions are: the names on their pages are theirs. With no table nothing is learned, and nothing stops.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../auth/supabase.js";
import { decrypt, encrypt } from "../../connectors/crypto.js";

/** One step that moved the page: where it was done, and what. */
export interface Trod { at: string; did: string }
export interface Way { task: string; steps: string[] }

const KEPT = 12, TOLD = 4, STEPS = 14;

/** A page's address with nobody's numbers in it: a path is where, an order's own id is only this once. */
export function placeOf(url: string): string {
  try { return new URL(url).pathname.split("/").map((p) => (/\d{4,}/.test(p) || p.length > 40 ? "…" : p)).join("/").slice(0, 100) || "/"; } catch { return ""; }
}
export function wayOf(trail: readonly Trod[]): string[] {
  const out: string[] = [];
  for (const t of trail) { const s = `on ${t.at || "/"} ${t.did}`.slice(0, 160); if (out[out.length - 1] !== s) out.push(s); }
  return out.length > STEPS ? [...out.slice(0, 4), "…", ...out.slice(-(STEPS - 5))] : out;
}

const keyOf = (task: string): string => createHash("sha256").update((task.toLowerCase().match(/\p{L}{3,}/gu) ?? []).slice(0, 12).join(" ")).digest("hex").slice(0, 32);

export class WayKeep {
  constructor(private readonly db: SupabaseClient | null = supabase(), private readonly now: () => number = Date.now) {}

  async of(owner: string, site: string): Promise<string[]> {
    if (!this.db) return [];
    const { data } = await this.db.from("site_ways").select("body").eq("owner_id", owner).eq("site", site).order("updated_at", { ascending: false }).limit(TOLD);
    return (data ?? []).flatMap((r) => {
      try { const w = JSON.parse(decrypt(String(r.body))) as Way; return typeof w.task === "string" && Array.isArray(w.steps) ? [`"${w.task}": ${w.steps.join(", then ")}`.slice(0, 900)] : []; } catch { return []; }
    });
  }

  async learn(owner: string, site: string, way: Way): Promise<void> {
    if (!this.db || !way.steps.length) return;
    const key = keyOf(way.task);
    await this.db.from("site_ways").upsert({ owner_id: owner, site, key, body: encrypt(JSON.stringify({ task: way.task.slice(0, 160), steps: way.steps })), updated_at: new Date(this.now()).toISOString() }, { onConflict: "owner_id,site,key" });
    const { data } = await this.db.from("site_ways").select("key").eq("owner_id", owner).eq("site", site).order("updated_at", { ascending: false }).range(KEPT, KEPT + 40);
    if (data?.length) await this.db.from("site_ways").delete().eq("owner_id", owner).eq("site", site).in("key", data.map((r) => String(r.key)));
  }

  async forget(owner: string, site: string): Promise<void> {
    if (this.db) await this.db.from("site_ways").delete().eq("owner_id", owner).eq("site", site);
  }
}
