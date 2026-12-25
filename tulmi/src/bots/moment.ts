/**
 * WHAT IS TRUE FOR THEM RIGHT NOW, IN A FEW LINES, FOR A BOT ANSWERING THEM (docs/bots.md).
 *
 *   momentOf(userId, { now, tz, device, mode }, deps) -> lines      which device they are on, their next event, a few open to-dos
 *   clockOf(userId, deps)                             -> number     their offset as their apps last said it, for an ask sent without one
 *   computerLinked(userId, deps)                      -> boolean    Blip runs on a computer of theirs, so a job can be sent there
 *
 * The bot was told the date and nothing else, so "should I go for a run now?" or "am I free later?" was answered as if to a stranger
 * unless it thought of opening the calendar. The time itself is prompt.ts todayLine's; this is what goes with it.
 *
 * It is a help and never a gate: only what the server already holds is read (X0's own calendar and to-dos), nothing is sent anywhere,
 * it waits a fraction of a second at most, and anything that fails or is slow is left out. The person's switch over what bots may use
 * about them ("personalise") turns the events and the to-dos off; the device is only how they are asking, and stays. What it holds
 * is data: prompt.ts makes it one line each and fences it.
 */
import { calendar, type Calendar } from "../calendar/index.js";
import { clockAt, dayName, dayOf, shiftDay } from "../calendar/words.js";
import { relay } from "../agent/relay.js";
import { computerTaskStore } from "../computer/tasks.js";
import type { Device, Mode } from "../front/types.js";
import { withTimeout } from "../guard/timing.js";
import { botsMayUse, type SharedDeps } from "./shared.js";

/** The most an answer waits for it. The memory and the files are read at the same time, so it is rarely waited for at all. */
export const MOMENT_WAIT_MS = 400;
const TODOS_SHOWN = 3;

export interface MomentDeps {
  /** X0's own calendar; the process's when not given. */
  calendar?: Pick<Calendar, "list" | "openTasks" | "tzOf">;
  /** Whether a computer of theirs has Blip on it. */
  linked?: (userId: string) => Promise<boolean>;
  shared?: Pick<SharedDeps, "on">;
  waitMs?: number;
}

const ON: Readonly<Record<Device, string>> = { phone: "their phone", desktop: "their computer", web: "a browser" };

export async function momentOf(userId: string, at: { now: number; tz?: number; device?: Device; mode?: Mode; /** Only how they are asking: for a bot they made, which gets their days only through the apps it was given. */ deviceOnly?: boolean }, d: MomentDeps = {}): Promise<string[]> {
  const lines = at.device ? [`They are asking ${at.mode === "voice" ? "aloud " : ""}on ${ON[at.device]}.`] : [];
  if (at.deviceOnly) return lines;
  const days = async (): Promise<string[]> => {
    if (!(await botsMayUse(userId, d.shared))) return [];
    const cal = d.calendar ?? calendar();
    // The offset is given on only when the device said it: the calendar keeps the last one it is told as theirs (or it is the calendar's own: clockOf).
    const tz = at.tz ?? await cal.tzOf(userId);
    const today = dayOf(at.now, tz);
    const [listed, open] = await Promise.all([
      cal.list(userId, { from: today, to: shiftDay(today, 1), ...(at.tz !== undefined ? { tz: at.tz } : {}) }),
      cal.openTasks(userId),
    ]);
    const out: string[] = [];
    const next = listed.events.filter((e) => !e.allDay && e.end > at.now).sort((a, b) => a.start - b.start)[0];
    if (next) {
      out.push(next.start <= at.now
        ? `Now, until ${clockAt(next.end, tz)}: ${next.title}`
        : `Next event: ${dayName(next.day, today).toLowerCase()} ${clockAt(next.start, tz)}, ${next.title}${next.where ? ` (${next.where})` : ""}`);
    }
    const allDay = listed.events.find((e) => e.allDay && e.day === today);
    if (allDay) out.push(`All day today: ${allDay.title}`);
    // Overdue and due today first (openTasks' order), then the ones with no day; never one due later, which is not about now.
    const due = open.filter((t) => !t.due || t.due <= today);
    if (due.length) {
      const some = due.slice(0, TODOS_SHOWN).map((t) => `${t.title}${t.due && t.due < today ? " (overdue)" : t.due ? " (today)" : ""}`);
      out.push(`Open to-dos: ${some.join("; ")}${due.length > TODOS_SHOWN ? `; and ${due.length - TODOS_SHOWN} more` : ""}`);
    }
    return out;
  };
  try { lines.push(...await withTimeout(days(), d.waitMs ?? MOMENT_WAIT_MS, { what: "moment" })); } catch { /* left out: the answer never waits on it, or fails for it */ }
  return lines;
}

/**
 * Their offset from UTC as their apps last told the calendar, for an ask that came without one (the computer's one key), so the day
 * the bot is told and the times beside it are on one clock. Undefined when it is India's or was never told: the calendar gives 330
 * for both, and India's is what is assumed everywhere. Null when it could not be read in time: no local time is then to be said.
 */
export async function clockOf(userId: string, d: MomentDeps = {}): Promise<number | undefined | null> {
  try {
    const tz = await withTimeout(Promise.resolve((d.calendar ?? calendar()).tzOf(userId)), d.waitMs ?? MOMENT_WAIT_MS, { what: "clock" });
    return tz === 330 ? undefined : tz;
  } catch { return null; }
}

/** A computer of theirs with Blip on it: heard from lately, or one that has done a job sent from the phone before. */
export async function computerLinked(userId: string, d: MomentDeps = {}): Promise<boolean> {
  const look = async (): Promise<boolean> => {
    if (d.linked) return d.linked(userId);
    const r = relay();
    if (r.has(userId, "tasks") || r.has(userId, "relay")) return true;
    return (await computerTaskStore().recent(userId, 10)).some((t) => t.startedAt !== null);
  };
  try { return await withTimeout(look(), d.waitMs ?? MOMENT_WAIT_MS, { what: "computer" }); } catch { return false; }
}
