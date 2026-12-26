/**
 * "YES" TO WHAT ASK OFFERED. An answer ends with at most one offer ("Want me to find them cheaper on Myntra?") and the run ends with it, so
 * the "yes" is a new run whose words say nothing by themselves. What it accepts is read here, off the conversation (req.thread):
 *
 *   offerTaken(said, thread)  -> the offer they said yes to, or null
 *
 * Free, and strict: only words that are a yes and nothing else ("yes", "haan karo", "go ahead", "please do"), and only when the last thing
 * Ask said ends with an offer. "Yes, the blue one" carries its own meaning and goes to the planner with the conversation, as before.
 */
import type { AgentThreadTurn } from "../../../shared/types/api.js";
import { ASKS_LEAVE } from "./lines.js";

/** The longest offer handed on. */
export const OFFER_MAX = 240;

const YES = /^(?:(?:oh|ok(?:ay)?|um|well|hey)[, ]+)?(?:yes|yeah|yep|yup|ya|yea|sure|absolutely|definitely|of course|ok(?:ay)?|alright|go ahead|go for it|do it|do that|please|please do|yes please|sounds good|let'?s do (?:it|that)|do so|haa?n?(?: ji)?|ji(?: haa?n)?|theek hai|thik hai|kar ?do|karo|kar ?de|haa?n kar(?: ?do|o)?|bilkul|si|sí|oui|ja)(?:[, ]+(?:please|thanks|thank you|do it|do that|do so|go ahead|go for it|sure|yes|yeah|karo|kar ?do|ji|boss|x0|blip|bhai|yaar))*$/i;
const YES_HI = /^(?:हाँ|हां|हा|जी|जी हाँ|जी हां|ठीक है|कर दो|करो|हाँ करो|हां करो|हाँ कर दो|हां कर दो|बिल्कुल|बिलकुल)$/u;

/** An offer in Hinglish or Hindi ("dhoond doon?", "क्या मैं खोल दूँ?"). */
const OFFERS_TOO = /\b(?:kya main|main|mai)\b.*\b(?:doon|dun|du|karoon|karun|karu|dikhaoon|dikhau|dhoondh?oon|kholoon|kholu)\b|(?:दूँ|दूं|करूँ|करूं|खोलूँ|खोलूं|दिखाऊँ|दिखाऊं)\s*\?|\b(?:chahiye|chahoge|chahte)\b.*\?|\b(?:i can|i could)\b.*\bif you(?:'d)? (?:like|want)\b/iu;

/** Words that are a yes, and nothing more. */
export function saysYes(said: string): boolean {
  const w = said.trim().replace(/[’‘]/g, "'").replace(/[.!…।]+$/u, "").replace(/\s+/g, " ");
  return w.length <= 60 && (YES.test(w) || YES_HI.test(w));
}

/** The offer an answer ends with, whole, or null. */
export function offerIn(answer: string | undefined): string | null {
  const text = (answer ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const sentences = text.match(/[^.!?।…]+(?:\.(?=\S)[^.!?।…]*)*[.!?।…]*/gu) ?? [text];
  for (const s of sentences.slice(-2).reverse()) {
    const t = s.trim();
    if (ASKS_LEAVE.test(t) || OFFERS_TOO.test(t)) return t.slice(0, OFFER_MAX);
  }
  return null;
}

/** What a bare "yes" accepts: the offer at the end of the last thing Ask answered. */
export function offerTaken(said: string, thread: readonly Pick<AgentThreadTurn, "answered">[] | undefined): string | null {
  if (!thread?.length || !saysYes(said)) return null;
  return offerIn(thread[thread.length - 1]!.answered);
}
