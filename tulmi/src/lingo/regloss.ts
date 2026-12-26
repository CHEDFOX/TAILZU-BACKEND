/**
 * THE SAME COURSE, TAUGHT IN ANOTHER LANGUAGE: every meaning they already have, written again.
 *
 *   regloss(bank, ctx, { target, was, from, items }) -> Map<item, meaning> | null
 *
 * A word is kept with its meaning in the language the course is taught in. Changing that language only on the course left every word
 * they had met asked in the old one. So the meanings are written again first and the course changes after: all of them, or null and
 * nothing is changed. The words and what the scheduler knows of them are not touched.
 *
 * What a unit already says for the new pair is taken as it is, for nothing (lessons.ts); the rest is asked for in batches side by side.
 */
import { z } from "zod";
import { neutral } from "../bots/prompt.js";
import { askJson, type ModelCtx } from "../code/work/model.js";
import { languageOf } from "./languages.js";
import type { LessonBank } from "./lessons.js";
import { keyOf } from "./store.js";
import type { LingoItem } from "./types.js";

export const GlossDraft = z.object({ items: z.array(z.object({ n: z.number().int(), meaning: z.string().max(300) })).max(100) });
export type GlossDraft = z.infer<typeof GlossDraft>;

const BATCH = 50;
/** Batches asked for at once: a few hundred words is one round. */
const TOGETHER = 6;

export interface ReglossOpts { target: string; was: string; from: string; items: readonly Pick<LingoItem, "item" | "gloss" | "unit">[] }
type Row = ReglossOpts["items"][number];

export function glossBrief(o: Omit<ReglossOpts, "items">, rows: readonly Row[]): string {
  const name = (tag: string) => `${languageOf(tag)?.en ?? tag} (${tag})`;
  return [
    `They are learning ${name(o.target)}. The meanings are in ${name(o.was)}; write them in ${name(o.from)}.`, "",
    ...rows.map((r, i) => `${i + 1}. ${neutral(r.item)} = ${neutral(r.gloss)}`),
  ].join("\n");
}

export async function regloss(bank: LessonBank | null, ctx: ModelCtx, o: ReglossOpts): Promise<Map<string, string> | null> {
  const out = new Map<string, string>();
  const units = [...new Set(o.items.map((i) => i.unit).filter((u): u is NonNullable<typeof u> => !!u))];
  const known = new Map((await Promise.all(units.map((u) => bank?.get(o.target, o.from, u).catch(() => null) ?? null))).flatMap((l) => l ?? []).map((l) => [keyOf(l.text), l.meaning]));
  for (const i of o.items) { const m = known.get(i.item); if (m) out.set(i.item, m); }

  // Twice at most: a line the first answer left out is asked for once more.
  for (let round = 0; round < 2; round++) {
    const left = o.items.filter((i) => !out.has(i.item));
    const batches = Array.from({ length: Math.ceil(left.length / BATCH) }, (_, k) => left.slice(k * BATCH, (k + 1) * BATCH));
    const ask = async (rows: readonly Row[]): Promise<void> => {
      const r = await askJson<GlossDraft>(ctx, {
        tier: "cheap", role: "lingo_gloss", purpose: "lingo_gloss", user: glossBrief(o, rows), schema: GlossDraft, maxTokens: 3000, timeoutMs: 30_000,
      });
      if (!r.ok) return;
      for (const g of r.value.items) { const row = rows[g.n - 1], m = g.meaning.trim(); if (row && m) out.set(row.item, m); }
    };
    for (let k = 0; k < batches.length; k += TOGETHER) await Promise.all(batches.slice(k, k + TOGETHER).map(ask));
  }
  return o.items.every((i) => out.has(i.item)) ? out : null;
}
