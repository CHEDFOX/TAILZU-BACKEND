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
  // The card stays closed until it is asked for (by a press on Blip, or by saying so: the server's ui commands).
  "desktop.agent.cardOnDemand": true,
  // THE CONVERSATION GOES ON AFTER AN ANSWER (desktop.agent.thread): on again (Dec 20). It was held off on Dec 19 when it took
  // people talking nearby for the next question with nothing on the screen to show it was listening; Blip is seen listening now.
  "desktop.agent.thread": true,
};

/**
 * ON WINDOWS, WHAT ASK DRAWS IS SEEN. A drawing or a lesson (the board, agent/sketch.ts and lesson.ts) has a window of its own
 * whose shape was its × alone, so that every other click went to the app below; on Windows a shape cuts away what is drawn
 * outside it as well, so a person who asked for a star was shown a round × and nothing else. Without the shape the window lets
 * every click through and takes them only while the pointer is on its ×, as on a Mac. Looked at on a real Windows screen by
 * TAILZU-DESKTOP scripts/boardDraws.js. A window already open keeps the shape it was made with: it holds from the next start.
 *
 * Not on Linux, where a window that lets clicks through is never told where the pointer is: the tasks card, a surface too,
 * would lose its buttons.
 */
export const WINDOWS_FLAGS: Readonly<Record<string, boolean>> = {
  "desktop.surfaces.shape": false,
};
