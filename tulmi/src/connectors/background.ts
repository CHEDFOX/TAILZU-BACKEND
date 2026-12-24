/**
 * A CALL MADE WITH NOBODY WATCHING (src/errands, docs/errands.md section 4).
 *
 * A yes to one kind of change is remembered for good (tasks.ts autoOk), which is right while the person is asking and sees the answer.
 * A job that works by itself is held to more:
 *
 *   look     only what reads. A change is refused, one they once said yes to included
 *   change   reads and changes. What reaches somebody else (a send, an invitation, a booking) asks every time, unless the person's own words
 *            named who it is for and they already said yes to that kind. Handed what other people wrote (a page, a mail, another step's
 *            result), an app added by link asks too
 *   remove   as `change`, and it may take things off their own calendar and lists: only when their words asked for that
 *
 * Deleting in an app and paying ask every time, here as everywhere (risk.ts).
 */
import type { Gate, Risk } from "./risk.js";

export type Does = "look" | "change" | "remove";

/** "unclear": no answer came back, so it may have gone through. */
export type Went = "through" | "refused" | "unclear";
export const wentOf = (o: { ok: boolean; code?: string }): Went => (o.ok ? "through" : o.code === "timeout" || o.code === "failed" ? "unclear" : "refused");

export interface Background {
  does: Does;
  /** The person's own words, whole: who they named. Never words a model or another app wrote. */
  said: string;
  /** The run was handed something other people wrote. */
  outside: boolean;
  /**
   * It is well after they asked, or last said yes. Google's apps are reached only for what was just asked, never on a schedule: that is what
   * the privacy policy promises (11.2), so a call to one is refused.
   */
  later: boolean;
  /** How long a card this makes can be answered: a job may ask at night. */
  goodForMs: number;
  /** Awaited just before anything is changed, so an interruption after it is known to be one that may have changed something. */
  begin: () => Promise<void>;
  /** A change that asked for a yes, awaited as soon as its card is there: a job cut off after it knows what it asked. When it throws, the card is put away. */
  asked?: (card: { taskId: string; connector: string; preview: string; risk: Risk }) => Promise<void>;
  /** How each change that began came out, so nobody is told a refused one was done. */
  went: (how: Went) => void;
}

/** Tools an app calls a plain "write" that somebody else sees, or that cost something. */
const OUTWARD = /(?:^|[^a-z])(?:invite(?:e|es|s)?|share|book|bookings?|reserve|orders?|execute|merge|checkout|check_out|subscribe|unsubscribe|cancel|submit|publish|posts?|reply|replies|comments?|run|trigger)(?:$|[^a-z])/;
const words = (tool: string): string => tool.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

export const reachesOthers = (tool: string, risk: Risk): boolean => risk === "send" || (risk === "write" && OUTWARD.test(words(tool)));

/** The arguments that say who something goes to. */
const WHO = /^(?:to|cc|bcc|recipients?|e?mails?|email_?address(?:es)?|attendees?|guests?|invitees?|participants?|channel(?:_?(?:id|name))?|chat(?:_?id)?|users?(?:_?(?:id|name))?|phone(?:_?number)?|assignees?|person|contact)$/i;

function whoIn(v: unknown, under: boolean, out: string[], depth = 0): void {
  if (depth > 4) return;
  if (typeof v === "string" || typeof v === "number") { if (under && String(v).trim()) out.push(String(v).trim()); return; }
  if (Array.isArray(v)) { for (const x of v) whoIn(x, under, out, depth + 1); return; }
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) whoIn(x, under || WHO.test(k), out, depth + 1);
}

/** Whether everybody this call reaches is written in the person's own words. Nobody found in it is not named. */
export function namedByThem(said: string, args: Record<string, unknown>): boolean {
  const who: string[] = [];
  whoIn(args, false, who);
  if (!who.length) return false;
  const has = said.toLowerCase();
  return who.every((w) => {
    const name = w.toLowerCase().replace(/^[#@]/, "");
    if (name.length < 2) return false;
    const at = new RegExp(`(?:^|[^\\p{L}\\p{N}._%+-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_%+-]|\\.[\\p{L}\\p{N}])`, "u");
    return at.test(has);
  });
}

/** What the ordinary rules said, made as careful as nobody watching needs. "refuse": a change in a run that only looks. */
export function gateUnseen(b: Background, usual: Gate, call: { tool: string; risk: Risk; args: Record<string, unknown>; custom: boolean }): Gate | "refuse" {
  if (usual === "block" || call.risk === "read") return usual;
  if (b.does === "look") return "refuse";
  if (usual === "approve") return "approve";
  if (reachesOthers(call.tool, call.risk) && !namedByThem(b.said, call.args)) return "approve";
  return call.custom && b.outside ? "approve" : "run";
}
