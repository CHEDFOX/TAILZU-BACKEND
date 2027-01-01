/**
 * THE ORACLE'S PAGE (src/oracle, docs/oracle.md): the chat, and nothing in its way. Its bot page and its chat are this one page.
 *
 *   the head       back, Chamen, its line, and (once there are turns) one of its two characters on a stage of his own: the Wanderer (undyed
 *                  camel wool, a staff and a lantern) or the Seer (midnight cloth, a crystal and cards), one on one day and the other on the next
 *   the cards      what Chamen needs, asked one card after another over the page (oracleCards.ts): when they were born (picked on wheels),
 *                  where, and their gender (the profile's already picked on their first chart; switched here, Chamen's alone)
 *   the stage      the day's character on a card of his own, with the person it reads for in a circle at its top left (a tap: the people
 *                  card, Yours and Shared with you) and a + at its top right (add someone: oraclePeople.ts). Before the first question it
 *                  says "Ask Chamen anything"; once they have asked, those words go and the card is shorter
 *   the row        the stage is the first card of a row: on a phone that scrolls sideways, each card a little narrower than the screen so
 *                  the next one shows at the edge; in the window, side by side. Today is the second; more cards join it the same way (Coming,
 *                  Receipts...), so the page never grows longer than one card and the chat. A phone build that cannot scroll sideways
 *                  (no ScrollX) gets them one under the other
 *   today          once their chart is whole: the day's line for them, a dial of the day with the hour to leave alone marked on it, and
 *                  "How do you know?" behind a tap (what it was read from: the only place a technical word appears). Their own day,
 *                  whoever is picked (routes/bots/oracle.ts TODAY, oracle-worker/server/today.py). Drawn only when the worker answered
 *   the chat       the turns, one chat whoever is picked (each question is read for the one picked when it is asked), and before the
 *                  first, a few first questions to start from
 *   the ask bar    the bots' own (parts.ts chatBar): the words stream in as Chamen writes them
 */
import type { BotTileSpec, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, page, row, col, text, box, icon, labelled, back, grow, card, chip, meta, primaryButton, C,
  botBuddy, canBuddy, canMoments, botMoment, botAvatar, emptyState, shapes, when, canScrollX, scrollRow, hasBlock, open as openScreen, SCREENS,
} from "../../kit.js";
import type { OracleSuggestion, OracleToday } from "../../../../oracle/worker.js";
import { suggestionChips } from "./oracleReel.js";
import { vocab2 } from "../../../sdui2/build.js";
import type { About } from "../firstRun/parts.js";
import type { CircleView } from "../../../../oracle/people.js";
import { cardsDue, cardsState, openCards, oracleCards } from "./oracleCards.js";
import { addCards, peopleCard, peopleState, personInitial, PP } from "./oraclePeople.js";
import { plusCircle } from "../spaces/start.js";
import { randomUUID } from "node:crypto";
import { type BotPageData, ANSWERING, SAY_DRAFT, askBot, chatBar, chatTurns, isDesk, lookOf } from "./parts.js";
import { PICKER } from "../../../../oracle/systems.js";

/** What the page reads of Chamen's own store (GET /v1/oracle/sky): the sky once it is whole, the when as soon as it is kept. */
export interface OracleSkyView { sky: { place: string } | null; line: string | null; place?: string | null; when?: { date: string; time: string; line: string } | null }
/** And the person's name and gender (the About you card's read, GET /v1/bots/first-run/about). */
export type OraclePageData = BotPageData & { sky?: OracleSkyView; about?: About; circle?: CircleView; today?: OracleToday; suggestions?: OracleSuggestion[] };
/** The first questions: one open question and one yes-or-no question (read from the minute it is asked) that change with the day, the blunt
 *  one, and the shells or a tarot card (one day each). */
const OPEN = ["What is this year asking of me?", "When will I meet the right person?", "Which work am I built for?", "What am I not seeing about money?"];
const YES_NO = ["Will this year bring a new job?", "Should I move cities this year?", "Is this the right time to start something?", "Will we get back together?"];
export function startersOf(ctx: BotsCtx): string[] {
  const day = Math.floor((ctx.live.now + ctx.tzOffsetMinutes * 60_000) / 86_400_000);
  return [OPEN[day % OPEN.length]!, YES_NO[day % YES_NO.length]!, "Tell me something I don't want to hear", day % 2 ? "Pull a tarot card for me" : "Throw the shells for me"];
}

/** "1:51–3:14 pm", or "11:20 am–12:45 pm" across noon, from the worker's 24-hour "13:51". */
export function hourRange(start: string, end: string): string {
  const parts = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return { h: h! % 24, m: m! }; };
  const say = (t: { h: number; m: number }) => `${t.h % 12 || 12}:${String(t.m).padStart(2, "0")}`;
  const a = parts(start), b = parts(end), half = (t: { h: number }) => (t.h < 12 ? "am" : "pm");
  return half(a) === half(b) ? `${say(a)}–${say(b)} ${half(b)}` : `${say(a)} ${half(a)}–${say(b)} ${half(b)}`;
}

/** The day as a dial (midnight at the top, a whole turn in 24 hours): the hours gone in ink, the rest pale, the hour to leave alone cut
 *  out of the ring, and a hand at now. Plain shapes: every build that draws the kit draws it. */
export function dayDial(nowHour: number, dead: { startHour: number; endHour: number } | null, size = 60): Node {
  const c = 30, r = 24, w = 5;
  const at = (h: number) => { const a = ((h % 24) / 24) * 2 * Math.PI; return [c + r * Math.sin(a), c - r * Math.cos(a)] as const; };
  const f = (n: number) => String(Math.round(n * 10) / 10);
  const arc = (h0: number, h1: number) => {
    const span = ((h1 - h0) % 24 + 24) % 24;
    if (span <= 0.01) return "";
    const [x0, y0] = at(h0), [x1, y1] = at(h0 + Math.min(span, 23.99));
    return `M${f(x0)} ${f(y0)}A${r} ${r} 0 ${span > 12 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`;
  };
  const [hx, hy] = (() => { const a = ((nowHour % 24) / 24) * 2 * Math.PI; return [c + (r - 6) * Math.sin(a), c - (r - 6) * Math.cos(a)]; })();
  const gone = arc(0, nowHour);
  const tick = (h: number) => {
    const t = ((h % 24) / 24) * 2 * Math.PI, s = Math.sin(t), k = Math.cos(t);
    return `M${f(c + (r - w) * s)} ${f(c - (r - w) * k)}L${f(c + (r + w) * s)} ${f(c - (r + w) * k)}`;
  };
  return shapes([
    { circle: [c, c, r], stroke: C.dashed, strokeWidth: w },
    ...(gone ? [{ d: gone, stroke: C.ink, strokeWidth: w }] : []),
    // The hour to leave alone, cut out of the ring, a tick across each end.
    ...(dead ? [{ d: arc(dead.startHour, dead.endHour), stroke: C.paper, strokeWidth: w + 2 }, { d: `${tick(dead.startHour)}${tick(dead.endHour)}`, stroke: C.ink, strokeWidth: 1.6, linecap: "round" as const }] : []),
    { d: `M${c} ${c}L${f(hx)} ${f(hy)}`, stroke: C.ink, strokeWidth: 2, linecap: "round" },
    { circle: [c, c, 2.5], fill: C.ink },
  ], { viewBox: "0 0 60 60", size, label: "The day as a dial, with the hour to leave alone marked on it" });
}

/** A phone card in the row: narrower than the screen (20 pt gutters), so the next card shows at the edge and reads as "swipe". */
export const ROW_CARD_WIDTH = 300;

/**
 * THE NUDGE: as the page opens, the row leans left far enough to show the next card and springs back, so it reads as "there is more
 * this way". Pure spring, from two of them: the outer box springs to -A quickly (critically damped), the inner one to +A slowly and a
 * little under-damped. Their sum starts at 0 and ends at 0: it leans 44 pt by 0.21 s, eases back, passes rest by about 2 pt and settles
 * by 1.2 s, like a flick let go. Played by the phone's motion block (vocabulary 2) on a build that has it; Reduce Motion folds it to
 * nothing on the device.
 */
export const NUDGE = { A: 160, fast: { k: 120, damp: 1 }, slow: { k: 35, damp: 0.8 } } as const;
const nudged = (n: Node): Node => {
  const spring = (to: number, s: { k: number; damp: number }) => ({ enter: { translateX: { spring: to, from: 0, k: s.k, damp: s.damp } } });
  return { ...box([{ ...box([n]), motion: spring(NUDGE.A, NUDGE.slow) } as Node]), motion: spring(-NUDGE.A, NUDGE.fast) } as Node;
};
/** This page plays the nudge: a phone that scrolls sideways and has the motion block, with a card beside the stage. */
export const canNudge = (ctx: BotsCtx, cards: number): boolean => cards > 1 && !isDesk(ctx) && canScrollX(ctx) && hasBlock(ctx, "motion");

/** The stage and the cards beside it. A card stretches to the row's height, so they line up whatever each one holds. */
export function cardRow(ctx: BotsCtx, cards: Node[]): Node[] {
  if (cards.length < 2) return cards;
  const fill = (n: Node): Node => ({ ...n, style: { ...(n.style ?? {}), flexGrow: 1 } } as Node);
  if (isDesk(ctx)) return [row(cards.map((n) => box([fill(n)], { flex: 1, flexBasis: 0 })), { gap: 12, alignItems: "stretch" })];
  if (!canScrollX(ctx)) return cards;
  const line = cards.map((n) => box([fill(n)], { width: ROW_CARD_WIDTH }));
  const pad = { marginHorizontal: -20, paddingHorizontal: 20 };
  return canNudge(ctx, cards.length)
    ? [scrollRow([nudged(row(line, { gap: 12, alignItems: "stretch" }))], { alignItems: "stretch", ...pad })]
    : [scrollRow(line, { gap: 12, alignItems: "stretch", ...pad })];
}

/** Where "How do you know?" is open (client-side: no round trip). */
const KNOW = "oracleTodayKnow";

/** Where the folded Today is open (client-side). */
const TODAY_OPEN = "oracleTodayOpen";

/** TODAY: the day's line, the dial and the hour to leave alone, and what it was read from behind a tap. Once there is a conversation it
 *  folds to one line (a small dial, the hour, a chevron) so the chat comes first; a tap opens the rest under it, with no round trip. */
export function todayCard(ctx: BotsCtx, t: OracleToday, o: { folded?: boolean } = {}): Node {
  const local = new Date(ctx.live.now + ctx.tzOffsetMinutes * 60_000);
  const nowHour = local.getUTCHours() + local.getUTCMinutes() / 60;
  if (o.folded) {
    const head = labelled(box([row([
      dayDial(nowHour, t.dead, 28),
      col([
        text("Today", { size: 10, mono: true, upper: true, tracking: 0.6, color: C.meta }),
        text(t.dead ? `Leave ${hourRange(t.dead.start, t.dead.end)} alone` : t.line, { size: 13, weight: 600, lineHeight: 17, lines: 1 }),
      ], { gap: 1, flexShrink: 1 }),
      grow(),
      when({ falsy: TODAY_OPEN }, icon("down", { size: 18, color: C.meta })),
      when({ truthy: TODAY_OPEN }, shapes([{ d: "M6 15l6-6 6 6", stroke: C.meta, strokeWidth: 1.9, linecap: "round", linejoin: "round" }], { size: 18 })),
    ], { gap: 10, alignItems: "center" })], {}, { kind: "toggleState", path: TODAY_OPEN } as never), "Today. Open the day's line");
    return card([head, when({ truthy: TODAY_OPEN }, col(body(false), { gap: 10 }))], { gap: 10, padding: 12 });
  }
  return card([text("Today", { size: 10, mono: true, upper: true, tracking: 0.6, color: C.meta }), ...body(true)], { gap: 10, padding: 16 });

  function body(withHour: boolean): Node[] {
    return [
    text(t.line, { size: 15, weight: 500, lineHeight: 22 }),
    ...(withHour && t.dead ? [row([
      dayDial(nowHour, t.dead),
      col([
        text(`Leave ${hourRange(t.dead.start, t.dead.end)} alone`, { size: 14, weight: 600, lineHeight: 19 }),
        meta(t.dead.why || "Not a time to begin anything new.", { size: 12, lineHeight: 16 }),
      ], { gap: 2, flexShrink: 1 }),
    ], { gap: 12, alignItems: "center" })] : []),
    ...(t.receipt.length ? [
      labelled(box([meta("How do you know?", { size: 12, style: { textDecorationLine: "underline" } })], { paddingVertical: 4, alignSelf: "flex-start" },
        { kind: "toggleState", path: KNOW } as never), "How do you know? Show what today was read from"),
      when({ truthy: KNOW }, col(t.receipt.map((l) => meta(l, { size: 12, lineHeight: 17 })), { gap: 4 })),
    ] : []),
    ];
  }
}
/** Each character's small story, from the catalog (shared/bots/looks.json): he looks up at the sky, or sweeps the mist off the crystal. */
const CHARACTERS = [
  { avatar: "wanderer", moment: "w.lookup" },
  { avatar: "seer", moment: "s.crystal" },
] as const;

/** One character a visit: the Wanderer on one day, the Seer on the next (the same for a whole day, so the page does not flicker between them). */
export function characterOf(ctx: BotsCtx): (typeof CHARACTERS)[number] {
  const day = Math.floor((ctx.live.now + ctx.tzOffsetMinutes * 60_000) / 86_400_000);
  return CHARACTERS[day % 2]!;
}

/** Chamen's tile on Home's grid (beside the first three, shell/home.ts homeShown) wears the day's character and plays his small story once,
 *  for a build that plays looks; else it is a plain tile (docs/oracle.md section 3). */
export function oracleTileLook(ctx: BotsCtx): Pick<BotTileSpec, "avatar" | "moment" | "momentMode"> {
  if (!canMoments(ctx)) return {};
  const c = characterOf(ctx);
  const m = botMoment(ctx, c.moment, "once");
  return { avatar: c.avatar, ...(m.moment ? { moment: m.moment, ...(m.momentMode ? { momentMode: m.momentMode } : {}) } : {}) };
}

/**
 * THE STAGE: the day's character on a card of his own, with who Chamen reads for (a circle, top left: the people card) and a + (top right:
 * add someone). Before the first question it says what to ask about; once they have asked, the words go and the card is shorter.
 * A build that cannot draw him: Blip's empty state, under the same two buttons.
 */
function stage(ctx: BotsCtx, color: string, o: { asked: boolean; known: boolean; who: string }): Node {
  const desk = isDesk(ctx);
  const controls = row([
    labelled(box([personInitial(o.who, 44)], {}, { kind: "setState", path: PP.open, value: true } as never), `Reading for ${o.who}. Pick who to read for`),
    grow(),
    plusCircle({ kind: "setState", path: PP.add, value: true } as never, "Add someone to read for", 44),
  ], { alignItems: "center", alignSelf: "stretch" });
  const title = "Ask Chamen anything";
  const line = o.known ? "Love, work, money, health, timing, or a choice in front of you." : "It reads your sky, so first it needs to know when and where you were born.";
  if (!canBuddy(ctx)) {
    return col([controls, ...(o.asked ? [] : [emptyState({ pose: "listen", title, body: line, ...(o.known ? {} : { action: { label: "Add your birth details", onPress: openCards() } }) })])], { gap: 8 });
  }
  const c = characterOf(ctx);
  const big = !o.asked;
  return card([
    controls,
    botBuddy({
      kind: "custom", color, life: "page.oracle", width: desk ? 260 : 220, height: big ? (desk ? 150 : 130) : 72, size: big ? (desk ? 110 : 96) : 52, state: "idle",
      avatar: c.avatar, lookTo: "down", thinkWhen: ANSWERING, ...botMoment(ctx, c.moment),
    }),
    ...(big ? [text(title, { size: 16, weight: 600, align: "center" }), text(line, { size: 13, color: C.meta, align: "center", lineHeight: 18 })] : []),
    ...(big && !o.known ? [primaryButton("Add your birth details", openCards())] : []),
  ], { dashed: true, gap: big ? 10 : 2, padding: big ? 18 : 12, style: { alignItems: "center" } });
}

export function oraclePage(ctx: BotsCtx, d: OraclePageData) {
  const bot = d.bot!;
  const look = lookOf(bot.slug, bot.colour);
  const turns = d.turns ?? [];
  const known = d.sky?.sky ? d.sky.line ?? d.sky.sky.place : null;
  const circle = d.circle;
  const active = circle ? (circle.active === "me" ? circle.me : [...circle.others, ...circle.shared].find((p) => p.ref === circle.active) ?? circle.me) : null;
  const who = active ? (active.ref === "me" ? "you" : active.name) : "you";
  const name = col([
    text(bot.name, { size: isDesk(ctx) ? 17 : 19, weight: 600, lineHeight: isDesk(ctx) ? 22 : 24 }),
    meta(known ? `Reading for ${who}` : "Tell it when and where you were born, then ask", { size: 12, lines: 1 }),
  ], { gap: 1, flexShrink: 1 });
  const head = isDesk(ctx)
    ? row([botAvatar(look, 30), name, grow()], { gap: 10 })
    : row([
      labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, back()), "Back"),
      name, grow(),
    ], { gap: 6 });
  // The cards over the page while something is owed, with the day's character on their stage.
  const c = characterOf(ctx);
  const cards = oracleCards(ctx, d, { color: look.color, ...(canMoments(ctx) ? { avatar: c.avatar, moment: botMoment(ctx, c.moment, "once") } : {}) });
  const stageLook = { color: look.color, ...(canMoments(ctx) ? { avatar: c.avatar } : {}) };
  const people = circle && known ? [peopleCard(ctx, circle, stageLook), addCards(ctx, stageLook)] : [];
  // Opened in Xobe's chat (inChat.ts) for the one thing an answer was short of: their birth details, or the person they named.
  if (ctx.inChat) {
    const adding = !cards.length && ctx.params.add === "1" && people.length > 0;
    return page(ctx, {
      title: adding ? "Add someone" : "Your birth details", body: adding ? [people[1]!] : cards.length ? cards : [text("Chamen has what it needs. Ask away.", { size: 15, lineHeight: 21 })],
      state: { ...peopleState(randomUUID()), ...(adding ? { [PP.add]: true, [PP.name]: typeof ctx.params.name === "string" ? ctx.params.name.slice(0, 60) : "" } : {}), ...(cards.length ? cardsState(ctx, d) : {}) },
    });
  }
  const rowCards = [
    stage(ctx, look.color, { asked: turns.length > 0, known: !!known, who: active?.name ?? "You" }),
    ...(known && d.today ? [todayCard(ctx, d.today, { folded: turns.length > 0 })] : []),
  ];
  const talk: Node[] = [
    ...cardRow(ctx, rowCards),
    ...(turns.length
      ? [...chatTurns(ctx, bot, turns, { big: !isDesk(ctx), days: isDesk(ctx) || turns.length > 6 }),
        // Under the last answer: what to open next, from the system that was asked (oracle/reels.ts), each a reel.
        ...suggestionChips(d.suggestions ?? [], (i) => openScreen(SCREENS.oracleReel, { item: i.id }))]
      : known ? [row(startersOf(ctx).map((s) => chip(s, { onPress: askBot(bot.slug, s) })), { gap: 8, flexWrap: "wrap" })] : []),
  ];

  const built = page(ctx, {
    back: isDesk(ctx), title: bot.name, nav: bot.slug, ...(isDesk(ctx) ? { maxWidth: 720 } : {}),
    pullBot: { top: true, bottom: true, newAt: "bottom", ...(d.turns ? { items: d.turns.map((t) => t.id) } : {}) },
    body: [...cards, ...people, head, ...talk],
    // Nothing to ask until the sky is kept: Chamen reads nothing without it (and oracle/run.ts refuses too).
    // "/" reads through one system (oracle/systems.ts): the bar lists the ones people reach for; any of them can be typed.
    footer: known ? [chatBar(ctx, bot.slug, bot.name, "Ask Chamen…  / a system", undefined, { commands: PICKER, commandsTitle: "Read through one system" })] : [],
    gap: 18,
    // `add=1` (Talk's "Add <name>" under a reading it could not give, botsBots/needs.ts): the add-someone card is open, with the
    // name they used already in it, once their own chart is in (it is drawn only then).
    state: { ...peopleState(randomUUID()), ...(ctx.params.add === "1" && people.length ? { [PP.add]: true, [PP.name]: typeof ctx.params.name === "string" ? ctx.params.name.slice(0, 60) : "" } : {}), ...(cardsDue(ctx, d) ? cardsState(ctx, d) : {}), [KNOW]: false, [TODAY_OPEN]: false, [SAY_DRAFT]: {} },
  });
  // The nudge is vocabulary-2 motion: the screen says it needs the motion block (only a build that has it is sent one).
  return canNudge(ctx, rowCards.length) ? vocab2(built) : built;
}
