/**
 * A PLANNED TRIP, WALKED THROUGH — bots.travel.trip.
 *
 * The destination is a point; the experience is the whole journey, so this screen is built as a journey and not
 * as a summary. It runs down the page in the order somebody travels it: the road out and what is on it, the
 * place and what it is like the month they are going, the road to the next one, and home.
 *
 * EVERY LINE ON IT CAME FROM SOMEWHERE. The stops carry the sentence the person who stopped there wrote, with
 * the forum and the date; the conditions carry the accounts they were drawn from; the anchors carry the card and
 * its booking clock. Nothing on this screen is written to fill a gap — a leg with no stops found says so, which
 * is honest and also the thing that makes the legs with four stops on them worth reading.
 *
 * AND WHEN THERE IS NO TRIP, THE REASON IS THE SCREEN. "We do not know your budget and will not guess it",
 * "nothing you would want is open then — here is when it is", "the booking clock has gone". Each of those is an
 * answer somebody can act on, and each one is shown as itself rather than as an empty page.
 */
import type { Node } from "../../../../../shared/types/sdui.js";
import {
  box, C, col, grow, icon, meta, page, picture, PALETTE_HEX, RADIUS, row, SCREENS, text, title, type BotsCtx,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";
import type { FeedCard, FeltPoint } from "./discoverFeed.js";

export const TRIP_PATH = "/v1/discover/trip";
const SEA = PALETTE_HEX.sea!;

export interface TripStop {
  name: string;
  where: string;
  note: string;
  off: number;
  said: { text: string; host: string; url: string; at: string | null };
}

export type TripStep =
  | { kind: "leg"; from: string; to: string; km: number; days: number; stops: TripStop[] }
  | {
      kind: "stay";
      card: FeedCard;
      days: number;
      because: string;
      bookBy: string | null;
      conditions: { note: string; from: Array<{ text: string; host: string; url: string; at: string | null }> } | null;
      voices: FeltPoint[];
    };

export type TripView =
  | { ok: true; days: number; spare: number; found: number; steps: TripStep[] }
  | { ok: false; reason: "ask"; ask: Array<"effort" | "budget"> }
  | { ok: false; reason: "not_now"; later: Array<{ when: string; opens: number; card: FeedCard }> }
  | { ok: false; reason: "nothing_fits" | "unknown_home"; why: string };

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const monthName = (n: number): string => MONTHS[Math.max(0, Math.min(11, n - 1))]!;

/** What we would ask, said as a question a person can answer rather than as a field name. */
const ASKS: Readonly<Record<"effort" | "budget", string>> = {
  effort: "How hard do you want this to be — a terrace and a short walk, or something you have to train for?",
  budget: "And roughly what are you spending — as cheap as it goes, or does comfort matter more than the price?",
};

/** One place on the road, in the words of whoever stopped there. */
function stopRow(s: TripStop): Node {
  return col([
    row([
      text(s.name, { size: 14, weight: 600 }),
      grow(),
      meta(s.off <= 5 ? "on the way" : `${s.off} km off`, { size: 11 }),
    ], { gap: 8 }),
    text(s.note, { size: 13, lineHeight: 18, color: C.grey70 }),
    row([
      box([], { width: 2, alignSelf: "stretch", borderRadius: 1, backgroundColor: C.outline }),
      col([
        text(`"${s.said.text}"`, { size: 12.5, lineHeight: 18, color: C.grey70 }),
        meta(s.said.at ? `${s.said.host} · ${s.said.at}` : `${s.said.host} · undated`, { size: 10.5 }),
      ], { gap: 3 }),
    ], { gap: 9, alignItems: "flex-start" }),
  ], { gap: 5, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.divider });
}

/** The road, and what people make a point of stopping for on it. */
function legBlock(step: Extract<TripStep, { kind: "leg" }>): Node {
  return col([
    row([
      icon("pin", { size: 13, color: C.idle }),
      meta(`${step.from.toUpperCase()} → ${step.to.toUpperCase()}`, { size: 10.5, tracking: 0.7, lines: 2 }),
      grow(),
      meta(`${step.km.toLocaleString()} km · ${step.days}d`, { size: 10.5 }),
    ], { gap: 7, alignItems: "flex-start" }),
    ...(step.stops.length
      ? step.stops.map(stopRow)
      // Said plainly. A leg with nothing on it is a fact about what people have written, and inventing a stop
      // to cover it is exactly the thing this screen exists not to do.
      : [meta("Nobody writes about stopping on this one — it is a travel day.", { size: 11.5 })]),
  ], { gap: 7, paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: C.line });
}

/** Being there: the card, what the month is like, and what people who went say. */
function stayBlock(ctx: BotsCtx, step: Extract<TripStep, { kind: "stay" }>): Node {
  const w = ctx.client === "desktop" ? 540 : 350;
  const photo = step.card.photos[0];
  return col([
    ...(photo ? [picture(photo.tile ?? photo.url, w, 150, { radius: RADIUS.card, background: C.surface, fit: "cover", label: photo.alt })] : []),
    col([
      meta(step.card.where.toUpperCase(), { size: 10.5, tracking: 0.8 }),
      title(step.card.title),
      text(step.card.hook, { size: 13.5, lineHeight: 19, color: C.grey70 }),
    ], { gap: 5 }),
    row([
      meta(`${step.days} day${step.days === 1 ? "" : "s"} here`, { size: 11.5 }),
      grow(),
      ...(step.bookBy ? [meta(`book by ${step.bookBy}`, { size: 11.5, color: SEA })] : []),
    ], { gap: 8 }),
    meta(`Because ${step.because}.`, { size: 11.5 }),
    ...(step.conditions
      ? [col([
          meta("WHAT IT IS LIKE THEN", { size: 10.5, tracking: 0.8 }),
          text(step.conditions.note, { size: 13, lineHeight: 19 }),
        ], { gap: 4, padding: 12, borderRadius: RADIUS.chip, backgroundColor: C.surface })]
      : []),
    ...(step.voices.length
      ? [col([
          meta("PEOPLE WHO WENT", { size: 10.5, tracking: 0.8 }),
          ...step.voices.slice(0, 3).map((v) =>
            col([
              text(v.note, { size: 13, lineHeight: 18, weight: 500 }),
              meta(v.at ? `${v.host} · ${v.at}` : `${v.host} · undated`, { size: 10.5 }),
            ], { gap: 2 }),
          ),
        ], { gap: 7 })]
      : []),
  ], { gap: 10 });
}

export function journeyPage(ctx: BotsCtx, data: TripView | undefined): ReturnType<typeof page> {
  const head = { title: "Your trip", nav: "travel" as const, back: true, backTitle: "Back" };

  if (!data) {
    return page(ctx, { ...head, body: [meta("I could not put a trip together just now. Try again.", { size: 13.5 })] });
  }

  if (!data.ok && data.reason === "ask") {
    // WE CONFIRM WHAT WE DO NOT KNOW. Not a questionnaire: these are the only two things behaviour has not
    // already told us, and once answered they are never asked again (taste.ts told).
    return page(ctx, {
      ...head,
      body: [
        title("Two things first"),
        meta("Everything else I can tell from what you keep. These two I cannot, and I would rather ask than guess.", { size: 12, lineHeight: 17 }),
        ...data.ask.map((a) => text(ASKS[a], { size: 14.5, lineHeight: 21 })),
      ],
    });
  }

  if (!data.ok && data.reason === "not_now") {
    return page(ctx, {
      ...head,
      body: [
        title("Not on those dates"),
        meta("The things you would want are shut then. This is when they are open — worth moving the trip for.", { size: 12, lineHeight: 17 }),
        col(
          data.later.map((l) =>
            row([
              col([
                text(l.card.title, { size: 14, weight: 600 }),
                meta(l.card.where, { size: 11.5 }),
              ], { gap: 3, minWidth: 0 }),
              grow(),
              text(monthName(l.opens), { size: 13, weight: 500, color: SEA }),
            ], { gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.divider, alignItems: "flex-start" }),
          ),
          { gap: 0 },
        ),
      ],
    });
  }

  if (!data.ok) {
    return page(ctx, { ...head, body: [title("That one does not work"), text(data.why, { size: 14, lineHeight: 20, color: C.grey70 })] });
  }

  return page(ctx, {
    ...head,
    body: [
      col([
        title("Your trip"),
        meta(
          data.found > 0
            ? `${data.days} days, ${data.spare} spare, and ${data.found} stop${data.found === 1 ? "" : "s"} on the way that people make a point of recommending.`
            : `${data.days} days, ${data.spare} spare.`,
          { size: 12, lineHeight: 17 },
        ),
      ], { gap: 5 }),
      ...data.steps.map((s) => (s.kind === "leg" ? legBlock(s) : stayBlock(ctx, s))),
    ],
  });
}

export const journeyScreens: BotsScreen[] = [
  screen<TripView>({
    id: SCREENS.travelTrip,
    load: (ctx, deps) =>
      // The NAME of where they are, never a coordinate: the server geocodes it (routes/bots/discover.ts).
      deps.api<TripView>("POST", TRIP_PATH, {
        from: String(ctx.params.from ?? ""),
        leaving: String(ctx.params.leaving ?? ""),
        days: Number(ctx.params.days ?? 14),
        ...(ctx.params.country ? { country: String(ctx.params.country) } : {}),
      }),
    build: journeyPage,
  }),
];
