/**
 * THE WORD THAT OPENS THE SAFETY CHECK, typed in Xode's chat: `/safety` with nothing after it. With other words around it, it is talk.
 * Asked before any model and before a plan, so opening the page never spends (routes/bots/botsXode.ts).
 */
export const isSafety = (t: unknown): boolean => typeof t === "string" && /^\s*\/safety\s*$/i.test(t);
