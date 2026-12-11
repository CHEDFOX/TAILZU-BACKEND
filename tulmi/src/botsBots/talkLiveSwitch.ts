/**
 * WHETHER TALK'S VOICE MODE IS ONE LIVE CONVERSATION FOR THIS PERSON (TALK_REALTIME, TALK_RT_ALLOW in config.ts; botsBots/talkLive.ts;
 * docs/talk-door.md section 6e). One place reads it, so the screen that decides which talking screen to draw and the door that answers
 * the phone's offer can never disagree. Light on purpose: the screens import it, and nothing of the live session comes with it.
 */
import { getConfig } from "../config.js";
import { talkAllowed } from "./talkLiveWords.js";

/** The switch, the server's key, and TALK_RT_ALLOW (empty: everyone). Nothing here about money. */
export function talkRealtimeFor(userId: string | null | undefined): boolean {
  const cfg = getConfig();
  if (!userId || !cfg.TALK_REALTIME || !cfg.OPENAI_API_KEY) return false;
  return talkAllowed(cfg.TALK_RT_ALLOW, userId);
}
