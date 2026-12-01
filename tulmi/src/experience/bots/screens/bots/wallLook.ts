/**
 * MAKE YOUR BOT: ONE THING AT A TIME, SWIPE TO SEE, SET TO KEEP (docs/wall.md; the steps are src/wall/look.ts LOOK_STEPS).
 *
 * The bot stands big on its stage. Under it is the one thing being chosen now (its colour, its body, its face, its top, a hat,
 * glasses, an extra, shoes, its signature move) and the choice it is wearing. Swipe left or right across the stage, or tap
 * ‹ ›, and the next choice is on the bot at once: nothing is asked of the server and nothing is kept while looking. Set keeps
 * the one on show and goes on to the next thing; on the last, Set is Done.
 *
 * HOW SEEING COSTS NOTHING. Every choice of the step is already on the page, each the whole bot wearing it over what is set so
 * far, and only the one in state (`pick`) is drawn. A swipe is a setState to the next one round; Set is one PUT of that choice
 * and this screen again on the next step (`step` in its params), drawn with what was just kept.
 *
 * A swipe is the Swipe1 capability (the phone's swipe/Swipe.tsx, the window's nodes.js swipeWrap). The arrows are there for
 * everyone: a mouse, a screen reader, and a build from before swiping.
 *
 * The dots under it are the steps, the ones done filled; a dot opens its step. It opens by itself the first time, straight
 * after the bot is named and imagined (`made`), and from the bot's own page after.
 */
import type { ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { changeLook, LOOK_KEYS, LOOK_STEPS, optionsOf, wornOf, type LookStep, type MyBot } from "../../../../wall/index.js";
import { type BotsCtx, atText, page, col, row, box, text, meta, C, call, back, seq, when, emptyState, button, icon, labelled, SCREENS } from "../../kit.js";
import { setState, toast } from "./parts.js";
import { wallBot } from "./wallParts.js";

const PICK = "pick";
/** A build that takes a sideways swipe on a node. */
const SWIPE = "Swipe1";

/** Where a step's choices start: the one it has now, so a swipe goes on from what is set. */
const nextOf = (opts: readonly string[], dir: 1 | -1): ActionSpec => {
  // One condition for each choice: on this one, go to the next one round. Built from the last, so the first matches first.
  let act: ActionSpec = setState(PICK, opts[0]);
  for (let i = opts.length - 1; i >= 0; i -= 1) {
    act = { kind: "condition", if: { eq: [PICK, opts[i]] }, then: setState(PICK, opts[(i + dir + opts.length) % opts.length]), else: act } as ActionSpec;
  }
  return { kind: "sequence", actions: [{ kind: "haptic", style: "selection" } as ActionSpec, act] } as ActionSpec;
};

export function wallLookPage(ctx: BotsCtx, d: { bot: MyBot | null } | undefined) {
  const b = d?.bot;
  if (!b) return page(ctx, { back: true, title: "Your bot", body: [emptyState({ pose: "hello", title: "You haven't made your bot yet", body: "Open the Wall and give it a name." })] });
  const desk = ctx.client === "desktop";
  const just = ctx.params.made !== undefined;
  const stepAt = Math.max(0, LOOK_KEYS.indexOf(ctx.params.step as LookStep));
  const step = LOOK_KEYS[stepAt]!;
  const last = stepAt === LOOK_KEYS.length - 1;
  const opts = optionsOf(step);
  const words = LOOK_STEPS[step].options as Record<string, string>;
  const now = b.look[step]!;

  /** This screen again, on another step. */
  const goStep = (i: number): ActionSpec => ({ kind: "navigate", screenId: SCREENS.wallLook, replace: true, params: { step: LOOK_KEYS[i], ...(just ? { made: 1 } : {}) } });
  const set = call("PUT", "/v1/botsapp/wall/me", { look: { [step]: `$state.${PICK}` } }, {
    ok: last ? seq({ kind: "haptic", style: "success" } as ActionSpec, back()) : goStep(stepAt + 1),
    fail: toast("Couldn't keep that. Try again.", true),
  });
  const prev = nextOf(opts, -1), next = nextOf(opts, 1);

  // Every choice, the whole bot wearing it over what is set: only the one in state is drawn.
  const big = desk ? { size: 230, width: 320, height: 320 } : { size: 210, width: 260, height: 300 };
  const stage = opts.map((o) => {
    const look = changeLook(b.look, { [step]: o });
    const crowded = wornOf(look).left.map((s) => LOOK_STEPS[s].label.toLowerCase());
    return when({ eq: [PICK, o] } as Condition, col([
      wallBot(ctx, { handle: b.handle, look }, { ...big, life: `wall.look.${b.handle}.${step}.${o}`, ...(step === "move" ? { show: "move" as const } : {}) }),
      text(words[o]!, { size: 22, weight: 700, tracking: -0.4, lineHeight: 28, align: "center" }),
      meta(crowded.length ? `No room for the ${crowded.join(" and ")} with this` : `${opts.indexOf(o) + 1} of ${opts.length}${o === now ? " · on it now" : ""}`, { size: 12, align: "center" }),
    ], { alignItems: "center", gap: 2 }));
  });

  const arrow = (name: "back" | "chevron", act: ActionSpec, label: string): Node => labelled(box([icon(name, { size: 22, color: C.ink })], {
    width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, flexShrink: 0,
  }, act), label);

  const swipeable: Node = {
    ...row([
      arrow("back", prev, `Previous ${LOOK_STEPS[step].label.toLowerCase()}`),
      col(stage, { flexGrow: 1, flexShrink: 1, minWidth: 0, alignItems: "center" }),
      arrow("chevron", next, `Next ${LOOK_STEPS[step].label.toLowerCase()}`),
    ], { alignItems: "center", gap: 6, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 28, backgroundColor: C.surface }),
    ...(ctx.can.has(SWIPE) ? { on: { onSwipeLeft: next, onSwipeRight: prev } } : {}),
  };

  const dots = row(LOOK_KEYS.map((k, i) => labelled(box([], {
    width: i === stepAt ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i <= stepAt ? C.ink : C.track,
  }, i === stepAt ? undefined : goStep(i)), `${LOOK_STEPS[k].label}${i === stepAt ? ", now" : ""}`)), { gap: 6, justifyContent: "center", alignItems: "center", minHeight: 20 });

  return page(ctx, {
    back: true, title: "Make your bot", live: ["wall"], gap: 16, ...(desk ? { maxWidth: 560 } : {}),
    state: { [PICK]: now },
    body: [
      col([
        text(just ? "Make it yours" : "Make your bot", { size: 13, weight: 600, lineHeight: 18, color: C.meta, align: "center" }),
        text(LOOK_STEPS[step].label, { size: 28, weight: 700, tracking: -0.6, lineHeight: 34, align: "center" }),
        meta(ctx.can.has(SWIPE) ? "Swipe to see, then set" : "Tap the arrows to see, then set", { size: 13, align: "center" }),
      ], { gap: 2, paddingTop: 4 }),
      swipeable,
      dots,
      row([text(atText(`@${b.handle}`), { size: 13, weight: 600, lineHeight: 18, color: C.meta })], { justifyContent: "center" }),
    ],
    footer: [col([
      button(last ? "Set and finish" : "Set", set, { kind: "primary", size: "lg", wide: true }),
      ...(last ? [] : [row([labelled(row([text("Keep it as it is", { size: 14, weight: 500, lineHeight: 18, color: C.meta })], { minHeight: 40, alignItems: "center" }, seq(setState(PICK, now), goStep(stepAt + 1))), "Keep it as it is and go on")], { justifyContent: "center" })]),
    ], { gap: 4 })],
  });
}
