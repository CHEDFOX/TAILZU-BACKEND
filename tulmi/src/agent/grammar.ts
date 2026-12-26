/**
 * THE FREE PATH: commands that need no model at all.
 *
 * "Scroll down", "go back", "undo", "press escape" and "open Slack" have one
 * meaning wherever they are said, so they are answered here, for nothing,
 * before anything is sent anywhere. The rule is that the WHOLE utterance has
 * to be the command once the padding is gone: fillers, a name it was called
 * by, "can you", "please". Anchoring both ends is what keeps "don't scroll
 * down" and "scroll down to the comments and reply" out of it; anything with
 * more in it than the command goes on to the resolver or the model.
 *
 * Also here: whether a run SHOWS or DOES, decided from its first words,
 * whether what they said with text selected is about that text, and whether
 * a question about a picture asks for the long answer.
 */
import type { AgentElement, AgentStepRequest } from "../../../shared/types/api.js";

/** The phone's two only reach the planner from its own Ask, which has no keys
 *  to press: every shortcut here is a computer's. */
export type Platform = AgentStepRequest["platform"];

/** An action the grammar settled, before risk is added. */
export interface GrammarAction {
  kind: "key" | "scroll" | "open";
  keys?: string;
  dir?: "up" | "down" | "left" | "right";
  app?: string;
}

/** Lowercase words, the punctuation commands never need gone. Keeps what a
 *  chord or a channel is spelled with: "+", "#", "@", "'" and ".". */
function plainWords(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}\s'#@+.-]/gu, " ")
    .replace(/(?<=\S)[.](?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A Hindi rule as commands are cleaned (NFKC): a letter with a dot under it is two characters there, so a "?" after one makes the dot optional. */
const hindi = (source: string) => new RegExp(source.normalize("NFKC"), "u");

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const HEAD_FILLER = /^(?:u+m+|u+h+|uhm+|e+r+m*|h+m+|ok(?:ay)?|so|well|hey|hi|yo|alright|and|now|just|please|pls|kindly|actually)\b[\s,]*/;
const HEAD_ASK = /^(?:can you|could you|would you|will you|can u|could u|i want you to|i'd like you to|i need you to|go ahead and)\b\s*/;
const TAIL = /\s*\b(?:please|pls|thanks|thank you|for me|now|right now|quickly|okay|ok|again)$/;

/**
 * What they said with the padding gone, for matching: "Hey Tailzu, um, can
 * you scroll down please?" is "scroll down". `names` are the names it
 * answers to (its own, and the one they gave it).
 */
export function commandText(said: string, names: string[] = []): string {
  let s = plainWords(said);
  // Longest first, so "x0 bot" goes whole rather than leaving "bot" behind "x0".
  const named = names.map((n) => plainWords(n)).filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRe);
  const NAME = named.length ? new RegExp(`^(?:${named.join("|")})\\b[\\s,]*`) : null;
  for (let i = 0; i < 8; i++) {
    const before = s;
    s = s.replace(HEAD_FILLER, "").replace(HEAD_ASK, "");
    if (NAME) s = s.replace(NAME, "");
    s = s.replace(TAIL, "").trim();
    if (s === before) break;
  }
  return s;
}

/**
 * A question or a request to be shown, by its first words. Questions in
 * English open with the question; in Hinglish the question word comes late,
 * so those are found anywhere. A question mark after a sentence that does not
 * open as a polite request counts too. When in doubt this says "show", which
 * is the safe side: a show run never acts.
 */
/** Said in Hinglish as an order, the verb last ("isko chhota kar do"), or given to be passed on ("Rahul ko bolo kitne baje aana hai"): a question word in it asks nothing. */
const ORDERED_HI = String.raw`\b(?:(?:kar|bhej|likh|bhar|daal|dal|laga|hata|mita|bana|badal|khol|chala|rakh|bol) ?(?:do|de|dena|dijiye)|karo|kijiye|bhejo|likho|bharo|daalo|dalo|lagao|hatao|banao|badlo|kholo|chalao|dabao|bolo|poo?ch(?:h?o| ?lo| ?na)|(?!(?:mujhe?|hum(?:e|ein)?|hame)\b)[a-z]+ ko (?:bata ?(?:o|do|dena)|(?:(?:message|mail|text) )?(?:bol|keh|bata|kar|bhej|likh)na(?! (?:chahiye|padega|theek|sahi|hai kya))))\b`;
/** The same in Hindi letters. (JavaScript's \b knows Latin letters alone.) */
const ORDERED_DEV = String.raw`(?:कर|भेज|लिख|लगा|हटा|मिटा|बना|खोल|चला|रख|बोल|डाल) ?(?:दो|देना|दीजिए)|करो|कीजिए|भेजो|लिखो|लगाओ|हटाओ|बनाओ|खोलो|चलाओ|बोलो|डालो|पूछो|पूछ लो|(?!(?:मुझे?|हमें?|हम) )\S+ को बता ?(?:ओ|दो)`;
const DEV_END = String.raw`(?![\p{L}\p{M}])`;
/** Opens as something to send, or to put in another language, with who or what after it ("message Rahul kitne baje milna hai"); not what is asked of
 *  one ("message kitne baje aaya", "email id kya hai"). */
const SENT = String.raw`(?:message|msg|text|whatsapp|e-?mail|mail|dm|reply|translate) (?!(?:kya|kais[aeiy]|kahan?|kidhar|kab|kyun?|kaun|kis\S*|kitn\S*|ka|ki|ke|ko|me|mein|main|se|pe|par|aaya|aayi|hai|size|box|app|id|number|inbox|folder|file|colou?r|font|message|group|status|web|address|limit|button)\b)\S+ `;
/** "Is" and "are" open an English question, and are "this" and "hey" in Hinglish: "is photo ko hata", "are yaar band kar". */
const IS = String.raw`is(?! (?:\S+ ){1,3}(?:ko|ka|ki|ke|pe|par|me|mein|se)\b)(?!.*(?:${ORDERED_HI}|\b(?:kar|hai|hain)\b))`;
const ARE = String.raw`are(?! (?:you|u) able to\b)(?! (?:bhai|yaar|yar|baba|haan|nahi|suno|ye|yeh|isko|ise|mer[ae]|are)\b)(?!.*(?:${ORDERED_HI}|\b(?:kar|hai|hain)\b))`;
const SHOW_OPENING = new RegExp(String.raw`^(?:where|how|what|whats|what's|why|which|who|whose|when|${IS}|${ARE}|was(?! (?:wondering|hoping|thinking)\b)|were|isn't|aren't|wasn't|weren't|does|doesn't|do i|do you|do we|do they|did|didn't|has|hasn't|(?:will|would)(?= (?:it|he|she|they|we|i|this|that|these|those|the|there|my|our|his|her|their|an?|any)\b)|any(?! (?:chance|way)\b)|can i|could i|should|shouldn't|am i|show me|point|find|locate|explain|tell me|help me (?:find|understand|decide|choose|pick)|i can'?t find|i cannot find|i don'?t see|i do not see|look for|wheres|where's|hows|how's)\b`);
/**
 * A question asked with "kya": it opens the question ("kya ye sahi hai"), closes it ("ye sahi hai kya", "aaya kya") or stands before what is asked
 * ("isme kya likha hai"); and one that asks what they should do ("lena chahiye", "kharid lu"). Not what is asked of Ask itself ("kya tum
 * chrome khol sakte ho", "khol doge kya"), and not words to be played, typed or sent ("play kya baat hai").
 */
const NOT_KYA = String.raw`(?!(?:play|type|google|search|send|write|ask|tell(?! me)) )(?!${SENT})(?!.*(?:${ORDERED_DEV})${DEV_END})`;
const KYA = [
  String.raw`^${NOT_KYA}(?:kya|क्या) (?!(?:tum|aap|tu|तुम|आप|तू) )`,
  String.raw`^${NOT_KYA}(?!.*(?:\b(?!ho)\w+og[ei]|\bsak\w+(?: ho)?|ोगे|ोगी|सकते(?: हो| हैं)?|सकती(?: हो| हैं)?) (?:kya|क्या)$).* (?:kya|क्या)$`,
  String.raw`^${NOT_KYA}.*(?:\bkya|क्या) (?!(?:tum|aap|tu|तुम|आप|तू) )(?:.* )?(?:(?:hai|hain|tha|thi|the|hoga|hogi|rahega|rahegi|hua|hui|chahiye|likha|bola|matlab)\b|है|हैं|था|थी|थे|होगा|होगी|रहेगा|रहेगी|हुआ|हुई|चाहिए|लिखा|बोला|मतलब)`,
  String.raw`^${NOT_KYA}.*(?:\b(?:len[aie]|karn[aie]|jan[aie]|den[aie]|rakhn[aie]|bechn[aie]|kharidn[aie]|pehenn[aie]|chhodn[aie]) chahiye\b|(?:लेन|करन|जान|देन|रखन|बेचन|ख\u093C?रीदन|छोड\u093C?न|पहनन)[ाेी] चाहिए|\bkharid(?:u|un|oon| ?lu| ?lun| ?loon)\b|ख\u093C?रीद(?:ूँ|ूं| ?लूँ| ?लूं))`,
].join("|");
/** "What is it like" and "how much": asked, unless an order ends the sentence ("kitni sheets hain sabko ek mein merge kar"). */
const HOW_MUCH = String.raw`^${NOT_KYA}(?!.*\b(?:kar|likh)$).*?(?:\b(?:kais[ai]|kitn[aei])\b|कैस[ीा]|कितन[ाेी])`;
const SHOW_ANYWHERE = new RegExp(String.raw`^(?!.*${ORDERED_HI})(?:(?:${KYA})|(?:${HOW_MUCH})|.*?(?:\b(?:kahan|kahaan|kaha|kidhar|kaise|kyun|kyu|kaun s[aie]|kauns[aie]|kya (?:\S+ ){0,4}(?:kar[ue]n?|karoon|bolu|bolun|likhu|likhun|pehnu|pehnun|lu|lun|loon|khau|khaun))\b|कहाँ|कहां|किधर|कैसे|क्यों|कौन स[ाेी]))`, "u");
// "Hey X0 Bot, could you…": a name of two words, the second "bot", is still the name. "Why don't you send it…" and "how about we…" ask for it as
// "could you" does, and so does a change suggested: "what if we made the heading bigger", "how about making it blue", "can I get this in dark mode".
// A thing supposed is a question about it, and never leave to do it: "what if you delete this folder", "what if we remove the battery".
const CHANGED = "(?:make|made|making|try|tried|trying|change|changed|changing|add|added|adding|switch|switched|switching|swap|swapped|swapping|replace|replaced|replacing|shorten|shortened|shortening|align|aligned|aligning|cent(?:er|re)(?:ed)?|cent(?:er|r)ing)";
const SUGGESTED = "(?:move|moved|moving|remove|removed|removing|put|putting|use|used|using|turn|turned|turning|set|setting|cut|cutting|crop|cropped|cropping|delete|deleted|deleting)";
const DONE_FOR_THEM = "(?:open|send|write|draw|show|tell|find|search|check|book|play|type|reply|fix|do|go|fill|explain|summari[sz]e|translate|call|remind|schedule|create|give|read|start|close|make|try|change|add|move|remove|put|use|turn|set|cut|crop|switch|replace|delete|shorten|align|cent(?:er|re))";
const SAME_IN = "(?:in|as) (?:(?:a|an|the|my|\\w+) )?(?:mode|theme|format|font|pdf|word|excel|bold|italics?|caps|capitals|english|hindi|hinglish|tamil|telugu|bengali|marathi|gujarati|kannada|malayalam|punjabi|urdu|spanish|french|german|bullets?|points?|bullet points|table|one line|short|black|white|blue|red|green|yellow|orange|purple|pink|gr[ae]y)";
const SUGGESTION = `(?:how about (?:(?:we|you|u)\\s+)?(?:just |also )?(?:${CHANGED}|${SUGGESTED})\\b|(?:what if|why don'?t) we\\s+(?:just |also )?${CHANGED}\\b|why don'?t (?:you|u)\\s+(?:just |also |please )?${DONE_FOR_THEM}\\b|can (?:i|we) (?:get|have) (?:this|it|that|these|them) ${SAME_IN}\\b(?!.*\\b(?:size|shop|store|stock)\\b))`;
const POLITE_REQUEST = new RegExp(`^(?:\\W*)(?:hey\\s+\\S+(?:\\s+bot)?[\\s,]+)?(?:please\\s+)?(?:(?:can|could|would|will) (?:you|u)\\b|${SUGGESTION})`, "i");
/** The same as commandText leaves them ("could you" is gone by then): a change suggested, which opens like a question and orders. */
const SUGGESTS = new RegExp(`^${SUGGESTION}`);

/** The rules above as the desktop's own copy of them takes them (resolver.js, via the bootstrap's
 *  desktop.agent.grammar), so the two are one source and cannot drift. */
export const GRAMMAR_RULES = {
  headFiller: HEAD_FILLER, headAsk: HEAD_ASK, tail: TAIL,
  showOpening: SHOW_OPENING, showAnywhere: SHOW_ANYWHERE, politeRequest: POLITE_REQUEST,
} as const;

/**
 * WORDS ASKED FOR, NOT A TASK: "write me a poem about rain", "give me three names for a cat", "make up a story". These want words back,
 * and on a computer with no text box waiting for them the answer is the words, said in the card — not the planner hunting for a field to
 * type them into (it put a poem into a document's Title field). Things that are SENT — an email, a message, a reply, a post — are not
 * here: writing one is a task. A place named ("here", "in this", "into the doc") keeps it a task too: they said where it goes.
 */
const WORDS_ASKED = /^(?:write|compose|draft|make up|give me|generate|create|come up with|think of|suggest|tell me)\b.*\b(?:poem|poems|story|stories|joke|jokes|essay|summary|haiku|limerick|song|lyrics|paragraph|quote|quotes|names?|ideas?|recipe|speech|riddle|facts?|definition|explanation|slogan|tagline|caption|toast|wish(?:es)?|list)\b/;
/** The same as it is said in Hinglish and Hindi, the verb last: "barish par ek kavita likho", "ek joke sunao". A song is words only when
 *  it is to be written or named: "ek gaana suna do" is to play one. "Taxes naam ka folder bana do" asks for a folder. */
const WORDS_ASKED_HI = [
  // A name written or given is given to something ("certificate pe Rahul ka naam likh do"), and a list made is kept somewhere; told or thought of, they are the answer.
  /\b(?:(?:names?|naam)(?! (?:se|ka|ki|wal[aei])\b)|list)\b.*\b(?:batao|bata ?do|sujhao|soch(?:o| ?do))(?: (?:yaar|bhai|na|ji))*$/,
  /\b(?:poems?|kavita|shayari|sher|stor(?:y|ies)|kahani|jokes?|chutkula|chutkule|essay|nibandh|lyrics|ideas?|recipe|speech|slogan|caption)\b.*\b(?:likho|likh ?do|likhiye|sunao|suna ?do|batao|bata ?do|soch(?:o| ?do)|bana(?:o| ?do)|de ?do)(?: (?:yaar|bhai|na|ji))*$/,
  // A list only somebody who knows could make: "top 10 movies ki list de do", "trip ke liye packing list bana do".
  /(?:\b\d+ .*\bki|\bke liye\b.*) list (?:bana(?:o| ?do)|de ?do|likho|likh ?do)(?: (?:yaar|bhai|na|ji))*$/,
  /\b(?:song|gaana|gana)\b.*\b(?:likho|likh ?do|likhiye|batao|bata ?do|soch(?:o| ?do))(?: (?:yaar|bhai|na|ji))*$/,
  hindi("(?:कविता|शायरी|कहानी|चुटकुला|चुटकुले|निबंध|आइडिया|रेसिपी|भाषण).* ?(?:लिखो|लिख दो|लिखिए|सुनाओ|सुना दो|बताओ|बता दो|सोचो|बनाओ|बना दो|दे दो)(?: (?:यार|भाई|ना|जी))*$"),
  hindi("(?:नाम(?! (?:से|का|की|वाल[ाेी])(?: |$))|सूची|लिस्ट).* ?(?:बताओ|बता दो|सोचो|सुझाओ)(?: (?:यार|भाई|ना|जी))*$"),
  hindi("(?:गाना|गीत).* ?(?:लिखो|लिख दो|लिखिए|बताओ|बता दो|सोचो)(?: (?:यार|भाई|ना|जी))*$"),
];
/**
 * …and not when somebody else is to have them ("Priya ko guest list de do": a message), when they go into something ("form me mera naam
 * likh do"), or when they are read off the person's own things ("mere unread emails ki list bana do"): those are done, not answered.
 * "Beti ko sulane ke liye kahani sunao" is still a story.
 */
const NOT_WORDS_HI = [
  /\b(?:youtube|netflix|audible|spotify|hotstar|prime video|kindle|amazon|insta(?:gram)?|facebook) (?:me|mein|pe|par)\b(?! (?:post|dalne|daalne|likhne))|\b(?:khol(?:o| ?do)|bhej ?(?:o|do)) aur\b|\baur\b.*\b(?:bhej|post|save|daal|dal|mail)\b/,
  hindi("(?:यूट्यूब|नेटफ्लिक्स|स्पॉटिफाई|हॉटस्टार) (?:में|पर|पे)(?= |$)"),
  /\b(?!(?:mujh|hum|ham|mere|mer[ai]|is|us|raat|subah|shaam|sham|din|dopahar)\b)[a-z]+ ko\b(?! \w+n[ea] (?:ke liye|wal[aei])\b)|\b(?:sab|us|un)ko\b/,
  /\b(?:form|field|column|row|slide|subject(?: line)?|title|header|heading|bio|profile|status|post|comment|e?-?mail|message|msg|reply|textbox|search bar|insta|fb|story)(?: (?:\d+|[a-z]))? (?:me|mein|main|pe|par)\b/,
  /\b(?:mer[aei]|apn[aei]) (?:pur[aei] |poor[aei] )?(?:naam|name)\b/,
  /\b(?:e?-?mails?|mails|messages|files?|folders?|contacts?|photos|screenshots?|downloads?|tabs|links|apps|orders?|invoices?|bills?|meetings?|events?|tasks?|reminders?|notifications?|documents?|pdfs?)(?: \w+){0,2} (?:ki|ke|ka) (?:ek )?(?:list|naam|names?)\b/,
  hindi("(?<![\\p{L}\\p{M}])(?!(?:मुझ|हम|इस|उस|रात|सुबह|शाम|दिन|दोपहर) )[\\p{L}\\p{M}]+ को(?! [\\p{L}\\p{M}]+न[ेा] (?:के लिए|वाल[ाेी]))(?= |$)"),
  hindi("(?:फ़?ॉर्म|फ़?ील्ड|कॉलम|स्लाइड|टाइटल|बायो|प्रोफ़?ाइल|स्टेटस|पोस्ट|कमेंट|ईमेल|मेल|मैसेज|मेसेज) (?:में|पर|पे)(?= |$)"),
  hindi("(?:मेरा|अपना) (?:पूरा )?नाम(?= |$)"),
  hindi("(?:ईमेल्?स?|मेल्?स?|मैसेज|मेसेज|फ़?ाइल(?:ें|ों|्स)?|फ़?ोल्डर|फ़?ोटो|डाउनलोड्?स?|टैब्?स?|लिंक्?स?|ऐप्?स?|मीटिंग्?स?|टास्क|बिल)(?: [\\p{L}\\p{M}]+){0,2} (?:की|के|का) (?:एक )?(?:लिस्ट|सूची|नाम)(?= |$)"),
];

/** …nor in English when more is to be done with them ("write a poem and email it to mom"), when they name what is made ("create a folder named
 *  recipe"), or when they are gathered from the person's own things ("create a list of my unread emails"). */
const NOT_WORDS = [
  /\b(?:and|then)\b.*\b(?:e-?mail|mail|send|post|share|text|message|dm|tweet|publish|save|paste|put|upload|print|whatsapp|forward|add|set|insert) (?:it|them|this|that|to|on|in|as)\b|\band (?:post|send|share|tweet|publish|save|print|e-?mail) ?(?:it|them)?$/,
  /^(?:create|generate|make)\b.*?\b(?:folder|file|column|row|table|spreadsheet|sheet|playlist|channel|group|board|repo|function|component|button)\b/,
  /\blist (?:called|named|titled|on)\b|\breading list$|^write an? (?:\w+ )?(?:function|script|test|class|method|component|comment)\b/,
  /\blist of (?:all |every )?(?:(?:my|the|our) )?(?:(?:open|unread|recent|new|old) )?(?:e-?mails?|files?|folders?|tabs|messages|contacts|photos|screenshots|downloads|apps|meetings|events|invoices|bills|orders|tasks|reminders|notes)\b/,
];

/** Apps people name as the place something is, or should go: "in Word", "on Slack", "to my Keep". Only read after such a word, so a name
 *  that is also an everyday one ("word", "pages", "keep") is safe here. */
export const PLACE_APPS = "(?:(?:google|microsoft|ms|apple|adobe) )?(?:word|excel|powerpoint|onenote|outlook|teams|notes?|notepad(?:\\+\\+)?|sticky notes|notion|keep|docs?|sheets?|slides?|gmail|drive|slack|whatsapp|telegram|discord|messenger|evernote|obsidian|bear|craft|pages|keynote|numbers|trello|asana|jira|todoist|reminders|calendar|canva|figma|photoshop|illustrator|premiere(?: pro)?|after effects|blender|autocad|paint|vs ?code|visual studio code|cursor|chrome|safari|edge|firefox|linkedin|instagram|facebook|twitter|reddit|youtube|spotify|obs|capcut|davinci resolve|zoom|github)";
const OF_THEIRS = "(?:(?:my|the|a|an|this|that|our|new|blank) )*";
/** …and what comes after such a name when it is the place, not the start of something else ("an essay on word problems"). */
const PLACE_ENDS = "(?=$| (?:and|then|for|about|called|named|titled|with|so|app|document|doc|file|please|now)\\b)";
const IN_APP = new RegExp(`\\b(?:in|into|on|onto|inside|using) ${OF_THEIRS}${PLACE_APPS}${PLACE_ENDS}|\\bto (?:my |the |our |a |google |microsoft )+${PLACE_APPS}${PLACE_ENDS}|\\bto (?:gmail|slack|whatsapp|telegram|discord|notion|trello|evernote|onenote|linkedin|instagram|facebook|twitter)${PLACE_ENDS}`);
/** Hinglish and Hindi, the place before its word: "notes me", "excel mein", "वर्ड में". */
const IN_APP_HI = new RegExp(`\\b${PLACE_APPS} (?:me|mein|main|pe|par|ko)\\b`);
const IN_APP_DEVANAGARI = hindi("(?:वर्ड|एक्सेल|नोट्स|नोटपैड|नोशन|डॉक्स?|शीट्स?|जीमेल|स्लैक|व्हाट्सए?ऐ?प|कीप|पावरपॉइंट) (?:में|पर|पे|को)");
/** An app of theirs named as the place ("in Word", "notes me"), in words already cleaned. */
export const namesAnApp = (clean: string): boolean => IN_APP.test(clean) || IN_APP_HI.test(clean) || IN_APP_DEVANAGARI.test(clean);

/** A place that is not an app. "In the" is one unless what follows is part of what is asked for: "a poem in the style of Ghalib". */
const PLACE_NAMED = new RegExp(`\\b(?:here|in (?:this|it|my)|in the (?!style|voice|tone|manner|form of|words|rain|dark|world|sky|sea|city|mountains?|forest|future|past|night|morning|language)|into|reply|respond|type it|paste|(?:in|on|to) ${OF_THEIRS}(?:documents?|spreadsheet|file|folder|calendar|cell|field|text box|chat|deck|presentation|clipboard|whiteboard|to-?do list|shopping list))\\b|\\b(?:yahan|yahaan|yaha|is(?:me|mein| me| mein)|(?:doc|document|file|chat|box|cell) (?:me|mein|pe|par))\\b`);
const PLACE_NAMED_HI = hindi("यहाँ|यहां|इसमें|इस में|(?:फ़?ाइल|डॉक्यूमेंट|चैट|बॉक्स) (?:में|पर)");

/** Words asked for, with no place named for them (WORDS_ASKED above). The caller also checks no text box is waiting. */
export function wantsWords(said: string, names: string[] = []): boolean {
  const clean = commandText(said, names);
  return ((WORDS_ASKED.test(clean) && !NOT_WORDS.some((re) => re.test(clean))) || (WORDS_ASKED_HI.some((re) => re.test(clean)) && !NOT_WORDS_HI.some((re) => re.test(clean))))
    && !PLACE_NAMED.test(clean) && !PLACE_NAMED_HI.test(clean) && !namesAnApp(clean);
}

const TO_THEM = "(?:to\\s+)?(?:him|her|them|this|that|it|these)|back|here|now";
const REPLY_ASKED = new RegExp(`\\b(?:what|how)\\s+(?:(?:should|shall|do|can|could|would|must)\\s+(?:i|we)|to)\\s+(?:(?:say|reply|respond)(?=\\s*[?.!]*$|\\s+(?:to|${TO_THEM})\\b)(?!\\s+(?:that|this|it)\\s+in\\b)|(?:answer|write|text|tell|message)\\s+(?:back|him|her|them|this)\\b(?!\\s+(?:about|if|whether)))`
  + "|\\b(?:suggest|give me|help me(?: with| write)?|write|draft)\\s+(?:a |an |the |some |my )?(?:\\w+ )?(?:reply|replies|response|respond)\\b(?! code)"
  + "|\\b(?:kya|kaise|kaisa)\\s+(?:bol(?:u|un|oo|oon)|kah(?:u|un|oo|oon)|likh(?:u|un|oo|oon)|(?:reply|jawa?a?b|answer|respond)\\s+(?:kar(?:u|un|oo|oon)|d(?:u|un|oo|oon)))\\b", "i");
const REPLY_ASKED_HI = hindi("क्या (?:बोलूँ|बोलूं|बोलू|कहूँ|कहूं|लिखूँ|लिखूं|जवाब दूँ|जवाब दूं|रिप्लाई करूँ|रिप्लाई करूं)|(?:कैसे|क्या) (?:जवाब|रिप्लाई)");
/** The words to send, asked for: "what should I say to this", "kya reply du", "how do I respond". */
export function asksForReply(said: string): boolean {
  const clean = commandText(said);
  return REPLY_ASKED.test(clean) || REPLY_ASKED_HI.test(clean);
}

/**
 * THEY ASKED TO SEE ASK'S CARD: "show me the card", "open the card", "put it on the card", "show it on screen", "card dikhao".
 * A device that keeps the card closed (CardOnDemand) is sent the card at once, before any model (run.ts): the planner was
 * found answering "I can't show a card here" when asked exactly this. Another kind of card named (a credit card, a SIM card, a
 * Trello card) is not Ask's.
 */
const CARD_WANTED = [
  /\b(?:show|open|bring up|pull up|put up|display|see)\b(?:\s+[\w']+){0,3}?\s+(?:the|your|ask'?s|that|this|a)\s+card\b/,
  /\b(?:show|open|bring up|pull up|put up|display|see)\b(?:\s+[\w']+){0,2}?\s+(?:text|answer|answers|written|words|ask'?s|chat)\s+card\b/,
  /\b(?:show|put|write|display|keep|give)\b(?:\s+[\w']+){0,4}?\s+on\s+(?:the\s+|your\s+|a\s+|my\s+)?(?:card|screen)\b/,
  /\bcard\s+(?:dikhao|dikha\s*do|kholo|khol\s*do)\b/,
];
const OTHER_CARD = /\b(?:wedding|invitation|flash|index|score|credit|debit|gift|sim|business|visiting|id|sd|memory|graphics|video|sound|report|trello|playing|greeting|birthday|boarding|loyalty|key|bank|atm|aadhaar|pan|ration|metro)\s+card\b/;
export function wantsCard(said: string, names: string[] = []): boolean {
  const clean = commandText(said, names);
  return CARD_WANTED.some((re) => re.test(clean)) && !OTHER_CARD.test(clean);
}

/**
 * HOW ASK ITSELF SHOULD BEHAVE, SAID TO IT: "don't speak, just show me the text", "make it bigger", "talk to me again",
 * "smaller". Sent to the device as generic `ui` events (run.ts), which Ask's pages carry out (TAILZU-DESKTOP
 * src/agent/guide/ui.js): so a new command of this kind is this file and those pages, never an app release.
 *   voice  { off }     no voice (its answers written on the card) / its voice again
 *   text   { step }    the card's words a size bigger (1), smaller (-1), or back to normal (0)
 *   card              the card open
 * A voice turned off also opens the card: written is the only way the answer can be had then.
 */
export type UiCommand = { act: "voice"; off: boolean } | { act: "text"; step: 1 | -1 | 0 } | { act: "card" };

/** What is known of the moment these words were said in, for a word that could mean Ask or the app in front. */
export interface AskMoment {
  /** Ask has just answered on its card (cardAnswered below): "bigger" alone is then the card's words. */
  answered?: boolean;
}

/**
 * Has Ask just answered them on its card, with nothing else in hand? The conversation's last turn was a question it answered (after
 * "make the logo bigger", "bigger" is still the logo), and no text is selected in the app.
 */
export function cardAnswered(req: Pick<AgentStepRequest, "thread" | "threadKept" | "screen">, names: string[] = []): boolean {
  const last = req.thread?.at(-1);
  if (req.threadKept || !last?.answered?.trim() || req.screen.selection?.trim()) return false;
  return modeOf(last.asked, names) === "show" || wantsWords(last.asked, names);
}

/** Not Ask being told: "I don't speak French", "tell Rahul to be quiet". */
const NOT_ASK = "(?<!\\b(?:i|we|he|she|they|who|people|him|her|them|us)\\s(?:to\\s)?)(?<!(?<!\\byou\\s)\\bto\\s)";
/** Not about its voice: "don't talk to him", "stop talking about it", "don't speak Hindi". */
const NOT_VOICE = "(?!\\s+(?:to (?!me\\b)|with|about|(?:in )?(?:hindi|english|hinglish|spanish|french|german|marathi|tamil|telugu|bengali|gujarati|punjabi|urdu|arabic|japanese|chinese)\\b))";
const VOICE_OFF = new RegExp(`${NOT_ASK}(?:\\b(?:don'?t|do not|dont|stop|no more|quit)\\s+(?:speak(?:ing)?|talk(?:ing)?|reading (?:it )?(?:out|aloud)|saying (?:it|things|anything) (?:out loud|aloud))\\b(?:\\s+(?:out loud|aloud|to me))?${NOT_VOICE}|\\b(?:be quiet|keep quiet|stay quiet|quiet please|shut up|go silent|be silent)\\b)|\\b(?:silent mode|mute (?:yourself|your voice|the voice)|no voice|without (?:the |your |any )?voice|voice off|turn (?:off|down) (?:the |your )?voice|switch off (?:the |your )?voice|text only|only text|just text|in text only|mat bolo|chup raho|bolna band (?:karo|kar do))\\b`);

/** What a size is of: Ask's own words by any of these, or the bare "it" and "the text", which need a reason (sized, below). */
const SIZED = "(?:it|that|text|everything|them|(?:the|your|its|this)(?: (?:card(?:'s)?|answers?|responses?|repl(?:y|ies)|text|words?|font|letters|writing|size))+)(?: (?:on|in|of) (?:the|your) (?:card|answers?|responses?))?";
const SIZE_HI = "(?:(?:card|text|font|jawab|answer)(?: (?:ko|ka|ke|ki|text|font|size))* )?(?:(?:thod[aei]|aur|zara) )*";
const KARO = "(?:karo|kar ?do|kijiye|kar ?dijiye)";
/** Bigger, smaller, as it was: about Ask's own words only when `sized` says so. */
const SIZE_RULES: Array<[RegExp, UiCommand]> = [
  [new RegExp(`\\b(?:make|turn|set|put)\\s+${SIZED}\\s+(?:a (?:bit|little) |much )?(?:bigger|larger|huge|large)\\b|\\b(?:bigger|larger) (?:text|font|words|letters|card)\\b|\\b(?:increase|enlarge) ${SIZED}(?: size)?(?= |$)|\\bzoom in(?: on (?:the|your) (?:card|answers?|text))?\\b|\\b(?:text|font) (?:size )?(?:up|bigger)\\b|\\b${SIZE_HI}bad[aei] ${KARO}\\b|^(?:a (?:bit|little) |much )?(?:bigger|larger)$`), { act: "text", step: 1 }],
  [new RegExp(`\\b(?:make|turn|set|put)\\s+${SIZED}\\s+(?:a (?:bit|little) |much )?(?:smaller|tiny|small)\\b|\\bsmaller (?:text|font|words|letters|card)\\b|\\b(?:decrease|reduce|shrink) ${SIZED}(?: size)?(?= |$)|\\bzoom out(?: (?:on|of) (?:the|your) (?:card|answers?|text))?\\b|\\b(?:text|font) (?:size )?(?:down|smaller)\\b|\\b${SIZE_HI}(?:chh?ot[aei]) ${KARO}\\b|^(?:a (?:bit|little) |much )?smaller$`), { act: "text", step: -1 }],
  [/\b(?:normal|regular|default|original) (?:text |font )?size\b|\breset (?:the |your )?(?:card(?:'s)? )?(?:text|font|size|zoom)(?: size)?\b/, { act: "text", step: 0 }],
  [hindi("(?:(?:कार्ड|जवाब|टेक्स्ट|फ़?ॉन्ट)(?: (?:को|का|के|की|टेक्स्ट|साइज़?))* )?(?:थोड़?[ाीे] |और |ज़?रा )*बड़?[ाीे] (?:करो|कर दो|कीजिए)"), { act: "text", step: 1 }],
  [hindi("(?:(?:कार्ड|जवाब|टेक्स्ट|फ़?ॉन्ट)(?: (?:को|का|के|की|टेक्स्ट|साइज़?))* )?(?:थोड़?[ाीे] |और |ज़?रा )*छोट[ाीे] (?:करो|कर दो|कीजिए)"), { act: "text", step: -1 }],
];
const UI_RULES: Array<[RegExp, UiCommand]> = [
  [VOICE_OFF, { act: "voice", off: true }],
  [/\b(?:speak again|talk again|start (?:speaking|talking) again|talk to me again|speak to me again|voice on|turn (?:on|up) (?:the |your )?voice|switch on (?:the |your )?voice|unmute(?: yourself)?|use (?:your|the) voice(?: again)?|read (?:your answers|it) (?:out|aloud)(?: again)?|bol ke batao|bolo phir se)\b/, { act: "voice", off: false }],
  ...SIZE_RULES,
  [/\b(?:show|give|write|put)\b(?:\s+[\w']+){0,4}?\s+(?:in|as) (?:text|writing)\b|\b(?:write it|written) (?:down|out)\b/, { act: "card" }],
];

/** Ask's own part, by name: the card, the answer, "your text", Blip. */
const ASKS_OWN = /\b(?:card|yourself|jawab|(?:your|the|this) (?:answers?|responses?|repl(?:y|ies))|your (?:text|font|words?|letters|writing|size)|blip|xobe|x0|ask's)\b/;
const ASKS_OWN_HI = hindi("कार्ड|जवाब|ब्लिप");
/** The words name a part of Ask (never another kind of card, nor a card in an app they name: "make the card bigger in Figma"). */
function namesAsk(clean: string, names: string[]): boolean {
  if (OTHER_CARD.test(clean) || namesAnApp(clean)) return false;
  return ASKS_OWN.test(clean) || ASKS_OWN_HI.test(clean) || names.some((n) => { const p = plainWords(n); return !!p && ` ${clean} `.replace(/'s /g, " ").includes(` ${p} `); });
}

/** What they said, lower case and plain, before the tidying that drops "again" and "please" from the end. */
const plainOf = (said: string) => said.toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{M}\p{N}'\s]+/gu, " ").replace(/\s+/g, " ").trim();
/**
 * The commands about Ask itself in what was said, in the order they were said; none, when there are none.
 *
 * A size ("zoom in", "make it bigger", "smaller") is as often the page's or the picture's in the app in front, and there it is the
 * grammar's key or the planner's work. It is Ask's only with a reason: Ask's own part is named, the same breath has another command
 * about Ask ("don't speak, show it in text, make it bigger"), or Ask has just answered on its card (`now.answered`).
 */
export function uiCommands(said: string, names: string[] = [], now: AskMoment = {}): UiCommand[] {
  const clean = commandText(said, names), plain = plainOf(said);
  const found: Array<[number, UiCommand]> = [];
  for (const [re, c] of UI_RULES) { const m = re.exec(plain) ?? re.exec(clean); if (m) found.push([m.index, c]); }
  // After an answer "zoom in" is still the app's: nobody zooms a card.
  const sized = namesAsk(clean, names) || found.some(([, c]) => c.act !== "text") || (now.answered === true && !/\bzoom\b/.test(clean));
  const out = found.filter(([, c]) => c.act !== "text" || sized).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
  if (out.some((c) => c.act === "voice" && c.off) && !out.some((c) => c.act === "card")) out.push({ act: "card" });
  return out;
}
/** Nothing was said but commands about Ask itself (and the card): no question left for the planner to answer. */
const UI_FILLER = /^(?:\s|,|\.|!|and|also|then|please|pls|just|ok|okay|now|from now on|for now|the|your|responses?|answers?|replies|it|me|instead|thanks|thank you|i want|show|everything)*$/;
export function onlyUiCommands(said: string, names: string[] = [], now: AskMoment = {}): boolean {
  if (!uiCommands(said, names, now).length) return false;
  // What is left of it, the commands taken out and tidied as any command is (the name, "hey", "please", "again" go), is nothing
  // but filler: from what they said as it was, or as tidied (a rule for a word alone matches only the tidied one).
  const left = (text: string) => {
    let rest = text;
    for (const [re] of UI_RULES) rest = rest.replace(new RegExp(re.source, `g${re.flags}`), " ");
    for (const re of CARD_WANTED) rest = rest.replace(new RegExp(re.source, "g"), " ");
    rest = commandText(rest.replace(/\s+/g, " ").trim(), names);
    return UI_FILLER.test(rest) || !rest.replace(/\b(?:again|please|hey|x0|bot)\b/g, "").trim();
  };
  return left(plainOf(said)) || left(commandText(said, names));
}

/**
 * A question that goes on into a request: "find my resume and open it", "where's the invoice, move it to Taxes",
 * "show me my screenshots then delete the old ones". Opening as a question, it asks for something to be done after the
 * finding, so it is a command; the safe side still holds for everything else that opens as one.
 */
const THEN_DO = /(?:\b(?:and|then|and then|after that)\b|,)\s*(?:please\s+)?(?:open|launch|move|copy|rename|delete|remove|trash|send|share|email|mail|forward|attach|upload|download|play|start|put|organi[sz]e|sort|tidy|clean|zip|print|save|close|reply|tell|message|text|add|make|create|fix|change|turn|switch|press|click|tap|select|fill|type|write|post|book|schedule|show it|read it)\b/;
/** The same with the joining word lost (commas are gone by now): "where's the invoice, move it to Taxes". */
const DO_IT = /\b(?:open|move|copy|rename|delete|remove|trash|send|share|email|forward|attach|upload|play|put|zip|print|close|reply to)\s+(?:it|them|that|those|these|this one)\b/;
/** "Find" and "look for" a file, folder or thing on the computer: a request to fetch it, not a question about the screen. */
const FETCH = /^(?:find|look for|search for|search|get|fetch|pull up|bring up|dig up)\b.*\b(?:files?|folders?|pdfs?|docs?|documents?|resume|cv|invoices?|receipts?|photos?|pictures?|screenshots?|videos?|songs?|spreadsheets?|sheets?|presentations?|slides|downloads?|reports?|notes|contract|ticket)\b/;

export function modeOf(said: string, names: string[] = []): "show" | "do" {
  const clean = commandText(said, names);
  if (SUGGESTS.test(clean)) return "do";
  if ((SHOW_OPENING.test(clean) || SHOW_ANYWHERE.test(clean)) && (THEN_DO.test(clean) || DO_IT.test(clean) || FETCH.test(clean)) && !/^(?:how|why|what|which|who|when)\b/.test(clean)) return "do";
  if (SHOW_OPENING.test(clean) || SHOW_ANYWHERE.test(clean)) return "show";
  if (/\?\s*$/.test(said) && !POLITE_REQUEST.test(said.trim())) return "show";
  return "do";
}

const KEY_WORDS: Record<string, string> = {
  enter: "enter", return: "enter", escape: "escape", esc: "escape", tab: "tab",
  space: "space", spacebar: "space", backspace: "backspace", delete: "delete", del: "delete",
  up: "up", down: "down", left: "left", right: "right", home: "home", end: "end",
  pageup: "pageup", pagedown: "pagedown",
};

function modifierFor(word: string, platform: Platform): string | null {
  switch (word) {
    case "cmd": case "command": return platform === "mac" ? "cmd" : "ctrl";
    case "ctrl": case "control": return "ctrl";
    case "alt": case "option": case "opt": return "alt";
    case "shift": return "shift";
    case "win": case "windows": case "super": case "meta": return platform === "mac" ? "cmd" : "win";
    default: return null;
  }
}

/** "control shift t" → "ctrl+shift+t"; null when it is not a chord. */
export function spokenChord(words: string, platform: Platform): string | null {
  const tokens = words
    .replace(/\bpage (up|down)\b/g, "page$1")
    .replace(/\b(?:the|key|keys|button|arrow|plus)\b/g, " ")
    .split(/[\s+]+/)
    .filter(Boolean);
  if (!tokens.length || tokens.length > 4) return null;
  const mods: string[] = [];
  for (const t of tokens.slice(0, -1)) {
    const m = modifierFor(t, platform);
    if (!m) return null;
    if (!mods.includes(m)) mods.push(m);
  }
  const last = tokens.at(-1)!;
  const key = KEY_WORDS[last] ?? (/^(?:[a-z0-9]|f(?:[1-9]|1\d|2[0-4]))$/.test(last) ? last : null);
  if (!key) return null;
  return [...mods, key].join("+");
}

/**
 * Apps and sites people open by these names, wherever they are (the desktop maps each to what it is installed as,
 * apps.js), unless the screen itself has something called that (labelsSay). No word an app uses for its own parts
 * ("settings", "files", "mail"): "open settings" in Slack is Slack's, and stays the model's to read.
 */
const KNOWN_OPEN = new Set([
  "system settings", "system preferences", "control panel", "file explorer", "finder",
  "task manager", "activity monitor", "terminal", "command prompt", "calculator", "notepad", "app store", "microsoft store",
  "chrome", "google chrome", "safari", "firefox", "edge", "brave", "vs code", "vscode", "visual studio code", "word", "excel", "powerpoint",
  "outlook", "teams", "zoom", "slack", "discord", "spotify", "whatsapp", "telegram", "notion", "figma", "obs", "vlc", "steam",
  "youtube", "gmail", "netflix", "google drive", "google docs", "google sheets", "google meet", "instagram", "facebook", "twitter",
  "linkedin", "reddit", "github", "chatgpt", "claude", "amazon", "flipkart", "wikipedia", "whatsapp web", "prime video", "hotstar",
  "microsoft word", "microsoft excel", "microsoft powerpoint", "microsoft teams", "youtube music", "amazon music", "amazon prime", "github desktop",
  "telegram desktop", "whatsapp desktop", "facebook messenger", "zoom workplace",
]);
/** The ones people say in Hindi, as they are spelled there. */
const KNOWN_OPEN_HI: Record<string, string> = Object.fromEntries(Object.entries({
  "क्रोम": "chrome", "यूट्यूब": "youtube", "वर्ड": "word", "एक्सेल": "excel", "पावरपॉइंट": "powerpoint", "नोटपैड": "notepad", "व्हाट्सएप": "whatsapp", "व्हाट्सऐप": "whatsapp",
  "स्पॉटिफाई": "spotify", "जीमेल": "gmail", "कैलकुलेटर": "calculator", "इंस्टाग्राम": "instagram", "फेसबुक": "facebook", "टेलीग्राम": "telegram", "स्लैक": "slack", "नेटफ्लिक्स": "netflix",
}).map(([k, v]) => [k.normalize("NFKC"), v]));

/** Words that make "open X" about something on this screen or among their files, not an app. */
const ON_SCREEN = /(?:^|\s)(?:the|this|that|these|those|my|our|your|his|her|their|a|an|new|all|both|everything|something|menu|tabs?|button|panel|settings|preferences|options?|files?|folders?|links?|pages?|windows?|dialog|channel|chat|messages?|thread|conversation|inbox|emails?|mails?|items?|list|sidebar|section|it|them|one|first|second|third|last|latest|next|previous|other|pdf|docs?|documents?|downloads|desktop|trash|bin|photo|pictures?|images?|videos?|songs?|screenshots?|resume|cv|invoices?|receipts?|reports?|budget|assignment|attachments?|presentation|spreadsheet|project|comments?|repl(?:y|ies)|notifications?|history|bookmarks?|profile|mode|theme|view|hindi|english|\d+(?:st|nd|rd|th)?|\S+'s)(?:\s|$)/;
/** Words an app's name has none of: with one of these there is more in it than a name ("youtube and play lofi", "chrome for me to read"). */
const MORE_THAN_A_NAME = /(?:^|\s)(?:and|then|or|to|for|with|that|which|who|from|about|of|at|in|on|me|us|so|if|when|where|please|play|find|search|sent|made)(?:\s|$)/;
/** An app's name by its look alone: one or two words of nothing else, and not one people open with something in it after ("youtube lofi"). */
function mayBeAnApp(name: string, words = 2): boolean {
  const w = name.split(" ");
  if (w.length > words || ON_SCREEN.test(name) || MORE_THAN_A_NAME.test(name)) return false;
  return w.length === 1 || !KNOWN_OPEN.has(w[0]!);
}
/** The verb last, as in Hinglish and Hindi: "notepad kholo", "spotify open kar do", "क्रोम खोलो". Known names only: "darwaza kholo" is no app. */
const KHOLO = /^(.+?)(?: ko)? (?:khol(?:o| ?do| ?dena| ?dijiye|iye)|open (?:karo|kar ?do|kijiye)|chalu (?:karo|kar ?do))$/;
const KHOLO_HI = hindi("^(.+?)(?: को)? (?:खोलो|खोल दो|खोलिए|खोल दीजिए|ओपन करो|ओपन कर दो|चालू करो)$");

/**
 * Apps where the everyday zoom keys only zoom. Not the Office apps: in Excel Ctrl and minus deletes cells, in Word they are a hyphen and
 * a subscript. There, and in an app nobody has checked, the planner uses what the app has.
 */
const ZOOM_KEYS = /\b(?:chrome|chromium|safari|edge|firefox|arc|brave|opera|vivaldi|visual studio code|vs ?code|cursor|slack|discord|notion|obsidian|figma|photoshop|illustrator|acrobat|preview)\b/i;
const ZOOM = /^zoom (in|out)(?: (?:karo|kar ?do|kijiye))?(?: (?:a (?:bit|little)|a little bit|more|a lot))?(?: (?:on )?(?:this|the) (?:page|tab|window|website|site))?$/;
const ZOOM_HI = hindi("^(?:पेज को )?(?:थोड़?ा )?ज़?ूम (इन|आउट) (?:करो|कर दो|कीजिए)$");
const ZOOM_RESET = /^(?:reset (?:the )?zoom|zoom reset|(?:normal|default) zoom)$/;

const titleCase = (s: string) => s.replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase());

function labelsSay(name: string, elements: AgentElement[]): boolean {
  const n = ` ${name} `;
  return elements.some((e) => e.label && ` ${plainWords(e.label)} `.includes(n));
}

/**
 * The grammar's answer for a cleaned utterance, or null. `elements` is the
 * screen, read only to keep "open export" (a menu right there) from becoming
 * an app called Export. `app` is the one in front, by its label: the zoom
 * keys are pressed only where they zoom, so without it zoom is the planner's.
 */
export function grammar(clean: string, platform: Platform, elements: AgentElement[] = [], app = ""): GrammarAction | null {
  let m = /^(launch|switch to|open|open up|start|go to|take me to|bring up) (.+)$/.exec(clean);
  if (m) {
    let name = m[2]!.replace(/\s+(?:app|application|website|site|on my (?:computer|laptop|pc|mac))$/, "").trim();
    // "open my Spotify", "open the calculator": the app, when the name after it is one people open.
    const bare = name.replace(/^(?:my|the|up)\s+/, "");
    const named = KNOWN_OPEN.has(bare);
    if (named) name = bare;
    if (!name || /^[#@]/.test(name)) return null;
    // A name everyone opens is certain. Any other is taken for one only when it reads as a name and nothing more: "open youtube and play
    // lofi" and "open the pdf Priya sent" have more in them, which the planner reads with the screen in front of it.
    // "Launch" and "switch to" name an app more surely than "open"; "start" and "go to" name a thing on the screen as often.
    const surer = m[1] === "launch" || m[1] === "switch to";
    if (named ? !surer && labelsSay(name, elements) : labelsSay(name, elements) || !(surer || m[1] === "open") || !mayBeAnApp(name, surer ? 3 : 2)) return null;
    return { kind: "open", app: titleCase(name) };
  }
  m = KHOLO.exec(clean) ?? KHOLO_HI.exec(clean);
  if (m) {
    const said = m[1]!.replace(/^(?:zara|bhai|mera|apna) /, "");
    const name = Object.hasOwn(KNOWN_OPEN_HI, said) ? KNOWN_OPEN_HI[said]! : said;
    return KNOWN_OPEN.has(name) && !labelsSay(name, elements) ? { kind: "open", app: titleCase(name) } : null;
  }

  // The page's zoom, by its keys. A screen with a zoom control of its own (a map, a drawing) is zoomed by that, which the planner sees.
  if (ZOOM_KEYS.test(app)) {
    const way = ZOOM.exec(clean)?.[1] ?? ZOOM_HI.exec(clean)?.[1];
    const mod = platform === "mac" ? "cmd" : "ctrl";
    if (way && !labelsSay("zoom", elements)) {
      // Spelled as each device's helper takes it: "+" splits a chord on Windows, where "=" is the same key; a Mac has it by name.
      if (way === "out" || way === "आउट") return { kind: "key", keys: `${mod}+-` };
      return { kind: "key", keys: platform === "mac" ? "cmd+plus" : "ctrl+=" };
    }
    if (ZOOM_RESET.test(clean)) return { kind: "key", keys: `${mod}+0` };
  }

  m = /^scroll(?: (?:back|the page|this|this page|the list|it))? (?:to the )?(up|down|left|right|top|bottom)(?: (?:a bit|a little|a little bit|a lot|some|more|of the page))?$/.exec(clean);
  if (m) {
    const d = m[1]!;
    return { kind: "scroll", dir: d === "top" ? "up" : d === "bottom" ? "down" : (d as GrammarAction["dir"]) };
  }

  if (/^(?:go )?back(?: a page| one page)?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+[" : "alt+left" };
  }
  if (/^(?:go )?forward(?: a page| one page)?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+]" : "alt+right" };
  }
  if (/^undo(?: (?:that|it|this|the last (?:thing|change)))?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+z" : "ctrl+z" };
  }
  if (/^redo(?: (?:that|it|this))?$/.test(clean)) {
    return { kind: "key", keys: platform === "mac" ? "cmd+shift+z" : "ctrl+y" };
  }

  m = /^(?:press|hit|push) (.+)$/.exec(clean);
  if (m) {
    const keys = spokenChord(m[1]!, platform);
    if (keys) return { kind: "key", keys };
  }
  return null;
}

/** The grammar action as the line the device will report back as `did`. */
export function grammarLine(a: GrammarAction): string {
  if (a.kind === "key") return `KEY ${a.keys}`;
  if (a.kind === "scroll") return `SCROLL ${a.dir}`;
  return `OPEN ${a.app}`;
}

/**
 * Said with text selected, is this about its WORDING? "Make this shorter",
 * "rewrite it", "bullet points", "translate to Hindi", "fix the grammar". Then
 * the writer rewrites the selection and the model is never asked. How the
 * text LOOKS (bold, a colour, a size, a heading, a table, a link) and what is
 * done WITH it (copied, deleted, searched for, answered) is the app's work,
 * and the planner's: rewriting the words there would lose them for nothing.
 */
const TONGUE = "(?:hindi|english|hinglish|spanish|french|german|marathi|tamil|telugu|bengali|gujarati|punjabi|urdu|arabic|japanese|chinese|portuguese)";
const TONE = "(?:formal|casual|polite|friendly|professional|concise|direct|clear|simple|natural|persuasive|confident|warm|brief|crisp|punchy|catchy|funny|wordy|harsh|readable|respectful)";
const ABOUT_THE_TEXT = new RegExp(`\\b(?:`
  + `(?:make|keep) (?:this|it|that|them|the (?:text|wording|tone|paragraph|sentence|message|email))(?: \\w+){0,2}? (?:shorter|longer|short|better|clearer|simpler|nicer|warmer|softer|stronger|funnier|friendlier|politer|crisper|tighter|${TONE}|sound|read|one (?:line|sentence|paragraph))`
  + `|rewrite|re-write|reword|rephrase|paraphrase|(?<!\\b(?:no|any|much|how) )(?:shorter|longer)|shorten|lengthen|condense|expand (?:this|it|on)|elaborate on (?:this|it)|bullet(?:ed)?(?: points?| list)?|numbered list`
  + `|translate|(?:write|put|say|convert|change|turn|make) (?:this|it|that)(?: text| paragraph| sentence)? (?:in|to|into) ${TONGUE}`
  + `|(?:fix|check|correct) (?:the |my |this |its |any )?(?:grammar|spellings?|typos?|punctuation|wording)|proofread|correct (?:this|it)|polish (?:this|it)|improve (?:this|it|the (?:writing|wording|tone|text))`
  + `|(?:more|less) ${TONE}|summari[sz]e(?= (?:this|it|that)(?: (?:text|paragraph|in\\b.*))?$|$)|simplify|turn (?:this|it|that) into (?:an? )?(?:\\w+ )?(?:paragraphs?|sentences?|questions?|list|poem|email|summary))\\b`
  + `|^(?:in|to) ${TONGUE}$`
  // Hinglish: "isko hindi me likho", "grammar theek karo", "thoda formal bana do".
  + `|\\b(?:${TONGUE} (?:me|mein) (?:likh(?:o| ?do)|badl(?:o| ?do)|kar(?:o| ?do)|translate kar(?:o| ?do))|(?:grammar|spelling) (?:theek|thik|sahi) kar(?:o| ?do)|${TONE} (?:kar(?:o| ?do)|bana(?:o| ?do)))\\b`);
const ABOUT_THE_TEXT_HI = hindi("अनुवाद कर|(?:हिंदी|हिन्दी|अंग्रेज़?ी|इंग्लिश|मराठी|उर्दू) में (?:लिख|बदल|कर|अनुवाद)|(?:व्याकरण|ग्रामर|वर्तनी|स्पेलिंग) (?:ठीक|सही) कर|(?:फिर|दोबारा|दुबारा) से? ?लिख|(?:फ़?ॉर्मल|औपचारिक|सरल|विनम्र) (?:कर|बना)|संक्षेप में लिख");
/** How it looks, or where it goes. */
const LOOKS_OR_PLACE = new RegExp(`\\b(?:bold|italics?|italici[sz]e|underlined?|strike ?through|highlight(?:ed)?|colou?r(?:ed)?|red|blue|green|yellow|orange|purple|pink|black|white|gr[ea]y|fonts?|size|bigger|larger|smaller|(?:upper|lower) ?case|superscript|subscript|align(?:ed)?|cent(?:er|re)d?|justif(?:y|ied)|indent(?:ed)?|spacing|(?:left|right) side|hyper ?link|(?:a|an|into|as|in) (?:\\w+ )?(?:table|columns?|headings?|headers?|title|link|chart|pdf|slides?|file|new \\w+))\\b`);
const LOOKS_OR_PLACE_HI = hindi("बोल्ड|इटैलिक|अंडरलाइन|रंग|लाल|नीला|टेबल|हेडिंग|लिंक");
/** Something other than what is selected ("translate this page"), or something done with it, by its first word: "copy this and translate it", "reply in Hindi", "search this in English". */
const DONE_WITH_IT = /\b(?:this|the|whole|entire) (?:web ?)?(?:page|site|website|screen|video|file)\b|^(?:delete|remove|copy|cut|paste|duplicate|move|search|google|look up|find|open|reply|respond|answer|send|e-?mail|message|share|save|print|read|add|insert|create|draft|write (?:an?|the|me)\b)\b/;
export function aboutTheText(clean: string): boolean {
  if (LOOKS_OR_PLACE.test(clean) || LOOKS_OR_PLACE_HI.test(clean) || DONE_WITH_IT.test(clean)) return false;
  return ABOUT_THE_TEXT.test(clean) || ABOUT_THE_TEXT_HI.test(clean);
}

/**
 * Asked about a picture, do they want the long answer? "Step by step", "in
 * detail", "walk me through it", "explain this equation properly", "show
 * your working". Then the picture path's deep ladder answers, with room for
 * a worked answer; otherwise it is the short one, a few sentences.
 *
 * "Explain … properly" may have the thing and a few words between ("explain
 * this graph to me fully"); "explain more" may not, so "explain the more
 * common case" is the short answer it reads as.
 */
const IN_DETAIL = /\b(?:step[- ]by[- ]step|(?:in|with) (?:more |full |great |a lot of |all the )?(?:details?|depth)|(?:more|full) details?|detailed|in depth|(?:walk|talk|take) (?:me |us )?through|break (?:it|this|that) down|explain (?:[\p{L}\p{N}'-]+ ){0,4}?(?:fully|properly|in full|thoroughly|completely)|explain (?:(?:it|this|that|them) )?more\b(?! than)|explain (?:each|every) step|full explanation|show (?:me )?(?:the |your |all the )?(?:working|work|steps))\b/iu;
export function wantsDetail(said: string): boolean {
  return IN_DETAIL.test(plainWords(said));
}
