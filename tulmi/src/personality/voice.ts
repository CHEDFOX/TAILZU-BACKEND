/**
 * HOW THIS PERSON WRITES, for a bot that writes for them in a chat (Keylessbord, bots/run.ts).
 *
 *   voiceOf(userId) -> string     what they set and what was learned from what they picked, or "" when there is nothing yet
 *
 * The keyboard and the screen reply have always been told this (pipeline/assistPrompt.ts); the bot of the same name was not, so in Xobe
 * it wrote as a stranger. The languages are left out: they are the ones the person speaks, never one to write in.
 */
import type { AuthedUser } from "../auth/supabase.js";
import { renderPersonality, renderToneDial } from "../prompts.js";
import { resolvePersonality } from "./store.js";

const VOICE_MAX = 2_500;

export async function voiceOf(userId: string): Promise<string> {
  const p = { ...(await resolvePersonality({ id: userId } as AuthedUser, undefined)) };
  delete p.languages;
  const said = renderPersonality(p);
  const dial = renderToneDial(p.dial);
  const lines = [said.startsWith("None set.") ? "" : said, dial === "Default." ? "" : dial].filter(Boolean).join("\n");
  return lines ? `How they write (write as them, unless they ask for another tone):\n${lines}`.slice(0, VOICE_MAX) : "";
}
