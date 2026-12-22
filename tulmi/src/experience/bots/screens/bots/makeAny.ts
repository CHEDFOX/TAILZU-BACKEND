/**
 * MAKE A BOT: ONE SENTENCE, ANY KIND OF BOT (src/bots/blueprint/maker.ts, POST /v1/bots/make).
 *
 * ONE STEP, AND NOTHING IS ASKED BACK. The person says what the bot is; the maker decides everything else (when it runs, how it
 * sorts things, what it keeps) and the bot is made: its page opens with Undo. What was decided is changed by talking to the bot.
 * A link to the old second step (its token) opens this page with the sentence it carried.
 *
 * THE SCREEN IS THE BOX. No paragraph explaining what a bot is, no wall of examples: three short ones say "anything" (one that
 * teaches, one that keeps, one that reminds) and the rest is the person's own sentence.
 *
 * Nothing to review before it is made: the checks and a sandbox try happen on the server, and anything is changed afterwards
 * by talking to the bot, or undone in one tap.
 */
import type { ActionRef, ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, chip, page, primaryButton, row, SCREENS, seq, text, title, when } from "../../kit.js";
import { field, inputBox, setState, toast } from "./parts.js";
import { openMakeToken } from "../../../../bots/blueprint/maker.js";
import { said } from "../../said.js";

/** Three, short, and unlike each other: one that teaches, one that keeps, one that reminds. They say "anything" without a list. */
export const MAKE_EXAMPLES = [
  "A patient maths tutor for my daughter",
  "Keep my shop's stock and tell me what's low",
  "Remind me to pay rent on the 1st",
];

/** Where the answer goes: the made bot's page, replacing this one, so Back is not a re-make. */
const landed: ActionSpec = { kind: "navigate", screenId: SCREENS.bot, params: { slug: "$state.res.bot.slug", made: "1" }, replace: true } as ActionSpec;

function making(ctx: BotsCtx, body: Record<string, unknown>): ActionRef {
  return seq(
    setState("making", true),
    { kind: "callEndpoint", method: "POST", path: "/v1/bots/make", body: { ...body, tz: ctx.tzOffsetMinutes }, assignTo: "res",
      onSuccess: seq(setState("making", false), landed), // The server's own reason when it gave one (a bot limit, the day's budget, an app it could not find), else the plain line:
      // every failure used to read "try saying it another way", which sent people rewording a sentence that was never the problem.
      onError: seq(setState("making", false), said("Couldn't make that just now. Try again in a moment.")) } as ActionSpec,
  );
}

const busy = (): Node => when({ truthy: "making" }, row([text("Making it…", { size: 13, color: C.meta })], { justifyContent: "center" }));

/** What is already said: the window's "A bot that…" (say), a first-day idea (idea), or the sentence an old second-step link carried. */
const first = (ctx: BotsCtx): string => (typeof ctx.params.say === "string" ? ctx.params.say : typeof ctx.params.idea === "string" ? ctx.params.idea : openMakeToken(ctx.params.token)?.sentence ?? "").slice(0, 600);

function describe(ctx: BotsCtx): ScreenResponse {
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, title: "Make a bot", nav: "make", state: { sentence: first(ctx), making: false },
    ...(desk ? { maxWidth: 760 } : {}),
    body: [
      title("Make a bot"),
      inputBox([field("make-sentence", "sentence", "A bot that…", { multiline: true })], { ink: true, radius: 18 }),
      row(MAKE_EXAMPLES.map((e) => chip(e, { onPress: setState("sentence", e) })), { gap: 8, flexWrap: "wrap" }),
      busy(),
    ],
    footer: [when({ falsy: "making" }, primaryButton("Make it", { kind: "condition", if: { truthy: "sentence" }, then: making(ctx, { sentence: "$state.sentence" }), else: toast("Say what it should do first.", true) } as ActionSpec, { wide: true }))],
  });
}

export function makeAnyPage(ctx: BotsCtx): ScreenResponse {
  return describe(ctx);
}
