/**
 * THE TONE, FOR WHAT X0 WRITES IN THEIR NAME (docs/portrait.md §5): a new person's drafts, until Keylessbord has learned how they really write.
 *
 * Only how direct and how formal, from a closed list. Nothing else of the portrait reaches a message to somebody else, and it is never used on
 * what they dictated: their own words are cleaned, not made to sound like a guess about them.
 */
import type { Personality } from "../../../shared/types/api.js";
import type { Tone } from "./types.js";

/** The personality a draft is written with: theirs as it is once they chose anything or it was learned, else with the tone in its place. */
export function withTone(p: Personality, tone: Tone | null | undefined): Personality {
  const words = [tone?.manner, tone?.register].filter(Boolean);
  if (!words.length || p.stylePortrait?.core?.trim() || p.activeTone || p.activePresetId || p.customInstructions?.trim()) return p;
  return { ...p, stylePortrait: { ...p.stylePortrait, core: `Probably ${words.join(" and ")}: a guess, from how they write to their bots.` } as Personality["stylePortrait"] };
}
