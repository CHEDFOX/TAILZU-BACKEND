/**
 * HOW HARD AN ASK IS, READ FOR NOTHING (code/chat/question.ts's way): quick, or think.
 *
 *   depthOf(words) -> { depth: "quick" | "think", why: string[] }
 *
 * think is for what a small model most often gets confidently wrong: maths past a sum in the head, a why or a how asked in depth,
 * a comparison, a plan, code, and a JUDGEMENT they will act on (should I buy, sign, take, trust this). Everything else is quick. The decide model may raise quick to think (its `depth`); it never lowers
 * what these rules read (askDecide/index.ts). English, Hinglish and Hindi. Pure: the same words give the same answer.
 */

export const DEPTHS = ["quick", "think"] as const;
export type Depth = (typeof DEPTHS)[number];

const hindi = (words: string[]): RegExp => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.join("|")})`, "u");

/** Working something out: a calculation word, or a sum of three numbers or more, or one with big numbers. */
const MATHS = /\b(?:calculate|calculation|compute|solve|equation|integral|derivative|differentiate|integrate|probability|percent(?:age)?|compound\s+interest|simple\s+interest|emi|square\s+root|cube\s+root|factorial|prove|proof|hisaab|hisab|calculate\s+karo)\b/i;
const SUM = /\d[\d,.]*\s*(?:[-+*/×÷^x]|\bplus\b|\bminus\b|\btimes\b|\bdivided\s+by\b)\s*\d[\d,.]*\s*(?:[-+*/×÷^x]|\bplus\b|\bminus\b|\btimes\b|\bdivided\s+by\b)\s*\d/i;
const BIG_SUM = /\d{3,}[\d,.]*\s*(?:[*/×÷^x]|\btimes\b|\bdivided\s+by\b)\s*\d{2,}|\d{2,}[\d,.]*\s*(?:[*/×÷^x]|\btimes\b|\bdivided\s+by\b)\s*\d{3,}/i;
const MATHS_HI = hindi(["गणना", "हल\\s+करो", "प्रतिशत", "ब्याज"]);
/** A share of a number, or tax, a discount or a tip on one: "18% of 2,450", "add GST", "20% off 1,999". */
const PERCENT = /\d[\d,.]*\s*%\s*(?:of|on|off|on\s+top)\b|\b(?:gst|vat|tds|tax|discount|tip|markup|margin)\b[^.?!]*\d|\d[^.?!]*\b(?:gst|vat|tds|tax|discount|tip|markup|margin)\b/i;

/** A why or a how asked in depth, or an explanation asked for step by step. */
const DEEP = /\b(?:in\s+(?:depth|detail)|step\s+by\s+step|walk\s+me\s+through|explain\s+(?:how|why)|how\s+(?:exactly|does\s+\w+(?:\s+\w+)?\s+work)|why\s+(?:exactly|really)|root\s+cause|reason\s+(?:through|it\s+out)|think\s+(?:it\s+)?through|detail\s+mein|vistar\s+se|samjha(?:o|iye)\s+(?:detail|vistar))\b/i;
const DEEP_HI = hindi(["विस्तार\\s+से", "कैसे\\s+काम\\s+करता", "समझाओ"]);

/** One to take out of many: "best phones under 20,000", "the best restaurant in Delhi", "sabse accha phone 20000 ke andar". Not a way of doing
 *  it ("the best way to boil eggs"), and not a closing ("best regards"). */
export const PICK = new RegExp([
  String.raw`\bbest\s+(?!(?:way|ways|practices?|regards|wishes|friends?|part|of luck)\b)(?:[\w-]+\s+){1,4}?(?:under|below|within|around|near|for|in|to\s+(?:buy|get|eat|visit|watch|use))\b`,
  String.raw`\b(?:sab ?se (?:accha|acha|achha|acchi|achi|badhiya|sahi)|best)\s+(?!(?:ways?|tarika|tareeka|tariqa|dost|friends?|practices?|regards|wishes|part|of luck)\b)(?:[\w-]+\s+){0,5}?(?:ke (?:andar|liye|neeche|niche|paas)|se (?:kam|sasta)|me|mein|kaun ?s[aei]|kon ?s[aei]|kya hai|bata(?:o| ?do))\b`,
].join("|"), "i");
export const PICK_HI = hindi(["सबसे\\s+(?:अच्छ[ाीे]|बढ़िया|बढ़िया)(?!\\s+(?:तरीका|तरीक़ा|दोस्त))"]);
/**
 * A judgement they will act on: whether to buy, sign, take, trust or do something, whether it is any good, true, safe or fair. Answered at
 * once by the quickest model it was a shrug ("I can't judge the quality from this ad"), and it is the question where being right matters most.
 */
const JUDGE = new RegExp([
  // Whether a thing may be taken, given or mixed, and with what: the answer somebody could be hurt by.
  String.raw`\b(?:can|may|could) (?:i|we|he|she|they|you|my \w+|a \w+)\b[^.?!]*\b(?:take|drink|eat|have|give|use|mix|combine|swallow|apply|put)\b[^.?!]*\b(?:with|while|during|pregnant|together|to (?:my|a|an|the|our) (?:\w+ )?(?:dogs?|cats?|pets?|bab(?:y|ies)|child(?:ren)?|kids?|toddler|infant|son|daughter|mother|father|mom|mum|dad))\b`,
  String.raw`\b(?:can|may|could) (?:i|we)\b[^.?!]*\b(?:mix|combine)\b|\bis it (?:ok|okay|fine|alright|all right|bad|harmful) (?:to|if|for)\b`,
  String.raw`\bkya\b[^.?!]*\b(?:dawai|dawa|dawaai|goli|tablet|medicine|syrup)\b[^.?!]*\b(?:le|de|kha|pi|mila) (?:sakt[aei]|lu|loo|lun|du|doon|dun)\b`,
  PICK.source,
  String.raw`\b(?:should|shall|ought|must) (?:i|we)\b[^.?!]*\b(?:buy|get|sign|accept|take|join|sell|invest|trust|believe|pay|go for|choose|pick|switch|upgrade|quit|leave|worry|be worried|see a doctor|reply|agree|skip|wait|order|book|rent|keep|return|go ahead|proceed)\b`,
  String.raw`\b(?:can|do|would|could) (?:i|we|you) (?:really |actually )?(?:trust|believe|rely on|count on)\b`,
  String.raw`\bworth\b`,
  String.raw`\b(?:any|no) good\b`,
  String.raw`\b(?:quality|reality|sanity|fact|background|safety)[- ]?check\b`,
  String.raw`\b(?:audit|critique|evaluate|assess|vet|fact-?check)\b`,
  String.raw`\b(?:review|judge|rate) (?:this|that|it|these|those|them|my|the)\b`,
  String.raw`\b(?:is|are|was|were|does|do|will) (?:this|that|it|these|those|they|the|he|she|my)\b[^.?!]*\b(?:good|bad|legit|legitimate|genuine|real|fake|original|authentic|a scam|scam|fraud|safe|risky|dangerous|reliable|trustworthy|true|fair|reasonable|overpriced|expensive|durable|last|fit|suit)\b`,
  String.raw`\b(?:good|bad|fair|decent|great|terrible) (?:deal|price|idea|buy|offer|choice|investment|value|time to)\b`,
  String.raw`\b(?:what(?:'s| is| are|re)? (?:your|ur) (?:opinion|take|verdict|thoughts?|advice|view)|what do you (?:think|reckon|suggest|recommend|make of)|what would you (?:do|pick|choose|buy))\b`,
  String.raw`\b(?:recommend|recommendation|suggest (?:me|a|an|some|the)|how (?:good|bad|reliable|safe|legit|accurate|true|big a deal) (?:is|are)|red flags?|too good to be true|or not\s*$|buy or)\b`,
  // Hinglish: "lena chahiye", "ye pant kaisi hai", "sahi rahega", "asli hai kya", "paisa vasool". How the weather or someone is ("mausam kaisa
  // rahega", "aap kaise ho") is no judgement: kaisa counts only of a thing pointed at.
  String.raw`\b(?:chahiye|chaiye|chahie)\b|\b(?:ye|yeh|yah|woh?|is|iska|iski|iske|inka|inki)\b[^.?!]*\bkais[aei] (?:hai|hain|rahega|rahegi|lag)|\b(?:sahi|theek|thik|accha|acha|achha|badhiya|bekar|bakwas|asli|nakli|faltu)\b[^.?!]*\b(?:hai (?:kya|na|ya)|hain (?:kya|ya)|rahega|rahegi|hoga|hogi)\b|\bkya\b[^.?!]*\b(?:sahi|theek|thik|accha|acha|achha|badhiya|bekar|bakwas|asli|nakli)\b|\bpaisa vasool\b`,
].join("|"), "i");
const JUDGE_HI = hindi(["चाहिए", "(?:ये|यह|वो|वह|इस|इसका|इसकी)(?=\\s)[^.?!।]*कैस[ाीे]\\s+(?:है|हैं|रहेगा|रहेगी)", "सही\\s+(?:है|रहेगा)", "अच्छ[ाीे]\\s+(?:है|हैं|रहेगा)", "असली", "नकली", "ठीक\\s+(?:है\\s+क्या|रहेगा)"]);

/** Weighing one thing against another. */
const COMPARE = /\b(?:compare|comparison|versus|vs\.?|better\s+than|difference\s+between|differences?\s+(?:of|in)|pros\s+and\s+cons|trade-?offs?|which\s+(?:[\w-]+\s+){0,3}?(?:is|are|should\s+i|do\s+i|to)\s+(?:the\s+)?(?:better|best|cheaper|faster|safer|pick|choose|buy|get|take)|kaun\s*sa\s+(?:behtar|accha|achha)|farak|fark)\b/i;
const COMPARE_HI = hindi(["तुलना", "अंतर", "फ़र्क", "फर्क", "कौन\\s+सा\\s+बेहतर"]);

/** A plan: steps, a schedule, a strategy. */
const PLAN = /\b(?:plan(?:ning)?\s+(?:for|out|a|an|my|the|how)|make\s+(?:a|me\s+a)\s+plan|itinerary|roadmap|strategy|break\s+(?:it|this|that)\s+down|plan\s+banao|yojana)\b/i;
const PLAN_HI = hindi(["योजना", "प्लान\\s+बनाओ"]);

/** Code: a language, a construct, or code itself in the words. */
const CODE = /\b(?:coding|(?:write|the)\s+code|code\s+(?:for|that|to)|function|regex|regexp|sql|query\s+for|script|algorithm|bug|debug|stack\s*trace|compile|compiler|python|javascript|typescript|java|kotlin|swift|rust|golang|c\+\+|bash|shell\s+command|api\s+call|json\s+schema|big[- ]o)\b|=>|\(\)\s*\{|;\s*$/im;

/** The rules' read. */
export function depthOf(raw: string): { depth: Depth; why: string[] } {
  const w = raw.trim();
  const why: string[] = [];
  if (MATHS.test(w) || SUM.test(w) || BIG_SUM.test(w) || MATHS_HI.test(w) || PERCENT.test(w)) why.push("maths");
  if (DEEP.test(w) || DEEP_HI.test(w)) why.push("deep");
  if (COMPARE.test(w) || COMPARE_HI.test(w)) why.push("compare");
  if (PLAN.test(w) || PLAN_HI.test(w)) why.push("plan");
  if (CODE.test(w)) why.push("code");
  if (JUDGE.test(w) || JUDGE_HI.test(w) || PICK_HI.test(w)) why.push("judge");
  return { depth: why.length ? "think" : "quick", why };
}

/** The deeper of two reads: the model may raise the rules' quick, never lower their think. */
export const deeper = (a: Depth, b: Depth | null | undefined): Depth => (a === "think" || b === "think" ? "think" : "quick");
