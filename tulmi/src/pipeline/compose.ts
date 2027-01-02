/**
 * IS THE BOX THEY ARE TYPING IN A PROMPT FOR ANOTHER AI?
 *
 * Read from the app, never from their words. "Write a poem for my girlfriend" is a request to this keyboard in WhatsApp and a
 * prompt for ChatGPT in ChatGPT, and only the app can tell the two apart, so the writer is told (writerRequest).
 *
 * This file used to decide from lists of words as well whether they were asking for a piece at all, and whether it was "too
 * big": "Write a story for my daughter about a dragon" was refused by its noun. The writer reads what they asked and says when
 * what it wrote is a piece (`<piece>`, assistPrompt.readAnswer); its size is a number (200 words in its rules, PIECE_WORDS in
 * assist(), MAX_TOKENS_CLEANUP over both).
 */
import type { Personality } from "../../../shared/types/api.js";

/**
 * Apps whose text box is a prompt for another AI, or code. What is said there
 * is a prompt to write down, never a request for the keyboard to carry out:
 * "explain black holes to a golden retriever" goes to ChatGPT as the prompt.
 */
const AI_APPS = /\b(?:chatgpt|openai|claude|gemini|bard|perplexity|copilot|grok|deepseek|meta\s*ai|poe|mistral|le\s*chat|cursor|windsurf|vs\s*code|visual\s+studio|terminal|iterm|warp)\b/i;

/**
 * THE APP'S OWN CHAT: what is said into a box there is said to Xobe, every word of it. An installed app sends nothing with a recording but its
 * `language` field, so that is where the mic key says so (CHAT_TAKE), as a meeting's part does ("room:<id>", room/service.ts). The route
 * then writes it for OWN_CHAT: what they said, in the language they said it in, cleaned up and no more.
 */
export const CHAT_TAKE = "chat";
export const OWN_CHAT = "Xobe";

export function promptsAnAi(targetApp: string | undefined): boolean {
  return !!targetApp && (targetApp === OWN_CHAT || AI_APPS.test(targetApp));
}

/**
 * What of their settings goes with words said to Xobe: how their names and words are spelled, and the letters they chose. Not the voice,
 * tone and portrait, which are for messages to people, nor the languages they ticked, which tip the recogniser towards those.
 */
export function forOwnChat(p: Personality): Personality {
  const { vocabulary, dictionary, letters, assistantName, snippets } = p;
  return { vocabulary, dictionary, letters, assistantName, snippets };
}
