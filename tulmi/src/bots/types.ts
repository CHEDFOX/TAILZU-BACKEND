/**
 * THE WORDS THE BOTS PLATFORM IS MADE OF: A BOT'S DEFINITION, ITS SKILLS, ITS LIMITS, AND WHAT BECAME OF A MESSAGE. The story is in docs/bots.md.
 *
 * Plain shapes and the numbers the rest of the module (and the role contracts in principles/roles.ts) share. Nothing here reads the
 * environment, a store or a model.
 */
import type { Shown } from "../show/types.js";
import type { TurnDid } from "../botsBots/chat.js";

/** The only colours a bot may have: a natural palette, one for each bot. */
/**
 * THE COLOURS A PERSON MAY GIVE THEIR OWN BOT: the natural palette, one for each bot. This is also the list the
 * picker is sent (`/v1/bots` `palette`), what a draft's colour is checked against, and what `colourFor` chooses
 * from, so adding to it changes all three — which is why `ash` below is NOT in it.
 */
export const PALETTE = ["moss", "clay", "ochre", "sea", "pine", "plum", "sand", "stone"] as const;

/**
 * A NEUTRAL KEPT FOR A BOT TAILZU SHIPS, and not offered to anybody.
 *
 * `stone` is what `botLook` falls back to for a bot with no colour of its own, so a bot that ships must not wear it
 * or it looks like any bot somebody made. `ash` is the neutral for one that needs one (Babbl). It is deliberately
 * outside PALETTE: in it, it would be offered in the picker, it would change which colour `colourFor` hands every
 * future bot a person makes, and somebody's own bot could come out the same colour as one of ours.
 */
export const SHIPPED_ONLY = ["ash", "slate"] as const;

export type Colour = (typeof PALETTE)[number] | (typeof SHIPPED_ONLY)[number];

/** What a bot can do beyond talking. A tool exists only for a skill that is on. */
export const SKILL_NAMES = ["web", "files", "artifacts", "code", "research"] as const;
export type SkillName = (typeof SKILL_NAMES)[number];

export interface BotSkills {
  /** Search the web and read a page. */
  web: boolean;
  /** Read files: the bot's own knowledge, and what the person attaches. */
  files: boolean;
  /** Make a page, a chart or a diagram the person sees beside the chat. */
  artifacts: boolean;
  /** Ask Xode about the person's project. */
  code: boolean;
  /** A researched answer that cites its pages. */
  research: boolean;
  /**
   * Apple Health / Health Connect: the bot's page counts the owner's daily steps and workouts (docs: perms §4).
   *
   * Not a tool and not a skill a model ever sees. ONLY the phone's own switch sets it, through
   * `POST /v1/bots/:slug/health/days { enable: true }`: every other write path forces it false, and an update that tries to
   * turn it on is refused. Turning it off deletes the days in the same request. Default false.
   */
  health: boolean;
  /**
   * Also count my sleep (0094, docs: perms2 §6): how long the person slept each night, on the bot's own page.
   *
   * A SUB-SWITCH OF `health`, and the same lock: only `POST /v1/bots/:slug/health/days { sleep: true }` sets it, because that
   * is the only request that can have asked the person's phone for the sleep type first. Every other write path forces it
   * false, and an update that tries to turn it on is refused. Turning it off nulls the nights in the same request.
   */
  healthSleep: boolean;
  /**
   * WHICH READER THIS BOT'S DAYS COME FROM (0094, docs: perms2 §5.1): "health" (Apple Health / Health Connect) or "motion"
   * (the iPhone's own Motion & Fitness, chosen instead). One bot has one source at a time.
   *
   * The same lock as the two switches: only `POST /v1/bots/:slug/health/days { enable: true, source }` sets it, and every
   * other write path forces "health". The server needs it because the quiet re-read has to ask the phone for the SAME reader
   * the person chose — without it a Motion bot was re-read from Apple Health, and its Motion days were deleted as the other
   * source's — and because the row's words, and whether sleep is offered at all, differ between the two.
   */
  healthSource: "health" | "motion";
  /** Connected apps the bot may use, by connector id. A write still asks the person. */
  connectors: string[];
}

export interface BotBudgets {
  /** The most one request may cost, in paise, all calls together. */
  perRequestPaise: number;
  /** The most the bot may spend for its owner in a day. */
  dailyPaise: number;
}

/** A bot, as one format for Xode, Keylessbord, Nudj, Nomaz and every bot a person makes. */
export interface BotDef {
  /** A uuid for a person's bot; the slug for a built-in. */
  id: string;
  /** Null for a built-in bot. */
  ownerId: string | null;
  slug: string;
  name: string;
  colour: Colour;
  /** One line: what the bot is for. The front door picks a bot by it. */
  purpose: string;
  /** The owner's own rules for their own bot: at most 12, each one short line. They never override Tailzu's principles or the policy. */
  principles: string[];
  skills: BotSkills;
  /** Media ids (files the owner has had read) the bot answers from, a few relevant chunks at a time. */
  knowledge: string[];
  tone: string;
  visibility: "private";
  budgets: BotBudgets;
  /** A made bot's: what it is for and what it is not, written by bots/brief.ts and read by Talk's router (door.ts). */
  brief?: BotBrief;
  /** A made bot's parts: its tables, connections, jobs and the numbers on its screen (bots/blueprint). */
  blueprint?: Blueprint;
}

export interface BotBrief { for: string; not: string }
import type { Blueprint } from "./blueprint/types.js";

/** A bot as it is kept. */
export interface StoredBot extends BotDef {
  /** The owner has turned the public card on (GET /v1/bots/:slug without a session). Off by default. */
  publicCard: boolean;
  createdAt: number;
  updatedAt: number;
}

/** What the owner sees: the definition and whether it is theirs to change. */
export interface BotView extends BotDef {
  builtin: boolean;
  publicCard: boolean;
  createdAt: number | null;
  updatedAt: number | null;
}

// ------------------------------------------------------------------ limits

export const LIMITS = {
  name: 40,
  purpose: 140,
  tone: 80,
  rules: 12,
  rule: 120,
  connectors: 12,
  knowledge: 10,
  slug: { min: 3, max: 40 },
  command: { name: 24, template: 600, perBot: 30 },
  facts: { perBot: 40, fact: 160 },
  summary: 800,
  message: 8_000,
  history: { turns: 16, chars: 2_000 },
} as const;

/** Slugs nobody may take: the built-in bots, Notes (its own tile on Home), and words the routes use. */
export const RESERVED_SLUGS: readonly string[] = [
  "code", "keybot", "plan", "travel", "oracle", "mail", "meet", "cinema", "talk", "notes", "me", "new", "draft", "approve", "export", "any", "admin", "api", "v1", "bots", "bot", "tailzu", "test", "keys", "memory", "commands",
  // Two gaps found while adding `talk`: `lingo` is a built-in and was never listed here, and these are static route
  // segments under the bots area (routes/bots/botsBots.ts) that a slug would be matched before, which is the whole
  // reason this list exists.
  "lingo", "chat", "listing", "rules", "session", "sessions", "share", "store", "trip",
];

// ------------------------------------------------------------------ what a message became

/** An approval the owner is asked for: a change an app would make, waiting for their yes. */
export interface PendingApproval {
  taskId: string;
  connector: string;
  tool: string;
  preview: string;
}

export interface BotAnswer {
  bot: { slug: string; name: string; colour: Colour; builtin: boolean };
  text: string;
  /** What it cost, in paise. */
  paise: number;
  /** Tool names used, in order. */
  tools: string[];
  /** Changes waiting for the owner's yes: the answer never says they are done. */
  approvals: PendingApproval[];
  artifacts: Array<{ id: string; version?: number }>;
  /** Links an app opened for the person to finish in (a hand-off). */
  opens: Array<{ label: string; url: string }>;
  /** Plain words about anything left out, cut short or refused. */
  notes: string[];
  /** Why the front door picked this bot, when it did. */
  pickedBy?: "name" | "rules" | "model" | "chosen";
  /** What the everyday tools found, kept for the answer's page: GET /v1/everyday/finds/:id (src/everyday). */
  finds?: string;
  /** Pictures the bot made as its answer (the make_picture tool), by id and type. */
  images?: Array<{ id: string; type: string }>;
  /** What the make_media tool started, as the mark its turn draws it by (botsBots/makeAsk.ts MAKE_REF). */
  make?: string;
  /** What is drawn under the words (src/show): a choice, a callout, the steps, a table, a chart... Absent when nothing would help. */
  show?: Shown;
  /** A bot made from Talk (bots/blueprint/maker.ts): questions to tap, or the bot made. Drawn as a card under the words. */
  made?: MadeCard;
  /** An order card the bot opened under its answer (sites/history/orderTool.ts): what the turn keeps of it, drawn as a typed order's is. */
  order?: Pick<TurnDid, "order" | "orderWait" | "research" | "orderAsk">;
  /** Something to do on a schedule, got ready to save (src/routines): the draft's sealed token. Nothing is kept until they save its card. */
  routine?: { token: string };
  /** A job of several parts it took on (src/errands): begun once the turn that says so is kept. */
  errand?: string;
  /** A job for their computer that waits to hear which one (src/computer): the task's id. Drawn as a button for each. */
  computer?: string;
  ms: number;
}

/** What making a bot from Talk left: the questions' token and words, or the bot made. */
export type MadeCard = { kind: "questions"; token: string; asks: string[] } | { kind: "made"; slug: string; name: string; said: string[] };

export type BotEvent =
  | { t: "status"; stage: string }
  | { t: "text"; text: string }
  | { t: "result"; result: BotAnswer }
  | { t: "error"; code: string; message: string };

/** A refusal or a failure with a sentence a person can read. */
export class BotError extends Error {
  constructor(readonly code: string, message: string, readonly status: number = 400, readonly detail?: Record<string, unknown>) {
    super(message);
    this.name = "BotError";
  }
}

export const isBotError = (e: unknown): e is BotError => e instanceof BotError;
