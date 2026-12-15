/**
 * ACTIVITIES: THE SECOND TAB — what is coming, and what happened, briefly (docs/talk-door.md).
 *
 * TWO THINGS, IN THIS ORDER, EACH A LINE A ROW:
 *
 *   COMING UP   every scheduled thing and every task given out in the app, soonest first, what waits on the person and what
 *               is overdue on top (botsBots/activityPlan.ts planFrom): routines, Xode's schedules, to-dos, bills and waits,
 *               the calendar's next two weeks, meetings the bot will join, mail timed to send, jobs running, changes waiting
 *               for a yes. A tap opens THE ROW'S CONTROLS under it — Pause, Run now, Done, Later, Change, Delete, Stop, Call it
 *               off — each the item's own route, so nothing has to be found on another page to be changed. Delete asks twice.
 *   THE DAYS    what happened, a day at a time ("Today", "Yesterday", "Wed 9 Dec"), each conversation ONE THREAD: its bots,
 *               its title, what it came to. A tap opens the thread under it — what was asked and what each bot did, in order,
 *               on a hairline — and "Open the conversation". Work that did not come from Talk is a thread of its own.
 *
 * Brief by rule: a row is one line and its meta; six things coming show until "Show all"; a thread keeps its last few moments.
 * Every line is composed from what is kept (activityPlan.ts), never written by a model.
 *
 * THE "+" IS THE BOTS: the roster, as the place you go to start something.
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import type { Activity, ActivityBot, ActivitySchedule } from "../../../../botsBots/activities.js";
import { clock, type ActivityDay, type ActivityThread, type PlanItem } from "../../../../botsBots/activityPlan.js";
import {
  type BotsCtx, page, col, row, text, meta, grow, box, C, open, SCREENS, botRoute, sectionLabel, emptyState, botAvatar,
  statusMark, roundButton, labelled, icon, title as pageTitle, hasSpaces, RADIUS, botLook, call, seq, when, chip, quietButton, secondaryButton,
} from "../../kit.js";
import { verbatim } from "../../../verbatim.js";
import { shapes } from "../../glyphs.js";
import { refresh, setState, toast } from "./parts.js";

/** What the screen reads (GET /v1/botsapp/activities). */
export interface ActivitiesData {
  /** Everything scheduled or given out, soonest first (activityPlan.ts planFrom). */
  upcoming?: PlanItem[];
  /** What happened, a day at a time (activityPlan.ts daysFrom). */
  days?: ActivityDay[];
  schedules?: ActivitySchedule[];
  now?: Activity[];
  done?: Activity[];
  down?: boolean;
}

/** How many things coming show before "Show all". */
export const UPCOMING_SHOWN = 6;
/** How many days of what happened. */
export const DAYS_SHOWN = 7;

// ===================================================================== the bots, joined on one thread

/**
 * THE BOTS ON AN ACTIVITY, JOINED. One head per bot on a hairline that runs between them, so two bots on one piece of
 * work read as one piece of work — which is the whole reason this screen exists rather than a list of events.
 *
 * It is one SVG: a line across, and a filled circle per bot in that bot's own colour. Drawn under the real heads, so
 * the heads stay the heads the rest of the app uses (botAvatar) and nothing here invents a second way to draw a bot.
 */
function botThread(bots: ActivityBot[], size = 26): Node {
  // The gap is wide enough that the thread between two heads is actually SEEN: at 10 the heads nearly touched and the
  // line behind them read as nothing, which lost the one thing this card is for.
  const gap = Math.round(size * 0.6), step = size + gap;
  const w = bots.length * size + Math.max(0, bots.length - 1) * gap;
  const mid = size / 2;
  // The line sits behind the heads and stops at the first and last, so it never runs off either end.
  const line = bots.length > 1
    ? [{ d: `M${mid} ${mid}H${(bots.length - 1) * step + mid}`, stroke: C.idle, strokeWidth: 1.5, linecap: "round" as const }]
    : [];
  return box([
    box([shapes(line, { viewBox: `0 0 ${w} ${size}`, width: w, height: size })], { position: "absolute", left: 0, top: 0 }),
    // The bot's OWN look (its icon and head), wearing the colour the activity kept, so a bot reads as itself here
    // exactly as it does on Home and in the thread.
    row(bots.map((b) => botAvatar({ ...botLook(b.slug), color: b.color }, size)), { gap }),
  ], { width: w, height: size, flexShrink: 0 });
}

// ===================================================================== a row, one line and its meta

/** The rows of a list, each carrying its own top rule, so a row that is hidden (Show all) takes its rule with it. */
const ruled = (n: Node, first: boolean): Node => (first ? n : { ...n, style: { ...(n.style ?? {}), borderTopWidth: 1, borderTopColor: C.divider } });

/** The list's frame: one card around rows that rule themselves. */
const frame = (rows: Node[]): Node => col(rows, { borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden", backgroundColor: C.paper });

/** Tap a row: its own panel opens under it, and any other closes; tap again and it closes. */
const toggle = (path: string, id: string, also?: ActionRef): ActionRef => ({
  kind: "condition", if: { eq: [path, id] }, then: setState(path, ""), else: seq(setState(path, id), ...(also ? [also] : [])),
});

/** An action on an item's own route: say it worked and draw the tab again, or say it did not. */
const act = (method: "POST" | "PUT" | "DELETE", path: string, body: Record<string, unknown> | undefined, done: string): ActionRef =>
  call(method, path, body, { ok: seq(toast(done), setState("act", ""), setState("del", ""), refresh), fail: toast("Couldn't do that just now. Try again.", true) });

const enc = encodeURIComponent;

/** A control under a row: a chip, or one that asks first (`ask`: the words of the question). */
interface Control { label: string; onPress?: ActionRef; ask?: { question: string; yes: string; action: ActionRef } }

/**
 * WHAT CAN BE DONE TO IT, by what it is: each control is the item's own route (the same the item's own page uses), so a change
 * made here is the change made there. Someone else's item (`fixed`) is only opened and, a to-do, ticked.
 */
export function controlsFor(it: PlanItem): Control[] {
  const ref = enc(it.ref);
  const openIt: Control[] = it.open ? [{ label: "Open", onPress: open(it.open.screenId, it.open.params) }] : [];
  const paused = it.state === "paused";
  switch (it.kind) {
    case "routine":
      return [
        { label: paused ? "Turn on" : "Pause", onPress: act("POST", `/v1/routines/${ref}/status`, { status: paused ? "on" : "paused" }, paused ? "Turned on" : "Paused") },
        { label: "Run now", onPress: act("POST", `/v1/routines/${ref}/run`, {}, "Done. It ran just now") },
        { label: "Change", onPress: open(SCREENS.routine, { id: it.ref }) },
        { label: "Delete", ask: { question: "Delete this routine?", yes: "Delete", action: act("DELETE", `/v1/routines/${ref}`, undefined, "Routine deleted") } },
      ];
    case "code":
      return [
        { label: paused ? "Turn on" : "Pause", onPress: act("POST", `/v1/code/schedules/${ref}/status`, { status: paused ? "on" : "paused" }, paused ? "Turned on" : "Paused") },
        { label: "Run now", onPress: act("POST", `/v1/code/schedules/${ref}/run`, {}, "Xode is on it") },
        ...openIt,
        { label: "Delete", ask: { question: "Stop this for good?", yes: "Delete", action: act("DELETE", `/v1/code/schedules/${ref}`, undefined, "Deleted") } },
      ];
    case "todo":
      return [
        { label: "Done", onPress: act("PUT", `/v1/botsapp/calendar/tasks/${ref}`, { done: true }, "Done") },
        ...(it.fixed ? openIt : [
          { label: "Later", onPress: act("POST", "/v1/widgets/act", { item: `pt:${it.ref}`, action: "later" }, "Put off till later") },
          { label: "Change", onPress: open(SCREENS.planItem, { kind: "task", id: it.ref }) },
          { label: "Delete", ask: { question: "Delete this to-do?", yes: "Delete", action: act("DELETE", `/v1/botsapp/calendar/tasks/${ref}`, undefined, "Deleted") } },
        ]),
      ];
    case "event":
      return it.fixed ? openIt : [
        { label: "Change", onPress: open(SCREENS.planItem, { kind: "event", id: it.ref }) },
        { label: "Delete", ask: { question: it.sub === "Repeats" ? "Delete just this one?" : "Delete this?", yes: "Delete", action: act("DELETE", `/v1/botsapp/calendar/events/${ref}?one=1`, undefined, "Deleted") } },
      ];
    case "meeting":
      return [...openIt, { label: "Call it off", ask: { question: "Call the bot off this meeting?", yes: "Call it off", action: act("DELETE", `/v1/meet/meetings/${ref}`, undefined, "It won't join") } }];
    case "mail":
      return it.state === "on" && it.business
        ? [{ label: "Stop", onPress: act("POST", `/v1/mail/businesses/${enc(it.business)}/replies/${ref}/stop`, {}, "Kept as a draft") }, ...openIt]
        : openIt;
    case "job":
      return [...openIt, { label: "Stop", ask: { question: "Stop this job?", yes: "Stop", action: act("POST", `/v1/code/jobs/${ref}/cancel`, {}, "Stopped") } }];
    case "approval":
    default:
      return openIt;
  }
}

/** The mark at a row's end: waiting on them, or running. Nothing for what is simply set. */
function planMark(it: PlanItem): Node[] {
  if (it.state === "needs" || it.state === "overdue") return [statusMark("needs", { size: 8 })];
  if (it.state === "working") return [statusMark("working", { size: 8, color: it.bot.color })];
  return [];
}

/** ONE THING COMING: its bot, what it is, when (and what it repeats on); a tap opens its controls under it. */
function planRow(it: PlanItem, first: boolean): Node {
  const controls = controlsFor(it);
  const asks = controls.filter((c) => c.ask);
  const faint = it.state === "paused" ? { opacity: 0.55 } : {};
  const head = labelled(row([
    botAvatar({ ...botLook(it.bot.slug), color: it.bot.color }, 24),
    col([
      verbatim(text(it.title, { size: 14, weight: 600, lineHeight: 19, lines: 1 })),
      meta([it.when, it.sub].filter(Boolean).join(" · "), { size: 12, lines: 1, ...(it.state === "overdue" ? { color: C.ink } : {}) }),
    ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0, ...faint }),
    ...planMark(it),
  ], { gap: 12, alignItems: "center", paddingVertical: 12, paddingHorizontal: 14 },
  controls.length ? toggle("act", it.id, setState("del", "")) : undefined), `${it.title}. ${it.when}`);
  const panel = controls.length ? [when({ all: [{ eq: ["act", it.id] }, { neq: ["del", it.id] }] }, row(
    controls.map((c) => chip(c.label, { onPress: c.ask ? setState("del", it.id) : c.onPress })),
    { gap: 8, flexWrap: "wrap", paddingHorizontal: 14, paddingBottom: 12, paddingLeft: 50 },
  ))] : [];
  // The one control that asks first, asked (an item has one at most: its Delete, Stop or Call it off).
  const ask = asks[0]?.ask;
  const confirm = ask ? [when({ all: [{ eq: ["act", it.id] }, { eq: ["del", it.id] }] }, row([
    meta(ask.question, { size: 13 }), grow(),
    quietButton("Keep", setState("del", "")),
    secondaryButton(ask.yes, ask.action),
  ], { gap: 6, alignItems: "center", paddingHorizontal: 14, paddingBottom: 12, paddingLeft: 50 }))] : [];
  return ruled(col([head, ...panel, ...confirm], { gap: 0 }), first);
}

/** COMING UP: the first few, then the rest behind "Show all". */
function upcomingBlock(items: PlanItem[]): Node[] {
  if (!items.length) return [];
  const more = items.length > UPCOMING_SHOWN;
  const rows = items.map((it, i) => (i < UPCOMING_SHOWN ? planRow(it, i === 0) : when({ truthy: "more" }, planRow(it, false))));
  const waiting = items.filter((i) => i.state === "needs" || i.state === "overdue").length;
  return [col([
    row([sectionLabel("Coming up"), grow(), meta(waiting ? `${waiting} waiting on you` : `${items.length}`, { size: 12 })], { alignItems: "center" }),
    frame(rows),
    ...(more ? [
      when({ falsy: "more" }, labelled(row([text(`Show all ${items.length}`, { size: 13, weight: 500, lineHeight: 17, color: C.meta })], { alignSelf: "flex-start" }, setState("more", true)), `Show all ${items.length}`)),
      when({ truthy: "more" }, labelled(row([text("Show fewer", { size: 13, weight: 500, lineHeight: 17, color: C.meta })], { alignSelf: "flex-start" }, setState("more", false)), "Show fewer")),
    ] : []),
  ], { gap: 10 })];
}

// ===================================================================== the days, a thread a conversation

/** A thread's mark: waiting on them, working, or not done. Nothing once it is done. */
function threadMark(t: ActivityThread): Node[] {
  if (t.state === "needs") return [statusMark("needs", { size: 8 })];
  if (t.state === "working") return [statusMark("working", { size: 8, color: t.bots[0]?.color ?? C.ink })];
  if (t.state === "failed") return [statusMark("failed", { size: 8 })];
  return [];
}

/** ONE CONVERSATION (or one piece of work): its bots, its title, what it came to, when; a tap opens its thread under it. */
function threadRow(ctx: BotsCtx, t: ActivityThread, first: boolean): Node {
  const tz = ctx.tzOffsetMinutes;
  const steps = t.steps;
  const head = labelled(row([
    // The heads in a slot of one width (two heads joined), so every title starts at the same place.
    box([botThread(t.bots.slice(0, 2), 20)], { width: 52, flexShrink: 0 }),
    col([
      verbatim(text(t.title, { size: 14, weight: 600, lineHeight: 19, lines: 1 })),
      ...(t.line ? [verbatim(meta(t.line, { size: 12, lines: 1 }))] : []),
    ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    col([meta(clock(t.at, tz), { size: 11, lineHeight: 14 }), ...threadMark(t)], { gap: 4, alignItems: "flex-end", flexShrink: 0 }),
  ], { gap: 12, alignItems: "center", paddingVertical: 12, paddingHorizontal: 14 },
  // Nothing to unfold: the row opens the work itself.
  steps.length ? toggle("th", t.id) : t.open ? open(t.open.screenId, t.open.params) : undefined), `${t.title}. ${t.line}`);
  if (!steps.length) return ruled(head, first);
  const thread = col([
    col(steps.map((st) => row([
      meta(clock(st.at, tz), { size: 11, lineHeight: 17, style: { width: 54, flexShrink: 0 } }),
      verbatim(text(st.text, { size: 13, lineHeight: 17, lines: 2, color: st.by === "you" ? C.meta : C.grey70, style: { flexShrink: 1 } })),
      ...(st.state === "needs" ? [statusMark("needs", { size: 7 })] : []),
    ], { gap: 8, alignItems: "flex-start" }, st.open ? open(st.open.screenId, st.open.params) : undefined)), {
      gap: 8, borderLeftWidth: 1.5, borderLeftColor: C.line, paddingLeft: 12, marginLeft: 9,
    }),
    ...(t.open ? [labelled(row([
      text(t.id.startsWith("s:") ? "Open the conversation" : "Open", { size: 13, weight: 500, lineHeight: 17 }),
      icon("chevron", { size: 14, color: C.meta }),
    ], { gap: 4, alignItems: "center" }, open(t.open.screenId, t.open.params)), "Open the conversation")] : []),
  ], { gap: 12, paddingHorizontal: 14, paddingBottom: 14, paddingLeft: 30 });
  return ruled(col([head, when({ eq: ["th", t.id] }, thread)], { gap: 0 }), first);
}

function dayBlock(ctx: BotsCtx, d: ActivityDay): Node {
  return col([sectionLabel(d.label), frame(d.threads.map((t, i) => threadRow(ctx, t, i === 0)))], { gap: 10 });
}

// ===================================================================== the page

export function activitiesPage(ctx: BotsCtx, d: ActivitiesData | undefined): ReturnType<typeof page> {
  const data = d ?? { down: true };
  const upcoming = data.upcoming ?? [];
  const days = (data.days ?? []).slice(0, DAYS_SHOWN);
  const desk = ctx.client === "desktop";
  const empty = !upcoming.length && !days.length;

  const head = row([
    pageTitle("Activities", { size: desk ? 24 : 22 }),
    grow(),
    // The way to your people and spaces. With Spaces off there is nothing behind it, so there is no button.
    ...(hasSpaces(ctx) ? [roundButton("people", open(SCREENS.spaces), { size: desk ? 36 : 34, light: true, label: "Your people and spaces" })] : []),
    roundButton("person", open(SCREENS.you), { size: desk ? 36 : 34, light: true, label: "Profile and settings" }),
  ], { gap: 10, alignItems: "center", paddingBottom: 6 });

  return page(ctx, {
    tab: "activity", title: "Activities", ...(desk ? { maxWidth: 820 } : {}),
    state: { act: "", del: "", th: "", more: false },
    pullBot: { top: true, items: [...upcoming.map((i) => i.id), ...days.flatMap((x) => x.threads.map((t) => t.id))] },
    body: [
      head,
      ...(data.down ? [emptyState({ pose: "think", title: "Couldn't open your activities", body: "Check your connection and try again.", action: { label: "Try again", onPress: refresh } })] : []),
      ...upcomingBlock(upcoming),
      ...days.map((x) => dayBlock(ctx, x)),
      ...(empty && !data.down ? [emptyState({
        pose: "hello", title: "Nothing on yet",
        body: "Ask for something in Xobe, or set something to happen, and it shows up here.",
      })] : []),
    ],
    // THE PILL, where the "+" was: the two bots kept closest to hand, mail (its inbox) and Keylessbord, a tap each.
    footer: quickPill(ctx),
    gap: 22,
  });
}

/** Kept for older readers of the type: an activity card's shape (the tab now draws threads). */
export type { Activity };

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
