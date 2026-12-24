/**
 * "OPEN SPOTIFY ON MY LAPTOP", "SHUT DOWN MY PC IN 10 MINUTES", "LAPTOP SE REPORT BHEJ DO", "लैपटॉप बंद कर दो":
 * a task the phone is to hand to the person's computer (service.ts). Read off the words alone, with no model: the phone
 * answers at once, and nothing is spent on deciding.
 *
 *   computerTask(said, before?) -> the goal, in their own words with the device taken out; or null
 *
 * The computer must be NAMED and something must be TOLD: an English sentence starts with a verb that is a thing to do (VERBS), a Hindi or
 * Hinglish one ends in an order ("kar do", "chalao", "भेज दो"). So a sentence about the computer ("my laptop is slow", "I spilled coffee on
 * my laptop", "laptop band nahi ho raha") names no task, and neither does a question about one ("how do I install Python on my laptop").
 *
 * Also not one: anything for later ("shut down my laptop at 11 pm", "every night"). A task handed over starts now, or when the computer
 * is next on, and shutting it down at the wrong hour is worse than not at all. "In 10 minutes" is kept only for what the computer itself
 * can wait to do (agent/system.ts): the goal of a power act is put in the words it reads.
 *
 * Whatever is handed over, the card on the computer still counts down or asks first (service.ts): nothing here is a yes.
 */
const NOUN = "(?:computer|pc|laptop|desktop|mac(?:book)?(?: pro| air)?|imac|notebook|system|machine)";
/** "My office laptop", "the Dell pc". Only these, so a washing machine stays one. */
const KIND = "(?:(?:office|work|home|personal|college|school|gaming|old|new|other|main|windows|apple|dell|hp|lenovo|asus|acer|desktop)\\s+)?";
const MY = `my\\s+${KIND}(${NOUN})`;
/** "The laptop" is theirs too, when an act cannot be about anything else. "The system" and "the machine" may be anything's. */
const THE = `(?:my|the|this)\\s+${KIND}(${NOUN})`;
const ANY = `(?:(?:my|the|this)\\s+)?${KIND}(${NOUN})`;
const SAY_END = "(?:\\s+(?:please|pls|for me|now|right now|quickly|thanks|thank you))*";

/** What a sentence handed over starts with. Verbs of talk ("tell me", "explain", "remind") are answered or kept here on the phone. */
const VERBS = new Set(("open launch start run play pause resume stop close quit exit install uninstall update upgrade download upload save copy move rename delete remove clean clear tidy sort organise organize "
  + "empty back backup sync send share email mail attach print export import convert zip unzip compress find search look go navigate type write draft create make turn switch set change check show see list "
  + "take record join reply click press connect disconnect post finish edit fill book order paste transfer apply add read fix enable disable shut lock restart reboot mute unmute increase decrease raise lower reduce "
  + "minimise minimize maximise maximize scan log sign put scroll build deploy push pull fetch get grab bring use continue").split(" "));
/** Hands and tools, not an app: "put a sticker on my laptop", "add more RAM in my laptop", "clean the fan". */
const PHYSICAL = /\b(?:sticker|stickers|skin|cover|case|coffee|water|tea|dust|fan|hinge|ram|ssd|keyboard keys?|screen ?guard|scratch(?:es)?|charger|broken screen|cracked screen)\b/i;
/** Asked to be told how, or about it, rather than to have it done. */
const TO_BE_TOLD = /\bhow (?:to|do|can)\b|\b(?:tutorial|warranty|resale)\b|^(?:make|write|create|draft) (?:me )?(?:a |an |some )?(?:poem|story|joke|essay|review|song|speech|post|ad|listing|caption)\b|^set (?:a |an |up a )?(?:reminder|alarm|timer)\b|^(?:make|put) (?:sure|sense)\b|^(?:get|have|take) (?:a look|rid)\b/i;
/** For later, or again and again: a routine or a reminder, which this is not. "Tomorrow's slides" and "kal ki report" are things, not times. */
const LATER = new RegExp([
  "\\b(?:every|each)\\s+(?:\\d+\\s+)?(?:day|night|morning|evening|afternoon|week|weekday|weekend|month|hour|hours|minutes|mon|tue|wed|thu|fri|sat|sun)", "\\b(?:daily|weekly|monthly|everyday|nightly|hourly)\\b",
  "\\b(?:at|by|around|before)\\s+(?:\\d{1,2}(?::\\d\\d)?\\s*(?:am|pm|a\\.m|p\\.m|o'?clock|$)|noon|midnight|night|\\d{1,2}:\\d\\d)", "\\btonight\\b(?!'s)", "(?<!\\b(?:for|from|of)\\s)\\btomorrow\\b(?!'s)",
  "\\blater\\b", "\\b(?:when|once|after|until|till) (?:i|i'm|he|she|they|it's|lunch|dinner|work|the)\\b",
  "\\b(?:har|roz)\\s+(?:roz|din|raat|subah|shaam|hafte|ghante)\\b", "\\b(?:roz|rozana)\\b", "\\bbaje\\b", "\\b(?:raat|shaam|sham|subah|dopahar)\\s+(?:ko|mein|me)\\b", "\\bkal\\b(?!\\s+(?:ki|ka|ke|wal[aei])\\b)", "\\bbaad\\s+(?:mein|me)\\b",
  "रोज़|रोज|हर\\s+(?:दिन|रात|सुबह|शाम|हफ्ते|घंटे)|बजे|(?:रात|शाम|सुबह)\\s+को|कल(?!\\s+(?:की|का|के|वाल))|बाद\\s+में",
].join("|"), "i");
const IN_A_WHILE = /\s*\b(?:in|after)\s+(\d{1,3}|a|an|half an|one|two|three|five|ten|fifteen|twenty|thirty|forty five|sixty)\s+(sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?)\b/i;
const IN_A_WHILE_HI = /(\d{1,3})\s*(sec(?:ond)?s?|min(?:ute)?s?|mint|hours?|ghante|ghanta|मिनट|घंटे|घंटा|सेकंड)\s*(?:mein|me|main|baad|ke baad|में|बाद|के बाद)?/iu;

/** An order in Hinglish or Hindi, at the end of what is asked (or before "aur …"). */
const HI_ORDER = "(?:kar\\s?(?:do|dena|dijiye|dijiyega|de)|kardo|karo|karna|chala\\s?(?:do|dena|o)|khol\\s?(?:do|dena|o|na)|bhej\\s?(?:do|dena|o|na)|laga\\s?(?:do|dena|o)|baja\\s?(?:do|dena|o)|dikha\\s?(?:do|dena|o)|bana\\s?(?:do|dena|o)|hata\\s?(?:do|dena|o)|mita\\s?(?:do|dena|o)"
  + "|(?:dhund|dhundh|dhoond|dhoondh)\\s?(?:do|dena|o|ke do|kar do)|likh\\s?(?:do|dena|o)|nikal\\s?(?:do|dena|o)|rakh\\s?(?:do|dena|o)|da+l\\s?(?:do|dena|o)|rok\\s?(?:do|dena|o)|chalu\\s?karo|de\\s?(?:do|dena))";
const HI_TAIL = "(?:\\s+(?:please|pls|na|yaar|bhai|abhi|jaldi|zara))*";
const HI_TOLD = new RegExp(`\\b${HI_ORDER}(?=${HI_TAIL}\\s*(?:$|[,;]|\\s(?:aur|phir|fir|and|then)\\s))`, "i");
const HI_NOT = /\b(?:mat|nahi|nahin|nhi|kaise|kyu|kyun|kyon|kya|kab|kahan|kaha|kaun|kaunsa|konsa|kitn[aei])\b/i;
const DEVA = "(?:लैपटॉप|लैपटाप|कंप्यूटर|कम्प्यूटर|कम्प्युटर|पीसी|मैकबुक|मैक|डेस्कटॉप|सिस्टम)";
const DEVA_ORDER = /(?:कर\s?(?:दो|देना|दीजिए|दीजिये|दें)|करो|करें|कीजिए|कीजिये|(?:चला|लगा|बजा|दिखा|बना|हटा|मिटा)(?:ओ|\s?(?:दो|देना|दीजिए|दीजिये))|(?:खोल|भेज|ढूंढ|ढूँढ|लिख|निकाल|डाल|रख|रोक)(?:ो|\s?(?:दो|देना|दीजिए|दीजिये)))(?=\s*(?:प्लीज़|प्लीज|ना|अभी|जल्दी)?\s*(?:$|[,;]|\sऔर\s|\sफिर\s))/u;
const DEVA_NOT = /(?<![\p{L}\p{M}])(?:मत|नहीं|नही|कैसे|क्यों|क्या|कब|कहाँ|कहां|कौन|कितन[ाेी])(?![\p{L}\p{M}])/u;

/** The computer's own acts on itself, as agent/system.ts reads them: whichever way they were said. */
const HI_POWER: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:band|off|shut\s?down|switch\s?off|बंद|बन्द|शट\s?डाउन|ऑफ|ऑफ़)$/iu, "Shut down my {d}"], [/^(?:restart|reboot|रीस्टार्ट|रिस्टार्ट|रीबूट)$/iu, "Restart my {d}"], [/^(?:lock|लॉक)$/iu, "Lock my {d}"],
  [/^(?:sleep|स्लीप)$/iu, "Put my {d} to sleep"], [/^(?:mute|म्यूट)$/iu, "Mute my {d}"], [/^hibernate$/i, "Hibernate my {d}"],
];
const HI_ACT = "(band|off|shut\\s?down|switch\\s?off|restart|reboot|lock|sleep|mute|hibernate)(?:\\s+(?:mode|pe|par|mein|me))*";
const DEVA_ACT = "(बंद|बन्द|शट\\s?डाउन|ऑफ|ऑफ़|रीस्टार्ट|रिस्टार्ट|रीबूट|लॉक|म्यूट|स्लीप)(?:\\s+(?:मोड|पर|में))*";

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const tidy = (s: string): string => s.replace(/\s+/g, " ").replace(/\s+([,.])/g, "$1").replace(/^[\s,:;-]+|[\s,;:]+$/g, "").replace(/[.!?।]+$/g, "").trim();
const firstWord = (s: string): string => /^[a-z]+/i.exec(s)?.[0]?.toLowerCase() ?? "";
/** What agent/system.ts calls it: its rules know no "office laptop" and no "macbook air". */
const plainNoun = (d: string): string => (/^mac/i.test(d) ? "mac" : /^imac/i.test(d) ? "imac" : d.toLowerCase());

/** The name it was called by, and the asking around the order: "hey xobe, can you please …". */
function bare(said: string): string {
  let s = said;
  for (let i = 0; i < 6; i++) {
    const was = s;
    s = s.replace(/^(?:hey|hi|hello|ok|okay|yo|so|and|now|just|acha|accha|arre|bhai|yaar|zara|sun|suno)[,!.]?\s+(?=\S)/i, "")
      .replace(/^(?:xobe|x0(?: bot)?|tailzu|buddy|there)[,!.]?\s+/i, "")
      .replace(/^(?:please|pls|plz|kindly|(?:can|could|would|will) (?:you|u)|i (?:want|need) you to|i'?d like you to|go ahead and)[,]?\s+/i, "");
    if (s === was) break;
  }
  return s;
}

/** "Shut down my laptop", "turn my pc off", "put the computer to sleep", "log me out of my mac": the words agent/system.ts reads, or null. */
function powerAct(s: string): string | null {
  const wait = IN_A_WHILE.exec(s);
  const rest = tidy(wait ? s.slice(0, wait.index) + s.slice(wait.index + wait[0].length) : s).replace(new RegExp(`${SAY_END}$`, "i"), "");
  const after = wait ? ` ${wait[0].trim().replace(/\s+/g, " ").replace(/^after/i, "in").replace(/mint?s?$/i, "minutes")}` : "";
  const forms: ReadonlyArray<readonly [RegExp, (m: RegExpExecArray) => string]> = [
    [new RegExp(`^(?:shut\\s?down|power\\s?(?:off|down)|(?:turn|switch) off)\\s+${ANY}$`, "i"), (m) => `Shut down my ${plainNoun(m[1]!)}`],
    [new RegExp(`^(?:turn|switch|shut|power)\\s+${THE}\\s+(?:off|down)$`, "i"), (m) => `Shut down my ${plainNoun(m[1]!)}`],
    [new RegExp(`^(?:restart|reboot)\\s+${ANY}$`, "i"), (m) => `Restart my ${plainNoun(m[1]!)}`],
    [new RegExp(`^lock\\s+${ANY}$`, "i"), (m) => `Lock my ${plainNoun(m[1]!)}`],
    [new RegExp(`^(?:sleep|suspend)\\s+${THE}$|^put\\s+${THE}\\s+(?:to|on|in|into)\\s+sleep(?:\\s+mode)?$`, "i"), (m) => `Put my ${plainNoun(m[1] ?? m[2]!)} to sleep`],
    [new RegExp(`^hibernate\\s+${ANY}$|^put\\s+${THE}\\s+(?:in|into)\\s+hibernat(?:e|ion)$`, "i"), (m) => `Hibernate my ${plainNoun(m[1] ?? m[2]!)}`],
    [new RegExp(`^(?:sign|log)\\s?(?:me\\s+)?(?:out|off)\\s+(?:of\\s+|from\\s+)?${THE}$`, "i"), (m) => `Sign out of my ${plainNoun(m[1]!)}`],
    [new RegExp(`^(mute|unmute|silence)\\s+${ANY}$`, "i"), (m) => `${/^un/i.test(m[1]!) ? "Unmute" : "Mute"} my ${plainNoun(m[2]!)}`],
    [new RegExp(`^(?:take|grab|get|capture)\\s+(?:a |the |me a )?screen\\s?shot\\s+(?:of|on|from)\\s+${THE}(?:'s screen| screen)?$`, "i"), () => "Take a screenshot"],
  ];
  for (const [re, goal] of forms) {
    const m = re.exec(rest);
    // "Turn off the machine" and "shut down the system" may be a coffee machine's and a plant's: those two only as their own.
    if (m && !(/\b(?:the|this)\s+(?:system|machine)\b/i.test(rest))) return goal(m) + after;
  }
  return null;
}

/** The act of a Hindi or Hinglish order on the computer itself: "laptop band kar do", "10 minute mein pc band karo", "लैपटॉप बंद कर दो". */
function powerActHindi(s: string): string | null {
  const wait = IN_A_WHILE_HI.exec(s);
  const rest = tidy(wait ? `${s.slice(0, wait.index)} ${s.slice(wait.index + wait[0].length)}` : s);
  const latin = new RegExp(`^(?:mer[aei]|apn[aei]|is|iss|ye|yeh)?\\s*${KIND}(${NOUN})(?:\\s+ko)?(?:\\s+(?:abhi|jaldi|please|zara))*\\s+${HI_ACT}\\s+(?:kar\\s?(?:do|dena|dijiye|de)|kardo|karo|karna|da+l\\s?do)${HI_TAIL}$`, "i").exec(rest);
  const deva = latin ? null : new RegExp(`^(?:मेर[ाेी]|अपन[ाेी])?\\s*(${DEVA})(?:\\s+को)?(?:\\s+(?:अभी|जल्दी|प्लीज़|प्लीज))*\\s+${DEVA_ACT}\\s+(?:कर\\s?(?:दो|देना|दीजिए|दीजिये)|करो|करें|कीजिए|कीजिये)(?:\\s+(?:प्लीज़|प्लीज|ना|अभी))*$`, "u").exec(rest);
  const act = (latin ?? deva)?.[2];
  const goal = act ? HI_POWER.find(([re]) => re.test(act.trim()))?.[1] : undefined;
  if (!goal) return null;
  const n = wait ? `${wait[1]} ${/^(?:s|से)/i.test(wait[2]!) ? "seconds" : /^(?:h|gh|घ)/i.test(wait[2]!) ? "hours" : "minutes"}` : "";
  return goal.replace("{d}", latin ? plainNoun(latin[1]!) : /मैक/.test(deva![1]!) ? "mac" : /लै/.test(deva![1]!) ? "laptop" : /पीसी/.test(deva![1]!) ? "pc" : "computer") + (n ? ` in ${n}` : "");
}

/** A verb and what it is done to: "turn on my laptop" leaves only "turn", which nothing on a computer that is off can do. */
const good = (goal: string): boolean => /\s/.test(goal) && VERBS.has(firstWord(goal)) && !PHYSICAL.test(goal) && !TO_BE_TOLD.test(goal) && !LATER.test(goal) && !IN_A_WHILE.test(goal);

/** The goal to hand over, in their own words with the device taken out; or null when this is not a task for the computer. `before`: what they said just before, for "do that on my laptop". */
export function computerTask(said: string, before = ""): string | null {
  const s = String(said || "").normalize("NFKC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (!s || s.length > 500) return null;
  const plain = bare(s).replace(/[\s.!।]+$/g, "");
  // Asked as a question, it is one, unless the asking was only manners ("can you open YouTube on my Mac?").
  if (/[?？]\s*$/.test(plain) && plain === s.replace(/[\s.!।]+$/g, "")) return null;
  const words = tidy(plain);
  return /\p{Script=Devanagari}/u.test(words) ? fromHindi(words) : fromEnglish(words, before) ?? fromHinglish(words);
}

function fromEnglish(s: string, before: string): string | null {
  // The computer itself: the one act, or the end of a longer job ("save my work and shut down my laptop").
  if (!LATER.test(s)) {
    const act = powerAct(s);
    if (act) return act;
    const last = /^(.+?)(?:,\s*(?:and\s+)?(?:then\s+)?|\s+and\s+(?:then\s+)?|\s+then\s+)(\S.*)$/i.exec(s);
    if (last && good(last[1]!)) { const end = powerAct(last[2]!); if (end) return upper(`${tidy(last[1]!)} and ${end.charAt(0).toLowerCase()}${end.slice(1)}`); }
    const first = /^(.+?)(\s*(?:,|and|then)\s.+)$/i.exec(s);
    if (first) { const start = powerAct(first[1]!); if (start) return tidy(start + first[2]!); }
  }
  const SURE = "(?:open|launch|start|run|play|close|quit|send|share|print|download|install|delete|find|email)";
  const end = `(?=$|\\s*[,;]|\\s+(?:and|then|to|for|as|with|in|into|please|now|right now|quickly)\\b)`;
  const forms: ReadonlyArray<readonly [RegExp, (m: RegExpExecArray) => string]> = [
    // "when my PC is on, …": the task waits for it (it always does when the computer is off).
    [new RegExp(`^(?:when|whenever|once|as soon as)\\s+(?:my\\s+)?${KIND}${NOUN}\\s+(?:is on|turns on|comes on|starts(?: up)?|wakes(?: up)?|is back|gets on|boots(?: up)?)[,:]?\\s+(.+)$`, "i"), (m) => m[1]!],
    // "tell / ask / get / have my laptop to …", and Blip, who lives there.
    [new RegExp(`^(?:tell|ask|get|have|make)\\s+(?:my\\s+${KIND}${NOUN}|blip(?:\\s+on\\s+my\\s+${KIND}${NOUN})?)\\s+(?:to\\s+)?(.+)$`, "i"), (m) => m[1]!],
    [new RegExp(`^use\\s+my\\s+${KIND}${NOUN}\\s+to\\s+(.+)$`, "i"), (m) => m[1]!],
    // "on my computer, …" first.
    [new RegExp(`^(?:on|in|from|using)\\s+my\\s+${KIND}${NOUN}[,:]?\\s+(.+)$`, "i"), (m) => m[1]!],
    // "… on my laptop", at the end or with more after it: "find resume.pdf on my computer and send it to me". A thing kept ON the
    // desktop is said to be there, so the words stay.
    [new RegExp(`^(.+?)[,]?\\s+(?:on|using|via|(?:in|from)(?!\\s+my\\s+${KIND}(?:system|machine)\\b))\\s+${MY}(?:\\s+(?:screen))?${end}(.*)$`, "i"),
      (m) => (/^desktop$/i.test(m[2]!) && /\b(?:files?|folders?|icons?|shortcuts?|\w+\.\w{2,4})\b/i.test(m[1]!) ? m[0] : `${m[1]}${m[3] ?? ""}`)],
    // Saved or brought TO it.
    [new RegExp(`^((?:download|save|copy|move|install|transfer|sync)\\b.+?)\\s+(?:to|onto)\\s+${MY}${end}(.*)$`, "i"), (m) => `${m[1]}${m[3] ?? ""}`],
    // "The laptop": only behind a verb that is plainly an app's or a file's.
    [new RegExp(`^(${SURE}\\s+.+?)\\s+(?:on|from)\\s+the\\s+${KIND}(?:computer|pc|laptop|mac(?:book)?)${end}(.*)$`, "i"), (m) => `${m[1]}${m[2] ?? ""}`],
    // "Change my laptop's wallpaper", and the few things done to the whole of it.
    [new RegExp(`^(\\w+(?:\\s+(?:up|down|off|on))?)\\s+my\\s+${KIND}${NOUN}'s\\s+(.+)$`, "i"), (m) => `${m[1]} the ${m[2]}`],
    [new RegExp(`^((?:update|back\\s?up|clean up|scan)\\s+my)\\s+${KIND}(computer|pc|laptop|desktop|mac)((?:\\s+(?:to|for)\\s+.+)?)$`, "i"), (m) => `${m[1]} ${m[2]}${m[3] ?? ""}`],
  ];
  for (const [re, take] of forms) {
    const m = re.exec(s);
    if (!m) continue;
    const goal = tidy(tidy(bare(take(m))).replace(new RegExp(`${SAY_END}$`, "i"), ""));
    // "Do that on my laptop": what they said just before is the task, when that was one.
    if (/^(?:do|run|try)\s+(?:it|that|this|the same(?: thing)?)(?:\s+(?:too|again|instead))?$/i.test(goal)) {
      const was = tidy(bare(before.normalize("NFKC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()));
      return was && good(was) ? upper(was).slice(0, 300) : null;
    }
    const act = powerAct(goal);
    if (act && !LATER.test(s)) return act;
    // A message ABOUT the laptop ("text mom that I left it on my laptop") is a message to write.
    if (/^(?:send|email|mail|share|post|reply)\b.*\b(?:that|saying)\b/i.test(goal)) return null;
    if (LATER.test(s) || !good(goal)) return null;
    return upper(goal);
  }
  return null;
}

function fromHinglish(s: string): string | null {
  if (HI_NOT.test(s) || LATER.test(s)) return null;
  const act = powerActHindi(s);
  if (act) return act;
  const mine = `(?:mer[aei]|apn[aei]|is|iss)?\\s*${KIND}${NOUN}`;
  const waits = new RegExp(`^jab(?:\\s+bhi)?\\s+${mine}\\s+(?:on|chalu|start)\\s+(?:ho(?:ga|ge)?|ho\\s+ja+(?:ye|e|yega))[,]?\\s+(?:to\\s+|toh\\s+)?(.+)$`, "i").exec(s);
  // "laptop pe report bhej do", "report mere laptop se bhej do", "laptop ka wifi band karo", "open spotify laptop pe".
  const named = waits ? null : new RegExp(`^(.*?)(?:^|\\s+)${mine}\\s+(?:pe|par|mein|me|mai|main|se|ka|ki|ke)(?:\\s+(.*))?$`, "i").exec(s);
  const goal = tidy(waits ? waits[1]! : named ? `${named[1] ?? ""} ${named[2] ?? ""}` : "");
  if (goal.length < 3 || PHYSICAL.test(goal) || IN_A_WHILE_HI.test(goal)) return null;
  const mixed = tidy(goal.replace(/\s+(?:karo|kar do|kardo|please)$/i, ""));
  if (named && !named[2] && good(goal)) return upper(goal);
  if (good(mixed) && /\s(?:karo|kar do|kardo)$/i.test(goal)) return upper(mixed);
  return HI_TOLD.test(goal) ? upper(goal) : null;
}

function fromHindi(s: string): string | null {
  if (DEVA_NOT.test(s) || LATER.test(s)) return null;
  const act = powerActHindi(s);
  if (act) return act;
  const m = new RegExp(`^(.*?)(?:^|\\s+)(?:मेर[ाेी]|अपन[ाेी])?\\s*${DEVA}\\s+(?:पर|पे|में|से|का|की|के)\\s*(.*)$`, "u").exec(s);
  const goal = m ? tidy(`${m[1]} ${m[2]}`) : "";
  return goal.length >= 3 && !IN_A_WHILE_HI.test(goal) && DEVA_ORDER.test(goal) ? goal : null;
}
