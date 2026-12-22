/**
 * THE BOTS PLATFORM, IN ONE PLACE: WHAT A PERSON'S BOTS ARE, WHAT THEY MAY DO, AND WHO MAY ASK THEM.
 *
 *   list / get / create / update / remove   a person's bots, and the four Tailzu ships (builtin.ts); a built-in is read-only
 *   draft / approve / test                  make a bot from a sentence (builder.ts), save it only when the person approves, talk to a draft before saving
 *   ask                                     the owner talks to a bot (run.ts), `/name` runs a saved command (commands.ts)
 *   voiceKit                                a built-in bot's own voice, memory, history and tools, for a live voice call to run on
 *                                           (botsBots/planCallLive.ts). It asks no day budget: a call is never stopped for money
 *   askWithKey                              the endpoint for the person's own apps: a key per bot, hashed, revocable, rate-limited, budgeted
 *   createKey / listKeys / revokeKey        keys: shown once, then only a masked prefix
 *   commands / memory / connectors          saved commands, what a bot remembers (and forgetting it), the apps linked to a bot
 *   target                                  "Ask any bot": the front door's pick of a bot for a message, or a bot the person chose (door.ts)
 *   card / exportAll                        the public card (off unless the owner turns it on), and everything a person holds, for the export
 *
 * OWNER ONLY. Every method but `card` and `askWithKey` takes the signed-in person's id and finds a bot only among theirs and the four built-ins: another
 * person's bot is "not found", never "not yours". `askWithKey` is the owner's own app talking: it finds the bot by the key's hash, refuses a key that is
 * for another bot, and runs as the owner (their apps, their money, their files) but never touches the owner's memory: an API caller is a customer of
 * the owner's, not the owner.
 *
 * THE MONEY. A request is held to the smaller of the bot's per-request budget, what is left of its day (per owner and bot), and for a key what is left of
 * the key's day. The day's meters are in memory like every other limit of the server (a restart forgets a day at most).
 *
 * ONE EXCEPTION: A CALL. `AskInput.call` says this turn is part of a call X0 made (botsBots/planCall.ts). A call is never refused,
 * shortened or stopped for money (the owner's answer), so it asks no day budget and adds nothing to one; what it cost is recorded on
 * the call's own row instead. The bot's per-request budget still holds, because that ends one runaway answer, never the call.
 */
import type { Blueprint } from "./blueprint/types.js";
import { design, openMakeToken, settle, type Design, type Question, type Reach } from "./blueprint/maker.js";
import { triggerWords } from "./blueprint/service.js";
import { MemoryRecordStore } from "./blueprint/records.js";
import { MadeBots } from "./blueprint/service.js";
import { recordStore, type RecordStore } from "./blueprint/records.js";
import type { Routines } from "../routines/service.js";
import { jobChanged, writeBrief } from "./brief.js";
import { randomUUID } from "node:crypto";
import { Limiter, SpendMeter } from "../artifacts/limits.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import type { CallFn } from "../code/work/model.js";
import { compose } from "../principles/index.js";
import { getConfig } from "../config.js";
import type { Guard } from "../guard/index.js";
import type { FrontCtx } from "../front/types.js";
import { builtinBot, builtinBots, CODE_SLUG, colourFor, isBuiltinSlug } from "./builtin.js";
import { draftBot, type Draft } from "./builder.js";
import { checkCommand, expand } from "./commands.js";
import { pickBot, type Picked } from "./door.js";
import { checkWork, type Checked, type WorkToCheck } from "./check.js";
import { asDesigned, flowOfJob, FLOW_BUDGET_RUNS, planFlow, runFlow, type PlannedFlow } from "./flowRun.js";
import { plainTalk } from "./door.js";

/** BOT_FLOWS and PLAN_CHECK, read at each ask; a config that cannot be read is the default, on. */
const flowsOn = (): boolean => { try { return getConfig().BOT_FLOWS !== false; } catch { return true; } };
const checksOn = (): boolean => { try { return getConfig().PLAN_CHECK !== false; } catch { return true; } };
import type { HealthBotRef } from "./healthService.js";
import { bearerKey, hashKey, maskKey, newKey, prefixOf } from "./keys.js";
import { memoryFor, recentTurnsOf } from "./memory.js";
import { Meter } from "./meter.js";
import { runBot } from "./run.js";
import type { BotPorts } from "./ports.js";
import { botUserMessage, MEMORY_SHOWN, type Attached, type Turn } from "./prompt.js";
import { buildTools, newRecord, type ToolKit } from "./tools.js";
import { botStore, MemoryBotStore, SlugTaken, type BotStore, type Command, type Fact, type KeyRow } from "./store.js";
import { forgetSharedTexts, sharedFacts, usableForBots, SHARED_ID } from "./shared.js";
import { BotError, LIMITS, type BotAnswer, type BotDef, type BotEvent, type BotView, type StoredBot } from "./types.js";
import { parseBotInput, slugOf, type CleanInput, type Limits } from "./validate.js";
import { isLeaving, LEAVING_MESSAGE } from "../you/deletion.js";

export interface ServiceLimits extends Limits {
  botsMax: number;
  keyRatePerMin: number;
  keyDailyPaise: number;
  /** What the test console may spend for one person in a day. */
  testDailyPaise: number;
  keysPerBot: number;
  draftsPerHour: number;
}

function limitsFromConfig(): ServiceLimits {
  const c = getConfig();
  return {
    requestMax: c.BOT_REQUEST_PAISE_MAX, dailyMax: c.BOT_DAILY_PAISE_MAX, requestDefault: c.BOT_REQUEST_PAISE, dailyDefault: c.BOT_DAILY_PAISE,
    botsMax: c.BOTS_MAX, keyRatePerMin: c.BOT_KEY_RATE_PER_MIN, keyDailyPaise: c.BOT_KEY_DAILY_PAISE, testDailyPaise: c.BOT_DAILY_PAISE, keysPerBot: 5, draftsPerHour: 10,
  };
}

export interface BotsOptions {
  store?: BotStore;
  ports?: BotPorts;
  call?: CallFn;
  gateway?: GatewayDeps;
  guard?: Guard;
  /** BOT_KEY_PEPPER, instead of the config's. Null: no key can be made or used. */
  pepper?: string | null;
  limits?: Partial<ServiceLimits>;
  now?: () => number;
  /**
   * Whether a person's bots are stopped: their account waits to be deleted (you/deletion.ts isLeaving, the default). Their bots
   * answer nobody, the owner included, and their keys do not work, until Keep my account.
   */
  stopped?: (userId: string) => Promise<boolean>;
  /** A made bot's own rows (bots/blueprint/records.ts): memory or Supabase by default. */
  records?: RecordStore;
}

/** A made bot's screen, as its route sends it. */
export interface MadeView {
  blueprint: Blueprint | null;
  numbers: Array<{ label: string; value: number; money: boolean }>;
  rows: Record<string, Array<{ id: string; data: Record<string, unknown>; at: number }>>;
  jobs: Array<{ key: string; name: string; task: string; on: boolean; when: string; next: string | null; last: { words: string; status: string; text: string } | null; paused: string }>;
}

/**
 * What Xobe says of a bot just made: that it is ready, how it is reached (its own "/name" in Xobe, or just asking), and what it
 * still needs. The bot goes on working by itself either way; this is the one line that says so.
 */
export function readyWords(name: string, slug: string, needs: ReadonlyArray<{ name: string }>): string {
  const need = needs.length ? ` Connect ${needs.slice(0, 3).map((n) => n.name).join(" and ")} so it can do its job.` : "";
  return `${name} is ready. Type /${slug} to talk to it, or just ask me.${need}`;
}

/** The name a person typed for their bot: one line, no leading "/", 2 to 40 characters; anything else is no name. */
export function makeName(v: unknown): string {
  if (typeof v !== "string") return "";
  const t = v.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\/+\s*/, "").slice(0, 40).trim();
  return t.length >= 2 ? t : "";
}

/** What making a bot answers: questions to tap first, or the bot made and what it said about itself. */
export type MakeResult =
  | { kind: "questions"; questions: Question[]; token: string }
  | { kind: "made"; bot: BotView; said: string[]; needs: Array<{ id: string; name: string }>; tests: string[] };


function cleanAnswers(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 4)) {
    if (!/^[a-z][a-z0-9_]{0,29}$/.test(k)) continue;
    const val = Array.isArray(x) ? x.filter((y) => typeof y === "string").join(", ") : typeof x === "string" ? x : "";
    if (val.trim()) out[k] = val.replace(/\s+/g, " ").trim().slice(0, 200);
  }
  return Object.keys(out).length ? out : undefined;
}

/** What the person is shown of a key: never the key. */
export interface KeyView { id: string; label: string; masked: string; createdAt: number; lastUsedAt: number | null; revokedAt: number | null; active: boolean }

export interface AskInput {
  message: string;
  projectId?: string;
  history?: Turn[];
  signal?: AbortSignal;
  emit?: (e: BotEvent) => void;
  ctx?: Pick<FrontCtx, "attachments" | "recent" | "mode" | "earlier" | "photos">;
  pickedBy?: BotAnswer["pickedBy"];
  /** Files attached to the message, already read, and what that cost (the front door reads them): see run.ts. */
  attached?: Attached[];
  extraPaise?: number;
  /** The answer's words as they are written, and word that the ones so far are void (run.ts). */
  onText?: (piece: string) => void;
  onReset?: () => void;
  /** Not a turn in the chat (a routine running on its schedule): answered from its own words, without the thread's last turns,
   *  so a chat in another language or about something else does not lead it. What it answers is still kept. */
  fresh?: boolean;
  /**
   * A turn of a call X0 made (botsBots/planCall.ts) where the live call is switched on for the person: no day budget is asked and
   * nothing is added to one, so such a call can never be cut off mid-sentence for money. Its cost goes on the call's row
   * (plan_calls.cost_usd), for the owner to read. False or absent — every build today — and the turn is a chat turn like any other.
   */
  call?: boolean;
  /** Where the answer is drawn (the app's chat, botsBots/chat.ts): ask what to draw under its words (run.ts step 7, src/show). */
  draw?: boolean;
  /** Talk: the bot may use every app the person connected, and knows their signed-in sites (run.ts everyApp). */
  everyApp?: boolean;
  /** Talk, with Xobe's mind on: a built-in bot says its answer the way every answer there is said (bots/mind.ts TALK_MANNER). */
  asXobe?: boolean;
  /** The plan the bot follows, written by the model that read the message (code/brain/thinking.ts), and what it must put right. */
  plan?: { steps: readonly string[]; done: readonly string[] };
  fix?: { answer: string; missing: readonly string[] };
  /** One stage of the bot's own workflow (bots/flowRun.ts): set by the engine, never by a caller. */
  stage?: { flow: string; n: number; of: number; name: string; hands: string; last: boolean; ledger: ReadonlyArray<{ name: string; handed: string }> };
  /** Xobe's router judged the answer needs careful thought (bots/door.ts BotPickReply.deep): it is written on the reasoning tier. */
  deep?: boolean;
}

export interface KeyAnswer {
  answer: BotAnswer;
  /** What the key may still spend today, in paise. */
  leftTodayPaise: number;
}

/** Where "Ask any bot" sends a message. */
export type Target = (
  | { kind: "front"; bot: BotDef | null; by: "name" | "rules" | "model" | "chosen" | "none"; message: string; confidence: number; reasons: string[]; paise: number; /** Xobe's router judged it needs careful thought (bots/door.ts). */ deep?: boolean }
  | { kind: "bot"; bot: BotDef; by: "name" | "rules" | "model" | "chosen"; message: string; confidence: number; reasons: string[]; paise: number; /** As for "front": the bot thinks harder (run.ts). */ deep?: boolean }
) & {
  /** TALK, READ BY XOBE'S MIND (bots/mind.ts): its own words to the person, said before any work's answer. */
  say?: string;
  /** Xobe answered it itself: `say` is the whole answer, and nobody else is asked. */
  talked?: true;
  /** The other pieces of work the message holds, in order: each is answered after this one, in the same turn. */
  more?: Target[];
  /** The plan whoever does this piece follows, and the points its answer must hold (bots/mind.ts; code/brain/thinking.ts). */
  plan?: WorkPlan;
};

/** A piece of work's plan: its steps in order, and what the finished answer must hold. */
export interface WorkPlan { steps: string[]; done: string[] }

const notFound = (): BotError => new BotError("not_found", "There is no such bot.", 404);

/**
 * Exactly `{ skills: { health: false } }` or `{ skills: { healthSleep: false } }` and nothing else: the row's own off switch,
 * and no other change riding with it. Which one, or null for anything else.
 */
function onlyHealthOff(p: Record<string, unknown>): "health" | "healthSleep" | null {
  const keys = Object.keys(p);
  if (keys.length !== 1 || keys[0] !== "skills") return null;
  const s = p.skills;
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  const inner = Object.keys(s as Record<string, unknown>);
  if (inner.length !== 1) return null;
  const only = inner[0];
  if ((only !== "health" && only !== "healthSleep") || (s as Record<string, unknown>)[only] !== false) return null;
  return only;
}

/**
 * What one turn OF A CALL is metered with (routes/bots/planCalls.ts `say`). A call is never refused, shortened or stopped for money
 * (the owner's answer), so the bot's own per-answer ₹ figure does not hold here: what the engine needs is a bound a spoken turn never
 * reaches, there against a runaway tool loop and nothing else. What the turn really cost is recorded on the call's row.
 *
 * Why this figure cannot bind: one turn is at most MAX_TURNS (5) model calls of at most 4,000 tokens of scope, which is about ₹30 at
 * the rates Nudj's tiers are priced at, or about ₹90 on a dearer fallback model — ten to thirty times under ₹1,000. The real
 * bounds on a turn are those: the turns in a row, the scope, and the call's own hard length.
 */
const CALL_RUN_PAISE = 100_000;

/** The model door a live voice call's tools get: none of them asks a model, so asking is a mistake, not a spend. */
const NO_MODEL: CallFn = async () => { throw new BotError("not_configured", "A call's tools do not ask a model.", 503); };

const defOf = (b: StoredBot): BotDef => ({
  id: b.id, ownerId: b.ownerId, slug: b.slug, name: b.name, colour: b.colour, purpose: b.purpose, principles: [...b.principles],
  skills: { ...b.skills, connectors: [...b.skills.connectors] }, knowledge: [...b.knowledge], tone: b.tone, visibility: "private", budgets: { ...b.budgets },
  ...(b.brief ? { brief: { ...b.brief } } : {}),
  ...(b.blueprint ? { blueprint: structuredClone(b.blueprint) } : {}),
});

function viewOf(def: BotDef, stored?: Pick<StoredBot, "publicCard" | "createdAt" | "updatedAt"> | null): BotView {
  return { ...def, builtin: def.ownerId === null, publicCard: stored?.publicCard ?? false, createdAt: stored?.createdAt ?? null, updatedAt: stored?.updatedAt ?? null };
}

const keyView = (k: KeyRow): KeyView => ({ id: k.id, label: k.label, masked: maskKey(k.prefix), createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, revokedAt: k.revokedAt, active: k.revokedAt === null });

/** What anyone may see of a bot whose owner turned the card on: no rules, no apps, no files, no owner. */
export interface Card { slug: string; name: string; colour: BotDef["colour"]; purpose: string; skills: { web: boolean; files: boolean; artifacts: boolean; code: boolean; research: boolean } }

export class Bots {
  readonly store: BotStore;
  readonly ports: BotPorts;
  private readonly call: CallFn | undefined;
  private readonly gateway: GatewayDeps | undefined;
  private readonly now: () => number;
  private readonly pepper: string | null;
  readonly limits: ServiceLimits;
  readonly guard: Guard | undefined;
  private readonly daily: SpendMeter;
  private readonly keyDaily: SpendMeter;
  private readonly keyRate: Limiter;
  private readonly draftRate: Limiter;
  private readonly stopped: (userId: string) => Promise<boolean>;

  constructor(o: BotsOptions = {}) {
    this.now = o.now ?? Date.now;
    this.store = o.store ?? botStore();
    this.ports = o.ports ?? {};
    this.call = o.call;
    this.gateway = o.gateway;
    this.guard = o.guard;
    this.limits = { ...limitsFromConfig(), ...(o.limits ?? {}) };
    this.pepper = o.pepper !== undefined ? o.pepper : getConfig().BOT_KEY_PEPPER || null;
    const clock = { now: this.now };
    this.daily = new SpendMeter(Number.MAX_SAFE_INTEGER, clock);
    this.keyDaily = new SpendMeter(Number.MAX_SAFE_INTEGER, clock);
    this.keyRate = new Limiter(this.limits.keyRatePerMin, 60_000, clock);
    this.draftRate = new Limiter(this.limits.draftsPerHour, 3_600_000, clock);
    this.stopped = o.stopped ?? ((userId) => isLeaving(userId));
    // A made bot's blueprint at work: its rows, changing itself, its jobs as routines (attached once they are built), site steps.
    this.made = new MadeBots({ store: this.store, records: o.records ?? recordStore(), routines: () => this.routines, now: this.now });
    if (!this.ports.made) this.ports.made = { made: this.made, bot: (userId, botId) => this.store.getBot(userId, botId) };
  }

  /** A made bot's blueprint at work (bots/blueprint/service.ts): for its routes and its screen. */
  readonly made: MadeBots;
  private routines: Routines | null = null;
  /** The routines, built after the bots (server.ts): a made bot's jobs run as them. */
  useRoutines(r: Routines | null): void { this.routines = r; }
  /**
   * XOBE SAYS A BOT IS READY (server.ts: one quiet turn in Xobe's chat). A bot is not opened on its own anywhere in the app:
   * everything goes through Xobe, so a bot made from the Make a bot screen is announced there, where it will be asked for.
   */
  private madeNote?: (userId: string, text: string) => Promise<unknown>;
  useMadeNote(fn: (userId: string, text: string) => Promise<unknown>): void { this.madeNote = fn; }

  /** Nothing runs for a person whose bots are stopped (their account waits to be deleted). */
  /** Set by `useHealth`. Absent only in a test that made `Bots` by hand; then there are no days to drop either. */
  private healthOff?: (userId: string, botId: string) => Promise<void>;
  private healthExport?: (userId: string) => Promise<unknown[]>;
  /** 0094: nulls one bot's nights, for the sleep sub-switch going off on its own. */
  private sleepOff?: (userId: string, botId: string) => Promise<void>;

  private async notStopped(userId: string): Promise<void> {
    if (await this.stopped(userId)) throw new BotError("account_leaving", LEAVING_MESSAGE, 403);
  }

  // ------------------------------------------------------------------ finding

  /** One of the person's bots or a built-in, by id or slug. */
  async resolve(userId: string, ref: string): Promise<{ def: BotDef; stored: StoredBot | null } | null> {
    if (typeof ref !== "string" || !ref || ref.length > 64) return null;
    const own = await this.store.getBot(userId, ref.toLowerCase());
    if (own) return { def: defOf(own), stored: own };
    const built = builtinBot(ref.toLowerCase());
    return built ? { def: built, stored: null } : null;
  }

  private async mine(userId: string, ref: string): Promise<StoredBot> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    if (!found.stored) throw new BotError("builtin", "This is one of X0 Bot's own bots. It can't be changed, but you can give it commands and read its memory.", 403);
    return found.stored;
  }

  async list(userId: string): Promise<BotView[]> {
    return [...builtinBots().map((b) => viewOf(b)), ...(await this.store.listBots(userId)).map((b) => viewOf(defOf(b), b))];
  }

  async get(userId: string, ref: string): Promise<BotView> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    return viewOf(found.def, found.stored);
  }

  /** Every bot a person can ask, as definitions. */
  async defs(userId: string): Promise<BotDef[]> {
    return [...builtinBots(), ...(await this.store.listBots(userId)).map(defOf)];
  }

  // ------------------------------------------------------------------ making

  private parse(raw: unknown): { value: CleanInput; warnings: string[] } {
    const p = parseBotInput(raw, this.limits);
    if (!p.ok) throw new BotError("bad_request", p.errors[0]!, 400, { errors: p.errors });
    return { value: p.value, warnings: p.warnings };
  }

  /** The files must be the person's own, and the apps must be ones Tailzu has. Returns what to warn about. */
  private async check(userId: string, v: CleanInput): Promise<string[]> {
    const errors: string[] = [];
    const warnings: string[] = [];
    if (v.knowledge.length) {
      const media = this.ports.media;
      if (!media) errors.push("knowledge: files aren't switched on on this server");
      else {
        for (const id of v.knowledge) {
          const item = await media.store.get(userId, id, { light: true }).catch(() => null);
          if (!item) errors.push(`knowledge: you don't have the file ${id.slice(0, 8)}…`);
        }
      }
    }
    const apps = v.skills.connectors;
    if (apps.length) {
      const conn = this.ports.connectors;
      if (!conn) warnings.push("Connected apps aren't switched on on this server, so this bot can't use the apps it lists yet.");
      else {
        const status = await conn.status(userId, apps).catch(() => []);
        for (const s of status) {
          if (s.status === "unavailable") errors.push(`skills.connectors: X0 Bot has no app called "${s.id}"`);
          else if (s.status === "not_connected") warnings.push(`Not connected yet: ${s.name}. Connect it in X0 Bot to let this bot use it.`);
        }
      }
    }
    if (errors.length) throw new BotError("bad_request", errors[0]!, 400, { errors });
    return warnings;
  }

  async create(userId: string, raw: unknown): Promise<{ bot: BotView; warnings: string[] }> {
    const { value, warnings } = this.parse(raw);
    if ((await this.store.countBots(userId)) >= this.limits.botsMax) throw new BotError("bot_limit", `You can have ${this.limits.botsMax} bots of your own. Remove one to make another.`, 409);
    const more = await this.check(userId, value);
    const mine = await this.store.listBots(userId);
    const now = this.now();
    let slug = value.slug ?? slugOf(value.name);
    if (value.slug && (isBuiltinSlug(slug) || (await this.store.getBySlug(slug)))) throw new BotError("slug_taken", "That address is taken. Pick another.", 409);
    const stored: StoredBot = {
      id: randomUUID(), ownerId: userId, slug, name: value.name, colour: value.colour ?? colourFor(slug, mine.map((b) => b.colour)), purpose: value.purpose, principles: value.principles,
      // Health is never on at creation, whatever the body said: only the phone's own switch turns it on, through
      // POST /v1/bots/:slug/health/days { enable: true } (docs: perms §4.5). approve() and the Find-a-bot copy go through here.
      skills: { ...value.skills, health: false, healthSleep: false, healthSource: "health" }, knowledge: value.knowledge, tone: value.tone, visibility: "private", budgets: value.budgets, publicCard: value.publicCard === true, createdAt: now, updatedAt: now,
    };
    // What it is for and not for, for Talk's router (bots/brief.ts): written now, while the person waits on the save anyway.
    const brief = await writeBrief(this.briefDeps(), userId, stored);
    if (brief) stored.brief = brief;
    // A slug made from the name is made different until it is free; one the person typed is theirs to fix.
    for (let i = 0; ; i += 1) {
      try { await this.store.putBot(stored); break; } catch (err) {
        if (!(err instanceof SlugTaken)) throw err;
        if (value.slug || i >= 5) throw new BotError("slug_taken", "That address is taken. Pick another.", 409);
        slug = slugOf(value.name, Math.random().toString(36).slice(2, 6));
        stored.slug = slug;
      }
    }
    return { bot: viewOf(defOf(stored), stored), warnings: [...warnings, ...more] };
  }

  /** The person read a draft, changed what they wanted, and approved it: this is the only thing that saves one. */
  async approve(userId: string, body: unknown): Promise<{ bot: BotView; warnings: string[] }> {
    const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { definition?: unknown; approved?: unknown };
    if (b.approved !== undefined && b.approved !== true) throw new BotError("not_approved", "Nothing is saved until you approve it.", 400);
    if (!b.definition) throw new BotError("bad_request", "definition is the draft, with your changes.");
    return this.create(userId, b.definition);
  }

  async update(userId: string, ref: string, patch: unknown): Promise<{ bot: BotView; warnings: string[] }> {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new BotError("bad_request", "The body is a JSON object with what to change.");
    const p = patch as Record<string, unknown>;
    // SWITCHING HEALTH OFF, ON ITS OWN, goes straight through (docs: perms §4.5). The row's words promise the days go in
    // the same request, so stopping must not depend on the rest of the bot still being valid: check() refuses a bot whose
    // connected app has since gone away, and that would leave a person unable to stop the counting.
    const offOnly = onlyHealthOff(p);
    if (offOnly) return this.healthOffOnly(userId, ref, offOnly);
    const cur = await this.mine(userId, ref);
    const merged = {
      name: cur.name, slug: cur.slug, colour: cur.colour, purpose: cur.purpose, principles: cur.principles, skills: cur.skills, knowledge: cur.knowledge, tone: cur.tone,
      visibility: "private", budgets: cur.budgets, publicCard: cur.publicCard, ...p,
      // A change to one skill keeps the others.
      ...(p.skills && typeof p.skills === "object" && !Array.isArray(p.skills) ? { skills: { ...cur.skills, ...(p.skills as object) } } : {}),
      ...(p.budgets && typeof p.budgets === "object" && !Array.isArray(p.budgets) ? { budgets: { ...cur.budgets, ...(p.budgets as object) } } : {}),
    };
    const { value, warnings } = this.parse(merged);
    const more = await this.check(userId, value);
    if (value.slug && value.slug !== cur.slug && (isBuiltinSlug(value.slug) || (await this.store.getBySlug(value.slug)))) throw new BotError("slug_taken", "That address is taken. Pick another.", 409);
    // Health goes off from here (the row's own switch, and link/unlink and PATCH, which share this path), and never on: turning
    // it on is the phone flow's alone, because it is the only thing that can ask the person's phone first (docs: perms §4.5).
    if (value.skills.health && !cur.skills.health) throw new BotError("health_off", "Turn this on from the switch in the app.", 409);
    // The same lock on the sleep sub-switch (0094): on is the phone's POST with `sleep: true` alone.
    if (value.skills.healthSleep && !cur.skills.healthSleep) throw new BotError("health_off", "Turn this on from the switch in the app.", 409);
    // And on the reader (0094): naming it is the phone's POST alone, so every other path keeps the one already stored.
    value.skills.healthSource = cur.skills.healthSource;
    // The days go BEFORE the write, so a write that fails never leaves days the export can no longer see (exportAll lists
    // them only for a bot whose switch is on).
    if (cur.skills.health && !value.skills.health) await this.healthOff?.(userId, cur.id);
    // Sleep off, steps still on: the nights are nulled and nothing else changes. Health off takes the whole days anyway.
    if (cur.skills.healthSleep && !value.skills.healthSleep && value.skills.health) await this.sleepOff?.(userId, cur.id);
    let next: StoredBot | null;
    try {
      next = await this.store.updateBot(userId, cur.id, {
        slug: value.slug ?? cur.slug, name: value.name, colour: value.colour ?? cur.colour, purpose: value.purpose, principles: value.principles, skills: value.skills,
        knowledge: value.knowledge, tone: value.tone, budgets: value.budgets, publicCard: value.publicCard ?? cur.publicCard,
        // Its job changed: what it is for is written again; else the one it has stays.
        ...(jobChanged(cur, value) ? { brief: (await writeBrief(this.briefDeps(), userId, value)) ?? null } : {}),
      }, this.now());
    } catch (err) {
      if (err instanceof SlugTaken) throw new BotError("slug_taken", "That address is taken. Pick another.", 409);
      throw err;
    }
    if (!next) throw notFound();
    return { bot: viewOf(defOf(next), next), warnings: [...warnings, ...more] };
  }

  /** The straight off path: the days, then the one field. Nothing else of the bot is read, parsed, checked or written. */
  private async healthOffOnly(userId: string, ref: string, which: "health" | "healthSleep"): Promise<{ bot: BotView; warnings: string[] }> {
    const cur = await this.mine(userId, ref);
    if (which === "healthSleep") {
      // Only the nights, and only when they were being counted. The steps and workouts stay exactly as they are.
      if (cur.skills.healthSleep === true) await this.sleepOff?.(userId, cur.id);
      const only = await this.store.updateBot(userId, cur.id, { skills: { ...cur.skills, healthSleep: false } }, this.now());
      if (!only) throw notFound();
      return { bot: viewOf(defOf(only), only), warnings: [] };
    }
    if (cur.skills.health === true) await this.healthOff?.(userId, cur.id);
    // Health off takes sleep with it: a bot that counts nothing cannot be counting nights. And the reader goes back to the
    // default, so the next time it is switched on the card the person taps decides the source again.
    const next = await this.store.updateBot(userId, cur.id, { skills: { ...cur.skills, health: false, healthSleep: false, healthSource: "health" } }, this.now());
    if (!next) throw notFound();
    return { bot: viewOf(defOf(next), next), warnings: [] };
  }

  // ------------------------------------------------------------------ the fitness bot's days (docs: perms §4.5)

  /**
   * WHAT THE HEALTH FLOW BORROWS (docs: perms §4.6). This file never imports `bots/healthDays.ts`: it runs models, so a
   * step count must not be reachable from here at all, and `tests/health-never.test.ts` holds that. `bots/healthService.ts`
   * owns the days and uses these three, none of which is about a number, plus the two hooks below.
   */
  async forHealth(userId: string, ref: string): Promise<HealthBotRef> {
    const b = await this.mine(userId, ref);
    return {
      id: b.id, slug: b.slug, name: b.name, purpose: b.purpose,
      healthOn: b.skills.health === true, sleepOn: b.skills.healthSleep === true, source: b.skills.healthSource,
    };
  }

  /**
   * Writes `skills.health` alone, and the reader with it. Turning it ON has exactly one caller: the phone's POST, through
   * healthService, which is the only thing that can have shown the card for that reader first.
   */
  async setHealthSkill(userId: string, ref: string, on: boolean, source: "health" | "motion" = "health"): Promise<boolean> {
    const cur = await this.mine(userId, ref);
    return !!(await this.store.updateBot(userId, cur.id, {
      skills: { ...cur.skills, health: on, healthSource: on ? source : "health", ...(on ? {} : { healthSleep: false }) },
    }, this.now()));
  }

  /** 0094: writes `skills.healthSleep` alone. Turning it ON has one caller too: the POST with `sleep: true`. */
  async setSleepSkill(userId: string, ref: string, on: boolean): Promise<boolean> {
    const cur = await this.mine(userId, ref);
    if (on && cur.skills.health !== true) return false;
    return !!(await this.store.updateBot(userId, cur.id, { skills: { ...cur.skills, healthSleep: on } }, this.now()));
  }

  /** The person's own bots whose switch is on, for the export's list. */
  async botsCounting(userId: string): Promise<Array<{ id: string; slug: string }>> {
    return (await this.store.listBots(userId)).filter((b) => b.skills.health === true).map((b) => ({ id: b.id, slug: b.slug }));
  }

  /** Filled in once by `attachHealth` (bots/index.ts), so this file can delete days it may not read. */
  useHealth(o: { off: (userId: string, botId: string) => Promise<void>; exportOf: (userId: string) => Promise<unknown[]>; sleepOff?: (userId: string, botId: string) => Promise<void> }): void {
    this.healthOff = o.off;
    this.healthExport = o.exportOf;
    this.sleepOff = o.sleepOff;
  }

  async remove(userId: string, ref: string): Promise<void> {
    const cur = await this.mine(userId, ref);
    if (!(await this.store.deleteBot(userId, cur.id))) throw notFound();
  }

  // ------------------------------------------------------------------ the maker

  // ------------------------------------------------------------------ making any kind of bot (bots/blueprint/maker.ts)

  /**
   * ONE SENTENCE TO A WORKING BOT. Designed (at most two questions, each with options to tap; answering sends them back with
   * the token), held to what is real, tried in a sandbox on its own sample tasks, repaired once if anything failed, and then
   * made: the bot, its brief, its tables, its jobs as routines. What it needs from the person (an app to connect) is said.
   */
  async make(userId: string, body: unknown, signal?: AbortSignal, o: { tell?: boolean } = {}): Promise<MakeResult> {
    await this.notStopped(userId);
    const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { sentence?: unknown; name?: unknown; token?: unknown; answers?: unknown; tz?: unknown };
    // THE NAME IS THEIRS TO CHOOSE (the Make a bot card asks for it): kept as given, and what they type after "/" in Xobe comes
    // from it. Left empty, the design names the bot.
    const name = makeName(b.name);
    const sentence = typeof b.sentence === "string" ? b.sentence.replace(/\s+/g, " ").trim() : openMakeToken(b.token)?.sentence ?? "";
    if (!sentence || sentence.length < 4) throw new BotError("bad_request", "Say in a sentence what the bot should do.");
    if (sentence.length > 600) throw new BotError("too_large", "Keep it to a sentence or two: 600 characters at most.", 413);
    const answers = cleanAnswers(b.answers);
    const tzRaw = Number(b.tz);
    const tz = Number.isFinite(tzRaw) ? Math.max(-720, Math.min(840, Math.round(tzRaw))) : 330;
    if (!this.draftRate.allow(userId)) throw new BotError("rate_limited", "That's a lot of bots at once. Try again in a little while.", 429, { retryAfterSec: this.draftRate.retryAfterSec(userId) });
    if ((await this.store.countBots(userId)) >= this.limits.botsMax) throw new BotError("bot_limit", `You can have ${this.limits.botsMax} bots of your own. Remove one to make another.`, 409);

    const reach: Reach = {
      apps: this.ports.connectors ? await this.ports.connectors.catalog(userId).catch(() => []) : [],
      sites: ((await this.ports.sites?.()?.snapshot(userId).catch(() => null))?.logins ?? []).filter((l) => !l.needsSignIn).map((l) => l.site),
    };
    const deps = { ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), ...(signal ? { signal } : {}) };
    const designed = async (problems?: string[]) => {
      const r = await design(deps, userId, sentence, reach, { ...(answers ? { answers } : {}), ...(problems?.length ? { problems } : {}), ...(name ? { name } : {}) });
      if ("error" in r) throw r.error === "budget" ? new BotError("budget", "That would cost more than making a bot may. Try a shorter sentence.", 402) : new BotError("model_down", "X0 Bot couldn't design that just now. Try again in a moment.", 503);
      return r.design;
    };

    let dz = await designed();
    // One step: nothing is asked back (maker.ts). A token from the old two-step screen still carries its sentence and answers.
    let s = settle(dz, reach);
    if (s.problems.length) { dz = await designed(s.problems); s = settle(dz, reach); }
    if (s.problems.length) throw new BotError("cant_make", `Couldn't make that work: ${s.problems.slice(0, 3).join("; ")}.`, 422);
    // Tried on its own sample tasks before anything is made; whatever failed is repaired once.
    const failed = await this.selfTest(userId, s.design, s.connectors, signal);
    if (failed.length) {
      const again = settle(await designed(failed), reach);
      if (!again.problems.length) s = again;
    }

    const d = s.design;
    const { bot } = await this.create(userId, {
      // Neutral: a made bot is told apart by its Blip (blueprint look), not by a colour.
      name: d.name, purpose: d.purpose, colour: "stone", principles: d.rules, tone: d.tone,
      skills: { web: d.skills.web, files: d.skills.files, artifacts: d.skills.artifacts, code: false, research: d.skills.research, connectors: s.connectors },
    });
    const stored = await this.store.getBot(userId, bot.slug);
    if (!stored) throw notFound();
    const synced = await this.made.syncJobs(userId, stored, d.blueprint, tz);
    const done = await this.store.updateBot(userId, stored.id, { blueprint: synced.blueprint }, this.now());
    const said = [
      `Made ${d.name}.`,
      ...synced.blueprint.jobs.map((j) => `${j.name}: ${triggerWords(j)}.`),
      ...s.needs.map((n) => `Connect ${n.name} so it can work there.`),
      ...synced.notes,
    ];
    // Whoever makes a bot is told how it goes: their daily update (routines/daily.ts), made now if they have none.
    void this.routines?.ensureDaily(userId, tz);
    // Made from its own screen (`tell`): Xobe says so in its chat, where the person lands and where the bot is asked for.
    // Made from Talk, Xobe's own turn already says it.
    if (o.tell) await this.madeNote?.(userId, readyWords(d.name, (done ?? stored).slug, s.needs)).catch(() => undefined);
    return { kind: "made", bot: viewOf(defOf(done ?? stored), done ?? stored), said, needs: s.needs, tests: d.tests };
  }

  // ------------------------------------------------------------------ a made bot's blueprint, for its screen and its routes

  /** What its screen shows: its numbers, the newest rows of each table, and each job with its routine's last run. */
  async madeView(userId: string, ref: string): Promise<MadeView> {
    const bot = await this.mine(userId, ref);
    const b = bot.blueprint;
    if (!b) return { blueprint: null, numbers: [], rows: {}, jobs: [] };
    const [numbers, routines] = await Promise.all([this.made.numbers(userId, bot), this.routines ? this.routines.list(userId).catch(() => []) : Promise.resolve([])]);
    const rows: MadeView["rows"] = {};
    for (const t of b.tables) rows[t.key] = (await this.made.rows(userId, bot, t.key, 40)).map((r) => ({ id: r.id, data: r.data, at: r.createdAt }));
    const jobs = b.jobs.map((j) => {
      const r = j.routine ? routines.find((x) => x.id === j.routine) : undefined;
      return { key: j.key, name: j.name, task: j.task, on: j.on, when: triggerWords(j), next: r?.next?.words ?? null, last: r?.last ? { words: r.last.words, status: r.last.status, text: r.last.text.slice(0, 240) } : null, paused: r?.pausedWhy ?? "" };
    });
    return { blueprint: b, numbers, rows, jobs };
  }

  async madeAdd(userId: string, ref: string, table: unknown, row: unknown): Promise<{ id: string; said: string }> {
    const r = await this.made.add(userId, await this.mine(userId, ref), String(table ?? ""), row);
    if (!r.ok) throw new BotError("bad_request", r.errors.join(" "));
    return { id: r.value.id, said: r.said };
  }

  async madeUpdate(userId: string, ref: string, id: string, row: unknown): Promise<{ said: string }> {
    const r = await this.made.update(userId, await this.mine(userId, ref), id, row);
    if (!r.ok) throw new BotError(r.errors[0] === "There is no such row." ? "not_found" : "bad_request", r.errors.join(" "), r.errors[0] === "There is no such row." ? 404 : 400);
    return { said: r.said };
  }

  async madeRemove(userId: string, ref: string, id: string): Promise<{ said: string }> {
    const r = await this.made.remove(userId, await this.mine(userId, ref), id);
    if (!r.ok) throw new BotError("not_found", r.errors.join(" "), 404);
    return { said: r.said };
  }

  /** A change from its screen: a job on or off. Every other change is made by talking to it (blueprint/tools.ts bot_change). */
  async madeJob(userId: string, ref: string, key: string, on: unknown, tz = 330): Promise<{ said: string }> {
    if (typeof on !== "boolean") throw new BotError("bad_request", "on is true or false.");
    const r = await this.made.change(userId, await this.mine(userId, ref), { op: "set_job", key, on }, tz);
    if (!r.ok) throw new BotError("bad_request", r.errors.join(" "));
    return { said: r.said };
  }

  /**
   * THE SANDBOX TRY: each sample task asked of the design with its rows in memory, no routine made, no app reached and no site
   * touched. What a tool refused (a field that isn't there, a job that can't run) is written down for the repair pass.
   */
  private async selfTest(userId: string, d: Design, connectors: string[], signal?: AbortSignal): Promise<string[]> {
    if (!d.tests.length) return [];
    const box = new MemoryBotStore();
    const now = this.now();
    const draft: StoredBot = {
      id: randomUUID(), ownerId: userId, slug: "draft", name: d.name, colour: d.colour, purpose: d.purpose, principles: d.rules,
      skills: { web: false, files: false, artifacts: false, code: false, research: false, health: false, healthSleep: false, healthSource: "health", connectors: [] },
      knowledge: [], tone: d.tone, visibility: "private", budgets: { perRequestPaise: 40, dailyPaise: 80 }, publicCard: false, createdAt: now, updatedAt: now,
      blueprint: d.blueprint,
    };
    void connectors;
    await box.putBot(draft);
    const failed: string[] = [];
    const sandbox = new MadeBots({ store: box, records: new MemoryRecordStore(), now: this.now });
    const watch = <T>(r: { ok: true; value: T; said: string } | { ok: false; errors: string[] }) => { if (!r.ok) failed.push(...r.errors); return r; };
    const port = {
      made: Object.assign(Object.create(sandbox) as MadeBots, {
        add: async (...a: Parameters<MadeBots["add"]>) => watch(await sandbox.add(...a)),
        update: async (...a: Parameters<MadeBots["update"]>) => watch(await sandbox.update(...a)),
        change: async (...a: Parameters<MadeBots["change"]>) => watch(await sandbox.change(...a)),
        siteAct: (...a: Parameters<MadeBots["siteAct"]>) => watch(sandbox.siteAct(...a)),
      }),
      bot: (u: string, id: string) => box.getBot(u, id),
    };
    for (const t of d.tests.slice(0, 2)) {
      try {
        await runBot({ ...this.runDeps(), store: box, ports: { made: port } }, { bot: draft, userId, message: t, surface: "test", capPaise: 30, fresh: true, ...(signal ? { signal } : {}) });
      } catch (err) {
        if ((err as { name?: unknown } | null)?.name === "AbortError") throw err;
      }
    }
    return [...new Set(failed)].slice(0, 6);
  }

  /** A draft from one sentence. Nothing is written. */
  async draft(userId: string, sentence: unknown, signal?: AbortSignal): Promise<Draft> {
    if (typeof sentence !== "string") throw new BotError("bad_request", "sentence is what the bot is for, in a sentence.");
    if (!this.draftRate.allow(userId)) throw new BotError("rate_limited", "That's a lot of drafts. Try again in a little while.", 429, { retryAfterSec: this.draftRate.retryAfterSec(userId) });
    return draftBot({ store: this.store, connectors: this.ports.connectors, call: this.call, gateway: this.gateway, limits: this.limits }, userId, sentence, signal);
  }

  /** A chat with a draft that was never saved: the test console. Nothing is kept: no memory, no key, no row. */
  async test(userId: string, definition: unknown, input: AskInput): Promise<BotAnswer> {
    await this.notStopped(userId);
    const { value } = this.parse(definition);
    await this.check(userId, value);
    const message = this.messageOf(input.message);
    const left = Math.max(0, this.limits.testDailyPaise - this.daily.usedPaise(`${userId}|test`));
    if (left <= 0) throw new BotError("bot_daily_limit", "You've used what the test console may spend today. It starts again tomorrow.", 429);
    const def: BotDef = {
      id: "draft", ownerId: userId, slug: value.slug ?? slugOf(value.name), name: value.name, colour: value.colour ?? "stone", purpose: value.purpose, principles: value.principles,
      skills: { ...value.skills, health: false }, knowledge: value.knowledge, tone: value.tone, visibility: "private", budgets: value.budgets,
    };
    const answer = await runBot(this.runDeps(), {
      bot: def, userId, message, surface: "test", capPaise: Math.min(def.budgets.perRequestPaise, left), ...this.rest(input),
    });
    this.daily.add(`${userId}|test`, answer.paise);
    return answer;
  }

  // ------------------------------------------------------------------ asking

  private runDeps() {
    return { store: this.store, ports: this.ports, ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), now: this.now };
  }

  private rest(i: AskInput) {
    return {
      ...(i.projectId ? { projectId: i.projectId } : {}), ...(i.history?.length ? { history: i.history } : {}), ...(i.signal ? { signal: i.signal } : {}),
      ...(i.emit ? { emit: i.emit } : {}), ...(i.ctx ? { ctx: i.ctx } : {}), ...(i.pickedBy ? { pickedBy: i.pickedBy } : {}),
      ...(i.attached?.length ? { attached: i.attached } : {}), ...(i.extraPaise ? { extraPaise: i.extraPaise } : {}),
      ...(i.onText ? { onText: i.onText } : {}), ...(i.onReset ? { onReset: i.onReset } : {}),
      ...(i.fresh ? { fresh: true } : {}), ...(i.draw ? { draw: true } : {}), ...(i.everyApp ? { everyApp: true } : {}), ...(i.asXobe ? { asXobe: true } : {}), ...(i.plan ? { plan: i.plan } : {}), ...(i.fix ? { fix: i.fix } : {}), ...(i.stage ? { stage: i.stage } : {}),
      ...(i.deep ? { deep: true } : {}),
    };
  }

  private messageOf(m: unknown): string {
    if (typeof m !== "string" || !m.trim()) throw new BotError("bad_request", "message is what the person said.");
    if (m.length > LIMITS.message) throw new BotError("too_large", `A message may be ${LIMITS.message} characters at most.`, 413);
    return m.trim();
  }

  private dailyLeft(userId: string, def: BotDef): number {
    return Math.max(0, def.budgets.dailyPaise - this.daily.usedPaise(`${userId}|${def.id}`));
  }

  /**
   * What a bot's own work outside its chat cost today (Nudj reading a shared circular, botsBots/planCapture.ts), on the same day
   * meter its chat is held to: the two share one budget.
   */
  spendToday(userId: string, botId: string, paise: number): void {
    if (paise > 0 && /^[a-z0-9-]{1,64}$/.test(botId)) this.daily.add(`${userId}|${botId}`, paise);
  }

  /** What a built-in bot may still spend today on that same meter, in paise (its work outside the chat asks before it spends). */
  leftToday(userId: string, slug: string): number {
    const def = builtinBot(slug);
    return def ? this.dailyLeft(userId, def) : 0;
  }

  /** The owner talks to a bot. A message that starts with /name and names one of its commands runs the command. */
  async ask(userId: string, ref: string, input: AskInput): Promise<BotAnswer> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    const def = found.def;
    if (def.slug === CODE_SLUG) throw new BotError("code_bot", "Xode answers through the front door (POST /v1/ask).", 409);
    await this.notStopped(userId);
    let message = this.messageOf(input.message);
    const ran = expand(await this.store.listCommands(userId, def.id), message);
    if (ran) message = ran.message;
    // A call asks no day budget and adds nothing to one: it is never stopped for money. Everything else is held to its day as before.
    const left = input.call ? CALL_RUN_PAISE : this.dailyLeft(userId, def);
    if (left <= 0) throw new BotError("bot_daily_limit", `${def.name} has used its budget for today. It starts again tomorrow, or you can raise it in the bot's settings.`, 429);
    // A BOT SOMEBODY MADE DOES ITS REAL WORK BY ITS OWN WORKFLOW (bots/flowRun.ts): stage by stage, planned, and checked, as the
    // bots X0 ships do theirs. Talk, a quick question, a call's turn and a bot with no workflow are one run, as before.
    const staged = await this.askByFlow(userId, def, message, input, left, ran ? "command" : "chat");
    if (staged) {
      this.daily.add(`${userId}|${def.id}`, staged.paise);
      return staged;
    }
    const answer = await runBot(this.runDeps(), {
      // A call's turn is metered against a runaway loop, not against a budget: no ₹ cap of the bot's holds a person mid-sentence.
      bot: def, userId, message, surface: ran ? "command" : "chat",
      capPaise: input.call ? CALL_RUN_PAISE : Math.min(def.budgets.perRequestPaise, left), ...this.rest(input),
    });
    if (!input.call) this.daily.add(`${userId}|${def.id}`, answer.paise);
    return answer;
  }

  /**
   * The ask, done by one of the bot's workflows when it is work the bot has one for: null otherwise, and the caller runs it
   * once. A job the bot does by itself runs its workflow as designed (it was thought through when the bot was made); any other
   * ask is read once to say which workflow it is, if any, and to plan its stages for the ask.
   */
  private async askByFlow(userId: string, def: BotDef, message: string, input: AskInput, left: number, surface: "chat" | "command"): Promise<BotAnswer | null> {
    const flows = def.ownerId !== null ? def.blueprint?.flows ?? [] : [];
    if (!flows.length || input.call || input.stage || input.fix || !flowsOn()) return null;
    const ofJob = flowOfJob(def.blueprint, message);
    const deps = { ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), ...(input.signal ? { signal: input.signal } : {}) };
    let planned: PlannedFlow | null = ofJob ? { flow: ofJob, stages: asDesigned(ofJob), paise: 0, by: "job" } : null;
    // Small talk the free rules are sure of has no workflow, and nobody is asked whether it does.
    if (!planned && !input.fresh && !plainTalk(message, { attachments: input.ctx?.attachments ?? [], recent: [], mode: "text" })) {
      planned = await planFlow(deps, { userId, bot: { name: def.name, purpose: def.purpose }, flows, message, ...(input.plan ? { mind: input.plan } : {}), leftPaise: left }).catch(() => null);
    }
    if (!planned) return null;
    const emit = input.emit;
    return runFlow({
      userId, message, planned,
      budgetPaise: Math.min(def.budgets.perRequestPaise * FLOW_BUDGET_RUNS, left),
      stagePaise: def.budgets.perRequestPaise,
      ...(input.plan?.done.length ? { alsoDone: input.plan.done } : {}),
      onStage: (name) => emit?.({ t: "status", stage: `flow:${name}` }),
      check: checksOn() ? (work) => this.checkAnswer(work, input.signal) : undefined,
      run: (st) => runBot(this.runDeps(), {
        bot: def, userId, message, surface, capPaise: st.capPaise, ...this.rest(input),
        stage: st.brief, plan: st.plan, ...(st.fix ? { fix: st.fix } : {}),
        // Only the last stage's words are the answer: the stages before it are not written out to the person, in pieces or
        // whole; what they are doing (a tool, a page read) still is.
        ...(st.brief.last ? {} : {
          onText: undefined, onReset: undefined, draw: false,
          ...(emit ? { emit: (e: Parameters<NonNullable<AskInput["emit"]>>[0]) => { if (e.t !== "text" && e.t !== "result") emit(e); } } : {}),
        }),
      }),
    });
  }

  /**
   * A BUILT-IN BOT'S OWN VOICE AND TOOLS, FOR A LIVE VOICE CALL (botsBots/planCallLive.ts). The same pieces run.ts puts in front of
   * the model for a chat turn: X0's stable system text, what the bot remembers of the person, its summary, the last turns, and its
   * tool kit — here held to the names `allow` keeps, so a call can add an event but never remove one.
   *
   * IT ASKS NO DAY BUDGET. A call is never refused or stopped for money; what it costs is recorded on the call's row. `kit.settled()`
   * and `runId` are the caller's to finish with when the call ends, as run.ts does at the end of a turn.
   */
  async voiceKit(userId: string, slug: string, o: { allow?: (name: string) => boolean; history?: Turn[]; tzOffsetMinutes?: number } = {}):
    Promise<{ system: string; context: string; kit: ToolKit; runId: string; name: string } | null> {
    const found = await this.resolve(userId, slug);
    if (!found || found.def.ownerId !== null) return null;
    await this.notStopped(userId);
    const bot = found.def;
    const runId = `bot:${bot.id}:${randomUUID()}`;
    const [mem, shared] = await Promise.all([
      memoryFor(this.store, userId, bot.id).catch(() => ({ facts: [], thread: null })),
      sharedFacts(userId, "", { store: this.store }).catch(() => [] as string[]),
    ]);
    const own = (await usableForBots(userId, mem.facts, { store: this.store }).catch(() => [])).map((fa) => fa.text);
    const seen = new Set(own.map((fa) => fa.toLowerCase()));
    const extra = shared.filter((fa) => !seen.has(fa.toLowerCase()));
    const facts = [...own.slice(-Math.max(0, MEMORY_SHOWN - extra.length)), ...extra];
    const history = o.history?.length ? o.history : recentTurnsOf(mem.thread);
    const meter = new Meter(bot.budgets.perRequestPaise);
    const record = newRecord();
    const kit = await buildTools({
      // No tool a call may use asks a model (VOICE_TOOLS is the calendar, the to-dos, weather and currency), so there is no model
      // door here: one that tried would be told so, instead of quietly spending.
      bot, userId, runId, ports: this.ports, meter, call: this.call ?? NO_MODEL,
      ...(this.gateway ? { gateway: this.gateway } : {}), record, ...(o.allow ? { allow: o.allow } : {}),
    });
    // The user message run.ts builds, without the person's own words: it is the call's context, not a question.
    const whole = botUserMessage({
      bot, ...(facts.length ? { facts } : {}), ...(mem.thread?.summary ? { summary: mem.thread.summary } : {}),
      ...(history.length ? { history } : {}), ...(o.tzOffsetMinutes !== undefined ? { tzOffsetMinutes: o.tzOffsetMinutes } : {}),
      message: "",
    });
    return {
      system: compose("bot_run").map((m) => ("content" in m && typeof m.content === "string" ? m.content : "")).filter(Boolean).join("\n\n"),
      context: whole.split("Message:\n<<<")[0]!.trim(),
      kit, runId, name: bot.name,
    };
  }

  /**
   * The endpoint for the person's own apps. `authorization` is the Authorization header, `slug` the address in the path.
   * Throws BotError: 401 for a key that is not one of ours, unknown or revoked (the same words for each), 403 for a good key of another bot,
   * 429 (with retryAfterSec) over the key's rate or either day, 503 when the server has no pepper.
   */
  async askWithKey(authorization: string | string[] | undefined, slug: string, input: AskInput): Promise<KeyAnswer> {
    if (!this.pepper) throw new BotError("not_configured", "API keys aren't set up on this server.", 503);
    const key = bearerKey(authorization);
    const row = key ? await this.store.findKey(hashKey(key, this.pepper)) : null;
    if (!row || row.revokedAt !== null) throw new BotError("invalid_key", "That key doesn't work. Make a new one in the bot's settings.", 401);
    const stored = await this.store.getById(row.botId);
    if (!stored) throw new BotError("invalid_key", "That key doesn't work. Make a new one in the bot's settings.", 401);
    if (stored.slug !== slug) throw new BotError("wrong_bot", "This key is for a different bot.", 403);
    // The owner's account waits to be deleted: the key does not work until they keep it. The caller is not told why.
    if (await this.stopped(stored.ownerId!)) throw new BotError("invalid_key", "That key doesn't work right now.", 401);
    if (!this.keyRate.allow(row.id)) {
      throw new BotError("rate_limited", `That's more than ${this.limits.keyRatePerMin} requests a minute for one key. Slow down.`, 429, { retryAfterSec: this.keyRate.retryAfterSec(row.id) });
    }
    const def = defOf(stored);
    const keyLeft = Math.max(0, this.limits.keyDailyPaise - this.keyDaily.usedPaise(row.id));
    if (keyLeft <= 0) throw new BotError("key_daily_limit", "This key has used what it may spend today. It starts again tomorrow.", 429, { retryAfterSec: 3600 });
    const botLeft = this.dailyLeft(stored.ownerId!, def);
    if (botLeft <= 0) throw new BotError("bot_daily_limit", "This bot has used its budget for today.", 429, { retryAfterSec: 3600 });
    const message = this.messageOf(input.message);
    void this.store.touchKey(row.id, this.now()).catch(() => undefined);
    const answer = await runBot(this.runDeps(), {
      bot: def, userId: stored.ownerId!, message, surface: "api", capPaise: Math.min(def.budgets.perRequestPaise, keyLeft, botLeft), ...this.rest(input),
    });
    this.keyDaily.add(row.id, answer.paise);
    this.daily.add(`${stored.ownerId}|${def.id}`, answer.paise);
    return { answer, leftTodayPaise: Math.max(0, this.limits.keyDailyPaise - this.keyDaily.usedPaise(row.id)) };
  }

  /** Which bot a key is for, without asking it anything: so the route can guard the right person. */
  async ownerOfKey(authorization: string | string[] | undefined): Promise<string | null> {
    if (!this.pepper) return null;
    const key = bearerKey(authorization);
    const row = key ? await this.store.findKey(hashKey(key, this.pepper)) : null;
    return row && row.revokedAt === null ? row.userId : null;
  }

  // ------------------------------------------------------------------ the check

  /** A finished piece of work against its plan's points, on this service's own model door (bots/check.ts). Never throws. */
  async checkAnswer(work: WorkToCheck, signal?: AbortSignal): Promise<Checked> {
    return checkWork({ ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), ...(signal ? { signal } : {}) }, work)
      .catch(() => ({ ok: true, missing: [], paise: 0, skipped: "failed" }));
  }

  // ------------------------------------------------------------------ the front door

  /** "Ask any bot" (`bot` is "any"), or a bot the person chose: where the message goes. */
  async target(userId: string, bot: string, message: string, ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode">, signal?: AbortSignal, o: { everyApp?: boolean; /** Talk: Xobe's mind reads it (bots/mind.ts), with the talk before `recent` and the person's clock. */ mind?: { earlier?: readonly string[]; tz?: number; /** What is left of their front-door day: a strong read is asked only when it fits. */ leftPaise?: number } } = {}): Promise<Target> {
    if (bot === "any" || bot === "auto") {
      // Which apps they have connected: a bot given an app they have not connected is no better a fit for it.
      const apps = await this.ports.connectors?.catalog(userId).catch(() => null);
      const connected = apps ? new Set(apps.filter((a) => a.connected).map((a) => a.id)) : undefined;
      const defs = await this.defs(userId);
      if (o.everyApp) this.fillBriefs(userId, defs);
      // In Talk the picker understands rather than matches (door.ts understand): it is told what Talk's own bot can reach.
      const logins = o.everyApp ? await this.siteLogins(userId) : [];
      const reachParts = [
        ...(apps ?? []).filter((a) => a.connected).length ? [`apps they connected: ${(apps ?? []).filter((a) => a.connected).map((a) => a.name).join(", ")}`] : [],
        ...(logins.length ? [`sites they are signed in to: ${logins.join(", ")}`] : []),
      ];
      // Talk, with Xobe's mind on (o.mind): the one call talks as well as routes, shown the talk so far and who it is talking to.
      const about = o.mind ? await sharedFacts(userId, message, { store: this.store }).catch(() => [] as string[]) : [];
      const picked = await pickBot({
        ...(connected ? { connected } : {}), ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), ...(signal ? { signal } : {}),
        ...(o.everyApp ? {
          understand: {
            ...(reachParts.length ? { reach: reachParts.join("; ") } : {}), make: true,
            ...(o.mind ? { mind: { ...(o.mind.earlier?.length ? { earlier: o.mind.earlier } : {}), ...(about.length ? { about } : {}), now: this.now(), ...(o.mind.tz !== undefined ? { tz: o.mind.tz } : {}), ...(o.mind.leftPaise !== undefined ? { leftPaise: o.mind.leftPaise } : {}) } } : {}),
          },
        } : {}),
      }, userId, message, defs, ctx);
      /** One piece of work as where it goes: Xode and nobody's are the front door's roads, any other bot answers itself. */
      const piece = (w: { bot: BotDef | null; message: string; deep?: boolean }, by: Picked["by"], confidence: number, reasons: string[], paise: number): Target =>
        !w.bot || w.bot.slug === CODE_SLUG
          ? { kind: "front", bot: w.bot, by: by === "none" ? "none" : by, message: w.message, confidence, reasons, paise, ...(w.deep ? { deep: true } : {}) }
          : { kind: "bot", bot: w.bot, by: by === "none" ? "rules" : by, message: w.message, confidence, reasons, paise, ...(w.deep ? { deep: true } : {}) };
      const planOf = (w: { plan?: string[]; done?: string[] } | undefined): { plan?: WorkPlan } => (w?.plan?.length || w?.done?.length ? { plan: { steps: w.plan ?? [], done: w.done ?? [] } } : {});
      const first: Target = { ...piece({ bot: picked.bot, message: picked.message, ...(picked.deep ? { deep: true } : {}) }, picked.by, picked.confidence, picked.reasons, picked.paise), ...planOf(picked.mind?.work[0]) };
      if (!picked.mind) return first;
      // Xobe's own words; with no work beside them they are the answer. The other pieces follow the first, in order.
      const more = picked.mind.work.slice(1).map((w) => piece({ bot: w.bot, message: w.ask, ...(w.deep ? { deep: true } : {}) }, w.bot ? "model" : "none", w.bot ? picked.confidence : 0, [w.bot ? "model:understood" : "model:none", ...(w.deep ? ["model:deep"] : [])], 0)).map((t, i): Target => ({ ...t, ...planOf(picked.mind!.work[i + 1]) }));
      return {
        ...first,
        ...(picked.mind.say ? { say: picked.mind.say } : {}),
        ...(picked.mind.say && !picked.mind.work.length ? { talked: true as const } : {}),
        ...(more.length ? { more } : {}),
      };
    }
    const found = await this.resolve(userId, bot);
    if (!found) throw notFound();
    if (found.def.slug === CODE_SLUG) return { kind: "front", bot: found.def, by: "chosen", message, confidence: 1, reasons: ["chosen"], paise: 0 };
    return { kind: "bot", bot: found.def, by: "chosen", message, confidence: 1, reasons: ["chosen"], paise: 0 };
  }

  private briefDeps() {
    return { ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}) };
  }

  /**
   * A bot made before briefs existed (or whose brief could not be written then): written now, behind the answer, so the next
   * message is routed by it. One at a time per bot, and never in the way of this one.
   */
  private fillBriefs(userId: string, defs: readonly BotDef[]): void {
    for (const d of defs.filter((x) => x.ownerId !== null && !x.brief).slice(0, 3)) {
      if (this.briefing.has(d.id)) continue;
      this.briefing.add(d.id);
      void writeBrief(this.briefDeps(), userId, d)
        .then((brief) => (brief ? this.store.updateBot(userId, d.id, { brief }, this.now()) : null))
        .catch(() => null)
        .finally(() => this.briefing.delete(d.id));
    }
  }
  private readonly briefing = new Set<string>();

  /** The sites they are signed in to, by name (read only; nothing when sites are off). */
  private async siteLogins(userId: string): Promise<string[]> {
    const sites = this.ports.sites?.() ?? null;
    if (!sites) return [];
    const snap = await sites.snapshot(userId).catch(() => null);
    return (snap?.logins ?? []).map((l) => l.site);
  }

  // ------------------------------------------------------------------ keys

  async createKey(userId: string, ref: string, label: unknown): Promise<{ key: string; view: KeyView }> {
    const bot = await this.mine(userId, ref);
    if (!this.pepper) throw new BotError("not_configured", "API keys aren't set up on this server yet.", 503);
    const text = typeof label === "string" ? label.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    if (label !== undefined && typeof label !== "string") throw new BotError("bad_request", "label is a short name for the key.");
    const active = (await this.store.listKeys(userId, bot.id)).filter((k) => k.revokedAt === null);
    if (active.length >= this.limits.keysPerBot) throw new BotError("key_limit", `A bot may have ${this.limits.keysPerBot} keys at once. Revoke one to make another.`, 409);
    const key = newKey();
    const row = await this.store.addKey({ id: randomUUID(), botId: bot.id, userId, hash: hashKey(key, this.pepper), prefix: prefixOf(key), label: text, createdAt: this.now(), lastUsedAt: null, revokedAt: null });
    return { key, view: keyView(row) };
  }

  async listKeys(userId: string, ref: string): Promise<KeyView[]> {
    const bot = await this.mine(userId, ref);
    return (await this.store.listKeys(userId, bot.id)).map(keyView);
  }

  async revokeKey(userId: string, ref: string, keyId: string): Promise<void> {
    const bot = await this.mine(userId, ref);
    if (!(await this.store.revokeKey(userId, bot.id, keyId, this.now()))) throw new BotError("not_found", "There is no such key.", 404);
  }

  // ------------------------------------------------------------------ commands

  async listCommands(userId: string, ref: string): Promise<Command[]> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    return this.store.listCommands(userId, found.def.id);
  }

  async putCommand(userId: string, ref: string, body: unknown): Promise<Command> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    const c = checkCommand((body && typeof body === "object" ? body : {}) as { name?: unknown; template?: unknown });
    if (!c.ok) throw new BotError("bad_request", c.error);
    const have = await this.store.listCommands(userId, found.def.id);
    if (!have.some((x) => x.name === c.name) && have.length >= LIMITS.command.perBot) throw new BotError("command_limit", `A bot may have ${LIMITS.command.perBot} commands.`, 409);
    return this.store.putCommand(userId, found.def.id, { name: c.name, template: c.template }, this.now());
  }

  async removeCommand(userId: string, ref: string, name: string): Promise<void> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    if (!(await this.store.deleteCommand(userId, found.def.id, String(name).toLowerCase().replace(/^\//, "")))) throw new BotError("not_found", "There is no such command.", 404);
  }

  // ------------------------------------------------------------------ memory

  async memory(userId: string, ref: string): Promise<{ facts: Fact[]; summary: string; turns: number }> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    const [facts, thread] = await Promise.all([this.store.listFacts(userId, found.def.id), this.store.getThread(userId, found.def.id)]);
    return { facts, summary: thread?.summary ?? "", turns: thread?.turns ?? 0 };
  }

  /** Forgets one fact, or all of it (the facts and the summary), and the copies kept for all their bots (shared.ts). */
  async forget(userId: string, ref: string, factId?: string): Promise<{ forgotten: number }> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    const facts = await this.store.listFacts(userId, found.def.id);
    if (factId !== undefined) {
      if (!(await this.store.dropFact(userId, found.def.id, factId))) throw new BotError("not_found", "There is no such memory.", 404);
      await forgetSharedTexts(userId, facts.filter((f) => f.id === factId).map((f) => f.text), { store: this.store }).catch(() => 0);
      return { forgotten: 1 };
    }
    const r = await this.store.clearMemory(userId, found.def.id);
    await forgetSharedTexts(userId, facts.map((f) => f.text), { store: this.store }).catch(() => 0);
    return { forgotten: r.facts };
  }

  // ------------------------------------------------------------------ connected apps

  /** The apps linked to a bot, each with whether this person has it connected. */
  async connectors(userId: string, ref: string): Promise<Array<{ id: string; name: string; status: string }>> {
    const found = await this.resolve(userId, ref);
    if (!found) throw notFound();
    const ids = found.def.skills.connectors;
    if (!ids.length) return [];
    return this.ports.connectors ? this.ports.connectors.status(userId, ids) : ids.map((id) => ({ id, name: id, status: "unavailable" }));
  }

  async link(userId: string, ref: string, connectorId: string): Promise<{ bot: BotView; warnings: string[] }> {
    const cur = await this.mine(userId, ref);
    const ids = [...new Set([...cur.skills.connectors, String(connectorId).toLowerCase()])];
    return this.update(userId, cur.id, { skills: { connectors: ids } });
  }

  async unlink(userId: string, ref: string, connectorId: string): Promise<{ bot: BotView; warnings: string[] }> {
    const cur = await this.mine(userId, ref);
    const id = String(connectorId).toLowerCase();
    if (!cur.skills.connectors.includes(id)) throw new BotError("not_found", "That app isn't linked to this bot.", 404);
    return this.update(userId, cur.id, { skills: { connectors: cur.skills.connectors.filter((x) => x !== id) } });
  }

  // ------------------------------------------------------------------ the card, and everything a person holds

  /** The card of a bot whose owner turned it on. Null for anything else: a bot that is private is not said to exist. */
  async card(slug: string): Promise<Card | null> {
    if (typeof slug !== "string" || !slug || slug.length > 64) return null;
    const b = await this.store.getBySlug(slug.toLowerCase());
    if (!b || !b.publicCard) return null;
    return { slug: b.slug, name: b.name, colour: b.colour, purpose: b.purpose, skills: { web: b.skills.web, files: b.skills.files, artifacts: b.skills.artifacts, code: b.skills.code, research: b.skills.research } };
  }

  /** Everything a person holds here, for the export: their bots, keys (masked), commands and what their bots remember. */
  async exportAll(userId: string): Promise<{
    bots: BotView[]; keys: Array<KeyView & { bot: string }>; commands: Array<Command & { bot: string }>;
    memory: Array<{ bot: string; facts: string[]; summary: string }>;
    /** A fitness bot's days (docs: perms §4.5), filled in by bots/healthService.ts. Shapeless here on purpose. */
    health: unknown[]; exportedAt: number;
  }> {
    const mine = await this.store.listBots(userId);
    const everyone = [...builtinBots().map((b) => ({ id: b.id, slug: b.slug })), ...mine.map((b) => ({ id: b.id, slug: b.slug }))];
    const keys: Array<KeyView & { bot: string }> = [];
    const commands: Array<Command & { bot: string }> = [];
    const memory: Array<{ bot: string; facts: string[]; summary: string }> = [];
    for (const b of mine) for (const k of await this.store.listKeys(userId, b.id)) keys.push({ ...keyView(k), bot: b.slug });
    for (const b of everyone) {
      for (const c of await this.store.listCommands(userId, b.id)) commands.push({ ...c, bot: b.slug });
      const [facts, thread] = await Promise.all([this.store.listFacts(userId, b.id), this.store.getThread(userId, b.id)]);
      if (facts.length || thread?.summary) memory.push({ bot: b.slug, facts: facts.map((f) => f.text), summary: thread?.summary ?? "" });
    }
    // What all their bots use (shared.ts), under the name the Privacy screen gives it.
    const shared = await this.store.listFacts(userId, SHARED_ID);
    if (shared.length) memory.push({ bot: "all your bots", facts: shared.map((f) => f.text), summary: "" });
    // The days a fitness bot counted (docs: perms §4.5): the person's own, so they are in their download.
    const health = (await this.healthExport?.(userId)) ?? [];
    return { bots: mine.map((b) => viewOf(defOf(b), b)), keys, commands, memory, health, exportedAt: this.now() };
  }
}


