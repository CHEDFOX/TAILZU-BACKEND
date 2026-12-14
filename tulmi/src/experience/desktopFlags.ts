/**
 * The desktop's knobs the server holds at a value of its own, over the app's manifest (appKnobsData.ts, which the next
 * sync would rewrite). Below the catalog (a flag the bootstrap already sets is left alone) and below any control console
 * rule (a rule still overrides them), as SMOOTH_FLAGS are.
 *
 * BLIP STAYS IN THE PILL. A dictation and Alt twice both hand Blip from the pill to Ask's guide windows: a peek over
 * the text box (desktop.dictation.peek), and a window of his own over the pill while a question listens
 * (desktop.guide.companion), its card closed until he is pressed (desktop.agent.cardOnDemand). On a Windows desktop
 * those windows drew nothing: the pill let him go, nothing else showed him, and he was simply gone until the next press
 * gave him back. Off, he stays in the pill doing what is happening (listening, writing, looking), and a question's card
 * comes up as soon as it is asked, in the one overlay window. Turn them back on here (or with a console rule) once the
 * hand-off shows him on Windows.
 */
export const DESKTOP_FLAGS: Readonly<Record<string, boolean>> = {
  "desktop.dictation.peek": false,
  "desktop.guide.companion": false,
  "desktop.agent.cardOnDemand": false,
};
