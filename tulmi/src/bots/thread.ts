/**
 * THE WHOLE TALK, IN THE LEAST ROOM THAT STILL COVERS IT (docs/talk-door.md section 6d).
 *
 *   outlineOf(exchanges)                 one short numbered line for each exchange, oldest first
 *   earlierOf(model, lines, message)     what the bot is shown of them: all of it when it is small, else read in layers
 *
 * The last RECENT_EXCHANGES go to the bot as they were said (routes/bots/botsTalk.ts exchanges). Everything before them used to go
 * nowhere, so in a long talk "the hotel we picked on Monday" had no hotel. Sending the whole talk would be dear and
 * would bury the question, so it is covered in two steps:
 *
 * 1. THE OUTLINE, for nothing. Each earlier exchange is one line: what they said, who answered, how the answer began.
 *    A talk whose outline fits the room is handed over as it is, and no model is asked.
 * 2. READ IN LAYERS, when the outline is heavy. It is cut into layers of a few dozen lines, and the tiny tier reads
 *    each layer once, beside the new message, all layers at the same time. For each it gives back one line saying
 *    what that stretch was about, and the numbers of the lines the new message needs. The bot is then shown every
 *    layer's one line (so the whole talk is still covered) and the needed lines word for word (so the detail is
 *    there where it matters). A layer that could not be read is left out, except the newest, which is kept as it is.
 *
 * The small model only CHOOSES and SUMMARISES; the lines the bot reads are the ones the talk really held.
 *
 * Pure but for the calls it is handed.
 */
import { z } from "zod";
import { askJson, forModel, oneLine, type ModelCtx } from "../code/work/model.js";

/** How many exchanges the door and the bot are told as they were said, in Talk; the ones before them go as an outline. */
export const RECENT_EXCHANGES = 8;
/** The room the earlier talk may take in the bot's prompt, in characters. */
export const EARLIER_CHARS = 2_400;
/** The most lines an outline carries: the newest ones. */
export const OUTLINE_MAX = 120;
/** How many lines one layer holds. */
export const LAYER_LINES = 30;
/**
 * The most ONE layer's reading may cost, in paise. It is a ceiling for the check made before the call, which is worked
 * out from the tier's price estimate (code/brain/tiers.ts) and comes to about 30 paise a layer; what a layer really
 * costs on the tiny tier is a small fraction of one paisa.
 */
export const THREAD_CAP_PAISE = 40;
const SAID_CHARS = 90;
const ANSWER_CHARS = 150;
const LINE_CHARS = 280;
const KEEP_PER_LAYER = 5;

export const ThreadReadReply = z.object({
  gist: z.string().max(400),
  keep: z.array(z.number().int().min(1).max(100_000)).max(12),
});
export type ThreadReadReply = z.infer<typeof ThreadReadReply>;

/** One line for each exchange: "n. what they said -> who: how the answer began". Numbered from the first one given. */
export function outlineOf(exchanges: ReadonlyArray<{ said: string; by?: string; answer?: string }>): string[] {
  const lines = exchanges.map((t, i) => {
    const said = oneLine(forModel(t.said), SAID_CHARS);
    const answer = t.answer ? oneLine(forModel(t.answer), ANSWER_CHARS) : "";
    return `${i + 1}. ${said}${t.by ? ` -> ${t.by}${answer ? `: ${answer}` : ""}` : answer ? ` -> ${answer}` : ""}`;
  });
  return lines.slice(-OUTLINE_MAX);
}

/**
 * The outline of a chat's turns BEFORE its last `shown` turns, which the bot is given whole: each of the person's
 * messages with the answer under it. Any chat with a bot is covered this way (botsBots/chat.ts), not only Talk.
 */
export function outlineOfTurns(turns: ReadonlyArray<{ role: "me" | "bot"; text: string; by?: { slug: string } }>, shown: number): string[] {
  const older = shown > 0 ? turns.slice(0, -shown) : turns;
  const pairs: Array<{ said: string; by?: string; answer?: string }> = [];
  older.forEach((me, i) => {
    if (me.role !== "me" || !me.text.trim()) return;
    const next = older[i + 1];
    const bot = next?.role === "bot" ? next : undefined;
    pairs.push({ said: me.text, ...(bot?.by?.slug ? { by: bot.by.slug } : {}), ...(bot?.text.trim() ? { answer: bot.text } : {}) });
  });
  return outlineOf(pairs);
}

/** What the small model is sent for one layer: the new message, then the layer's lines, each fenced as data. */
export function threadReadUser(message: string, layer: readonly string[]): string {
  return `New message:\n<<<\n${oneLine(forModel(message), 400)}\n>>>\nEarlier in this talk:\n<<<\n${layer.join("\n")}\n>>>`;
}

const numberOf = (line: string): number => Number(/^(\d+)\./.exec(line)?.[1] ?? NaN);
const clean = (lines: readonly string[]): string[] => lines.map((l) => oneLine(l, LINE_CHARS)).filter((l) => Number.isFinite(numberOf(l))).slice(-OUTLINE_MAX);

/** The newest lines that fit the room, oldest first. */
function tail(lines: readonly string[], room: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    used += lines[i]!.length + 1;
    if (used > room) break;
    out.unshift(lines[i]!);
  }
  return out;
}

export interface Earlier {
  /** What goes in the bot's prompt, or "" when there is nothing earlier. */
  text: string;
  paise: number;
  /** How many layers a model read: 0 when the outline went as it was. */
  layers: number;
}

export async function earlierOf(model: ModelCtx | null, given: readonly string[], message: string): Promise<Earlier> {
  const lines = clean(given);
  if (!lines.length) return { text: "", paise: 0, layers: 0 };
  if (lines.join("\n").length <= EARLIER_CHARS) return { text: lines.join("\n"), paise: 0, layers: 0 };
  const newest = (): Earlier => ({ text: tail(lines, EARLIER_CHARS).join("\n"), paise: 0, layers: 0 });
  if (!model || model.signal?.aborted) return newest();

  const layers: string[][] = [];
  for (let i = 0; i < lines.length; i += LAYER_LINES) layers.push(lines.slice(i, i + LAYER_LINES));
  const each = Math.max(1, Math.min(THREAD_CAP_PAISE, typeof model.budget === "object" ? model.budget.maxPaise : THREAD_CAP_PAISE));
  const read = await Promise.all(layers.map((layer) => askJson({ ...model, budget: { maxPaise: each } }, {
    tier: "tiny", purpose: "bot.thread", role: "thread_read", user: threadReadUser(message, layer), schema: ThreadReadReply, maxTokens: 200, timeoutMs: 6_000,
  }).catch(() => ({ ok: false as const, reason: "down" as const }))));
  if (!read.some((r) => r.ok)) return newest();

  let paise = 0;
  const parts: string[] = [];
  layers.forEach((layer, i) => {
    const r = read[i]!;
    const last = i === layers.length - 1;
    if (!r.ok) {
      if (last) parts.push(...tail(layer, Math.floor(EARLIER_CHARS / 3)));
      return;
    }
    paise += r.paise;
    const gist = oneLine(forModel(r.value.gist), 240);
    if (gist) parts.push(`${numberOf(layer[0]!)}-${numberOf(layer[layer.length - 1]!)}: ${gist}`);
    const wanted = new Set(r.value.keep);
    parts.push(...layer.filter((l) => wanted.has(numberOf(l))).slice(0, KEEP_PER_LAYER));
  });
  // Too much kept for the room: the newest of it stays, since a follow-up is most often about what was said last.
  return { text: tail(parts, EARLIER_CHARS).join("\n"), paise, layers: read.filter((r) => r.ok).length };
}
