/**
 * IS THIS AN ASK TO GO INTO A CALL NOW? Read off the words alone (routes/bots/botsTalk.ts), and narrowly: a bot in the wrong call, or in one
 * at the wrong time, is worse than a question.
 *
 *   joinAsk(words, { asked }) -> { url? } | null
 *
 *   yes   "join this https://meet.google.com/abc-defg-hij", "take notes of my meeting", "can you sit in on this call", and a link on its
 *         own right after "Which meeting?" (`asked`)
 *   no    a time of its own ("join it at 5"), someone else's going ("should I join?"), "don't join", a meeting to be set up
 */
import { meetingOf } from "./words.js";

const JOIN = /\b(?:join|attend|sit\s+in|go\s+in(?:to)?|hop\s+on|take\s+notes?|note\s+(?:down|this)|record|send\s+(?:your|the|a)\s+bot|likh(?:o|na)?|notes?\s+(?:lo|le\s+lo|lena))\b/i;
const CALL = String.raw`(?:meeting|call|stand-?up|sync|huddle)`;
/** With no link the whole message has to be the ask. */
const WHOLE = new RegExp(String.raw`^(?:(?:hey|ok|please|can\s+you|could\s+you|x0)[\s,]+)*(?:join|attend|sit\s+in\s+on|record|take\s+(?:the\s+)?notes?\s+(?:of|in|for|on|from))\s+(?:my|this|the|our)\s+(?:\w+\s+)?${CALL}(?:\s+(?:now|please|for\s+me|and\s+take\s+(?:the\s+)?notes?))*[\s.!?]*$`, "i");
const NOT = /\b(?:don'?t|do\s+not|mat|without|should\s+(?:i|we)|can\s+(?:i|we)|(?:i|we)(?:'ll|\s+will|\s+can'?t|\s+could(?:n'?t)?)|how\s+(?:do|to|can)|schedule|set\s+up|invite|tell|send\s+(?:this|it)\s+to|remind|yesterday|last)\b/i;
const LATER = /\b(?:tomorrow|tonight|later|kal|next|at\s+\d|\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)|on\s+(?:mon|tue|wed|thu|fri|sat|sun)|in\s+\d+\s*(?:min|hour|hr))/i;

export function joinAsk(words: string, o: { asked?: boolean } = {}): { url?: string } | null {
  const s = String(words ?? "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 600) return null;
  const url = meetingOf(s)?.url;
  const rest = s.replace(/https?:\/\/\S+|meet\.google\.com\/\S+/gi, " ").trim();
  if (NOT.test(rest) || LATER.test(rest)) return null;
  if (url) return (o.asked && rest.split(/\s+/).length <= 6) || (JOIN.test(rest) && rest.split(/\s+/).length <= 14) ? { url } : null;
  return WHOLE.test(s) ? {} : null;
}
