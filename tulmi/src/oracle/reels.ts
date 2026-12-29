/**
 * CHAMEN'S REELS: ONE READING OF ONE THING, WRITTEN FOR ONE PERSON, PAID, AND OF ITS TIME (docs/oracle.md "Suggestions and reels").
 *
 *   catalogOf(worker)            every suggestion there is (the worker's catalog: every system, subsystem and method), kept an hour
 *   openReel(deps, o)            the reel of `item` for whoever Chamen reads for now: the kept one while it holds (free), else nothing yet and
 *                                what one costs; with `write`, a new one is written, charged and kept
 *   freshUntil(fresh, now, tz)   a moment, a throw or a draw holds an hour; anything else until the end of their day
 *
 * NOT FREE. A reel is written by the chat model from the person's own chart and today's sky, so each one costs what the model charged (the
 * worker reports it in dollars; it is turned into paise here). It is held to Chamen's day budget, the same one its chat spends from, and
 * written down in the person's activity like an answer. Opening a reel again while it holds costs nothing; after that the reading has moved
 * on, and a new one is written and paid for.
 *
 * WHOSE. The chart is the one picked on Chamen's page (people.ts readFor): their own, someone they added, or a chart shared with them. A reel
 * is kept per chart, so Mom's tarot is not theirs.
 */
import { tzOr } from "../clock/clock.js";
import { DEFAULT_USD_INR, usdToPaise } from "../code/brain/money.js";
import { builtinBot } from "../bots/builtin.js";
import type { Sky } from "./birth.js";
import { readFor } from "./people.js";
import { profilePerson, sessionOf } from "./run.js";
import { oracleStore, type KeptReel, type OracleStore } from "./store.js";
import { OracleUnavailable, type OracleSuggestion, type OracleWorker } from "./worker.js";

/** What one reel costs, said before it is written: the model's usual charge, rounded up. */
export const REEL_PRICE_PAISE = 100;
/** Below this much left in Chamen's day budget, no reel is started. */
export const REEL_MIN_PAISE = 150;
const CATALOG_KEEP_MS = 60 * 60_000;

/** The meter a reel spends from (bots/service.ts): Chamen's day budget, shared with its chat. */
export interface ReelMeter {
  leftToday(userId: string, slug: string): number;
  spendToday(userId: string, botId: string, paise: number): void;
}

export interface ReelDeps {
  worker: OracleWorker | null;
  meter: ReelMeter | null;
  store?: OracleStore;
  events?: { add(userId: string, e: { kind: "ask"; bot: string; title: string; paise: number; amountPaise: number; payee: string }, now: number): Promise<unknown> };
  person?: (userId: string) => Promise<{ name?: string; gender?: "male" | "female" } | null>;
  fx?: number;
  now?: () => number;
}

export type ReelView = { title: string; cover: string; pages: Array<{ heading: string; body: string }> };

export type ReelResult =
  | { ok: true; item: OracleSuggestion; reel: ReelView | null; freshUntil: number | null; paise: number; price: number; whose: string }
  | { ok: false; status: number; code: string; message: string };

let kept: { at: number; items: OracleSuggestion[]; byId: Map<string, OracleSuggestion> } | null = null;

/** Every suggestion there is, from the worker; an hour at a time. */
export async function catalogOf(worker: OracleWorker | null, now = Date.now()): Promise<Map<string, OracleSuggestion>> {
  if (kept && now - kept.at < CATALOG_KEEP_MS) return kept.byId;
  if (!worker?.catalog) return kept?.byId ?? new Map();
  try {
    const items = await worker.catalog();
    kept = { at: now, items, byId: new Map(items.map((i) => [i.id, i])) };
  } catch {
    if (!kept) return new Map();
  }
  return kept!.byId;
}

/** For tests: forget the kept catalog. */
export function resetReelCatalog(): void { kept = null; }

/** Until when a reel holds: an hour for a moment, a throw or a draw; else the end of the person's day (their clock; India's when unknown). */
export function freshUntil(fresh: "hour" | "day", now: number, tzOffsetMinutes?: number): number {
  if (fresh === "hour") return now + 60 * 60_000;
  const off = tzOr(tzOffsetMinutes) * 60_000;
  const local = now + off;
  const endOfDay = Math.floor(local / 86_400_000) * 86_400_000 + 86_400_000;
  return endOfDay - off;
}

/** The language a reel is written in: the app's, English for "auto". */
const languageOf = (l: string | null | undefined): string => {
  const x = (l ?? "").trim().toLowerCase();
  return !x || x === "auto" ? "en" : x.slice(0, 16);
};

export async function openReel(d: ReelDeps, o: { userId: string; item: string; write: boolean; tzOffsetMinutes?: number; language?: string | null }): Promise<ReelResult> {
  const now = d.now ?? Date.now;
  const store = d.store ?? oracleStore();
  const items = await catalogOf(d.worker, now());
  const item = items.get(o.item);
  if (!item) return { ok: false, status: 404, code: "not_found", message: "There is no such reading." };
  const profile = await (d.person ?? profilePerson)(o.userId).catch(() => null);
  const who = await readFor(o.userId, profile, store);
  if (!who.sky) return { ok: false, status: 409, code: "needs_sky", message: who.own ? "Add when and where you were born first." : `I don't have all of ${who.name}'s birth details yet.` };
  const language = languageOf(o.language);
  const whose = who.own ? "you" : who.name;

  const have = await store.getReel(o.userId, who.ref, item.id, language).catch(() => null);
  if (have && have.freshUntil > now()) {
    const { title, cover, pages } = have.body;
    return { ok: true, item, reel: { title, cover, pages }, freshUntil: have.freshUntil, paise: 0, price: REEL_PRICE_PAISE, whose };
  }
  if (!o.write) return { ok: true, item, reel: null, freshUntil: null, paise: 0, price: REEL_PRICE_PAISE, whose };

  if (!d.worker?.reel) return { ok: false, status: 503, code: "not_configured", message: "Chamen isn't set up on this server yet." };
  const def = builtinBot("oracle");
  const meter = d.meter && typeof d.meter.leftToday === "function" && typeof d.meter.spendToday === "function" ? d.meter : null;
  if (meter && def && meter.leftToday(o.userId, def.slug) < REEL_MIN_PAISE) {
    return { ok: false, status: 429, code: "bot_daily_limit", message: "Chamen has used its budget for today. It starts again tomorrow, or you can raise it in the bot's settings." };
  }
  let written;
  try {
    written = await d.worker.reel({ item: item.id, sky: who.sky as Sky, person: who.person, session: sessionOf(who.own ? o.userId : `${o.userId}:${who.ref}`), language });
  } catch (err) {
    const message = err instanceof OracleUnavailable ? err.message : "That reading couldn't be written just now. Nothing was charged; try again in a moment.";
    return { ok: false, status: 503, code: err instanceof OracleUnavailable ? err.code : "down", message };
  }
  const paise = usdToPaise(written.usd, d.fx ?? DEFAULT_USD_INR);
  if (meter && def) meter.spendToday(o.userId, def.id, paise);
  const until = freshUntil(item.fresh, now(), o.tzOffsetMinutes);
  const reel: KeptReel = {
    who: who.ref, item: item.id, language, paise, freshUntil: until, at: now(),
    body: { title: written.title, cover: written.cover, pages: written.pages, item },
  };
  await store.putReel(o.userId, reel).catch(() => undefined);
  await d.events?.add(o.userId, { kind: "ask", bot: "oracle", title: `${item.label} (${item.system})`, paise, amountPaise: 0, payee: "" }, now()).catch(() => undefined);
  return { ok: true, item, reel: { title: written.title, cover: written.cover, pages: written.pages }, freshUntil: until, paise, price: REEL_PRICE_PAISE, whose };
}
