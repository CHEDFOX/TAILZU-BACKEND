/** CHANGING WHAT A COURSE IS TAUGHT IN, from Babbl's picker (lingoPage.ts) and from its card in a chat (botCards.ts). */
import type { ActionRef } from "../../../../../../shared/types/sdui.js";
import { call, SCREENS, seq } from "../../kit.js";
import { toast } from "../firstRun/parts.js";

/** A course taught in another language from here on: its meanings are written again first (lingo/regloss.ts), then its lesson opens. */
export const teachIn = (target: string, l: { tag: string; name: string }): ActionRef => call("PUT", "/v1/lingo/course", { target, from: l.tag }, {
  ok: seq(toast(`Taught in ${l.name} now`), { kind: "navigate", screenId: SCREENS.lingoSet, params: { target }, replace: true }),
  fail: { kind: "toast", message: "Couldn't change it just now. Nothing was changed.", tone: "error" },
});
