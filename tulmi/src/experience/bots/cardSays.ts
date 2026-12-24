/**
 * WHAT WENT WRONG, SAID IN THE CARD. A card over the page (BotCard `overlay`) is drawn above the app's toasts: on the phone it is a
 * modal, in the window its veil sits over them. So a toast fired while the card is still up cannot be read, and the press looks like
 * it did nothing. Such a card says it in a line of its own instead. A toast fired as the card goes is read as ever.
 *
 *   const says = cardSays("aboutSaid");
 *   extra: [field, says.line]                          the line, where the eye is: by the field or the row it is about
 *   onPress: says.fresh(call(…, { fail: says.say("Couldn't save that. Try again.") }))
 *
 * `fresh` takes the last words away before the press runs. A field's onChange may do it too (`clear`), but the window runs no onChange
 * on a field, so a press must never count on that alone.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../shared/types/sdui.js";
import { C, seq, text, when } from "./kit.js";

export interface CardSays {
  /** Says it. */
  say: (message: string) => ActionSpec;
  /** A failed call: the server's own words when it gave a reason, else `generic` (said.ts, in the card). */
  sayWhy: (generic: string) => ActionSpec;
  clear: ActionSpec;
  /** The last words gone, then the press. */
  fresh: (then: ActionRef) => ActionRef;
  line: Node;
}

/** `key`: the card's own place in the page's state. Nothing has to start it: no words there is no line. */
export function cardSays(key: string): CardSays {
  // `.text`, because that is how the translator knows a value put in the state is words to be read (experience/i18n.ts setState).
  const path = `${key}.text`;
  const say = (message: string): ActionSpec => ({ kind: "setState", path, value: message });
  const clear = say("");
  return {
    say, clear,
    sayWhy: (generic) => ({ kind: "condition", if: { truthy: "lastError.message" }, then: say("$state.lastError.message"), else: say(generic) }),
    fresh: (then) => seq(clear, then),
    line: when({ truthy: path }, text("", { size: 13, weight: 500, lineHeight: 18, color: C.ink, bind: path })),
  };
}
