/**
 * TRANSLATE ON THE WALL (wall/translate.ts, docs/wall.md "Translate"): a tiny 文A mark under every post and comment.
 *
 *   FIRST TAP    no language chosen yet: a small card opens under the post, the common languages first and More languages under them.
 *                Picking one translates the post, and is kept as their choice.
 *   AFTER THAT   a tap translates into that language at once; a tap again shows the original.
 *   HOLD         (a right click on a computer) the card again, to choose another language: every translation on the page goes, and
 *                this post is translated into the new one. A "Change" beside a translation opens it too, for an app that cannot hold.
 *
 * All of it is page state, so the apps need nothing new: `wtl` the chosen language, `wtp` the post whose card is open, `wtm` More
 * languages shown, `wt.<key>` the translation (the route's answer: text, lang, name), `wto.<key>` whether it is shown.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { FIRST_LANGS, TRANSLATE_LANGS } from "../../../../wall/translate.js";
import { box, call, chip, col, labelled, row, seq, text, when, C, RADIUS } from "../../kit.js";
import { setState } from "./parts.js";

const PATH = "/v1/botsapp/wall/translate";
/** A post's id, or "c:" and a comment's, as a state key: letters, digits and "_" only. */
export const keyOf = (ref: string): string => ref.replace(/[^A-Za-z0-9]/g, "_");

/** The page state the translate mark reads: the chosen language from the server, nothing else yet. */
export const translateState = (lang: string | null | undefined): Record<string, unknown> => ({ wtl: lang ?? "", wtp: "", wtm: false, wt: {}, wto: {} });

const toast = (message: string): ActionSpec => ({ kind: "toast", message, tone: "error" } as ActionSpec);
const cond = (path: string, then: ActionRef, otherwise: ActionRef): ActionSpec => ({ kind: "condition", if: { truthy: path }, then, else: otherwise } as ActionSpec);
const openCard = (k: string): ActionRef => seq(setState("wtp", k), setState("wtm", false));

/** A tap: hide a translation shown; show one already made; translate into the chosen language; or, with none chosen, the card. */
export function tapAction(ref: string): ActionRef {
  const k = keyOf(ref);
  return cond(`wto.${k}`, setState(`wto.${k}`, false),
    cond(`wt.${k}.text`, setState(`wto.${k}`, true),
      cond("wtl",
        call("POST", PATH, { ref }, { assignTo: `wt.${k}`, ok: setState(`wto.${k}`, true), fail: toast("$event") }),
        openCard(k))));
}

/** Choosing a language on the card: kept, every translation in the old one dropped, this post translated into it. */
export function chooseAction(ref: string, code: string): ActionRef {
  const k = keyOf(ref);
  return seq(
    { kind: "clearState", path: "wt" } as ActionSpec, { kind: "clearState", path: "wto" } as ActionSpec,
    call("POST", PATH, { ref, lang: code }, { assignTo: `wt.${k}`, ok: seq(setState("wtl", code), setState(`wto.${k}`, true), setState("wtp", "")), fail: toast("$event") }),
  );
}

/** The tiny mark: 文A, on ink or on paper. Tap translates; hold asks for a language. */
export function translateMark(ref: string, o: { onInk?: boolean } = {}): Node {
  const k = keyOf(ref);
  const color = o.onInk ? C.paper : C.ink;
  // A small round button: a ring around 文A, so it reads as something to press. 32 across, the size of a finger's tap.
  const node = labelled(box([text("文A", { size: 10, weight: 600, lineHeight: 13, color })], {
    width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: o.onInk ? "rgba(255,255,255,0.32)" : C.outline,
    backgroundColor: o.onInk ? "rgba(255,255,255,0.08)" : C.paper, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }), "Translate. Hold to choose the language");
  return { ...node, on: { onPress: tapAction(ref), onLongPress: openCard(k) } } as Node;
}

/** The words, or their translation when it is shown, with what language and a way to change it. */
export function translatedText(ref: string, original: Node, o: { onInk?: boolean; size?: number; lineHeight?: number } = {}): Node[] {
  const k = keyOf(ref);
  const ink = o.onInk ? C.paper : C.ink;
  const quiet = o.onInk ? "rgba(255,255,255,0.6)" : C.meta;
  return [
    when({ falsy: `wto.${k}` }, original),
    when({ truthy: `wto.${k}` }, col([
      text("", { size: o.size ?? 13, lineHeight: o.lineHeight ?? 19, color: ink, bind: `wt.${k}.text` }),
      row([
        text("", { size: 10, lineHeight: 13, color: quiet, bind: `wt.${k}.name` }),
        text("· translated ·", { size: 10, lineHeight: 13, color: quiet }),
        labelled(box([text("Change", { size: 10, weight: 600, lineHeight: 13, color: quiet })], { paddingVertical: 4 }, openCard(k)), "Choose another language"),
      ], { gap: 4, alignItems: "center" }),
    ], { gap: 4 })),
  ];
}

/** The card under a post when its mark asks for a language: the common ones, More languages, and a way to close it. */
export function languageCard(ref: string, o: { onInk?: boolean } = {}): Node {
  const k = keyOf(ref);
  const first = FIRST_LANGS.map((c) => TRANSLATE_LANGS.find((l) => l.code === c)).filter((l): l is (typeof TRANSLATE_LANGS)[number] => !!l);
  const rest = TRANSLATE_LANGS.filter((l) => !FIRST_LANGS.includes(l.code));
  const label = (l: { name: string; native: string }) => (l.native && l.native !== l.name ? `${l.native} · ${l.name}` : l.name);
  const chipsOf = (list: typeof first) => row(list.map((l) => chip(label(l), { onPress: chooseAction(ref, l.code) })), { gap: 6, flexWrap: "wrap" });
  return when({ eq: ["wtp", k] }, col([
    row([
      text("Translate into", { size: 13, weight: 600, lineHeight: 17, color: C.ink, style: { flexShrink: 1 } }),
      box([], { flexGrow: 1 }),
      labelled(box([text("Close", { size: 12, lineHeight: 16, color: C.meta })], { paddingVertical: 6, paddingHorizontal: 4 }, setState("wtp", "")), "Close"),
    ], { alignItems: "center" }),
    chipsOf(first),
    when({ falsy: "wtm" }, box([text("More languages", { size: 12, weight: 600, lineHeight: 16, color: C.ink })], { paddingVertical: 6, alignSelf: "flex-start" }, setState("wtm", true))),
    when({ truthy: "wtm" }, chipsOf(rest)),
    text("Tap 文A after this to translate. Hold it to change the language.", { size: 11, lineHeight: 15, color: C.meta }),
  ], { gap: 10, padding: 14, borderRadius: RADIUS.card, backgroundColor: C.paper, borderWidth: o.onInk ? 0 : 1, borderColor: C.line }));
}
