/**
 * THE WATCH CHECK'S TWO MODEL CALLS, both as the person and capped:
 *
 *   describe(ctx, pictures, words)   the vision tier says what each 3-second stretch shows, one sentence each (role watch_describe).
 *                                    Ten pictures a call at most, the calls one after another; a stretch it could not say is "".
 *   advise(ctx, user, duration)      the cheap tier writes two sentences and up to four changes (role watch_advice); null if it cannot
 *
 * The sentences are what the media worker's brain model reads (the attention curve), so they are kept plain: one line, cut.
 */
import { z } from "zod";
import { askJson, oneLine, type ModelCtx } from "../../code/work/model.js";
import { cleanAdvice, type Advice } from "./read.js";

export const BATCH = 10;
export const DESCRIBE_CAP_PAISE = 40;
export const ADVISE_CAP_PAISE = 15;

export const WatchDescribeReply = z.object({ lines: z.array(z.string().max(600)).max(BATCH + 2) }).strict();
export const WatchAdviceReply = z.object({
  summary: z.string().max(1000),
  tips: z.array(z.object({ at: z.number().nullable().optional(), tip: z.string().max(600) })).max(8),
}).strict();

export async function describe(ctx: ModelCtx, pictures: readonly string[], words: string): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < pictures.length; i += BATCH) {
    const part = pictures.slice(i, i + BATCH);
    const user = [
      `${part.length} pictures, from ${i * 3}s to ${(i + part.length) * 3}s of the video.`,
      words.trim() ? `The video's title and caption:\n<data>\n${oneLine(words, 400).replace(/<\/?data>/gi, "")}\n</data>` : "",
    ].filter(Boolean).join("\n");
    const r = await askJson({ ...ctx, budget: { maxPaise: DESCRIBE_CAP_PAISE } }, {
      tier: "vision", purpose: "cinema.watch.describe", role: "watch_describe", user, pictures: part, schema: WatchDescribeReply, maxTokens: 60 * part.length + 40,
    }).catch(() => null);
    const lines = r?.ok ? r.value.lines : [];
    for (let k = 0; k < part.length; k++) out.push(oneLine(lines[k], 240));
  }
  return out;
}

export async function advise(ctx: ModelCtx, user: string, duration: number): Promise<Advice | null> {
  const r = await askJson({ ...ctx, budget: { maxPaise: ADVISE_CAP_PAISE } }, {
    tier: "cheap", purpose: "cinema.watch.advise", role: "watch_advice", user, schema: WatchAdviceReply, maxTokens: 420,
  }).catch(() => null);
  return r?.ok ? cleanAdvice(r.value, duration) : null;
}
