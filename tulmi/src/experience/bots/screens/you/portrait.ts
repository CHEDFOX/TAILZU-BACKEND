/**
 * YOUR PORTRAIT (You › Your space › Your portrait; routes/bots/botsYouPortrait.ts, docs/portrait.md): what X0 understands of how you work.
 *
 *   off   what it is, what it reads and what it never does, and one button: their yes. Nothing is read before it
 *   on    six parts, each line with how it is known (You wrote, You said, Seen, A guess). Tap one: what it rests on, Fix, Delete.
 *         What was true before is under its own heading. A line of your own, the switch, and Delete my portrait
 *
 * A guess always says it is one, here as in every prompt.
 */
import type { ActionRef, ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { portraitOn } from "../../../../portrait/switch.js";
import { type BotsCtx, C, button, call, chips, col, grow, icon, listCard, listRow, meta, open, page, primaryButton, quietButton, row, sectionLabel, seq, switchRow, text, when } from "../../kit.js";
import { SCREENS } from "../../ids.js";
import { screen, type BotsScreen } from "../../registry.js";
import type { IconName } from "../../glyphs.js";
import { dayMonth, local, oops, plural, refresh, toast } from "./parts.js";

export const PORTRAIT_API = "/v1/bots/you/portrait";

type PartId = "doing" | "energy" | "interacting" | "saying" | "thinking" | "drivers";
export interface PortraitLineView { id: string; part: PartId; text: string; mark: "said" | "seen" | "guess"; from: "counts" | "chats" | "people" | "sites" | "travel" | "lingo" | "you"; n: number; first: number; last: number; mine: boolean; past?: true }
export interface PortraitData { on: boolean; held: boolean; making: boolean; total: number; countedAt: number | null; readTo: number | null; parts: Array<{ part: PartId; lines: PortraitLineView[] }>; before: PortraitLineView[] }

const PART: Record<PartId, { name: string; icon: IconName }> = {
  doing: { name: "What you do", icon: "folder" },
  energy: { name: "Where your energy goes", icon: "sun" },
  interacting: { name: "Who and what you use", icon: "link" },
  saying: { name: "What you talk about", icon: "notes" },
  thinking: { name: "How you decide", icon: "spark" },
  drivers: { name: "What you want", icon: "pin" },
};
const PART_IDS = Object.keys(PART) as PartId[];

/** How a line is known, in two words. */
export const markWords = (l: Pick<PortraitLineView, "mark" | "mine">): string => (l.mine ? "You wrote" : l.mark === "said" ? "You said" : l.mark === "seen" ? "Seen" : "A guess");

/** A day, with its year when it is not this one: a portrait goes back to when they joined. */
function dayOf(ctx: BotsCtx, t: number): string {
  const year = (at: number) => local(ctx, at).getUTCFullYear(); // clock: read on their own offset (parts.ts local)
  return year(t) === year(ctx.live.now) ? dayMonth(ctx, t) : `${dayMonth(ctx, t)} ${year(t)}`;
}

/** What a line rests on: how much, and from when to when. Never what was said. */
export function restsOn(ctx: BotsCtx, l: PortraitLineView): string {
  if (l.mine) return `Yours, since ${dayOf(ctx, l.last)}. Nothing changes it but you.`;
  const a = dayOf(ctx, l.first), b = dayOf(ctx, l.last), span = a === b ? `on ${a}` : `from ${a} to ${b}`;
  switch (l.from) {
    case "chats": return !l.n ? "From how you write to your bots. It may be wrong: fix it or delete it." : `From ${plural(l.n, "thing")} you said, ${span}.${l.mark === "guess" ? " It may be wrong: fix it or delete it." : ""}`;
    case "people": return "From who you ask X0 Bot to message.";
    case "sites": return "From your orders.";
    case "travel": return "From what you liked in Discover.";
    case "lingo": return "From your lessons.";
    default: return `Counted from what you did, ${span}.`;
  }
}

const set = (path: string, value: unknown): ActionSpec => ({ kind: "setState", path, value } as ActionSpec);

function field(path: string, placeholder: string): Node {
  return {
    type: "TextField", id: path, bind: { value: path },
    props: { placeholder, placeholderColor: C.idle, multiline: true, numberOfLines: 2, background: "transparent", borderWidth: 0, color: C.ink },
    style: { minHeight: 72, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: "transparent", fontSize: 15, color: C.ink, textAlignVertical: "top" },
  } as Node;
}

function lineRow(ctx: BotsCtx, l: PortraitLineView): Node {
  const path = `${PORTRAIT_API}/lines/${encodeURIComponent(l.id)}`;
  const tap = { kind: "condition", if: { eq: ["pick", l.id] }, then: set("pick", ""), else: seq(set("pick", l.id), set("edit", ""), set("editing", false)) } as ActionSpec;
  const small = (label: string, a: ActionRef) => button(label, a, { kind: "secondary", size: "md" });
  return col([
    row([
      col([text(l.text, { size: 15, lineHeight: 20 }), meta(markWords(l), { size: 12 })], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      icon("more", { size: 18, color: C.meta }),
    ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: "center" }, tap),
    when({ eq: ["pick", l.id] }, col([
      meta(restsOn(ctx, l), { size: 12 }),
      row([
        small("Fix", seq(set("edit", l.text), set("editing", true))),
        small("Delete", call("DELETE", path, {}, { ok: seq(toast("Deleted"), set("pick", ""), refresh), fail: oops("delete that") })),
      ], { gap: 8, flexWrap: "wrap" }),
      when({ truthy: "editing" }, col([
        field("edit", "One short line"),
        row([grow(), button("Save", call("PUT", path, { text: "$state.edit" }, { ok: seq(toast("Saved. It's yours now."), set("pick", ""), refresh), fail: toast("Couldn't keep that. Health, religion, politics and money stay out.") as ActionSpec }), { size: "md" })]),
      ], { gap: 8 })),
    ], { gap: 10, paddingHorizontal: 16, paddingBottom: 14 })),
  ]);
}

const bullets = (title: string, lines: string[]): Node => listCard(lines.map((l) => row([text(l, { size: 14, lineHeight: 20, style: { flexShrink: 1 } })], { paddingVertical: 12, paddingHorizontal: 16 })), { title });

/** Before their yes: all of it said, then one button. */
function askPage(ctx: BotsCtx): ScreenResponse {
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, nav: "you", title: "Your portrait", gap: 18, ...(desk ? { maxWidth: 760 } : {}),
    body: [
      col([
        text("Your portrait", { size: desk ? 28 : 24, weight: 700, tracking: -0.4, lineHeight: desk ? 34 : 30 }),
        meta("X0 Bot can work out how you work: what you do, where your energy goes, how you decide and what you want. Then its answers fit you.", { size: 13 }),
      ], { gap: 4 }),
      bullets("What it reads", [
        "What you do in X0 Bot, like jobs, notes, pictures and to-dos, and when. All of it, since you joined.",
        "Everything you've told your bots. Our AI partners read it to make your portrait, then once a day what's new.",
        "When you use Keylessbord and how many words. Never the words.",
        "What X0 Bot already keeps for you: who you ask it to message, your usual food order, the trips you like, your lessons.",
      ]),
      bullets("What stays out", [
        "Health, religion, politics, sexuality and money.",
        "Your mail, and anything from Google or other apps you connected.",
        "What you dictate into other apps.",
        "Any judgement of your mood, character or intelligence.",
      ]),
      meta("Only you see it. Every line shows how it is known, and you can fix or delete any of it, or all of it, whenever you like.", { size: 13 }),
      primaryButton("Turn on my portrait", call("PUT", `${PORTRAIT_API}/use`, { on: true }, { ok: seq(toast("On. Making it now."), refresh), fail: oops("turn that on") }), { wide: true }),
    ],
  });
}

function build(ctx: BotsCtx, d: PortraitData | undefined): ScreenResponse {
  // Off, with nothing kept: ask. Off, with a portrait still there: it is shown, so it can be read and deleted.
  if (!d || (!d.on && !d.total)) return askPage(ctx);
  const desk = ctx.client === "desktop";
  const sure: ActionRef = {
    kind: "condition", if: { truthy: "sure" },
    then: call("DELETE", PORTRAIT_API, {}, { ok: seq(toast("Your portrait is deleted"), set("sure", false), refresh), fail: oops("delete it") }),
    else: seq(set("sure", true), toast("Tap again to delete all of it")),
  } as ActionSpec;
  const add = {
    kind: "condition", if: { falsy: "add" }, then: toast("Write it first"),
    else: call("POST", `${PORTRAIT_API}/lines`, { part: "$state.addPart", text: "$state.add" }, {
      ok: seq(set("add", ""), toast("Added"), refresh), fail: toast("Couldn't keep that. Health, religion, politics and money stay out.") as ActionSpec,
    }),
  } as ActionSpec;
  return page(ctx, {
    back: true, nav: "you", title: "Your portrait", gap: 18, ...(desk ? { maxWidth: 760 } : {}),
    state: { on: d.on, pick: "", edit: "", editing: false, add: "", addPart: "drivers", sure: false },
    body: [
      col([
        text("Your portrait", { size: desk ? 28 : 24, weight: 700, tracking: -0.4, lineHeight: desk ? 34 : 30 }),
        meta("What X0 Bot understands about how you work. Only you see it. Tap a line to see why it's there, fix it or delete it.", { size: 13 }),
      ], { gap: 4 }),
      listCard([switchRow("Keep and use my portrait", "on", {
        sub: "Off: it isn't updated and no answer uses it. It stays here until you delete it.",
        onChange: call("PUT", `${PORTRAIT_API}/use`, { on: "$state.on" }, { ok: refresh, fail: oops() }),
      })]),
      ...(d.held ? [col([
        text("It's waiting", { size: 14, weight: 600, lineHeight: 19 }),
        meta("“Use what you've told your bots” is off in Privacy, so your portrait isn't updated or used.", { size: 12 }),
      ], { gap: 2, padding: 14, borderRadius: 16, backgroundColor: C.surface }, open(SCREENS.privacy))] : []),
      ...(d.making ? [meta("Reading everything since you joined. The first lines take a minute and show here by themselves.", { size: 13 })]
        : !d.total ? [meta("Not enough to go on yet. It fills in as you use X0 Bot.", { size: 13 })] : []),
      ...(d.readTo && !d.making ? [meta(`Still reading your older chats: back to ${dayOf(ctx, d.readTo)} so far. It goes on by itself.`, { size: 13 })] : []),
      ...d.parts.map((p) => col([
        row([icon(PART[p.part].icon, { size: 16, color: C.meta }), sectionLabel(PART[p.part].name)], { gap: 8, alignItems: "center" }),
        listCard(p.lines.map((l) => lineRow(ctx, l))),
      ], { gap: 8 })),
      ...(d.before.length ? [col([
        sectionLabel("Before"),
        meta("True of you once, and not seen for a while. An answer uses one only when you ask about it.", { size: 12 }),
        listCard(d.before.map((l) => lineRow(ctx, l))),
      ], { gap: 8 })] : []),
      ...(d.on ? [col([
        sectionLabel("Add a line of your own"),
        chips(PART_IDS.map((id) => ({ label: PART[id].name, value: id })), "addPart"),
        field("add", "e.g. I want short answers with one clear pick"),
        row([meta("It counts more than anything worked out.", { size: 12, style: { flexShrink: 1 } }), grow(), primaryButton("Add", add, { size: "md" })], { gap: 10, alignItems: "center" }),
      ], { gap: 8 })] : []),
      row([quietButton("Delete my portrait", sure, { size: "md" })]),
    ],
  });
}

/** Its row on Your space and in Settings, only where it is switched on here. */
export const portraitRow = (): Node[] => (portraitOn() ? [listRow({ label: "Your portrait", sub: "How you work, so answers fit you", onPress: open(SCREENS.youPortrait) })] : []);

export const portraitScreens: BotsScreen[] = [
  screen<PortraitData>({
    id: SCREENS.youPortrait,
    load: (_ctx, deps) => deps.api<PortraitData>("GET", PORTRAIT_API),
    build,
  }),
];
