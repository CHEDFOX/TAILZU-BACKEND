/**
 * "DOES IT WORK OFFLINE?", the same answer everywhere it is asked: the site's page, its questions, the landing pages and llms.txt.
 *
 * The phone and desktop apps can write a dictation with no internet, plainly, by the device's own recognition (the apps' docs:
 * TAILZU-FRONTEND docs/STREAMING.md, TAILZU-DESKTOP docs/third-party/vosk-browser.md). That is only true for the person asking
 * once those releases are the ones they would get, so it follows OFFLINE_LIVE.
 */
import { getConfig } from "../config.js";

export function offlineAnswer(): { breath: string; full: string; fact: string } {
  if (getConfig().OFFLINE_LIVE) {
    return {
      breath: "Plain words, yes. The polish needs a connection.",
      full: "For dictation, yes, in plain words. With no connection your phone or computer writes what you say by itself, without the clean-up. On an iPhone or a computer, turn on Write without internet in Settings first. Everything else needs a connection.",
      fact: "Dictation works without internet, in plain words with no clean-up, written by the phone or computer itself (on an iPhone or a computer, turned on in Settings first). Everything else needs an internet connection.",
    };
  }
  return {
    breath: "No. It needs a connection to hear you.",
    full: "No. Recognition and cleanup run on servers, so X0 Bot needs a connection.",
    fact: "Needs an internet connection; there is no offline mode.",
  };
}
