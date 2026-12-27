/**
 * AFTER A VIDEO CALL WITH X0 (docs/talk-door.md "After the call"): what its page on Activities holds (activityPage.ts, `vcall:<id>`), from what was kept of
 * it (botsBots/callKeep.ts).
 *
 *   what came of it        a few lines, and what is left to do; "Writing it up" until they are there, nothing where they could not be written
 *   what X0 saw            each picture X0 looked at, what was asked with it, and what X0 said to it
 *   the steps              what X0 put on the screen, to follow again
 *   everything said        the rest, folded away where there is anything above it
 *
 * Every word of the call is somebody's own, so none of it goes to a translator: it is in the language the call was in.
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import { TALK_CALLS, type CallBeat, type CallView } from "../../../../botsBots/callKeep.js";
import type { WorkOne } from "../../../../botsBots/activityOne.js";
import { w } from "../../../say.js";
import { verbatim } from "../../../verbatim.js";
import { copyablePicture, copyWords, selectable } from "../../copy.js";
import { atText, box, C, col, hasSpaces, icon, open, row, SCREENS, text, when, type BotsCtx } from "../../kit.js";
import { shareTo } from "../../shareAction.js";
import { openMedia } from "../media.js";
import { answering, headline, pills, PRESSES, small, type At } from "./activityParts.js";
import { enc, isDesk, setState } from "./parts.js";

/** A picture, and what was said about it. */
export interface CallMoment { pic: number; at: number; asked?: string; you?: string; says: string[] }

/**
 * Which words go with which picture: what the person said just before it, and what X0 said next, until they spoke again or something else was shown. Two
 * pictures shown one after the other share the answer, which then stands with the last.
 */
export function momentsOf(c: Pick<CallView, "beats" | "pics">): CallMoment[] {
  const b = c.beats;
  return b.flatMap((x, i): CallMoment[] => {
    if (!("pic" in x)) return [];
    const before = b[i - 1];
    const says: string[] = [];
    for (let k = i + 1; k < b.length; k += 1) {
      const y = b[k]!;
      if ("pic" in y) break;
      if ("guide" in y) continue;
      if (y.who === "x0") says.push(y.text);
      // Their words can come back a moment after the picture they were said with; once X0 has answered, they are the next thing.
      else if (says.length) break;
    }
    const asked = c.pics[x.pic]?.asked;
    return [{ pic: x.pic, at: x.at, ...(asked ? { asked } : {}), ...(before && "text" in before && before.who === "me" ? { you: before.text } : {}), says }];
  });
}

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const isSaid = (b: CallBeat): b is Extract<CallBeat, { text: string }> => "text" in b;

/** The whole of it as words to copy or share. */
export function callWords(c: CallView): string {
  const steps = c.beats.flatMap((b) => ("guide" in b ? [[b.guide.title, ...b.guide.steps.map((s, i) => `${i + 1}. ${s}`)].join("\n")] : []));
  const said = c.beats.filter(isSaid).map((b) => `${b.who === "me" ? "You" : "X0"}: ${b.text}`).join("\n");
  return [c.notes?.headline, c.notes?.summary, c.notes?.next.map((x) => `- ${x}`).join("\n"), ...steps, said].filter((x) => x?.trim()).join("\n\n");
}

const card = (kids: Node[], gap = 10): Node => col(kids, { gap, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: C.line });
const words = (ctx: BotsCtx, s: string, o: { size?: number; color?: string } = {}): Node =>
  verbatim(selectable(ctx, text(atText(s), { size: o.size ?? 15, lineHeight: Math.round((o.size ?? 15) * 1.42), ...(o.color ? { color: o.color } : {}) })));

/** A picture as it was seen: whole, upright ones narrower, and by itself a tap away. */
function seen(ctx: BotsCtx, p: CallView["pics"][number], n: number): Node {
  const ratio = p.w && p.h ? p.w / p.h : 3 / 4;
  const width = ratio < 1 ? 240 : isDesk(ctx) ? 420 : "100%";
  const name = `X0 call ${n + 1}.jpg`;
  return box([copyablePicture(ctx, { type: "Image", props: { source: { url: p.url }, contentFit: "cover", radius: 0, accessibilityLabel: "A picture from the call" }, style: { width: "100%", height: "100%" } }, p.url, name)], {
    width, maxWidth: "100%", aspectRatio: Math.round(ratio * 100) / 100, borderRadius: 18, overflow: "hidden", backgroundColor: C.surface,
  }, openMedia({ url: p.url, name, mime: "image/jpeg" }));
}

const numbered = (ctx: BotsCtx, list: readonly string[]): Node[] => list.map((s, i) => row([
  verbatim(text(`${i + 1}`, { size: 14, weight: 600, lineHeight: 21, color: C.meta, style: { width: 20, flexShrink: 0 } })), box([words(ctx, s)], { flexGrow: 1, flexShrink: 1, minWidth: 0 }),
], { gap: 8, alignItems: "flex-start" }));

export function videoCallBody(a: At, one: WorkOne): Node[] {
  const { ctx } = a;
  const c = one.call!;
  const moments = momentsOf(c);
  const guides = c.beats.flatMap((b) => ("guide" in b ? [b.guide] : []));
  const said = c.beats.filter(isSaid);
  const more = moments.length + guides.length > 0;
  const all = callWords(c);
  const talk: Node[] = said.map((b) => col([small([w(b.who === "me" ? "You" : "X0")]), words(ctx, b.text, b.who === "me" ? { color: C.meta } : {})], { gap: 2 }));
  const fold = (label: string, on: boolean): Node => row([text(label, { size: 14, weight: 500, lineHeight: 19 }), icon("chevron", { size: 14, color: C.meta, weight: 2 })], {
    gap: 4, minHeight: 44, alignSelf: "flex-start", paddingRight: 14,
  }, setState("said", on) as ActionRef);
  return [
    ...(c.notes?.summary ? [words(ctx, c.notes.summary, { size: 16 })] : c.state === "writing" ? [small([w("X0 is writing it up")])] : []),
    ...(c.notes?.next.length ? [card([headline([w("Left to do")]), ...c.notes.next.map((x) => row([
      box([], { width: 6, height: 6, borderRadius: 3, backgroundColor: C.ink, flexShrink: 0, marginTop: 8 }), box([words(ctx, x)], { flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ], { gap: 10, alignItems: "flex-start" }))])] : []),
    ...(moments.length ? [col([
      headline([w("What X0 saw")]),
      ...moments.filter((m) => c.pics[m.pic]).map((m) => col([
        seen(ctx, c.pics[m.pic]!, m.pic),
        small([w("{time} into the call", { time: clock(m.at) })]),
        ...(m.asked || m.you ? [words(ctx, m.you ?? m.asked!, { size: 14, color: C.meta })] : []),
        ...m.says.map((s) => words(ctx, s)),
      ], { gap: 6 })),
    ], { gap: 16, paddingTop: 4 })] : []),
    ...guides.map((g) => card([verbatim(text(atText(g.title), { size: 16, weight: 600, lineHeight: 21 })), ...numbered(ctx, g.steps)])),
    ...(talk.length ? [more
      ? col([when({ falsy: "said" }, fold("Everything that was said", true)), when({ truthy: "said" }, col([headline([w("Everything that was said")]), ...talk], { gap: 12 }))])
      : col([headline([w("What was said")]), ...talk], { gap: 12 })] : []),
    ...(all ? [pills([
      { words: "Copy", onPress: copyWords(ctx, all) },
      ...(hasSpaces(ctx) ? [{ words: "Share", onPress: shareTo({ kind: "answer", title: one.item.title, text: all, bot: one.item.bot.slug }) }] : []),
    ])] : []),
    ...answering(a, one.item.id, [
      ...(isDesk(ctx) ? [] : [{ words: "Call X0 again", primary: true, to: open(SCREENS.videoCall) }]),
      { words: "Delete", ask: { question: "Delete this call and its pictures?", yes: "Delete", press: { ...PRESSES.remove(`${TALK_CALLS}/${enc(c.id)}`), leave: true } } },
    ]),
    small([w(c.pics.length ? "Only the pictures X0 looked at are kept. They go after 30 days, with the call." : "The call goes after 30 days.")]),
  ];
}
