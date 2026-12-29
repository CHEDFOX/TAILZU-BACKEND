/**
 * The desktop's knobs the server holds at a value of its own, over the app's manifest (appKnobsData.ts, which the next
 * sync would rewrite). Below the catalog (a flag the bootstrap already sets is left alone) and below any control console
 * rule (a rule still overrides them), as SMOOTH_FLAGS are.
 *
 * BLIP LEAVES THE PILL AGAIN. A dictation and Alt twice hand Blip from the pill to Ask's guide windows: a peek over the
 * text box (desktop.dictation.peek), and a window of his own over the pill while a question listens
 * (desktop.guide.companion), its card closed until he is pressed (desktop.agent.cardOnDemand), the thread from his
 * antenna to the card with it. They were held off here from Dec 12, after a Windows desktop showed those windows
 * drawing nothing. A check on a Windows machine then read Blip, the card and the peek off the real screen at 100%, 125%
 * and 150% and saw every one, so they are on for everyone again. Off again here, or for one account with a console rule,
 * if he goes missing on a real machine.
 */
export const DESKTOP_FLAGS: Readonly<Record<string, boolean | number>> = {
  "desktop.dictation.peek": true,
  "desktop.guide.companion": true,
  // The card stays closed until it is asked for (by a press on Blip, or by saying so: the server's ui commands).
  "desktop.agent.cardOnDemand": true,
  // THE CONVERSATION GOES ON AFTER AN ANSWER (desktop.agent.thread): on again (Dec 20). It was held off on Dec 19 when it took
  // people talking nearby for the next question with nothing on the screen to show it was listening; Blip is seen listening now.
  "desktop.agent.thread": true,
  // IT LISTENS UNTIL THEY HAVE FINISHED. The app stops a question at a pause of 1.2 s and at 15 s whoever is still talking: a
  // breath between two thoughts sent half a question, and a long one was cut in its middle. Two seconds is a pause that means
  // "over to you", and a minute is more than a question needs; the server's own limit (AGENT_STREAM_MAX_SECONDS) is past both.
  // The same pause in Talk's conversations, which open the same microphone.
  "desktop.agent.pauseEndMs": 2000,
  "desktop.agent.listenMaxMs": 60000,
  "desktop.talk.pauseEndMs": 2000,
  "desktop.window.pauseEndMs": 1700,
  // AN ANSWER IS SAID TO ITS END. The app gave each sentence 15 s from the moment it was sent, the making of its sound included, and
  // then started the next one over it, or put the card away with the last one still being said. A sentence may be 240 characters
  // (lines.ts SAY_MAX), which take 17 s and more to say, and longer in some languages. These are only for a voice that never reports
  // that it has finished; one that does goes on at once. The same for Talk's, and for the whole answer, its card and its run.
  "desktop.agent.voiceWaitMs": 60000,
  "desktop.talk.voiceWaitMs": 60000,
  "desktop.guide.relayPlayMs": 20000,
  "desktop.agent.speechMaxMs": 600000,
  "desktop.agent.deadlineMs": 150000,
  // NOTHING SAID WHILE IT THINKS. After three seconds the app said one of seven English lines picked by chance ("Ooh, good one…",
  // "Interesting…", "Right…"), whatever had been asked and in whatever language: the answer is the first thing heard now. Blip is
  // still seen thinking.
  "desktop.agent.hmm": false,
  // THE ONE KEY ASKS THE MODEL WHERE WORDS GO, at the first pause of a long dictation (docs/word-rules.md, "The switches"). Held here
  // because the desktop build that reads them is not on its main yet, so a sync from there (appKnobsData.ts) leaves them out.
  "desktop.route.decide": true,
  "desktop.route.brainEarly": true,
};

/**
 * ON WINDOWS, WHAT ASK DRAWS IS SEEN. A drawing or a lesson (the board, agent/sketch.ts and lesson.ts) has a window of its own
 * whose shape was its × alone, so that every other click went to the app below; on Windows a shape cuts away what is drawn
 * outside it as well, so a person who asked for a star was shown a round × and nothing else. Without the shape the window lets
 * every click through and takes them only while the pointer is on its ×, as on a Mac. Looked at on a real Windows screen.
 * A window already open keeps the shape it was made with: it holds from the next start.
 *
 * Not on Linux, where a window that lets clicks through is never told where the pointer is: the tasks card, a surface too,
 * would lose its buttons.
 */
export const WINDOWS_FLAGS: Readonly<Record<string, boolean>> = {
  "desktop.surfaces.shape": false,
};
