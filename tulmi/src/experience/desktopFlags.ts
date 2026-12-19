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
  "desktop.dictation.peek": true,
  "desktop.guide.companion": true,
  // ASK, CALM AGAIN (Dec 19). On a real Windows desktop Ask "talked by itself" and answered with only its "hmm": after each
  // answer the microphone stayed open for a follow-up (desktop.agent.thread, up to two minutes), and whatever it heard there
  // (people talking, a video) was taken as the next question; with the card closed until Blip is pressed, and Blip himself
  // not drawn on that machine, nothing showed it was listening or what it answered. Until Blip is seen there again: one
  // question, one answer, and the answer's card open with it, so what Ask says (or what went wrong) is on the screen.
  "desktop.agent.thread": false,
  "desktop.agent.cardOnDemand": false,
};
