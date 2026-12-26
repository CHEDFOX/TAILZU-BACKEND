/**
 * WHAT THE BOTS APP WRITES DOWN FOR ACTIVITY: an answer a bot gave through Ask, a payment the person says they made, and what an Ask run on their computer came to.
 *
 *   ask    which bot answered, what was asked (cut to 200 characters), and what the answer cost in paise: through Ask
 *          (/v1/shell/ask, which Xode's page uses too) or on a bot's own page and chat (routes/bots/botsBots.ts), once each
 *   paid   which bot filled the payment in, what it was for, to whom, how much: the person's own word that they pressed pay
 *          in their UPI app (bots.approve). Tailzu never pays, so this is the receipt of what they did, not proof of a transfer.
 *
 *   did    an Ask run on their computer that ended (noteDid): what they said, whether it did something there or only answered, and, where it did, the words it ended with. Its caller
 *          writes it down only where the run's words may be kept at all (context/keep.ts keepResult said yes): never from a private window or a private app. It stands in
 *          the table as an `ask` of the bot "computer:did" or "computer:answered", its closing words where a payment has its payee, so there is no new kind to migrate.
 *          forgetDid takes all of them away again: called by whatever forgets a person's words (routes/ask/context.ts, routes/bots/botsYou.ts)
 *
 * The other rows of the feed are the records their own parts keep (Xode jobs, connected-app tasks, history); these two had
 * no record anywhere, so the shell keeps them: migration 0040 (bots_app_events), with a memory twin for tests and a server with
 * no Supabase. Written with the service key; a person's own token can read their own rows and write none. A row older than
 * KEEP_DAYS is dropped the next time the person writes one.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { supabase } from "../auth/supabase.js";
import { TOPIC } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import type { FeedEvent } from "./feed.js";

export const KEEP_DAYS = 90;
const TITLE_MAX = 200, PAYEE_MAX = 120;

export type NewEvent = Omit<FeedEvent, "id" | "at">;

export interface EventStore {
  add(userId: string, e: NewEvent, now: number): Promise<FeedEvent>;
  /** Newest first, since `since`; `kind`: only those, so that a hundred questions never push a payment out. */
  list(userId: string, since: number, limit?: number, kind?: FeedEvent["kind"]): Promise<FeedEvent[]>;
  get(userId: string, id: string): Promise<FeedEvent | null>;
  /** Whether the person has any row at all. */
  any(userId: string): Promise<boolean>;
  /** Every `did` row of theirs, gone. The receipts and the bots' answers stay. */
  forgetDid(userId: string): Promise<void>;
}

/** A row as it is kept: its words cut, its numbers whole and not below zero. */
export function cleanEvent(e: NewEvent): NewEvent {
  // Never cut through the middle of an emoji: half of one is a letter the table does not take, and the whole row would be lost with it.
  const one = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n).replace(/[\uD800-\uDBFF]$/, "");
  return {
    kind: e.kind, bot: one(e.bot, 64) || "tailzu", title: one(e.title, TITLE_MAX) || (e.kind === "paid" ? "Payment" : "Ask"),
    paise: Math.max(0, Math.round(e.paise || 0)), amountPaise: Math.max(0, Math.round(e.amountPaise || 0)), payee: one(e.payee, PAYEE_MAX),
    ...(e.kind === "did" ? { bot: "tailzu", result: one(e.result ?? "", PAYEE_MAX), acted: !!e.acted } : {}),
  };
}

/** How a run on the computer stands in a table that knows only asks and payments. */
const THERE = "computer:";
const kept = (e: NewEvent): Pick<Row, "kind" | "bot" | "payee"> => (e.kind === "did" ? { kind: "ask", bot: `${THERE}${e.acted ? "did" : "answered"}`, payee: e.result ?? "" } : { kind: e.kind, bot: e.bot, payee: e.payee });

export class MemoryEventStore implements EventStore {
  private rows = new Map<string, FeedEvent[]>();
  async add(userId: string, e: NewEvent, now: number) {
    const row: FeedEvent = { id: randomUUID(), ...cleanEvent(e), at: now };
    const kept = (this.rows.get(userId) ?? []).filter((r) => now - r.at < KEEP_DAYS * 86_400_000);
    this.rows.set(userId, [row, ...kept]);
    return row;
  }
  async list(userId: string, since: number, limit = 100, kind?: FeedEvent["kind"]) {
    return (this.rows.get(userId) ?? []).filter((r) => r.at >= since && (!kind || r.kind === kind)).sort((a, b) => b.at - a.at).slice(0, limit);
  }
  async get(userId: string, id: string) {
    return (this.rows.get(userId) ?? []).find((r) => r.id === id) ?? null;
  }
  async any(userId: string) {
    return (this.rows.get(userId)?.length ?? 0) > 0;
  }
  async forgetDid(userId: string) {
    this.rows.set(userId, (this.rows.get(userId) ?? []).filter((r) => r.kind !== "did"));
  }
}

interface Row { id: string; kind: "ask" | "paid"; bot: string; title: string; paise: number; amount_paise: number | string; payee: string; created_at: string }
const COLUMNS = "id, kind, bot, title, paise, amount_paise, payee, created_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const of = (r: Row): FeedEvent => ({
  id: r.id, title: r.title, paise: r.paise, amountPaise: Number(r.amount_paise), at: Date.parse(r.created_at),
  ...(r.kind === "ask" && r.bot.startsWith(THERE) ? { kind: "did" as const, bot: "tailzu", payee: "", result: r.payee, acted: r.bot === `${THERE}did` } : { kind: r.kind, bot: r.bot, payee: r.payee }),
});

class SupabaseEventStore implements EventStore {
  constructor(private readonly sb: SupabaseClient) {}
  async add(userId: string, e: NewEvent, now: number) {
    const c = cleanEvent(e);
    const { data, error } = await this.sb.from("bots_app_events").insert({
      user_id: userId, ...kept(c), title: c.title, paise: c.paise, amount_paise: c.amountPaise, created_at: new Date(now).toISOString(),
    }).select(COLUMNS).single<Row>();
    if (error || !data) throw new Error(`bots_app_events: add failed: ${error?.message ?? "no row"}`);
    // The old rows go with the next write: nothing else ever reads them.
    void this.sb.from("bots_app_events").delete().eq("user_id", userId).lt("created_at", new Date(now - KEEP_DAYS * 86_400_000).toISOString()).then(() => undefined, () => undefined);
    return of(data);
  }
  async list(userId: string, since: number, limit = 100, kind?: FeedEvent["kind"]) {
    const rows = this.sb.from("bots_app_events").select(COLUMNS).eq("user_id", userId).gte("created_at", new Date(since).toISOString());
    const only = !kind ? rows : kind === "paid" ? rows.eq("kind", "paid") : kind === "did" ? rows.eq("kind", "ask").like("bot", `${THERE}%`) : rows.eq("kind", "ask").not("bot", "like", `${THERE}%`);
    const { data, error } = await only.order("created_at", { ascending: false }).limit(limit).returns<Row[]>();
    if (error) throw new Error(`bots_app_events: list failed: ${error.message}`);
    return (data ?? []).map(of);
  }
  async get(userId: string, id: string) {
    if (!UUID.test(id)) return null;
    const { data, error } = await this.sb.from("bots_app_events").select(COLUMNS).eq("user_id", userId).eq("id", id).maybeSingle<Row>();
    if (error) throw new Error(`bots_app_events: read failed: ${error.message}`);
    return data ? of(data) : null;
  }
  async any(userId: string) {
    const { data, error } = await this.sb.from("bots_app_events").select("id").eq("user_id", userId).limit(1);
    if (error) throw new Error(`bots_app_events: read failed: ${error.message}`);
    return (data ?? []).length > 0;
  }
  async forgetDid(userId: string) {
    const { error } = await this.sb.from("bots_app_events").delete().eq("user_id", userId).eq("kind", "ask").like("bot", `${THERE}%`);
    if (error) throw new Error(`bots_app_events: delete failed: ${error.message}`);
  }
}

let current: EventStore | null = null;

/** Supabase when the server has it, else memory. */
export function eventStore(): EventStore {
  if (!current) {
    const sb = supabase();
    current = sb ? new SupabaseEventStore(sb) : new MemoryEventStore();
  }
  return current;
}

/** What an Ask run on their computer came to, for Activities. Only for a run whose words may be kept (context/keep.ts keepResult): that is the caller's to know. */
export async function noteDid(userId: string, run: { said: string; result: string; acted: boolean }, d: { store?: EventStore; now?: number } = {}): Promise<void> {
  if (!run.said.trim() || !run.result.trim()) return;
  // An answer is shown there only as one more of the day's count: its words are not written down for that.
  await (d.store ?? eventStore()).add(userId, { kind: "did", bot: "tailzu", title: run.said, paise: 0, amountPaise: 0, payee: "", result: run.acted ? run.result : "", acted: run.acted }, d.now ?? Date.now());
  livePublish(userId, [TOPIC.activity]);
}

/** What Ask did there, forgotten: for whatever forgets what X0 keeps of them: these are a copy of those words. */
export async function forgetDid(userId: string, d: { store?: EventStore } = {}): Promise<void> {
  await (d.store ?? eventStore()).forgetDid(userId);
  livePublish(userId, [TOPIC.activity]);
}
