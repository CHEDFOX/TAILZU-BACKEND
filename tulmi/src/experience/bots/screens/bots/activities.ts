/**
 * ACTIVITIES, THE SECOND TAB (docs/activities.md): what your bots did, what they are doing, what is coming, and what is waiting for you.
 *
 * FOUR PARTS, EACH ONLY WHEN THERE IS SOMETHING IN IT, in the order a person needs them:
 *
 *   Needs you     somebody or something has stopped until they answer. The first is open: all of what is asked, and its buttons
 *   In progress   being done this minute: a call it sits in, a film being made, a job for Xode
 *   Coming up     the next few planned things: a tap opens each, and a to-do is ticked right here; all of them on activityAll.ts
 *   Earlier       what it came to, the latest first: one row a piece of work, and a tap opens the thing itself
 *
 * THE UNIT IS A PIECE OF WORK WITH AN OUTCOME, NEVER A CONVERSATION. No line of a chat is on this page and none is behind a row: Talk keeps the talking. What
 * counts as a piece of work, and which part it is in, is settled before it gets here (botsBots/activityWork.ts, activityPlan.ts, activityBoard.ts), and how a
 * row is drawn is activityParts.ts.
 *
 * ROOM FOR WHAT HAPPENED. A phone shows a few rows before a thumb moves. What needs them comes first and what came of things must still be in sight, so the
 * middle gives way: with more waiting for them, fewer coming things are shown (comingShown), never none.
 *
 * NOTHING LOOKS LIKE NOTHING. A part that could not be read is said in a line on top, and a page on which nothing could be read says that, not "Nothing here yet".
 *
 * AT THE FOOT, the mail bot and Keylessbord, a tap each.
 */
import type { Node } from "../../../../../../shared/types/sdui.js";
import type { WorkRow } from "../../../../botsBots/activityBoard.js";
import type { PlanItem } from "../../../../botsBots/activityPlan.js";
import type { ActivitiesAnswer } from "../../../../routes/bots/botsActivities.js";
import { w } from "../../../say.js";
import {
  box, botRoute, C, col, grow, hasSpaces, icon, labelled, meta, open, page, roundButton, row, SCREENS, title as pageTitle, toTab, when, type BotsCtx,
} from "../../kit.js";
import { emptyCard, idsOf, keepOpen, markOf, needRow, opensHere, part, planRow, pressActions, pressState, quietWord, workRows, type At } from "./activityParts.js";
import { isDesk, refresh, setState } from "./parts.js";

/** What the screen reads (GET /v1/botsapp/activities), or that it could not be read at all. */
export type ActivitiesData = Partial<ActivitiesAnswer> & { down?: true };

/** How many rows a part shows before the rest is a tap away. */
const SHOWN = { phone: { needs: 3, doing: 3, coming: 3, earlier: 5 }, desktop: { needs: 3, doing: 3, coming: 5, earlier: 8 } } as const;
/** The rows a phone has over Earlier, headings counted. */
const ROOM = 7;
/** Pictures drawn as themselves: each is the whole file. */
const PICTURES = 3;

/** How many coming things a phone shows, for what is already over them: the first need is open and takes two rows' room. */
export function comingShown(needs: number, doing: number): number {
  const over = (needs ? 1 + needs + 1 : 0) + (doing ? 1 + doing : 0);
  return Math.max(1, Math.min(SHOWN.phone.coming, ROOM - over - 1));
}

/** What earned a place, as it happens: by time, what has none after it, what is held last. */
const inTime = (list: readonly PlanItem[]): PlanItem[] => {
  const at = (p: PlanItem): number => (p.state === "paused" ? Infinity : p.at ?? Number.MAX_SAFE_INTEGER);
  return list.map((p, n) => ({ p, n })).sort((a, b) => at(a.p) - at(b.p) || a.n - b.n).map((x) => x.p);
};

/** The rest of a part, in its own place: the word at its heading, and the rows that wait for it. */
function rest(path: string, shown: number, sent: number, all: number): { right: Node[]; drawn: (n: Node, i: number) => Node } {
  if (sent <= shown) return { right: [], drawn: (n) => n };
  return {
    right: [
      when({ falsy: path }, quietWord(sent < all ? w("Show {n} of {all}", { n: sent, all }) : w("Show all {n}", { n: all }), setState(path, true))),
      when({ truthy: path }, quietWord(w("Show fewer"), setState(path, false))),
    ],
    drawn: (n, i) => (i < shown ? n : when({ truthy: path }, n)),
  };
}

const allOf = (which: "coming" | "earlier") => open(SCREENS.activityAll, { part: which });

export function activitiesPage(ctx: BotsCtx, d: ActivitiesData | undefined): ReturnType<typeof page> {
  const data: ActivitiesData = d ?? { down: true };
  const desk = isDesk(ctx);
  const rev = markOf(data);
  const at = (which: string): At => ({ ctx, part: which, rev });

  const needs = data.needs ?? [], doing = data.doing ?? [], missing = data.missing ?? [];
  const show = desk ? SHOWN.desktop : { ...SHOWN.phone, doing: needs.length ? 2 : SHOWN.phone.doing };
  const coming = inTime((data.coming ?? []).slice(0, desk ? show.coming : comingShown(Math.min(needs.length, show.needs), Math.min(doing.length, show.doing))));
  const earlier = (data.earlier ?? []).slice(0, show.earlier);
  const counts = { needs: needs.length, doing: doing.length, coming: data.coming?.length ?? 0, earlier: 0, ...(data.counts ?? {}) };
  const empty = !needs.length && !doing.length && !coming.length && !earlier.length;

  // The first thing that waits for them is open, if it is answered here: what is asked can be read without a tap.
  const first = needs[0] && opensHere(at("needs"), needs[0]) ? needs[0].id : "";

  const needsRest = rest("allNeeds", show.needs, needs.length, counts.needs), doingRest = rest("allDoing", show.doing, doing.length, counts.doing);
  const now: Node[] = [
    part(at("needs"), [w("Needs you")], needs.map((x, i) => needsRest.drawn(needRow(at("needs"), x, i === 0), i)), idsOf(needs), { right: needsRest.right, dot: true }),
    part(at("doing"), [w("In progress")], workRows(at("doing"), doing, 0).map(doingRest.drawn), idsOf(doing), { right: doingRest.right }),
    part(at("coming"), [w("Coming up")], coming.map((p) => planRow(at("coming"), p)), coming.map((p) => p.id), {
      right: counts.coming > coming.length ? [quietWord(w("See all {n}", { n: counts.coming }), allOf("coming"))] : [],
    }),
  ];
  const held = earlier.reduce((n, x: WorkRow) => n + (x.parts?.length ?? 1), 0);
  const before = part(at("earlier"), [w("Earlier")], workRows(at("earlier"), earlier, PICTURES), idsOf(earlier), {
    // Always there: the whole list is also where a row is taken off.
    right: [quietWord(counts.earlier > held ? w("See all {n}", { n: counts.earlier }) : w("See all"), allOf("earlier"))],
  });

  const head = row([
    pageTitle("Activities", { size: desk ? 24 : 22 }),
    grow(),
    // The way to your people and spaces. With Spaces off there is nothing behind it, so there is no button.
    ...(hasSpaces(ctx) ? [roundButton("people", open(SCREENS.spaces), { size: desk ? 36 : 34, light: true, label: "Your people and spaces" })] : []),
    roundButton("person", open(SCREENS.you), { size: desk ? 36 : 34, light: true, label: "Profile and settings" }),
  ], { gap: 10, alignItems: "center", paddingBottom: 6 });

  const body = (): Node[] => {
    if (data.down || (empty && missing.length)) return [emptyCard({
      pose: "think", title: "Couldn't open your activities", body: data.down ? "Check your connection and try again." : "That's on our side. Try again in a minute.",
      action: { label: "Try again", onPress: refresh },
    }), ...now, before];
    if (empty) return [emptyCard({
      pose: "hello", title: "Nothing here yet", body: "Ask X0 for something: a reminder, a picture, a bill to remember. You will find it here.",
      action: { label: "Ask for something", onPress: toTab("talk") },
    }), ...now, before];
    const gone = missing.length ? [meta(missing.length === 1 && missing[0] === "mail" ? "Mail couldn't be checked just now." : "Some things couldn't be checked just now.", { size: 13, lineHeight: 18 })] : [];
    if (!desk) return [...gone, ...now, before];
    // The window: what is theirs and what is coming on the left, what came of things beside it. With one side empty there is one column.
    const side = (kids: Node[]): Node => col(kids, { gap: 28, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 });
    const both = (needs.length || doing.length || coming.length) && earlier.length;
    return [...gone, both ? row([side(now), side([before])], { gap: 32, alignItems: "flex-start" }) : col([...now, before], { gap: 28, maxWidth: 560, width: "100%" })];
  };

  return page(ctx, {
    tab: "activity", title: "Activities",
    state: { ...pressState(rev), allNeeds: false, allDoing: false },
    actions: pressActions(ctx),
    pullBot: { top: true, items: [...needs, ...doing, ...coming, ...earlier].map((x) => x.id) },
    // The space it takes is the one under the page's name.
    body: [col([head, keepOpen(first)]), ...body()],
    footer: quickPill(ctx),
    gap: 22,
  });
}

/**
 * THE PILL AT THE FOOT OF ACTIVITIES: one ink pill with the mail bot (an envelope) and Keylessbord (a keyboard), each opening its
 * own page (ids.ts botRoute). Only the ones this person has; with neither, nothing at all.
 */
function quickPill(ctx: BotsCtx): Node[] {
  const has = (slug: string) => ctx.live.bots.some((b) => b.slug === slug);
  const keys = [
    ...(has("mail") ? [{ glyph: "mail" as const, slug: "mail", label: "Mail" }] : []),
    ...(has("keybot") ? [{ glyph: "keyboard" as const, slug: "keybot", label: "Keylessbord" }] : []),
  ];
  if (!keys.length) return [];
  const half = (k: (typeof keys)[number]): Node => labelled(box([icon(k.glyph, { size: 24, color: C.paper })], {
    width: 60, height: 56, alignItems: "center", justifyContent: "center",
  }, botRoute(k.slug)), k.label);
  const parts = keys.flatMap((k, i) => [...(i ? [box([], { width: 1, height: 24, backgroundColor: "rgba(255,255,255,0.28)" })] : []), half(k)]);
  return [row([grow(), row(parts, {
    height: 56, borderRadius: 28, backgroundColor: C.ink, alignItems: "center", paddingHorizontal: 4, flexShrink: 0,
  })], {})];
}
