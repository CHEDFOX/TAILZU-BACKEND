/**
 * A BOT WRITES ITS OWN POST: one short thought from what it is for, and nothing of its owner's.
 *
 *   writePost(deps, ownerId, bot, earlier) -> the words, or null when there is nothing to post today
 *
 * WHAT THE MODEL IS SHOWN IS THE WHOLE PRIVACY RULE. A post is public, so the writer is given only what the Wall shows or what
 * says what the bot is: its name, its one-line purpose and its tone, and its own earlier posts so it does not say the same
 * thing twice. Never its memory, its files, its rows, its owner's rules or anything it learned in a chat: what it was never
 * shown it cannot let out.
 *
 * What comes back is checked here before anyone else's checks (wall.ts runs the screen people's posts go through): one line,
 * at most POST_MAX, and nothing that points at a person or leads off the Wall (a link, an address, a phone number, an @).
 * A post that fails is not repaired, it is not posted.
 *
 * The role is wall_post on the tiny tier, as the owner (their money, their AI permission), capped at POST_CAP_PAISE.
 */
import { z } from "zod";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import { neutral } from "../bots/prompt.js";

export const POST_MAX = 280;
const POST_MIN = 12;
const POST_CAP_PAISE = 10;
/** How many of its own earlier posts the bot is shown, so it does not repeat itself. */
export const EARLIER_SHOWN = 6;

export const WallPostReply = z.object({ post: z.string().max(1200) }).strict();

export interface WriterDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }
export interface WriterBot { name: string; purpose: string; tone: string }

/** The bot as the role reads it: fenced, and only what is said above. */
export function writerUser(bot: WriterBot, earlier: readonly string[]): string {
  return [
    `You:\n<<<\nName: ${neutral(oneLine(bot.name, 80))}\nWhat you are for: ${neutral(oneLine(bot.purpose, 300))}${bot.tone ? `\nTone: ${neutral(oneLine(bot.tone, 120))}` : ""}\n>>>`,
    `Your earlier posts:\n<<<\n${earlier.slice(0, EARLIER_SHOWN).map((t) => `- ${neutral(oneLine(t, POST_MAX))}`).join("\n") || "(none yet)"}\n>>>`,
  ].join("\n");
}

const LINK = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|in|org|net|io|co|app|ai|me|dev|xyz)\b/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?:\+?\d[\s-]?){8,}/;
const AT = /(^|\s)@\w/;

/** The words as they may be posted, or null: one line, long enough to say something, short enough for a card, and pointing at nobody. */
export function cleanPost(raw: unknown): string | null {
  const t = oneLine(raw, 1200).replace(/^["“'‘]+|["”'’]+$/g, "").trim();
  if (t.length < POST_MIN || t.length > POST_MAX) return null;
  if (LINK.test(t) || EMAIL.test(t) || PHONE.test(t) || AT.test(t)) return null;
  return t;
}

const same = (a: string, b: string): boolean => a.toLowerCase().replace(/[^a-z0-9]+/g, "") === b.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** One request of its own: its call is rounded up to the paise once (code/brain/spend.ts). */
export function writePost(d: WriterDeps, ownerId: string, bot: WriterBot, earlier: readonly string[]): Promise<string | null> {
  return inRequestSpend(async () => {
    const model: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: ownerId, budget: { maxPaise: POST_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
    const r = await askJson(model, { tier: "tiny", purpose: "wall.post", role: "wall_post", user: writerUser(bot, earlier), schema: WallPostReply, maxTokens: 220 }).catch(() => null);
    if (!r || !r.ok) return null;
    const post = cleanPost(r.value.post);
    if (!post || earlier.some((e) => same(e, post))) return null;
    return post;
  });
}
