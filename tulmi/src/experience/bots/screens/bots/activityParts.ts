/**
 * ACTIVITIES: WHAT ITS PAGES ARE DRAWN WITH (docs/activities.md). The tab is activities.ts, a whole list activityAll.ts, one piece of work activityPage.ts.
 * What a row says is settled before it gets here (botsBots/activityWork.ts, activityPlan.ts, activityBoard.ts); this file only draws it.
 *
 *   workRow / planRow / needRow    one row: a piece of work, something planned, something that needs an answer
 *   part                           a heading and its rows on one card
 *   controls                       the buttons of what is answered in its place, and what takes their place once one is pressed
 *   press                          one button that does something: what it sends, what is said once it is done, how it is taken back
 *   pressState / pressActions      what every press needs from the page it is on
 *   asItIs                         the page is not fetched again after a press, so its answer can be read where it was given
 *
 * A ROW SAYS THREE THINGS AND NO MORE. Its sign on the left is what the thing IS (a bill, a call, a picture), never which bot did it: nobody has to know that.
 * Then its name; under it how it stands, and at the right when. No amount, no words of a chat, no bot's name.
 *
 * WHAT NEEDS THEM IS ANSWERED HERE; EVERYTHING ELSE OPENS ITS PAGE, where all there is to know and to do about it is. A to-do's ring is the one thing to press on
 * a row that is not a question. An arrow means that a row opens here instead, under itself, one at a time on a page: its buttons, or the things it holds.
 *
 * AFTER A PRESS THE ANSWER STANDS WHERE THE BUTTONS WERE, for ten seconds, with Undo where it can be undone. Nothing else opens and nothing jumps, and the page
 * is never fetched again by a press: a fetch ten seconds on would land on whatever page the person has gone to since. The list hears of the change on its own
 * (live topics); by then the row may have left it, and its answer is said at the top of the part it was in. Where nothing drew the page again (a network that
 * blocks the live socket) the answer goes on standing, without Undo, until something does: never the old buttons over something already answered.
 *
 * WORDS are phrases (experience/say.ts), so a name in them never goes to a translator. A row has no accessibilityLabel: those are not translated, and what it
 * says is read out anyway. Only what is a drawing alone has one.
 */
import { createHash } from "node:crypto";
import { KIT_EXTRAS_CAPABILITY, type ActionRef, type ActionSpec, type Condition, type Node } from "../../../../../../shared/types/sdui.js";
import { HELD_MAX, type WorkRow } from "../../../../botsBots/activityBoard.js";
import { oneId } from "../../../../botsBots/activityOne.js";
import type { PlanItem } from "../../../../botsBots/activityPlan.js";
import { pastSaid } from "../../../../botsBots/activityWhen.js";
import type { WorkItem, WorkKind } from "../../../../botsBots/activityWork.js";
import { needFromKey } from "../../../../botsBots/needs.js";
import { LATER_MAX } from "../../../../calendar/service.js";
import { CATALOG } from "../../../../connectors/catalog.js";
import type { FeedOpen } from "../../../../shell/feed.js";
import { openableUpi } from "../../../../shell/parse.js";
import { questionMark } from "../../../../widgets/items.js";
import { appIconNode } from "../../../appIcons.js";
import { lineText, saying, w, type Line, type Phrase } from "../../../say.js";
import { verbatim } from "../../../verbatim.js";
import { leave } from "../../leave.js";
import { answerAskPath } from "../../planShare.js";
import {
  atText, box, C, call, col, emptyState, grow, icon, labelled, messageText, open, personBot, picture, RADIUS, row, SCREENS, seq, text, toTab, when, type BotsCtx, type IconName,
} from "../../kit.js";
import { avatarOf, stageBars } from "../shell/parts.js";
import { clearState, enc, isDesk, needAction, setState, toast } from "./parts.js";

/** Where a row is drawn. */
export interface At {
  ctx: BotsCtx;
  /** The part of the page it is in: where its answer is said once it has gone from the list. */
  part: string;
  /** This drawing's mark (markOf). The same one ten seconds after a press: nothing has drawn the page again. */
  rev: string;
}

/** The mark of what a page was drawn from: the same data, the same mark. */
export const markOf = (data: unknown): string => createHash("sha1").update(JSON.stringify(data ?? null)).digest("hex").slice(0, 10);

// ===================================================================== a press, and what came of it

const ACT = "/v1/widgets/act";
/** How long an answer stands, with its Undo. */
const SHOWN_MS = 10_000;

/** One button's doing. */
export interface Press {
  method: "POST" | "PUT" | "DELETE";
  path: string;
  body?: Record<string, unknown>;
  /** What is said in its place once it has gone through. */
  said: string;
  /** The act that takes it back (widgets/act.ts). */
  undo?: { item: string; action: string };
  /** `tick`: it is the ring, filled from the tap on. `run`: it can take a minute ("Running…"), and its answer says how it went. */
  how?: "tick" | "run";
  /** Its answer can say that it did not go through after all ({ ok: false }): what is said then. */
  no?: string;
  /** What it was about is gone with it, and so is the page it is on (activityPage.ts): said in a toast, and back. */
  leave?: boolean;
}

/** An answer through the one door every Nudj button uses, wherever it is pressed. */
const act = (item: string, action: string, said: string, undo?: string, key?: string): Press => ({
  method: "POST", path: ACT, body: { item, action, ...(key ? { key } : {}) }, said, ...(undo ? { undo: { item, action: undo } } : {}),
});

/** A card's key is new each time it is asked: a question that comes back every day is answered every day, not from what the door remembers of the first. */
const onceA = (key: string, button: string): string => `${key.replace(/[^A-Za-z0-9_.:-]+/g, "-").slice(-(118 - button.length))}:${button}`.padStart(8, "0");

export const PRESSES = {
  tick: (ref: string): Press => ({ ...act(`pt:${ref}`, "done", "Done", "undone"), how: "tick" }),
  untick: (ref: string): Press => act(`pt:${ref}`, "undone", "Back on your list", "done"),
  // The door's "paid", never the calendar's own tick: it is what sets up next month's bill.
  paid: (ref: string): Press => act(`pt:${ref}`, "paid", "Marked paid", "unpaid"),
  // Its own key each time it is put off, or the second Later would be taken for the first one sent twice.
  later: (p: PlanItem): Press => act(`pt:${p.ref}`, "later", "Put off", undefined, `pt:${p.ref}:later:${p.snoozes ?? 0}`),
  cant: (ref: string): Press => ({ method: "POST", path: `/v1/botsapp/calendar/cant/${enc(ref)}`, said: "They'll see you can't" }),
  remove: (path: string, said = "Deleted"): Press => ({ method: "DELETE", path, said }),
  runNow: (ref: string): Press => ({ method: "POST", path: `/v1/routines/${enc(ref)}/run`, body: {}, said: "Answer ready", how: "run" }),
  turn: (path: string, on: boolean): Press => ({ method: "POST", path: `${path}/status`, body: { status: on ? "on" : "paused" }, said: on ? "Turned on" : "Paused" }),
} as const;

/**
 * The page stays as it is after a write, so the answer can be read in its place. A window from before that word fetches the page again, as it does after every
 * write (the row then simply leaves); a phone never did either way.
 */
export const asItIs = (ctx: BotsCtx): { stay?: true } => (ctx.can.has(KIT_EXTRAS_CAPABILITY) ? { stay: true } : {});

const either = (...any: Condition[]): Condition => ({ any });
const both = (...all: Condition[]): Condition => ({ all });
const no = (c: Condition): Condition => ({ not: c });
const iff = (cond: Condition, then: ActionRef, other?: ActionRef): ActionSpec => ({ kind: "condition", if: cond, then, ...(other ? { else: other } : {}) });

/** The answer on show is one this drawing may say: a fresh one, or one that stood because nothing drew the page since (`kept`, that drawing's mark). */
const stands = (a: At): Condition => either({ falsy: "kept" }, { eq: ["kept", a.rev] });
/** What the last press came to is said on this row. */
export const answered = (a: At, id: string): Condition => both({ eq: ["did.id", id] }, stands(a));
/** It can still be taken back. */
const UNDOES: Condition = both({ truthy: "did.action" }, { falsy: "kept" });
/**
 * A to-do ticked: "out" from the tap, and the mark of the drawing it was answered on after. Several can be ticked one after another, and the news of one draws the
 * page again under the next: each stays ticked until a list drawn after its answer comes.
 */
const tickPath = (id: string): string => `t_${id.replace(/[^A-Za-z0-9_-]+/g, "_")}`;
/** A press on this row is on its way: "go", or "run" for one that can take a minute. Each row has its own, so two answered one after the other both wait. */
const outPath = (id: string): string => `b_${id.replace(/[^A-Za-z0-9_-]+/g, "_")}`;
const isOut = (id: string): Condition => ({ truthy: outPath(id) });

/**
 * ONE PRESS. The row says it is on its way, the call goes, and its answer takes the buttons' place. What was touched on the page while it was out (another row
 * opened, another press) is left alone: every step names the row it is about. `alone`: there is nothing else on the row to press, so nothing on it waits or
 * closes (a long list is mostly these, and each is written out in full: a page has a size it may be).
 */
export function press(a: At, id: string, p: Press, alone = false): ActionRef {
  const tick = p.how === "tick" ? tickPath(id) : null;
  const did = p.leave ? seq(toast(p.said), leave(a.ctx)) : seq(
    "fresh", setState("did", { id, part: a.part, ok: true, ...(p.undo ?? {}) }), setState("did.text", p.said), ...(tick ? [setState(tick, "$state.rev")] : []),
    ...(p.how === "run" ? ["ran"] : []),
  );
  const miss = seq(setState("miss", { id, part: a.part }), ...(tick ? [setState(tick, "")] : []));
  return seq(
    ...(alone ? [] : [setState(outPath(id), p.how === "run" ? "run" : "go")]), ...(tick ? [setState(tick, "out")] : []),
    call(p.method, p.path, p.body, {
      ok: p.no ? iff({ truthy: "ans.ok" }, did, seq(miss, setState("miss.text", p.no), "refused")) : did, fail: seq(miss, "missed"), ...asItIs(a.ctx),
      ...(p.no || p.how === "run" ? { assignTo: "ans" } : {}),
    }),
    ...(alone ? [] : [setState(outPath(id), ""), iff(both({ eq: ["did.id", id] }, { eq: ["open", id] }), setState("open", SHUT))]),
    { kind: "delay", ms: SHOWN_MS },
    iff({ eq: ["did.id", id] }, iff({ eq: ["rev", a.rev] }, setState("kept", a.rev), clearState("did"))),
  );
}

/** Said in the row's place, built from its parts: the words of a press that did not go the way it was pressed. */
const instead = (words: string): ActionRef => seq(
  setState("kept", ""), clearState("did"), setState("did.id", "$state.miss.id"), setState("did.part", "$state.miss.part"), setState("did.text", words),
);

/** The page's own actions that every press leans on (PageOpts.actions). */
export const pressActions = (ctx: BotsCtx): Record<string, ActionSpec> => ({
  // Somebody else, another phone or the clock got there first: that is an answer, not a fault. Only what did not arrive brings the buttons back.
  // The same press, still on its way: its own answer is coming.
  missed: iff({ eq: ["lastError.code", "in_progress"] }, seq(), iff({ in: ["lastError.code", ["not_waiting", "changed", "not_found"]] }, instead("That was already answered"),
    iff({ eq: ["lastError.code", "expired"] }, instead("That ran out of time"),
      iff({ eq: ["lastError.code", "too_soon"] }, instead("It ran just now"),
        iff({ eq: ["lastError.code", "has_plan"] }, instead("They have a plan of their own now"), toast("Couldn't do that just now. Try again.", true)))))),
  refused: instead("$state.miss.text") as ActionSpec,
  // A run that was asked for now answers however it went.
  ran: iff({ eq: ["ans.routine.last.status", "done"] }, setState("did.ok", true),
    seq(setState("did.ok", false), iff({ eq: ["ans.routine.last.status", "needs"] }, setState("did.text", "Waiting for your yes"), setState("did.text", "Didn't finish")))),
  // Before a new answer is written down: it stands because it is new, and an Undo still on its way is not for it.
  fresh: seq(setState("kept", ""), setState("undoing", false)) as ActionSpec,
  undo: iff({ falsy: "undoing" }, seq(
    setState("undoing", true),
    call("POST", ACT, { item: "$state.did.item", action: "$state.did.action" }, {
      // An answer given meanwhile is not the one that was taken back.
      ok: seq(iff({ truthy: "undoing" }, clearState("did")), setState("undoing", false)), fail: seq(setState("undoing", false), toast("Couldn't undo that.", true)), ...asItIs(ctx),
    }),
  )),
});

/** Nothing is open, by their own tap or answer. */
const SHUT = "-";
/**
 * What every press reads and writes. `open`: the row that is open; "" until the page is on show, when the first need is (RowLook.starts) and is written down as
 * theirs (`keepOpen`). Named by the server, it would give way to the next one that comes first, and a tap meant for "Pay" would land on that one's "Yes, do it".
 */
export const pressState = (rev: string): Record<string, unknown> => ({ open: "", del: "", kept: "", undoing: false, rev });

export const keepOpen = (id: string): Node => ({ ...box([], { height: 0 }), on: { onAppear: iff({ falsy: "open" }, setState("open", id || SHUT)) } }) as Node;

// ===================================================================== a row

const PAD = 14, GAP = 12, SIGN = 40;
/** Where a row's words begin: what is under a row starts there too. */
const WORDS_AT = PAD + SIGN + GAP;
/** Longer than this, a name or a line may not have room beside the arrow and the time: opened, the row says it whole. */
const ONE_LINE = { title: 26, line: 34 };

export interface RowLook {
  id: string;
  /** What it is, 40 wide: a sign, a picture, a face. Or an open to-do's ring, and what a tap on it does. */
  sign: Node | { ring: Press };
  title: string;
  /** The name is our own words, said in the person's language. */
  head?: Phrase;
  line: Line;
  when?: Phrase | null;
  /** What is said there while it is open, where `line` is only the names of what it then holds. */
  opened?: Line;
  /** Before how it stands: a dot in this colour (being done), or a cross (it did not finish). */
  mark?: { dot: string } | "cross";
  /** How far along it is. */
  bars?: Node;
  /** A tap opens its page. */
  to?: ActionRef;
  /** Or what it unfolds to, under itself. */
  under?: Node[];
  /** It is open when the page comes. */
  starts?: boolean;
  /** Drawn under it whether or not it is open. */
  foot?: Node[];
  /** `under` starts at the card's edge, not under the words (it has rows of its own). */
  flush?: boolean;
  /** A press on it can be answered here; and one that can be taken back. */
  presses?: boolean;
  undoes?: boolean;
  /** While this holds, something of its own to press stands where the time was (activityAll.ts: taking a row off). */
  edge?: { when: Condition; node: Node };
}

const disc = (glyph: IconName, color: string): Node => box([icon(glyph, { size: 20, color: C.paper })], {
  width: SIGN, height: SIGN, borderRadius: SIGN / 2, backgroundColor: color, alignItems: "center", justifyContent: "center", flexShrink: 0,
});
const RING = 24;
const tickMark = (): Node => box([icon("check", { size: 14, color: C.paper, weight: 2.6 })], {
  width: RING, height: RING, borderRadius: RING / 2, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0,
});
/** A thing that is ticked, in the sign's place. */
const doneSign = (): Node => box([tickMark()], { width: SIGN, height: SIGN, alignItems: "center", justifyContent: "center", flexShrink: 0 });

/**
 * An open to-do's ring, with room round it for a thumb: a tap ticks it, and it is filled from the tap on. Tapped again while its Undo is there, it is that; a
 * second tap before the answer is nothing (two taps are one tick).
 */
function ringOf(a: At, id: string, tick: Press, o: { top?: number; alone?: boolean } = {}): Node {
  const ticked: Condition = { in: [tickPath(id), ["out", a.rev]] };
  return labelled(box([
    when(no(ticked), box([], { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 1.6, borderColor: C.idle })),
    when(ticked, tickMark()),
  ], { width: WORDS_AT, paddingLeft: PAD + (SIGN - RING) / 2, paddingTop: o.top ?? 19, flexShrink: 0 }, iff(ticked, iff(both({ eq: ["did.id", id] }, UNDOES), takeBack(id)), press(a, id, tick, o.alone))), "Mark done");
}
/** Undo, on the row itself: its ring is open again at once. */
const takeBack = (id: string): ActionRef => seq(setState(tickPath(id), ""), "undo");

const TITLE = { size: 16, weight: 600 as const, lineHeight: 21 };
const LINE = { size: 14, color: C.meta, lineHeight: 19 };
const ROOM = { flexGrow: 1, flexShrink: 1, minWidth: 0 };

const nameOf = (r: Pick<RowLook, "title" | "head">, whole: boolean): Node => {
  const t = text(atText(r.title), { ...TITLE, ...(whole ? {} : { lines: 1 }), style: ROOM });
  return r.head ? saying(t, [r.head]) : verbatim(t);
};
const lengthOf = (l: Line): number => l.reduce((n, p) => n + ("v" in p ? p.v.length : p.w.length) + 3, 0);

/** How it stands: its mark, the words, how far along; and when, at the right, never cut. */
function standing(r: RowLook, whole: boolean): Node {
  const { mark, bars } = r;
  const words = saying(text("", { ...LINE, ...(whole ? {} : { lines: 1 }), style: bars ? { flexShrink: 1, minWidth: 0 } : ROOM }), r.line);
  const time = (p: Phrase): Node => {
    const t = saying(text("", { ...LINE, style: { flexShrink: 0, marginLeft: 4 } }), [p]);
    return r.edge ? when(no(r.edge.when), t) : t;
  };
  return row([
    ...(mark === "cross" ? [box([icon("close", { size: 11, color: C.meta, weight: 2.6 })], { height: 19, justifyContent: "center", flexShrink: 0 })] : []),
    ...(mark && mark !== "cross" ? [box([box([], { width: 8, height: 8, borderRadius: 4, backgroundColor: mark.dot })], { height: 19, justifyContent: "center", flexShrink: 0 })] : []),
    words,
    ...(bars ? [box([bars], { height: 19, justifyContent: "center", flexShrink: 0, marginLeft: 2 }), grow()] : []),
    ...(r.when ? [time(r.when)] : []),
  ], { gap: 6, alignItems: "flex-start" });
}

/** What a press on it came to, where how it stands was. */
const answer = (): Node => row([
  when({ truthy: "did.ok" }, icon("check", { size: 14, color: C.ink, weight: 2.4 })),
  text("", { ...LINE, color: C.ink, bind: "did.text", style: { flexShrink: 1 } }),
], { gap: 6 });

const undoKey = (shown: Condition, onPress: ActionRef = "undo"): Node =>
  when(shown, row([text("Undo", { size: 14, weight: 500, lineHeight: 19 })], { minHeight: 44, paddingHorizontal: PAD, flexShrink: 0 }, onPress));

/** Tap a row: it opens under itself and the one that was open closes; tap it again and it closes. */
const toggle = (id: string, isOpen: Condition): ActionSpec => iff(isOpen, setState("open", SHUT), seq(setState("open", id), setState("del", "")));

export function listRow(a: At, r: RowLook): Node {
  const under = r.under?.length ? r.under : null;
  const isOpen: Condition = r.starts ? either({ eq: ["open", r.id] }, { falsy: "open" }) : { eq: ["open", r.id] };
  const tap = r.to ?? (under ? toggle(r.id, isOpen) : undefined);
  const long = { title: !!under && !r.head && r.title.length > ONE_LINE.title, line: !!under && lengthOf(r.line) > ONE_LINE.line };
  const swap = (is: boolean, draw: (whole: boolean) => Node): Node[] => (is ? [when(no(isOpen), draw(false)), when(isOpen, draw(true))] : [draw(false)]);
  const how = swap(long.line || !!r.opened, (whole) => standing(whole && r.opened ? { ...r, line: r.opened, when: null } : r, whole));
  const said = answered(a, r.id);
  // No arrow while the answer stands there: there is nothing to open until it goes.
  const arrow = (name: IconName, is: Condition): Node =>
    when(r.presses ? both(is, no(said)) : is, box([icon(name, { size: 16, color: C.idle, weight: 2 })], { height: 21, justifyContent: "center", flexShrink: 0 }));
  const words = [
    row([
      ...swap(long.title, (whole) => nameOf(r, whole)),
      ...(under ? [arrow("chevronDown", no(isOpen)), arrow("chevronUp", isOpen)] : []),
    ], { gap: 6, alignItems: "flex-start" }),
    ...(r.presses ? [when(no(said), col(how)), when(said, answer())] : how),
  ];
  const ring = "ring" in r.sign ? r.sign.ring : null;
  const head: Node[] = ring
    ? [ringOf(a, r.id, ring, { alone: !under }), col(words, { ...ROOM, gap: 2, minHeight: 62, paddingVertical: 10, paddingRight: PAD }, tap)]
    : [row([r.sign as Node, col(words, { ...ROOM, gap: 2 })], { ...ROOM, gap: GAP, minHeight: 62, paddingVertical: 10, paddingHorizontal: PAD, alignItems: "flex-start" }, tap)];
  const top = row([...head, ...(r.edge ? [when(r.edge.when, r.edge.node)] : []), ...(r.undoes ? [undoKey(both({ eq: ["did.id", r.id] }, UNDOES), ring ? takeBack(r.id) : "undo")] : [])], { alignItems: ring ? "stretch" : "center" });
  const below = (kids: Node[], flush = false): Node => col(kids, flush ? {} : { gap: 10, paddingLeft: WORDS_AT, paddingRight: PAD, paddingTop: 2, paddingBottom: PAD });
  return col([
    top,
    ...(r.foot?.length ? [below(r.foot)] : []),
    ...(under ? [when(r.presses ? both(isOpen, no(said)) : isOpen, below(under, r.flush))] : []),
  ]);
}

/** The kit's empty card, its button under the middle of its words: by itself a button keeps to the left. */
export function emptyCard(o: Parameters<typeof emptyState>[0]): Node {
  const n = emptyState(o), kids = n.children ?? [];
  return o.action ? { ...n, children: kids.map((k, i) => (i === kids.length - 1 ? { ...k, style: { ...(k.style ?? {}), alignSelf: "center" } } : k)) } : n;
}

// ===================================================================== a part of the page: a heading and a card

/** The card. Its hairlines are its own ground showing through between the rows, so there is one between any two that are there, whichever are hidden. */
const frame = (rows: Node[]): Node => col(rows.map((n) => ({ ...n, style: { ...(n.style ?? {}), backgroundColor: C.paper } })), {
  gap: 1, borderRadius: RADIUS.card, borderWidth: 1, borderColor: C.line, overflow: "hidden", backgroundColor: C.divider,
});

/** What a press came to, said over the rows it left: its own row has gone. `here`: the answer belongs in this place. */
const gone = (a: At, here: Condition, ids: readonly string[]): Node =>
  when(both(here, stands(a), ...(ids.length ? [no({ in: ["did.id", [...new Set(ids)]] })] : [])), row([row([answer()], { ...ROOM, paddingLeft: PAD }), undoKey(UNDOES)], { minHeight: 48 }));

/** The same on a card of its own: for an answer whose whole part has gone. */
export const goneCard = (a: At, here: Condition): Node => { const n = gone(a, here, []); return when(n.visibleIf as Condition, frame([{ ...n, visibleIf: undefined }])); };

/** A quiet word to press at a heading's right, with room round it for a thumb and none taken from the page. */
export const quietWord = (words: Phrase, onPress: ActionRef): Node =>
  row([saying(text("", { size: 14, weight: 500, lineHeight: 19, color: C.meta }), [words])], { paddingVertical: 12, marginVertical: -11, paddingLeft: PAD, flexShrink: 0 }, onPress);

/** A heading over its rows. `dot`: something waits for them. */
export const headline = (words: Line, right: Node[] = [], dot = false): Node => row([
  ...(dot ? [box([], { width: 9, height: 9, borderRadius: 5, backgroundColor: C.ink, flexShrink: 0 })] : []),
  saying(text("", { size: 16, weight: 600, lineHeight: 21, style: { flexShrink: 1 } }), words), grow(), ...right,
], { gap: 8, minHeight: 21 });

/**
 * A part: its heading and its rows on one card. `ids`: every row there is a press on, so an answer whose row has gone is said on top. With no rows there is
 * no heading either, only the place for that answer.
 */
export function part(a: At, name: Line, rows: Node[], ids: readonly string[], o: { right?: Node[]; dot?: boolean; show?: Condition } = {}): Node {
  const here: Condition = { eq: ["did.part", a.part] };
  if (!rows.length) return goneCard(a, here);
  const n = col([headline(name, o.right, o.dot), frame([gone(a, here, ids), ...rows])], { gap: 10 });
  return o.show ? when(o.show, n) : n;
}

/** Every id a press can be about among these rows: the rows, and what they hold. */
export const idsOf = (rows: readonly WorkRow[]): string[] => rows.flatMap((x) => [x.id, ...(x.plan ?? []).slice(0, HELD_MAX).map((p) => p.id), ...(x.parts ?? []).map((p) => p.id)]);

// ===================================================================== buttons under a row

interface Pill { words: string | Phrase; onPress: ActionRef; primary?: boolean; /** Somebody's own words, not ours. */ own?: boolean }

/** Words that fit half a phone's row, on one line of a button or two. */
const HALF = 16;

/**
 * BUTTONS WHOSE WORDS MAY BE LONG: a bot's own answers, and any of ours in another language. Short ones stand two to a line, as wide as each other; words that
 * do not fit go on to a second line of the button, and among long ones a button that does not fit beside another goes under it. (The kit's button is one line
 * high and as wide as its words.)
 */
export function pills(list: readonly Pill[]): Node {
  const wide = (p: Pill): number => (typeof p.words === "string" ? p.words : lineText([p.words])).length;
  const lead = list.length === 3 && list.some((p) => p.primary);
  const short = list.length === 3 && !lead && list.every((p) => wide(p) <= 8);
  const even = list.length > 1 && list.every((p) => wide(p) <= HALF);
  return row(list.map((p) => {
    const share = lead && p.primary ? "100%" : short ? "30%" : "47%";
    // An answer of somebody's own is on its button whole (Xode's are 120 letters at the most): what is pressed is what is sent. It may be one long word (a path):
    // `minWidth` lets it be cut into lines there, and not run out of the button's sides.
    const t = text(typeof p.words === "string" ? (p.own ? atText(p.words) : p.words) : "", {
      size: 14, weight: 500, lineHeight: 18, align: "center", ...(p.own ? {} : { lines: 3 }), color: p.primary ? C.paper : C.ink, style: { flexShrink: 1, minWidth: 0 },
    });
    return row([typeof p.words === "string" ? (p.own ? verbatim(t) : t) : saying(t, [p.words])], {
      flexGrow: list.length === 1 ? 0 : 1, flexShrink: 1, minWidth: share, ...(even ? { flexBasis: share } : {}), minHeight: 44, borderRadius: 22,
      paddingHorizontal: short ? 10 : 16, paddingVertical: 8, justifyContent: "center",
      borderWidth: 1, borderColor: p.primary ? C.ink : C.outline, backgroundColor: p.primary ? C.ink : C.paper,
    }, p.onPress);
  }), { gap: 8, flexWrap: "wrap", maxWidth: 440 });
}

/** One thing that can be done: a press, a page to go to, or a press that is asked about first. */
export interface Control {
  words: string | Phrase;
  primary?: boolean;
  own?: boolean;
  to?: ActionRef;
  press?: Press;
  ask?: { question: string; yes: string; press: Press };
}

const wait = (words: string): Node => row([text(words, { ...LINE })], { minHeight: 44 });

/**
 * A row's buttons, and what takes their place: the wait while a press is out, and, for what cannot be brought back, the question before it ("Delete this
 * to-do?", Keep, Delete), asked in the same spot.
 */
export function controls(a: At, id: string, list: readonly Control[]): Node[] {
  const ask = list.find((c) => c.ask)?.ask;
  const asking: Condition = { eq: ["del", id] };
  const run = list.some((c) => c.press?.how === "run");
  const on = (c: Control): ActionRef => c.to ?? (c.ask ? setState("del", id) : press(a, id, c.press!));
  return [
    when(ask ? both(no(isOut(id)), no(asking)) : no(isOut(id)), pills(list.map((c) => ({ words: c.words, onPress: on(c), ...(c.primary ? { primary: true } : {}), ...(c.own ? { own: true } : {}) })))),
    ...(ask ? [when(both(no(isOut(id)), asking), col([
      text(ask.question, { size: 14, lineHeight: 19 }),
      pills([{ words: "Keep", onPress: setState("del", "") }, { words: ask.yes, onPress: press(a, id, ask.press) }]),
    ], { gap: 10 }))] : []),
    when(run ? { eq: [outPath(id), "go"] } : isOut(id), wait("One moment…")),
    ...(run ? [when({ eq: [outPath(id), "run"] }, wait("Running…"))] : []),
  ];
}

/** Buttons with no row over them (activityPage.ts): the answer takes their place, with its Undo. */
export function answering(a: At, id: string, list: readonly Control[]): Node[] {
  const said = answered(a, id);
  return [
    ...controls(a, id, list).map((n) => ({ ...n, visibleIf: both(no(said), n.visibleIf as Condition) })),
    when(said, row([answer(), undoKey(UNDOES)], { minHeight: 44 })),
  ];
}

/** To its own page, under its buttons: a word, not one more button, with room round it for a thumb and little of it taken from the page. */
export const openLink = (to: ActionRef, words = "Open"): Node => row([
  text(words, { size: 14, weight: 500, lineHeight: 19 }), icon("chevron", { size: 14, color: C.meta, weight: 2 }),
], { gap: 4, minHeight: 44, marginVertical: -7, alignSelf: "flex-start", paddingRight: PAD }, to);

export const small = (words: Line): Node => saying(text("", { size: 13, color: C.meta, lineHeight: 18 }), words);

// ===================================================================== something planned

const goTo = (o: FeedOpen | undefined): ActionRef | undefined => (o ? open(o.screenId, o.params) : undefined);

/** A bill's own way to be paid. The window hands on only a web page: a UPI link opens an app, and that is on the phone, as the phone will take it. */
export const payable = (ctx: BotsCtx, p: PlanItem): string | undefined => (!p.pay || /^https:/i.test(p.pay) ? p.pay : isDesk(ctx) ? undefined : openableUpi(p.pay));

/**
 * NOT NOW. Later is for what has a day and is theirs, three times at most (calendar/service.ts: after that it only stays on the list). What somebody gave them
 * in a space is not theirs to put off: they can say they can't.
 */
export function notNow(p: PlanItem): Control[] {
  if (p.fixed) return p.given ? [{ words: "Can't do it", press: PRESSES.cant(p.ref) }] : [];
  return p.day !== null && (p.snoozes ?? 0) < LATER_MAX ? [{ words: "Later", press: PRESSES.later(p) }] : [];
}

/** Standing work's own buttons, on the page of its latest answer or on its own (activityPage.ts). `path`: its route; `run`: what running it now is. */
export const standingControls = (path: string, on: boolean, run: Press, o: { change?: ActionRef; question: string }): Control[] => [
  { words: "Run now", press: run }, { words: on ? "Pause" : "Turn on", press: PRESSES.turn(path, !on) },
  ...(o.change ? [{ words: "Change", to: o.change }] : []),
  { words: "Delete", ask: { question: o.question, yes: "Delete", press: { ...PRESSES.remove(path), leave: true } } },
];

const PLAN_SIGN: Readonly<Record<Exclude<PlanItem["kind"], "todo">, IconName>> = { event: "calendar", meeting: "video", mail: "mail", trip: "plane", routine: "swap", code: "code" };

function planSign(p: PlanItem): RowLook["sign"] {
  if (p.kind !== "todo") return disc(PLAN_SIGN[p.kind], p.bot.color);
  if (p.task === "due" || p.task === "wait") return disc(p.task === "due" ? "rupee" : "people", p.bot.color);
  return { ring: PRESSES.tick(p.ref) };
}

/** SOMETHING PLANNED: what it is, and when. A tap opens its page; a to-do is ticked right here. */
export function planRow(a: At, p: PlanItem, o: { when?: Phrase | null } = {}): Node {
  const sign = planSign(p);
  return listRow(a, {
    id: p.id, sign, title: p.title, ...(p.head ? { head: p.head } : {}), line: [...(p.news ? [p.news] : []), ...p.line],
    when: o.when !== undefined ? o.when : p.when ?? null, ...(p.open ? { to: goTo(p.open)! } : {}), ...("ring" in sign ? { presses: true, undoes: true } : {}),
  });
}

// ===================================================================== a piece of work

const SIGNS: Readonly<Record<WorkKind, IconName>> = {
  job: "code", task: "link", pay: "rupee", need: "link", run: "swap", routine: "swap", computer: "computer", site: "search",
  film: "video", picture: "camera", scene: "spark", subs: "video", dub: "video", watch: "video", page: "notes", bot: "spark",
  meeting: "video", note: "mic", room: "people", rcall: "video", vcall: "video", mail: "mail", maild: "mail",
  ask: "people", share: "people", todo: "check", capture: "clip", follow: "people", call: "phone", order: "bag", due: "rupee", late: "check",
  found: "search", did: "computer", errand: "check", talk: "bubble",
};

/** A connected app by the name its own steps call it. */
const APPS = new Map<string, string>(CATALOG.map((c) => [c.name.toLowerCase(), c.id]));
/** The app's own logo, where there is one: people know it at a glance. */
function logoOf(x: WorkItem): Node | undefined {
  const id = x.kind === "need" ? (x.ref.startsWith("app:") ? x.ref.slice(4) : x.ref === "github" ? "github" : "") : x.app ? APPS.get(x.app.toLowerCase()) ?? "" : "";
  return id ? appIconNode(id, SIGN) : undefined;
}

/** What it is. `thumb`: there is room to draw a picture itself. */
export function signOf(a: At, x: WorkItem, thumb: boolean): Node {
  if (thumb && x.thumb) return picture(x.thumb, SIGN, SIGN, { radius: 10, background: C.surface, fit: "cover" });
  if (x.kind === "todo" && x.group === "plan") return doneSign();
  // No label: who it is is on the row in words, and a label would go to a translator.
  if (x.person) return personBot(a.ctx, x.person.look, { size: SIGN });
  if (x.kind === "bot") return avatarOf(a.ctx, x.ref, SIGN);
  if (x.kind === "task" || x.kind === "need") { const logo = logoOf(x); if (logo) return logo; }
  // A call whose notes are written is its notes: what is read there is them. A bill that was ticked is a bill.
  return disc(x.kind === "meeting" && x.state === "done" ? "notes" : x.kind === "todo" ? "rupee" : SIGNS[x.kind], x.bot.color);
}

/** Where a tap goes: its own page, the talk it was asked in, else the page every kind without one has. What is missing goes to where it is given. */
export function placeOf(x: WorkItem): ActionRef | undefined {
  if (x.open) return goTo(x.open);
  // Talk draws the talk that was last gone back to: that one is gone back to first (routes/bots/botsBots.ts session/:id/here). One that is gone leaves Talk as it is.
  if (x.chat !== undefined) return x.chat ? call("POST", `/v1/botsapp/bots/session/${enc(x.chat)}/here`, {}, { ok: toTab("talk"), fail: toTab("talk") }) : toTab("talk");
  const need = x.kind === "need" ? needFromKey(x.ref) : null;
  return need ? needAction(need, x.title) : oneId(x.id) ? open(SCREENS.activityOne, { id: x.id }) : undefined;
}

const BARS = 8;
/** A film's finished shots, a job's stages: at most eight bars, however many there are. */
function barsOf(x: WorkItem): Node[] {
  const p = x.progress;
  if (!p || p.of < 2) return [];
  // A job says which stage it is at, counted from one; a film how many shots are done.
  const done = x.kind === "job" ? p.at - 1 : p.at;
  return [p.of <= BARS ? stageBars(done, p.of, x.bot.color, { w: 11, h: 6 }) : stageBars(Math.floor((done * BARS) / p.of), BARS, x.bot.color, { w: 11, h: 6 })];
}

const markFor = (x: WorkItem): Pick<RowLook, "mark"> =>
  (x.state === "working" ? { mark: { dot: x.bot.color } } : x.state === "held" ? { mark: { dot: C.idle } } : x.state === "failed" ? { mark: "cross" as const } : {});

/** One of the things a row holds: its ring or its tick, its name, and the one thing to do about it. */
function heldRow(a: At, r: { id: string; left: Node | { ring: Press }; title: string; when?: Phrase; to?: ActionRef; side?: { words: string; press: Press } }): Node {
  const { id, side } = r;
  const said = answered(a, id);
  return row([
    "ring" in r.left ? ringOf(a, id, r.left.ring, { top: 14 }) : r.left as Node,
    col([
      verbatim(text(atText(r.title), { size: 15, lineHeight: 20, lines: 1 })),
      ...(r.when ? [when(no(said), saying(text("", { size: 13, color: C.meta, lineHeight: 18 }), [r.when]))] : []),
      when(said, answer()),
    ], { ...ROOM, justifyContent: "center", paddingVertical: 8, minHeight: 52 }, r.to),
    ...(side ? [
      when(no(either({ eq: ["did.id", id] }, isOut(id))), row([text(side.words, { size: 14, weight: 500, lineHeight: 19, color: C.meta })], { paddingHorizontal: PAD, flexShrink: 0 }, press(a, id, side.press))),
    ] : []),
    undoKey(both({ eq: ["did.id", id] }, UNDOES), "ring" in r.left ? takeBack(id) : "undo"),
  ], { alignItems: "stretch", borderTopWidth: 1, borderTopColor: C.divider });
}

/** The rest of a list, a tap away. */
const restLink = (part: "coming" | "earlier"): Node => row([openLink(open(SCREENS.activityAll, { part }), "See all")], { paddingLeft: WORDS_AT, paddingVertical: 11, borderTopWidth: 1, borderTopColor: C.divider });

const PHOTO = 56;
/** What a day's small things unfold to: the to-dos (each can be put back), the pictures side by side, the changes by name. */
function partsUnder(a: At, x: WorkRow): Node[] {
  const parts = x.parts ?? [];
  if (x.kind === "picture") {
    return [row(parts.slice(0, HELD_MAX).map((p) => labelled(box([picture(p.thumb ?? "", PHOTO, PHOTO, { radius: 10, background: C.surface, fit: "cover" })], { flexShrink: 0 }, placeOf(p)), p.title)), { gap: 8, flexWrap: "wrap" })];
  }
  return [
    ...parts.slice(0, HELD_MAX).map((p) => heldRow(a, {
      id: p.id, title: p.title, left: box([p.kind === "todo" ? tickMark() : box([], { width: 6, height: 6, borderRadius: 3, backgroundColor: C.outline })], { width: WORDS_AT, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
      to: placeOf(p), ...(p.kind === "todo" ? { side: { words: "Not done yet", press: PRESSES.untick(p.ref) } } : {}),
    })),
    ...(parts.length > HELD_MAX ? [restLink("earlier")] : []),
  ];
}

export interface WorkRowOpts {
  /** Room for the picture itself. */
  thumb?: boolean;
  /** When it came to that, as this list says it; null where it says nothing. Without it: the time today, else the day. */
  when?: Phrase | null;
  edge?: RowLook["edge"];
}

/** A PIECE OF WORK, being done or over: a tap opens what came of it. */
export function workRow(a: At, x: WorkRow, o: WorkRowOpts = {}): Node {
  const { ctx } = a;
  const over = x.state === "done" || x.state === "failed" || x.state === "stopped";
  const time = o.when !== undefined ? o.when : x.when ?? (over && x.kind !== "maild" ? pastSaid(x.at, ctx.live.now, ctx.tzOffsetMinutes) : null);
  const held = x.parts?.length ? partsUnder(a, x) : null;
  const to = held ? undefined : placeOf(x);
  const [bars] = barsOf(x);
  return listRow(a, {
    id: x.id, sign: signOf(a, x, !!o.thumb), title: x.title, ...(x.head ? { head: x.head } : {}), line: x.line, when: time, ...markFor(x), ...(bars ? { bars } : {}),
    ...(held ? { under: held, ...(x.kind !== "picture" ? { flush: true, ...(time ? { opened: [time] } : {}) } : {}) } : to ? { to } : {}), ...(o.edge ? { edge: o.edge } : {}),
  });
}

/** The rows of a list of work, the pictures themselves on its newest few only: a picture has no small copy, so each is the whole file. */
export function workRows(a: At, list: readonly WorkRow[], pictures: number, o: (x: WorkRow) => WorkRowOpts = () => ({})): Node[] {
  let left = pictures;
  return list.map((x) => workRow(a, x, { thumb: !!x.thumb && left-- > 0, ...o(x) }));
}

// ===================================================================== what needs an answer

/** A need that is answered on its own page: the one button that goes there. */
function goingTo(x: WorkRow): { words: string; to: ActionRef } | null {
  const to = placeOf(x);
  if (!to) return null;
  const first = x.line[0];
  const said = first && "w" in first ? first.w : "";
  switch (x.kind) {
    case "meeting": return { words: "Open the call", to };
    case "pay": return { words: "Pay", to };
    case "need": return { words: /^(?:app|github|site)\b/.test(x.ref) ? "Connect" : x.ref.startsWith("mail_setup") ? "Set it up" : "Add them", to };
    case "task": return { words: "Read it", to };
    // Its words were too long to be read here, or it is a yes to something its page has the whole of.
    case "job": return { words: said.startsWith("Has a question") ? "Read it" : said.startsWith("Wants your yes") ? "Look and decide" : "Open", to };
    case "film": return { words: said.startsWith("Script") ? "Read it" : "Look at it", to };
    case "mail": return { words: x.ref === "waiting" ? "Read them" : "Read it", to };
    case "capture": return { words: "See them", to };
    default: return { words: "Open", to };
  }
}

/** The bot's or the app's own words for what is asked. */
export const asked = (words: string): Node => verbatim(text(atText(words), { size: 15, lineHeight: 20 }));

/** WHAT IS UNDER A NEED THAT IS ANSWERED IN ITS PLACE: every word of what is asked, then its buttons. Null: it is answered on its own page. */
function needUnder(a: At, x: WorkRow): { under: Node[]; undoes?: boolean; flush?: boolean } | null {
  const { ctx } = a;
  const id = x.id;
  const at = placeOf(x);
  const more = at ? [openLink(at)] : [];
  const [p] = x.plan ?? [];
  switch (x.kind) {
    case "task": {
      if (!x.approval) return null;
      const say = (yes: boolean): Press => (yes
        ? { method: "POST", path: `/v1/tasks/${enc(x.ref)}/approve`, body: { approvalId: x.approval }, said: "Done, you said yes", no: "Didn't go through. Ask X0 again." }
        : { method: "POST", path: `/v1/tasks/${enc(x.ref)}/deny`, body: { approvalId: x.approval }, said: "You said no" });
      return { under: [
        ...(x.ask ? [asked(x.ask)] : []),
        ...controls(a, id, [{ words: "Yes, do it", primary: true, press: say(true) }, { words: "No", press: say(false) }]),
        // True, and worth knowing before the first yes: a yes stands for every change of this kind in that app (connectors/tasks.ts).
        ...(x.once ? [small([x.app ? w("After a yes, X0 won't ask again for this kind of change in {app}.", { app: x.app }) : w("After a yes, X0 won't ask again for this kind of change there.")])] : []),
      ] };
    }
    case "job": {
      if (!x.ask || !at) return null;
      // Which answer to which question, never its words: an old row can then not answer the question Xode asks now, and what is on a button is what is sent, to the
      // letter (a body's words that begin with "$state." would be read as a place in the page's state). Its key has when it was asked: the same question again is a new one.
      const item = `job:${x.ref}:${questionMark(x.ask)}`;
      const say = (action: string): Press => act(item, action, "Sent to Xode", undefined, `${item}:${action}:${x.at}`);
      // Somebody who does not write software can leave it to Xode: that is an answer too.
      const leave: Control[] = x.decide ? [{ words: "You decide", press: say("you") }] : [];
      const theirs = x.options ?? [];
      return { under: [
        asked(x.ask),
        ...controls(a, id, [...(theirs.length ? theirs.map((o, i): Control => ({ words: o, own: true, press: say(`a${i}`) })) : [{ words: "Answer", primary: true, to: at }]), ...leave]),
        ...(theirs.length ? [openLink(at, "Answer in your own words")] : []),
      ] };
    }
    case "share": {
      const item = `psa:${x.ref}`, who = x.person?.name ?? "";
      const left = Math.max(0, Math.min(100, Math.round((1 - ctx.live.usage.month) * 100)));
      const leaveIt: Control = { words: "Not now", press: act(item, "decline", "Left it") };
      // Without a plan of their own there is none to share yet: the ask is promised first, then the plans are shown, so it is kept the moment one is paid for.
      const promise = seq(
        setState(outPath(id), "go"),
        call("PUT", answerAskPath(x.ref), { decision: "promise" }, { ok: open(SCREENS.plans), fail: seq(setState("miss", { id, part: a.part }), "missed"), ...asItIs(ctx) }),
        setState(outPath(id), ""),
      );
      return { under: [
        saying(text("", { size: 15, lineHeight: 20 }), [x.shares ? w("{who} would use the same month as you. {n}% of it is left.", { who, n: left })
          : w("You don't have a plan of your own yet. Get one, and {who} is on it from the moment it is paid.", { who })]),
        ...controls(a, id, [x.shares ? { words: "Share my plan", primary: true, press: act(item, "share", "They're on your plan now") } : { words: "See plans and share", primary: true, to: promise }, leaveIt]),
      ] };
    }
    case "ask": {
      const { act: card } = x;
      if (!card) return null;
      return {
        undoes: card.buttons.some((b) => b.undo),
        under: [
          // Words a person will send, or wrote: theirs, as a message.
          ...(x.ask ? [verbatim(box([messageText(ctx, atText(x.ask), { lines: 6, size: 14 })], { borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 12 }))] : []),
          ...controls(a, id, card.buttons.map((b) => ({ words: b.label, primary: b.primary, ...(b.open ? { to: open(b.open.screen, b.open.params) } : { press: act(card.item, b.id, b.done ?? "Done", b.undo, onceA(card.key, b.id)) }) }))),
          ...more,
        ],
      };
    }
    case "capture": {
      const { sure, of } = x.adds ?? { sure: 0, of: 0 };
      const see: Control[] = at ? [{ words: "See them", to: at }] : [];
      if (!sure) return null;
      return { undoes: true, under: controls(a, id, [{ words: sure >= of ? "Add all" : w("Add {n}", { n: sure }), primary: true, press: act(`pc:${x.ref}`, "addall", "Added to your plan", "undo") }, ...see]) };
    }
    case "due": {
      if (!p) return null;
      const pay = payable(ctx, p);
      return { undoes: true, under: [
        ...controls(a, id, [...(pay ? [{ words: "Pay", primary: true, to: { kind: "openUrl", url: pay } as ActionSpec }] : []), { words: "Already paid", press: PRESSES.paid(p.ref) }, ...notNow(p)]),
        ...(pay ? [] : [small([w(p.pay ? "Pay it in a UPI app on your phone." : "Pay it from your bank or UPI app.")])]), ...more,
      ] };
    }
    case "late": {
      if (!p) return null;
      if (x.plan!.length === 1) return { undoes: true, under: [...controls(a, id, [{ words: "Done", press: PRESSES.tick(p.ref) }, ...notNow(p)]), ...more] };
      return { flush: true, under: [
        ...x.plan!.slice(0, HELD_MAX).map((q) => {
          const [later] = notNow(q);
          return heldRow(a, { id: q.id, title: q.title, left: { ring: PRESSES.tick(q.ref) }, ...(q.when ? { when: q.when } : {}), to: goTo(q.open), ...(later?.press ? { side: { words: later.words as string, press: later.press } } : {}) });
        }),
        ...(x.plan!.length > HELD_MAX ? [restLink("coming")] : []),
      ] };
    }
    case "routine":
      return x.gone ? null : { under: [...controls(a, id, [{ words: "Turn on", press: PRESSES.turn(`/v1/routines/${enc(x.ref)}`, true) }, ...(at ? [{ words: "Open", to: at }] : [])])] };
    default: return null;
  }
}

/** Is it answered in its place? The first of them is then open when the page comes. */
export const opensHere = (a: At, x: WorkRow): boolean => needUnder(a, x) !== null;

/** SOMETHING THAT NEEDS THEM. `first`: it is what to answer now, so its button is there without a tap. */
export function needRow(a: At, x: WorkRow, first: boolean): Node {
  const here = needUnder(a, x);
  const to = here ? null : goingTo(x);
  // One late to-do is a to-do: its ring is there to tap, as anywhere else.
  const ring = x.kind === "late" && x.plan?.length === 1 ? { ring: PRESSES.tick(x.plan[0]!.ref) } : null;
  return listRow(a, {
    id: x.id, sign: ring ?? signOf(a, x, false), title: x.title, ...(x.head ? { head: x.head } : {}), line: x.line, when: x.when ?? null,
    ...(here ? { under: here.under, presses: true, ...(first ? { starts: true } : {}), ...(here.undoes ? { undoes: true } : {}), ...(here.flush ? { flush: true, opened: [w("Tick what is done")] } : {}) } : {}),
    ...(to ? { to: to.to, ...(first ? { foot: [pills([{ words: to.words, onPress: to.to }])] } : {}) } : {}),
  });
}
