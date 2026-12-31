/**
 * THE DAY'S READING (docs/portrait.md §3): what a person said and made since the last one, beside the portrait as it stands, read once by the
 * cheap tier (role portrait_read). What comes back is folded in by code (fold.ts), which keeps only what names its evidence.
 *
 * The first days it also goes back through everything they said before (service.ts reads), a hundred messages at a time.
 *
 *   evidenceOf(...)      what it is shown: their messages and the names of what they made, oldest first, numbered. Anything private is left
 *                        out before it is sent, and nobody else's words are ever in it
 *   readingUser(...)     the message, everything of theirs fenced as data
 *   readPortrait(...)    the call: null when no model answered
 */
import { z } from "zod";
import { neutral } from "../bots/prompt.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { askJson, oneLine, type CallFn } from "../code/work/model.js";
import { hourSaid } from "./count.js";
import { readable } from "./guard.js";
import { PARTS, type Part, type PortraitLine } from "./types.js";

/** The parts a reading may write. Where the energy goes and who they talk to are counted, never guessed. */
export const READ_PARTS = ["doing", "saying", "thinking", "drivers"] as const satisfies readonly Part[];

export const PortraitReply = z.object({
  lines: z.array(z.object({ part: z.enum(READ_PARTS), text: z.string(), mark: z.enum(["said", "guess"]), from: z.array(z.number()) }).strict()),
  again: z.array(z.object({ line: z.number(), from: z.array(z.number()) }).strict()),
  wrong: z.array(z.number()),
  tone: z.object({ length: z.enum(["short", "long"]).nullable(), manner: z.enum(["direct", "gentle"]).nullable(), register: z.enum(["casual", "formal"]).nullable() }).strict().nullable(),
}).strict();
export type PortraitReply = z.infer<typeof PortraitReply>;

/** What one reading may cost at most, as the gateway reckons it before the call, and what it may write. */
export const PORTRAIT_READ_PAISE = 200;
export const PORTRAIT_READ_TOKENS = 1600;
/** Fewer new messages than this and it waits for more: a handful says little and would be paid for every day. */
export const READ_MIN = 8;
/** Messages in one reading. */
export const SAID_SHOWN = 100;
/** With the few asks X0 keeps apart from the chats (context/keep.ts TURNS_KEPT). */
const SAID_MOST = SAID_SHOWN + 10;
const SAID_CHARS = 200, MADE_SHOWN = 20, MADE_CHARS = 80;
/** What they named or asked for themselves. A note or a meeting may be somebody else's words. */
const NAMED = new Set(["job", "film", "scene", "picture", "page", "bot"]);

/** One piece of evidence, as it was numbered for the model. `said`: their own words, which a line marked "said" has to rest on. */
export interface Evidence { at: number; said: boolean; line: string }

export function evidenceOf(i: {
  said: ReadonlyArray<{ bot: string; text: string; at: number }>; work: ReadonlyArray<{ kind: string; at: number; title?: string }>;
  after: number; upTo: number; now: number; tz: number; nameOf: (bot: string) => string | null;
}): Evidence[] {
  const fresh = (at: number) => at > i.after && at <= Math.min(i.upTo, i.now);
  const thisYear = new Date(i.now + i.tz * 60_000).getUTCFullYear(); // clock: the same offset
  const when = (at: number) => {
    const d = new Date(at + i.tz * 60_000); // clock: read on their own offset, handed in
    return `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]!}${d.getUTCFullYear() === thisYear ? "" : ` ${d.getUTCFullYear()}`}, ${hourSaid(d.getUTCHours())}`; // clock: the same
  };
  const once = new Set<string>();
  const newest = <T extends { at: number }>(xs: readonly T[], n: number): T[] => [...xs].sort((a, b) => b.at - a.at).slice(0, n);
  // The same thing said again and again (a routine's words, a retry) is one piece of evidence.
  const fit = (t: string): boolean => { const k = t.toLowerCase().trim(); if (once.has(k) || !readable(t)) return false; once.add(k); return true; };
  const said = newest(i.said.filter((s) => fresh(s.at) && fit(s.text)), SAID_MOST)
    .map((s) => ({ at: s.at, said: true, line: `${when(s.at)}, to ${neutral(oneLine(i.nameOf(s.bot) ?? "X0", 40))}: ${neutral(oneLine(s.text, SAID_CHARS))}` }));
  const made = newest(i.work.filter((w) => NAMED.has(w.kind) && !!w.title && fresh(w.at) && fit(w.title)), MADE_SHOWN)
    .map((w) => ({ at: w.at, said: false, line: `${when(w.at)}, made (${w.kind === "job" ? "code" : w.kind}): ${neutral(oneLine(w.title, MADE_CHARS))}` }));
  return [...said, ...made].sort((a, b) => a.at - b.at);
}

export function readingUser(i: { read: readonly PortraitLine[]; standing: readonly PortraitLine[]; evidence: readonly Evidence[] }): string {
  const block = (title: string, lines: string[]) => `${title}:\n<<<\n${lines.length ? lines.join("\n") : "(none)"}\n>>>`;
  const said = (l: PortraitLine) => neutral(oneLine(l.text, 160));
  return [
    block("Portrait lines", i.read.map((l, n) => `${n + 1}. ${l.part}, ${l.mark}: ${said(l)}`)),
    block("Settled lines", [...i.standing].sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part)).map((l) => `${l.part}: ${said(l)}`)),
    block("Evidence", i.evidence.map((e, n) => `${n + 1}. ${e.line}`)),
  ].join("\n");
}

export interface ReadDeps { call?: CallFn; gateway?: GatewayDeps; maxPaise?: number }

export async function readPortrait(userId: string, i: Parameters<typeof readingUser>[0], d: ReadDeps = {}): Promise<PortraitReply | null> {
  const r = await inRequestSpend(() => askJson({
    ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId, budget: { maxPaise: d.maxPaise ?? PORTRAIT_READ_PAISE },
  }, { tier: "cheap", purpose: "portrait.read", role: "portrait_read", user: readingUser(i), schema: PortraitReply, maxTokens: PORTRAIT_READ_TOKENS }));
  return r.ok ? r.value : null;
}
