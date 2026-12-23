/**
 * COULD THIS MESSAGE BE A JOB OF SEVERAL PARTS? Read off the words alone, free, before anything is spent.
 *
 *   tellLater(words)   they said to do it and report back: "let me know when it's done", "ho jaye to bata dena"
 *   mayBeJob(words)    that, or several things to do joined together: "find a dentist near me, book Friday and add it to my calendar"
 *
 * Only a yes here pays for the planner (plan.ts), which may still say it is not one, and then the message is answered as any other.
 * Said yes to when unsure: English, Hinglish and Hindi are read by their verbs, a long message in another script or joined the way other
 * languages join is left to the planner.
 */
const TELL = [
  /\b(?:tell|let|ping|notify|message|update|alert)\s+me\b(?:\s+know)?\s+(?:when|once|after|as soon as)\s+(?:(?:it|that|this|everything|all|you|they)(?:'s|’s|'re|’re| is| are| has been)?|(?:it|all|everything)(?:'s|’s| is)? all)\s*(?:all\s+)?(?:been\s+)?(?:done|ready|finished|sorted|complete|booked|sent)\b/i,
  /\b(?:in the background|report back|get back to me when|while i(?:'m|’m| am) (?:away|out|asleep|busy|driving|in a meeting))\b/i,
  /\b(?:ho\s*j(?:aye|ae|aaye|ane)|kar(?:ke|\s+ke))\b.{0,12}\b(?:bata|batana|batao|bol)\w*/i,
  /हो\s*जा(?:ए|ये|ने).{0,12}बता|करके\s+बता/,
];

const LEAD = /^(?:(?:hey|hi|ok|okay|so|please|pls|plz|kindly|also|then|and|now|first|next|finally|just|to|x0|xobe|zara|bhai|yaar|(?:can|could|would|will)\s+you|i(?:'d| would) like you to|i (?:need|want) you to|help me|go(?:\s+and)?|go ahead and)[\s,:]+)+/i;
const DOES = /^(?:find|search|look|check|compare|research|book|reserve|add|put|create|make|draft|write|send|email|e-mail|mail|message|text|whatsapp|call|schedule|set|remind|move|reschedule|cancel|update|change|delete|remove|clear|order|buy|get|pick|choose|plan|organi[sz]e|sort|summari[sz]e|sum|translate|read|collect|gather|list|save|share|invite|post|publish|upload|download|fill|prepare|build|track|note|log|record|turn|convert|pay|renew|register|apply|reply|respond|forward|arrange|work|figure|open|close|assign)\b(?!\s+(?:me|us)\s+(?:about|what|why|how)\b)/i;
/** Hinglish puts the verb at the end: "flight dhundo", "usko mail bhej do". */
const DOES_LATE = /\b(?:kar(?:o|na|\s*d[oe]\w*)|bhej(?:o|na|\s*d[oe]\w*)|dhu+nd(?:h)?(?:o|na|\s*[dl]o)|bana(?:o|na|\s*d[oe]\w*)|dekh(?:o|na|\s*lo)|likh(?:o|na|\s*do)|laga(?:o|na|\s*do)|daal(?:o|na|\s*do)|nikal(?:o|na|\s*do)|rakh(?:o|na|\s*do)|bula(?:o|na|\s*do)|manga(?:o|na|\s*do))\s*(?:na|please|pls)?$/i;
const DOES_HI = /(?:करो|करना|कर\s*दो|कर\s*देना|भेजो|भेज\s*दो|भेज\s*देना|ढूंढो|ढूँढो|खोजो|बनाओ|बना\s*दो|देखो|देख\s*लो|लिखो|लिख\s*दो|लगाओ|लगा\s*दो|डालो|डाल\s*दो|रखो|रख\s*दो|बुक\s*करो|निकालो|मंगाओ)\s*$/;
const JOIN = /[\n;,•]+|(?<=[a-z\u0900-\u097F0-9)])[.!।](?:\s+|$)|\s+(?:and\s+then|and\s+also|and|then|after\s+that|also|plus|phir|fir|aur|uske\s+baad)\s+|\s+(?:और|फिर|उसके\s*बाद|तथा)\s+|\s&\s/iu;
/** How other languages in Latin letters say "and then". */
const JOIN_ELSE = /\b(?:y\s+(?:luego|después|despues|también)|luego|et\s+(?:puis|ensuite)|puis|ensuite|und\s+dann|danach|anschließend|e\s+depois|depois|e\s+poi|poi|en\s+dan|daarna|lalu|kemudian|ve\s+sonra|sonra|kisha)\b/i;
const QUESTION = /^(?:what|who|whom|whose|why|how|when|where|which|is|are|am|was|were|do|does|did|should|has|have|kya|kaun|kab|kahan|kaise|kyu\w*)\b/i;

export const tellLater = (words: string): boolean => TELL.some((r) => r.test(words));

export function mayBeJob(words: string): boolean {
  const t = words.trim();
  if (t.length < 20 || t.length > 6000) return false;
  if (tellLater(t)) return true;
  const letters = t.match(/\p{L}/gu) ?? [];
  const other = letters.filter((c) => !/[\p{Script=Latin}\p{Script=Devanagari}]/u.test(c)).length;
  if (letters.length && other / letters.length > 0.5) return t.length > (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t) ? 20 : 45);
  if (t.length > 40 && JOIN_ELSE.test(t)) return true;
  const parts = t.split(JOIN).map((p) => (p ?? "").trim().replace(LEAD, "")).filter(Boolean);
  if (QUESTION.test(parts[0] ?? "")) return false;
  return parts.filter((p) => DOES.test(p) || DOES_LATE.test(p) || DOES_HI.test(p)).length >= 2;
}
