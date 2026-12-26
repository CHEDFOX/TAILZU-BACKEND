/**
 * ACTIVITIES, ONE PART OF IT WHOLE (bots.activities.all, `part`; docs/activities.md): everything that is coming, or everything that was done.
 *
 *   coming    Late, Today, Tomorrow, then day by day; after the days what repeats (routines, Xode's standing work), what somebody else owes them,
 *             and what has no day. A tap opens the thing itself, and a to-do is ticked right here, as on the tab
 *   earlier   the last month a day at a time, every piece of work on its own row with its time: this is where one particular thing is looked for, so nothing
 *             is folded together here. With enough of it, chips over it show one kind only
 *
 * TAKING A ROW OFF is here and nowhere else. "Edit" puts a cross in each row's time's place; a tap takes the row off for good (POST /v1/shell/activity/clear),
 * and what it was about is untouched. What still needs an answer is not on this list, so it cannot be hidden by it.
 *
 * It opens again as it was left when something changes under it (live topics): the kind chosen and Edit are the page's own state.
 */
import type { Condition, Node } from "../../../../../../shared/types/sdui.js";
import { EARLIER_DAYS, EARLIER_MAX } from "../../../../botsBots/activityBoard.js";
import type { PlanItem } from "../../../../botsBots/activityPlan.js";
import { clock, dayKey, dayTitle } from "../../../../botsBots/activityWhen.js";
import type { WorkGroup, WorkItem } from "../../../../botsBots/activityWork.js";
import type { ActivitiesAllAnswer } from "../../../../routes/bots/botsActivities.js";
import { v, w, type Line, type Phrase } from "../../../say.js";
import { box, C, call, chips, col, grow, icon, labelled, meta, page, row, seq, when, type BotsCtx } from "../../kit.js";
import { asItIs, emptyCard, goneCard, markOf, part, planRow, pressActions, pressState, quietWord, small, workRows, type At } from "./activityParts.js";
import { isDesk, refresh, setState, toast } from "./parts.js";

export type ActivitiesAllData = Partial<ActivitiesAllAnswer> & { down?: true };

export const allPart = (ctx: BotsCtx): "coming" | "earlier" => (ctx.params.part === "coming" ? "coming" : "earlier");

/** Pictures drawn as themselves: each is the whole file. */
const PICTURES = 6;
/** A list this long is worth narrowing, by a kind there are this many of; and as many kinds as stand on one line of a phone with "All". */
const CHIPS = { from: 12, each: 3, phone: 4 } as const;

/** What the kinds of work are called over a list, in the order they are offered. */
const KINDS: ReadonlyArray<{ value: WorkGroup; label: string }> = [
  { value: "plan", label: "Plans" }, { value: "meet", label: "Meetings" }, { value: "mail", label: "Mail" }, { value: "pay", label: "Paid" },
  { value: "made", label: "Made" }, { value: "apps", label: "Apps" }, { value: "code", label: "Code" }, { value: "asked", label: "Asked" },
];

interface Group { key: string; name: Line; plan: PlanItem[] }

/** WHAT IS COMING, UNDER ITS DAYS. In: soonest first (activityPlan.ts). Each thing is under one heading, the first that is true of it. */
export function comingGroups(list: readonly PlanItem[], now: number, tz: number): Group[] {
  const today = dayKey(now, tz);
  const late: Group = { key: "late", name: [w("Late")], plan: [] }, round: Group = { key: "round", name: [w("Repeats")], plan: [] };
  const wait: Group = { key: "wait", name: [w("Waiting on someone")], plan: [] }, none: Group = { key: "none", name: [w("No day")], plan: [] };
  const days = new Map<string, Group>();
  for (const p of list) {
    if (p.state === "late") late.plan.push(p);
    else if (p.kind === "routine" || p.kind === "code") round.plan.push(p);
    else if (p.task === "wait") wait.plan.push(p);
    else if (p.day === null) none.plan.push(p);
    else {
      // Begun and not over (a trip, a fair of three days) is today's.
      const day = p.day < today ? today : p.day;
      if (!days.has(day)) days.set(day, { key: day, name: dayTitle(day, now, tz), plan: [] });
      days.get(day)!.plan.push(p);
    }
  }
  return [late, ...[...days.values()].sort((a, b) => a.key.localeCompare(b.key)), round, wait, none].filter((g) => g.plan.length);
}

/** Under a day's own heading only the time is left to say. */
const timeOnly = (p: PlanItem): Phrase | null => {
  const said = p.when;
  if (!said || !("w" in said)) return said ?? null;
  return said.f?.time ? v(said.f.time) : said.w === "Now" || said.w === "When it starts" ? said : null;
};

/** The state key that says a row was taken off: a key of the page's own, so it holds while the list is drawn again without it. */
const offPath = (id: string): string => `x_${id.replace(/[^A-Za-z0-9_-]+/g, "_")}`;

const HELD = "cross_held", TWICE_MS = 400;

/** The cross in a row's time's place, while the list is being edited. */
function cross(ctx: BotsCtx, id: string): Node {
  const path = offPath(id);
  return labelled(box([icon("close", { size: 18, color: C.ink })], { width: 48, minHeight: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 }, {
    // The row goes at once and the next one's cross slides under the thumb: the second tap of a double tap is not for that one.
    kind: "condition", if: { falsy: HELD }, then: seq(
      setState(HELD, true),
      // Gone at once, and back if it could not be taken off after all.
      setState(path, true),
      // One after the other: the window has no two things at once.
      { kind: "delay", ms: TWICE_MS }, setState(HELD, false),
      call("POST", "/v1/shell/activity/clear", { id }, { fail: seq(setState(path, false), toast("Couldn't do that just now. Try again.", true)), ...asItIs(ctx) }),
    ),
  }), "Take this off the list");
}

function comingBody(ctx: BotsCtx, list: readonly PlanItem[], rev: string): Node[] {
  const groups = comingGroups(list, ctx.live.now, ctx.tzOffsetMinutes);
  const byDay = (g: Group): boolean => /^\d{4}-/.test(g.key);
  return [
    // An answer whose whole heading has gone with it (the only thing of its day).
    goneCard({ ctx, part: "", rev }, { all: [{ truthy: "did.id" }, { not: { in: ["did.part", ["", ...groups.map((g) => g.key)]] } }] }),
    ...groups.map((g) => {
      const at: At = { ctx, part: g.key, rev };
      return part(at, g.name, g.plan.map((p) => planRow(at, p, byDay(g) ? { when: timeOnly(p) } : {})), g.plan.map((p) => p.id), { dot: g.key === "late" });
    }),
  ];
}

/** The word that puts the crosses there, and takes them away again. */
const editWord = (): Node[] => [
  when({ falsy: "edit" }, quietWord(w("Edit"), setState("edit", true))), when({ truthy: "edit" }, quietWord(w("Done"), setState("edit", false))),
];

/** The kinds worth a chip: those there are enough of, and where only some have room, the ones there are most of. */
function kindsOf(list: readonly WorkItem[], room: number): typeof KINDS {
  if (list.length < CHIPS.from) return [];
  const n = (g: WorkGroup): number => list.filter((x) => x.group === g).length;
  const most = KINDS.filter((k) => n(k.value) >= CHIPS.each).map((k) => k.value).sort((a, b) => n(b) - n(a)).slice(0, room);
  return most.length > 1 ? KINDS.filter((k) => most.includes(k.value)) : [];
}

function earlierBody(ctx: BotsCtx, list: readonly WorkItem[], rev: string): Node[] {
  const now = ctx.live.now, tz = ctx.tzOffsetMinutes;
  const days = new Map<string, WorkItem[]>();
  for (const x of list) { const k = dayKey(x.at, tz); days.set(k, [...(days.get(k) ?? []), x]); }

  const desk = isDesk(ctx);
  const kinds = kindsOf(list, desk ? KINDS.length : CHIPS.phone);
  // A row is there until it is taken off, and while its kind (or all of them) is chosen: chosen stays chosen, also when the page is drawn again and there
  // are too few of it left for a chip. With no chips nothing was ever chosen.
  const there = (x: WorkItem): Condition => {
    const on: Condition = { falsy: offPath(x.id) };
    return { all: [on, { in: ["kind", ["", x.group]] }] };
  };
  const choose = kinds.length ? [chips([{ label: "All", value: "" }, ...kinds.map((k) => ({ label: k.label, value: k.value as string }))], "kind")] : [];
  let pictures = PICTURES;
  return [
    // The window's bar is as wide as the window, far from a list of a reading width: there the word stands over the list itself, beside how far back it goes.
    ...(desk ? [row([
      ...(choose.length ? choose : [small([list.length >= EARLIER_MAX ? w("The latest {n}", { n: list.length }) : w("The last {n} days", { n: EARLIER_DAYS })])]), grow(), ...editWord(),
    ], { gap: 12 })] : choose),
    ...[...days].map(([day, rows]) => {
      const at: At = { ctx, part: day, rev };
      const drawn = workRows(at, rows, pictures, (x) => ({ when: x.kind === "maild" || x.kind === "talk" ? null : v(clock(x.at, tz)), edge: { when: { truthy: "edit" }, node: cross(ctx, x.id) } }));
      pictures -= rows.filter((x) => x.thumb).length;
      return part(at, dayTitle(day, now, tz), drawn.map((n, i) => ({ ...n, visibleIf: there(rows[i]!) })), [], { show: { any: rows.map(there) } });
    }),
  ];
}

export function activityAllPage(ctx: BotsCtx, d: ActivitiesAllData | undefined): ReturnType<typeof page> {
  const data: ActivitiesAllData = d ?? { down: true };
  const which = allPart(ctx);
  const rev = markOf(data);
  const coming = data.coming ?? [], earlier = data.earlier ?? [], missing = data.missing ?? [];
  const empty = which === "coming" ? !coming.length : !earlier.length;
  const name = which === "coming" ? "Coming up" : "Earlier";

  const body = (): Node[] => {
    if (data.down || (empty && missing.length)) return [emptyCard({
      pose: "think", title: "Couldn't open this list", body: data.down ? "Check your connection and try again." : "That's on our side. Try again in a minute.", action: { label: "Try again", onPress: refresh },
    })];
    if (empty) return [
      ...(which === "coming" ? comingBody(ctx, [], rev) : []),
      emptyCard({
        pose: "hello", title: which === "coming" ? "Nothing planned" : "Nothing here yet",
        body: which === "coming" ? "Tell X0 what to remember and when, and it is on this list." : "What X0 finishes for you is kept here for a month.",
      }),
    ];
    return [
      ...(missing.length ? [meta(missing.length === 1 && missing[0] === "mail" ? "Mail couldn't be checked just now." : "Some things couldn't be checked just now.", { size: 13, lineHeight: 18 })] : []),
      ...(which === "coming" ? comingBody(ctx, coming, rev) : earlierBody(ctx, earlier, rev)),
    ];
  };

  const edit = which === "earlier" && !empty && !data.down;
  return page(ctx, {
    back: true, backTitle: name, title: name, nav: "activity",
    ...(edit && !isDesk(ctx) ? { backRight: col(editWord()) } : {}),
    state: which === "coming" ? pressState(rev) : { ...pressState(rev), kind: "", edit: false },
    actions: pressActions(ctx),
    // One column of a reading width in the window too: a row a metre wide is hard to follow from its name to its time.
    body: isDesk(ctx) ? [col(body(), { gap: 28, maxWidth: 640, width: "100%" })] : body(),
    gap: 22,
  });
}
