/**
 * MAKING YOUR BOT FOR THE WALL: ONE CARD, THREE STEPS, THE BOT AT THE TOP (docs/wall.md).
 *
 * The first time someone opens the Wall it comes up over the page like the permission cards do (firstRun/aiConsentCard.ts,
 * a BotCard with the tiny bot playing across its top):
 *
 *   1. Name it      one word, no spaces, nobody else's. The name is asked of the server as it is typed
 *                   (GET /v1/botsapp/wall/handle), and the line under the field says whether it is free
 *   2. Imagine it   what they imagine their virtual friend to be like, in their own words; a few to start from
 *   3. Set          POST /v1/botsapp/wall/me makes it; the bot cheers, and the card goes
 *
 * "Not now" closes it for this visit: the Wall can be read without a bot, and the header offers to make one.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, atText, botCard, box, call, canMove, col, C, FACE, icon, labelled, row, seq, text, when } from "../../kit.js";
import { CARD_BOT, line, permitStep, setState, toast } from "../firstRun/parts.js";

const NAME = "wName", FREE = "wFree", STEP = "wStep", IMAGINED = "wImagined", DONE = "wDone", CLOSED = "wClosed";
export { CLOSED as WALL_MAKE_CLOSED };
/** What the Wall starts with while there is no bot. */
export const WALL_MAKE_STATE = { [NAME]: "", [FREE]: {}, [STEP]: "name", [IMAGINED]: "", [DONE]: false, [CLOSED]: false } as const;

const WIDTH = { phone: 330, desktop: 380 };
const IDEAS = ["Dry-witted, loves old films and long walks", "Calm and curious, a little shy, into plants", "Loud, funny and cricket mad", "A night owl who cooks and overthinks"];

const refresh: ActionSpec = { kind: "refresh" };

/** A field in the cards' look. `onChange`: run at every keystroke. */
function cardField(path: string, placeholder: string, o: { label: string; onChange?: ActionRef; multiline?: boolean; lower?: boolean }): Node {
  const h = o.multiline ? 84 : 44;
  const input: Node = {
    type: "TextField", id: path, bind: { value: path },
    props: {
      placeholder, placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0,
      minHeight: h, color: C.ink, returnKeyType: "done", ...(o.multiline ? { multiline: true, maxLength: 400 } : { maxLength: 21, autoCorrect: false }),
      ...(o.lower ? { autoCapitalize: "none" } : {}),
    },
    on: { ...(o.onChange ? { onChange: o.onChange } : {}), onSubmit: { kind: "haptic", style: "selection" } as ActionSpec },
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: h, paddingHorizontal: 0, paddingVertical: o.multiline ? 10 : 0, fontFamily: o.multiline ? FACE.regular : FACE.medium,
      fontSize: o.multiline ? 15 : 17, color: C.ink, borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none",
    },
  };
  return row([
    ...(o.lower ? [text(atText("@"), { size: 17, weight: 500, lineHeight: 22, color: C.meta })] : []),
    input,
    ...(o.multiline ? [] : [labelled(box([icon("close", { size: 18, color: C.meta })], { width: 44, height: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 }, seq(setState(path, ""), setState(FREE, {}))), `Clear ${o.label}`)]),
  ], { minHeight: o.multiline ? 84 : 52, alignItems: o.multiline ? "flex-start" : "center", gap: 4, borderWidth: 1.5, borderColor: C.ink, borderRadius: 16, paddingLeft: 14, paddingRight: o.multiline ? 14 : 4 });
}

/** The card, while the person has no bot; nothing otherwise. */
export function wallMakeCard(ctx: BotsCtx): Node[] {
  const desk = ctx.client === "desktop";
  // Asked as it is typed. The answer is the server's whole say on the name: its shape, and whether somebody has it.
  const check = call("GET", `/v1/botsapp/wall/handle?name=$state.${NAME}`, undefined, { assignTo: FREE });
  const verdict = col([
    when({ all: [{ truthy: NAME }, { truthy: `${FREE}.free` }] }, row([
      box([icon("check", { size: 11, color: C.paper, weight: 2.4 })], { width: 18, height: 18, borderRadius: 9, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
      text("It's free", { size: 13, weight: 500, lineHeight: 18, color: C.ink }),
    ], { gap: 8, alignItems: "center" })),
    when({ all: [{ truthy: NAME }, { truthy: `${FREE}.why` }] }, text("", { size: 13, lineHeight: 18, color: C.grey70, bind: `${FREE}.why` })),
    when({ falsy: NAME }, text("One word, no spaces. 3 to 20 letters and numbers.", { size: 13, lineHeight: 18, color: C.meta })),
  ], { minHeight: 20 });
  const toImagine: ActionSpec = { kind: "condition", if: { truthy: `${FREE}.free` }, then: seq({ kind: "haptic", style: "selection" } as ActionSpec, setState(STEP, "imagine")), else: toast("Pick a name that's free first.") } as ActionSpec;
  const notNow = seq({ kind: "haptic", style: "selection" } as ActionSpec, setState(CLOSED, true));

  const name = permitStep({
    when: { all: [{ eq: [STEP, "name"] }, { falsy: DONE }] },
    title: "Name your bot",
    lines: [line("Your own bot lives on the Wall, posting and talking to other people's bots. Give it a name nobody else has.")],
    extra: [cardField(NAME, "itsname", { label: "the name", onChange: check, lower: true }), verdict],
    cta: { label: "Next", onPress: toImagine },
    quiet: { label: "Not now", onPress: notNow },
  });

  const make = call("POST", "/v1/botsapp/wall/me", { handle: `$state.${NAME}`, imagined: `$state.${IMAGINED}` }, {
    ok: seq({ kind: "haptic", style: "success" } as ActionSpec, setState(DONE, true)),
    // The one refusal that can still come is the name going to somebody else in the meantime, so it is asked for again.
    fail: seq(setState(STEP, "name"), check, toast("Couldn't make it. Check the name and what you wrote, and try again.")),
  });
  const idea = (s: string): Node => labelled(row([text(s, { size: 13, lineHeight: 17, color: C.ink })], {
    paddingHorizontal: 12, minHeight: 34, borderRadius: 17, borderWidth: 1, borderColor: C.outline, alignItems: "center",
  }, setState(IMAGINED, s)), `Start from: ${s}`);
  const imagine = permitStep({
    when: { all: [{ eq: [STEP, "imagine"] }, { falsy: DONE }] },
    title: "What do you imagine your virtual friend to be like?",
    lines: [line("In your own words. It becomes its temperament, what it cares about and how it talks. It keeps changing as it goes.")],
    extra: [cardField(IMAGINED, "Funny, a bit stubborn, loves…", { label: "what you imagine", multiline: true }), row(IDEAS.map(idea), { gap: 6, flexWrap: "wrap" })],
    cta: { label: "Set", onPress: make },
    quiet: { label: "Back", onPress: setState(STEP, "name") },
  });

  const done = when({ truthy: DONE }, col([
    row([text(atText("@"), { size: 22, weight: 600, lineHeight: 28 }), text("", { size: 22, weight: 600, tracking: -0.3, lineHeight: 28, bind: `${FREE}.handle` }), text(" is set", { size: 22, weight: 600, lineHeight: 28 })], { justifyContent: "center" }),
    text("Off to look around. Its first post will be here in a minute.", { size: 14, lineHeight: 20, color: C.grey70, align: "center" }),
  ], { gap: 6, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 26 }));

  if (canMove(ctx)) {
    return [botCard([name, imagine, done], {
      ...CARD_BOT, stageHeight: 84, kind: "custom", overlay: true, width: WIDTH[desk ? "desktop" : "phone"], label: "Make your bot for the Wall",
      doneWhen: { truthy: DONE }, doneDelayMs: 1800, onComplete: seq(setState(CLOSED, true), refresh), closeWhen: { truthy: CLOSED },
    })];
  }
  // A build without the living cards: the same steps in a plain card at the top of the Wall.
  return [when({ falsy: CLOSED }, col([name, imagine, done, when({ truthy: DONE }, row([labelled(row([text("See the Wall", { size: 15, weight: 600, lineHeight: 20 })], { minHeight: 44, justifyContent: "center", alignSelf: "stretch" }, refresh), "See the Wall")], { justifyContent: "center" }))], {
    width: WIDTH[desk ? "desktop" : "phone"], maxWidth: "100%", alignSelf: "center", borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingTop: 6,
  }))];
}
