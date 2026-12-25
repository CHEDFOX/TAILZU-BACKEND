/**
 * THE ANSWER IS THE FIRST THING SAID. A model that talks opens with a sound that says nothing: "Hmm…", "Okay, so", "Great question!",
 * "अच्छा,", "Bueno,", "Alors,". Told not to (voiceTags.ts VOICE_NOTE), it still does, and always with the same few words, so every
 * answer began alike and some with one that did not fit ("Interesting…" to "what time is it"). What it opens with is taken off here,
 * in the languages people ask in, before the card or the voice has it (protocol.ts EventSink).
 *
 * Careful on purpose: only a whole stock opener with a stop after it goes, only when enough is left to be the answer, and never a
 * word that may BE the answer ("Yes,", "No,", "Oh no,", "Sure, it's safe").
 */

/** Thinking sounds and fillers: whole openers, never part of a word. As patterns, lower case. */
const FILLERS = [
  // English
  "h+m+", "m+h*m+", "u+h*m+", "u+h+", "e+r+m*", "a+h+a*", "o+o+h+", "o+h* (?:ok|okay|right)", "ok(?:ay)?(?: (?:then|so|right|cool|great))?", "al+ ?right(?:y| then)?", "right,? (?:then|so|okay)", "so+", "well(?: then| now)?", "now then",
  "let(?:'s| me| us) (?:just )?(?:see|think|check|have a look|take a look|look)(?: (?:here|now))?", "(?:just )?(?:one|a|1|give me a) (?:sec|second|moment|minute|mo)", "hold on", "hang on", "interesting(?: question| one)?",
  "(?:that's |that is |what )?(?:a |an )?(?:really |very )?(?:great|good|excellent|nice|fair|lovely|interesting) question", "o+h*,? good one", "got it", "gotcha", "sure thing", "you got it", "understood", "noted", "no problem",
  // Hindi and Hinglish
  "ह+म्*म*", "हू+म्*", "अच्छा(?: तो)?", "ठीक है(?: तो)?", "ओके", "तो", "देखि(?:ए|ये)", "देखो", "चलो", "चलि(?:ए|ये)", "एक (?:सेकंड|सेकेंड|मिनट)", "रुको", "रुकि(?:ए|ये)", "अच्छा सवाल(?: है)?", "बढ़िया सवाल(?: है)?", "समझ गया", "समझ गई",
  "ac+h+a+(?: (?:to|toh))?", "(?:theek|thik|theik) hai(?: (?:to|toh))?", "dekh(?:o|iye|iy[ae])", "chal(?:o|iye)", "ek (?:sec|second|min|minute|minat)", "ruk(?:o|iye)", "(?:ac+h+a+|badhiya|badiya) sawaal(?: hai)?", "samajh gay[ai]",
  // Bengali, Marathi, Gujarati, Punjabi, Tamil, Telugu, Kannada, Malayalam, Urdu
  "আচ্ছা", "ঠিক আছে", "হুম+", "দেখি", "बरं", "ठीक आहे", "સારું", "ઠીક છે", "હમ્મ", "ਅੱਛਾ", "ਠੀਕ ਹੈ", "ਹਮਮ", "சரி", "ம்+", "ஹ்ம்+", "సరే", "హ్మ్+", "ಸರಿ", "ಹ್ಮ್+", "ശരി", "ഹ്മ്+", "اچھا", "ٹھیک ہے", "ہم+",
  // Spanish, Portuguese, French, Italian, German, Dutch, Russian, Turkish, Indonesian, Arabic
  "bueno", "vale", "pues", "a ver", "veamos", "déjame ver", "(?:muy )?buena pregunta", "un (?:momento|segundo)", "entendido", "bom", "então", "tá bom", "vamos ver", "deixa eu ver", "boa pergunta", "um (?:momento|segundo)",
  "alors", "bon", "eh bien", "d'accord", "voyons(?: voir)?", "euh+", "(?:très )?bonne question", "un (?:instant|moment)", "allora", "bene", "dunque", "vediamo", "ehm+", "(?:bella|buona|ottima) domanda", "un (?:attimo|momento)",
  "also", "na gut", "mal sehen", "äh*m+", "(?:gute|tolle) frage", "einen moment", "(?:goede|goeie) vraag", "even kijken", "ну", "хм+", "так", "хорошо", "ладно", "давайте посмотрим", "(?:хороший|отличный) вопрос", "понятно",
  "peki", "şey", "bakalım", "güzel soru", "baik(?:lah)?", "oke", "pertanyaan (?:bagus|yang bagus)", "حسنا", "حسنًا", "طيب", "هم+", "دعني أرى", "سؤال جيد",
  // Japanese, Chinese, Korean
  "ええと", "えーと", "えっと", "うー*ん", "そうですね", "なるほど", "いい質問ですね", "嗯+", "好的", "好", "那么", "让我看看", "好问题", "음+", "글쎄요?", "좋아요?", "자", "좋은 질문이(?:에요|네요)",
];
/** Words a model also uses for "will do": taken off only before what it is doing, for before anything else they answer ("Right, next to Share"). */
const WILL_DO = ["right", "sure", "certainly", "of course", "absolutely", "definitely", "ज़रूर", "जरूर", "बिल्कुल", "zaroor", "zarur", "bilkul", "claro(?: que sí)?", "por supuesto", "bien sûr", "natürlich", "klar", "certo", "com certeza", "конечно", "tabii", "tentu", "بالتأكيد", "もちろん", "当然", "물론이죠?"];

/** Who it is said to, after the opener: "Okay boss,", "Right, sir!". */
const TO = String.raw`(?:,? (?:boss|sir|ma'?am|madam|chief|friend|yaar|bhai|dost|बॉस|भाई|यार|सर|जी|jefe|chef))?`;
/** The stop after it: with none, the words belong to the sentence ("Right click it", "So far so good"). */
const STOP = String.raw`\s*(?:[,.!?:;…،؟।、，。！？]|\s[-–—]\s|—)+\s*`;
const one = (list: readonly string[]) => String.raw`(?:${list.join("|")})`;
const FILLER = new RegExp(String.raw`^${one(FILLERS)}${TO}(?:${STOP}|$)`, "iu");
/** "Okay so the file…": run on with no stop, and still only an opener. */
const RUN_ON = /^(?:ok(?:ay)?|alright|right|well) so\s+(?=\p{L})/iu;
const DOING = String.raw`(?=(?:I\b|I['’]|let\b|here\b|here's\b|done\b|right away\b|on it\b|\p{L}+ing\b|अभी|करता|करती|कर |main |abhi |kar |ahora|ya |voy |je |j'|ich |vou |agora |сейчас|сделаю))`;
const YES_DOING = new RegExp(String.raw`^${one(WILL_DO)}${TO}${STOP}${DOING}`, "iu");
/** Said alone it is only a thinking sound: nothing to show and nothing to hear. */
const ONLY_SOUND = /^(?:h+m+|m+h*m+|u+h*m+|u+h+|e+r+m*|let(?:'s| me) (?:see|think)|ह+म्*म*|हू+म्*|hm+|äh*m+|euh+|ehm+|хм+|嗯+|음+|うー*ん|ええと|えっと)[\s.,!…。]*$/iu;

/** Feelings in front of the words ("[thoughtful] Hmm, …"), kept where they are. */
const LEAD = /^(?:\s*\[[^\]\n]{1,40}\])*\s*/u;

const enough = (rest: string): boolean => {
  const letters = rest.match(/\p{L}|\p{N}/gu)?.length ?? 0;
  return letters >= 4 && (rest.trim().split(/\s+/).length >= 2 || /[\u3040-\u30ff\u4e00-\u9fff]/u.test(rest));
};

/** An answer's first sentence without its stock opener; "" when it was nothing but a thinking sound. */
export function withoutOpener(text: string): string {
  const lead = LEAD.exec(text)?.[0] ?? "";
  let rest = text.slice(lead.length).replace(/[’]/gu, "'");
  const whole = rest;
  if (ONLY_SOUND.test(rest)) return "";
  // A feeling between two openers ("Hmm… [curious] okay, …") is kept, and looked past.
  let felt = "";
  for (let i = 0; i < 4; i++) {
    const m = FILLER.exec(rest) ?? RUN_ON.exec(rest) ?? YES_DOING.exec(rest);
    if (!m?.[0]) break;
    const left = rest.slice(m[0].length);
    const inner = LEAD.exec(left)?.[0] ?? "";
    if (!enough(left.slice(inner.length))) break;
    felt += inner;
    rest = left.slice(inner.length);
  }
  if (rest === whole) return text;
  // The sentence begins where the opener ended, so it begins as one.
  return `${lead}${felt}${rest.charAt(0).toLocaleUpperCase()}${rest.slice(1)}`.trim();
}

/** How their last answers began, for a note to the model: it cannot vary what it is not shown. */
export function beganLately(answers: ReadonlyArray<string | undefined>, n = 3): string[] {
  const out: string[] = [];
  for (const a of [...answers].reverse()) {
    const first = (a ?? "").replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ").slice(0, 40).replace(/["<>]/g, "").trim();
    if (first && !out.includes(first)) out.push(first);
    if (out.length >= n) break;
  }
  return out;
}
