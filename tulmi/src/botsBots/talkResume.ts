/**
 * GIVEN WHAT IT NEEDED: TALK PICKS UP WHAT IT WAS ASKED (docs/talk-door.md 6f and 6g).
 *
 * An ask in Talk that needed something first — GitHub connected for a change to their code, their birth details for Chamen,
 * someone else's for a reading about them, a mail address, an app connected — is answered with what is missing and the button
 * to give it, and that answer's turn is marked (`did.need`, routes/bots/botsTalk.ts; botsBots/needs.ts). When it is given (the
 * route that saves it calls needMet, or GitHub's own page sends them back: routes/code/code.ts), the ask is run again here, as
 * theirs: of Xode through the same front door for their code, of the bot that answered for anything else. Its answer goes into
 * Talk's thread as that bot's turn, pushed, and the open screen reloads. Nothing has to be said twice.
 *
 * Only while the marked answer is still the newest turn, and within a day: anything said after it means they moved on. Once
 * picked up, the new turn is the newest, so it is never picked up twice; and one at a time per person.
 */
import { botTopic } from "../live/topics.js";
import type { Front, FrontCtx, Plan } from "../front/index.js";
import { tapsOf } from "../front/taps.js";
import { botLook } from "../experience/bots/palette.js";
import { countedBy } from "../usage/cost.js";
import type { BotChat, TurnBy, TurnDid } from "./chat.js";
import { needFromKey, needIn, needKey, needMatches, needOf, type Need, type NeedKind } from "./needs.js";

/** Talk's thread (routes/bots/botsTalk.ts TALK_SLUG). */
const TALK = "talk";
/** Xode's slug: its asks go through the front door. */
const XODE = "code";
/** How long an ask waits for what it needed. */
export const RESUME_WITHIN_MS = 24 * 60 * 60_000;
/** The first words of the answer picked up: where it came from. */
export const RESUMED_LINE = "GitHub's connected. Picking up where we left off.";
const RESUMED: Record<NeedKind, string> = {
  github: RESUMED_LINE,
  birth: "Got your birth details. Here's what you asked.",
  birth_person: "Got their birth details. Here's what you asked.",
  mail_setup: "Mail's set up. Picking up where we left off.",
  app: "It's connected. Picking up where we left off.",
  site: "You're signed in. Picking up where we left off.",
};
export const resumedLine = (kind: NeedKind): string => RESUMED[kind];
/** Whose need each is, for a turn kept without who answered: Chamen's charts, the mail bot's business, Talk's own apps. */
const OWNER: Record<NeedKind, string> = { github: XODE, birth: "oracle", birth_person: "oracle", mail_setup: "mail", app: TALK, site: TALK };

/** What a bot answered, as much of it as Talk keeps (bots/types.ts BotAnswer). */
export interface BotReply {
  text: string;
  bot: { slug: string; name: string };
  opens?: Array<{ label: string; url: string }>;
  show?: unknown;
  /** The card it opened under its words (bots/types.ts BotAnswer): an order, or something to do on a schedule. */
  order?: Pick<TurnDid, "order" | "orderWait" | "research" | "orderAsk">;
  routine?: { token: string };
  paise: number;
}

export interface TalkResumeDeps {
  front?: Pick<Front, "ask" | "forget"> | null;
  /** Ask a bot of theirs, by slug, as Talk would (bots/service.ts Bots.ask, drawn, every app). */
  askBot?(userId: string, slug: string, said: string): Promise<BotReply>;
  chat: Pick<BotChat, "recent" | "note">;
  /** An ask to order or buy, planned from the sites they are signed in to (routes/bots/botsTalk.ts TalkOrders), or null when it is none. */
  order?(userId: string, said: string): Promise<{ text: string; did: TurnDid } | null>;
  /** The person's plan, as an ask of theirs is told it (http/guarded.ts planOf). */
  plan(userId: string): Promise<Plan>;
  /** What it cost, on their meters, as an ask of theirs is (the day's front-door allowance, usage). */
  used?(userId: string, paise: number): void;
  publish(userId: string, topics: string[]): void;
  now?: () => number;
  log?: { warn(o: object, msg: string): void };
}

export interface TalkResume {
  /** An ask in Talk is waiting for this (any need, when none is named): what the page that gives it says when it is done. */
  pending(userId: string, given?: Need): Promise<boolean>;
  /** It was given: pick up the ask waiting for it. True when one was. Never throws. */
  met(userId: string, given: Need): Promise<boolean>;
  /** GitHub is connected now (met, for GitHub). */
  connected(userId: string): Promise<boolean>;
}

interface Waiting { said: string; need: Need; by: TurnBy | null }
interface Picked { text: string; by: TurnBy; did: TurnDid; opens?: Array<{ label: string; url: string }>; show?: unknown; paise: number }

export function talkResume(d: TalkResumeDeps): TalkResume {
  const now = d.now ?? Date.now;
  const running = new Set<string>();

  /** The ask waiting for what was given, or null. */
  const waiting = async (userId: string, given?: Need): Promise<Waiting | null> => {
    const turns = await d.chat.recent(userId, TALK, 6);
    const last = turns[turns.length - 1];
    if (!last || last.role !== "bot" || now() - last.at > RESUME_WITHIN_MS) return null;
    // Several can be offered at once (sites), and any one of them is what it waited for.
    const kept = [needFromKey(last.did?.need), ...last.opens.map((o) => needOf(o.url))].filter((n): n is Need => !!n);
    const need = last.did?.need ? (given ? kept.find((n) => needMatches(n, given)) : kept[0]) : undefined;
    if (!need) return null;
    const asked = [...turns].reverse().find((t) => t.role === "me" && t.at <= last.at);
    const said = asked?.text.trim();
    return said ? { said, need, by: last.by ?? null } : null;
  };

  /** Xode, through the front door, as before: the job started, or "which project?". */
  const viaFront = async (userId: string, said: string): Promise<Picked> => {
    if (!d.front) throw new Error("front door off");
    // What was kept about their projects said "no GitHub": read them afresh, the repos just given included.
    d.front.forget(userId);
    const ctx: FrontCtx = {
      userId, plan: await d.plan(userId), device: "phone", mode: "text", visuals: "auto", recent: [], attachments: [], xode: true,
    };
    const front = d.front;
    const r = await countedBy(userId, "tailzu", (x) => x.result.paise ?? 0, () => front.ask(said, ctx));
    const left = tapsOf(r.decision, r.result, true);
    const job = typeof r.result.job?.id === "string" ? r.result.job.id : "";
    return {
      text: left.result.text?.trim() ?? "", by: { slug: XODE, name: "Xode", color: botLook(XODE).color }, did: job ? { job } : {},
      ...(left.answer?.opens?.length ? { opens: left.answer.opens } : {}), ...(left.answer?.show ? { show: left.answer.show } : {}),
      paise: r.result.paise ?? 0,
    };
  };

  /** Any other bot: asked again by its slug, as Talk asks it. */
  const viaBot = async (userId: string, slug: string, said: string): Promise<Picked> => {
    if (!d.askBot) throw new Error("bots off");
    const a = await d.askBot(userId, slug, said);
    return {
      text: a.text.trim(), by: { slug: a.bot.slug, name: a.bot.name, color: botLook(a.bot.slug).color },
      did: { ...(a.order ?? {}), ...(a.routine ? { routine: a.routine.token } : {}) },
      ...(a.opens?.length ? { opens: a.opens } : {}), ...(a.show ? { show: a.show } : {}), paise: a.paise,
    };
  };

  const met = async (userId: string, given: Need): Promise<boolean> => {
    if (running.has(userId)) return false;
    running.add(userId);
    let w: Waiting | null = null;
    try {
      w = await waiting(userId, given);
      if (!w) return false;
      // The bot that answered; one kept without who it was goes to the bot the need is for.
      const slug = w.need.kind === "github" ? XODE : w.by?.slug || OWNER[w.need.kind];
      // Signed in to a site now: an order or something to buy gets its card, as it would have had they been signed in from the start.
      const card = w.need.kind === "site" ? await d.order?.(userId, w.said).catch(() => null) ?? null : null;
      const r: Picked = card ? { ...card, by: { slug: TALK, name: "Talk", color: botLook(TALK).color }, paise: 0 }
        : slug === XODE ? await viaFront(userId, w.said) : await viaBot(userId, slug, w.said);
      // A bot asked by its slug is on their month already (you/limits.ts wrapBots); only the front door's answer is not.
      if (slug === XODE) d.used?.(userId, r.paise);
      // Still short of something (another need, or the same one again): marked again, so giving that picks it up too.
      const again = needIn(r.opens);
      const did: TurnDid = { ...r.did, ...(again ? { need: needKey(again) } : {}) };
      const text = [resumedLine(w.need.kind), r.text].filter(Boolean).join("\n\n");
      await d.chat.note(userId, TALK, text, {
        extra: {
          by: r.by,
          ...(Object.keys(did).length ? { did } : {}),
          ...(r.show ? { show: r.show as never } : {}),
          ...(r.opens?.length ? { opens: r.opens } : {}),
          paise: r.paise,
        },
      });
      d.publish(userId, [botTopic(TALK), "home"]);
      return true;
    } catch (err) {
      d.log?.warn({ err: (err as Error)?.name, code: (err as { code?: string })?.code, need: given.kind }, "talk: could not pick up the ask");
      // Said in the thread, so they are not left waiting for an answer that never comes.
      if (w) {
        const lead = resumedLine(w.need.kind).split(".")[0];
        await d.chat.note(userId, TALK, `${lead}, but I couldn't pick that up just now. Say it again and I'll get on it.`).catch(() => undefined);
        d.publish(userId, [botTopic(TALK)]);
      }
      return false;
    } finally {
      running.delete(userId);
    }
  };

  return {
    async pending(userId, given) {
      return (await waiting(userId, given).catch(() => null)) !== null;
    },
    met,
    connected: (userId) => met(userId, { kind: "github" }),
  };
}
