/**
 * HOW ASK SOUNDS HUMAN: a laugh where something is funny, a sigh, a thinking "hmm", a soft word.
 *
 * Ask's answers are said by an expressive voice (routes/ask/voice.ts, ElevenLabs v4) that reads sounds written in square
 * brackets in the text it is given — "[chuckles] Fair enough." — and makes them, rather than saying the words. The card
 * must never show them: what is read is the words, what is heard is the words and the sounds. So a sentence with sounds in
 * it goes to the device as two: `text`, the words alone, for the card and for any voice that would read a tag out loud,
 * and `spoken`, the words with the sounds, for the voice that makes them (protocol.ts EventSink).
 *
 * Only the sounds below are kept for the voice; anything else in brackets is dropped from both, so a model that invents
 * "[dramatic music]" neither shows it nor has it read out.
 */

/** The sounds and manners the voice makes, as it reads them. */
export const VOICE_TAGS: readonly string[] = [
  "laughs", "laughs softly", "laughing", "chuckles", "giggles", "sighs", "exhales", "inhales", "gasps",
  "whispers", "softly", "warmly", "gently", "playfully", "teasing", "amused", "curious", "thoughtful", "hesitates",
  "sarcastic", "mischievously", "excited", "surprised", "sympathetic", "pause", "short pause", "long pause",
  // Feeling, for the whole of what follows: the voice carries it, not just the words.
  "happy", "cheerful", "delighted", "proud", "relieved", "reassuring", "calm", "tender", "concerned", "worried", "sad", "apologetic",
  "empathetic", "impressed", "confident", "serious", "firm", "stern", "disappointed", "frustrated", "nervous", "shy", "flirty",
];
const KNOWN = new Set(VOICE_TAGS);
/** A bracketed sound: one to three words of letters, nothing else. Other brackets ("[1]", "[x, y]") are not touched. */
const TAG = /\s*\[([a-z]+(?:[ -][a-z]+){0,2})\]\s*/gi;

/** The words alone, as the card shows them: every sound taken out, and the spaces it leaves tidied. */
export function shownText(text: string): string {
  return String(text ?? "").replace(TAG, " ").replace(/\s{2,}/g, " ").replace(/\s+([,.!?;:…])/g, "$1").trim();
}

/** The words with the sounds the voice knows; any other bracketed word dropped. */
export function spokenText(text: string): string {
  return String(text ?? "")
    .replace(TAG, (_m, tag: string) => (KNOWN.has(tag.toLowerCase()) ? ` [${tag.toLowerCase()}] ` : " "))
    .replace(/\s{2,}/g, " ").replace(/\s+([,.!?;:…])/g, "$1").trim();
}

/** Whether a sentence has any bracketed sound in it at all. */
export const hasTags = (text: string): boolean => /\[[a-z]+(?:[ -][a-z]+){0,2}\]/i.test(String(text ?? ""));

/**
 * The note that teaches it (prompt.ts, every message that speaks, for a device whose voice makes the sounds: "VoiceTags").
 * Outside the stable block, which is at its budget.
 */
export const VOICE_NOTE = "You are heard, not read, so talk like a person with feelings, not a page. Feel the moment and let the voice carry it: "
  + "begin an answer with how you say it, in square brackets: [warmly], [happy], [excited], [delighted], [impressed], [playfully], [teasing], "
  + "[reassuring], [calm], [concerned], [sympathetic], [sad], [apologetic], [serious], [firm], [stern] when you tell them off, [thoughtful], [curious]. "
  + "Start with the answer itself, the way a friend who knows would: never open with a stock sound or phrase (\"Hmm\", \"let me see\", "
  + "\"let's see\", \"okay so\", \"well\", \"great question\", \"sure\"), and never begin two answers in a row the same way. "
  + "A thinking sound belongs only where you really are working something out, inside a sentence, and rarely. Take small pauses with … and "
  + "dashes, and make the sound a person would, where it is real: [chuckles], [laughs softly], [laughs], [sighs], [whispers]. One or two in a "
  + "sentence at most; with bad news or when they are upset, gentle and never a laugh. Never describe a feeling or a sound in words.";
