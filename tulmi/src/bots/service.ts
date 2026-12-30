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
 * ONE EXCEPTION: A CALL. `AskInput.call` says this turn is part of a live call X0 made (botsBots/planCall.ts liveCallFor). It asks no
 * day budget and adds nothing to one; what it cost goes on the person's usage meter with the call (bumpCost). The bot's per-request budget still holds, because that ends one runaway answer, never the call.
 */
import { myTz, theirTz, tzOr } from "../clock/clock.js";
import type { Blueprint } from "./blueprint/types.js";
import { design, openMakeToken, sealMakeToken, settle, type Design, type Question, type Reach } from "./blueprint/maker.js";
import { tellWords, triggerWords } from "./blueprint/words.js";
import { runJob } from "./blueprint/jobRun.js";
import { lookStore, type LookStore } from "./blueprint/looks.js";
import { readNow, type LookDeps } from "./blueprint/look.js";
import { draftOf, rehearse, sandbox } from "./blueprint/sandbox.js";
import { Thinker } from "./blueprint/thinker.js";
import { flowLines, flowOf, unplanned } from "./blueprint/flow.js";
import type { ThinkDeps } from "./blueprint/think.js";
import { pickPages } from "./blueprint/pages.js";
import { MadeBots, routineTask } from "./blueprint/service.js";
import { recordStore, type RecordStore } from "./blueprint/records.js";
import { RoutineError, type JobRef, type JobRun, type Routines } from "../routines/service.js";
import { nextWords } from "../routines/words.js";
import type { BlueprintChange } from "./blueprint/change.js";
import { jobChange, type JobBody } from "./blueprint/edit.js";
import { EMPTY_BLUEPRINT, sourceOf, tellOf, type Tell } from "./blueprint/types.js";
import { jobChanged, writeBrief } from "./brief.js";
import { randomUUID } from "node:crypto";
import { Limiter, SpendMeter } from "../artifacts/limits.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import type { CallFn } from "../code/work/model.js";
import { compose } from "../principles/index.js";
import { getConfig } from "../config.js";
import { isEntitled } from "../billing/entitlements.js";
import { payerFor } from "../billing/planShare.js";
import type { Guard } from "../guard/index.js";
import type { FrontCtx } from "../front/types.js";
import { builtinBot, builtinBots, CODE_SLUG, colourFor, isBuiltinSlug, lingoOn, meetOn } from "./builtin.js";
import { draftBot, type Draft } from "./builder.js";
import { checkCommand, expand } from "./commands.js";
import { OWNED, WHICH_COMPUTER, type Act, type Can } from "./act.js";
import { idsOf } from "./apps.js";
import { pickBot, roadOf } from "./door.js";
import type { OrderPlanner } from "../sites/history/orderTool.js";
import { computerLinked, computersAbout, type MomentDeps } from "./moment.js";
import type { TalkCards } from "./talkTools.js";
import type { HealthBotRef } from "./healthService.js";
import { bearerKey, hashKey, maskKey, newKey, prefixOf } from "./keys.js";
import { memoryFor, recentTurnsOf } from "./memory.js";
import { Meter } from "./meter.js";
import { runBot, type RunDeps, type RunRequest } from "./run.js";
import type { BotPorts } from "./ports.js";
import { botUserMessage, MEMORY_SHOWN, neutral, type Attached, type Turn } from "./prompt.js";
import { buildTools, newRecord, type ToolKit } from "./tools.js";
import { botStore, SlugTaken, type BotStore, type Command, type Fact, type KeyRow } from "./store.js";
import { forgetSharedTexts, sharedFacts, usableForBots, SHARED_ID } from "./shared.js";
import { BotError, LIMITS, type BotAnswer, type BotDef, type BotEvent, type BotView, type StoredBot } from "./types.js";
import { parseBotInput, slugOf, type CleanInput, type Limits } from "./validate.js";
import { isLeaving, LEAVING_MESSAGE } from "../you/deletion.js";
import { wantsFile } from "../office/tool.js";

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
  /** Whether a person is on a paid plan, their own or one shared with them (for BOT_STRONG); the billing records when not given. */
  pays?: (userId: string) => Promise<boolean>;
  /** A made bot's own rows (bots/blueprint/records.ts): memory or Supabase by default. */
  records?: RecordStore;
  /** What a made bot's checks saw and found (bots/blueprint/looks.ts): memory or Supabase by default; and how a page is read, for a test. */
  looks?: LookStore;
  look?: Pick<LookDeps, "read" | "sleep" | "pick">;
  /** Whether X0 thinks a made bot's jobs through by itself (bots/blueprint/thinker.ts). The server does (bots/index.ts). */
  thinks?: boolean;
  /** Where the moment a bot is told of is read from (moment.ts); the server's own by default. */
  moment?: MomentDeps;
}

/** A made bot's screen, as its route sends it. */
export interface MadeView {
  blueprint: Blueprint | null;
  numbers: Array<{ label: string; value: number; money: boolean }>;
  rows: Record<string, Array<{ id: string; data: Record<string, unknown>; at: number }>>;
  jobs: Array<{
    key: string; name: string; task: string; on: boolean; when: string; next: string | null; last: { words: string; status: string; text: string } | null; paused: string;
    /** When its owner is told, whether they chose that or it follows from the bot's other jobs. */
    tell: Tell;
    /** How it does it, a line for each thing (blueprint/flow.ts); none while X0 has not worked it out. */
    how: string[];
  }>;
  /** X0 is working out how its jobs are best done, now. */
  thinking: boolean;
  /** What its jobs found lately, newest first (bots/blueprint/looks.ts). */
  finds: Array<{ job: string; text: string; words: string }>;
  /** What it could be given to work with besides: the sites they are signed in to, and their connected apps. */
  offers: Array<{ source: string; name: string }>;
  /** What each app it works with is called, by its id. */
  names: Record<string, string>;
  /** The pages X0 found on each site it looks at, by the site (bots/blueprint/pages.ts). */
  pages: Record<string, string[]>;
}

/** Someone is waiting while a bot is made: past this it is no longer tried first. */
const MAKE_WAIT_MS = 25_000;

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
  ctx?: Pick<FrontCtx, "attachments" | "recent" | "mode" | "earlier" | "photos"> & Partial<Pick<FrontCtx, "device">>;
  pickedBy?: BotAnswer["pickedBy"];
  /** Files attached to the message, already read, and what that cost (the front door reads them): see run.ts. */
  attached?: Attached[];
  /** The pictures this message is about, for the bot to look at itself (run.ts). */
  pictures?: RunRequest["pictures"];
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
  /**
   * A step of a background job (src/errands): what it may do, and what it may cost. The job has a budget of its own, so the step takes
   * nothing from what the bot may spend talking to them today; the person's month still holds it (you/limits.ts).
   */
  work?: NonNullable<RunRequest["work"]> & { capPaise: number };
  /** A made bot doing one of its jobs by itself (blueprint/jobRun.ts), and the most it may spend on this run of it. */
  job?: NonNullable<RunRequest["job"]> & { capPaise: number };
  /** Their offset from UTC, in minutes, for work done when no request says it. */
  tz?: number;
  /** Xobe's router judged the answer needs careful thought (bots/door.ts BotPickReply.deep): it is written on a tier that thinks first. */
  deep?: boolean;
  /** What to do first, as the router named it (act.ts): done before any model is asked, and the whole answer when it stands on its own. */
  act?: Act;
  /** The apps it needs, as the router said (apps.ts). Absent: the words are read. */
  apps?: string[] | "all";
  /**
   * Answered in Talk's own thread, which keeps and draws what a bot opens (run.ts cards). Set by the front door for Talk alone. "routine":
   * an ask from elsewhere in the app, which draws only the card to save something on a schedule.
   */
  cards?: boolean | "routine";
  /** A look at a site that waits for their area (Talk): the id its card was drawn by. */
  area?: string;
}

/**
 * What one ask that needs careful thought may cost on X0's own bots, in paise: the thinking, a look at the web and the answer really cost
 * 140 to 220, and at a bot's ordinary 200 the call after the look was refused. The day still holds it, and a bot of the person's own
 * keeps the budget they gave it.
 */
const DEEP_ASK_PAISE = 400;
/** And what one about a file or a picture of theirs may: the file is read whole where it can be, not its first page. */
const FILE_ASK_PAISE = 300;
/** And what making one may (src/office): eight pages written out, over a long talk, is 350 at the dearest. */
const FILE_MAKE_PAISE = 500;

/** The most one ask of a bot may cost, in paise, before what is left of its day. A bot of the person's own keeps the budget they gave it. */
export function askCap(def: BotDef, o: { deep?: boolean; files?: boolean; makes?: boolean }): number {
  const own = def.budgets.perRequestPaise;
  return def.ownerId !== null ? own : Math.max(own, o.deep ? DEEP_ASK_PAISE : 0, o.files ? FILE_ASK_PAISE : 0, o.makes ? FILE_MAKE_PAISE : 0);
}

export interface KeyAnswer {
  answer: BotAnswer;
  /** What the key may still spend today, in paise. */
  leftTodayPaise: number;
}

/** Where "Ask any bot" sends a message. */
export type Target =
  | { kind: "front"; bot: BotDef | null; by: "name" | "rules" | "model" | "chosen" | "none"; message: string; confidence: number; reasons: string[]; paise: number; /** Xobe's router judged it needs careful thought (bots/door.ts). */ deep?: boolean; act?: undefined }
  | { kind: "bot"; bot: BotDef; by: "name" | "rules" | "model" | "chosen"; message: string; confidence: number; reasons: string[]; paise: number; /** As for "front": the bot thinks harder (run.ts). */ deep?: boolean; /** The apps it needs, by id, as the router said; "all": Talk's own bot, for whatever is in them. */ apps?: string[] | "all"; /** The first step, named in the same reading (bots/act.ts). */ act?: Act };

/** Xobe's own bot. */
const TALK_SLUG = "talk";

/** What a caller knows of the turn that says what can be done on it at once. `only`: outside Talk, where one card is all that can be drawn. */
export interface TurnCan { tz?: number; device?: string; photos?: number; area?: string; only?: "routine" }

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
 * What one turn OF A CALL is metered with (routes/bots/planCalls.ts `say`). A call that has begun is not stopped for money, so the
 * bot's own per-answer ₹ figure does not hold here: what the engine needs is a bound a spoken turn never
 * reaches, there against a runaway tool loop and nothing else. What the turn really cost goes on the person's usage meter.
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
  private readonly strongDaily: SpendMeter;
  private readonly keyRate: Limiter;
  private readonly draftRate: Limiter;
  private readonly stopped: (userId: string) => Promise<boolean>;
  private readonly pays: (userId: string) => Promise<boolean>;
  private readonly moment: MomentDeps | undefined;

  constructor(o: BotsOptions = {}) {
    this.now = o.now ?? Date.now;
    this.store = o.store ?? botStore();
    this.ports = o.ports ?? {};
    this.call = o.call;
    this.gateway = o.gateway;
    this.moment = o.moment;
    this.guard = o.guard;
    this.limits = { ...limitsFromConfig(), ...(o.limits ?? {}) };
    this.pepper = o.pepper !== undefined ? o.pepper : getConfig().BOT_KEY_PEPPER || null;
    const clock = { now: this.now };
    this.daily = new SpendMeter(Number.MAX_SAFE_INTEGER, clock);
    this.keyDaily = new SpendMeter(Number.MAX_SAFE_INTEGER, clock);
    this.strongDaily = new SpendMeter(Number.MAX_SAFE_INTEGER, clock);
    this.keyRate = new Limiter(this.limits.keyRatePerMin, 60_000, clock);
    this.draftRate = new Limiter(this.limits.draftsPerHour, 3_600_000, clock);
    this.stopped = o.stopped ?? ((userId) => isLeaving(userId));
    this.pays = o.pays ?? (async (userId) => isEntitled({ id: (await payerFor(userId)).userId }));
    // A made bot's blueprint at work: its rows, changing itself, its jobs as routines (attached once they are built), site steps.
    this.looks = o.looks ?? lookStore();
    this.look = { pick: (u, a) => pickPages({ ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}) }, u, a), ...o.look };
    this.made = new MadeBots({ store: this.store, records: o.records ?? recordStore(), looks: this.looks, reach: (userId) => this.reach(userId), routines: () => this.routines, now: this.now, onChange: (userId, bot) => this.thinker?.soon(userId, bot.id) });
    this.thinker = o.thinks ? new Thinker({ store: this.store, now: this.now, deps: (userId) => this.thinkWith(userId), changed: (userId) => this.routines?.tell(userId) }) : null;
    if (!this.ports.made) this.ports.made = { made: this.made, bot: (userId, botId) => this.store.getBot(userId, botId) };
  }

  /** A made bot's blueprint at work (bots/blueprint/service.ts): for its routes and its screen. */
  readonly made: MadeBots;
  /** How a made bot's jobs are best done, worked out by X0 with nobody waiting. Null: not here. */
  readonly thinker: Thinker | null;
  private readonly looks: LookStore;
  private readonly look: Pick<LookDeps, "read" | "sleep" | "pick">;

  /** What a made bot may be given to work with: the apps there are, and the sites they are signed in to. */
  private async reach(userId: string): Promise<Reach> {
    const [apps, sites] = await Promise.all([
      this.ports.connectors ? this.ports.connectors.catalog(userId).catch(() => []) : Promise.resolve([]),
      this.ports.sites?.()?.snapshot(userId).catch(() => null) ?? Promise.resolve(null),
    ]);
    return { apps, sites: (sites?.logins ?? []).filter((l) => !l.needsSignIn).map((l) => l.site) };
  }

  /** What thinking a bot through reads and tries it with (blueprint/think.ts). A page is read once for all of it. */
  private async thinkWith(userId: string): Promise<ThinkDeps> {
    const tz = await theirTz(userId), pages = new Map<string, ReturnType<typeof readNow>>(), fresh = this.look.read ?? readNow;
    const read: typeof readNow = (url) => { const had = pages.get(url) ?? fresh(url); pages.set(url, had); return had; };
    const look: LookDeps = { ...this.look, read, sites: () => this.ports.sites?.() ?? null, now: this.now };
    return {
      ...look, clock: { now: this.now(), tz }, ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}),
      tools: async (u, app) => {
        const on = await this.ports.connectors?.status(u, [app]);
        return on?.[0]?.status === "connected" ? this.ports.connectors!.tools(u, app) : null;
      },
      rows: (u, b, table) => this.made.every(u, b, table),
      rehearse: rehearse({
        run: this.runDeps(), reach: (u) => this.reach(u), now: this.now, userId, tz, look,
        ports: { ...(this.ports.web ? { web: this.ports.web } : {}), ...(this.ports.sites ? { sites: this.ports.sites } : {}), ...(this.ports.everyday ? { everyday: this.ports.everyday } : {}) },
      }),
    };
  }

  /** A routine that is one of a made bot's jobs, done its own way (blueprint/jobRun.ts). Null when it is not one. */
  async job(userId: string, ref: string, run: { routine: string; last: number | null; tz: number }): Promise<JobRun | null> {
    const bot = await this.store.getBot(userId, ref);
    const job = bot?.blueprint?.jobs.find((j) => j.routine === run.routine);
    if (!bot || !job) return null;
    await this.notStopped(userId);
    // Never thought through (made before X0 did that, or cut short): this run goes by its words, and the next by a plan.
    if (!flowOf(bot.blueprint!, job)) this.thinker?.ranWithout(userId, bot.id);
    return runJob({
      ...this.look, looks: this.looks, sites: () => this.ports.sites?.() ?? null, now: this.now,
      ask: (u, slug, i) => this.ask(u, slug, { ...i, fresh: true }),
      left: (u, b) => this.dailyLeft(u, b), find: (u, b, q, tz) => this.made.find(u, b, q, tz),
    }, { userId, bot, job, last: run.last, tz: run.tz });
  }
  private routines: Routines | null = null;
  /** The routines, built after the bots (server.ts): a made bot's jobs run as them. */
  useRoutines(r: Routines | null): void { this.routines = r; }
  private orders: () => OrderPlanner | null = () => null;
  /** The planner behind Talk's order card (routes/bots/botsTalk.ts), asked for at each run: the server builds it after the bots. */
  useOrders(get: () => OrderPlanner | null): void { this.orders = get; }
  private join: TalkCards["join"] = null;
  /** Going into a call that is on now (meet/now.ts), for Talk's own bot. */
  useJoin(join: TalkCards["join"]): void { this.join = join; }
  private errands: RunDeps["errands"] = null;
  /** Taking on a job of several parts (src/errands), for Talk's own bot. */
  useErrands(take: RunDeps["errands"]): void { this.errands = take; }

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
    // What it is for or a rule of its owner's changed: how its jobs are done rested on the old ones (blueprint/flow.ts).
    const moved = !!cur.blueprint && (cur.purpose !== value.purpose || cur.principles.join("\n") !== value.principles.join("\n"));
    let next: StoredBot | null;
    try {
      next = await this.store.updateBot(userId, cur.id, {
        slug: value.slug ?? cur.slug, name: value.name, colour: value.colour ?? cur.colour, purpose: value.purpose, principles: value.principles, skills: value.skills,
        knowledge: value.knowledge, tone: value.tone, budgets: value.budgets, publicCard: value.publicCard ?? cur.publicCard,
        // Its job changed: what it is for is written again; else the one it has stays.
        ...(jobChanged(cur, value) ? { brief: (await writeBrief(this.briefDeps(), userId, value)) ?? null } : {}),
        ...(moved ? { blueprint: unplanned(structuredClone(cur.blueprint!)) } : {}),
      }, this.now());
    } catch (err) {
      if (err instanceof SlugTaken) throw new BotError("slug_taken", "That address is taken. Pick another.", 409);
      throw err;
    }
    if (!next) throw notFound();
    if (moved) this.thinker?.soon(userId, cur.id);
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
   * step count must not be reachable from here at all. `bots/healthService.ts`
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
   * How each of its jobs is best done is thought through right after, with nobody waiting (blueprint/think.ts).
   */
  async make(userId: string, body: unknown, signal?: AbortSignal): Promise<MakeResult> {
    await this.notStopped(userId);
    const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { sentence?: unknown; token?: unknown; answers?: unknown; tz?: unknown };
    const sentence = typeof b.sentence === "string" ? b.sentence.replace(/\s+/g, " ").trim() : openMakeToken(b.token)?.sentence ?? "";
    if (!sentence || sentence.length < 4) throw new BotError("bad_request", "Say in a sentence what the bot should do.");
    if (sentence.length > 600) throw new BotError("too_large", "Keep it to a sentence or two: 600 characters at most.", 413);
    const answers = cleanAnswers(b.answers);
    const tz = tzOr(b.tz);
    if (!this.draftRate.allow(userId)) throw new BotError("rate_limited", "That's a lot of bots at once. Try again in a little while.", 429, { retryAfterSec: this.draftRate.retryAfterSec(userId) });
    if ((await this.store.countBots(userId)) >= this.limits.botsMax) throw new BotError("bot_limit", `You can have ${this.limits.botsMax} bots of your own. Remove one to make another.`, 409);

    const reach = await this.reach(userId);
    const deps = { ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), ...(signal ? { signal } : {}) };
    const designed = async (problems?: string[]) => {
      const r = await design(deps, userId, sentence, reach, { ...(answers ? { answers } : {}), ...(problems?.length ? { problems } : {}) });
      if ("error" in r) throw r.error === "budget" ? new BotError("budget", "That would cost more than making a bot may. Try a shorter sentence.", 402) : new BotError("model_down", "X0 Bot couldn't design that just now. Try again in a moment.", 503);
      return r.design;
    };

    const began = Date.now();
    let dz = await designed();
    if (dz.questions.length && !answers) return { kind: "questions", questions: dz.questions, token: sealMakeToken(sentence, dz.questions) };
    let s = settle(dz, reach);
    if (s.problems.length) { dz = await designed(s.problems); s = settle(dz, reach); }
    if (s.problems.length) throw new BotError("cant_make", `Couldn't make that work: ${s.problems.slice(0, 3).join("; ")}.`, 422);
    // Tried on its own sample tasks before anything is made; whatever failed is repaired once.
    // Not once they have waited a while already: it is tried again anyway when it is thought through.
    const failed = Date.now() - began > MAKE_WAIT_MS ? [] : await this.selfTest(userId, s.design, signal);
    if (failed.length && Date.now() - began <= MAKE_WAIT_MS) {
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
    // Their own words stay with it: everything X0 works out about it later starts from them.
    const words = [sentence, ...Object.values(answers ?? {})].join(" · ").slice(0, 600);
    const synced = await this.made.syncJobs(userId, stored, { ...unplanned(d.blueprint), study: { asked: words, understood: "", assumed: [] } }, tz);
    const done = await this.store.updateBot(userId, stored.id, { blueprint: synced.blueprint }, this.now());
    this.thinker?.soon(userId, stored.id, { tier: "strong", ...(failed.length ? { faults: failed } : {}) });
    const said = [
      `Made ${d.name}.`,
      ...synced.blueprint.jobs.map((j) => `${j.name}: ${triggerWords(j)}.${j.trigger.kind === "watch" ? ` ${tellWords(tellOf(synced.blueprint, j))}` : ""}`),
      ...s.needs.map((n) => `Connect ${n.name} so it can work there.`),
      ...synced.notes,
    ];
    return { kind: "made", bot: viewOf(defOf(done ?? stored), done ?? stored), said, needs: s.needs, tests: d.tests };
  }

  // ------------------------------------------------------------------ a made bot's blueprint, for its screen and its routes

  /** What its screen shows: its numbers, the newest rows of each table, and each job with its routine's last run. */
  async madeView(userId: string, ref: string): Promise<MadeView> {
    const bot = await this.mine(userId, ref);
    const b = bot.blueprint;
    if (!b) return { blueprint: null, numbers: [], rows: {}, jobs: [], finds: [], offers: [], names: {}, pages: {}, thinking: false };
    const now = this.now(), tz = await theirTz(userId);
    const [numbers, routines, found, reach, seen] = await Promise.all([
      this.made.numbers(userId, bot), this.routines ? this.routines.list(userId).catch(() => []) : Promise.resolve([]),
      this.looks.finds(userId, bot.id, { limit: 12 }).catch(() => []), this.reach(userId),
      Promise.all(b.jobs.filter((j) => j.trigger.kind === "watch").map((j) => this.looks.seen(userId, bot.id, j.key).catch(() => []))),
    ]);
    const rows: MadeView["rows"] = {};
    for (const t of b.tables) rows[t.key] = (await this.made.rows(userId, bot, t.key, 40)).map((r) => ({ id: r.id, data: r.data, at: r.createdAt }));
    const jobs = b.jobs.map((j) => {
      const r = j.routine ? routines.find((x) => x.id === j.routine) : undefined, flow = flowOf(b, j);
      return { key: j.key, name: j.name, task: j.task, on: r ? r.status === "on" : j.on, when: triggerWords(j), tell: tellOf(b, j), next: r?.next?.words ?? null, last: r?.last ? { words: r.last.words, status: r.last.status, text: r.last.text.slice(0, 240) } : null, paused: r?.pausedWhy ?? "", how: flow ? flowLines(b, flow) : [] };
    });
    const has = new Set(b.connections.map(sourceOf));
    return {
      blueprint: b, numbers, rows, jobs, thinking: this.thinker?.busy(bot.id) ?? false,
      finds: found.map((f) => ({ job: b.jobs.find((j) => j.key === f.job)?.name ?? "", text: f.text, words: nextWords(f.at, tz, now) })),
      offers: [...reach.sites.map((s) => ({ source: s, name: s })), ...reach.apps.filter((a) => a.connected).map((a) => ({ source: a.id, name: a.name }))].filter((o) => !has.has(o.source)),
      pages: Object.fromEntries(b.connections.map(sourceOf).flatMap((src) => {
        const urls = [...new Set(seen.flat().flatMap((x) => (x.source === src ? x.pages?.urls ?? [] : [])))];
        return urls.length ? [[src, urls]] : [];
      })),
      names: Object.fromEntries(reach.apps.filter((a) => has.has(a.id)).map((a) => [a.id, a.name])),
    };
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

  /** One change from its screens, or a refusal in words. By talking to it is the other way (blueprint/tools.ts bot_change): the change is the same. */
  private async madeChange(userId: string, bot: StoredBot, ch: BlueprintChange, tz: number): Promise<{ said: string }> {
    const r = await this.made.change(userId, bot, ch, tz);
    if (!r.ok) throw new BotError("bad_request", r.errors.join(" "));
    return { said: r.said };
  }

  /** A job turned on or off, or changed as its page sends it (blueprint/edit.ts). `key` null: a new one. */
  async madeJob(userId: string, ref: string, key: string | null, body: JobBody & { on?: unknown }, tz = myTz()): Promise<{ said: string }> {
    const bot = await this.mine(userId, ref), b = bot.blueprint ?? EMPTY_BLUEPRINT;
    const cur = key === null ? null : b.jobs.find((j) => j.key === key);
    if (cur === undefined) throw new BotError("not_found", "There is no such job.", 404);
    const { on, ...rest } = body;
    if (cur && !Object.values(rest).some((v) => v !== undefined)) {
      if (typeof on !== "boolean") throw new BotError("bad_request", "Say what to change about the job.");
      return this.madeChange(userId, bot, { op: "set_job", key: cur.key, on }, tz);
    }
    const ch = await jobChange(b, cur, rest, async (said, task) => {
      if (!this.routines) throw new BotError("bad_request", "Jobs can't run by themselves here.");
      return this.routines.whenOf(userId, said, task || "do it", tz).catch((err: unknown) => {
        throw new BotError("bad_request", err instanceof RoutineError ? "Say when, like “every 2 hours from 9 am to 6 pm”, “every weekday at 9” or “when I ask”." : "That time couldn't be read just now. Try again.");
      });
    });
    return this.madeChange(userId, bot, ch, tz);
  }

  async madeJobRemove(userId: string, ref: string, key: string, tz = myTz()): Promise<{ said: string }> {
    return this.madeChange(userId, await this.mine(userId, ref), { op: "remove_job", key }, tz);
  }

  /** A job done once now, its times unchanged: one that runs by itself through its routine. */
  async madeJobRun(userId: string, ref: string, key: string): Promise<{ said: string }> {
    const bot = await this.mine(userId, ref), job = bot.blueprint?.jobs.find((j) => j.key === key);
    if (!job) throw new BotError("not_found", "There is no such job.", 404);
    if (job.routine && this.routines) {
      const r = await this.routines.runNow(userId, job.routine).catch((err: unknown) => { throw err instanceof RoutineError ? new BotError(err.code, err.message, err.status) : err; });
      return { said: r.last?.text || "Done." };
    }
    return { said: (await this.ask(userId, bot.slug, { message: routineTask(bot, job), fresh: true })).text };
  }

  /** Something it works with, given to it or taken away. */
  async madeWhere(userId: string, ref: string, body: { to?: unknown; from?: unknown; may?: unknown }, tz = myTz()): Promise<{ said: string }> {
    const bot = await this.mine(userId, ref);
    if (typeof body.from === "string" && body.from) return this.madeChange(userId, bot, { op: "disconnect", from: body.from }, tz);
    if (typeof body.to !== "string" || !body.to.trim()) throw new BotError("bad_request", "Say what it should work with: an app, a site or a page's address.");
    return this.madeChange(userId, bot, { op: "connect", to: body.to, ...(body.may === "read" || body.may === "change" ? { may: body.may } : {}) }, tz);
  }

  /** Which routines are jobs of the bots they made (routines/service.ts RoutineBots.jobs). */
  async jobs(userId: string): Promise<ReadonlyMap<string, JobRef>> {
    const bots = await this.store.listBots(userId);
    return new Map(bots.flatMap((b) => (b.blueprint?.jobs ?? []).flatMap((j) => (j.routine ? [[j.routine, { bot: b.slug, key: j.key, name: j.name }] as const] : []))));
  }

  /**
   * THE SANDBOX TRY: each sample task asked of the design with its rows in memory, no routine made, no app reached and no site
   * touched. What a tool refused (a field that isn't there, a job that can't run) is written down for the repair pass.
   */
  private async selfTest(userId: string, d: Design, signal?: AbortSignal): Promise<string[]> {
    if (!d.tests.length) return [];
    const now = this.now();
    const draft = draftOf({
      id: randomUUID(), ownerId: userId, slug: "draft", name: d.name, colour: d.colour, purpose: d.purpose, principles: d.rules,
      skills: { web: false, files: false, artifacts: false, code: false, research: false, health: false, healthSleep: false, healthSource: "health", connectors: [] },
      knowledge: [], tone: d.tone, visibility: "private", budgets: { perRequestPaise: 40, dailyPaise: 80 }, publicCard: false, createdAt: now, updatedAt: now,
      blueprint: d.blueprint,
    });
    const box = await sandbox({ run: this.runDeps(), reach: (u) => this.reach(u), now: this.now }, draft);
    for (const t of d.tests.slice(0, 2)) {
      try {
        await box.ask({ userId, message: t, capPaise: 30, ...(signal ? { signal } : {}) });
      } catch (err) {
        if ((err as { name?: unknown } | null)?.name === "AbortError") throw err;
      }
    }
    return box.refused();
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
    return { store: this.store, ports: this.ports, ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), ...(this.moment ? { moment: this.moment } : {}), now: this.now, orders: this.orders(), routines: this.routines, join: this.join, errands: this.errands };
  }

  private rest(i: AskInput) {
    return {
      ...(i.projectId ? { projectId: i.projectId } : {}), ...(i.history?.length ? { history: i.history } : {}), ...(i.signal ? { signal: i.signal } : {}),
      ...(i.emit ? { emit: i.emit } : {}), ...(i.ctx ? { ctx: i.ctx } : {}), ...(i.pickedBy ? { pickedBy: i.pickedBy } : {}),
      ...(i.attached?.length ? { attached: i.attached } : {}), ...(i.pictures?.length ? { pictures: i.pictures } : {}), ...(i.extraPaise ? { extraPaise: i.extraPaise } : {}),
      ...(i.onText ? { onText: i.onText } : {}), ...(i.onReset ? { onReset: i.onReset } : {}),
      ...(i.fresh ? { fresh: true } : {}), ...(i.draw ? { draw: true } : {}), ...(i.everyApp ? { everyApp: true } : {}), ...(i.cards ? { cards: i.cards } : {}), ...(i.act ? { act: i.act } : {}), ...(i.apps ? { apps: i.apps } : {}), ...(i.area ? { area: i.area } : {}),
      ...(i.deep ? { deep: true } : {}), ...(i.tz !== undefined ? { tzOffsetMinutes: i.tz } : {}),
      ...(i.job ? { job: { does: i.job.does, private: i.job.private, ...(i.job.key ? { key: i.job.key } : {}) } } : {}),
      ...(i.work ? { work: { runId: i.work.runId, background: i.work.background } } : {}),
    };
  }

  private messageOf(m: unknown): string {
    if (typeof m !== "string" || !m.trim()) throw new BotError("bad_request", "message is what the person said.");
    if (m.length > LIMITS.message) throw new BotError("too_large", `A message may be ${LIMITS.message} characters at most.`, 413);
    return m.trim();
  }

  private dailyLeft(userId: string, def: Pick<BotDef, "id" | "budgets">): number {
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

  /**
   * Whether this person's hard question is written by the strong tier: BOT_STRONG (nobody, the people who pay, or everyone), while what such
   * answers cost them today leaves room for one more. They have a day of their own, so one of them never leaves a bot with nothing to say.
   */
  private async strongFor(userId: string): Promise<boolean> {
    const c = getConfig();
    if (c.BOT_STRONG === "off" || this.strongDaily.usedPaise(userId) + c.BOT_STRONG_PAISE > c.BOT_STRONG_DAILY_PAISE) return false;
    return c.BOT_STRONG === "all" || this.pays(userId).catch(() => false);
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
    const left = input.call ? CALL_RUN_PAISE : input.work ? input.work.capPaise : Math.min(this.dailyLeft(userId, def), input.job?.capPaise ?? Infinity);
    if (left <= 0) throw new BotError("bot_daily_limit", `${def.name} has used its budget for today. It starts again tomorrow, or you can raise it in the bot's settings.`, 429);
    // Only X0's own bots, and never in the background: a job's money is the job's, and a bot of theirs keeps the budget they gave it.
    const strong = input.deep === true && def.ownerId === null && !input.call && !input.work && await this.strongFor(userId);
    const answer = await runBot(this.runDeps(), {
      // A call's turn is metered against a runaway loop, not against a budget: no ₹ cap of the bot's holds a person mid-sentence.
      bot: def, userId, message, surface: ran ? "command" : "chat",
      capPaise: input.call ? CALL_RUN_PAISE : input.work ? left : strong ? getConfig().BOT_STRONG_PAISE
        : Math.min(askCap(def, { deep: input.deep === true, files: !!input.attached?.length || !!input.pictures?.length, makes: !!this.ports.office && wantsFile(message, input.attached?.map((f) => f.name)) }), left), ...(strong ? { strong: true } : {}), ...this.rest(input),
    });
    if (strong) this.strongDaily.add(userId, answer.paise);
    else if (!input.call && !input.work) this.daily.add(`${userId}|${def.id}`, answer.paise);
    return answer;
  }

  /**
   * A BUILT-IN BOT'S OWN VOICE AND TOOLS, FOR A LIVE VOICE CALL (botsBots/planCallLive.ts). The same pieces run.ts puts in front of
   * the model for a chat turn: X0's stable system text, what the bot remembers of the person, its summary, the last turns, and its
   * tool kit — here held to the names `allow` keeps, so a call can add an event but never remove one.
   *
   * IT ASKS NO DAY BUDGET. What a call costs goes on the person's usage meter when it ends. `kit.settled()`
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

  // ------------------------------------------------------------------ the front door

  /** "Ask any bot" (`bot` is "any"), or a bot the person chose: where the message goes. */
  async target(userId: string, bot: string, message: string, ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent" | "mode">, signal?: AbortSignal, o: { everyApp?: boolean; own?: boolean; /** The front door is off here: it has no roads to send anything down. */ noRoads?: boolean; /** What this turn could do at once, for the router to name (act.ts). */ turn?: TurnCan } = {}): Promise<Target> {
    if (bot === "any" || bot === "auto") {
      // IN XOBE, WHAT IS NOBODY'S IS TALK'S OWN BOT'S (`own`: the ask itself, never the preview of who would answer). Not once its day is
      // spent, which is when what is left can't hold one whole ask: a smaller rest is refused before the first call (run.ts, 402) and
      // never shrinks, so every ask would be until tomorrow. The front door's plain reply then answers, as it used to, rather than nobody.
      const talk = o.everyApp && o.own ? builtinBot(TALK_SLUG) : null;
      const own = talk && this.dailyLeft(userId, talk) >= talk.budgets.perRequestPaise ? talk : null;
      // Which apps they have connected: a bot given an app they have not connected is no better a fit for it.
      const apps = await this.ports.connectors?.catalog(userId).catch(() => null);
      const connected = apps ? new Set(apps.filter((a) => a.connected).map((a) => a.id)) : undefined;
      const defs = await this.defs(userId);
      if (o.everyApp) this.fillBriefs(userId, defs);
      // The picker is told what Talk's own bot can reach, and what can be done for them on this turn at once.
      const [logins, can] = await Promise.all([o.everyApp ? this.siteLogins(userId) : [], o.turn ? this.canDo(userId, o.turn, !!own, ctx.attachments.length > 0) : null]);
      const reachParts = [
        ...(apps ?? []).filter((a) => a.connected).length ? [`apps they connected: ${(apps ?? []).filter((a) => a.connected).map((a) => a.name).join(", ")}`] : [],
        ...(logins.length ? [`sites they are signed in to: ${logins.join(", ")}`] : []),
      ];
      const picked = await pickBot({
        ...(connected ? { connected } : {}), ...(this.call ? { call: this.call } : {}), ...(this.gateway ? { gateway: this.gateway } : {}), ...(signal ? { signal } : {}),
        understand: {
          ...(reachParts.length ? { reach: reachParts.join("; ") } : {}), ...(o.everyApp ? { make: true } : {}),
          ...(can ? { acts: { can, now: this.now(), tz: tzOr(o.turn?.tz), ...(o.turn?.photos ? { photos: o.turn.photos, ...(ctx.attachments.length ? {} : { earlier: true }) } : {}) } } : {}),
        },
      }, userId, message, defs, ctx);
      // Making things is Kutt's; on a day its budget is spent, Talk's own bot has the same tools. The box is Nudj's alone.
      if (picked.act && own && picked.bot && picked.bot.ownerId === null && this.dailyLeft(userId, picked.bot) <= 0) { picked.bot = own; if (OWNED.has(picked.act.tool)) delete picked.act; }
      // The apps it named, as ids. Talk's own bot, picked for what is theirs with no app said ("where's my parcel"), looks in all of them.
      const needs = !picked.apps ? {} : { apps: picked.apps.length || picked.bot?.slug !== TALK_SLUG || picked.bot.ownerId !== null ? idsOf(picked.apps, apps ?? []) : "all" as const };
      // A road that is not there is not taken: a page needs the service that makes pages, and every road needs the front door on. Talk's bot
      // answers in words then, where the person used to be told that something is not switched on.
      const road = roadOf(picked.message, ctx, picked.reasons);
      const there = !o.noRoads && road !== null && (road !== "design" || !!this.ports.artifacts?.service);
      if (!picked.bot && own && !picked.reasons.includes("model:make") && !there) {
        return { kind: "bot", bot: own, by: picked.reasons.some((x) => x.startsWith("model:") && !x.startsWith("model:down")) ? "model" : "rules", message: picked.message, confidence: 0.6, reasons: [...picked.reasons, "talk:nobody"], paise: picked.paise, ...(picked.deep ? { deep: true } : {}), ...needs };
      }
      if (!picked.bot || picked.bot.slug === CODE_SLUG) {
        return { kind: "front", bot: picked.bot, by: picked.by === "none" ? "none" : picked.by, message: picked.message, confidence: picked.confidence, reasons: picked.reasons, paise: picked.paise, ...(picked.deep ? { deep: true } : {}) };
      }
      return { kind: "bot", bot: picked.bot, by: picked.by === "none" ? "rules" : picked.by, message: picked.message, confidence: picked.confidence, reasons: picked.reasons, paise: picked.paise, ...(picked.deep ? { deep: true } : {}), ...(picked.act ? { act: picked.act } : {}), ...needs };
    }
    const found = await this.resolve(userId, bot);
    if (!found) throw notFound();
    if (found.def.slug === CODE_SLUG) return { kind: "front", bot: found.def, by: "chosen", message, confidence: 1, reasons: ["chosen"], paise: 0 };
    return { kind: "bot", bot: found.def, by: "chosen", message, confidence: 1, reasons: ["chosen"], paise: 0 };
  }

  /** What can be done at once on this turn, so the router names nothing that is not there (act.ts). */
  private async canDo(userId: string, t: TurnCan, own: boolean, files: boolean): Promise<Can | null> {
    const makes = this.ports.makes?.() ?? null, orders = this.orders();
    if (t.only === "routine") {
      const talk = builtinBot(TALK_SLUG);
      return this.routines && !files && talk && this.dailyLeft(userId, talk) > 0 ? { routine_draft: true } : null;
    }
    // Without Talk's own bot (its day is spent) there is nobody to do them.
    if (!own) return null;
    const phone = !!t.device && t.device !== "desktop";
    const [names, linked, about] = await Promise.all([
      this.ports.recipes?.()?.names(userId).catch(() => []), phone && !files ? computerLinked(userId, this.moment).catch(() => false) : false, phone && !files ? computersAbout(userId, this.moment) : null,
    ]);
    const recipes = names ?? [];
    return {
      make_picture: !!this.ports.pictures?.(), make_media: !!makes && (makes.can("film") || makes.can("edit")),
      ...(recipes.length ? { make_recipe: `Theirs: ${recipes.map((n) => neutral(n)).join("; ")}` } : {}),
      ...(files ? {} : {
        order_options: !!orders, order_area: !!orders?.answer && !!t.area, routine_draft: !!this.routines, join_call: !!this.join && meetOn(), errand: !!this.errands, plan_box: !!this.ports.plan,
        book_keep: !!this.ports.book, book_find: !!this.ports.book, lingo_lesson: !!this.ports.lingo && lingoOn(), lingo_say: !!this.ports.lingo?.say && lingoOn(),
        computer_task: linked && about ? `${WHICH_COMPUTER} ${about.note}` : linked,
      }),
    };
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


