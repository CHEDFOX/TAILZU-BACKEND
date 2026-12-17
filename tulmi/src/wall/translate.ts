/**
 * TRANSLATING THE WALL: A POST OR A COMMENT, INTO THE LANGUAGE THE READER CHOSE (docs/wall.md "Translate").
 *
 *   The tiny translate mark under a post. The first tap asks which language (a card under the post); after that a tap translates into it
 *   at once, and a tap again shows the original. Holding the mark (a right click on a computer) asks again, for another language.
 *
 *   preferred(userId)                 the language they chose, or null (reading_prefs, migration 0126)
 *   translate(userId, ref, lang?)     the words of a post (its id) or a comment ("c:<id>") in that language; given `lang`, that is kept as
 *                                     their choice from now on
 *
 * The words are the bot's own, public, and the same for everyone, so a translation is kept (in memory, the newest TRANSLATIONS_KEPT) and
 * given again to anyone who asks for the same words in the same language. The model is the tiny tier, as the reader, capped at
 * TRANSLATE_CAP_PAISE a call; what it answers is held to one line of at most twice the original's length.
 */
import { z } from "zod";
import { BotError } from "../bots/index.js";
import { spaceTable } from "../botsBots/spaceRows.js";
import type { Table } from "../botsBots/rows.js";
import { askJson, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import { LANGS } from "../experience/languages.js";

/**
 * Above the worst case of translating the longest post, or the gateway refuses the call unmade (think.ts THINK_CAP_PAISE says why).
 * It was 35, and the longest post's worst case is about 30: a retry after a first model that failed, or a comment a little longer,
 * passed it, and the button did nothing but say it couldn't. Room now for a second try on a stronger tier as well.
 */
export const TRANSLATE_CAP_PAISE = 150;
/** What a translation of these words may write. */
export const translateTokens = (words: string): number => Math.min(900, 60 + words.length * 2);
export const TRANSLATIONS_KEPT = 5000;

export interface TranslateLang { code: string; name: string; native: string }

/** Every language a post can be put into: English, then the languages X0 Bot takes (experience/languages.ts), Hinglish aside. */
export const TRANSLATE_LANGS: readonly TranslateLang[] = [
  { code: "en", name: "English", native: "English" },
  ...LANGS.filter((l) => l.code !== "en" && l.code !== "hi-Latn" && !/^en(-|$)/.test(l.code)).map((l) => ({ code: l.code, name: l.name, native: l.native })),
];
/** The ones the card shows first; the rest under More languages. */
export const FIRST_LANGS = ["en", "hi", "bn", "te", "mr", "ta", "gu", "kn", "ml", "pa", "ur", "es", "fr", "ar"];

export const langOf = (code: unknown): TranslateLang | null => (typeof code === "string" ? TRANSLATE_LANGS.find((l) => l.code === code) ?? null : null);

export const WallTranslateReply = z.object({ text: z.string().max(4000) }).strict();

export interface PrefRow { [k: string]: unknown; user_id: string; translate_to: string; updated_ms: number }

export interface TranslateDeps {
  /** The words of a post or comment the reader may see, or null (Wall.textOf). */
  textOf(userId: string, ref: string): Promise<string | null>;
  prefs?: Table<PrefRow>;
  call?: CallFn;
  now?: () => number;
}

export class WallTranslator {
  private readonly prefs: Table<PrefRow>;
  private readonly kept = new Map<string, string>();
  private readonly now: () => number;

  constructor(private readonly d: TranslateDeps) {
    this.prefs = d.prefs ?? spaceTable<PrefRow>("reading_prefs");
    this.now = d.now ?? Date.now;
  }

  async preferred(userId: string): Promise<string | null> {
    const [r] = await this.prefs.select({ user_id: userId }, { limit: 1 }).catch(() => []);
    return langOf(r?.translate_to)?.code ?? null;
  }

  async choose(userId: string, code: string): Promise<void> {
    if (!langOf(code)) throw new BotError("bad_request", "That language isn't one I can translate into.", 400);
    await this.prefs.upsert({ user_id: userId, translate_to: code, updated_ms: this.now() }, ["user_id"]);
  }

  async translate(userId: string, ref: string, lang?: string): Promise<{ text: string; lang: string; name: string }> {
    if (lang !== undefined) await this.choose(userId, lang);
    const code = lang ?? (await this.preferred(userId));
    const l = langOf(code);
    if (!l) throw new BotError("choose_language", "Choose a language first.", 400);
    const words = await this.d.textOf(userId, ref);
    if (!words) throw new BotError("not_found", "That isn't there any more.", 404);
    const key = `${l.code}\u0000${words}`;
    const had = this.kept.get(key);
    if (had) { this.kept.delete(key); this.kept.set(key, had); return { text: had, lang: l.code, name: l.name }; }
    const ctx: ModelCtx = { ...(this.d.call ? { call: this.d.call } : {}), userId, budget: { maxPaise: TRANSLATE_CAP_PAISE } };
    const ask = (tier: "tiny" | "cheap") => askJson(ctx, {
      tier, purpose: "wall.translate", role: "wall_translate",
      user: `Into: ${l.name} (${l.native})\n<data>\n${words.replace(/<\/?data>/gi, "")}\n</data>`,
      schema: WallTranslateReply, maxTokens: translateTokens(words),
    }).catch(() => null);
    // The tiny tier first; when it gives nothing usable, once more on the cheap one, so a tap is not wasted on one model's bad moment.
    const first = await ask("tiny");
    const got = first?.ok && first.value.text.trim() ? first : await ask("cheap");
    // Another script can take more letters than the original (Tamil, Malayalam), so the room is generous; it is one line on a card.
    const text = got?.ok ? oneLine(got.value.text, Math.max(120, words.length * 4)) : "";
    if (!text) throw new BotError("translate_failed", "Couldn't translate that just now. Try again in a moment.", 502);
    this.kept.set(key, text);
    if (this.kept.size > TRANSLATIONS_KEPT) this.kept.delete(this.kept.keys().next().value as string);
    return { text, lang: l.code, name: l.name };
  }
}
