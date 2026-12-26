/**
 * THE NAMES IN FRONT OF THEM, FOR THE RECOGNISER.
 *
 *   nearWords(text, max?)   "… Baggy Cargo Pants · Powerlook · Shop Now …" -> ["Baggy Cargo Pants", "Powerlook"]
 *
 * What people ask about is usually on the screen, and its name (a product, a brand, a person) is what a recogniser hears worst: "these pants"
 * came back as "this pen" with the pants in plain view. The name is in the request already, so it goes into the recogniser's short run-up.
 *
 * Few, and only what looks like a name: capitals in a row, a word seen more than once with its capital, one with a capital or a digit
 * inside (WhatsApp, S24). A button's word (Home, Next, Reply) is on every screen and says nothing. The caller gives no text from a
 * screen that is off limits (pipeline/sensitive.ts), and a password, a key or a code on any other is not a name: a line that speaks of one is
 * left out with the line under it, and so is every word that mixes letters and digits past a model's few ("S24").
 */

const NEAR_MAX = 6;
const TEXT_MAX = 6_000;
const NAME_CHARS = 32;

/** On every screen: never what somebody is asking about, on their own or at the head of a name. */
const CHROME = new Set(("hi hello hey dear thanks thank please home search settings menu file edit view help next back close open save cancel share like comment reply send follow following followers more less sign log login logout in out up down new "
  + "the a an and or for of to on at by with from is are was it its this that these those you your my our we they he she his her i im ok yes no not all any now today tomorrow yesterday "
  + "shop buy add cart checkout sale off free get see show hide read watch play pause mute post posts story stories reels explore messages message notifications profile create home page tab window button link image photo video "
  + "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec mon tue wed thu fri sat sun "
  + "sponsored ad learn suggested privacy terms about contact copy paste undo redo download upload print format insert tools extensions inbox sent drafts trash archive compose minimize maximize minimise maximise").split(" "));

const strip = (w: string): string => w.replace(/['’]s$/u, "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const capital = (w: string): boolean => /^\p{Lu}/u.test(w);
/** A line that names a secret; what it is may be on it, or under it. */
const SECRET = /\b(?:pass(?:word|code|phrase|key)s?|passwd|pwd|pin|otp|cvv|cvc|codes?|keys?|tokens?|secrets?|credentials?|login|username|user ?id|account|a\/c|ifsc|pan|aadhaar|passport|seed)\b/i;
/** Letters and digits together: a model ("S24", "M4", "PS5", "A15s") when it is this short, else a password, a plate, a number of theirs. */
const MODEL = /^\p{L}{1,3}\d{1,3}\p{L}?$/u;
const mixed = (w: string): boolean => /\p{L}/u.test(w) && /\d/.test(w) && !(MODEL.test(w) && w.length <= 5);
/** A capital or a digit where an ordinary word has none: WhatsApp, S24, iPhone. A number alone, a price or a time is not one. */
const odd = (w: string): boolean => /^(?=.*\p{L})(?:.+\p{Lu}\p{Ll}|\p{Ll}\p{Lu}|.*\p{L}\d)/u.test(w) && !/^\d/.test(w) && !/^\p{Lu}+$/u.test(w);

export function nearWords(text: string | undefined, max = NEAR_MAX): string[] {
  const seen = new Map<string, { term: string; score: number; at: number }>();
  let at = 0;
  const note = (words: string[]) => {
    while (words.length && CHROME.has(words[0]!.toLowerCase())) words.shift();
    while (words.length && CHROME.has(words[words.length - 1]!.toLowerCase())) words.pop();
    const term = words.slice(0, 3).join(" ");
    if (term.length < 3 || term.length > NAME_CHARS) return;
    const key = term.toLowerCase();
    const had = seen.get(key);
    const score = (had?.score ?? 0) + 1 + (had ? 0 : (words.length > 1 ? 1 : 0) + (words.some(odd) ? 1 : 0));
    seen.set(key, { term: had?.term ?? term, score, at: had?.at ?? at++ });
  };
  let under = false;
  const open = String(text ?? "").slice(-TEXT_MAX).split(/\n+/).filter((l) => {
    const names = SECRET.test(l);
    const hide = names || under;
    // Only a short line is a label over what it names; a paragraph that speaks of an account says it itself.
    under = names && l.trim().length <= 60;
    return !hide;
  }).join("\n");
  for (const line of open.split(/[\n|·•]+|[.!?:;,()[\]"“”]+(?=\s|$)|\s[-–—/]\s/u)) {
    let run: string[] = [];
    for (const raw of line.split(/\s+/)) {
      const w = strip(raw);
      // An address or a path is nothing anybody says.
      const name = !!w && !/[/@\\]|\.\p{L}{2,}/u.test(raw) && !mixed(w) && (capital(w) || odd(w));
      if (name) { run.push(w); continue; }
      if (run.length) note(run);
      run = [];
    }
    if (run.length) note(run);
  }
  // Seen once, as one plain capitalised word, it is as likely the start of a sentence.
  return [...seen.values()].filter((s) => s.score >= 2).sort((a, b) => b.score - a.score || a.at - b.at).slice(0, max).map((s) => s.term);
}
