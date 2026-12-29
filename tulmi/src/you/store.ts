/**
 * WHERE THE YOU TAB KEEPS ITS OWN THINGS (supabase/migrations/0041_you.sql): the person's settings (monthly limit, stop at it, what pings them, whether
 * their bots may use what they told them), what each bot answer cost, and the computers that helped before (no longer written; kept for "Download my data").
 *
 * Supabase with the service key when the server has one, else memory (a restart forgets it, as every other store here). A read that fails is the
 * defaults, never an error page: the screens draw what is true.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../auth/supabase.js";
import { DEFAULT_SETTINGS, cleanSettings, type YouSettings } from "./settings.js";

/** `by` is who really spent it when that is not `user_id`: someone on this person's shared plan (billing/planShare.ts, migration 0096). */
export interface SpendRow { bot: string; at: number; paise: number; by?: string }
export interface ComputerRow { deviceId: string; name: string; os: string; firstSeen: number; lastSeen: number }

export interface YouStore {
  getSettings(userId: string): Promise<YouSettings>;
  putSettings(userId: string, s: YouSettings, now: number): Promise<YouSettings>;
  /** People who turned the daily summary, or the update mail, on (for its clock), at most `limit`. */
  peopleWith(what: "summary" | "mail", limit: number): Promise<Array<{ userId: string; settings: YouSettings }>>;
  /** `by` names the person on `userId`'s shared plan whose use this was; left out, it was the account's own. */
  addSpend(userId: string, bot: string, paise: number, at: number, by?: string): Promise<void>;
  spendSince(userId: string, since: number): Promise<SpendRow[]>;
  listComputers(userId: string): Promise<ComputerRow[]>;
  /** Every row of this person's here, for "Download my data". */
  exportRows(userId: string): Promise<{ settings: YouSettings; spend: SpendRow[]; computers: ComputerRow[] }>;
}

const SPEND_READ_MAX = 5000;
const COMPUTERS_MAX = 20;

// -------------------------------------------------------------------- memory

export class MemoryYouStore implements YouStore {
  private readonly settings = new Map<string, YouSettings>();
  private readonly spend = new Map<string, SpendRow[]>();
  private readonly computers = new Map<string, Map<string, ComputerRow>>();

  async getSettings(userId: string) { return structuredClone(this.settings.get(userId) ?? DEFAULT_SETTINGS); }
  async putSettings(userId: string, s: YouSettings) { this.settings.set(userId, structuredClone(s)); return structuredClone(s); }
  async peopleWith(what: "summary" | "mail", limit: number) {
    return [...this.settings].filter(([, s]) => s.notify[what]).slice(0, limit).map(([userId, settings]) => ({ userId, settings: structuredClone(settings) }));
  }
  async addSpend(userId: string, bot: string, paise: number, at: number, by?: string) {
    const list = this.spend.get(userId) ?? [];
    list.push({ bot, at, paise, ...(by && by !== userId ? { by } : {}) });
    // Forty days are all a month's screens read.
    this.spend.set(userId, list.filter((r) => at - r.at < 40 * 86_400_000).slice(-SPEND_READ_MAX));
  }
  async spendSince(userId: string, since: number) { return (this.spend.get(userId) ?? []).filter((r) => r.at >= since).map((r) => ({ ...r })); }
  async listComputers(userId: string) { return [...(this.computers.get(userId)?.values() ?? [])].sort((a, b) => b.lastSeen - a.lastSeen).map((c) => ({ ...c })); }
  async exportRows(userId: string) {
    return { settings: await this.getSettings(userId), spend: await this.spendSince(userId, 0), computers: await this.listComputers(userId) };
  }
}

// -------------------------------------------------------------------- supabase

const ms = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : 0) || 0;
const iso = (t: number): string => new Date(t).toISOString();

class SupabaseYouStore implements YouStore {
  constructor(private readonly sb: SupabaseClient) {}

  private settingsOf(r: Record<string, unknown> | null): YouSettings {
    if (!r) return structuredClone(DEFAULT_SETTINGS);
    return cleanSettings({ monthLimitPaise: r.month_limit_paise, stopAtLimit: r.stop_at_limit, notify: r.notify, privacy: r.privacy });
  }

  async getSettings(userId: string) {
    const { data, error } = await this.sb.from("you_settings").select("*").eq("user_id", userId).maybeSingle();
    if (error) throw new Error(`you store: ${error.message}`);
    return this.settingsOf(data as Record<string, unknown> | null);
  }

  async putSettings(userId: string, s: YouSettings, now: number) {
    const { error } = await this.sb.from("you_settings").upsert({
      user_id: userId, month_limit_paise: s.monthLimitPaise, stop_at_limit: s.stopAtLimit, notify: s.notify, privacy: s.privacy, updated_at: iso(now),
    }, { onConflict: "user_id" });
    if (error) throw new Error(`you store: ${error.message}`);
    return structuredClone(s);
  }

  async peopleWith(what: "summary" | "mail", limit: number) {
    const { data, error } = await this.sb.from("you_settings").select("*").eq(`notify->>${what}`, "true").limit(limit);
    if (error) throw new Error(`you store: ${error.message}`);
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({ userId: String(r.user_id), settings: this.settingsOf(r) }));
  }

  async addSpend(userId: string, bot: string, paise: number, at: number, by?: string) {
    const row = { user_id: userId, bot: bot.slice(0, 64), paise: Math.max(0, Math.round(paise)), at: iso(at), ...(by && by !== userId ? { by } : {}) };
    let { error } = await this.sb.from("you_spend").insert(row);
    // A database without the `by` column yet (migration 0096) still records the spend; only who on a shared plan it was is lost.
    if (error && /\bby\b/i.test(error.message)) {
      const { by: _drop, ...plain } = row;
      ({ error } = await this.sb.from("you_spend").insert(plain));
    }
    if (error) throw new Error(`you store: ${error.message}`);
  }

  async spendSince(userId: string, since: number) {
    const read = (cols: string) => this.sb.from("you_spend").select(cols).eq("user_id", userId).gte("at", iso(since))
      .order("at", { ascending: false }).limit(SPEND_READ_MAX);
    let { data, error } = await read("bot, at, paise, by");
    // A database without the `by` column yet (migration 0096) still answers, without who on a shared plan each row was.
    if (error && /\bby\b/i.test(error.message)) ({ data, error } = await read("bot, at, paise"));
    if (error) throw new Error(`you store: ${error.message}`);
    return ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => ({
      bot: String(r.bot), at: ms(r.at), paise: Number(r.paise) || 0, ...(r.by ? { by: String(r.by) } : {}),
    }));
  }

  async listComputers(userId: string) {
    const { data, error } = await this.sb.from("you_computers").select("*").eq("user_id", userId).order("last_seen", { ascending: false }).limit(COMPUTERS_MAX);
    if (error) throw new Error(`you store: ${error.message}`);
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      deviceId: String(r.device_id), name: String(r.name ?? ""), os: String(r.os ?? ""), firstSeen: ms(r.first_seen), lastSeen: ms(r.last_seen),
    }));
  }

  async exportRows(userId: string) {
    const [settings, spend, computers] = await Promise.all([this.getSettings(userId), this.spendSince(userId, 0), this.listComputers(userId)]);
    return { settings, spend, computers };
  }
}

let current: YouStore | null = null;

/** The process's store: Supabase when the server has the service key, else memory. */
export function youStore(): YouStore {
  if (!current) {
    const sb = supabase();
    current = sb ? new SupabaseYouStore(sb) : new MemoryYouStore();
  }
  return current;
}

export function setYouStoreForTests(s: YouStore | null): void { current = s; }
