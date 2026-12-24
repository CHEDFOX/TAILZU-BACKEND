/**
 * WORDS THAT ASK FOR SOMETHING TO BE DONE, WHATEVER THE MODEL CALLED THEM, IN THE LANGUAGES PEOPLE SAY THEM IN.
 *
 *   sendSaid(words)   a messaging app or mail, and a word that sends: "给王经理发微信…", "田中さんにLINEで…送って", "envoie un mail à…"
 *   messageTo(words)  the plain order to tell somebody: "tell Riya I'm late", "message mom…", "mummy ko bolo ki…", "रिया को बता दो…"
 *   asked(words)      a question, by its mark or its first word
 *
 * The brain's model sometimes reads a request to act as small talk, most of all in Chinese and Japanese; then the answering model
 * says "sent" and nothing was. These rules hold it (askDecide/index.ts shape): a send said in so many words is a send, and money or a
 * delete (risk.ts) the model called chat is a task, which Ask asks about before it happens. A question is never one of these.
 *
 * WHO IS TOLD DECIDES. "Tell me what this email says" and "is mail mein kya likha hai bata do" name mail and a word that sends, and are
 * questions: a send goes to somebody else. A send is also trusted (its steps are not asked about again), so a question must not become one.
 */

/** A stem at the start of a word, in any script. */
const stems = (list: string[]): RegExp => new RegExp(`(?<!\\p{L})(?:${list.join("|")})`, "iu");
/** The same edges after a word, for scripts whose vowels are marks. */
const END = "(?![\\p{L}\\p{M}])";

/** The ways a message goes: the apps, mail, a text. */
const CHANNEL = new RegExp([
  "whats ?app", "telegram", "signal(?!\\p{L})", "messenger", "imessage", "(?<!\\p{L})sms(?!\\p{L})", "wechat", "kakao", "slack", "teams(?!\\p{L})",
  "(?<!\\p{L})e-?mail", "(?<!\\p{L})mail(?!\\p{L})", "gmail", "correo", "courriel", "текст", "телеграм", "ватсап", "почт", "واتساب", "تيليجرام", "رسالة", "بريد",
  "微信", "短信", "邮件", "郵件", "メール", "ライン", "카톡", "카카오톡", "메시지", "문자", "वॉट्सऐप", "व्हाट्सएप", "মেসেজ", "হোয়াটসঅ্যাপ", "வாட்ஸ்அப்", "மெசேஜ்",
].join("|"), "iu");
/** LINE the app is written in capitals, or said "on Line": "what this line means" is a line of text. */
const LINE_APP = /(?<![A-Za-z])LINE(?![A-Za-z])|\b(?:on|via|over) line\b/;
const channelSaid = (words: string): boolean => CHANNEL.test(words) || LINE_APP.test(words);

/** Words that send. "The text", "this message" is a thing to read, not an order. */
const NOUN = "(?<!(?:^|\\P{L})(?:the|this|that|these|those|an?|my|his|her|their|your|last|new|any|is|ye|yeh)\\s)";
const SEND = new RegExp([
  stems(["send", `${NOUN}text(?!\\p{L})`, `${NOUN}message(?!\\p{L})`, "tell", "dm(?!\\p{L})", `${NOUN}mail(?!\\p{L})`, "bhej", "bol do", "bata do",
    "envo?ie", "envía", "envia", "envíal", "manda", "mánda", "mande", "schick", "sende", "invia", "stuur", "gönder", "yaz(?!\\p{L})", "kirim", "tuma(?!\\p{L})",
    "отправ", "напиши", "пошли", "скажи", "أرسل", "ارسل", "ابعث", "قل ل", "পাঠা", "அனுப்ப", "보내", "전해"]).source,
  "发给", "发送", "发个", "发一", "发微信", "发短信", "发邮件", "告诉", "传给", "送って", "送る", "送信", "伝えて", "भेज",
].join("|"), "iu");

/** Told to them, not to somebody else: taken out before a word that sends is looked for. */
const TOLD_ME = new RegExp([
  "(?<!\\p{L})(?:tell|show|read|let)\\s+(?:me|us)(?!\\p{L})",
  `(?<!\\p{L})(?:mujhe|mujhko|mujh ko|hume|humein|hamein)\\s+(?:\\S+\\s+){0,2}?(?:bata|bol|dikha|suna)\\S*(?:\\s+(?:do|dena|dijiye))?${END}`,
  "告诉我", "告訴我", "скажи мне", "قل لي",
].join("|"), "giu");
/** "… bata do" with nobody named ("Riya ko … bata do") is told to them. */
const BATA = /(?<!\p{L})(?:bata|bol)\s+do(?!\p{L})/giu;
const SOMEBODY_KO = /(?<!\p{L})(?:(?!(?:mujh|hum|ham|is)\s)\p{L}+\s+ko|usko|unko|sabko)(?!\p{L})/iu;

// ---- the plain order to tell somebody ---------------------------------------------------------------------------

/** What comes before an order and is not part of it. */
const LEAD = /^(?:(?:hey|hi|ok(?:ay)?|x0|blip|xobe|please|pls|just|now|so|also|zara|arre|suno|(?:can|could|will|would) you)[\s,]+)+/iu;
const KIN = "mom|mum|mummy|mama|mommy|dad|daddy|papa|bhai|bhaiya|didi|dadi|nani|dada|nana|chacha|mausi|boss|him|her|them|everyone|everybody|"
  + "(?:my|our) (?:mom|mum|mother|dad|father|wife|husband|brother|sister|son|daughter|boss|manager|team|friend|friends|girlfriend|boyfriend|roommate|landlord|teacher|doctor|client|colleague)";
const KIN_FIRST = new RegExp(`^(?:${KIN})(?!['’]s)${END}`, "iu");
/** A name as it is written down. Not the first word of a sentence, nor X0 itself. */
const NAME_FIRST = /^(?!(?:X0|Blip|Xobe|Me|Us|The|This|That|These|Those|A|An|I|It|Is|What|How|Why|Which|Who|Where|When|If|All|Size|Box)(?!\p{L}))\p{Lu}\p{Ll}+(?!['’]s)/u;
const TELLS = /^(?:tell|text|message|msg|dm|whatsapp|e-?mail|mail|ping)\s+|^let\s+(?=.+\sknow(?!\p{L}))/iu;

/** "Email", "text" and "message" are things too, and what follows says so: one that came ("email Priya sent me about the trip", "Message Rahul
 *  ka aaya"), a part of a program or a trade ("WhatsApp Web", "Text Editor", "Email Marketing"), or something to be read or explained.
 *  A message that could be either ("message Rahul got the tickets") is left as the model read it. */
const CAME = new RegExp(`^(?:[Tt]ext|[Mm]essage|[Mm]sg|[Dd][Mm]|[Ww]hats[Aa]pp|[Ee]-?[Mm]ail|[Mm]ail|[Pp]ing)\\s+(?:[Mm]y\\s+|[Oo]ur\\s+)?[\\p{L}\\p{M}.'’-]+\\s+(?:(?:\\p{Lu}\\p{Ll}+|(?<=['’]s\\s+)\\p{L}+)\\s+)?(?:(?:has|had|just)\\s+)*(?:sent|wrote|shared|forwarded|gave|got|posted|texted|e-?mailed|mailed|messaged|replied|left|ne|ने)${END}`, "u");
/** …or named by whose it is, which an order may do as well ("email Rahul ka invoice bhejo"). */
const RECEIVED = new RegExp(`^(?:[Tt]ext|[Mm]essage|[Mm]sg|[Dd][Mm]|[Ww]hats[Aa]pp|[Ee]-?[Mm]ail|[Mm]ail|[Pp]ing)\\s+(?:[Mm]y\\s+|[Oo]ur\\s+)?[\\p{L}\\p{M}.'’-]+\\s+(?:(?:\\p{Lu}\\p{Ll}+|(?<=['’]s\\s+)\\p{L}+)\\s+)?(?:(?:has|had|just)\\s+)*(?:sent|wrote|shared|forwarded|gave|got|posted|texted|e-?mailed|mailed|messaged|replied|left|ne|ka|ke|ने|का|की|के)${END}`, "u");
const A_PRODUCT = /^(?:text|message|msg|dm|whatsapp|e-?mail|mail|ping)\s+(?:web|desktop|business|status|editor|marketing|queue|merge|wrap|address|box|body|subject|template|thread|threads|signature|format|formatting|field|size|group|groups|channel|client|server|automation|campaign|notifications?|list|bubble|broker|app|account|password|backup|storage|chat|chats|call|calls|settings?|encryption|bot|api|extension|filters?|rules?|history|scam|spam|etiquette|messages?|messaging)(?!\p{L})/iu;
const TO_READ = /(?<!\p{L})(?:summari[sz]e|read|explain|translate)\s+(?:it|this|that|out)(?:\s+(?:out|aloud|loud|to me|for me|please))*[\s.!]*$|(?<!\p{L})(?:samjhao|samjha do|padho|padh ?ke sunao|padh do|explain (?:karo|kar do)|summari[sz]e (?:karo|kar do))[\s.!]*$/iu;
const aboutOne = (w: string): boolean => RECEIVED.test(w) || A_PRODUCT.test(w) || (/^(?:text|message|msg|dm|whatsapp|e-?mail|mail|ping)\s/iu.test(w) && TO_READ.test(w));

/** Between "ko" and the verb only how it goes may stand: "Riya ko gift kya doon batao" asks them, and tells Riya nothing. */
const HOW_HI = "(?:(?:whats ?app|telegram|slack|sms|e-?mail|mail|text|message|msg|line|pe|par|mein|me|karke|se|ek|abhi|jaldi|zara|please|ye|yeh|bhi)\\s+){0,4}";
const VERB_HI = "(?:bolo|bol do|bol dena|batao|bata do|bata dena|bhejo|bhej do|bhej dena|(?:message|msg|whats ?app|text|e-?mail|mail|dm)\\s+(?:karo|kar do|kardo|kar dena|bhejo|bhej do|bhej dena))";
const KO = new RegExp(`(?:^|\\s)(?:(?!(?:mujh|hum|ham|is|raat|subah|shaam|din)\\s)[\\p{L}\\p{M}.]+\\s+ko|usko|unko|unhe|unhein|sabko)\\s+${HOW_HI}${VERB_HI}${END}`, "iu");
const HOW_DEVA = "(?:(?:वॉट्सऐप|व्हाट्सएप|मैसेज|मेसेज|मेल|ईमेल|पर|पे|में|एक|अभी|जल्दी|ज़रा|ये|यह|भी)\\s+){0,4}";
const VERB_DEVA = "(?:बोलो|बोल दो|बोल देना|बताओ|बता दो|बता देना|भेजो|भेज दो|भेज देना|(?:मैसेज|मेसेज|वॉट्सऐप|व्हाट्सएप|मेल|ईमेल)\\s+(?:करो|कर दो|कर देना))";
const KO_DEVA = new RegExp(`(?:^|\\s)(?:(?!(?:मुझ|हम|इस|रात|सुबह|शाम|दिन)\\s)[\\p{L}\\p{M}]+\\s+को|उसको|उनको|उसे|उन्हें|सबको)\\s+${HOW_DEVA}${VERB_DEVA}${END}`, "u");

export function messageTo(words: string): boolean {
  const w = words.trim().replace(LEAD, "");
  const t = TELLS.exec(w);
  if (t && !aboutOne(w)) {
    const who = w.slice(t[0].length);
    if (KIN_FIRST.test(who) || NAME_FIRST.test(who)) return true;
  }
  return KO.test(w) || KO_DEVA.test(w);
}

// ---- a question ---------------------------------------------------------------------------------------------------

const QUESTION = /[?？؟]\s*$/u;
/** Worded as one, for a recogniser that wrote no mark. "Is" only before an English word: in Hinglish it is "this" ("is mail ko … bhej
 *  do"). "Can you" and "kya aap … sakte ho" ask for the thing to be done, so they are not here. */
const ASKS_FIRST = new RegExp(
  "^(?:tell me |tell us )?(?:(?:what|whats|what's|why|how|hows|how's|which|who|whose|where)(?!\\p{L})|when (?:is|are|was|were|did|does|do|will|can|should)(?!\\p{L})|(?:does|do|did|was|were|are|should|can i|may i)\\s"
  + "|is (?:it|the|this|that|there|he|she|my|your|a|an)\\s|(?:kaise|kyun|kyon|kyu|kab|kahan|kaun|kitna|kitne|kitni)(?!\\p{L})|kya(?!\\p{L})(?!\\s+(?:tum|aap|tu)\\s.*\\bsak)"
  + `|(?:कैसे|क्यों|कब|कहाँ|कहां|कौन|कितना|कितने|कितनी)${END}|क्या${END}(?!\\s+(?:तुम|आप|तू)\\s.*सक))`, "iu");
/** Hindi asks how in the middle: "WhatsApp pe photo kaise bhejte hain", "फोटो कैसे भेजें". */
const HOW_TO_HI = new RegExp(`(?<!\\p{L})kaise\\s+(?:\\S+\\s+)?(?:bhej|send|message|mail|text|kar)|कैसे\\s+(?:\\S+\\s+)?(?:भेज|कर)`, "iu");

export function asked(words: string): boolean {
  const w = words.trim().replace(LEAD, "");
  return QUESTION.test(w) || ASKS_FIRST.test(w) || HOW_TO_HI.test(w);
}

export function sendSaid(words: string): boolean {
  if (asked(words)) return false;
  if (messageTo(words)) return true;
  if (CAME.test(words.trim().replace(LEAD, ""))) return false;
  const others = words.replace(TOLD_ME, " ");
  const rest = (SOMEBODY_KO.test(others) ? others : others.replace(BATA, " ")).trim();
  return !asked(rest) && channelSaid(words) && SEND.test(rest);
}
