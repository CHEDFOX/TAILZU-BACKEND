/**
 * WHAT PINGS THE PERSON, AS THEY SAID ON "WHAT PINGS YOU": the push engine asks verdict() before it claims any push (push/engine.ts setPushGate),
 * and the daily summary is sent from here, at the hour they chose.
 *
 *   needs you    a bot is waiting on their answer or their yes: always sent; in quiet hours without a sound
 *   done         a job finished, stopped or moved: "ping" as before, "quiet" without a sound; in quiet hours not sent (it waits in Activity);
 *                not sent for a bot they turned off
 *   the rest     the engine's own reminders (Keylessbord's streak, the week): not sent in quiet hours, nor with Keylessbord turned off
 *   summary      one note a day at their hour, only when they turned it on and something happened that day
 *   reminders    what they asked to be reminded of (their calendar, a to-do): sent; in quiet hours without a sound; not with Nudj off.
 *                Nudj's own kinds (botsBots/planKinds.ts: plan_event, plan_todo, the day notes...) are told apart there, each
 *                with its group: Nudj's (as the reminders), a person's word (as people), or never a sound (the morning note)
 *   routines     a routine they set up ran, or paused itself: sent (they asked for it at that time); in quiet hours without a sound.
 *                With NOTIFY_REPLY on, a run's answer comes as the bot's own `bot_ask` carrying `data.routineId` instead, and keeps
 *                this rule rather than the bot-chat one below: the reply box never changes which pushes go
 *   bot chat     a bot asked something of its own, or answered a reply typed into a notification: sent; in quiet hours without a
 *                sound; not for a bot they turned off
 *   people       someone in a space gave them a task, planned something for them, messaged them, asked to join or let them in, took
 *                the meeting bot to a meeting (to the space's admin) or sent it to theirs (to a member), set up mail for a business (to
 *                the space's admin) or gave them one of its addresses to answer (to a member): sent; in quiet hours without a sound. A
 *                person's word, not a bot's: no bot being off stops it (a muted chat sends none: botsBots/threads.ts)
 *   mail         the mail bot: a business's message needs their answer, an urgent one has a draft, its AI paused for the day, or someone
 *                waits to join one of its calls: sent; in quiet hours without a sound; not with the mail bot turned off
 *   meet         the meeting bot: the notes are ready, it waits to be let in, or it could not join: sent; in quiet hours without a sound;
 *                not with the meeting bot turned off
 *   cinema       the cinema bot: a storyboard to approve, a film waiting for them, a film ready: sent; in quiet hours without a sound; not
 *                with the cinema bot turned off
 *
 * A person who never opened the screen has the defaults (settings.ts), which are what the pushes did before it: nothing changes for them.
 */
import { theirTz } from "../clock/clock.js";
import type { PushVerdict } from "../push/engine.js";
import { pushEngine } from "../push/index.js";
import { clock, inQuietHours, type YouSettings } from "./settings.js";
import { errandKind } from "../errands/pushKinds.js";
import { planVerdictGroup } from "../botsBots/planKinds.js";
import type { Spending } from "./limits.js";

const NEEDS_YOU = new Set(["approval", "code_needs_you", "code_compute_ask", "code_commit_ask"]);
const DONE = new Set(["code_job_done", "code_job_failed", "code_job_moved", "code_compute_paused", "code_minutes_low"]);
/** The mail bot's (push/defaults.ts), its calls' too (someone at a call's door): a customer is waiting, so they go, quietly in quiet hours;
 *  not with the mail bot off. */
const MAIL = new Set(["mail_needs_you", "mail_urgent", "mail_paused", "room_waiting"]);
/** The meeting bot's (push/defaults.ts): a call is waiting or its notes are ready, so they go, quietly in quiet hours; not with the meeting bot off. */
const MEET = new Set(["meet_ready", "meet_waiting", "meet_failed", "inperson_ready", "inperson_failed"]);
/** The cinema bot's (push/defaults.ts): a storyboard to approve, a film waiting, a film ready; quietly in quiet hours; not with the bot off. */
const CINEMA = new Set(["cinema_board", "cinema_hold", "cinema_ready", "cinema_dub_ready", "cinema_subs_ready", "cinema_edit_ready", "cinema_recipe_ready"]);
/** What they sent from the phone to be done on their computer (src/computer). */
const COMPUTER = new Set(["computer_task_done", "computer_task_failed", "computer_task_needs"]);
/** From people in a space (push/defaults.ts): quiet hours apply, Keylessbord being off does not. */
const PEOPLE = new Set([
  "space_task", "space_plan", "space_message", "space_joined", "space_request", "space_accepted", "space_invited", "space_person", "space_feed", "space_meet", "space_meet_sent",
  "space_mail", "space_mail_handle",
]);

/** The person's minute of the day, in their own time. */
const minuteOf = (now: number, tzOffsetMinutes: number): number => {
  const d = new Date(now + tzOffsetMinutes * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

/**
 * A bot's own words (push/defaults.ts, src/bots/notifyReply.ts): it asked something, or it answered a reply typed into a
 * notification. A person is waiting on it, so quiet hours only take the sound away — but a bot they turned off stays off.
 *
 * ONE EXCEPTION: a routine's answer, which comes as a `bot_ask` carrying the routine's id (routines/service.ts `told`, with
 * NOTIFY_REPLY on). That is a routine, not a bot speaking out of the blue, so it keeps the routines rule below: they asked for it at
 * that time, so a muted bot does not swallow it. Turning the reply box on therefore changes nothing about what "What pings you"
 * sends — only whether it can be answered from the lock screen.
 */
const BOT_CHAT = new Set(["bot_ask", "bot_reply"]);

/**
 * Pure: what to do with one push of `kind` at this minute of the person's day. `bot` is the push's own bot (data.slug), when it has
 * one, and `routine` the routine whose answer it is (data.routineId), when it is one.
 */
export function verdict(s: YouSettings, kind: string, minute: number, bot?: string, routine?: string): PushVerdict {
  const n = s.notify;
  const quiet = inQuietHours(n, minute);
  if (BOT_CHAT.has(kind) && routine) return quiet ? "silent" : "send";
  if (BOT_CHAT.has(kind)) return bot && n.botsOff.includes(bot) ? "drop" : quiet ? "silent" : "send";
  if (NEEDS_YOU.has(kind)) return quiet ? "silent" : "send";
  if (kind === "bots_summary") return !n.summary ? "drop" : quiet ? "silent" : "send";
  if (kind === "plan_reminder") return n.botsOff.includes("plan") ? "drop" : quiet ? "silent" : "send";
  // A call (botsBots/planCall.ts): only with Calls on, Nudj on, and never in quiet hours (then the push goes, without a sound).
  if (kind === "plan_call") return n.calls && !n.botsOff.includes("plan") && !quiet ? "send" : "drop";
  if (kind === "plan_call_missed") return "send";
  // Every kind of Nudj's, from its one list (planKinds.ts), so a new one is never left to the Keylessbord branch below.
  const plan = planVerdictGroup(kind);
  if (plan === "plan") return n.botsOff.includes("plan") ? "drop" : quiet ? "silent" : "send";
  if (plan === "silent") return n.botsOff.includes("plan") ? "drop" : "silent";
  if (plan === "people") return quiet ? "silent" : "send";
  // A person's word that never makes a sound (who took a family ask, the one nudge): sent, whatever Nudj's switch says.
  if (plan === "quiet") return "silent";
  if (PEOPLE.has(kind)) return quiet ? "silent" : "send";
  if (MAIL.has(kind)) return n.botsOff.includes("mail") ? "drop" : quiet ? "silent" : "send";
  if (MEET.has(kind)) return n.botsOff.includes("meet") ? "drop" : quiet ? "silent" : "send";
  if (CINEMA.has(kind)) return n.botsOff.includes("cinema") ? "drop" : quiet ? "silent" : "send";
  if (kind === "routine_done" || kind === "routine_failed") return quiet ? "silent" : "send";
  // What the person asked for and is waiting to hear about: a job's end or question, and a task they sent to their computer.
  if (errandKind(kind) || COMPUTER.has(kind)) return quiet ? "silent" : "send";
  // What a person's own bot did on the Wall: several a day, so it is shown and never makes a sound. Its own switch is on the bot's page.
  if (kind === "wall_did") return "silent";
  if (kind === "ops_alert") return "send";
  if (DONE.has(kind)) {
    if (quiet || n.botsOff.includes("code")) return "drop";
    return n.done === "quiet" ? "silent" : "send";
  }
  // The engine's own reminders are Keylessbord's (streak, refill, the week).
  if (quiet || n.botsOff.includes("keybot")) return "drop";
  return "send";
}

/** The gate the push engine asks, over the stored settings. */
export function pushGate(spending: Spending) {
  return async (p: { userId: string; kind: string; data?: Record<string, string>; tzOffsetMin: number | null; now: number }): Promise<PushVerdict> => {
    const s = await spending.store.getSettings(p.userId);
    const tz = p.tzOffsetMin ?? await theirTz(p.userId);
    // A bot's push says which bot it is (data.slug), so the one the person turned off stays off — unless it is a routine's answer
    // (data.routineId), which they asked for at that time and which went before the reply box existed.
    return verdict(s, p.kind, minuteOf(p.now, tz), p.data?.slug, p.data?.routineId);
  };
}

/** "5 things done, 1 needs you." The day in a line, or null when nothing happened. What the day cost is ours: never in the line. */
export function summaryLine(d: { done: number; needs: number; spentPaise?: number }): string | null {
  const parts: string[] = [];
  if (d.done) parts.push(`${d.done} ${d.done === 1 ? "thing" : "things"} done`);
  if (d.needs) parts.push(`${d.needs} ${d.needs === 1 ? "needs" : "need"} you`);
  return parts.length ? `${parts.join(", ")}.` : null;
}

/**
 * How much a day came to: what was finished in it, and what waits for an answer. Counted where Activities is made (routes/bots/botsYou.ts hands it in), since
 * that is where the push opens: "5 things done" over a list of two would be a line nobody believes again.
 */
export type DayCount = (userId: string, at: { now: number; tz: number }) => Promise<{ done: number; needs: number; /** Something could not be read: nothing counted is not a quiet day. */ part?: true }>;

/** What one person's day was. */
export async function dayOf(userId: string, o: { spending: Spending; count: DayCount; now: number; tz: number }): Promise<{ done: number; needs: number; spentPaise: number; part?: true }> {
  const [day, month] = await Promise.all([o.count(userId, { now: o.now, tz: o.tz }), o.spending.report(userId, o.tz).then((r) => r.report).catch(() => null)]);
  return { ...day, spentPaise: month ? month.byDay[month.today - 1] ?? 0 : 0 };
}

/**
 * Whether today's summary rides in Nudj's evening note instead (botsBots/planEase.ts rides): then it isn't sent on its own. Set by
 * routes/bots/botsBots.ts; unset, every summary goes as before.
 */
let summaryRide: ((userId: string, day: string) => Promise<boolean>) | null = null;
export function setSummaryRide(fn: ((userId: string, day: string) => Promise<boolean>) | null): void { summaryRide = fn; }

const TICK_MS = 5 * 60_000;
/** A summary is sent in the half hour after the chosen minute; the engine's claim makes it once a day. */
const WINDOW_MIN = 30;

/**
 * Whether the hour they chose has just come, and whose day it is; null at any other time. `day` is the day the hour fell on: a summary at
 * 11:45 pm is still that day's when the look at five past midnight sends it, and `at` never runs past that day's end.
 */
export function summaryDue(now: number, tz: number, summaryAt: number): { day: string; at: number } | null {
  const since = (minuteOf(now, tz) - summaryAt + 1440) % 1440;
  if (since >= WINDOW_MIN) return null;
  const day = new Date(now - since * 60_000 + tz * 60_000).toISOString().slice(0, 10);
  return { day, at: Math.min(now, Date.parse(`${day}T00:00:00Z`) - tz * 60_000 + 86_400_000 - 1) };
}

/** Every five minutes: the people whose summary hour has come. Returns the stop. */
export function startSummaries(o: { spending: Spending; count: DayCount; log?: { warn: (o: object, m: string) => void } }): () => void {
  let busy = false;
  /** Whose day was counted, and which: it reads every bot's records, so it is done once in the half hour and not at each tick of it. */
  const counted = new Map<string, string>();
  const tick = async () => {
    const engine = pushEngine();
    if (!engine || busy) return;
    busy = true;
    try {
      const now = o.spending.now();
      for (const p of await o.spending.store.peopleWith("summary", 2000)) {
        const tz = await theirTz(p.userId);
        const due = summaryDue(now, tz, p.settings.notify.summaryAt);
        if (!due) continue;
        const local = due.day;
        // One evening push, not two: Nudj's evening note carries the line tonight.
        if (counted.get(p.userId) === local) continue;
        if (summaryRide && await summaryRide(p.userId, local).catch(() => false)) continue;
        const day = await dayOf(p.userId, { ...o, now: due.at, tz }).catch(() => null);
        if (!day) continue;
        const line = summaryLine(day);
        // Nothing was counted, and something could not be read: the next look asks again.
        if (!line) { if (!day.part) counted.set(p.userId, local); continue; }
        const sent = await engine.notify(p.userId, { kind: "bots_summary", key: local, vars: { time: clock(p.settings.notify.summaryAt), line } }, now).then(() => true, () => false);
        if (sent) counted.set(p.userId, local);
      }
    } catch (err) {
      o.log?.warn({ err: (err as Error)?.message }, "you: summaries");
    } finally { busy = false; }
  };
  const timer = setInterval(() => { void tick(); }, TICK_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
