/**
 * THE LANGUAGE THEY ARE SPEAKING NOW, AND ASK'S OWN FIXED LINES IN IT.
 *
 * What was just said decides, not the setting: someone whose account is in English and who asks in Hindi is answered in Hindi.
 * The model is told so in a line (languageNote). The lines the server says itself ("Done.", "Muted.", "I couldn't find that here.")
 * never reached a model and were English to everyone: they are put into the language with the screens' own cached translator
 * (experience/i18n.ts), and until a language's are ready, a few seconds the first time anyone speaks it, they are said in English.
 */
import { phraseNow, preparePhrases } from "../experience/i18n.js";
import { LANGUAGE_NAMES } from "../history/writtenIn.js";
import { detectScript, romanHindiHits } from "../pipeline/script.js";

const base = (code: string | undefined): string => (code ?? "").trim().toLowerCase().split(/[-_]/)[0] ?? "";
/** The languages of one script: theirs when the setting says one of them, else the first. */
const pick = (hint: string, ...codes: string[]): string => (codes.includes(hint) ? hint : codes[0]!);
/** English enough not to be taken for the setting's language written in the same letters. */
const ENGLISH = /\b(?:the|is|are|what|what's|how|why|where|when|who|this|that|my|your|you|it|to|and|of|please|can|open|show|make|with|for)\b/gi;

/** The language of what they said, as a code ("hi", "hinglish", "es"); null for English, or when it cannot be told. */
export function spokenCode(said: string, setting?: string): string | null {
  const t = (said ?? "").trim();
  const hint = base(setting);
  if (!t) return null;
  if (/[\u3040-\u30ff]/.test(t)) return "ja";
  if (/[\uac00-\ud7af]/.test(t)) return "ko";
  if (/[\u4e00-\u9fff]/.test(t)) return pick(hint, "zh", "ja");
  if (/[\u0400-\u04ff]/.test(t)) return pick(hint, "ru", "uk", "bg", "sr", "kk", "mk", "be");
  if (/[\u0e00-\u0e7f]/.test(t)) return "th";
  if (/[\u0370-\u03ff]/.test(t)) return "el";
  if (/[\u0590-\u05ff]/.test(t)) return "he";
  if (/[\u0b00-\u0b7f]/.test(t)) return "or";
  switch (detectScript(t)) {
    case "devanagari": return pick(hint, "hi", "mr", "ne", "sa", "mai", "kok", "doi", "brx");
    case "bengali": return pick(hint, "bn", "as");
    case "tamil": return "ta";
    case "telugu": return "te";
    case "gujarati": return "gu";
    case "gurmukhi": return "pa";
    case "kannada": return "kn";
    case "malayalam": return "ml";
    case "arabic": return /[ٹڈڑںےہھگچپ]/.test(t) ? pick(hint, "ur", "fa", "sd", "ks") : pick(hint, "ar", "ur", "fa");
    default: break;
  }
  if (romanHindiHits(t) >= 2) return "hinglish";
  // Latin letters are many languages': the setting's, unless these are plainly English words.
  if (!hint || hint === "auto" || hint === "en" || !/\p{Script=Latin}/u.test(t)) return null;
  if (["hi", "bn", "ta", "te", "gu", "pa", "kn", "ml", "mr", "ur", "ar", "ja", "ko", "zh", "ru", "th"].includes(hint)) return null;
  return (t.match(ENGLISH)?.length ?? 0) >= 2 ? null : hint;
}

/** The line that tells the model, when the language is known. English is said only to someone whose setting is another. */
export function languageNote(said: string, setting?: string): string {
  const code = spokenCode(said, setting);
  if (!code) {
    const other = base(setting) && !["en", "auto"].includes(base(setting));
    return other && detectScript(said) === "latin" && (said.match(ENGLISH)?.length ?? 0) >= 2 ? "What they said now is in English: answer in English this time." : "";
  }
  const name = code === "hinglish" ? "Hinglish: Hindi and English mixed the way they mix them, in English letters" : `${nameOf(code)}, in its own script`;
  return `What they said now is in ${name}. Everything you say is in that, whatever language the screen or their settings are in, with the same feeling and humour as in any other.`;
}
function nameOf(code: string): string {
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? LANGUAGE_NAMES[code] ?? code; } catch { return LANGUAGE_NAMES[code] ?? code; }
}

/** What the server says itself, with {n} for a number and {x} for a name; and the feeling of the ones that are bad news. */
const LINES: ReadonlyArray<readonly [string, string?]> = [
  ["I couldn't find that here.", "apologetic"], ["I couldn't make that out in the picture.", "apologetic"], ["I couldn't make out what was happening in that clip.", "apologetic"],
  ["I couldn't put that lesson together just now. Ask me again?", "apologetic"], ["I couldn't draw that one just now. Ask me again?", "apologetic"],
  ["Here's {x}."], ["Asking {x}…"], ["Asking your bots…"], ["It's open and ready. Check it and finish it there."],
  ["There you go."], ["Done, on your screen."], ["Here it is."], ["Cleared."], ["Done."],
  ["Shutting down. Press Esc to stop me."], ["Restarting. Press Esc to stop me."], ["Signing you out. Press Esc to stop me."], ["Shutting down."], ["Restarting."], ["Signing you out."],
  ["Going to sleep."], ["Hibernating."], ["Locking it."], ["Going to sleep in {n} minutes."], ["Locking it in {n} minutes."], ["Screen off."], ["Okay, it's called off."],
  ["Volume off."], ["Volume at {n}."], ["Louder."], ["Quieter."], ["Muted."], ["Sound's back on."], ["Brightness at {n}."], ["Brighter."], ["Dimmer."], ["Okay."], ["Next one."], ["Back one."],
  ["Got it, saved in your Pictures."], ["Here's your desktop."], ["Dark mode on."], ["Light mode on."], ["Emptying the trash."],
  ["Going quiet. It's all on the card, boss."], ["Mouth shut, card open. Your call."], ["Silent mode. I'll write instead of talk."],
  ["Voice back on. You asked for it."], ["Talking again. Stop me when you've had enough."], ["Back on air."],
  ["Bigger. Squint less."], ["Bigger it is."], ["Turned up. Easier on the eyes."], ["Smaller. Neater."], ["Shrunk it."], ["Smaller it is."],
  ["Back to normal size."], ["Normal size again."], ["Card's open."], ["Here it is, written."],
];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SHAPES = LINES.map(([line, mood]) => ({
  line, mood, re: new RegExp(`^${escape(line).replace("\\{n\\}", "(\\d+(?:\\.\\d+)?)").replace("\\{x\\}", "(.{1,120}?)")}$`, "u"),
}));
export const FIXED_LINES: readonly string[] = LINES.map(([l]) => l);

/** How long before a language's lines are asked for again, when the translator failed or left some out: never on every step. */
export const READY_AGAIN_MS = 10 * 60_000;
const askedAt = new Map<string, number>();

/** Ready the fixed lines in the language just spoken, behind the step. Once they are all there, asking costs nothing. */
export function readyLines(code: string | null, prepare: typeof preparePhrases = preparePhrases, now = Date.now()): void {
  if (!code || now - (askedAt.get(code) ?? -Infinity) < READY_AGAIN_MS) return;
  askedAt.set(code, now);
  void prepare(code, FIXED_LINES).catch(() => undefined);
}

/** One of the fixed lines as it is to be said to them, its feeling in front when it has one; null for any other sentence. */
export function fixedLine(text: string, code: string | null, now: (code: string, s: string) => string | null = phraseNow): string | null {
  for (const { line, mood, re } of SHAPES) {
    const m = re.exec(text);
    if (!m) continue;
    const put = code ? now(code, line) : null;
    const hole = /\{[nx]\}/.exec(line)?.[0];
    // A translation that lost the place of the number or the name is not used.
    const said = put && (!hole || put.includes(hole)) ? (hole ? put.replace(hole, () => m[1]!) : put) : text;
    return mood ? `[${mood}] ${said}` : said;
  }
  return null;
}
