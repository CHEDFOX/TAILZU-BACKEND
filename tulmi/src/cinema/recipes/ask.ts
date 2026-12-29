/**
 * A RECIPE'S TWO SMALL READINGS, each one cheap call that may fail and cost the person nothing but the help:
 *
 *   readRecipe   as it is saved: a name for it, and the few details in the request that change from one time to the next
 *   reword       as it is made: "this time for Holi, and in blue", worked into the request, so everything after reads one plain ask
 *
 * `fill` needs no model: a blank is the exact words that stand in the request, and what is typed takes their place.
 */
import type { Think } from "../plan.js";
import type { Blank } from "./types.js";

/** Each at least its call's worst case (the gateway holds a call to this before it is made). */
export const RECIPE_READ_CAP_PAISE = 60;
export const RECIPE_CHANGE_CAP_PAISE = 250;
const BLANKS_MOST = 4;
export const NAME_MAX = 48;

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().replace(/^["“'`]+|["”'`]+$/g, "").trim().slice(0, max).trim() : "");
const objectOf = (r: { json: unknown; text: string }): Record<string, unknown> => {
  if (r.json && typeof r.json === "object" && !Array.isArray(r.json)) return r.json as Record<string, unknown>;
  try { return JSON.parse(/\{[\s\S]*\}/.exec(r.text)?.[0] ?? "{}") as Record<string, unknown>; } catch { return {}; }
};

/** A name out of the request's first words, for when no model gave one. */
export const plainName = (words: string): string => line(words.split("\n")[0], 400).split(" ").slice(0, 5).join(" ").slice(0, NAME_MAX) || "My recipe";

/** What the model named, held to what is really there: a blank whose words are not in the request is not one. */
export function readBlanks(raw: Record<string, unknown>, words: string): { name: string; blanks: Blank[] } {
  const blanks: Blank[] = [];
  for (const b of Array.isArray(raw.blanks) ? raw.blanks : []) {
    const was = typeof b?.was === "string" ? b.was.trim() : "", ask = line(b?.ask, 32);
    if (!ask || was.length < 2 || was.length > 120 || !words.includes(was)) continue;
    // One inside another would be filled in twice.
    if (blanks.some((x) => x.was.includes(was) || was.includes(x.was))) continue;
    blanks.push({ key: `b${blanks.length + 1}`, ask, was });
    if (blanks.length === BLANKS_MOST) break;
  }
  return { name: line(raw.name, NAME_MAX) || plainName(words), blanks };
}

export async function readRecipe(think: Think, words: string, what: string): Promise<{ name: string; blanks: Blank[]; usd: number }> {
  const r = await think({ purpose: "cinema.recipe.read", tier: "cheap", role: "cinema_recipe_read", user: `It is ${what}.\nRequest: <<<${words}>>>`, maxTokens: 500, capPaise: RECIPE_READ_CAP_PAISE }).catch(() => null);
  return { ...readBlanks(r ? objectOf(r) : {}, words), usd: r?.usd ?? 0 };
}

export interface Asked { words: string; lyrics?: string }

/** What was typed into the blanks, put where the old words stood. An empty one stays as it was. */
export function fill(a: Asked, blanks: readonly Blank[], values: Readonly<Record<string, unknown>>): Asked {
  let { words, lyrics } = a;
  const now = blanks.flatMap((b) => { const v = line(values[b.key], 300); return v && v !== b.was ? [{ was: b.was, v }] : []; });
  // Marked first and put in after, so what is typed for one is never taken for another's old words.
  now.forEach((x, i) => { words = words.split(x.was).join(`\u0000${i}\u0000`); lyrics = lyrics?.split(x.was).join(`\u0000${i}\u0000`); });
  const put = (s: string): string => s.replace(/\u0000(\d)\u0000/g, (_m, i) => now[Number(i)]!.v);
  return { words: put(words), ...(lyrics ? { lyrics: put(lyrics) } : {}) };
}

/** The request with something different this time. With no model to ask, the difference is said after it. */
export async function reword(think: Think, a: Asked, change: string): Promise<Asked & { usd: number }> {
  const plain: Asked = { ...a, words: `${change}\nEverything else as here: ${a.words}` };
  const r = await think({
    purpose: "cinema.recipe.change", tier: "cheap", role: "cinema_recipe_change", maxTokens: 3000, capPaise: RECIPE_CHANGE_CAP_PAISE,
    user: `Request: <<<${a.words}>>>${a.lyrics ? `\nLyrics: <<<${a.lyrics}>>>` : ""}\nDifferent this time: <<<${change}>>>`,
  }).catch(() => null);
  return { ...(readRewritten(r ? objectOf(r) : {}, a) ?? plain), usd: r?.usd ?? 0 };
}

/** What came back, or null when it is not a request. Lyrics it left out are as they were. */
export function readRewritten(raw: Record<string, unknown>, a: Asked): Asked | null {
  const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const words = text(raw.words, 3900);
  return words.length < 3 ? null : { words, ...(a.lyrics ? { lyrics: text(raw.lyrics, 4000) || a.lyrics } : {}) };
}
