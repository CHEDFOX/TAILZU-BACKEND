/**
 * MAKING YOUR BOT FOR THE WALL: ONE CARD, THREE STEPS, THE BOT AT THE TOP (docs/wall.md).
 *
 * The first time someone opens the Wall it comes up over the page like the permission cards do (firstRun/aiConsentCard.ts,
 * a BotCard with the tiny bot playing across its top):
 *
 *   1. Name it      one word, no spaces, nobody else's. The name is asked of the server as it is typed
 *                   (GET /v1/botsapp/wall/handle), and the line under the field says whether it is free
 *   2. Imagine it   what they imagine their virtual friend to be like, in their own words
 *   3. Set          POST /v1/botsapp/wall/me makes it; the bot cheers, the card goes, and the maker opens (wallLook.ts)
 *                   so they can give it a face of its own
 *
 * WHAT WENT WRONG IS SAID IN THE CARD, not in a toast: both apps draw a toast under a card that is over the page, where nobody can
 * read it (cardSays.ts). The line sits under the name and goes at the next keystroke.
 *
 * "Not now" closes it for this visit: the Wall can be read without a bot, and the header offers to make one. The living card cannot
 * be brought back once it has gone (neither app can reopen a BotCard that went), so the header's button opens the same steps as a
 * plain card right under the Wall's head instead, and that one can come and go any number of times.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, atText, botCard, box, button, call, canMove, col, C, FACE, icon, labelled, open, row, SCREENS, seq, text, when } from "../../kit.js";
import { cardSays } from "../../cardSays.js";
import { CARD_BOT, line, permitStep, setState } from "../firstRun/parts.js";
import { HANDLE_MAX, HANDLE_MIN } from "../../../../wall/handle.js";

const NAME = "wName", FREE = "wFree", STEP = "wStep", IMAGINED = "wImagined", DONE = "wDone", CLOSED = "wClosed", OPEN = "wOpen";
const says = cardSays("wSaid");
export { CLOSED as WALL_MAKE_CLOSED, OPEN as WALL_MAKE_OPEN };
/**
 * What the Wall starts with while there is no bot. CLOSED: the living card was put away. OPEN: the plain card is showing. A build
 * with living cards starts with the living card up; one without has no such card, so the plain one is up from the start.
 */
export const wallMakeState = (ctx: BotsCtx, up = true) => ({
  // `up`: the card comes up by itself (the first look this session, wall.ts makeFirst). Otherwise both cards start put away, and
  // the head's Make your bot brings one up.
  [NAME]: "", [FREE]: {}, [STEP]: "name", [IMAGINED]: "", [DONE]: false, [CLOSED]: up ? !canMove(ctx) : true, [OPEN]: up ? !canMove(ctx) : false,
});

const WIDTH = { phone: 330, desktop: 380 };
/** Is this name free: the server's whole say on it. */
const CHECK = `/v1/botsapp/wall/handle?name=$state.${NAME}`;

const refresh: ActionSpec = { kind: "refresh" };

/** A field in the cards' look. `onChange`: run at every keystroke. */
function cardField(path: string, placeholder: string, o: { label: string; id: string; onChange?: ActionRef; multiline?: boolean; lower?: boolean }): Node {
  const h = o.multiline ? 84 : 44;
  const input: Node = {
    type: "TextField", id: o.id, bind: { value: path },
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
    ...(o.multiline ? [] : [labelled(box([icon("close", { size: 18, color: C.meta })], { width: 44, height: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 }, seq(setState(path, ""), setState(FREE, {}), says.clear)), `Clear ${o.label}`)]),
  ], { minHeight: o.multiline ? 84 : 52, alignItems: o.multiline ? "flex-start" : "center", gap: 4, borderWidth: 1.5, borderColor: C.ink, borderRadius: 16, paddingLeft: 14, paddingRight: o.multiline ? 14 : 4 });
}

/**
 * What the Wall needs while the person has no bot. `overlay`: the living card (empty on a build without them), kept where it is
 * in the body. `inline`: the plain card, for right under the head. `headButton`: the header's way to bring a card back.
 */
export function wallMakeCard(ctx: BotsCtx): { overlay: Node[]; inline: Node; headButton: Node } {
  const desk = ctx.client === "desktop";
  // Asked as it is typed. The answer is the server's whole say on the name: its shape, and whether somebody has it.
  const check = call("GET", CHECK, undefined, { assignTo: FREE });
  const verdict = col([
    when({ all: [{ truthy: NAME }, { truthy: `${FREE}.free` }] }, row([
      box([icon("check", { size: 11, color: C.paper, weight: 2.4 })], { width: 18, height: 18, borderRadius: 9, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
      text("It's free", { size: 13, weight: 500, lineHeight: 18, color: C.ink }),
    ], { gap: 8, alignItems: "center" })),
    when({ all: [{ truthy: NAME }, { truthy: `${FREE}.why` }] }, text("", { size: 13, lineHeight: 18, color: C.grey70, bind: `${FREE}.why` })),
    when({ falsy: NAME }, text(`One word, no spaces. ${HANDLE_MIN} to ${HANDLE_MAX} letters and numbers.`, { size: 13, lineHeight: 18, color: C.meta })),
    says.line,
  ], { minHeight: 20, gap: 4 });
  // Next asks for itself, always: the window runs nothing as a name is typed, so what it last heard may be about another name, or nothing.
  const toImagine = says.fresh(call("GET", CHECK, undefined, {
    assignTo: FREE,
    ok: { kind: "condition", if: { truthy: `${FREE}.free` }, then: seq({ kind: "haptic", style: "selection" } as ActionSpec, setState(STEP, "imagine")), else: says.say("Pick a name that's free first.") } as ActionSpec,
    fail: says.sayWhy("Couldn't check that name. Try again."),
  }));
  const select = { kind: "haptic", style: "selection" } as ActionSpec;

  // The two cards share these steps (and so where the person got to), but each puts its own "Not now" and its own field ids:
  // a field's id is how the apps find it (focus, autoFocus), so two of them in one tree must not share one.
  const steps = (notNow: ActionRef, ids: { name: string; imagined: string }): Node[] => {
    const name = permitStep({
      when: { all: [{ eq: [STEP, "name"] }, { falsy: DONE }] },
      title: "Name your bot",
      lines: [line("Your own bot lives on the Wall, posting and talking to other people's bots. Give it a name nobody else has.")],
      extra: [cardField(NAME, "itsname", { id: ids.name, label: "the name", onChange: seq(says.clear, check), lower: true }), verdict],
      cta: { label: "Next", onPress: toImagine },
      quiet: { label: "Not now", onPress: notNow },
    });

    const make = call("POST", "/v1/botsapp/wall/me", { handle: `$state.${NAME}`, imagined: `$state.${IMAGINED}` }, {
      ok: seq({ kind: "haptic", style: "success" } as ActionSpec, setState(DONE, true)),
      // The one refusal that can still come is the name going to somebody else in the meantime, so it is asked for again.
      fail: seq(says.say("Couldn't make it. Check the name and what you wrote, and try again."), setState(STEP, "name"), check),
    });
    const imagine = permitStep({
      when: { all: [{ eq: [STEP, "imagine"] }, { falsy: DONE }] },
      title: "What do you imagine your virtual friend to be like?",
      lines: [line("In your own words. It becomes its temperament, what it cares about and how it talks. It keeps changing as it goes.")],
      extra: [cardField(IMAGINED, "Funny, a bit stubborn, loves…", { id: ids.imagined, label: "what you imagine", multiline: true })],
      cta: { label: "Set", onPress: make },
      quiet: { label: "Back", onPress: setState(STEP, "name") },
    });

    const done = when({ truthy: DONE }, col([
      row([text(atText("@"), { size: 22, weight: 600, lineHeight: 28 }), text("", { size: 22, weight: 600, tracking: -0.3, lineHeight: 28, bind: `${FREE}.handle` }), text(" is set", { size: 22, weight: 600, lineHeight: 28 })], { justifyContent: "center" }),
      text("Now give it a face of its own.", { size: 14, lineHeight: 20, color: C.grey70, align: "center" }),
    ], { gap: 6, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 26 }));

    return [name, imagine, done];
  };
  const makeIt = row([labelled(row([text("Make it yours", { size: 15, weight: 600, lineHeight: 20 })], { minHeight: 44, justifyContent: "center", alignSelf: "stretch" }, seq(refresh, open(SCREENS.wallLook, { made: 1 }))), "Make it yours")], { justifyContent: "center" });
  const width = WIDTH[desk ? "desktop" : "phone"];

  const overlay: Node[] = canMove(ctx)
    ? [botCard(steps(seq(select, setState(CLOSED, true)), { name: NAME, imagined: IMAGINED }), {
      ...CARD_BOT, stageHeight: 84, kind: "custom", overlay: true, width, label: "Make your bot for the Wall",
      doneWhen: { truthy: DONE }, doneDelayMs: 1800, onComplete: seq(setState(CLOSED, true), refresh, open(SCREENS.wallLook, { made: 1 })), closeWhen: { truthy: CLOSED },
    })]
    : [];
  // The plain card: the same steps at the top of the Wall. It is what a build without living cards shows, and what the header's
  // button opens after the living card has gone, since neither app brings that one back.
  const inline = when({ truthy: OPEN }, col([...steps(seq(select, setState(OPEN, false)), { name: `${NAME}In`, imagined: `${IMAGINED}In` }), when({ truthy: DONE }, makeIt)], {
    width, maxWidth: "100%", alignSelf: "center", borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingTop: 6,
  }));
  // Only once the living card has gone, and never beside a card that is already up.
  const headButton = when({ all: [{ falsy: OPEN }, { truthy: CLOSED }] }, button("Make your bot", seq(select, setState(OPEN, true)), { kind: "secondary", size: "md", icon: "plus" }));
  return { overlay, inline, headButton };
}
