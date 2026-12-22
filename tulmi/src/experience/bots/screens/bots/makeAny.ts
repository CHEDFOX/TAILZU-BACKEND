/**
 * MAKE A BOT: ONE SENTENCE, ANY KIND OF BOT (src/bots/blueprint/maker.ts, POST /v1/bots/make).
 *
 *   describe   a box and a few varied examples (any kind of bot: one to talk to, one that teaches, ones that keep, watch
 *              and do); Make it sends the sentence. The answer is either questions — the next step,
 *              drawn from the token they came in — or the bot, made: its page opens with what it said about itself and Undo
 *   ask        at most two questions, each a row of chips to tap; Make it sends the answers with the token
 *
 * Nothing to review before it is made: the checks and a sandbox try happen on the server, and anything is changed afterwards
 * by talking to the bot, or undone in one tap.
 */
import type { ActionRef, ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, C, chip, col, meta, page, primaryButton, row, SCREENS, sectionLabel, seq, text, title, when } from "../../kit.js";
import { field, inputBox, setState, toast } from "./parts.js";
import { openMakeToken } from "../../../../bots/blueprint/maker.js";
import { said } from "../../said.js";

/**
 * A bot can be anything: the examples say so. Someone to talk to and someone who teaches come first, because a screen of
 * trackers and reminders reads as "a bot is a tracker"; then the ones that keep, watch and do.
 */
export const MAKE_EXAMPLES = [
  "A patient maths tutor for my daughter in class 7, who explains with examples from cricket.",
  "Someone to practise job interviews with, who tells me honestly how I did.",
  "Keep my shop's stock and tell me every evening what's running low.",
  "Track our household expenses from the bills that come to my Gmail, by category.",
  "Update my listings on my seller site when stock changes, and ask me before saving.",
  "Remind me to pay rent on the 1st and keep a record of what I paid.",
];

/** Where the answer goes: questions to the ask step, the made bot to its page (replacing this one, so Back is not a re-make). */
const landed: ActionSpec = {
  kind: "condition", if: { eq: ["res.kind", "questions"] },
  then: { kind: "navigate", screenId: SCREENS.make, params: { step: "ask", token: "$state.res.token" } },
  else: { kind: "navigate", screenId: SCREENS.bot, params: { slug: "$state.res.bot.slug", made: "1", said: "$state.res.said" }, replace: true },
} as ActionSpec;

function making(ctx: BotsCtx, body: Record<string, unknown>): ActionRef {
  return seq(
    setState("making", true),
    { kind: "callEndpoint", method: "POST", path: "/v1/bots/make", body: { ...body, tz: ctx.tzOffsetMinutes }, assignTo: "res",
      onSuccess: seq(setState("making", false), landed), // The server's own reason when it gave one (a bot limit, the day's budget, an app it could not find), else the plain line:
      // every failure used to read "try saying it another way", which sent people rewording a sentence that was never the problem.
      onError: seq(setState("making", false), said("Couldn't make that just now. Try again in a moment.")) } as ActionSpec,
  );
}

const busy = (): Node => when({ truthy: "making" }, row([text("Making it — working out how it should do its job, then checking and trying it…", { size: 13, color: C.meta })], { justifyContent: "center" }));

/** What Home already said: the window's "A bot that…" (say) or a first-day idea (idea). */
const first = (ctx: BotsCtx): string => (typeof ctx.params.say === "string" ? ctx.params.say : typeof ctx.params.idea === "string" ? ctx.params.idea : "").slice(0, 600);

function describe(ctx: BotsCtx): ScreenResponse {
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, title: "Make a bot", nav: "make", state: { sentence: first(ctx), making: false },
    ...(desk ? { maxWidth: 760 } : {}),
    body: [
      title("Make a bot"),
      meta("Say who or what it should be: someone to talk to, a tutor, an adviser, or something that keeps track, watches, reminds and does things for you. It's made in one go, with its own way of working, and you change it by talking to it.", { size: 14, lines: 5 }),
      inputBox([field("make-sentence", "sentence", "A bot that…", { multiline: true })], { ink: true, radius: 18 }),
      col([sectionLabel("For example"), ...MAKE_EXAMPLES.map((e) => chip(e, { onPress: setState("sentence", e) }))], { gap: 8 }),
      busy(),
    ],
    footer: [when({ falsy: "making" }, primaryButton("Make it", { kind: "condition", if: { truthy: "sentence" }, then: making(ctx, { sentence: "$state.sentence" }), else: toast("Say what it should do first.", true) } as ActionSpec, { wide: true }))],
  });
}

function ask(ctx: BotsCtx): ScreenResponse {
  const t = openMakeToken(ctx.params.token);
  if (!t) return describe(ctx);
  const answers: Record<string, string> = {};
  const state: Record<string, unknown> = { making: false };
  for (const q of t.questions) { answers[q.id] = `$state.a_${q.id}`; state[`a_${q.id}`] = ""; }
  return page(ctx, {
    back: true, title: "Make a bot", nav: "make", state,
    ...(ctx.client === "desktop" ? { maxWidth: 760 } : {}),
    body: [
      title("Two quick things"),
      meta(t.sentence, { size: 14, lines: 3 }),
      ...t.questions.map((q) => col([
        text(q.ask, { size: 16, weight: 600, lineHeight: 22 }),
        row(q.options.flatMap((o) => [
          when({ eq: [`a_${q.id}`, o] }, chip(o, { selected: true })),
          when({ neq: [`a_${q.id}`, o] }, chip(o, { onPress: setState(`a_${q.id}`, o) })),
        ]), { gap: 8, flexWrap: "wrap" }),
      ], { gap: 10 })),
      meta("Skip any you don't mind about: it picks a sensible one.", { size: 12, color: C.idle }),
      busy(),
    ],
    footer: [when({ falsy: "making" }, primaryButton("Make it", making(ctx, { token: ctx.params.token, answers }), { wide: true }))],
  });
}

export function makeAnyPage(ctx: BotsCtx): ScreenResponse {
  return ctx.params.step === "ask" ? ask(ctx) : describe(ctx);
}
