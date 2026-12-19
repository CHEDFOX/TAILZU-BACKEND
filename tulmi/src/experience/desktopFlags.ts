/**
 * The desktop's knobs the server holds at a value of its own, over the app's manifest (appKnobsData.ts, which the next
 * sync would rewrite). Below the catalog (a flag the bootstrap already sets is left alone) and below any control console
 * rule (a rule still overrides them), as SMOOTH_FLAGS are.
 *
 * BLIP LEAVES THE PILL AGAIN. A dictation and Alt twice hand Blip from the pill to Ask's guide windows: a peek over the
 * text box (desktop.dictation.peek), and a window of his own over the pill while a question listens
 * (desktop.guide.companion), its card closed until he is pressed (desktop.agent.cardOnDemand), the thread from his
 * antenna to the card with it. They were held off here from Dec 12, after a Windows desktop showed those windows
 * drawing nothing. The desktop's own screen check (TAILZU-DESKTOP scripts/guideDraws.js, CI's Windows job) read Blip,
 * the card and the peek off the real screen at 100%, 125% and 150% and saw every one, so they are on for everyone
 * again. Off again here, or for one account with a console rule, if he goes missing on a real machine.
 */
export const DESKTOP_FLAGS: Readonly<Record<string, boolean>> = {
  // BACK TO WHAT WORKED (Dec 19), as it was from Dec 12 to Dec 15: on a real Windows desktop Ask's own Blip window did not
  // grow or come out, his place was wrong, and answers were lost. Until Ask is checked on that machine again: the peek over a
  // text box off, Ask's card in the one window it had before (Blip stays on the pill), the card with the answer, and no
  // microphone left open after an answer (it took people talking nearby as the next question).
  "desktop.dictation.peek": false,
  "desktop.guide.companion": false,
  "desktop.agent.cardOnDemand": false,
  "desktop.agent.thread": false,
};
