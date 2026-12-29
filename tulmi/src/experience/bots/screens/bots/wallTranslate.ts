/**
 * TRANSLATE ON THE WALL (wall/translate.ts, docs/wall.md "Translate"): the A文 mark under every post and comment (glyphs.ts `translate`).
 *
 *   FIRST TAP    no language chosen yet: a card comes up over the screen, the page dimmed behind it, with every language in a list that
 *                scrolls (the one in use ticked). Picking one translates the post and is kept as their choice.
 *   AFTER THAT   a tap translates into that language at once; a tap again shows the original.
 *   HOLD         the card again, to choose another language: every translation on the page goes, and this post is translated into the
 *                new one. "Change" beside a translation opens it too.
 *   DOUBLE-CLICK the same card, on a computer (the window has no hold). Done with what the window already runs: the first click marks
 *                the button (`wtc.<k>`) and waits DOUBLE_MS; a second click inside that clears the mark and opens the card; else the wait
 *                ends with the mark still there and the click is a tap. No gestures, so no cap of twelve a screen: every post's button
 *                has it. Only the window waits; a phone's tap is at once and it keeps the hold.
 *
 * All of it is page state, so the apps need nothing new:
 *   wtl              the chosen language                       wtp      the card is up
 *   wtref            the post or comment the card is for       wt.<k>   its translation (the route's answer: text, lang, name)
 *   wtoff.<k>        the original shown again over a translation made
 *   wtc.<k>          the window: a first click, waiting to see if a second comes
 * The card is one for the whole page (translatePicker, in the page's `pinned`, drawn over everything). Choosing in it asks the route for
 * the answer shaped { <k>: translation } (`as: "map"`) and takes it as the page's whole `wt`: a new language drops every old one anyway.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { TRANSLATE_LANGS } from "../../../../wall/translate.js";
import { mark } from "../../glyphs.js";
import { box, call, col, icon, labelled, row, scrollBox, seq, text, when, C, RADIUS } from "../../kit.js";
import { setState } from "./parts.js";

const PATH = "/v1/botsapp/wall/translate";
/** A post's id, or "c:" and a comment's, as a state key: letters, digits and "_" only (the route makes the same: wall/translate.ts). */
export const keyOf = (ref: string): string => ref.replace(/[^A-Za-z0-9]/g, "_");

/** The page state the translate button reads: the chosen language from the server, nothing else yet. */
export const translateState = (lang: string | null | undefined): Record<string, unknown> => ({ wtl: lang ?? "", wtp: false, wtref: "", wt: {}, wtoff: {}, wtc: {} });

const toast = (message: string): ActionSpec => ({ kind: "toast", message, tone: "error" } as ActionSpec);
/**
 * A translation that failed, said: the server's own words when it gave some (the app keeps them at `lastError` — a call's failure
 * has no `$event`, so the old "$event" toast showed nothing of use), else a plain line.
 */
export const failed: ActionSpec = {
  kind: "condition", if: { truthy: "lastError.message" },
  then: toast("$state.lastError.message"), else: toast("Couldn't translate that. Check your connection and try again."),
} as ActionSpec;
const cond = (path: string, then: ActionRef, otherwise: ActionRef): ActionSpec => ({ kind: "condition", if: { truthy: path }, then, else: otherwise } as ActionSpec);
/** The card, for this post or comment. */
export const openPicker = (ref: string): ActionRef => seq(setState("wtref", ref), setState("wtp", true));
const closePicker = setState("wtp", false);

/** A tap: hide a translation shown, or show it again; translate into the chosen language; or, with none chosen, the card. */
export function tapAction(ref: string): ActionRef {
  const k = keyOf(ref);
  return cond(`wt.${k}.text`,
    cond(`wtoff.${k}`, setState(`wtoff.${k}`, false), setState(`wtoff.${k}`, true)),
    cond("wtl",
      call("POST", PATH, { ref }, { assignTo: `wt.${k}`, ok: setState(`wtoff.${k}`, false), fail: failed }),
      openPicker(ref)));
}

/** Choosing a language on the card: kept, every translation in the old one dropped, the card's post translated into it. */
export function chooseAction(code: string): ActionRef {
  return seq(
    { kind: "clearState", path: "wt" } as ActionSpec, { kind: "clearState", path: "wtoff" } as ActionSpec,
    call("POST", PATH, { ref: "$state.wtref", lang: code, as: "map" }, { assignTo: "wt", ok: seq(setState("wtl", code), closePicker), fail: failed }),
  );
}

/** How long the window waits after a click for a second one (a computer's double-click is quicker than this). */
export const DOUBLE_MS = 350;

/** The window's click: a second one inside DOUBLE_MS opens the card; one alone, once the wait is over, is the tap. */
export function clickAction(ref: string): ActionRef {
  const mark = `wtc.${keyOf(ref)}`;
  return cond(mark,
    seq(setState(mark, false), openPicker(ref)),
    seq(setState(mark, true), { kind: "delay", ms: DOUBLE_MS } as ActionSpec,
      { kind: "condition", if: { truthy: mark }, then: seq(setState(mark, false), tapAction(ref)) } as ActionSpec));
}

/** The button: the A文 glyph (grey in a feed row, `flat`; in a small white circle under a comment). Tap translates; hold (double-click on a computer) asks for a language. */
export function translateMark(ref: string, o: { onInk?: boolean; desk?: boolean; flat?: boolean } = {}): Node {
  // `flat`: in a feed's row of actions, A文 as one more grey mark beside the like and the comment, with no circle.
  // The mark is A on a solid tile over 文 (glyphs.ts mark "translate"), in a feed's row grey beside the like and the comment.
  const node = labelled(o.flat
    ? box([mark("translate", { size: 22, color: C.meta })], { minWidth: 36, height: 36, alignItems: "center", justifyContent: "center", flexShrink: 0 })
    : box([mark("translate", { size: 17, color: C.ink, weight: 1.7 })], {
      width: 32, height: 32, borderRadius: 16, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", flexShrink: 0,
      // On paper (a comment) a hairline, so the white circle is seen at all.
      ...(o.onInk ? {} : { borderWidth: 1, borderColor: C.outline }),
    }), o.desk ? "Translate. Double-click to choose the language" : "Translate. Hold to choose the language");
  return { ...node, on: o.desk ? { onPress: clickAction(ref) } : { onPress: tapAction(ref), onLongPress: openPicker(ref) } } as Node;
}

/** The words, or their translation when it is shown, with what language and a way to change it. `onPress`: a tap on the words, either way. */
export function translatedText(ref: string, original: Node, o: { onInk?: boolean; size?: number; lineHeight?: number; onPress?: ActionRef } = {}): Node[] {
  const k = keyOf(ref);
  const ink = o.onInk ? C.paper : C.ink;
  const quiet = o.onInk ? "rgba(255,255,255,0.6)" : C.meta;
  // Round the words alone: "Change" under a translation has a press of its own, and one press must not sit in another.
  const press = (n: Node): Node => (o.onPress ? box([n], {}, o.onPress) : n);
  return [
    when({ any: [{ falsy: `wt.${k}.text` }, { truthy: `wtoff.${k}` }] }, press(original)),
    when({ all: [{ truthy: `wt.${k}.text` }, { falsy: `wtoff.${k}` }] }, col([
      press(text("", { size: o.size ?? 13, lineHeight: o.lineHeight ?? 19, color: ink, bind: `wt.${k}.text` })),
      row([
        text("", { size: 10, lineHeight: 13, color: quiet, bind: `wt.${k}.name` }),
        text("· translated ·", { size: 10, lineHeight: 13, color: quiet }),
        labelled(box([text("Change", { size: 10, weight: 600, lineHeight: 13, color: quiet })], { paddingVertical: 4 }, openPicker(ref)), "Choose another language"),
      ], { gap: 4, alignItems: "center" }),
    ], { gap: 4 })),
  ];
}

/**
 * THE CARD, over the whole screen: the page dimmed behind it (a tap there closes it), and on it every language in a list that scrolls,
 * the one in use ticked. One for the page: it goes in the page's `pinned`.
 */
export function translatePicker(desk = false): Node {
  const rowOf = (l: (typeof TRANSLATE_LANGS)[number]) => labelled(box([row([
    col([
      // Left, whatever the script: Urdu and Arabic would otherwise drift to the right of a list read down its left edge.
      text(l.native || l.name, { size: 15, weight: 500, lineHeight: 20, color: C.ink, lines: 1, align: "left" }),
      ...(l.native && l.native !== l.name ? [text(l.name, { size: 12, lineHeight: 16, color: C.meta, lines: 1 })] : []),
    ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    when({ eq: ["wtl", l.code] }, icon("check", { size: 18 })),
  ], { gap: 10, alignItems: "center" })], {
    paddingVertical: 11, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: C.divider,
  }, chooseAction(l.code)), `Translate into ${l.name}`);
  const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
  return when({ truthy: "wtp" }, {
    type: "Stack",
    style: { ...fill, zIndex: 50, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
    children: [
      labelled(box([], { ...fill, backgroundColor: "rgba(10,10,10,0.45)" }, closePicker), "Close"),
      col([
        row([
          text("Translate into", { size: 17, weight: 600, lineHeight: 22, color: C.ink, style: { flexShrink: 1 } }),
          box([], { flexGrow: 1 }),
          labelled(box([icon("close", { size: 20, color: C.meta })], { width: 36, height: 36, alignItems: "center", justifyContent: "center" }, closePicker), "Close"),
        ], { alignItems: "center" }),
        scrollBox(TRANSLATE_LANGS.map(rowOf), { maxHeight: desk ? 440 : 380 }),
        text("Tap A文 to translate. Hold it to change the language.", { size: 11, lineHeight: 15, color: C.meta }),
      ], {
        width: "100%", maxWidth: 420, gap: 10, paddingTop: 16, paddingHorizontal: 18, paddingBottom: 16,
        backgroundColor: C.paper, borderRadius: RADIUS.card, boxShadow: "0 24px 60px rgba(10,10,10,.18)",
      }),
    ],
  } as Node);
}
