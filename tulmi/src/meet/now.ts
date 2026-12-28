/**
 * THE CALL SOMEBODY IS IN NOW, AND THE MEETING BOT SENT INTO IT.
 *
 *   meetingNow(events, userId, now)   the meeting running now on their calendar, or null: none, no calendar, or it needs signing in again
 *   joinCall(d)                       what Talk's join_call tool does (bots/talkTools.ts): in by the link given, else by the calendar
 *
 * NEVER A GUESS. A bot sent into the wrong call would sit there and take notes of it, so with no link and nothing running the link is asked for.
 */
import type { EventSource } from "./calendar.js";
import { nowMeeting } from "./calendar.js";
import { meetService } from "./service.js";

export async function meetingNow(events: EventSource | undefined, userId: string, now: number): Promise<{ url: string; title?: string } | null> {
  if (!events) return null;
  // A calendar that is not connected, or needs signing in again, is "I cannot see which" and not an error of theirs.
  const e = await nowMeeting(events, userId, now).catch(() => null);
  return e?.url ? { url: e.url, ...(e.title ? { title: e.title } : {}) } : null;
}

/** `id`: it is going in. `which`: no link, and none to be found. `refused`: a sentence for the person (a consent, a plan's limit). */
export type Joined = { id: string } | { which: true } | { refused: string };

export const joinCall = (d: { events?: EventSource; now?: () => number } = {}) => async (userId: string, url?: string): Promise<Joined> => {
  const s = meetService();
  if (!s) return { refused: "The meeting bot isn't switched on here." };
  const m = url ? { url } : await meetingNow(d.events, userId, (d.now ?? Date.now)());
  if (!m) return { which: true };
  try { return { id: (await s.join(userId, m)).id }; } catch (err) {
    const e = err as { status?: unknown; message?: unknown } | null;
    if (typeof e?.status === "number" && e.status < 500 && typeof e.message === "string" && e.message) return { refused: e.message };
    throw err;
  }
};
