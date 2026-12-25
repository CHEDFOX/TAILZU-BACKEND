/**
 * HOW ASK SOUNDS HUMAN: a laugh where something is funny, a sigh, a thinking "hmm", a soft word.
 *
 * Ask's answers are said by an expressive voice (routes/ask/voice.ts, ElevenLabs v4) that reads sounds written in square
 * brackets in the text it is given — "[chuckles] Fair enough." — and makes them, rather than saying the words. The card
 * must never show them: what is read is the words, what is heard is the words and the sounds. So a sentence with sounds in
 * it goes to the device as two: `text`, the words alone, for the card and for any voice that would read a tag out loud,
 * and `spoken`, the words with the sounds, for the voice that makes them (protocol.ts EventSink).
 *
 * Only the sounds below are kept for the voice; anything else in brackets, in any script, is dropped from both, so a model that
 * invents "[dramatic music]" neither shows it nor has it read out.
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

/**
 * THE SAME FEELINGS AS A MODEL WRITES THEM WHEN IT IS NOT WRITING ENGLISH. The voice reads English names in any language's
 * sentence; a model answering in Hindi wrote "[हँसते हुए]" or "[calmement]" all the same, which was neither made nor taken out:
 * it stood on the card and was read aloud. The common ones are turned into the voice's own; any other is dropped.
 */
const ALSO: Readonly<Record<string, readonly string[]>> = {
  laughs: ["laugh", "laughter", "haha", "हँसते हुए", "हंसते हुए", "हँसी", "हंसी", "हँसता है", "हँसती है", "hanste hue", "haste hue", "hansi", "ríe", "risas", "riendo", "rires", "rit", "en riant", "lacht", "lachend", "risos", "rindo", "ride", "ridendo", "gülerek", "смеётся", "смеется", "смех", "يضحك", "ضحك", "ہنستے ہوئے", "笑", "笑い", "笑声", "大笑", "웃음", "হেসে", "হাসি", "சிரிப்பு", "నవ్వు", "tertawa"],
  chuckles: ["chuckle", "chuckling", "smiling", "smiles", "smile", "grins", "मुस्कुराते हुए", "मुस्कुराकर", "muskurate hue", "sonriendo", "souriant", "en souriant", "lächelnd", "schmunzelt", "sorrindo", "sorridendo", "улыбаясь", "مبتسما", "微笑", "미소"],
  sighs: ["sigh", "sighing", "आह भरते हुए", "आह", "लंबी साँस", "suspira", "suspiro", "soupir", "soupire", "seufzt", "seufzend", "sospira", "вздыхает", "вздох", "يتنهد", "叹气", "ため息", "한숨"],
  whispers: ["whisper", "whispering", "फुसफुसाते हुए", "dheere se", "धीरे से", "susurra", "susurrando", "chuchote", "en chuchotant", "flüstert", "flüsternd", "sussurra", "шепотом", "шёпотом", "يهمس", "低声", "ささやき", "속삭임"],
  warmly: ["warm", "warmth", "friendly", "kindly", "affectionate", "गर्मजोशी से", "प्यार से", "अपनेपन से", "pyaar se", "pyar se", "cálido", "cálida", "con calidez", "cariñoso", "chaleureusement", "chaleureux", "herzlich", "warm und herzlich", "caloroso", "com carinho", "calorosamente", "тепло", "بحرارة", "بدفء", "温暖", "温かく", "따뜻하게", "উষ্ণভাবে", "அன்புடன்"],
  happy: ["happily", "joyful", "joyfully", "खुशी से", "ख़ुशी से", "खुश होकर", "khushi se", "khush", "feliz", "contento", "alegre", "joyeusement", "joyeux", "heureux", "fröhlich", "glücklich", "felice", "радостно", "بسعادة", "بفرح", "خوشی سے", "开心", "高兴", "嬉しい", "嬉しそうに", "기쁘게", "খুশি", "மகிழ்ச்சி", "సంతోషంగా"],
  excited: ["excitedly", "enthusiastic", "enthusiastically", "thrilled", "उत्साह से", "उत्साहित", "जोश से", "josh se", "emocionado", "emocionada", "entusiasmado", "con entusiasmo", "enthousiaste", "excité", "begeistert", "aufgeregt", "animado", "empolgado", "entusiasta", "восторженно", "بحماس", "兴奋", "興奮", "신나서", "উত্তেজিত", "உற்சாகமாக", "ఉత్సాహంగా"],
  playfully: ["playful", "jokingly", "joking", "witty", "मज़ाक में", "मजाक में", "मज़ाकिया", "शरारत से", "mazaak mein", "mazak mein", "juguetón", "bromeando", "taquin", "en plaisantant", "verspielt", "scherzhaft", "brincalhão", "brincando", "scherzoso", "шутливо", "مازحا", "俏皮", "冗談っぽく", "장난스럽게"],
  teasing: ["teasingly", "tease", "चिढ़ाते हुए", "छेड़ते हुए", "chhedte hue"],
  calm: ["calmly", "relaxed", "शांति से", "आराम से", "शांत", "shaanti se", "aaram se", "tranquilo", "tranquila", "con calma", "calmement", "ruhig", "gelassen", "calmo", "calma", "com calma", "спокойно", "بهدوء", "平静", "落ち着いて", "차분하게", "শান্তভাবে", "அமைதியாக", "ప్రశాంతంగా"],
  softly: ["soft", "quietly", "नरमी से", "narmi se", "suavemente", "doucement", "sanft", "leise", "dolcemente", "мягко", "بلطف", "轻声", "そっと", "부드럽게"],
  serious: ["seriously", "gravely", "गंभीरता से", "गंभीर", "gambhir", "gambhirta se", "serio", "en serio", "sérieusement", "sérieux", "ernst", "sério", "a sério", "серьёзно", "серьезно", "بجدية", "严肃", "真剣に", "진지하게", "গম্ভীর"],
  sad: ["sadly", "sorrowful", "दुखी", "दुख से", "उदास", "dukhi", "udaas", "triste", "con tristeza", "tristement", "traurig", "грустно", "بحزن", "伤心", "悲しそうに", "슬프게", "দুঃখিত", "சோகமாக"],
  apologetic: ["apologetically", "sorry", "regretful", "माफ़ी माँगते हुए", "माफी के साथ", "maafi ke saath", "disculpándose", "désolé", "entschuldigend", "desculpando-se", "dispiaciuto", "извиняясь", "معتذرا", "抱歉", "申し訳なさそうに", "미안해하며"],
  concerned: ["concern", "caring", "चिंता से", "चिंतित", "फ़िक्र से", "chinta se", "fikr se", "preocupado", "preocupada", "inquiet", "besorgt", "preoccupato", "обеспокоенно", "بقلق", "担心", "心配そうに", "걱정스럽게"],
  sympathetic: ["sympathetically", "compassionate", "understanding", "सहानुभूति से", "हमदर्दी से", "hamdardi se", "comprensivo", "avec compassion", "mitfühlend", "compreensivo", "сочувственно", "بتعاطف", "同情", "공감하며"],
  reassuring: ["reassuringly", "comforting", "encouraging", "encouragingly", "भरोसा दिलाते हुए", "हौसला देते हुए", "tranquilizador", "rassurant", "beruhigend", "tranquilizando", "rassicurante", "ободряюще", "مطمئنا", "安慰", "励ますように", "안심시키며"],
  thoughtful: ["thoughtfully", "thinking", "pensive", "सोचते हुए", "सोचकर", "sochte hue", "pensativo", "pensativa", "pensif", "nachdenklich", "pensieroso", "задумчиво", "متأملا", "思考", "考えながら", "생각하며"],
  curious: ["curiously", "intrigued", "जिज्ञासा से", "उत्सुकता से", "utsukta se", "curioso", "curiosa", "curieux", "neugierig", "с любопытством", "بفضول", "好奇", "興味深そうに", "궁금해하며"],
  impressed: ["admiring", "प्रभावित", "वाह", "impresionado", "impressionné", "beeindruckt", "impressionado", "впечатлённо", "佩服", "感心して"],
  proud: ["proudly", "गर्व से", "garv se", "orgulloso", "fier", "fièrement", "stolz", "orgulhoso", "orgoglioso", "гордо", "بفخر", "自豪", "誇らしげに", "자랑스럽게"],
  surprised: ["surprise", "astonished", "shocked", "हैरानी से", "हैरान", "चौंककर", "hairani se", "sorprendido", "surpris", "überrascht", "surpreso", "sorpreso", "удивлённо", "удивленно", "بدهشة", "惊讶", "驚いて", "놀라서"],
  firm: ["firmly", "सख़्ती से", "सख्ती से", "दृढ़ता से", "sakhti se", "firme", "fermement", "bestimmt", "fermo", "твёрдо", "твердо", "بحزم", "坚定", "きっぱり", "단호하게"],
  stern: ["sternly", "scolding", "strict", "डाँटते हुए", "डांटते हुए", "daantte hue", "severo", "sévèrement", "streng", "строго", "بصرامة", "严厉", "厳しく", "엄하게"],
  sarcastic: ["sarcastically", "ironic", "dryly", "dry", "व्यंग्य से", "ताना मारते हुए", "sarcástico", "sarcastique", "sarkastisch", "sarcastico", "саркастично", "بسخرية", "讽刺", "皮肉っぽく"],
  pause: ["beat", "रुककर", "विराम", "pausa", "pausiert", "пауза", "وقفة", "停顿", "間", "잠시"],
};
const key = (tag: string): string => tag.normalize("NFC").toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
const MEANT = new Map<string, string>([
  ...Object.entries(ALSO).flatMap(([name, words]) => words.map((w) => [key(w), name] as const)),
  ...VOICE_TAGS.map((t) => [t, t] as const),
]);

/** A bracketed sound in any script: one to four words of letters, nothing else. Other brackets ("[1]", "[x, y]") are not touched. */
const WORD = String.raw`\p{L}[\p{L}\p{M}\u200c\u200d'’]*`;
const TAG_SRC = String.raw`\[(${WORD}(?:[ -]${WORD}){0,3})\]`;
const TAG = new RegExp(String.raw`\s*${TAG_SRC}\s*`, "giu");
const HAS_TAG = new RegExp(TAG_SRC, "iu");

/** The words alone, as the card shows them: every sound taken out, and the spaces it leaves tidied. */
export function shownText(text: string): string {
  return String(text ?? "").replace(TAG, " ").replace(/\s{2,}/g, " ").replace(/\s+([,.!?;:…।॥؟])/g, "$1").trim();
}

/** The words with the sounds the voice knows, by the names it knows them by; any other bracketed word dropped. */
export function spokenText(text: string): string {
  return String(text ?? "")
    .replace(TAG, (_m, tag: string) => { const t = MEANT.get(key(tag)); return t ? ` [${t}] ` : " "; })
    .replace(/\s{2,}/g, " ").replace(/\s+([,.!?;:…।॥؟])/g, "$1").trim();
}

/** Whether a sentence has any bracketed sound in it at all. */
export const hasTags = (text: string): boolean => HAS_TAG.test(String(text ?? ""));

/** Sounds made once, where they stand: not a feeling the next sentence is still said with. */
const SOUNDS = new Set(["laughs", "laughs softly", "laughing", "chuckles", "giggles", "sighs", "exhales", "inhales", "gasps", "whispers",
  "hesitates", "pause", "short pause", "long pause"]);
/** How a sentence is said when nothing says how: a person's warm, plain voice, never a flat one. */
export const PLAIN_MOOD = "warmly";

/**
 * THE FEELING HOLDS FOR THE WHOLE ANSWER, IN EVERY LANGUAGE. Each sentence is a recording of its own, and a model tags the first
 * one: the rest came out flat, and an answer it did not tag at all (most of them, outside English) was flat from its first word.
 * A sentence that does not begin with a feeling is said with the one before it, and the first with PLAIN_MOOD. Returns the
 * words for the voice and the feeling the next sentence starts from. `text`: as the model wrote it.
 */
export function withFeeling(text: string, mood = ""): { spoken: string; mood: string } {
  const spoken = spokenText(text);
  const tags = [...spoken.matchAll(/\[([a-z -]+)\]/g)].map((m) => ({ name: m[1]!, at: m.index! }));
  const feelings = tags.filter((t) => KNOWN.has(t.name) && !SOUNDS.has(t.name));
  const next = feelings.length ? feelings[feelings.length - 1]!.name : mood || PLAIN_MOOD;
  // A whisper is a manner already: "[warmly] [whispers]" would be two at once.
  const led = tags[0]?.at === 0 && (!SOUNDS.has(tags[0].name) || tags[0].name === "whispers");
  return { spoken: led || !shownText(spoken) ? spoken : `[${mood || PLAIN_MOOD}] ${spoken}`, mood: next };
}

/**
 * The note that teaches it (prompt.ts, every message that speaks, for a device whose voice makes the sounds: "VoiceTags").
 * Outside the stable block, which is at its budget.
 */
export const VOICE_NOTE = "You are heard, not read, so talk like a person with feelings, not a page. Feel the moment and let the voice carry it: "
  + "begin an answer with how you say it, in square brackets: [warmly], [happy], [excited], [delighted], [impressed], [playfully], [teasing], "
  + "[reassuring], [calm], [concerned], [sympathetic], [sad], [apologetic], [serious], [firm], [stern] when you tell them off, [thoughtful], [curious]; "
  + "and again wherever the feeling changes. Do this in every language exactly as in English: the bracketed names stay these English words, "
  + "while what you say is in their language, with its own warmth, humour and everyday turns of phrase, as someone who grew up speaking it would say it, never a translation "
  + "(\"[playfully] अरे, ये तो दो मिनट का काम है!\", \"[concerned] Uy, eso no pinta bien…\"). "
  + "Match them too: quick and light when they are, gentle when they are low. "
  + "Start with the answer itself, the way a friend who knows would: never open with a stock sound or phrase in any language (\"Hmm\", \"let me see\", "
  + "\"okay so\", \"well\", \"right\", \"great question\", \"sure\", \"got it\", \"अच्छा\", \"ठीक है\", \"bueno\", \"alors\"), nor with a reaction the "
  + "moment does not call for, and never begin two answers in a row the same way. "
  + "A thinking sound belongs only where you really are working something out, inside a sentence, and rarely. Take small pauses with … and "
  + "dashes, and make the sound a person would, where it is real: [chuckles], [laughs softly], [laughs], [sighs], [whispers]. One or two in a "
  + "sentence at most; with bad news or when they are upset, gentle and never a laugh. Never describe a feeling or a sound in words.";
