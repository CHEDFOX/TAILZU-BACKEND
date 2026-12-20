/**
 * WHAT IS KEPT OF A RESEARCH RUN (migration 0131, docs/site-research.md): one row per ask, found again by its id.
 *
 *   get(id)                a run, read back through the same checks as the card's token
 *   save(r)                keep it as it now stands
 *   forget(ownerId, site)  their runs for one site, gone
 *
 * Supabase with the service key when the server has one, else memory (a restart forgets it, as the other stores here).
 * A row is data when it is read back: its options go through readOrderToken (a card opens a real site), its candidates
 * are cleaned to shape, and a missing table or column reads as nothing rather than as an error.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../../auth/supabase.js";
import { KINDS, type SiteKind } from "../history/kinds.js";
import { safeImage } from "../history/pictures.js";
import { readOrderToken } from "../history/token.js";
import type { Brief, Candidate, Research, ResearchState } from "./types.js";

const STATES: readonly ResearchState[] = ["reading", "reviewing", "done", "failed", "asking"];
/** Options are written whole, so the cap on reading them back is the wider one: three cards with a buyer's words each. */
const OPTIONS_CHARS = 20_000;

const ms = (s: unknown): number | undefined => (typeof s === "string" && s ? new Date(s).getTime() : undefined);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown, max: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < max ? v : undefined);
const strings = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v.map((x) => text(x, max)).filter(Boolean).slice(0, n) : []);

function briefOf(v: unknown, site: string): Brief {
  const b = (v ?? {}) as Record<string, unknown>;
  const kind = typeof b.kind === "string" && b.kind in KINDS ? (b.kind as SiteKind) : "shopping";
  const bg = (b.budget ?? {}) as Record<string, unknown>;
  const max = num(bg.max, 10_000_001), min = num(bg.min, 10_000_001);
  const near = text(b.near, 80);
  return {
    site, kind, want: text(b.want, 160),
    ...(near ? { near } : {}),
    ...(max || min ? { budget: { ...(max ? { max } : {}), ...(min ? { min } : {}), by: bg.by === "orders" ? "orders" as const : "said" as const } } : {}),
    ...(b.lean === "value" || b.lean === "premium" ? { lean: b.lean } : {}),
    likes: strings(b.likes, 8, 160), musts: strings(b.musts, 5, 30),
    ...whenOfStored(b.when),
    ...byOfStored(b.by),
  };
}

const SLOTS = ["breakfast", "lunch", "evening", "dinner", "late"] as const;
/** By when they need it, as kept. */
function byOfStored(v: unknown): { by?: Brief["by"] } {
  const b = (v ?? {}) as Record<string, unknown>;
  const days = typeof b.days === "number" && Number.isInteger(b.days) && b.days >= 0 && b.days <= 60 ? b.days : undefined;
  const said = text(b.said, 40);
  return days !== undefined && said ? { by: { days, said } } : {};
}
/** When they asked, as kept: a part of the day it knows, words, an hour. A brief kept before it had one has none. */
function whenOfStored(v: unknown): { when?: Brief["when"] } {
  const w = (v ?? {}) as Record<string, unknown>;
  const slot = SLOTS.find((x) => x === w.slot), said = text(w.said, 40);
  const hour = typeof w.hour === "number" && Number.isInteger(w.hour) && w.hour >= 0 && w.hour < 24 ? w.hour : undefined;
  const date = typeof w.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(w.date) ? w.date : "";
  const day = typeof w.day === "number" && Number.isInteger(w.day) && w.day >= 0 && w.day < 7 ? w.day : undefined;
  return slot && said && hour !== undefined && date && day !== undefined ? { when: { slot, said, hour, date, day } } : {};
}

function candidatesOf(v: unknown, site: string): Candidate[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 12).flatMap((x) => {
    const c = (x ?? {}) as Record<string, unknown>;
    const name = text(c.name, 160);
    if (!name) return [];
    const by = text(c.by, 80), note = text(c.note, 60);
    const price = num(c.price, 10_000_000), rating = typeof c.rating === "number" && c.rating > 0 && c.rating <= 5 ? c.rating : undefined;
    const ratings = typeof c.ratings === "number" && Number.isInteger(c.ratings) && c.ratings > 0 && c.ratings < 100_000_000 ? c.ratings : undefined;
    const url = typeof c.url === "string" && c.url.length <= 600 && new RegExp(`^https://(?:[a-z0-9-]+\\.)*${site.replace(/\./g, "\\.")}(?:[/?#]|$)`, "i").test(c.url) ? c.url : "";
    const image = safeImage(c.image, site);
    const mins = num(c.mins, 181);
    const arrives = text(c.arrives, 40);
    return [{
      name, ...(by ? { by } : {}), ...(price ? { price } : {}), ...(rating ? { rating } : {}), ...(ratings ? { ratings } : {}),
      ...(url ? { url } : {}), ...(image ? { image } : {}), ...(note ? { note } : {}), ...(mins ? { mins } : {}), ...(c.closed === true ? { closed: true } : {}), ...(arrives ? { arrives } : {}),
    }];
  });
}

function rowToResearch(r: Record<string, unknown>): Research {
  const site = text(r.site, 120);
  const state = STATES.find((s) => s === r.state) ?? "failed";
  const options = Array.isArray(r.options) ? readOrderToken(JSON.stringify({ v: 1, options: r.options }), 3, OPTIONS_CHARS) : [];
  const candidates = Array.isArray(r.candidates) ? candidatesOf(r.candidates, site) : undefined;
  const looked = text(r.looked, 80), doneAt = ms(r.done_at);
  const tz = typeof r.tz === "number" && Number.isFinite(r.tz) && Math.abs(r.tz) <= 840 ? Math.round(r.tz) : 330;
  return {
    id: String(r.id), ownerId: String(r.owner_id), site, words: text(r.words, 300), tz, state,
    ...(r.need === "location" ? { need: "location" as const } : {}),
    brief: briefOf(r.brief, site),
    ...(candidates ? { candidates } : {}),
    ...(options.length ? { options } : {}),
    ...(looked ? { looked } : {}),
    at: ms(r.created_at) ?? 0,
    ...(doneAt ? { doneAt } : {}),
  };
}

export class ResearchStore {
  private readonly rows = new Map<string, Research>();

  constructor(private readonly db: SupabaseClient | null = supabase()) {}

  async get(id: string): Promise<Research | null> {
    if (!this.db) { const r = this.rows.get(id); return r ? structuredClone(r) : null; }
    const { data } = await this.db.from("site_research").select("*").eq("id", id).maybeSingle();
    return data ? rowToResearch(data as Record<string, unknown>) : null;
  }

  async save(r: Research): Promise<void> {
    if (!this.db) { this.rows.set(r.id, structuredClone(r)); return; }
    await this.db.from("site_research").upsert({
      id: r.id, owner_id: r.ownerId, site: r.site, words: r.words, tz: r.tz, state: r.state, need: r.need ?? null,
      brief: r.brief, candidates: r.candidates ?? null,
      options: r.options?.length ? r.options : null,
      looked: r.looked ?? null, created_at: new Date(r.at).toISOString(), done_at: r.doneAt ? new Date(r.doneAt).toISOString() : null,
    }, { onConflict: "id" });
  }

  async forget(ownerId: string, site: string): Promise<void> {
    if (!this.db) {
      for (const [id, r] of this.rows) if (r.ownerId === ownerId && r.site === site) this.rows.delete(id);
      return;
    }
    await this.db.from("site_research").delete().eq("owner_id", ownerId).eq("site", site);
  }
}

let shared: ResearchStore | null = null;
export const researchStore = (): ResearchStore => (shared ??= new ResearchStore());
