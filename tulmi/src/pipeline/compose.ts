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

/**
 * Apps whose text box is a prompt for another AI, or code. What is said there
 * is a prompt to write down, never a request for the keyboard to carry out:
 * "explain black holes to a golden retriever" goes to ChatGPT as the prompt.
 */
const AI_APPS = /\b(?:chatgpt|openai|claude|gemini|bard|perplexity|copilot|grok|deepseek|meta\s*ai|poe|mistral|le\s*chat|cursor|windsurf|vs\s*code|visual\s+studio|terminal|iterm|warp)\b/i;

export function promptsAnAi(targetApp: string | undefined): boolean {
  return !!targetApp && AI_APPS.test(targetApp);
}
