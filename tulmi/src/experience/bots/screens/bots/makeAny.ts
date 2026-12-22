/**
 * MAKE A BOT: ONE SENTENCE, ANY KIND OF BOT (src/bots/blueprint/maker.ts, POST /v1/bots/make).
 *
 * ONE SCREEN, ONE CARD. A tall card with the bot standing at the top of it, the name the person gives it, and their words
 * under that; Make it. The name is theirs to choose (it is what they type after "/" in Xobe); left empty, the maker names it. No
 * paragraph explaining what a bot is and no examples: the placeholder is the whole invitation.
 *
 * NOTHING IS ASKED BACK AND NOTHING IS SHOWN AFTER. The maker decides everything else (when it runs, how it sorts things, what
 * it keeps), and the person is back with Xobe, who says the bot is ready: a bot is not opened on its own anywhere in the app,
 * it is asked for through Xobe. There is no page of its tables, jobs and settings to look over: how it is
 * going is told in the person's daily update (routines/daily.ts) and seen in Activities, and anything is changed by talking to
 * the bot. A link to the old second step (its token) opens this page with the sentence it carried.
 */
import type { ActionRef, ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, botAvatar, botBuddy, botMoment, canBuddy, col, page, primaryButton, row, seq, text, title, when } from "../../kit.js";
import { field, lookOf, setState, toast } from "./parts.js";
import { openMakeToken } from "../../../../bots/blueprint/maker.js";
import { said } from "../../said.js";
import { toTalk } from "../shell/modeHead.js";

/** The whole invitation: what a bot can be, in the words of somebody about to say it. */
export const MAKE_PLACEHOLDER = "Tell me who your bot should be, or what it should do for you…";
/** Its name is theirs to choose: it is what they type after "/" in Xobe. Left empty, the maker names it. */
export const NAME_PLACEHOLDER = "Name your bot";

/**
 * Where the answer goes: BACK TO XOBE. No bot is opened on its own anywhere in the app; a made bot is asked for through Xobe,
 * and Xobe's chat already holds the line that it is ready (bots/service.ts readyWords).
 */
const landed: ActionSpec = toTalk;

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

/** The bot at the top of the card: Blip on a little stage where the build draws him, else the neutral avatar. */
function standing(ctx: BotsCtx, desk: boolean): Node {
  const look = lookOf("make", "stone");
  return row([canBuddy(ctx)
    ? botBuddy({ kind: "custom", color: look.color, life: "make", width: desk ? 160 : 140, height: desk ? 150 : 132, size: desk ? 96 : 84, state: "idle", avatar: "blip", ...botMoment(ctx, "juggle", "loop") })
    : botAvatar(look, 64)], { justifyContent: "center" });
}

function describe(ctx: BotsCtx): ScreenResponse {
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, title: "Make a bot", nav: "make", state: { name: "", sentence: first(ctx), making: false },
    ...(desk ? { maxWidth: 640 } : {}),
    body: [
      title("Make a bot"),
      // ONE TALL CARD: the bot on top, the words under him. The field is as tall as the card leaves it, so the whole card reads
      // as the place to write.
      col([
        standing(ctx, desk),
        // Its name first, a line of its own under the bot, then what it is.
        col([field("make-name", "name", NAME_PLACEHOLDER, { size: 22 })], { borderBottomWidth: 1, borderColor: C.line, paddingBottom: 6 }),
        field("make-sentence", "sentence", MAKE_PLACEHOLDER, { multiline: true, size: 17 }),
      ], {
        borderWidth: 1.5, borderColor: C.ink, borderRadius: 28, backgroundColor: C.paper, paddingTop: 22, paddingBottom: 18, paddingHorizontal: 20, gap: 14,
        minHeight: desk ? 380 : 400,
      }),
      busy(),
    ],
    footer: [when({ falsy: "making" }, primaryButton("Make it", { kind: "condition", if: { truthy: "sentence" }, then: making(ctx, { sentence: "$state.sentence", name: "$state.name" }), else: toast("Say what it should be first.", true) } as ActionSpec, { wide: true }))],
  });
}

export function makeAnyPage(ctx: BotsCtx): ScreenResponse {
  return describe(ctx);
}
